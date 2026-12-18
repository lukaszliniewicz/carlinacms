import type {
  SiteComposition,
  SiteContribution
} from '@carlinacms/sveltekit/server/composition';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import {
  completePublicProtocolRequest,
  createPublicProtocolTransientFailure,
  guardPublicProtocolRequest,
  invokeGuardedPublicProtocolOperation,
  retryPublicProtocolRequest
} from '@carlinacms/sveltekit/server/operations/public-protocol';
import {
  createDatabaseBackedPublicProtocolGuardPorts,
  type PublicProtocolDatabase,
  type PublicProtocolKeyedProtector
} from '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure';
import type { StripeCheckoutServices } from './contribution';
import {
  STRIPE_WEBHOOK_MAX_BODY_BYTES,
  stripeVerifiedWebhookIdentity,
  verifyStripeWebhookSignature
} from './adapter';
import { STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID } from './definition';
import {
  createStripeWebhookDurableHandoffVerifier,
  isStripeWebhookTransientFailure,
  readStripeWebhookRawBody,
  type StripeWebhookReceiveResult
} from './webhook-ingress';

/** What the public protocol guard needs to know about the site. */
export interface StripeWebhookProtocolSettings {
  readonly canonicalOrigin: string;
  readonly allowLoopbackHttpDevelopment: boolean;
  readonly keyedProtector: PublicProtocolKeyedProtector;
}

export interface StripeWebhookRouteOptions {
  readonly composition: Pick<SiteComposition, 'services'>;
  /** The site's selected Stripe Checkout contribution. */
  readonly contribution: SiteContribution<unknown, StripeCheckoutServices>;
  /**
   * The public protocol settings the site already configured for its guest
   * flow, read on each event. Booking's runtime configuration has them.
   */
  readonly protocol: () => StripeWebhookProtocolSettings;
  /** The installation database, read on each event. */
  readonly database: () => unknown;
  /** The site's operation registry, read on each event. */
  readonly operationRegistry: () => ServerOperationRegistry;
  /**
   * Runs before the body is read. A site that has switched online payments
   * off answers the provider with a 503, so the provider retries, by
   * returning false. A gate that throws answers 503 as well.
   */
  readonly gate?: () => boolean | Promise<boolean>;
}

export interface StripeWebhookRouteEvent {
  readonly request: Request;
}

const noStore = (status: number) =>
  new Response(null, {
    status,
    headers: { 'cache-control': 'no-store' }
  });

/**
 * `POST /api/stripe/webhook`. Stripe's signature is checked over the original
 * byte sequence before the universal guard receives a reconstructed request.
 * The route has no browser authentication, locale or browser-return semantics.
 */
export function createStripeWebhookRoute(options: StripeWebhookRouteOptions) {
  return async function POST(
    event: StripeWebhookRouteEvent
  ): Promise<Response> {
    if (options.gate) {
      try {
        if (!(await options.gate())) return noStore(503);
      } catch {
        return noStore(503);
      }
    }
    const raw = await readStripeWebhookRawBody(
      event.request,
      STRIPE_WEBHOOK_MAX_BODY_BYTES
    );
    if (!raw.ok) return noStore(raw.code === 'oversized' ? 413 : 400);

    let verification;
    try {
      const checkout = options.composition.services(options.contribution);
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
      const protocol = options.protocol();
      const database = options.database();
      const ports = createDatabaseBackedPublicProtocolGuardPorts({
        database: database as unknown as PublicProtocolDatabase,
        canonicalOrigin: protocol.canonicalOrigin,
        allowLoopbackHttpDevelopment: protocol.allowLoopbackHttpDevelopment,
        policies: {
          [STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID]: {
            windowSeconds: 60,
            maxRequests: 120,
            idempotencyTtlSeconds: 7 * 24 * 60 * 60,
            maxRetryAfterSeconds: 60
          }
        },
        keyedProtector: protocol.keyedProtector,
        durableHandoffVerifier: createStripeWebhookDurableHandoffVerifier(
          database as Parameters<
            typeof createStripeWebhookDurableHandoffVerifier
          >[0]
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
          registry: options.operationRegistry(),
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
            { verification }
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
}
