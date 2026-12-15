import { describe, expect, it } from 'vitest';
import { getTableConfig } from 'drizzle-orm/mysql-core';
import {
  BOOKING_PAYMENT_HOLD_MINIMUM_SECONDS,
  BOOKING_PAYMENT_HOLD_MAXIMUM_SECONDS,
  applyBookingPaymentSettlement,
  bookingPaymentSettlementEvidenceHash,
  createBookingPreparedPaymentSchedule,
  createBookingPaymentPreparationPlan,
  createBookingPaymentSettlementConsumer,
  type BookingPaymentSettlementRepository
} from '@carlinacms/module-booking/server/payment-domain';
import { issueBookingPaymentCollectionSelection } from '@carlinacms/module-booking/server/payment-collection';
import {
  bookingPaymentHolds,
  bookingPaymentReconciliationCases,
  bookingPaymentScheduleItems,
  bookingPaymentSchedules,
  bookingPaymentSettlementReceipts,
  bookingReservationIntakes,
  bookingReservations
} from '@carlinacms/module-booking/server/db-schema';
import {
  deriveBookingPaymentSchedule,
  type BookingPaymentScheduleSnapshot
} from '@carlinacms/module-booking/server/payment-schedule';
import {
  createBookingQuoteSnapshotV2,
  serializeBookingQuoteSnapshotV2
} from '@carlinacms/module-booking/server/quote-snapshot';
import {
  bookingReservationPolicySnapshotHash,
  createBookingReservationPolicySnapshot
} from '@carlinacms/module-booking/server/reservation-policy';
import { evaluateBookingPricing } from '@carlinacms/module-booking/pricing';

const ids = {
  scheduleId: '00000000-0000-4000-8000-000000000001',
  paymentHoldId: '00000000-0000-4000-8000-000000000002',
  itemIds: [
    '00000000-0000-4000-8000-000000000003',
    '00000000-0000-4000-8000-000000000004'
  ]
} as const;

function schedule(): BookingPaymentScheduleSnapshot {
  const policy = createBookingReservationPolicySnapshot({
    id: 'policy-1',
    resourceId: 'resource-1',
    version: 1,
    label: 'Policy',
    deposit: { mode: 'fixed-minor', amountMinor: 700, dueWithinHours: 24 },
    balanceDue: { mode: 'on-arrival' },
    cancellation: { mode: 'non-refundable' }
  });
  const pricing = evaluateBookingPricing(
    {
      id: 'plan-1',
      resourceId: 'resource-1',
      version: 1,
      currency: 'PLN',
      rules: [
        {
          id: 'base',
          version: 1,
          priority: 0,
          kind: 'nightly-base',
          rateMinor: 1_000
        }
      ]
    },
    {
      resourceId: 'resource-1',
      timezone: 'Europe/Warsaw',
      currency: 'PLN',
      arrival: '2026-09-01',
      departure: '2026-09-03',
      adults: 2,
      children: 0,
      pets: 0,
      payment: 'deposit'
    }
  );
  if (!pricing.ok) throw new Error(pricing.message);
  const quote = createBookingQuoteSnapshotV2(
    {
      id: 'resource-1',
      version: 1,
      code: 'villa',
      label: 'Villa',
      timezone: 'Europe/Warsaw',
      currency: 'PLN'
    },
    {
      id: 'plan-1',
      resourceId: 'resource-1',
      version: 1,
      currency: 'PLN',
      rules: [
        {
          id: 'base',
          version: 1,
          priority: 0,
          kind: 'nightly-base',
          rateMinor: 1_000
        }
      ]
    },
    'Plan',
    pricing.value,
    policy
  );
  const serialized = serializeBookingQuoteSnapshotV2(quote);
  return deriveBookingPaymentSchedule(
    {
      id: 'quote-1',
      resourceId: 'resource-1',
      resourceVersion: 1,
      resourceCode: 'villa',
      resourceLabel: 'Villa',
      resourceTimezone: 'Europe/Warsaw',
      resourceCurrency: 'PLN',
      pricingPlanId: 'plan-1',
      pricingPlanVersion: 1,
      reservationPolicyId: 'policy-1',
      reservationPolicyVersion: 1,
      reservationPolicyHash: bookingReservationPolicySnapshotHash(policy),
      evaluatorVersion: 'booking-pricing-v1',
      snapshotVersion: quote.snapshotVersion,
      snapshotHash: serialized.hash,
      arrival: '2026-09-01',
      departure: '2026-09-03',
      adults: 2,
      children: 0,
      pets: 0,
      payment: 'deposit',
      accommodationTotalMinor: 2_000,
      mandatoryFeesTotalMinor: 0,
      discountTotalMinor: 0,
      grandTotalMinor: 2_000,
      issuedAt: '2026-08-28T10:00:00.000Z',
      offerExpiresAt: '2026-08-28T11:00:00.000Z',
      status: 'offered',
      snapshot: quote
    },
    new Date('2026-08-28T10:01:00.000Z')
  );
}

const evidence = {
  settlementId: 'settlement-1',
  obligationId: 'obligation-1',
  amountMinor: 700,
  currency: 'PLN',
  settledAt: '2026-08-28T10:02:00.000Z',
  idempotencyKey: 'settlement-key-1',
  correlationId: 'payment-correlation-1'
} as const;

describe('Booking v11 payment domain', () => {
  it('creates immutable, deterministic persistence instructions and enforces the 30-minute hold floor', () => {
    const value = schedule();
    const plan = createBookingPaymentPreparationPlan(
      value,
      BOOKING_PAYMENT_HOLD_MINIMUM_SECONDS,
      ids
    );
    expect(plan.snapshotHash).toHaveLength(64);
    expect(plan.items).toHaveLength(2);
    expect(plan.items.map((item) => item.ownerReference)).toEqual([
      `booking:${ids.scheduleId}:0`,
      `booking:${ids.scheduleId}:1`
    ]);
    expect(plan.items[0]?.obligationCreateRequestHash).toHaveLength(64);
    expect(() =>
      createBookingPaymentPreparationPlan(
        value,
        BOOKING_PAYMENT_HOLD_MINIMUM_SECONDS - 1,
        ids
      )
    ).toThrow();
    expect(() =>
      createBookingPaymentPreparationPlan(value, 48 * 60 * 60, ids)
    ).not.toThrow();
    expect(() =>
      createBookingPaymentPreparationPlan(
        value,
        BOOKING_PAYMENT_HOLD_MAXIMUM_SECONDS + 1,
        ids
      )
    ).toThrow();
    const collection = {
      method: 'bank-transfer' as const,
      policyId: 'bank-transfer-policy',
      policyVersion: 1,
      policyHash: 'a'.repeat(64)
    };
    expect(() =>
      issueBookingPaymentCollectionSelection({
        ...collection,
        paymentHoldDurationSeconds: BOOKING_PAYMENT_HOLD_MINIMUM_SECONDS - 1
      })
    ).toThrow();
    expect(() =>
      issueBookingPaymentCollectionSelection({
        ...collection,
        paymentHoldDurationSeconds: BOOKING_PAYMENT_HOLD_MAXIMUM_SECONDS
      })
    ).not.toThrow();
    expect(() =>
      issueBookingPaymentCollectionSelection({
        ...collection,
        paymentHoldDurationSeconds: BOOKING_PAYMENT_HOLD_MAXIMUM_SECONDS + 1
      })
    ).toThrow();
    expect(() =>
      createBookingPaymentPreparationPlan(
        value,
        BOOKING_PAYMENT_HOLD_MINIMUM_SECONDS,
        {
          ...ids,
          paymentHoldId: ids.scheduleId
        }
      )
    ).toThrow();
    expect(() =>
      createBookingPaymentPreparationPlan(
        value,
        BOOKING_PAYMENT_HOLD_MINIMUM_SECONDS,
        {
          ...ids,
          scheduleId: 'not-a-uuid'
        }
      )
    ).toThrow();
  });

  it('reconstructs frozen Core provisioning requests and rejects required deadlines beyond the payment hold', () => {
    const plan = createBookingPaymentPreparationPlan(
      schedule(),
      BOOKING_PAYMENT_HOLD_MINIMUM_SECONDS,
      ids
    );
    const prepared = createBookingPreparedPaymentSchedule({
      scheduleId: plan.scheduleId,
      paymentHoldId: plan.paymentHoldId,
      scheduleCreatedAt: new Date('2026-08-28T10:01:00.000Z'),
      paymentHoldExpiresAt: new Date('2026-08-29T10:01:00.000Z'),
      items: plan.items
    });
    expect(Object.isFrozen(prepared)).toBe(true);
    expect(Object.isFrozen(prepared.items)).toBe(true);
    expect(prepared).toMatchObject({
      scheduleId: ids.scheduleId,
      paymentHoldId: ids.paymentHoldId
    });
    expect(prepared.items[0]?.request).toMatchObject({
      kind: 'deposit',
      provisioningDeadlineAt: '2026-08-29T10:01:00.000Z',
      dueAt: '2026-08-29T10:01:00.000Z',
      expiresAt: '2026-08-29T10:01:00.000Z'
    });
    expect(prepared.items[1]?.request).toMatchObject({
      kind: 'balance',
      provisioningDeadlineAt: '2026-08-29T10:01:00.000Z'
    });
    expect(prepared.items[1]?.request.expiresAt).toBeUndefined();
    const invalid = {
      ...plan,
      items: [
        {
          ...plan.items[0]!,
          due: { kind: 'after-creation' as const, hours: 1 }
        }
      ]
    };
    expect(() =>
      createBookingPreparedPaymentSchedule({
        scheduleId: invalid.scheduleId,
        paymentHoldId: invalid.paymentHoldId,
        scheduleCreatedAt: new Date('2026-08-28T10:01:00.000Z'),
        paymentHoldExpiresAt: new Date('2026-08-28T10:31:00.000Z'),
        items: invalid.items
      })
    ).toThrow(/due after its hold expires/u);
  });

  it('makes the additive payment-hold authority and metadata-only evidence links explicit', () => {
    const hold = getTableConfig(bookingPaymentHolds);
    const intake = getTableConfig(bookingReservationIntakes);
    const reservation = getTableConfig(bookingReservations);
    expect(hold.foreignKeys.map((key) => key.getName())).toEqual([
      'booking_payment_holds_resource_fk',
      'booking_payment_holds_offer_hold_fk'
    ]);
    expect(
      intake.columns.some((column) => column.name === 'payment_hold_id')
    ).toBe(true);
    expect(
      reservation.columns.some((column) => column.name === 'payment_hold_id')
    ).toBe(true);
    expect(
      getTableConfig(bookingPaymentSchedules).foreignKeys.map((key) =>
        key.getName()
      )
    ).toEqual([
      'booking_payment_schedules_resource_fk',
      'booking_payment_schedules_intake_fk',
      'booking_payment_schedules_payment_hold_fk'
    ]);
    expect(
      getTableConfig(bookingPaymentScheduleItems).indexes.map(
        (item) => item.config.name
      )
    ).toContain('booking_payment_schedule_items_obligation_unique');
    expect(
      getTableConfig(bookingPaymentScheduleItems).columns.some(
        (column) => column.name === 'provisioning_started_at'
      )
    ).toBe(true);
    expect(
      getTableConfig(bookingPaymentScheduleItems).checks.map(
        (item) => item.name
      )
    ).toContain('booking_payment_schedule_items_timestamp_order_ck');
    expect(
      getTableConfig(bookingPaymentSettlementReceipts).indexes.map(
        (item) => item.config.name
      )
    ).toContain('booking_payment_settlement_receipts_idempotency_unique');
    expect(
      getTableConfig(bookingPaymentReconciliationCases).checks.map(
        (item) => item.name
      )
    ).toContain('booking_payment_reconciliation_cases_code_ck');
  });

  it('tracks partial and non-required balances without blocking an already-met required condition', () => {
    const required = {
      id: 'item-1',
      obligationId: 'obligation-1',
      amountMinor: 700,
      settledAmountMinor: 0,
      currency: 'PLN',
      requiredToConfirm: true,
      state: 'bound' as const
    };
    const balance = {
      id: 'item-2',
      obligationId: 'obligation-2',
      amountMinor: 1_300,
      settledAmountMinor: 0,
      currency: 'PLN',
      requiredToConfirm: false,
      state: 'bound' as const
    };
    const first = applyBookingPaymentSettlement(required, evidence, [
      required,
      balance
    ]);
    expect(first.item.state).toBe('settled');
    expect(first.requiredConditionMet).toBe(true);
    const partial = applyBookingPaymentSettlement(
      balance,
      {
        ...evidence,
        settlementId: 'settlement-2',
        obligationId: 'obligation-2',
        idempotencyKey: 'settlement-key-2',
        amountMinor: 400
      },
      [first.item, balance]
    );
    expect(partial.item).toMatchObject({
      state: 'partial',
      settledAmountMinor: 400
    });
    expect(partial.requiredConditionMet).toBe(true);
  });

  it('uses complete exact evidence and returns durable replay outcomes through the Core contract', async () => {
    expect(bookingPaymentSettlementEvidenceHash(evidence)).not.toBe(
      bookingPaymentSettlementEvidenceHash({ ...evidence, amountMinor: 699 })
    );
    const repository: BookingPaymentSettlementRepository = {
      consumeVerifiedPaymentSettlement: async () => ({ kind: 'replayed' })
    };
    const consumer = createBookingPaymentSettlementConsumer(repository);
    await expect(consumer.consumeSettlement(evidence)).resolves.toMatchObject({
      ok: true,
      outcome: 'replayed',
      value: evidence
    });
  });
});
