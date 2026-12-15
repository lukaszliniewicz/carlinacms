import { withBookingDurableEffectHeartbeat } from './repository-internals/durable-effect-heartbeat';
import {
  DurableWorkHandlerError,
  DurableWorkLeaseLostError,
  type DurableOutboxJob,
  type DurableWorkHandler,
  type DurableWorkHandlerRegistry
} from '@carlinacms/sveltekit/server/durable-work';

/** Stable, installation-composed Booking durable-work identity. */
export const BOOKING_PAYMENT_PROVISIONING_DURABLE_OWNER =
  'carlinacms.booking' as const;
export const BOOKING_PAYMENT_PROVISIONING_TOPIC =
  'payment-obligation-provisioning' as const;
export const BOOKING_PAYMENT_PROVISIONING_CONTRACT_VERSION =
  'booking-payment-obligation-provisioning-v1' as const;
export const BOOKING_PAYMENT_PROVISIONING_HANDLER_KEY =
  `${BOOKING_PAYMENT_PROVISIONING_DURABLE_OWNER}:${BOOKING_PAYMENT_PROVISIONING_TOPIC}` as const;

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const RETENTION_MILLISECONDS = 365 * 86_400_000;

export interface BookingPaymentProvisioningPayload {
  readonly [key: string]: string;
  readonly contractVersion: typeof BOOKING_PAYMENT_PROVISIONING_CONTRACT_VERSION;
  readonly itemId: string;
}

export interface BookingPaymentProvisioningHandlerRepository {
  provisionAndBindObligation(itemId: string): Promise<{
    readonly kind:
      | 'bound'
      | 'bound-expired'
      | 'expired-unprovisioned'
      | 'replayed'
      | 'conflict'
      | 'not-found'
      | 'unavailable';
  }>;
}

function plainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exactKeys(
  value: Record<string, unknown>,
  keys: readonly string[]
): boolean {
  const expected = new Set(keys);
  const actual = Reflect.ownKeys(value);
  return (
    actual.length === keys.length &&
    actual.every((key) => typeof key === 'string' && expected.has(key)) &&
    actual.every((key) => {
      if (typeof key !== 'string') return false;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return (
        descriptor?.enumerable === true &&
        descriptor.get === undefined &&
        descriptor.set === undefined
      );
    })
  );
}

function safeFailure(): DurableWorkHandlerError {
  return new DurableWorkHandlerError('handler_failed');
}

/** The payload is deliberately PII-free and remains stable across worker retries. */
export function bookingPaymentProvisioningPayload(
  itemId: string
): BookingPaymentProvisioningPayload {
  if (!UUID_V4.test(itemId))
    throw new TypeError(
      'Booking payment provisioning item identity is invalid.'
    );
  return Object.freeze({
    contractVersion: BOOKING_PAYMENT_PROVISIONING_CONTRACT_VERSION,
    itemId
  });
}

export function bookingPaymentProvisioningDeduplicationKey(
  itemId: string
): string {
  bookingPaymentProvisioningPayload(itemId);
  return `booking:payment-provisioning:${itemId}`;
}

/** Keep replay-only recovery available well after the payment hold expires. */
export function bookingPaymentProvisioningRetentionExpiresAt(
  paymentHoldExpiresAt: Date
): Date {
  if (
    !(paymentHoldExpiresAt instanceof Date) ||
    !Number.isFinite(paymentHoldExpiresAt.getTime())
  ) {
    throw new TypeError('Booking payment provisioning deadline is invalid.');
  }
  const retained = new Date(
    paymentHoldExpiresAt.getTime() + RETENTION_MILLISECONDS
  );
  if (
    !Number.isFinite(retained.getTime()) ||
    retained <= paymentHoldExpiresAt ||
    retained > new Date('9999-12-31T23:59:59.999Z')
  ) {
    throw new TypeError(
      'Booking payment provisioning retention deadline is invalid.'
    );
  }
  return retained;
}

export function assertBookingPaymentProvisioningJob(
  job: DurableOutboxJob
): asserts job is DurableOutboxJob & {
  readonly payload: BookingPaymentProvisioningPayload;
} {
  if (
    !plainRecord(job) ||
    job.owner !== BOOKING_PAYMENT_PROVISIONING_DURABLE_OWNER ||
    job.topic !== BOOKING_PAYMENT_PROVISIONING_TOPIC ||
    job.payloadClassification !== 'internal' ||
    job.status !== 'processing' ||
    !plainRecord(job.payload) ||
    !exactKeys(job.payload, ['contractVersion', 'itemId']) ||
    job.payload.contractVersion !==
      BOOKING_PAYMENT_PROVISIONING_CONTRACT_VERSION ||
    !UUID_V4.test(job.payload.itemId as string) ||
    job.deduplicationKey !==
      bookingPaymentProvisioningDeduplicationKey(job.payload.itemId as string)
  ) {
    throw new DurableWorkHandlerError('handler_failed');
  }
}

/**
 * The repository persists the ambiguous `provisioning` fence before it calls
 * the port.  Therefore a duplicate claim, lease loss, or dead-letter replay
 * resumes through `recoverObligation` rather than risking a second create.
 */
export function createBookingPaymentProvisioningHandler(
  repository: BookingPaymentProvisioningHandlerRepository
): DurableWorkHandler {
  if (
    !repository ||
    typeof repository.provisionAndBindObligation !== 'function'
  ) {
    throw new TypeError(
      'Booking payment provisioning requires its repository.'
    );
  }
  return async (context) => {
    assertBookingPaymentProvisioningJob(context.job);
    const itemId = context.job.payload.itemId;
    let outcome: Awaited<
      ReturnType<
        BookingPaymentProvisioningHandlerRepository['provisionAndBindObligation']
      >
    >;
    try {
      outcome = await withBookingDurableEffectHeartbeat(context, () =>
        repository.provisionAndBindObligation(itemId)
      );
    } catch (error) {
      if (
        error instanceof DurableWorkLeaseLostError ||
        error instanceof DurableWorkHandlerError
      )
        throw error;
      throw safeFailure();
    }
    if (
      outcome.kind === 'bound' ||
      outcome.kind === 'bound-expired' ||
      outcome.kind === 'expired-unprovisioned' ||
      outcome.kind === 'replayed'
    )
      return;
    throw safeFailure();
  };
}

export function createBookingPaymentProvisioningHandlerRegistry(
  repository: BookingPaymentProvisioningHandlerRepository
): DurableWorkHandlerRegistry {
  return Object.freeze({
    [BOOKING_PAYMENT_PROVISIONING_HANDLER_KEY]:
      createBookingPaymentProvisioningHandler(repository)
  });
}
