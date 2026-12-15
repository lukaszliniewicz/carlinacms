import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  BOOKING_RESERVATION_POLICY_HASH_DOMAIN,
  BOOKING_RESERVATION_POLICY_SNAPSHOT_VERSION,
  BOOKING_RESERVATION_POLICY_SNAPSHOT_V2_VERSION,
  bookingReservationPolicySnapshotHash,
  createBookingReservationPolicySnapshot,
  isBookingReservationPolicySnapshot,
  isBookingReservationSecurityDeposit,
  rehydrateBookingReservationPolicySnapshot,
  serializeBookingReservationPolicySnapshot
} from '@carlinacms/module-booking/server/reservation-policy';
import { bookingMcpInputSchemas } from '@carlinacms/module-booking/server/mcp-schemas';
import { createBookingOperationRegistrations } from '@carlinacms/module-booking/server/operations';
import { createBookingAdminService } from '@carlinacms/module-booking/server/service';
import type { BookingRepository } from '@carlinacms/module-booking/server/contracts';
import { operationContextFromEditor } from '@carlinacms/sveltekit/server/operations';
import { evaluateBookingPricing } from '@carlinacms/module-booking/pricing';
import {
  createBookingQuoteSnapshotV2,
  bookingQuoteSnapshotHashV2,
  serializeBookingQuoteSnapshotV2
} from '@carlinacms/module-booking/server/quote-snapshot';
import { deriveBookingPaymentSchedule } from '@carlinacms/module-booking/server/payment-schedule';
import { assessBookingCancellationPolicy } from '@carlinacms/module-booking/server/cancellation-policy';
import { evaluateBookingPublicReservationNoPaymentEligibility } from '@carlinacms/module-booking/server/public-reservation';

const basePolicy = {
  id: 'policy-1',
  resourceId: 'resource-1',
  version: 1,
  label: 'Policy',
  deposit: {
    mode: 'fixed-minor' as const,
    amountMinor: 20_000,
    dueWithinHours: 24
  },
  balanceDue: { mode: 'on-arrival' as const },
  cancellation: { mode: 'non-refundable' as const }
};

const securityFixed = {
  mode: 'fixed-minor' as const,
  amountMinor: 50_000,
  collection: 'manual-on-arrival' as const,
  returnWithinDays: 7
};

describe('booking security deposit policy snapshots', () => {
  it('keeps omitted security on exact legacy v1 bytes and golden hash', () => {
    const legacy = createBookingReservationPolicySnapshot(basePolicy);
    const serialized = serializeBookingReservationPolicySnapshot(legacy);
    expect(legacy.snapshotVersion).toBe(
      BOOKING_RESERVATION_POLICY_SNAPSHOT_VERSION
    );
    expect(serialized.hash).toBe(
      'aec58e2713ddd46d1bbecc3752f49fd78b6a7beb91baeba4690ed47e06f9d6e7'
    );
    expect(serialized.json).not.toContain('securityDeposit');
    expect(
      rehydrateBookingReservationPolicySnapshot(
        JSON.parse(serialized.json),
        serialized.hash
      )
    ).toEqual(legacy);
  });

  it.each([{ mode: 'none' as const }, securityFixed])(
    'round trips explicit v2 security %#',
    (securityDeposit) => {
      const policy = createBookingReservationPolicySnapshot({
        ...basePolicy,
        securityDeposit
      });
      const serialized = serializeBookingReservationPolicySnapshot(policy);
      expect(policy.snapshotVersion).toBe(
        BOOKING_RESERVATION_POLICY_SNAPSHOT_V2_VERSION
      );
      if (
        policy.snapshotVersion !==
        BOOKING_RESERVATION_POLICY_SNAPSHOT_V2_VERSION
      )
        throw new Error('Expected explicit security policy');
      expect(serialized.json).toContain('securityDeposit');
      expect(serialized.hash).toBe(
        bookingReservationPolicySnapshotHash(policy)
      );
      expect(Object.isFrozen(policy.securityDeposit)).toBe(true);
      expect(
        rehydrateBookingReservationPolicySnapshot(
          JSON.parse(serialized.json),
          serialized.hash
        )
      ).toEqual(policy);
      expect(() =>
        rehydrateBookingReservationPolicySnapshot(
          JSON.parse(serialized.json),
          '0'.repeat(64)
        )
      ).toThrow();
    }
  );

  it('rejects mixed versions, unknown fields, invalid terms and a wrong hash domain', () => {
    const legacy = createBookingReservationPolicySnapshot(basePolicy);
    const fixed = createBookingReservationPolicySnapshot({
      ...basePolicy,
      securityDeposit: securityFixed
    });
    const none = createBookingReservationPolicySnapshot({
      ...basePolicy,
      securityDeposit: { mode: 'none' }
    });
    expect(
      isBookingReservationPolicySnapshot({
        ...legacy,
        securityDeposit: { mode: 'none' }
      })
    ).toBe(false);
    expect(
      isBookingReservationPolicySnapshot({
        ...fixed,
        snapshotVersion: BOOKING_RESERVATION_POLICY_SNAPSHOT_VERSION
      })
    ).toBe(false);
    expect(
      isBookingReservationPolicySnapshot({
        ...legacy,
        snapshotVersion: BOOKING_RESERVATION_POLICY_SNAPSHOT_V2_VERSION
      })
    ).toBe(false);
    expect(
      isBookingReservationPolicySnapshot({
        ...fixed,
        snapshotVersion: 'booking-reservation-policy-v3'
      })
    ).toBe(false);
    expect(
      isBookingReservationPolicySnapshot({
        ...none,
        securityDeposit: { mode: 'none', amountMinor: 0 }
      })
    ).toBe(false);
    for (const securityDeposit of [
      { ...securityFixed, amountMinor: 0 },
      { ...securityFixed, amountMinor: Number.MAX_SAFE_INTEGER + 1 },
      { ...securityFixed, returnWithinDays: 0 },
      { ...securityFixed, returnWithinDays: 31 },
      { ...securityFixed, collection: 'automatic' },
      { ...securityFixed, extra: true },
      { mode: 'basis-points', basisPoints: 100 }
    ]) {
      expect(isBookingReservationSecurityDeposit(securityDeposit)).toBe(false);
      expect(
        isBookingReservationPolicySnapshot({ ...fixed, securityDeposit })
      ).toBe(false);
    }
    const wrongDomainHash = createHash('sha256')
      .update(BOOKING_RESERVATION_POLICY_HASH_DOMAIN, 'utf8')
      .update(serializeBookingReservationPolicySnapshot(fixed).json, 'utf8')
      .digest('hex');
    expect(() =>
      rehydrateBookingReservationPolicySnapshot(fixed, wrongDomainHash)
    ).toThrow();
    expect(() =>
      createBookingReservationPolicySnapshot({
        ...basePolicy,
        securityDeposit: undefined
      } as never)
    ).toThrow();
  });
});

describe('security deposit isolation from stay money', () => {
  const resource = {
    id: 'resource-1',
    version: 1,
    code: 'resource',
    label: 'Resource',
    timezone: 'Europe/Warsaw',
    currency: 'PLN'
  } as const;
  const plan = {
    id: 'plan-1',
    resourceId: resource.id,
    version: 1,
    currency: resource.currency,
    rules: [
      {
        id: 'nightly',
        version: 1,
        priority: 0,
        kind: 'nightly-base',
        rateMinor: 50_000
      }
    ]
  } as const;
  const cancellation = {
    mode: 'tiered' as const,
    refundBasis: 'amount-paid' as const,
    tiers: [
      { minimumDaysBeforeArrival: 7, refundBasisPoints: 10_000 },
      { minimumDaysBeforeArrival: 0, refundBasisPoints: 0 }
    ]
  };

  function quoteWith(securityDeposit?: typeof securityFixed) {
    const evaluation = evaluateBookingPricing(plan, {
      resourceId: resource.id,
      timezone: resource.timezone,
      currency: resource.currency,
      arrival: '2026-09-20',
      departure: '2026-09-22',
      adults: 2,
      children: 0,
      pets: 0,
      payment: 'deposit'
    });
    if (!evaluation.ok) throw new Error(evaluation.message);
    const policy = createBookingReservationPolicySnapshot({
      ...basePolicy,
      cancellation,
      ...(securityDeposit ? { securityDeposit } : {})
    });
    const snapshot = createBookingQuoteSnapshotV2(
      resource,
      plan,
      'Plan',
      evaluation.value,
      policy
    );
    const serialized = serializeBookingQuoteSnapshotV2(snapshot);
    return {
      id: 'quote-1',
      resourceId: resource.id,
      resourceVersion: resource.version,
      resourceCode: resource.code,
      resourceLabel: resource.label,
      resourceTimezone: resource.timezone,
      resourceCurrency: resource.currency,
      pricingPlanId: plan.id,
      pricingPlanVersion: plan.version,
      reservationPolicyId: policy.id,
      reservationPolicyVersion: policy.version,
      reservationPolicyHash: bookingReservationPolicySnapshotHash(policy),
      evaluatorVersion: evaluation.value.evaluatorVersion,
      snapshotVersion: snapshot.snapshotVersion,
      snapshotHash: serialized.hash,
      arrival: evaluation.value.request.arrival,
      departure: evaluation.value.request.departure,
      adults: evaluation.value.request.adults,
      children: evaluation.value.request.children,
      pets: evaluation.value.request.pets,
      payment: evaluation.value.request.payment,
      accommodationTotalMinor: evaluation.value.accommodationTotalMinor,
      mandatoryFeesTotalMinor: evaluation.value.mandatoryFeesTotalMinor,
      discountTotalMinor: evaluation.value.discountTotalMinor,
      grandTotalMinor: evaluation.value.grandTotalMinor,
      issuedAt: '2026-08-01T12:00:00.000Z',
      status: 'offered' as const,
      snapshot
    };
  }

  it('keeps the 200 PLN advance, 800 PLN arrival balance and paid-amount refund', () => {
    const legacy = quoteWith();
    const secured = quoteWith(securityFixed);
    const at = new Date('2026-09-01T12:00:00.000Z');
    const legacySchedule = deriveBookingPaymentSchedule(legacy, at);
    const securedSchedule = deriveBookingPaymentSchedule(secured, at);
    expect(secured.snapshot.evaluation).toEqual(legacy.snapshot.evaluation);
    expect(securedSchedule.totalMinor).toBe(100_000);
    expect(
      securedSchedule.items.map(({ kind, amountMinor }) => ({
        kind,
        amountMinor
      }))
    ).toEqual([
      { kind: 'deposit', amountMinor: 20_000 },
      { kind: 'balance', amountMinor: 80_000 }
    ]);
    expect(securedSchedule.items).toEqual(legacySchedule.items);
    const refundInput = {
      evaluatedAt: '2026-09-10T12:00:00.000Z',
      amountPaidMinor: 20_000,
      currency: 'PLN'
    };
    const legacyRefund = assessBookingCancellationPolicy({
      ...refundInput,
      quoteSnapshot: legacy.snapshot,
      quoteSnapshotHash: bookingQuoteSnapshotHashV2(legacy.snapshot)
    });
    const securedRefund = assessBookingCancellationPolicy({
      ...refundInput,
      quoteSnapshot: secured.snapshot,
      quoteSnapshotHash: bookingQuoteSnapshotHashV2(secured.snapshot)
    });
    expect(legacyRefund).toMatchObject({
      ok: true,
      value: { policyRefundMinor: 20_000 }
    });
    expect(securedRefund).toMatchObject({
      ok: true,
      value: {
        refundBasisPoints: 10_000,
        policyRefundMinor: 20_000,
        policyRetainedMinor: 0
      }
    });
  });

  it('keeps the existing public payment eligibility tied to the booking advance', () => {
    const securedAdvance = createBookingReservationPolicySnapshot({
      ...basePolicy,
      securityDeposit: securityFixed
    });
    const securedNoAdvance = createBookingReservationPolicySnapshot({
      ...basePolicy,
      deposit: { mode: 'none' },
      securityDeposit: securityFixed
    });
    expect(
      evaluateBookingPublicReservationNoPaymentEligibility(securedAdvance)
    ).toEqual({
      ok: false,
      code: 'payment-required'
    });
    expect(
      evaluateBookingPublicReservationNoPaymentEligibility(securedNoAdvance)
    ).toEqual({
      ok: true,
      paymentMode: 'none'
    });
  });
});

describe('security terms through shared booking operations', () => {
  const requestId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const domainInput = {
    policyId: 'policy-1',
    label: 'Policy',
    deposit: basePolicy.deposit,
    balanceDue: basePolicy.balanceDue,
    cancellation: basePolicy.cancellation,
    lockVersion: 1
  };

  function fixture() {
    const calls: Array<
      Parameters<BookingRepository['replaceReservationPolicy']>
    > = [];
    const repository = {
      async replaceReservationPolicy(
        ...args: Parameters<BookingRepository['replaceReservationPolicy']>
      ) {
        calls.push(args);
        return { kind: 'conflict' } as const;
      }
    } as unknown as BookingRepository;
    const service = createBookingAdminService({
      database: {} as never,
      repository
    });
    const registration = createBookingOperationRegistrations(service).find(
      ({ id }) => id === 'booking.reservation-policy.replace'
    );
    if (!registration) throw new Error('missing policy operation');
    const context = operationContextFromEditor(
      { user: { id: 'admin-1' }, isAdmin: true },
      '127.0.0.1'
    );
    return { calls, service, registration, context };
  }

  it('preserves explicit none/fixed through API and MCP with the same complete fingerprint', async () => {
    for (const securityDeposit of [{ mode: 'none' as const }, securityFixed]) {
      const { calls, service, registration, context } = fixture();
      const input = { ...domainInput, securityDeposit };
      const direct = await service.replaceReservationPolicy(input, requestId, {
        userId: 'admin-1',
        ipAddress: '127.0.0.1',
        surface: 'admin'
      });
      const parsed = bookingMcpInputSchemas[
        'booking.reservation-policy.replace'
      ].parse({ ...input, requestId });
      const viaOperation = await registration.handler(parsed, context);
      expect(direct).toMatchObject({ ok: false, status: 409 });
      expect(viaOperation).toMatchObject({ ok: false, status: 409 });
      expect(calls).toHaveLength(2);
      expect(calls[0]![1]).toEqual(calls[1]![1]);
      expect(calls[0]![1].securityDeposit).toEqual(securityDeposit);
      expect(calls[0]![3].requestHash).toBe(calls[1]![3].requestHash);
      const omitted = await service.replaceReservationPolicy(
        domainInput,
        requestId,
        {
          userId: 'admin-1',
          ipAddress: '127.0.0.1',
          surface: 'admin'
        }
      );
      expect(omitted).toMatchObject({ ok: false, status: 409 });
      expect(calls[2]![1]).not.toHaveProperty('securityDeposit');
      expect(calls[2]![3].requestHash).not.toBe(calls[0]![3].requestHash);
    }
  });

  it('rejects unknown policy/version fields and malformed security in both operation paths', async () => {
    const { calls, service, registration, context } = fixture();
    const invalid = {
      ...domainInput,
      securityDeposit: { ...securityFixed, returnWithinDays: 31 }
    };
    expect(
      bookingMcpInputSchemas['booking.reservation-policy.replace'].safeParse({
        ...invalid,
        requestId
      }).success
    ).toBe(false);
    expect(
      await registration.handler({ ...invalid, requestId }, context)
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await service.replaceReservationPolicy(invalid, requestId, {
        userId: 'admin-1',
        ipAddress: '127.0.0.1',
        surface: 'admin'
      })
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await service.replaceReservationPolicy(
        {
          ...domainInput,
          snapshotVersion: BOOKING_RESERVATION_POLICY_SNAPSHOT_V2_VERSION
        } as never,
        requestId,
        {
          userId: 'admin-1',
          ipAddress: '127.0.0.1',
          surface: 'admin'
        }
      )
    ).toMatchObject({ ok: false, status: 400 });
    expect(calls).toHaveLength(0);
  });
});
