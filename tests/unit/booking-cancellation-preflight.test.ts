import { beforeEach, describe, expect, it, vi } from 'vitest';
import { evaluateBookingPricing } from '@carlinacms/module-booking/pricing';
import { createBookingReservationPolicySnapshot } from '@carlinacms/module-booking/server/reservation-policy';
import {
  bookingQuoteSnapshotHashV2,
  createBookingQuoteSnapshot,
  createBookingQuoteSnapshotV2
} from '@carlinacms/module-booking/server/quote-snapshot';
import { bookingCancellationResolutionPolicyHash } from '../../packages/modules/booking/src/server/cancellation-request-model';
import { createBookingCancellationPreflight } from '@carlinacms/module-booking/server/cancellation-preflight';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import type { PaymentCancellationInspectionContract } from '@carlinacms/domain-contracts';
const { read } = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock(
  '../../packages/modules/booking/src/server/repository-internals/cancellation-evidence',
  () => ({ readBookingCancellationEvidence: read })
);
type Cancellation =
  | { readonly mode: 'retain-confirmation-deposit' }
  | { readonly mode: 'non-refundable' }
  | {
      readonly mode: 'tiered';
      readonly refundBasis: 'amount-paid';
      readonly tiers: readonly {
        readonly minimumDaysBeforeArrival: number;
        readonly refundBasisPoints: number;
      }[];
    };

function nextDate(value: string, days: number): string {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days))
    .toISOString()
    .slice(0, 10);
}

function fixture(
  options: {
    arrival?: string;
    currency?: string;
    departure?: string;
    rateMinor?: number;
    timezone?: string;
    cancellation?: Cancellation;
  } = {}
) {
  const arrival = options.arrival ?? '2026-09-20';
  const departure = options.departure ?? nextDate(arrival, 1);
  const resource = {
    id: 'resource-synthetic',
    version: 1,
    code: 'synthetic-resource',
    label: 'Synthetic resource',
    timezone: options.timezone ?? 'Europe/Warsaw',
    currency: options.currency ?? 'PLN'
  } as const;
  const plan = {
    id: 'plan-synthetic',
    resourceId: resource.id,
    version: 1,
    currency: resource.currency,
    rules: [
      {
        id: 'nightly',
        version: 1,
        priority: 0,
        kind: 'nightly-base' as const,
        rateMinor: options.rateMinor ?? 10_000
      }
    ]
  } as const;
  const evaluation = evaluateBookingPricing(plan, {
    resourceId: resource.id,
    timezone: resource.timezone,
    currency: resource.currency,
    arrival,
    departure,
    adults: 1,
    children: 0,
    pets: 0,
    payment: 'full'
  });
  if (!evaluation.ok)
    throw new Error(`pricing fixture failed: ${evaluation.code}`);

  const cancellation = options.cancellation ?? {
    mode: 'tiered' as const,
    refundBasis: 'amount-paid' as const,
    tiers: [
      { minimumDaysBeforeArrival: 30, refundBasisPoints: 10_000 },
      { minimumDaysBeforeArrival: 0, refundBasisPoints: 0 }
    ]
  };
  const policy = createBookingReservationPolicySnapshot({
    id: 'policy-synthetic',
    resourceId: resource.id,
    version: 2,
    label: 'Synthetic policy',
    deposit:
      cancellation.mode === 'retain-confirmation-deposit'
        ? { mode: 'fixed-minor', amountMinor: 20000, dueWithinHours: 24 }
        : { mode: 'none' },
    ...(cancellation.mode === 'retain-confirmation-deposit'
      ? { securityDeposit: { mode: 'none' as const } }
      : {}),
    balanceDue: { mode: 'on-arrival' },
    cancellation
  });
  const snapshot = createBookingQuoteSnapshotV2(
    resource,
    plan,
    'Synthetic plan',
    evaluation.value,
    policy
  );
  const hash = bookingQuoteSnapshotHashV2(snapshot);
  const legacySnapshot = createBookingQuoteSnapshot(
    resource,
    plan,
    'Synthetic plan',
    evaluation.value
  );
  return {
    resource,
    plan,
    evaluation: evaluation.value,
    policy,
    snapshot,
    hash,
    legacySnapshot
  };
}

const input = {
  reservationId: '10000000-0000-4000-8000-000000000001',
  expectedVersion: 1,
  correlationId: 'test-preflight'
};
const bound = {
  obligationId: '20000000-0000-4000-8000-000000000001',
  ownerReference: 'booking:schedule:0',
  amountMinor: 10000,
  currency: 'PLN'
};
const observedAt = '2026-09-10T12:00:00.000Z';
function setup(refundedMinor = 1000) {
  const quote = fixture({
    cancellation: {
      mode: 'tiered',
      refundBasis: 'amount-paid',
      tiers: [{ minimumDaysBeforeArrival: 0, refundBasisPoints: 5000 }]
    }
  });
  const evidence = {
    quote: {
      snapshot: quote.snapshot,
      snapshotHash: quote.hash,
      resourceCurrency: 'PLN'
    },
    request: { bindings: [bound], correlationId: input.correlationId },
    fingerprint: 'unchanged',
    priceRefunds: { agreedMinor: 0, failedMinor: 0 },
    scheduleId: 'schedule',
    readAt: observedAt
  };
  read.mockResolvedValue(evidence);
  const payments: PaymentCancellationInspectionContract = {
    inspectCancellation: vi.fn<
      PaymentCancellationInspectionContract['inspectCancellation']
    >(async () => ({
      ok: true,
      correlationId: input.correlationId,
      snapshot: {
        observedAt,
        obligations: [
          {
            ...bound,
            lockVersion: 1,
            state: 'settled',
            settledMinor: 10000,
            refundedMinor,
            unresolvedAttemptCount: 0,
            unresolvedRefundCount: 0,
            suspendedRefundCount: 0,
            openDisputeCount: 0
          }
        ]
      }
    }))
  };
  const inspect = createBookingCancellationPreflight({
    database: {} as BookingDatabase,
    payments
  });
  return { inspect, payments, evidence };
}
beforeEach(() => read.mockReset());
describe('Booking cancellation preflight', () => {
  it.each([
    [1000, 4000],
    [6000, 0]
  ])(
    'deducts prior refunds %i from cumulative policy entitlement',
    async (refunded, additional) => {
      const { inspect } = setup(refunded);
      const result = await inspect(input);
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error(result.code);
      expect(result.policy.amountPaidMinor).toBe(10000);
      expect(result.policy.policyRefundMinor).toBe(5000);
      expect(result.indicatedAdditionalRefundMinor).toBe(additional);
      expect(result.executionAvailable).toBe(false);
    }
  );
  it('withholds the additional-refund estimate while refunds or disputes are unresolved', async () => {
    const { inspect, payments } = setup();
    const response = await payments.inspectCancellation({
      bindings: [bound],
      correlationId: input.correlationId
    });
    if (!response.ok) throw new Error(response.code);
    vi.mocked(payments.inspectCancellation).mockResolvedValue({
      ...response,
      snapshot: {
        ...response.snapshot,
        obligations: response.snapshot.obligations.map((row) => ({
          ...row,
          unresolvedRefundCount: 1
        }))
      }
    });
    const result = await inspect(input);
    expect(result.ok && result.indicatedAdditionalRefundMinor).toBeNull();
  });
  it('evaluates the policy on the rechecked Booking date when midnight crosses', async () => {
    const { inspect, evidence } = setup(0);
    const quoted = fixture({
      cancellation: {
        mode: 'tiered',
        refundBasis: 'amount-paid',
        tiers: [
          { minimumDaysBeforeArrival: 10, refundBasisPoints: 10000 },
          { minimumDaysBeforeArrival: 0, refundBasisPoints: 0 }
        ]
      }
    });
    const before = {
      ...evidence,
      quote: {
        ...evidence.quote,
        snapshot: quoted.snapshot,
        snapshotHash: quoted.hash
      }
    };
    read
      .mockResolvedValueOnce(before)
      .mockResolvedValueOnce({ ...before, readAt: '2026-09-11T00:00:00.000Z' });
    const result = await inspect(input);
    expect(result.ok && result.policy.policyRefundMinor).toBe(0);
    expect(result.ok && result.policy.localDate).toBe('2026-09-11');
  });
  it('leaves money returned by a price adjustment out of the policy on both sides', async () => {
    // 10000 was paid and 1000 of it returned with a discount: half of the
    // remaining 9000 is due, and none of the earlier 1000 counts towards it.
    const { inspect, evidence } = setup();
    read.mockResolvedValue({
      ...evidence,
      priceRefunds: { agreedMinor: 1000, failedMinor: 0 }
    });
    const result = await inspect(input);
    expect(result).toMatchObject({
      ok: true,
      policy: { policyRefundMinor: 4500 },
      indicatedAdditionalRefundMinor: 4500
    });
  });
  it('leaves a failed price refund to staff', async () => {
    const { inspect, evidence } = setup(0);
    read.mockResolvedValue({
      ...evidence,
      priceRefunds: { agreedMinor: 1000, failedMinor: 1000 }
    });
    expect(await inspect(input)).toMatchObject({
      policy: { policyRefundMinor: 4500 },
      failedPriceRefundMinor: 1000,
      indicatedAdditionalRefundMinor: 4500
    });
  });
  it('refuses a changed Booking evidence set after the payment call', async () => {
    const { inspect, evidence } = setup();
    read
      .mockResolvedValueOnce(evidence)
      .mockResolvedValueOnce({ ...evidence, fingerprint: 'changed' });
    expect(await inspect(input)).toEqual({ ok: false, code: 'changed' });
  });
  it('rejects an observation outside the two Booking reads', async () => {
    const { inspect, evidence } = setup();
    read.mockResolvedValueOnce({
      ...evidence,
      readAt: '2026-09-11T00:00:00.000Z'
    });
    expect(await inspect(input)).toEqual({ ok: false, code: 'unavailable' });
  });
  it('does not call Payments for invalid or unavailable Booking evidence', async () => {
    const { inspect, payments } = setup();
    expect(await inspect({ ...input, expectedVersion: 0 })).toEqual({
      ok: false,
      code: 'invalid-input'
    });
    read.mockResolvedValue(null);
    expect(await inspect(input)).toEqual({ ok: false, code: 'unavailable' });
    expect(payments.inspectCancellation).not.toHaveBeenCalled();
  });
  it('fails closed for provider exceptions', async () => {
    const { inspect, payments } = setup();
    vi.mocked(payments.inspectCancellation).mockRejectedValue(
      new Error('private provider data')
    );
    expect(await inspect(input)).toEqual({ ok: false, code: 'unavailable' });
  });
});

describe('resolution-aware cancellation preflight', () => {
  const policyResolution = { mode: 'policy' as const };
  const returnAll = {
    mode: 'return-all' as const,
    reason: 'neither-party-responsible' as const,
    evidenceReference: 'case:1234'
  };
  async function retainedSetup() {
    const source = setup(1000);
    const quote = fixture({
      rateMinor: 100000,
      cancellation: { mode: 'retain-confirmation-deposit' }
    });
    const binding = { ...bound, amountMinor: 50000 };
    read.mockResolvedValue({
      ...source.evidence,
      quote: {
        ...source.evidence.quote,
        snapshot: quote.snapshot,
        snapshotHash: quote.hash
      },
      request: { bindings: [binding], correlationId: input.correlationId }
    });
    const response = await source.payments.inspectCancellation({
      bindings: [bound],
      correlationId: input.correlationId
    });
    if (!response.ok) throw new Error(response.code);
    vi.mocked(source.payments.inspectCancellation).mockResolvedValue({
      ...response,
      snapshot: {
        ...response.snapshot,
        obligations: response.snapshot.obligations.map((row) => ({
          ...row,
          amountMinor: 50000,
          settledMinor: 50000
        }))
      }
    });
    return source;
  }
  it('keeps ordinary omitted resolution compatible and binds explicit policy retention', async () => {
    const { inspect } = await retainedSetup();
    const oldPreview = await inspect(input);
    const explicit = await inspect({ ...input, resolution: policyResolution });
    if (!oldPreview.ok || !explicit.ok)
      throw new Error('expected retained previews');
    expect(Object.hasOwn(oldPreview, 'resolution')).toBe(false);
    expect(explicit).toMatchObject({
      resolution: policyResolution,
      policy: {
        refundBasisPoints: null,
        refundRule: { mode: 'retain-fixed-minor', amountMinor: 20000 },
        policyRefundMinor: 30000,
        policyRetainedMinor: 20000
      },
      indicatedAdditionalRefundMinor: 29000
    });
    expect(explicit.policy.policyHash).toBe(
      bookingCancellationResolutionPolicyHash(
        oldPreview.policy.policyHash,
        policyResolution
      )
    );
    expect(explicit.policy.policyHash).not.toBe(oldPreview.policy.policyHash);
    expect(Object.isFrozen(explicit.policy)).toBe(true);
    expect(Object.isFrozen(explicit.resolution)).toBe(true);
  });
  it('returns all settled money and binds exact exception evidence without changing caller inputs', async () => {
    const { inspect } = await retainedSetup();
    const request = { ...input, resolution: { ...returnAll } };
    const before = structuredClone(request);
    const result = await inspect(request);
    if (!result.ok) throw new Error(result.code);
    expect(result).toMatchObject({
      resolution: returnAll,
      policy: {
        refundBasisPoints: null,
        refundRule: { mode: 'retain-fixed-minor', amountMinor: 0 },
        policyRefundMinor: 50000,
        policyRetainedMinor: 0
      },
      indicatedAdditionalRefundMinor: 49000
    });
    const ordinary = await inspect(input);
    if (!ordinary.ok) throw new Error(ordinary.code);
    expect(result.policy.policyHash).toBe(
      bookingCancellationResolutionPolicyHash(
        ordinary.policy.policyHash,
        returnAll
      )
    );
    const changed = await inspect({
      ...input,
      resolution: { ...returnAll, evidenceReference: 'case:5678' }
    });
    expect(changed.ok && changed.policy.policyHash).not.toBe(
      result.policy.policyHash
    );
    expect(request).toEqual(before);
    expect(Object.isFrozen(request.resolution)).toBe(false);
    expect(Object.isFrozen(result.policy.refundRule)).toBe(true);
  });
  it.each([policyResolution, returnAll])(
    'rejects explicit resolution for legacy policies: %j',
    async (resolution) => {
      const { inspect } = setup();
      expect(await inspect({ ...input, resolution })).toEqual({
        ok: false,
        code: 'unsupported-policy'
      });
    }
  );
  it('rejects malformed optional resolution before Payments and never invokes its getters', async () => {
    const { inspect, payments } = setup();
    const getter = vi.fn(() => 'case:1234');
    const resolution = Object.defineProperty(
      { ...returnAll },
      'evidenceReference',
      { enumerable: true, get: getter }
    );
    expect(await inspect({ ...input, resolution })).toEqual({
      ok: false,
      code: 'invalid-input'
    });
    expect(
      await inspect({
        ...input,
        resolution: { ...policyResolution, extra: true }
      } as typeof input)
    ).toEqual({ ok: false, code: 'invalid-input' });
    expect(payments.inspectCancellation).not.toHaveBeenCalled();
    expect(getter).not.toHaveBeenCalled();
  });
});
