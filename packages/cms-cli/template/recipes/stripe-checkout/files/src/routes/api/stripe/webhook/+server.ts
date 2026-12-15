import {
  completePublicProtocolRequest,
  createPublicProtocolTransientFailure,
  guardPublicProtocolRequest,
  invokeGuardedPublicProtocolOperation,
  retryPublicProtocolRequest
} from '@carlinacms/sveltekit/server/operations/public-protocol';
import {
  createDatabaseBackedPublicProtocolGuardPorts,
  type PublicProtocolDatabase
} from '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure';
import {
  STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
  STRIPE_WEBHOOK_MAX_BODY_BYTES,
  createStripeWebhookDurableHandoffVerifier,
  isStripeWebhookTransientFailure,
  readStripeWebhookRawBody,
  stripeVerifiedWebhookIdentity,
  verifyStripeWebhookSignature,
  type StripeWebhookReceiveResult
} from '@carlinacms/integration-stripe-checkout/server';
import { bookingPublicReservationRuntime } from '@carlinacms/module-booking/server/contribution';
import { siteComposition } from '$lib/site/server/composition';
import {
  booking,
  stripeCheckout
} from '$lib/site/server/selected-contributions';
import { getSiteDatabase } from '$lib/site/server/site-database';
import { getOperationRegistry } from '$lib/site/server/operations';
import type { RequestHandler } from './$types';

const noStore = (status: number) =>
  new Response(null, {
    status,
    headers: { 'cache-control': 'no-store' }
  });

/**
 * Stripe's signature is checked over the original byte sequence before the
 * universal guard receives a reconstructed request. This route has no browser
 * authentication, locale, or browser-return semantics.
 */
export const POST: RequestHandler = async (event) => {
  const raw = await readStripeWebhookRawBody(
    event.request,
    STRIPE_WEBHOOK_MAX_BODY_BYTES
  );
  if (!raw.ok) return noStore(raw.code === 'oversized' ? 413 : 400);

  let verification;
  try {
    const checkout = siteComposition.services(stripeCheckout);
    verification = verifyStripeWebhookSignature({
      stripe: checkout.client,
      payload: raw.body,
      signature: event.request.headers.get('stripe-signature') ?? '',
      secretRing: checkout.webhookSecretRing,
      maxBodyBytes: STRIPE_WEBHOOK_MAX_BODY_BYTES
    });
  } catch {
    // Local endpoint configuration is recoverable operational state. Never
    // acknowledge an event that could not be checked under the configured
    // mode/secret contract; the provider may redeliver after repair.
    return noStore(503);
  }
  if (!verification.ok)
    return noStore(verification.error.code === 'oversized' ? 413 : 400);
  const identity = stripeVerifiedWebhookIdentity(verification);
  if (!identity) return noStore(400);

  try {
    const bookingRuntime = bookingPublicReservationRuntime(
      siteComposition.services(booking)
    );
    const database = getSiteDatabase();
    const ports = createDatabaseBackedPublicProtocolGuardPorts({
      database: database as unknown as PublicProtocolDatabase,
      canonicalOrigin: bookingRuntime.configuration.publicCanonicalOrigin,
      allowLoopbackHttpDevelopment:
        bookingRuntime.configuration.publicAllowsLoopbackHttpDevelopment,
      policies: {
        [STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID]: {
          windowSeconds: 60,
          maxRequests: 120,
          idempotencyTtlSeconds: 7 * 24 * 60 * 60,
          maxRetryAfterSeconds: 60
        }
      },
      keyedProtector: bookingRuntime.configuration.publicProtocolKeyedProtector,
      durableHandoffVerifier: createStripeWebhookDurableHandoffVerifier(
        database as any
      )
    });
    // The guard owns bounded body hashing and idempotency. Recreate the body
    // only from the verified bytes; `Content-Length` is intentionally ignored.
    const guardedBody = new Uint8Array(raw.body.byteLength);
    guardedBody.set(raw.body);
    const guardedRequest = new Request(event.request.url, {
      method: 'POST',
      headers: new Headers(event.request.headers),
      body: guardedBody.buffer
    });
    const guarded = await guardPublicProtocolRequest(
      {
        request: guardedRequest,
        operationId: STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
        registry: getOperationRegistry(),
        partition: 'stripe:webhook',
        idempotencyKey: identity.idempotencyKey,
        maxBodyBytes: STRIPE_WEBHOOK_MAX_BODY_BYTES,
        acceptedContentTypes: ['application/json'],
        cookieAuthenticated: false,
        signature: {
          verified: true,
          protocolId: STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
          keyId: identity.secretVersion
        }
      },
      ports
    );
    if (!guarded.ok) return guarded.response;
    try {
      const received =
        await invokeGuardedPublicProtocolOperation<StripeWebhookReceiveResult>(
          guarded,
          {
            verification
          }
        );
      return await completePublicProtocolRequest(guarded, {
        ok: true,
        response: {
          status: 200,
          body: { result: { code: received.code } }
        },
        durableHandoffProof: received.proof
      });
    } catch (error) {
      if (isStripeWebhookTransientFailure(error)) {
        return await retryPublicProtocolRequest(
          guarded,
          createPublicProtocolTransientFailure()
        );
      }
      return await completePublicProtocolRequest(guarded, { ok: false });
    }
  } catch {
    return noStore(503);
  }
};
