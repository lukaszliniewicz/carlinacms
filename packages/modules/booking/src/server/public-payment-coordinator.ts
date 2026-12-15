import {
  normalizePaymentCollectionRequestV2,
  type PaymentCollectionContractV2
} from '@carlinacms/core/private-domain-capabilities';
import { BOOKING_PUBLIC_RESERVATION_PAYMENT_COMPLETION_CODE } from '../public/contracts';
import type {
  BookingPublicReservationCommandContext,
  BookingPublicReservationPaymentResult,
  BookingPublicReservationPaymentSubmitter
} from './public-operation';
import {
  createBookingPublicReservationPaymentHandoffProof,
  isBookingPublicReservationResumeCarrier,
  type BookingPublicReservationResumeCarrier
} from './public-reservation-resume';
import {
  isBookingPaymentCollectionSelection,
  type BookingPaymentCollectionSelection
} from './payment-collection';
import type { createBookingPaymentRepository } from './payment-repository';

const CONTEXT_KEYS = ['correlationId', 'idempotencyKey', 'receivedAt'] as const;
const CORRELATION = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;
const MAX_CHECKOUT_ORIGINS = 8;
const transientCauses = new WeakSet<object>();

type BookingPaymentRepository = ReturnType<
  typeof createBookingPaymentRepository
>;

export interface BookingPublicPaymentCoordinator {
  readonly submitter: BookingPublicReservationPaymentSubmitter;
  /**
   * Resolve the already-advanced server carrier and initiate its stable
   * collection request. The hosted URL is request-local and never returned by
   * the public operation or persisted replay envelope.
   */
  collect(
    carrier: BookingPublicReservationResumeCarrier,
    paymentCollection: PaymentCollectionContractV2
  ): Promise<
    | Readonly<{ readonly kind: 'redirect'; readonly url: string }>
    | Readonly<{ readonly kind: 'bank-transfer' }>
    | Readonly<{ readonly kind: 'retry' }>
    | Readonly<{ readonly kind: 'rejected' }>
  >;
}

function plain(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function validContext(
  value: unknown
): value is BookingPublicReservationCommandContext {
  return (
    plain(value) &&
    Object.keys(value).length === CONTEXT_KEYS.length &&
    CONTEXT_KEYS.every((key) => Object.hasOwn(value, key)) &&
    typeof value.correlationId === 'string' &&
    CORRELATION.test(value.correlationId) &&
    typeof value.idempotencyKey === 'string' &&
    CORRELATION.test(value.idempotencyKey) &&
    typeof value.receivedAt === 'string' &&
    TIMESTAMP.test(value.receivedAt)
  );
}

function validCheckoutOrigins(value: unknown): value is readonly string[] {
  // An empty list is valid: it rejects every redirect, which is right for an
  // installation without a hosted provider.
  return (
    Array.isArray(value) &&
    value.length <= MAX_CHECKOUT_ORIGINS &&
    value.every((origin) => {
      if (typeof origin !== 'string') return false;
      try {
        const url = new URL(origin);
        return url.protocol === 'https:' && url.origin === origin;
      } catch {
        return false;
      }
    })
  );
}

function validCheckoutUrl(
  value: unknown,
  checkoutOrigins: ReadonlySet<string>
): value is string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 2_048 ||
    value.trim() !== value
  )
    return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      // Hosted Checkout uses an opaque fragment; preserve the adapter's URL.
      checkoutOrigins.has(url.origin)
    );
  } catch {
    return false;
  }
}

function transientFailure(): never {
  const cause = Object.freeze(Object.create(null)) as object;
  transientCauses.add(cause);
  throw cause;
}

/** Only this coordinator may opt a guarded payment command into retry release. */
export function isBookingPublicPaymentTransientFailure(
  cause: unknown
): boolean {
  return (
    typeof cause === 'object' && cause !== null && transientCauses.has(cause)
  );
}

/**
 * Installation-only public-payment binding. It never accepts browser payment
 * facts, does only one inline obligation bind, and leaves durable work as the
 * recovery authority for every other item or failure window.
 */
export function createBookingPublicPaymentCoordinator(options: {
  readonly repository: BookingPaymentRepository;
  /**
   * Origins of the hosted payment pages a redirect may lead to; the payment
   * provider integration supplies them.
   */
  readonly checkoutOrigins: readonly string[];
}): BookingPublicPaymentCoordinator {
  if (
    !plain(options) ||
    Object.keys(options).length !== 2 ||
    typeof options.repository !== 'object' ||
    options.repository === null ||
    typeof options.repository.preparePublicPaymentResume !== 'function' ||
    typeof options.repository.provisionAndBindObligation !== 'function' ||
    typeof options.repository.resolvePublicPaymentResume !== 'function' ||
    !validCheckoutOrigins(options.checkoutOrigins)
  ) {
    throw new TypeError(
      'Booking public payment coordinator configuration is invalid.'
    );
  }
  const checkoutOrigins: ReadonlySet<string> = new Set(options.checkoutOrigins);

  const submitter: BookingPublicReservationPaymentSubmitter = Object.freeze({
    async submit(
      context: BookingPublicReservationCommandContext,
      carrier: BookingPublicReservationResumeCarrier,
      collection: BookingPaymentCollectionSelection
    ): Promise<BookingPublicReservationPaymentResult> {
      if (
        !validContext(context) ||
        !isBookingPublicReservationResumeCarrier(carrier) ||
        !isBookingPaymentCollectionSelection(collection)
      ) {
        return Object.freeze({ ok: false as const });
      }
      let prepared: Awaited<
        ReturnType<BookingPaymentRepository['preparePublicPaymentResume']>
      >;
      try {
        prepared = await options.repository.preparePublicPaymentResume({
          carrier,
          collection,
          // The payment protocol gets its own durable correlation. The carrier
          // retains the prior offer correlation as immutable lineage only.
          paymentCorrelationId: context.correlationId
        });
      } catch {
        return transientFailure();
      }
      if (prepared.kind === 'unavailable') return transientFailure();
      if (prepared.kind !== 'created' && prepared.kind !== 'replayed') {
        return Object.freeze({ ok: false as const });
      }

      // One immediate attempt is enough to make the first payment collectable
      // in the common case. The transaction already queued every item, so a
      // second request-loop or a provider retry here would compete with the
      // durable recovery worker.
      const first = prepared.value.items[0];
      if (first) {
        let provisioned: Awaited<
          ReturnType<BookingPaymentRepository['provisionAndBindObligation']>
        >;
        try {
          provisioned = await options.repository.provisionAndBindObligation(
            first.itemId
          );
        } catch {
          return transientFailure();
        }
        if (provisioned.kind === 'unavailable') return transientFailure();
      }

      return Object.freeze({
        ok: true as const,
        data: Object.freeze({
          code: BOOKING_PUBLIC_RESERVATION_PAYMENT_COMPLETION_CODE,
          durableHandoffProof:
            createBookingPublicReservationPaymentHandoffProof(carrier)
        })
      });
    }
  });

  return Object.freeze({
    submitter,
    async collect(
      carrier: BookingPublicReservationResumeCarrier,
      paymentCollection: PaymentCollectionContractV2
    ) {
      if (
        !isBookingPublicReservationResumeCarrier(carrier) ||
        !plain(paymentCollection) ||
        typeof paymentCollection.initiateCollection !== 'function'
      ) {
        return Object.freeze({ kind: 'rejected' as const });
      }
      let resolution: Awaited<
        ReturnType<BookingPaymentRepository['resolvePublicPaymentResume']>
      >;
      try {
        resolution =
          await options.repository.resolvePublicPaymentResume(carrier);
      } catch {
        return Object.freeze({ kind: 'retry' as const });
      }
      if (!resolution) return Object.freeze({ kind: 'rejected' as const });
      if (resolution.collection?.method === 'bank-transfer') {
        return resolution.collectable
          ? Object.freeze({ kind: 'bank-transfer' as const })
          : resolution.status.state === 'processing' ||
              resolution.status.state === 'awaiting-payment'
            ? Object.freeze({ kind: 'retry' as const })
            : Object.freeze({ kind: 'rejected' as const });
      }
      if (!resolution.collectable) {
        // Only active durable binding/processing can make a later retry useful.
        // Terminal or reconciled states must never turn an exact replay into an
        // endless generic 503 loop.
        return resolution.status.state === 'processing' ||
          resolution.status.state === 'awaiting-payment'
          ? Object.freeze({ kind: 'retry' as const })
          : Object.freeze({ kind: 'rejected' as const });
      }

      let collection: Awaited<
        ReturnType<PaymentCollectionContractV2['initiateCollection']>
      >;
      try {
        collection = await paymentCollection.initiateCollection(
          normalizePaymentCollectionRequestV2({
            obligationId: resolution.collectable.obligationId,
            amountMinor: resolution.collectable.amountMinor,
            currency: resolution.collectable.currency,
            idempotencyKey: resolution.collectable.idempotencyKey,
            collectionDeadlineAt: resolution.collectable.deadlineAt,
            correlationId: resolution.collectable.correlationId
          })
        );
      } catch {
        return Object.freeze({ kind: 'retry' as const });
      }
      if (!collection.ok) {
        return Object.freeze({
          kind: collection.error.retryable
            ? ('retry' as const)
            : ('rejected' as const)
        });
      }
      const action = collection.value.hostedAction;
      return action.kind === 'redirect' &&
        validCheckoutUrl(action.url, checkoutOrigins)
        ? Object.freeze({ kind: 'redirect' as const, url: action.url })
        : Object.freeze({ kind: 'rejected' as const });
    }
  });
}
