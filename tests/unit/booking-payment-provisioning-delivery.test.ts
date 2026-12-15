import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DurableWorkHandlerError,
  DurableWorkLeaseLostError,
  type DurableOutboxJob
} from '@carlinacms/sveltekit/server/durable-work';
import {
  BOOKING_PAYMENT_PROVISIONING_CONTRACT_VERSION,
  BOOKING_PAYMENT_PROVISIONING_DURABLE_OWNER,
  BOOKING_PAYMENT_PROVISIONING_TOPIC,
  bookingPaymentProvisioningDeduplicationKey,
  bookingPaymentProvisioningPayload,
  bookingPaymentProvisioningRetentionExpiresAt,
  createBookingPaymentProvisioningHandler
} from '../../packages/modules/booking/src/server/payment-provisioning-delivery';

const itemId = '11111111-1111-4111-8111-111111111111';

function job(overrides: Partial<DurableOutboxJob> = {}): DurableOutboxJob {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    owner: BOOKING_PAYMENT_PROVISIONING_DURABLE_OWNER,
    topic: BOOKING_PAYMENT_PROVISIONING_TOPIC,
    payload: bookingPaymentProvisioningPayload(itemId),
    payloadClassification: 'internal',
    payloadHash: 'a'.repeat(64),
    deduplicationKey: bookingPaymentProvisioningDeduplicationKey(itemId),
    status: 'processing',
    attempts: 2,
    maxAttempts: 8,
    availableAt: new Date('2026-08-28T10:00:00.000Z'),
    retentionExpiresAt: new Date('2027-08-28T10:00:00.000Z'),
    payloadRedactedAt: null,
    leaseOwner: 'worker-1',
    leaseToken: '33333333-3333-4333-8333-333333333333',
    leaseExpiresAt: new Date('2026-08-28T10:01:00.000Z'),
    completedAt: null,
    deadLetteredAt: null,
    lastErrorCode: null,
    lastErrorDiagnostic: null,
    correlationId: 'booking-payment:example',
    inboxReceiptId: null,
    createdAt: new Date('2026-08-28T10:00:00.000Z'),
    updatedAt: new Date('2026-08-28T10:00:00.000Z'),
    ...overrides
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((nextResolve, nextReject) => {
    resolve = nextResolve;
    reject = nextReject;
  });
  return { promise, resolve, reject };
}

describe('Booking payment provisioning durable delivery', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-28T10:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses the exact PII-free payload, stable item dedupe, and post-hold recovery retention', () => {
    expect(bookingPaymentProvisioningPayload(itemId)).toEqual({
      contractVersion: BOOKING_PAYMENT_PROVISIONING_CONTRACT_VERSION,
      itemId
    });
    expect(bookingPaymentProvisioningDeduplicationKey(itemId)).toBe(
      `booking:payment-provisioning:${itemId}`
    );
    const deadline = new Date('2026-08-28T10:00:00.000Z');
    expect(
      bookingPaymentProvisioningRetentionExpiresAt(deadline).getTime()
    ).toBeGreaterThan(deadline.getTime());
  });

  it('accepts duplicate leased delivery because the repository owns replay safety', async () => {
    const calls: string[] = [];
    const handler = createBookingPaymentProvisioningHandler({
      async provisionAndBindObligation(received) {
        calls.push(received);
        return {
          kind: calls.length === 1 ? ('bound' as const) : ('replayed' as const)
        };
      }
    });
    let renewals = 0;
    const context = {
      job: job(),
      renewLease: async () => {
        renewals += 1;
      }
    };
    await handler(context);
    await handler(context);
    expect(calls).toEqual([itemId, itemId]);
    expect(renewals).toBe(2);
  });

  it.each(['bound-expired', 'expired-unprovisioned'] as const)(
    'accepts the exact terminal %s outcome',
    async (kind) => {
      const handler = createBookingPaymentProvisioningHandler({
        async provisionAndBindObligation() {
          return { kind };
        }
      });
      const renewLease = vi.fn(async () => undefined);

      await expect(
        handler({ job: job(), renewLease })
      ).resolves.toBeUndefined();
      expect(renewLease).toHaveBeenCalledTimes(1);
    }
  );

  it('heartbeats a future lease while the provider effect is in flight, then stops after a terminal outcome', async () => {
    const effect = deferred<{ readonly kind: 'bound' }>();
    const renewLease = vi
      .fn<() => Promise<void>>()
      .mockResolvedValue(undefined);
    const handler = createBookingPaymentProvisioningHandler({
      provisionAndBindObligation: () => effect.promise
    });
    const running = handler({ job: job(), renewLease });

    await vi.advanceTimersByTimeAsync(20_000);
    expect(renewLease).toHaveBeenCalledTimes(2);

    effect.resolve({ kind: 'bound' });
    await expect(running).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(renewLease).toHaveBeenCalledTimes(2);
  });

  it('waits for an ambiguous provider effect before surfacing a lost heartbeat lease', async () => {
    const effect = deferred<{ readonly kind: 'bound' }>();
    const leaseLost = new DurableWorkLeaseLostError();
    const renewLease = vi
      .fn<() => Promise<void>>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(leaseLost);
    const handler = createBookingPaymentProvisioningHandler({
      provisionAndBindObligation: () => effect.promise
    });
    const running = handler({ job: job(), renewLease });

    await vi.advanceTimersByTimeAsync(20_000);
    expect(renewLease).toHaveBeenCalledTimes(2);
    effect.resolve({ kind: 'bound' });
    await expect(running).rejects.toBe(leaseLost);
  });

  it('bounds generic heartbeat and provider failures as handler failures', async () => {
    const effect = deferred<{ readonly kind: 'bound' }>();
    const renewalFailure = new Error(
      'provider-adjacent detail must not escape'
    );
    const renewLease = vi
      .fn<() => Promise<void>>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(renewalFailure);
    const heartbeatHandler = createBookingPaymentProvisioningHandler({
      provisionAndBindObligation: () => effect.promise
    });
    const heartbeatRunning = heartbeatHandler({ job: job(), renewLease });
    await vi.advanceTimersByTimeAsync(20_000);
    effect.resolve({ kind: 'bound' });
    await expect(heartbeatRunning).rejects.toMatchObject({
      name: 'DurableWorkHandlerError',
      code: 'handler_failed'
    } satisfies Partial<DurableWorkHandlerError>);

    const providerHandler = createBookingPaymentProvisioningHandler({
      async provisionAndBindObligation() {
        throw new Error('provider detail must not escape');
      }
    });
    await expect(
      providerHandler({ job: job(), renewLease: async () => undefined })
    ).rejects.toMatchObject({
      name: 'DurableWorkHandlerError',
      code: 'handler_failed'
    } satisfies Partial<DurableWorkHandlerError>);
  });

  it('does not invoke the provider or renew an expired lease', async () => {
    const provisionAndBindObligation = vi.fn(async () => ({
      kind: 'bound' as const
    }));
    const renewLease = vi.fn(async () => undefined);
    const handler = createBookingPaymentProvisioningHandler({
      provisionAndBindObligation
    });

    await expect(
      handler({
        job: job({ leaseExpiresAt: new Date('2026-08-28T10:00:00.000Z') }),
        renewLease
      })
    ).rejects.toBeInstanceOf(DurableWorkLeaseLostError);
    expect(renewLease).not.toHaveBeenCalled();
    expect(provisionAndBindObligation).not.toHaveBeenCalled();
  });
});
