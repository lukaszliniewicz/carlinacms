import { randomUUID } from 'node:crypto';
import {
  error,
  isHttpError,
  isRedirect,
  redirect,
  type RequestEvent
} from '@sveltejs/kit';
import {
  completePublicProtocolRequest,
  createPublicProtocolTransientFailure,
  guardPublicProtocolRequest,
  invokeGuardedPublicProtocolOperation,
  parsePublicProtocolFormBody,
  publicProtocolBrowserRetryKey,
  publicProtocolRequestIsInProgress,
  retryPublicProtocolRequest
} from '@carlinacms/sveltekit/server/operations/public-protocol';
import {
  createDatabaseBackedPublicProtocolGuardPorts,
  readUniquePublicProtocolCookie,
  type PublicProtocolDatabase
} from '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure';
import { paymentCollectionCapabilityV2 } from '@carlinacms/domain-contracts';
import { getSiteLocale } from '@carlinacms/sveltekit/server/locale';
import {
  BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID
} from '../public/contracts';
import {
  bookingAbuseProtection,
  bookingPaymentRepository,
  bookingPublicReservationRuntime,
  type BookingPublicReservationRuntime
} from './contribution';
import type { BookingPaymentCollectionSelection } from './payment-collection';
import { bookingLookupUnavailable } from './public-booking-guard';
import type { BookingPublicReservationPaymentResult } from './public-operation';
import { isBookingPublicPaymentTransientFailure } from './public-payment-coordinator';
import { projectBookingPublicReservationResumeReview } from './public-reservation-coordinator';
import type { BookingPublicReservationResumeReview } from './public-reservation-coordinator';
import {
  createBookingPublicReservationPaymentHandoffProof,
  issueBookingPublicReservationResumeCarrier,
  isBookingPublicReservationResumeCarrier,
  type BookingPublicReservationPaymentStatus,
  type BookingPublicReservationResumeCarrier
} from './public-reservation-resume';
import {
  assertBookingPublicExtraFields,
  bookingPublicServices,
  mergeBookingPublicData,
  parseBookingPublicExtraFields,
  splitBookingPublicExtraFields,
  type BookingPaymentPageBranch,
  type BookingPaymentPageNotice,
  type BookingPaymentPageOptions,
  type BookingPaymentStartOptions,
  type BookingPublicExtraFieldValues,
  type BookingPublicMergedData
} from './public-route-options';

/**
 * Route factories for Booking's payment start and payment page. A site mounts
 * one by calling it from its route file and re-exporting the handler; a site
 * that wants its own handler simply does not call it. Pages, copy and layout
 * stay in the site. The status codes, headers, cookies and redirects below are
 * the protocol and change only through a package upgrade.
 */

const LOCALE = /^[a-z][a-z0-9-]{0,34}$/u;
const MAX_BODY_BYTES = 8_192;
const PAYMENT_CLAIM_COOKIE = 'carlinacms_booking_payment_claim';
const IDEMPOTENCY_KEY =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

/** The guest runtime with its payment steps; hosted collection may be off. */
type BookingPublicPaymentRuntime = BookingPublicReservationRuntime & {
  readonly payment: NonNullable<BookingPublicReservationRuntime['payment']>;
};

/** The guest runtime with a hosted collection policy selected. */
type BookingPublicHostedPaymentRuntime = BookingPublicPaymentRuntime & {
  readonly payment: BookingPublicPaymentRuntime['payment'] & {
    readonly collectionSelection: BookingPaymentCollectionSelection;
  };
};

function hasPaymentSteps(
  runtime: BookingPublicReservationRuntime
): runtime is BookingPublicPaymentRuntime {
  return runtime.payment !== undefined;
}

function hasHostedPaymentSteps(
  runtime: BookingPublicReservationRuntime
): runtime is BookingPublicHostedPaymentRuntime {
  return runtime.payment?.collectionSelection !== undefined;
}

/** The payment page's own fields before a site collection view is merged. */
type BookingPaymentPageSiteData<TPresentation> = {
  readonly locale: string;
  readonly action: null;
  readonly csrfToken: null;
  readonly idempotencyKey: null;
  readonly transportFields: typeof BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS;
  readonly paymentPresentation: TPresentation;
  readonly notice: BookingPaymentPageNotice | null;
};

/**
 * The only codes the payment start puts on the payment page's URL. `released`
 * is a `retry` whose claim the start gave up for the same submission.
 */
const START_NOTICES = ['retry', 'released', 'pending', 'refused'] as const;
type PaymentStartNotice = (typeof START_NOTICES)[number];

function startNoticeFrom(url: URL): PaymentStartNotice | undefined {
  const value = url.searchParams.get('notice');
  return START_NOTICES.find((notice) => notice === value);
}

/**
 * The answer to a start that did not send the guest to a payment. A browser
 * shows an empty body as a blank page and the guard's JSON as raw text, so the
 * guest's own form post goes back to the payment page with a notice code.
 * Every other request keeps the response and its status.
 */
function startFailure(
  request: Request,
  locale: string,
  notice: PaymentStartNotice | undefined,
  response: Response
): Response {
  if (
    request.headers.get('sec-fetch-mode') !== 'navigate' ||
    request.headers.get('sec-fetch-site') !== 'same-origin'
  )
    return noStore(response);
  const query = notice ? `?notice=${notice}` : '';
  return new Response(null, {
    status: 303,
    headers: {
      location: `/${encodeURIComponent(locale)}/booking/payment${query}`,
      'cache-control': 'no-store'
    }
  });
}

/** A dependency of the start could not be reached; nothing was decided. */
function startUnavailable(request: Request, locale: string): Response {
  return startFailure(
    request,
    locale,
    'retry',
    new Response(null, { status: 503 })
  );
}

/** The claim key the payment form posts, kept for the form's next render. */
function setPaymentClaim(
  cookies: RequestEvent['cookies'],
  runtime: BookingPublicReservationRuntime,
  key: string
): void {
  cookies.set(PAYMENT_CLAIM_COOKIE, key, {
    path: '/',
    secure: runtime.configuration.publicResume.cookie.secure,
    httpOnly: true,
    sameSite: 'lax',
    maxAge: runtime.configuration.publicResume.ttlSeconds
  });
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

type ProtectedResumeToken = Readonly<{
  rawToken: string;
  token: NonNullable<
    ReturnType<
      BookingPublicReservationRuntime['configuration']['publicResume']['protect']
    >
  >;
}>;

/**
 * The one HttpOnly resume cookie, with its protected token. Absent, malformed
 * and duplicated cookies all read as `undefined`.
 */
function protectedResumeToken(
  request: Request,
  runtime: BookingPublicReservationRuntime
): ProtectedResumeToken | undefined {
  const cookie = readUniquePublicProtocolCookie(
    request.headers.get('cookie'),
    runtime.configuration.publicResume.cookie.name
  );
  if (cookie.kind !== 'present') return undefined;
  const token = runtime.configuration.publicResume.protect(cookie.value);
  return token ? Object.freeze({ rawToken: cookie.value, token }) : undefined;
}

type CurrentPaymentCarrier = Readonly<{
  carrier: BookingPublicReservationResumeCarrier;
  rawToken: string;
  /** Booking has committed this guest's payment step and can collect it. */
  awaitingPayment: boolean;
}>;

async function currentCarrier(
  request: Request,
  locale: string,
  runtime: BookingPublicReservationRuntime,
  site: Pick<BookingPaymentStartOptions, 'composition' | 'contribution'>
): Promise<CurrentPaymentCarrier | undefined> {
  const resume = protectedResumeToken(request, runtime);
  if (!resume) return undefined;
  // A replay arrives after the flow has left offer-review. Booking alone can
  // mint the current branded payment carrier from token material; never
  // reconstruct it in the route from browser data or a stale prior carrier.
  const paymentRepository = bookingPaymentRepository(
    site.composition.services(site.contribution)
  );
  const payment = await paymentRepository.resolvePublicPaymentResumeToken(
    resume.token,
    locale
  );
  if (payment?.carrier)
    return Object.freeze({
      carrier: payment.carrier,
      rawToken: resume.rawToken,
      awaitingPayment: payment.status.state === 'awaiting-payment'
    });
  const resolved = await runtime.resume.resolvePublicReservationResume(
    resume.token,
    locale
  );
  // Thrown to the start's own handling of a dependency it could not reach.
  if (bookingLookupUnavailable(resolved))
    throw new Error('The Booking resume lookup is unavailable.');
  const carrier =
    resolved.ok && typeof resolved.data === 'object' && resolved.data !== null
      ? carrierFrom(
          (resolved.data as unknown as Record<string, unknown>).carrier
        )
      : undefined;
  return carrier
    ? Object.freeze({
        carrier,
        rawToken: resume.rawToken,
        awaitingPayment: false
      })
    : undefined;
}

async function redirectToCollection(
  event: RequestEvent,
  locale: string,
  carrier: BookingPublicReservationResumeCarrier,
  runtime: BookingPublicPaymentRuntime,
  options: BookingPaymentStartOptions
): Promise<Response> {
  const collection = options.composition.container.resolve(
    paymentCollectionCapabilityV2
  );
  const handoff = await runtime.payment.coordinator.collect(
    carrier,
    collection
  );
  if (handoff.kind !== 'redirect') {
    const target = options.handoffTarget?.({ handoff, locale });
    if (target !== undefined) {
      // The site supplies this path, and a redirect answers every guest, so
      // it may not leave the site. Browsers read a backslash as a slash, and
      // URL parsing drops tabs and line breaks, so "/\t/host" would become
      // "//host": refuse those and every other control character.
      if (
        !target.startsWith('/') ||
        target.startsWith('//') ||
        target.includes('\\') ||
        [...target].some((character) => {
          const code = character.charCodeAt(0);
          return code < 0x20 || code === 0x7f;
        })
      ) {
        throw new TypeError(
          'The booking handoffTarget must be a site path starting with a single "/".'
        );
      }
      redirect(303, target);
    }
    // A bank transfer is collected without a hosted page: the payment page
    // shows it, so its guest goes there without a notice.
    return startFailure(
      event.request,
      locale,
      handoff.kind === 'retry'
        ? 'retry'
        : handoff.kind === 'rejected'
          ? 'refused'
          : undefined,
      new Response(null, { status: handoff.kind === 'retry' ? 503 : 400 })
    );
  }
  try {
    await options.beforeHostedRedirect?.(event);
  } catch {
    // The hosted checkout already exists; a failing hook must not keep the
    // guest from it. One fixed line, the error is not read.
    console.error(
      '[carlinacms.booking.public] beforeHostedRedirect failed; redirecting anyway.'
    );
  }
  // The adapter validates the allowlisted Checkout origin; the route receives
  // the URL only as a stack-local value and never serializes it into a replay.
  // SvelteKit refuses a redirect to another origin unless it is told.
  redirect(303, handoff.url, { external: true });
}

/**
 * `POST /[locale]/booking/payment/start`: the only browser payment command in
 * this profile. The form contains exactly the shared CSRF/idempotency envelope
 * and the site's extra fields; all payment facts stay behind the opaque
 * HttpOnly Booking resume cookie and server capability boundary.
 */
export function createBookingPaymentStart(options: BookingPaymentStartOptions) {
  assertBookingPublicExtraFields(options.extraFields ?? []);
  return async function POST(event: RequestEvent): Promise<Response> {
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
      return startUnavailable(event.request, locale);
    }
    if (!installed) {
      return new Response(null, {
        status: 404,
        headers: { 'cache-control': 'no-store' }
      });
    }

    let runtime: BookingPublicPaymentRuntime;
    let current: CurrentPaymentCarrier | undefined;
    let guarded: Awaited<ReturnType<typeof guardPublicProtocolRequest>>;
    try {
      const resolved = bookingPublicReservationRuntime(
        options.composition.services(options.contribution)
      );
      // Booking is listed with payments here; without the payment steps, or a
      // hosted collection policy when the site does not choose a collection
      // itself (provider switched off), the route is unavailable.
      if (!hasPaymentSteps(resolved))
        throw new Error('Booking public payment steps are not composed.');
      if (!options.collectionFor && !hasHostedPaymentSteps(resolved))
        throw new Error('Booking public payment steps are not composed.');
      runtime = resolved;
      current = await currentCarrier(event.request, locale, runtime, options);
      if (!current)
        return startFailure(
          event.request,
          locale,
          'refused',
          new Response(null, { status: 400 })
        );
      const csrfCookie =
        runtime.configuration.publicCsrfProtector.cookieOptions();
      const paymentRepository = bookingPaymentRepository(
        options.composition.services(options.contribution)
      );
      const abuse = bookingAbuseProtection(
        options.composition.services(options.contribution)
      );
      const ports = createDatabaseBackedPublicProtocolGuardPorts({
        database: options.database() as unknown as PublicProtocolDatabase,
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
          proof.kind ===
            BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND &&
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
          registry: options.operationRegistry(),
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
      return startUnavailable(event.request, locale);
    }

    if (!guarded.ok) {
      const inProgress = publicProtocolRequestIsInProgress(guarded);
      // A claim stays in progress when its request stopped after Booking had
      // committed the payment step but before the response was stored. Nothing
      // is left to decide then: the committed step has already passed the abuse
      // proof. Collecting again reaches the same attempt, also beside a request
      // that is still running, because Booking gives every collection of one
      // payment the same idempotency key.
      if (
        current &&
        ((guarded.replayed && safeSuccess(guarded.response)) ||
          (inProgress && current.awaitingPayment))
      ) {
        event.cookies.set(
          runtime!.configuration.publicResume.cookie.name,
          current.rawToken,
          runtime!.configuration.publicResume.cookie
        );
        return redirectToCollection(
          event,
          locale,
          current.carrier,
          runtime!,
          options
        );
      }
      // A replayed refusal stays one, and so does a changed submission under
      // a used key. Anything else a fresh form may pass.
      return startFailure(
        event.request,
        locale,
        inProgress
          ? 'pending'
          : guarded.replayed || guarded.response.status === 409
            ? 'refused'
            : 'retry',
        guarded.response
      );
    }
    const prepared = guarded;

    /** Ends the claim for good: the same submission replays this refusal. */
    const refuse = async (): Promise<Response> => {
      const response = await completePublicProtocolRequest(prepared, {
        ok: false
      });
      return startFailure(
        event.request,
        locale,
        response.status === 503 ? 'retry' : 'refused',
        response
      );
    };
    /** Releases the claim, so the same submission may run again. */
    const release = async (): Promise<Response> => {
      // Read before the release consumes the request.
      const key = publicProtocolBrowserRetryKey(prepared);
      const released = await retryPublicProtocolRequest(
        prepared,
        createPublicProtocolTransientFailure()
      );
      // Only a claim that was given up answers with a retry time. The key of
      // one that could not be is still held, so the form needs a new one.
      const response = startFailure(
        event.request,
        locale,
        released.headers.has('retry-after') ? 'released' : 'retry',
        released
      );
      // The page that follows the redirect posts the released claim's key
      // again, whatever another tab has put in the cookie since.
      if (response.status === 303 && key)
        setPaymentClaim(event.cookies, runtime!, key);
      return response;
    };

    const form = await parsePublicProtocolFormBody(guarded);
    if (!form.ok)
      return startFailure(event.request, locale, 'retry', form.response);
    // Only the form's shape is checked before recovery; the site's parsers run
    // once it is known that no earlier attempt committed, so a lookup that
    // answers differently now cannot refuse a committed payment step.
    const fields = options.extraFields ?? [];
    const split = splitBookingPublicExtraFields(form.value, fields);
    if (!split || split.entries.length !== 0 || !current) return refuse();

    // A prior process can commit Booking's payment transition before it writes
    // the guard response. Recover only the proof bound to this exact original
    // payment claim; never invoke preparation with the newly advanced carrier.
    let recovered: boolean;
    try {
      const proof = createBookingPublicReservationPaymentHandoffProof(
        current.carrier
      );
      const paymentRepository = bookingPaymentRepository(
        options.composition.services(options.contribution)
      );
      recovered = await paymentRepository.verifyPublicPaymentResumeHandoff({
        proofId: proof.id,
        proofKind: proof.kind,
        protocolId: BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID,
        correlationId: guarded.correlationId
      });
    } catch {
      // Nothing ran under this claim. A released one keeps its correlation, so
      // the same submission still recovers an earlier commit.
      return release();
    }
    if (recovered) {
      const completed = await completePublicProtocolRequest(guarded, {
        ok: true,
        response: { status: 200, body: { result: { code: 'payment_ready' } } },
        durableHandoffProof: createBookingPublicReservationPaymentHandoffProof(
          current.carrier
        )
      });
      if (!safeSuccess(completed))
        return startFailure(event.request, locale, 'retry', completed);
      event.cookies.set(
        runtime!.configuration.publicResume.cookie.name,
        current.rawToken,
        runtime!.configuration.publicResume.cookie
      );
      return redirectToCollection(
        event,
        locale,
        current.carrier,
        runtime!,
        options
      );
    }

    let values: BookingPublicExtraFieldValues | undefined;
    try {
      values = await parseBookingPublicExtraFields(split, fields, {
        event,
        runtime: runtime!,
        locale
      });
    } catch {
      // A site's parser threw: a temporary failure of the site lookup, so the
      // same submission may retry under the released claim.
      return release();
    }
    if (!values) return refuse();

    const hosted = runtime!.payment.collectionSelection;
    let collection: BookingPaymentCollectionSelection | null | undefined;
    try {
      collection = options.collectionFor
        ? await options.collectionFor({
            event,
            runtime: runtime!,
            locale,
            fields: values,
            hosted,
            carrier: current.carrier
          })
        : hosted;
    } catch {
      // The site's choice threw: a temporary failure, retry the submission.
      return release();
    }
    if (!collection) return refuse();

    let result: BookingPublicReservationPaymentResult;
    try {
      result =
        await invokeGuardedPublicProtocolOperation<BookingPublicReservationPaymentResult>(
          guarded,
          {
            entries: split.entries,
            carrier: current.carrier,
            collection
          }
        );
    } catch (cause) {
      // Only the installation binding's nominal branded cause can release a
      // durable claim. Provider text and arbitrary exceptions remain terminal.
      return isBookingPublicPaymentTransientFailure(cause)
        ? release()
        : refuse();
    }
    if (
      !result ||
      result.ok !== true ||
      result.data.code !== 'payment_ready' ||
      result.data.durableHandoffProof.kind !==
        BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND
    ) {
      return refuse();
    }

    const completed = await completePublicProtocolRequest(guarded, {
      ok: true,
      response: { status: 200, body: { result: { code: 'payment_ready' } } },
      durableHandoffProof: result.data.durableHandoffProof
    });
    if (!safeSuccess(completed))
      return startFailure(event.request, locale, 'retry', completed);

    const advanced = advanceCarrier(current.carrier);
    event.cookies.set(
      runtime!.configuration.publicResume.cookie.name,
      current.rawToken,
      runtime!.configuration.publicResume.cookie
    );
    return redirectToCollection(event, locale, advanced, runtime!, options);
  };
}

/** The payment statuses the page has copy for: the payment's state or ready. */
export type BookingPaymentPagePresentationStatus =
  BookingPublicReservationPaymentStatus['state'] | 'ready';

/**
 * The payment page's options. `presentation` is the site's copy for the
 * status the page shows. The page gets it as `paymentPresentation`, because a
 * layout may already return its theme and brand as `presentation`. A site that
 * keeps its own payment page passes its own function.
 */
export interface BookingPaymentPageFactoryOptions<
  TPresentation,
  TDecorate extends Record<string, unknown> = Record<never, never>,
  TSiteView extends Record<string, unknown> = never
> extends BookingPaymentPageOptions<TDecorate, TSiteView> {
  readonly presentation: (
    locale: string,
    status: BookingPaymentPagePresentationStatus
  ) => TPresentation;
}

/**
 * `GET /[locale]/booking/payment`: a fresh SSR boundary prevents an old
 * details submission from becoming a payment command. Only standard
 * CSRF/idempotency transport reaches the payment start. `notice` says why the
 * start sent the guest back; see `BookingPaymentPageNotice`.
 */
export function createBookingPaymentPage<
  TPresentation,
  TDecorate extends Record<string, unknown> = Record<never, never>,
  TSiteView extends Record<string, unknown> = never
>(
  options: BookingPaymentPageFactoryOptions<TPresentation, TDecorate, TSiteView>
) {
  return async function load(event: RequestEvent) {
    const { cookies, params, request, setHeaders } = event;
    setHeaders({
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow'
    });
    const locale = params.locale;
    if (typeof locale !== 'string' || !LOCALE.test(locale))
      throw error(404, 'Not found.');
    let runtime: BookingPublicReservationRuntime;
    const startNotice = startNoticeFrom(event.url);
    const notice: BookingPaymentPageNotice | null =
      startNotice === 'released' ? 'retry' : (startNotice ?? null);
    try {
      if (!(await getSiteLocale(locale))) throw error(404, 'Not found.');
      const services = bookingPublicServices(
        options,
        'Payment is temporarily unavailable.'
      );
      runtime = bookingPublicReservationRuntime(services);
      const abuse = bookingAbuseProtection(services);
      // With nothing left to resolve the page is a 404, except for a guest the
      // start has just sent back: they are told the step is over.
      const ended = async () => {
        if (!startNotice) throw error(404, 'Not found.');
        return view(
          event,
          runtime,
          locale,
          'needs-assistance',
          {
            locale,
            action: null,
            csrfToken: null,
            idempotencyKey: null,
            transportFields: BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
            paymentPresentation: options.presentation(
              locale,
              'needs-assistance'
            ),
            notice: 'ended' as BookingPaymentPageNotice | null
          },
          options
        );
      };
      const resume = protectedResumeToken(request, runtime);
      if (!resume) return await ended();
      const paymentRepository = bookingPaymentRepository(services);
      const payment = await paymentRepository.resolvePublicPaymentResumeToken(
        resume.token,
        locale
      );
      if (payment) {
        const status = payment.status.state;
        const siteView = await options.siteCollectionView?.({
          event,
          runtime,
          locale,
          payment
        });
        if (siteView) {
          // Built only for a returned view, so `presentation` runs once and
          // only for the branch the page shows.
          const siteData: BookingPaymentPageSiteData<TPresentation> = {
            locale,
            action: null,
            csrfToken: null,
            idempotencyKey: null,
            transportFields: BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
            paymentPresentation: options.presentation(locale, status),
            notice
          };
          return Object.freeze(
            mergeBookingPublicData(siteData, siteView)
          ) as BookingPublicMergedData<
            BookingPaymentPageSiteData<TPresentation>,
            NoInfer<TSiteView>
          >;
        }
        const idempotencyKey = cookies.get(PAYMENT_CLAIM_COOKIE);
        if (
          status !== 'awaiting-payment' ||
          !payment.carrier ||
          typeof idempotencyKey !== 'string' ||
          !IDEMPOTENCY_KEY.test(idempotencyKey)
        ) {
          return await view(
            event,
            runtime,
            locale,
            'needs-assistance',
            {
              locale,
              action: null,
              csrfToken: null,
              idempotencyKey: null,
              transportFields: BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
              paymentPresentation: options.presentation(
                locale,
                status === 'awaiting-payment' ? 'needs-assistance' : status
              ),
              // While the obligation is still being bound the start answers
              // `retry`; every other status here speaks for itself.
              notice: status === 'processing' ? notice : null
            },
            options
          );
        }
        const csrfCookie =
          runtime.configuration.publicCsrfProtector.cookieOptions();
        const csrfToken = runtime.configuration.publicCsrfProtector.issue();
        cookies.set(csrfCookie.name, csrfToken, csrfCookie);
        return await view(
          event,
          runtime,
          locale,
          'awaiting-payment',
          {
            locale,
            action: `/${encodeURIComponent(locale)}/booking/payment/start`,
            csrfToken,
            idempotencyKey,
            transportFields: BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
            abuseChallengeUrl: abuse.challengeUrl(
              locale,
              BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID
            ),
            abuseFallbackHref: abuse.fallbackHref(locale),
            paymentPresentation: options.presentation(
              locale,
              'awaiting-payment'
            ),
            notice
          },
          options
        );
      }
      const resolved = await runtime.resume.resolvePublicReservationResume(
        resume.token,
        locale
      );
      const review =
        resolved.ok &&
        typeof resolved.data === 'object' &&
        resolved.data !== null
          ? projectBookingPublicReservationResumeReview(
              (resolved.data as { review?: unknown }).review
            )
          : undefined;
      const preparation =
        resolved.ok &&
        typeof resolved.data === 'object' &&
        resolved.data !== null
          ? (resolved.data as { preparation?: unknown }).preparation
          : undefined;
      const carrier =
        resolved.ok &&
        typeof resolved.data === 'object' &&
        resolved.data !== null
          ? (resolved.data as { carrier?: unknown }).carrier
          : undefined;
      if (
        !review ||
        review.nextAction !== 'begin-payment' ||
        !preparation ||
        typeof preparation !== 'object' ||
        (preparation as { state?: unknown }).state !== 'prepared' ||
        !isBookingPublicReservationResumeCarrier(carrier)
      ) {
        // A lookup that failed for now says nothing about the step being over.
        if (bookingLookupUnavailable(resolved))
          throw error(503, 'Payment is temporarily unavailable.');
        return await ended();
      }
      // An earlier submission is still being processed. A form now would post
      // a new key beside it, so the guest is asked to look again instead.
      if (notice === 'pending') {
        return await view(
          event,
          runtime,
          locale,
          'prepared',
          {
            locale,
            action: null,
            csrfToken: null,
            idempotencyKey: null,
            transportFields: BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
            paymentPresentation: options.presentation(locale, 'ready'),
            notice
          },
          options,
          review
        );
      }
      const csrfCookie =
        runtime.configuration.publicCsrfProtector.cookieOptions();
      const csrfToken = runtime.configuration.publicCsrfProtector.issue();
      cookies.set(csrfCookie.name, csrfToken, csrfCookie);
      const claimed =
        startNotice === 'released'
          ? cookies.get(PAYMENT_CLAIM_COOKIE)
          : undefined;
      const idempotencyKey =
        claimed && IDEMPOTENCY_KEY.test(claimed) ? claimed : randomUUID();
      setPaymentClaim(cookies, runtime, idempotencyKey);
      return await view(
        event,
        runtime,
        locale,
        'prepared',
        {
          locale,
          action: `/${encodeURIComponent(locale)}/booking/payment/start`,
          csrfToken,
          idempotencyKey,
          transportFields: BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
          abuseChallengeUrl: abuse.challengeUrl(
            locale,
            BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID
          ),
          abuseFallbackHref: abuse.fallbackHref(locale),
          paymentPresentation: options.presentation(locale, 'ready'),
          notice
        },
        options,
        review
      );
    } catch (cause) {
      // The page's own 404s, and SvelteKit's `redirect` or `error` from a site
      // hook, pass through as from any `load`; anything else is a 503.
      if (isHttpError(cause) || isRedirect(cause)) throw cause;
      throw error(503, 'Payment is temporarily unavailable.');
    }
  };
}

/**
 * Calls the site's `decorate` hook, if any, with the branch's view and merges
 * its result over it. The merge's type is the branch data with the hook's
 * fields, so the page's load data carries them.
 */
async function view<
  TData extends Record<string, unknown>,
  TDecorate extends Record<string, unknown>
>(
  event: RequestEvent,
  runtime: BookingPublicReservationRuntime,
  locale: string,
  branch: BookingPaymentPageBranch,
  data: TData,
  options: Pick<BookingPaymentPageOptions<TDecorate>, 'decorate'>,
  review?: BookingPublicReservationResumeReview
): Promise<BookingPublicMergedData<TData, NoInfer<TDecorate>>> {
  if (!options.decorate)
    return Object.freeze(data) as BookingPublicMergedData<
      TData,
      NoInfer<TDecorate>
    >;
  return Object.freeze(
    mergeBookingPublicData(
      data,
      await options.decorate({ event, runtime, locale, branch, data, review })
    )
  ) as BookingPublicMergedData<TData, NoInfer<TDecorate>>;
}
