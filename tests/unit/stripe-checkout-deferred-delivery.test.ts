import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DurableWorkHandlerError,
  DurableWorkLeaseLostError,
  durablePayloadHash,
  type DurableOutboxJob
} from '@carlinacms/sveltekit/server/durable-work';
import {
  STRIPE_DEFERRED_CHECKOUT_CONTRACT_VERSION,
  STRIPE_DEFERRED_CHECKOUT_DURABLE_KEY,
  STRIPE_DEFERRED_CHECKOUT_DURABLE_OWNER,
  STRIPE_DEFERRED_CHECKOUT_DURABLE_TOPIC,
  createStripeDeferredCheckoutDeliveryHandler,
  createStripeDeferredCheckoutDeliveryHandlerRegistry,
  planStripeDeferredCheckoutDelivery
} from '../../packages/integration-stripe-checkout/src/index';

const NOW = new Date('2026-08-29T10:00:00.000Z');
const EVENT_HASH = 'a'.repeat(64);
const EVENT = {
  providerAttemptReference: 'cs_test_123',
  providerEventReference: 'evt_test_123',
  eventKind: 'checkout.session.completed' as const,
  payloadHash: EVENT_HASH,
  occurredAt: '2026-08-29T09:59:00.000Z',
  reason: 'processing' as const
};

function plan(overrides: Partial<typeof EVENT> = {}) {
  return planStripeDeferredCheckoutDelivery({
    payload: { ...EVENT, ...overrides },
    correlationId: 'stripe-correlation-1',
    retentionExpiresAt: new Date('2026-08-30T10:00:00.000Z')
  });
}

function job(overrides: Partial<DurableOutboxJob> = {}): DurableOutboxJob {
  const planned = plan();
  const payload = planned.work.payload;
  return {
    id: '11111111-1111-4111-8111-111111111111',
    owner: STRIPE_DEFERRED_CHECKOUT_DURABLE_OWNER,
    topic: STRIPE_DEFERRED_CHECKOUT_DURABLE_TOPIC,
    payload,
    payloadClassification: 'restricted',
    payloadHash: durablePayloadHash(payload),
    deduplicationKey: planned.work.deduplicationKey,
    status: 'processing',
    attempts: 1,
    maxAttempts: 8,
    availableAt: NOW,
    retentionExpiresAt: new Date('2026-08-30T10:00:00.000Z'),
    payloadRedactedAt: null,
    leaseOwner: 'worker-1',
    leaseToken: '22222222-2222-4222-8222-222222222222',
    leaseExpiresAt: new Date('2026-08-29T10:01:00.000Z'),
    completedAt: null,
    deadLetteredAt: null,
    lastErrorCode: null,
    lastErrorDiagnostic: null,
    correlationId: 'stripe-correlation-1',
    inboxReceiptId: '33333333-3333-4333-8333-333333333333',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides
  };
}

describe('Stripe Checkout deferred durable delivery', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('plans a closed restricted inbox/outbox input with stable collision-safe dedupe', () => {
    const first = plan();
    const second = plan();
    expect(first).toEqual(second);
    expect(first).toMatchObject({
      source: 'stripe',
      externalEventId: EVENT.providerEventReference,
      eventType: EVENT.eventKind,
      payloadClassification: 'restricted',
      work: {
        owner: STRIPE_DEFERRED_CHECKOUT_DURABLE_OWNER,
        topic: STRIPE_DEFERRED_CHECKOUT_DURABLE_TOPIC,
        payloadClassification: 'restricted',
        correlationId: 'stripe-correlation-1'
      }
    });
    expect(first.payload).toEqual({
      contractVersion: STRIPE_DEFERRED_CHECKOUT_CONTRACT_VERSION,
      ...EVENT
    });
    expect(first.work.deduplicationKey).toMatch(
      /^stripe-checkout-processing-observation-v1-[0-9a-f]{64}$/u
    );
    expect(first.work.deduplicationKey.length).toBeLessThanOrEqual(191);
    expect(JSON.stringify(first)).not.toMatch(
      /raw|signature|customer|email|url|sdk|card/iu
    );
  });

  it('rejects extra, malformed, non-canonical, and unbounded planning fields', () => {
    const base = {
      payload: EVENT,
      correlationId: 'stripe-correlation-1',
      retentionExpiresAt: new Date('2026-08-30T10:00:00.000Z')
    };
    const cases: unknown[] = [
      { ...base, unexpected: true },
      { ...base, payload: { ...EVENT, customer: 'secret' } },
      { ...base, payload: { ...EVENT, providerEventReference: '' } },
      {
        ...base,
        payload: {
          ...EVENT,
          eventKind: 'checkout.session.async_payment_succeeded'
        }
      },
      { ...base, payload: { ...EVENT, payloadHash: 'A'.repeat(64) } },
      { ...base, payload: { ...EVENT, occurredAt: '2026-08-29T09:59:00Z' } },
      { ...base, correlationId: 'not valid' },
      { ...base, maxAttempts: 0 },
      { ...base, maxAttempts: 33 },
      { ...base, retentionExpiresAt: new Date('2026-08-28T10:00:00.000Z') }
    ];
    for (const value of cases) {
      expect(() => planStripeDeferredCheckoutDelivery(value as never)).toThrow(
        TypeError
      );
    }
  });

  it('validates and renews a legitimately claimed retained job exactly once', async () => {
    const renewLease = vi.fn(async () => undefined);
    await expect(
      createStripeDeferredCheckoutDeliveryHandler()({ job: job(), renewLease })
    ).resolves.toBeUndefined();
    expect(renewLease).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      name: 'expired lease',
      override: { leaseExpiresAt: new Date('2026-08-29T10:00:00.000Z') }
    },
    {
      name: 'expired retention',
      override: { retentionExpiresAt: new Date('2026-08-29T10:00:00.000Z') }
    },
    {
      name: 'redacted payload',
      override: { payloadRedactedAt: new Date('2026-08-29T09:59:30.000Z') }
    },
    {
      name: 'mismatched durable hash',
      override: { payloadHash: 'b'.repeat(64) }
    },
    {
      name: 'extra payload field',
      override: {
        payload: {
          contractVersion: STRIPE_DEFERRED_CHECKOUT_CONTRACT_VERSION,
          ...EVENT,
          customer: 'secret'
        } as never
      }
    },
    {
      name: 'extra root field',
      override: { rawWebhookBody: 'secret' } as never
    },
    { name: 'unclaimed status', override: { status: 'queued' as const } }
  ])('rejects a $name job before renewal', async ({ override }) => {
    const renewLease = vi.fn(async () => undefined);
    await expect(
      createStripeDeferredCheckoutDeliveryHandler()({
        job: job(override),
        renewLease
      })
    ).rejects.toBeInstanceOf(DurableWorkHandlerError);
    expect(renewLease).not.toHaveBeenCalled();
  });

  it('preserves an explicit lease-loss error and exposes one frozen registry key', async () => {
    const leaseLost = new DurableWorkLeaseLostError();
    const renewLease = vi.fn(async () => {
      throw leaseLost;
    });
    await expect(
      createStripeDeferredCheckoutDeliveryHandler()({ job: job(), renewLease })
    ).rejects.toBe(leaseLost);

    const registry = createStripeDeferredCheckoutDeliveryHandlerRegistry();
    expect(Object.keys(registry)).toEqual([
      STRIPE_DEFERRED_CHECKOUT_DURABLE_KEY
    ]);
    expect(Object.isFrozen(registry)).toBe(true);
  });
});
