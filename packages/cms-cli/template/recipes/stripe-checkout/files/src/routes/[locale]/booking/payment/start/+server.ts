import { redirect, type RequestHandler } from '@sveltejs/kit';
import {
  completePublicProtocolRequest,
  createPublicProtocolTransientFailure,
  guardPublicProtocolRequest,
  invokeGuardedPublicProtocolOperation,
  parsePublicProtocolFormBody,
  retryPublicProtocolRequest
} from '@carlinacms/sveltekit/server/operations/public-protocol';
import {
  createDatabaseBackedPublicProtocolGuardPorts,
  readUniquePublicProtocolCookie,
  type PublicProtocolDatabase
} from '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure';
import { paymentCollectionCapabilityV2 } from '@carlinacms/domain-contracts';
import {
  BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID
} from '@carlinacms/module-booking/public';
import type { BookingPublicReservationPaymentResult } from '@carlinacms/module-booking/server/public-operation';
import type { BookingPaymentCollectionSelection } from '@carlinacms/module-booking/server/payment-collection';
import {
  createBookingPublicReservationPaymentHandoffProof,
  issueBookingPublicReservationResumeCarrier,
  isBookingPublicReservationResumeCarrier,
  type BookingPublicReservationResumeCarrier
} from '@carlinacms/module-booking/server/public-reservation-resume';
import { getSiteLocale } from '@carlinacms/sveltekit/server/locale';
import {
  bookingAbuseProtection,
  bookingPaymentRepository,
  bookingPublicReservationRuntime,
  type BookingPublicReservationRuntime
} from '@carlinacms/module-booking/server/contribution';
import { siteComposition } from '$lib/site/server/composition';
import { booking } from '$lib/site/server/selected-contributions';
import { getSiteDatabase } from '$lib/site/server/site-database';
import { getOperationRegistry } from '$lib/site/server/operations';
import { isBookingPublicPaymentTransientFailure } from '@carlinacms/module-booking/server/public-payment-coordinator';

const LOCALE = /^[a-z][a-z0-9-]{0,34}$/u;
const MAX_BODY_BYTES = 8_192;

/** The guest runtime with its payment steps and hosted collection policy. */
type BookingPublicPaymentRuntime = BookingPublicReservationRuntime & {
  readonly payment: NonNullable<BookingPublicReservationRuntime['payment']> & {
    readonly collectionSelection: BookingPaymentCollectionSelection;
  };
};

function hasHostedPaymentSteps(
  runtime: BookingPublicReservationRuntime
): runtime is BookingPublicPaymentRuntime {
  return runtime.payment?.collectionSelection !== undefined;
}

function noStore(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('cache-control', 'no-store');
  return new Response(response.body, { status: response.status, headers });
}

function safeSuccess(response: Response): boolean {
  return response.status >= 200 && response.status <= 299;
}

function carrierFrom(
  value: unknown
): BookingPublicReservationResumeCarrier | undefined {
  return isBookingPublicReservationResumeCarrier(value) ? value : undefined;
}

function advanceCarrier(
  carrier: BookingPublicReservationResumeCarrier
): BookingPublicReservationResumeCarrier {
  return issueBookingPublicReservationResumeCarrier({
    ...carrier,
    lockVersion: carrier.lockVersion + 1
  });
}

async function currentCarrier(
  request: Request,
  locale: string,
  runtime: BookingPublicReservationRuntime
): Promise<
  | Readonly<{
      carrier: BookingPublicReservationResumeCarrier;
      rawToken: string;
    }>
  | undefined
> {
  const cookie = readUniquePublicProtocolCookie(
    request.headers.get('cookie'),
    runtime.configuration.publicResume.cookie.name
  );
  if (cookie.kind !== 'present') return undefined;
  const rawToken = cookie.value;
  const token = runtime.configuration.publicResume.protect(rawToken);
  if (!token) return undefined;
  // A replay arrives after the flow has left offer-review. Booking alone can
  // mint the current branded payment carrier from token material; never
  // reconstruct it in the route from browser data or a stale prior carrier.
  const paymentRepository = bookingPaymentRepository(
    siteComposition.services(booking)
  );
  const payment = await paymentRepository.resolvePublicPaymentResumeToken(
    token,
    locale
  );
  if (payment?.carrier)
    return Object.freeze({ carrier: payment.carrier, rawToken });
  const resolved = await runtime.resume.resolvePublicReservationResume(
    token,
    locale
  );
  const carrier =
    resolved.ok && typeof resolved.data === 'object' && resolved.data !== null
      ? carrierFrom(
          (resolved.data as unknown as Record<string, unknown>).carrier
        )
      : undefined;
  return carrier ? Object.freeze({ carrier, rawToken }) : undefined;
}

async function redirectToCollection(
  carrier: BookingPublicReservationResumeCarrier,
  runtime: BookingPublicPaymentRuntime
): Promise<Response> {
  const collection = siteComposition.container.resolve(
    paymentCollectionCapabilityV2
  );
  const handoff = await runtime.payment.coordinator.collect(
    carrier,
    collection
  );
  if (handoff.kind !== 'redirect') {
    return new Response(null, {
      status: handoff.kind === 'retry' ? 503 : 400,
      headers: { 'cache-control': 'no-store' }
    });
  }
  // The adapter validates the allowlisted Checkout origin; the route receives
  // the URL only as a stack-local value and never serializes it into a replay.
  redirect(303, handoff.url);
}

/**
 * The only browser payment command in this profile. The form contains exactly
 * the shared CSRF/idempotency envelope; all payment facts stay behind the
 * opaque HttpOnly Booking resume cookie and server capability boundary.
 */
export const POST = (async (event) => {
  const locale = event.params.locale;
  if (typeof locale !== 'string' || !LOCALE.test(locale)) {
    return new Response(null, {
      status: 404,
      headers: { 'cache-control': 'no-store' }
    });
  }
  let installed: boolean;
  try {
    installed = Boolean(await getSiteLocale(locale));
  } catch {
    return new Response(null, {
      status: 503,
      headers: { 'cache-control': 'no-store' }
    });
  }
  if (!installed) {
    return new Response(null, {
      status: 404,
      headers: { 'cache-control': 'no-store' }
    });
  }

  let runtime: BookingPublicPaymentRuntime;
  let current:
    | Readonly<{
        carrier: BookingPublicReservationResumeCarrier;
        rawToken: string;
      }>
    | undefined;
  let guarded;
  try {
    const resolved = bookingPublicReservationRuntime(
      siteComposition.services(booking)
    );
    // Booking is listed with payments here; without the payment steps or a
    // hosted collection policy (provider switched off) the route is unavailable.
    if (!hasHostedPaymentSteps(resolved))
      throw new Error('Booking public payment steps are not composed.');
    runtime = resolved;
    current = await currentCarrier(event.request, locale, runtime);
    if (!current)
      return new Response(null, {
        status: 400,
        headers: { 'cache-control': 'no-store' }
      });
    const csrfCookie =
      runtime.configuration.publicCsrfProtector.cookieOptions();
    const paymentRepository = bookingPaymentRepository(
      siteComposition.services(booking)
    );
    const abuse = bookingAbuseProtection(siteComposition.services(booking));
    const ports = createDatabaseBackedPublicProtocolGuardPorts({
      database: getSiteDatabase() as unknown as PublicProtocolDatabase,
      canonicalOrigin: runtime.configuration.publicCanonicalOrigin,
      allowLoopbackHttpDevelopment:
        runtime.configuration.publicAllowsLoopbackHttpDevelopment,
      policies: {
        [BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID]: {
          windowSeconds: 60,
          maxRequests: 20,
          idempotencyTtlSeconds: 24 * 60 * 60,
          maxRetryAfterSeconds: 60
        }
      },
      keyedProtector: runtime.configuration.publicProtocolKeyedProtector,
      durableHandoffVerifier: ({ proof, protocolId, correlationId }) =>
        proof.kind === BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND &&
        paymentRepository.verifyPublicPaymentResumeHandoff({
          proofId: proof.id,
          proofKind: proof.kind,
          protocolId,
          correlationId
        })
    });
    guarded = await guardPublicProtocolRequest(
      {
        request: event.request,
        operationId: BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID,
        registry: getOperationRegistry(),
        partition: `ip:${event.getClientAddress()}`,
        maxBodyBytes: MAX_BODY_BYTES,
        acceptedContentTypes: ['application/x-www-form-urlencoded'],
        cookieAuthenticated: false
      },
      {
        ...ports,
        abuseProof: abuse.proofVerifier,
        csrf: {
          validate: ({ request, submittedToken }) => {
            const cookie = readUniquePublicProtocolCookie(
              request.headers.get('cookie'),
              csrfCookie.name
            );
            return (
              cookie.kind === 'present' &&
              runtime.configuration.publicCsrfProtector.validate(
                cookie.value,
                submittedToken
              )
            );
          }
        }
      }
    );
  } catch {
    return new Response(null, {
      status: 503,
      headers: { 'cache-control': 'no-store' }
    });
  }

  if (!guarded.ok) {
    if (guarded.replayed && safeSuccess(guarded.response) && current) {
      event.cookies.set(
        runtime!.configuration.publicResume.cookie.name,
        current.rawToken,
        runtime!.configuration.publicResume.cookie
      );
      return redirectToCollection(current.carrier, runtime!);
    }
    return noStore(guarded.response);
  }

  const form = await parsePublicProtocolFormBody(guarded);
  if (!form.ok) return noStore(form.response);
  if (form.value.length !== 0 || !current) {
    return noStore(await completePublicProtocolRequest(guarded, { ok: false }));
  }

  // A prior process can commit Booking's payment transition before it writes
  // the guard response. Recover only the proof bound to this exact original
  // payment claim; never invoke preparation with the newly advanced carrier.
  let recovered: boolean;
  try {
    const proof = createBookingPublicReservationPaymentHandoffProof(
      current.carrier
    );
    const paymentRepository = bookingPaymentRepository(
      siteComposition.services(booking)
    );
    recovered = await paymentRepository.verifyPublicPaymentResumeHandoff({
      proofId: proof.id,
      proofKind: proof.kind,
      protocolId: BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID,
      correlationId: guarded.correlationId
    });
  } catch {
    return new Response(null, {
      status: 503,
      headers: { 'cache-control': 'no-store' }
    });
  }
  if (recovered) {
    const completed = await completePublicProtocolRequest(guarded, {
      ok: true,
      response: { status: 200, body: { result: { code: 'payment_ready' } } },
      durableHandoffProof: createBookingPublicReservationPaymentHandoffProof(
        current.carrier
      )
    });
    if (!safeSuccess(completed)) return noStore(completed);
    event.cookies.set(
      runtime!.configuration.publicResume.cookie.name,
      current.rawToken,
      runtime!.configuration.publicResume.cookie
    );
    return redirectToCollection(current.carrier, runtime!);
  }

  let result: BookingPublicReservationPaymentResult;
  try {
    result =
      await invokeGuardedPublicProtocolOperation<BookingPublicReservationPaymentResult>(
        guarded,
        {
          entries: form.value,
          carrier: current.carrier,
          collection: runtime!.payment.collectionSelection
        }
      );
  } catch (cause) {
    // Only the installation binding's nominal branded cause can release a
    // durable claim. Provider text and arbitrary exceptions remain terminal.
    if (isBookingPublicPaymentTransientFailure(cause)) {
      return noStore(
        await retryPublicProtocolRequest(
          guarded,
          createPublicProtocolTransientFailure()
        )
      );
    }
    return noStore(await completePublicProtocolRequest(guarded, { ok: false }));
  }
  if (
    !result ||
    result.ok !== true ||
    result.data.code !== 'payment_ready' ||
    result.data.durableHandoffProof.kind !==
      BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND
  ) {
    return noStore(await completePublicProtocolRequest(guarded, { ok: false }));
  }

  const completed = await completePublicProtocolRequest(guarded, {
    ok: true,
    response: { status: 200, body: { result: { code: 'payment_ready' } } },
    durableHandoffProof: result.data.durableHandoffProof
  });
  if (!safeSuccess(completed)) return noStore(completed);

  const advanced = advanceCarrier(current.carrier);
  event.cookies.set(
    runtime!.configuration.publicResume.cookie.name,
    current.rawToken,
    runtime!.configuration.publicResume.cookie
  );
  return redirectToCollection(advanced, runtime!);
}) satisfies RequestHandler;
