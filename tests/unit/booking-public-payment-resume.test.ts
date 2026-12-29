import { describe, expect, it } from 'vitest';
import { durableOutboxJobs } from '@carlinacms/sveltekit/server/db/schema/core';
import { durablePayloadHash } from '@carlinacms/sveltekit/server/durable-work';
import {
  bookingCommandReceipts,
  bookingHolds,
  bookingPaymentHolds,
  bookingPaymentReconciliationCases,
  bookingPaymentScheduleItems,
  bookingPaymentSchedules,
  bookingPaymentSettlementReceipts,
  bookingPublicReservationResumeFlows,
  bookingQuotes,
  bookingReservationGuestSnapshots,
  bookingReservationIntakes,
  bookingReservationLegalReceiptSnapshots,
  bookingReservationSpecialWishes,
  bookingReservations,
  bookingResources
} from '../../packages/modules/booking/src/server/db-schema';
import type { BookingDatabase } from '../../packages/modules/booking/src/server/database';
import {
  BOOKING_PAYMENT_HOLD_MAXIMUM_SECONDS,
  type BookingPublicPaymentDetailsPreparationRequest
} from '../../packages/modules/booking/src/server/payment-domain';
import {
  createBookingPaymentRepository,
  type BookingPaymentPreparationRequest
} from '../../packages/modules/booking/src/server/payment-repository';
import {
  issueBookingPublicReservationResumeCarrier,
  resolveBookingPublicReservationNextAction,
  type BookingPublicReservationResumeCarrier
} from '../../packages/modules/booking/src/server/public-reservation-resume';
import {
  createBookingGuestSnapshot,
  createBookingLegalReceiptSnapshot,
  createBookingReservationIntakeBundle,
  serializeBookingGuestSnapshot,
  serializeBookingLegalReceiptSnapshot,
  type BookingGuestSnapshot,
  type BookingLegalReceiptSnapshot
} from '../../packages/modules/booking/src/server/reservation-intake';
import {
  createBookingQuoteSnapshotV2,
  serializeBookingQuoteSnapshotV2
} from '../../packages/modules/booking/src/server/quote-snapshot';
import {
  bookingReservationPolicySnapshotHash,
  createBookingReservationPolicySnapshot
} from '../../packages/modules/booking/src/server/reservation-policy';
import {
  deriveBookingPaymentSchedule,
  serializeBookingPaymentScheduleSnapshot,
  type BookingPaymentScheduleDue,
  type BookingPaymentScheduleSnapshot
} from '../../packages/modules/booking/src/server/payment-schedule';
import { issueBookingPaymentCollectionSelection } from '../../packages/modules/booking/src/server/payment-collection';
import { evaluateBookingPricing } from '../../packages/modules/booking/src/pricing';
import type { PaymentSettlementEvidence } from '@carlinacms/domain-contracts';
import {
  BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID
} from '../../packages/modules/booking/src/public/contracts';

const now = new Date('2026-08-28T12:00:00.000Z');
const flowId = '55555555-5555-4555-8555-555555555555';
const scheduleId = '66666666-6666-4666-8666-666666666666';
const paymentHoldId = '77777777-7777-4777-8777-777777777777';
const itemId = '88888888-8888-4888-8888-888888888888';
const balanceItemId = '99999999-9999-4999-8999-999999999999';
const originalHoldId = 'offer-hold-1';
const intakeId = 'intake-1';
const resourceId = 'resource-1';
const quoteId = 'quote-1';
const obligationId = 'obligation-1';
const scheduleCreatedAt = new Date('2026-08-28T11:00:00.000Z');
const paymentCorrelationId = 'payment-claim-correlation';
const resumeToken = Object.freeze({
  keyId: 'resume-key-v1',
  hash: 'a'.repeat(64)
});

describe('Booking public reservation resume routing', () => {
  it('projects only confirmation or the two payment-required continuations from the immutable policy', () => {
    const noPayment = createBookingReservationPolicySnapshot({
      id: 'policy-none',
      resourceId,
      version: 1,
      label: 'No payment policy',
      deposit: { mode: 'none' },
      balanceDue: { mode: 'on-arrival' },
      cancellation: { mode: 'non-refundable' }
    });
    const paymentRequired = createBookingReservationPolicySnapshot({
      id: 'policy-payment',
      resourceId,
      version: 1,
      label: 'Payment policy',
      deposit: { mode: 'fixed-minor', amountMinor: 700, dueWithinHours: 1 },
      balanceDue: { mode: 'on-arrival' },
      cancellation: { mode: 'non-refundable' }
    });

    expect(
      resolveBookingPublicReservationNextAction('none', noPayment, null)
    ).toBe('confirm');
    // Current quote snapshots store the pricing selection, even when the
    // immutable reservation policy requires no payment.
    expect(
      resolveBookingPublicReservationNextAction('deposit', noPayment, null)
    ).toBe('confirm');
    expect(
      resolveBookingPublicReservationNextAction(
        'deposit',
        paymentRequired,
        null
      )
    ).toBe('provide-payment-details');
    expect(
      resolveBookingPublicReservationNextAction(
        'full',
        paymentRequired,
        'details-correlation'
      )
    ).toBe('begin-payment');
    expect(
      resolveBookingPublicReservationNextAction(
        'deposit',
        { ...paymentRequired },
        null
      )
    ).toBeNull();
  });
});

function quoteFixture() {
  const policy = createBookingReservationPolicySnapshot({
    id: 'policy-1',
    resourceId,
    version: 1,
    label: 'Villa policy',
    deposit: { mode: 'fixed-minor', amountMinor: 700, dueWithinHours: 1 },
    balanceDue: { mode: 'on-arrival' },
    cancellation: { mode: 'non-refundable' }
  });
  const pricingPlan = {
    id: 'plan-1',
    resourceId,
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
  } as const;
  const pricing = evaluateBookingPricing(pricingPlan, {
    resourceId,
    timezone: 'Europe/Warsaw',
    currency: 'PLN',
    arrival: '2026-09-01',
    departure: '2026-09-03',
    adults: 2,
    children: 0,
    pets: 0,
    payment: 'deposit'
  });
  if (!pricing.ok) throw new Error(pricing.message);
  const snapshot = createBookingQuoteSnapshotV2(
    {
      id: resourceId,
      version: 1,
      code: 'seaside-villa',
      label: 'Seaside Villa',
      timezone: 'Europe/Warsaw',
      currency: 'PLN'
    },
    pricingPlan,
    'Villa pricing',
    pricing.value,
    policy
  );
  const serialized = serializeBookingQuoteSnapshotV2(snapshot);
  return {
    id: quoteId,
    resourceId,
    resourceVersion: 1,
    resourceCode: 'seaside-villa',
    resourceLabel: 'Seaside Villa',
    resourceTimezone: 'Europe/Warsaw',
    resourceCurrency: 'PLN',
    pricingPlanId: pricingPlan.id,
    pricingPlanVersion: pricingPlan.version,
    reservationPolicyId: policy.id,
    reservationPolicyVersion: policy.version,
    reservationPolicyHash: bookingReservationPolicySnapshotHash(policy),
    evaluatorVersion: 'booking-pricing-v1',
    snapshotVersion: snapshot.snapshotVersion,
    snapshotHash: serialized.hash,
    snapshot,
    arrival: '2026-09-01',
    departure: '2026-09-03',
    adults: 2,
    children: 0,
    pets: 0,
    payment: 'deposit' as const,
    accommodationTotalMinor: 2_000,
    mandatoryFeesTotalMinor: 0,
    discountTotalMinor: 0,
    grandTotalMinor: 2_000,
    issuedAt: new Date('2026-08-28T11:00:00.000Z'),
    offerExpiresAt: new Date('2026-08-28T12:30:00.000Z')
  };
}

function carrier(
  lockVersion = 1,
  overrides: Partial<BookingPublicReservationResumeCarrier> = {}
) {
  const quote = quoteFixture();
  return issueBookingPublicReservationResumeCarrier({
    flowId,
    resourceId,
    quoteId,
    quoteSnapshotHash: quote.snapshotHash,
    holdId: originalHoldId,
    intakeId,
    correlationId: 'public-payment-correlation',
    locale: 'en',
    lockVersion,
    ...overrides
  });
}

function publicFlow(overrides: Record<string, unknown> = {}) {
  const quote = quoteFixture();
  return {
    id: flowId,
    resourceId,
    quoteId,
    quoteSnapshotHash: quote.snapshotHash,
    holdId: originalHoldId,
    intakeId,
    resumeKeyId: 'resume-key-v1',
    resumeTokenHash: 'a'.repeat(64),
    locale: 'en',
    publicProtocolCorrelationId: 'public-payment-correlation',
    paymentPublicProtocolCorrelationId: null,
    state: 'active',
    stage: 'offer-review',
    paymentHoldId: null,
    expiresAt: new Date('2026-08-28T12:30:00.000Z'),
    completedAt: null,
    revokedAt: null,
    lockVersion: 1,
    createdAt: now,
    updatedAt: now,
    ...overrides
  };
}

function offerHold() {
  const quote = quoteFixture();
  return {
    id: originalHoldId,
    resourceId,
    quoteId,
    quoteSnapshotHash: quote.snapshotHash,
    arrival: quote.arrival,
    departure: quote.departure,
    state: 'active',
    expiresAt: new Date('2026-08-28T12:30:00.000Z'),
    releasedAt: null,
    confirmedAt: null,
    lockVersion: 1,
    createdAt: now,
    updatedAt: now
  };
}

function intakeFixture(overrides: Record<string, unknown> = {}) {
  const guest = createBookingGuestSnapshot({
    snapshotId: 'guest-snapshot-1',
    partyId: 'party-1',
    partyVersion: 1,
    preferredLocale: 'en',
    givenName: 'Alicja',
    familyName: 'Guest',
    email: 'guest@example.com',
    phone: '+48123456789',
    address: {
      streetAddress: '1 Test Street',
      postalCode: '00-001',
      locality: 'Warsaw',
      countryCode: 'PL'
    }
  });
  const legal = createBookingLegalReceiptSnapshot({
    requirementCode: 'terms',
    receipt: {
      receiptId: 'legal-receipt-1',
      subjectId: intakeId,
      partyId: 'party-1',
      documentCode: 'terms',
      versionLabel: '2026-08-01',
      locale: 'en',
      contentHash: 'b'.repeat(64),
      kind: 'acknowledged',
      channel: 'web',
      requestId: 'legal-request-1',
      occurredAt: '2026-08-28T11:00:00.000Z',
      recordedAt: '2026-08-28T11:00:01.000Z',
      correlationId: 'legal-correlation-1'
    }
  });
  const quote = quoteFixture();
  const bundle = createBookingReservationIntakeBundle({
    id: intakeId,
    resourceId,
    holdId: originalHoldId,
    quoteId,
    quoteSnapshotHash: quote.snapshotHash,
    arrival: quote.arrival,
    departure: quote.departure,
    partyId: 'party-1',
    partyVersion: 1,
    guestSnapshot: guest,
    legalReceipts: [legal]
  });
  const guestSerialized = serializeBookingGuestSnapshot(guest);
  const legalSerialized = serializeBookingLegalReceiptSnapshot(legal);
  return {
    id: intakeId,
    resourceId,
    holdId: originalHoldId,
    paymentHoldId: null,
    quoteId,
    quoteSnapshotHash: quote.snapshotHash,
    arrival: quote.arrival,
    departure: quote.departure,
    privacyState: 'active',
    state: 'prepared',
    partyId: 'party-1',
    partyVersion: 1,
    snapshotVersion: bundle.root.snapshotVersion,
    snapshotHash: bundle.serializations.root.hash,
    snapshot: JSON.parse(bundle.serializations.root.json) as unknown,
    lockVersion: 1,
    createdAt: now,
    updatedAt: now,
    preparedAt: now,
    confirmedAt: null,
    anonymizedAt: null,
    guest: {
      intakeId,
      snapshotId: guest.snapshotId,
      partyId: guest.partyId,
      partyVersion: guest.partyVersion,
      preferredLocale: guest.preferredLocale,
      givenName: guest.givenName,
      familyName: guest.familyName,
      email: guest.email,
      phone: guest.phone,
      streetAddress: guest.address.streetAddress,
      postalCode: guest.address.postalCode,
      locality: guest.address.locality,
      region: guest.address.region ?? null,
      countryCode: guest.address.countryCode,
      snapshotVersion: guest.snapshotVersion,
      snapshotHash: guestSerialized.hash,
      snapshot: JSON.parse(guestSerialized.json) as unknown,
      createdAt: now
    },
    legal: {
      intakeId,
      requirementCode: legal.requirementCode,
      receiptId: legal.receipt.receiptId,
      subjectId: legal.receipt.subjectId,
      partyId: legal.receipt.partyId,
      documentCode: legal.receipt.documentCode,
      versionLabel: legal.receipt.versionLabel,
      locale: legal.receipt.locale,
      contentHash: legal.receipt.contentHash,
      kind: legal.receipt.kind,
      channel: legal.receipt.channel,
      requestId: legal.receipt.requestId,
      occurredAt: new Date(legal.receipt.occurredAt),
      recordedAt: new Date(legal.receipt.recordedAt),
      correlationId: legal.receipt.correlationId,
      snapshotVersion: legal.snapshotVersion,
      snapshotHash: legalSerialized.hash,
      snapshot: JSON.parse(legalSerialized.json) as unknown,
      createdAt: now
    },
    ...overrides
  };
}

function detailsIntakeFixture() {
  const prepared = intakeFixture();
  return {
    ...prepared,
    privacyState: 'active',
    state: 'draft',
    partyId: null,
    partyVersion: null,
    snapshotVersion: null,
    snapshotHash: null,
    snapshot: null,
    preparedAt: null,
    guest: undefined,
    legal: undefined
  };
}

function detailsRequest(
  overrides: Partial<BookingPublicPaymentDetailsPreparationRequest> = {}
): BookingPublicPaymentDetailsPreparationRequest {
  const prepared = intakeFixture();
  return {
    carrier: carrier(),
    detailsCorrelationId: 'payment-details-correlation',
    partyId: 'party-1',
    partyVersion: 1,
    guestSnapshot: prepared.guest.snapshot as BookingGuestSnapshot,
    legalReceipts: [prepared.legal.snapshot as BookingLegalReceiptSnapshot],
    specialWishes: 'Late arrival',
    ...overrides
  };
}

function detailsHarness() {
  return harness('prepare', {
    flow: publicFlow({ detailsPublicProtocolCorrelationId: null }),
    intake: detailsIntakeFixture()
  });
}

function itemFixture(overrides: Record<string, unknown> = {}) {
  return scheduleItemFixture(0, overrides);
}

function paymentHoldFixture(overrides: Record<string, unknown> = {}) {
  const quote = quoteFixture();
  return {
    id: paymentHoldId,
    resourceId,
    offerHoldId: originalHoldId,
    quoteId,
    quoteSnapshotHash: quote.snapshotHash,
    arrival: quote.arrival,
    departure: quote.departure,
    currency: 'PLN',
    state: 'active',
    expiresAt: new Date('2026-08-28T14:00:00.000Z'),
    releasedAt: null,
    confirmedAt: null,
    lockVersion: 1,
    createdAt: now,
    updatedAt: now,
    ...overrides
  };
}

function paymentScheduleSnapshotFixture(createdAt = scheduleCreatedAt): {
  snapshot: BookingPaymentScheduleSnapshot;
  serialized: { readonly json: string; readonly hash: string };
} {
  const quote = quoteFixture();
  const detail = {
    ...quote,
    issuedAt: quote.issuedAt.toISOString(),
    offerExpiresAt: quote.offerExpiresAt.toISOString(),
    status: 'offered' as const
  };
  const snapshot = deriveBookingPaymentSchedule(detail, createdAt);
  return {
    snapshot,
    serialized: serializeBookingPaymentScheduleSnapshot(snapshot)
  };
}

function dueColumns(due: BookingPaymentScheduleDue) {
  if (due.kind === 'immediate') {
    return {
      dueKind: 'immediate',
      dueRule: null,
      dueAt: null,
      dueOffsetHours: null,
      dueTimezone: null,
      dueLocalDate: null,
      dueUtcOffsetSeconds: null
    };
  }
  if (due.kind === 'after-creation') {
    return {
      dueKind: 'after-creation',
      dueRule: null,
      dueAt: null,
      dueOffsetHours: due.hours,
      dueTimezone: null,
      dueLocalDate: null,
      dueUtcOffsetSeconds: null
    };
  }
  return {
    dueKind: 'local-date',
    dueRule: due.rule,
    dueAt: new Date(due.dueAt),
    dueOffsetHours: null,
    dueTimezone: due.timezone,
    dueLocalDate: due.date,
    dueUtcOffsetSeconds: due.utcOffsetSeconds
  };
}

function scheduleItemFixture(
  position: 0 | 1,
  overrides: Record<string, unknown> = {}
) {
  const { snapshot } = paymentScheduleSnapshotFixture();
  const expected = snapshot.items[position];
  if (!expected) throw new Error(`Missing schedule fixture item ${position}.`);
  const id = position === 0 ? itemId : balanceItemId;
  return {
    id,
    scheduleId,
    position,
    ownerReference: `booking:${scheduleId}:${position}`,
    kind: expected.kind,
    obligationCreateRequestId: `booking-obligation:${scheduleId}:${position}`,
    obligationCreateRequestHash: 'c'.repeat(64),
    obligationId: position === 0 ? obligationId : null,
    ...dueColumns(expected.due),
    amountMinor: expected.amountMinor,
    settledAmountMinor: 0,
    adjustedMinor: 0,
    requiredToConfirm: expected.requiredToConfirm,
    state: position === 0 ? 'bound' : 'pending-binding',
    lockVersion: 1,
    createdAt: scheduleCreatedAt,
    provisioningStartedAt: null,
    boundAt: position === 0 ? now : null,
    settledAt: null,
    ...overrides
  };
}

function scheduleFixture(overrides: Record<string, unknown> = {}) {
  const quote = quoteFixture();
  const { snapshot, serialized } = paymentScheduleSnapshotFixture();
  return {
    id: scheduleId,
    resourceId,
    intakeId,
    paymentHoldId,
    quoteId,
    quoteSnapshotVersion: quote.snapshotVersion,
    quoteSnapshotHash: quote.snapshotHash,
    resourceVersion: 1,
    resourceTimezone: 'Europe/Warsaw',
    pricingPlanId: 'plan-1',
    pricingPlanVersion: 1,
    reservationPolicyId: 'policy-1',
    reservationPolicyVersion: 1,
    reservationPolicyHash: snapshot.reservationPolicyHash,
    currency: 'PLN',
    arrival: quote.arrival,
    departure: quote.departure,
    scheduleMode: 'deposit',
    totalMinor: 2_000,
    rounding: 'half-up',
    snapshotVersion: snapshot.snapshotVersion,
    snapshotHash: serialized.hash,
    snapshot: JSON.parse(serialized.json) as unknown,
    state: 'collectable',
    lockVersion: 1,
    createdAt: new Date(snapshot.createdAt),
    closedAt: null,
    ...overrides
  };
}

function scheduleFixtureWithDepositDue(hours: number) {
  const { snapshot } = paymentScheduleSnapshotFixture();
  const changedSnapshot: BookingPaymentScheduleSnapshot = {
    ...snapshot,
    items: [
      { ...snapshot.items[0]!, due: { kind: 'after-creation', hours } },
      ...snapshot.items.slice(1)
    ]
  };
  const serialized = serializeBookingPaymentScheduleSnapshot(changedSnapshot);
  return scheduleFixture({
    snapshotVersion: changedSnapshot.snapshotVersion,
    snapshotHash: serialized.hash,
    snapshot: JSON.parse(serialized.json) as unknown,
    createdAt: new Date(changedSnapshot.createdAt)
  });
}

type HarnessMode =
  'prepare' | 'resolve' | 'expiry' | 'settlement' | 'late-settlement';

function harness(
  mode: HarnessMode,
  overrides: Record<string, unknown> = {},
  options: { readonly transactionFailures?: number } = {}
) {
  const quote = quoteFixture();
  const state: Record<string, any> = {
    mode,
    resource: { id: resourceId, state: 'active' },
    flow: publicFlow(),
    offerHold: offerHold(),
    intake: intakeFixture(),
    quote,
    paymentHold: undefined,
    schedule: undefined,
    items: [],
    commandReceipts: [],
    settlementReceipts: [],
    reconciliationCases: [],
    specialWishes: undefined,
    ...overrides
  };
  if (
    mode === 'resolve' ||
    mode === 'expiry' ||
    mode === 'settlement' ||
    mode === 'late-settlement'
  ) {
    state.flow = publicFlow({
      stage: 'payment-pending',
      paymentHoldId,
      paymentPublicProtocolCorrelationId: paymentCorrelationId,
      lockVersion: 2,
      expiresAt: new Date('2026-08-28T14:00:00.000Z')
    });
    state.intake = intakeFixture({ paymentHoldId });
    state.paymentHold = paymentHoldFixture();
    state.schedule = scheduleFixture();
    state.items = [scheduleItemFixture(0), scheduleItemFixture(1)];
  }
  if (mode === 'expiry') {
    state.paymentHold = paymentHoldFixture({
      expiresAt: new Date('2026-08-28T11:59:00.000Z')
    });
    state.schedule = scheduleFixture({ state: 'collectable' });
    state.items = [
      scheduleItemFixture(0, {
        state: 'pending-binding',
        obligationId: null,
        boundAt: null
      }),
      scheduleItemFixture(1)
    ];
  }
  if (mode === 'late-settlement') {
    state.flow = publicFlow({
      stage: 'payment-pending',
      paymentHoldId,
      paymentPublicProtocolCorrelationId: paymentCorrelationId,
      lockVersion: 3,
      state: 'expired',
      expiresAt: new Date('2026-08-28T11:59:00.000Z')
    });
    state.paymentHold = paymentHoldFixture({
      state: 'expired',
      expiresAt: new Date('2026-08-28T11:59:00.000Z')
    });
    state.schedule = scheduleFixture({
      state: 'expired',
      closedAt: new Date('2026-08-28T11:59:00.000Z')
    });
  }
  Object.assign(state, overrides);

  const inserted: Array<{ table: unknown; value: any }> = [];
  const updates: Array<{ table: unknown; value: any }> = [];
  const lockedTables: string[] = [];
  const selectRows = (
    table: unknown,
    selection: unknown,
    root: boolean
  ): unknown[] => {
    if (table === bookingResources)
      return state.resource ? [state.resource] : [];
    if (table === bookingHolds) return state.offerHold ? [state.offerHold] : [];
    if (table === bookingQuotes) return state.quote ? [state.quote] : [];
    if (table === bookingReservationIntakes) {
      if (!state.intake) return [];
      return [state.intake];
    }
    if (table === bookingPublicReservationResumeFlows)
      return state.flow ? [state.flow] : [];
    if (table === bookingPaymentHolds) {
      if (root)
        return state.paymentHold
          ? [
              {
                id: state.paymentHold.id,
                resourceId: state.paymentHold.resourceId
              }
            ]
          : [];
      if (state.mode === 'settlement' && selection) return [];
      return state.paymentHold ? [state.paymentHold] : [];
    }
    if (table === bookingPaymentSchedules) {
      if (!state.schedule) return [];
      if (selection && state.mode === 'settlement') {
        return [
          {
            id: state.schedule.id,
            resourceId: state.schedule.resourceId,
            intakeId: state.schedule.intakeId,
            paymentHoldId: state.schedule.paymentHoldId
          }
        ];
      }
      if (selection && state.mode === 'expiry') {
        return [{ id: state.schedule.id, intakeId: state.schedule.intakeId }];
      }
      return [state.schedule];
    }
    if (table === bookingPaymentScheduleItems) return state.items;
    if (table === bookingPaymentSettlementReceipts)
      return state.settlementReceipts;
    if (table === bookingCommandReceipts) return state.commandReceipts;
    if (table === bookingReservations) return [];
    if (table === bookingReservationGuestSnapshots)
      return (
        state.intake?.guestRows ??
        (state.intake?.guest ? [state.intake.guest] : [])
      );
    if (table === bookingReservationLegalReceiptSnapshots)
      return (
        state.intake?.legalRows ??
        (state.intake?.legal ? [state.intake.legal] : [])
      );
    if (table === bookingReservationSpecialWishes)
      return state.specialWishes ? [state.specialWishes] : [];
    if (table === bookingPaymentReconciliationCases)
      return state.reconciliationCases;
    if (table === durableOutboxJobs)
      return state.durableJob ? [state.durableJob] : [];
    return [];
  };
  const query = (root = false, selectionArg?: unknown) => {
    let table: unknown;
    const selection = selectionArg;
    const chain: Record<string, any> = {
      from(value: unknown) {
        table = value;
        return chain;
      },
      where() {
        return chain;
      },
      orderBy() {
        return chain;
      },
      limit() {
        return chain;
      },
      for(mode: string) {
        if (mode === 'update') {
          if (table === bookingResources) lockedTables.push('resource');
          else if (table === bookingReservationIntakes)
            lockedTables.push('intake');
          else if (table === bookingHolds) lockedTables.push('offer-hold');
          else if (table === bookingPaymentHolds)
            lockedTables.push('payment-hold');
          else if (table === bookingPaymentSchedules)
            lockedTables.push('schedule');
          else if (table === bookingPaymentScheduleItems)
            lockedTables.push('item');
          else if (table === bookingPublicReservationResumeFlows)
            lockedTables.push('resume-flow');
        }
        return chain;
      },
      then(
        resolve: (value: unknown[]) => unknown,
        reject?: (reason: unknown) => unknown
      ) {
        return Promise.resolve(selectRows(table, selection, root)).then(
          resolve,
          reject
        );
      }
    };
    return chain;
  };
  const tx = {
    select(selectionArg?: unknown) {
      return query(false, selectionArg);
    },
    insert(table: unknown) {
      let value: any;
      const promise = Promise.resolve({ affectedRows: 1, rowsAffected: 1 });
      const chain: Record<string, any> = {
        then: promise.then.bind(promise),
        onDuplicateKeyUpdate() {
          if (table === durableOutboxJobs) {
            state.durableJob = {
              ...value,
              payloadHash: durablePayloadHash(value.payload),
              status: 'queued',
              id: value.id
            };
          }
          return promise;
        }
      };
      return {
        values(input: Record<string, unknown>) {
          value = input;
          inserted.push({ table, value: input });
          if (table === bookingPaymentHolds) state.paymentHold = input;
          if (table === bookingPaymentSchedules) state.schedule = input;
          // The column default the database would fill in.
          if (table === bookingPaymentScheduleItems)
            state.items = (input as unknown as Record<string, unknown>[]).map(
              (item) => ({ adjustedMinor: 0, ...item })
            );
          if (table === bookingCommandReceipts)
            state.commandReceipts.push(input);
          if (table === bookingReservationGuestSnapshots)
            state.intake.guestRows = [
              { ...input, region: input.region ?? null }
            ];
          if (table === bookingReservationLegalReceiptSnapshots)
            state.intake.legalRows = Array.isArray(input) ? input : [input];
          if (table === bookingReservationSpecialWishes)
            state.specialWishes = input;
          if (table === bookingPaymentSettlementReceipts)
            state.settlementReceipts.push(input);
          if (table === bookingPaymentReconciliationCases)
            state.reconciliationCases.push(input);
          return chain;
        }
      };
    },
    update(table: unknown) {
      const chain: Record<string, any> = {
        set(value: unknown) {
          updates.push({ table, value });
          if (
            table === bookingPublicReservationResumeFlows &&
            value &&
            typeof value === 'object'
          ) {
            Object.assign(state.flow, value);
            if (state.flow.stage === 'payment-pending')
              state.flow.lockVersion = 2;
          }
          if (
            table === bookingReservationIntakes &&
            value &&
            typeof value === 'object'
          )
            Object.assign(state.intake, value);
          if (table === bookingHolds && value && typeof value === 'object')
            Object.assign(state.offerHold, value);
          if (
            table === bookingPaymentHolds &&
            value &&
            typeof value === 'object'
          )
            Object.assign(state.paymentHold, value);
          if (
            table === bookingPaymentSchedules &&
            value &&
            typeof value === 'object'
          )
            Object.assign(state.schedule, value);
          if (
            table === bookingPaymentScheduleItems &&
            value &&
            typeof value === 'object' &&
            state.items[0]
          )
            Object.assign(state.items[0], value);
          return chain;
        },
        where() {
          return Promise.resolve({ affectedRows: 1, rowsAffected: 1 });
        }
      };
      return chain;
    },
    execute() {
      return Promise.resolve([[{ now }], []]);
    }
  };
  let transactionCalls = 0;
  const database = {
    select: (selection?: unknown) => {
      return query(true, selection);
    },
    transaction: async (callback: (value: typeof tx) => unknown) => {
      transactionCalls += 1;
      if (transactionCalls <= (options.transactionFailures ?? 0)) {
        throw Object.assign(new Error('synthetic deadlock'), {
          code: 'ER_LOCK_DEADLOCK',
          errno: 1213
        });
      }
      return callback(tx);
    }
  } as unknown as BookingDatabase;
  return {
    database,
    state,
    inserted,
    updates,
    lockedTables,
    transactionCalls: () => transactionCalls
  };
}

const paymentIds = {
  scheduleId,
  paymentHoldId,
  itemIds: [itemId, balanceItemId]
} as const;

function publicIdFactory() {
  const generated = [scheduleId, paymentHoldId, itemId, balanceItemId];
  let index = 0;
  return () => {
    const value = generated[index++];
    if (!value)
      throw new Error('Unexpected Booking public payment ID allocation.');
    return value;
  };
}

function publicPaymentRequest(
  resumeCarrier = carrier(),
  claimCorrelationId = paymentCorrelationId,
  durationSeconds = 7_200
) {
  return {
    carrier: resumeCarrier,
    paymentCorrelationId: claimCorrelationId,
    collection: issueBookingPaymentCollectionSelection({
      method: 'hosted-online',
      policyId: 'test-hosted-online',
      policyVersion: 1,
      policyHash: 'c'.repeat(64),
      paymentHoldDurationSeconds: durationSeconds
    })
  };
}

function storedDetailsEvidence(state: ReturnType<typeof harness>) {
  return JSON.parse(
    JSON.stringify({
      intake: {
        partyId: state.state.intake.partyId,
        partyVersion: state.state.intake.partyVersion,
        snapshotHash: state.state.intake.snapshotHash,
        snapshot: state.state.intake.snapshot
      },
      guestRows: state.state.intake.guestRows,
      legalRows: state.state.intake.legalRows,
      specialWishes: state.state.specialWishes,
      flow: {
        detailsPublicProtocolCorrelationId:
          state.state.flow.detailsPublicProtocolCorrelationId,
        lockVersion: state.state.flow.lockVersion
      },
      commandReceipts: state.state.commandReceipts
    })
  );
}

describe('Booking public payment-details preparation exact replay', () => {
  it('replays the exact immutable details request', async () => {
    const state = detailsHarness();
    const repository = createBookingPaymentRepository(state.database);
    const request = detailsRequest();

    await expect(
      repository.preparePublicPaymentDetails(request)
    ).resolves.toEqual({ kind: 'created' });
    const evidence = storedDetailsEvidence(state);

    await expect(
      repository.preparePublicPaymentDetails(request)
    ).resolves.toEqual({ kind: 'replayed' });
    expect(storedDetailsEvidence(state)).toEqual(evidence);
  });

  it.each([
    [
      'party id',
      (request: BookingPublicPaymentDetailsPreparationRequest) => ({
        ...request,
        partyId: 'party-2',
        guestSnapshot: { ...request.guestSnapshot, partyId: 'party-2' },
        legalReceipts: request.legalReceipts.map((legal) =>
          createBookingLegalReceiptSnapshot({
            ...legal,
            receipt: { ...legal.receipt, partyId: 'party-2' }
          })
        )
      })
    ],
    [
      'party version',
      (request: BookingPublicPaymentDetailsPreparationRequest) => ({
        ...request,
        partyVersion: 2,
        guestSnapshot: { ...request.guestSnapshot, partyVersion: 2 }
      })
    ],
    [
      'guest',
      (request: BookingPublicPaymentDetailsPreparationRequest) => ({
        ...request,
        guestSnapshot: { ...request.guestSnapshot, givenName: 'Changed' }
      })
    ],
    [
      'legal evidence',
      (request: BookingPublicPaymentDetailsPreparationRequest) => ({
        ...request,
        legalReceipts: request.legalReceipts.map((legal) =>
          createBookingLegalReceiptSnapshot({
            ...legal,
            receipt: { ...legal.receipt, versionLabel: '2026-08-02' }
          })
        )
      })
    ],
    [
      'special-wishes value',
      (request: BookingPublicPaymentDetailsPreparationRequest) => ({
        ...request,
        specialWishes: 'Changed wish'
      })
    ],
    [
      'special-wishes presence',
      (request: BookingPublicPaymentDetailsPreparationRequest) => {
        const { specialWishes: _specialWishes, ...withoutSpecialWishes } =
          request;
        return withoutSpecialWishes;
      }
    ]
  ])(
    'returns conflict for changed %s without mutating stored evidence',
    async (_name, change) => {
      const state = detailsHarness();
      const repository = createBookingPaymentRepository(state.database);
      const request = detailsRequest();

      await expect(
        repository.preparePublicPaymentDetails(request)
      ).resolves.toEqual({ kind: 'created' });
      const evidence = storedDetailsEvidence(state);
      await expect(
        repository.preparePublicPaymentDetails(change(request))
      ).resolves.toEqual({ kind: 'conflict' });
      expect(storedDetailsEvidence(state)).toEqual(evidence);
    }
  );

  it('rejects adding special wishes when the original retry omitted them', async () => {
    const state = detailsHarness();
    const repository = createBookingPaymentRepository(state.database);
    const request = detailsRequest({ specialWishes: undefined });

    await expect(
      repository.preparePublicPaymentDetails(request)
    ).resolves.toEqual({ kind: 'created' });
    const evidence = storedDetailsEvidence(state);
    await expect(
      repository.preparePublicPaymentDetails({
        ...request,
        specialWishes: 'Late arrival'
      })
    ).resolves.toEqual({ kind: 'conflict' });
    expect(storedDetailsEvidence(state)).toEqual(evidence);
  });
});

describe('Booking v12 public payment continuation', () => {
  it('uses the shared seven-day hold bound for delayed collection methods', async () => {
    const state = harness('prepare');
    const repository = createBookingPaymentRepository(state.database, {
      nextId: publicIdFactory()
    });

    await expect(
      repository.preparePublicPaymentResume(
        publicPaymentRequest(
          carrier(),
          paymentCorrelationId,
          BOOKING_PAYMENT_HOLD_MAXIMUM_SECONDS
        )
      )
    ).resolves.toMatchObject({ kind: 'created' });

    expect(state.state.paymentHold.expiresAt.toISOString()).toBe(
      '2026-09-04T12:00:00.000Z'
    );
    expect(
      state.state.schedule.snapshot.collection.paymentHoldDurationSeconds
    ).toBe(BOOKING_PAYMENT_HOLD_MAXIMUM_SECONDS);
  });

  it('atomically transitions offer-review to payment-pending and returns stable server preparation output', async () => {
    const state = harness('prepare');
    const repository = createBookingPaymentRepository(state.database, {
      nextId: publicIdFactory()
    });
    const result = await repository.preparePublicPaymentResume(
      publicPaymentRequest()
    );
    expect(result.kind).toBe('created');
    if (result.kind !== 'created') return;
    expect(result.value).toMatchObject({
      scheduleId,
      paymentHoldId,
      items: [{ itemId }, { itemId: balanceItemId }]
    });
    expect(state.state.flow.stage).toBe('payment-pending');
    expect(state.state.flow.paymentHoldId).toBe(paymentHoldId);
    expect(state.state.flow.paymentPublicProtocolCorrelationId).toBe(
      paymentCorrelationId
    );
    expect(state.state.flow.lockVersion).toBe(2);
    expect(state.state.offerHold.state).toBe('released');
    expect(state.state.intake.paymentHoldId).toBe(paymentHoldId);
    expect(state.state.schedule.snapshotVersion).toBe(
      'booking-payment-schedule-v2'
    );
    expect(state.state.schedule.snapshot.collection).toEqual({
      method: 'hosted-online',
      policyId: 'test-hosted-online',
      policyVersion: 1,
      policyHash: 'c'.repeat(64),
      paymentHoldDurationSeconds: 7_200
    });
    expect(
      state.inserted.some((entry) => entry.table === bookingPaymentHolds)
    ).toBe(true);
    expect(
      state.inserted.some((entry) => entry.table === bookingPaymentSchedules)
    ).toBe(true);
    expect(
      state.inserted.some(
        (entry) => entry.table === bookingPaymentScheduleItems
      )
    ).toBe(true);
    expect(
      state.updates.some(
        (entry) =>
          entry.table === bookingPublicReservationResumeFlows &&
          (entry.value as any).stage === 'payment-pending'
      )
    ).toBe(true);
  });

  it('locks the public payment aggregate in canonical order and retries one transaction-wide deadlock', async () => {
    const state = harness('prepare', {}, { transactionFailures: 1 });
    const repository = createBookingPaymentRepository(state.database, {
      nextId: publicIdFactory()
    });

    await expect(
      repository.preparePublicPaymentResume(publicPaymentRequest())
    ).resolves.toMatchObject({
      kind: 'created',
      value: { scheduleId, paymentHoldId }
    });

    expect(state.transactionCalls()).toBe(2);
    expect(state.lockedTables.slice(0, 4)).toEqual([
      'resource',
      'intake',
      'offer-hold',
      'resume-flow'
    ]);
  });

  it('exactly replays the original branded carrier, while changed duration/current-carrier evidence conflicts', async () => {
    const state = harness('prepare');
    const repository = createBookingPaymentRepository(state.database, {
      nextId: publicIdFactory()
    });
    const original = carrier();
    const first = await repository.preparePublicPaymentResume(
      publicPaymentRequest(original)
    );
    expect(first.kind).toBe('created');

    const replay = await repository.preparePublicPaymentResume(
      publicPaymentRequest(original)
    );
    expect(replay.kind).toBe('replayed');
    if (replay.kind === 'replayed') {
      expect(replay.value.scheduleId).toBe(scheduleId);
      expect(replay.value.paymentHoldId).toBe(paymentHoldId);
      expect(replay.value.items.map((item) => item.itemId)).toEqual([
        itemId,
        balanceItemId
      ]);
    }

    await expect(
      repository.preparePublicPaymentResume(
        publicPaymentRequest(original, paymentCorrelationId, 7_201)
      )
    ).resolves.toEqual({ kind: 'conflict' });

    await expect(
      repository.preparePublicPaymentResume(
        publicPaymentRequest(
          carrier(1, { correlationId: 'changed-public-payment-correlation' })
        )
      )
    ).resolves.toEqual({ kind: 'conflict' });

    await expect(
      repository.preparePublicPaymentResume(
        publicPaymentRequest(original, 'different-payment-claim')
      )
    ).resolves.toEqual({ kind: 'conflict' });

    const receiptCount = state.state.commandReceipts.length;
    const advanced = carrier(2);
    await expect(
      repository.preparePublicPaymentResume(publicPaymentRequest(advanced))
    ).resolves.toEqual({ kind: 'conflict' });
    expect(state.state.commandReceipts).toHaveLength(receiptCount);
    expect(state.state.flow.stage).toBe('payment-pending');
    expect(state.state.flow.lockVersion).toBe(2);
  });

  it('rejects public replay when a recomputed v2 snapshot commits different collection policy evidence', async () => {
    const state = harness('prepare');
    const repository = createBookingPaymentRepository(state.database, {
      nextId: publicIdFactory()
    });
    const original = carrier();
    await expect(
      repository.preparePublicPaymentResume(publicPaymentRequest(original))
    ).resolves.toMatchObject({ kind: 'created' });

    state.state.schedule.snapshot.collection = {
      method: 'bank-transfer',
      policyId: 'tampered-bank-transfer',
      policyVersion: 9,
      policyHash: 'd'.repeat(64),
      paymentHoldDurationSeconds: 7_200
    };
    const rewritten = serializeBookingPaymentScheduleSnapshot(
      state.state.schedule.snapshot
    );
    state.state.schedule.snapshotHash = rewritten.hash;

    await expect(
      repository.preparePublicPaymentResume(publicPaymentRequest(original))
    ).resolves.toEqual({ kind: 'conflict' });
  });

  it('private preparation refuses to release an offer hold with an active public bearer flow', async () => {
    const state = harness('prepare');
    const repository = createBookingPaymentRepository(state.database);
    const request: BookingPaymentPreparationRequest = {
      intakeId,
      expectedIntakeVersion: 1,
      durationSeconds: 7_200,
      ids: paymentIds
    };
    await expect(repository.preparePaymentSchedule(request)).resolves.toEqual({
      kind: 'conflict'
    });
    expect(state.inserted).toHaveLength(0);
    expect(state.state.offerHold.state).toBe('active');
  });

  it('resolves only the advanced branded carrier and keeps collectable instructions out of its public status projection', async () => {
    const state = harness('resolve');
    const repository = createBookingPaymentRepository(state.database);
    const result = await repository.resolvePublicPaymentResume(carrier(2));

    expect(result).toEqual({
      status: {
        state: 'awaiting-payment',
        expiresAt: '2026-08-28T14:00:00.000Z'
      },
      collection: null,
      collectable: {
        obligationId,
        amountMinor: 700,
        currency: 'PLN',
        deadlineAt: '2026-08-28T14:00:00.000Z',
        correlationId: `booking-payment:${scheduleId}`,
        idempotencyKey: `booking-collection:${obligationId}`
      }
    });
    expect(Object.keys(result!.status)).toEqual(['state', 'expiresAt']);
    expect(JSON.stringify(result!.status)).not.toContain(obligationId);
    expect(JSON.stringify(result!.status)).not.toContain(paymentHoldId);
    expect(JSON.stringify(result!.status)).not.toContain(scheduleId);
    expect(result!.collectable).not.toBe(result!.status);
  });

  it('recovers an active payment continuation from exact token material without reopening offer review', async () => {
    const repository = createBookingPaymentRepository(
      harness('resolve').database
    );
    const result = await repository.resolvePublicPaymentResumeToken(
      resumeToken,
      'en'
    );

    expect(result).toMatchObject({
      status: {
        state: 'awaiting-payment',
        expiresAt: '2026-08-28T14:00:00.000Z'
      },
      collectable: { obligationId, amountMinor: 700, currency: 'PLN' },
      carrier: { flowId, locale: 'en', lockVersion: 2 }
    });
    expect(result?.carrier).not.toBeNull();
    // A copied carrier is a structural forgery, even if it retains the same fields.
    await expect(
      repository.resolvePublicPaymentResume({ ...result!.carrier! })
    ).resolves.toBeNull();
  });

  it('makes token recovery fail closed for invalid material, locale/stage mismatch, and linked-evidence drift', async () => {
    const cases: Array<[string, ReturnType<typeof harness>, unknown, unknown]> =
      [
        [
          'wrong hash',
          harness('resolve'),
          { ...resumeToken, hash: 'b'.repeat(64) },
          'en'
        ],
        [
          'invalid material',
          harness('resolve'),
          { keyId: resumeToken.keyId },
          'en'
        ],
        ['wrong locale', harness('resolve'), resumeToken, 'pl'],
        [
          'offer stage',
          harness('resolve', { flow: publicFlow() }),
          resumeToken,
          'en'
        ],
        [
          'privacy drift',
          harness('resolve', {
            intake: intakeFixture({ paymentHoldId, privacyState: 'restricted' })
          }),
          resumeToken,
          'en'
        ],
        [
          'schedule linkage drift',
          harness('resolve', {
            schedule: scheduleFixture({ intakeId: 'other-intake' })
          }),
          resumeToken,
          'en'
        ]
      ];
    for (const [name, state, token, locale] of cases) {
      await expect(
        createBookingPaymentRepository(
          state.database
        ).resolvePublicPaymentResumeToken(token, locale),
        name
      ).resolves.toBeNull();
    }
  });

  it('keeps terminal payment-stage token reads status-only', async () => {
    const confirmedState = harness('resolve', {
      flow: publicFlow({
        stage: 'payment-pending',
        paymentHoldId,
        paymentPublicProtocolCorrelationId: paymentCorrelationId,
        lockVersion: 3,
        state: 'completed',
        completedAt: now,
        expiresAt: new Date('2026-08-28T14:00:00.000Z')
      }),
      intake: intakeFixture({
        paymentHoldId,
        state: 'confirmed',
        confirmedAt: now
      }),
      paymentHold: paymentHoldFixture({ state: 'confirmed', confirmedAt: now }),
      schedule: scheduleFixture({ state: 'confirmed', closedAt: now }),
      items: [
        itemFixture({
          state: 'settled',
          settledAmountMinor: 700,
          settledAt: now
        }),
        scheduleItemFixture(1)
      ],
      settlementReceipts: [
        {
          id: 'receipt-1',
          scheduleItemId: itemId,
          paymentHoldId,
          outcome: 'confirmed'
        }
      ]
    });
    const expiredState = harness('resolve', {
      flow: publicFlow({
        stage: 'payment-pending',
        paymentHoldId,
        paymentPublicProtocolCorrelationId: paymentCorrelationId,
        lockVersion: 3,
        state: 'expired',
        expiresAt: new Date('2026-08-28T11:59:00.000Z')
      }),
      paymentHold: paymentHoldFixture({
        state: 'expired',
        expiresAt: new Date('2026-08-28T11:59:00.000Z')
      }),
      schedule: scheduleFixture({ state: 'expired', closedAt: now })
    });

    for (const [name, repository, status] of [
      [
        'confirmed',
        createBookingPaymentRepository(confirmedState.database),
        { state: 'confirmed' }
      ],
      [
        'expired',
        createBookingPaymentRepository(expiredState.database),
        { state: 'expired' }
      ]
    ] as const) {
      const result = await repository.resolvePublicPaymentResumeToken(
        resumeToken,
        'en'
      );
      expect(result?.status, name).toEqual(status);
      expect(result?.carrier, name).toBeNull();
      expect(result?.collectable, name).toBeNull();
    }

    const reconciledTerminal = harness('resolve', {
      flow: publicFlow({
        stage: 'payment-pending',
        paymentHoldId,
        paymentPublicProtocolCorrelationId: paymentCorrelationId,
        lockVersion: 3,
        state: 'expired',
        expiresAt: new Date('2026-08-28T11:59:00.000Z')
      }),
      paymentHold: paymentHoldFixture({
        state: 'expired',
        expiresAt: new Date('2026-08-28T11:59:00.000Z')
      }),
      schedule: scheduleFixture({ state: 'expired', closedAt: now }),
      reconciliationCases: [
        {
          id: 'case-1',
          scheduleId,
          paymentHoldId,
          state: 'open',
          receiptId: 'receipt-1'
        }
      ]
    });
    await expect(
      createBookingPaymentRepository(
        reconciledTerminal.database
      ).resolvePublicPaymentResumeToken(resumeToken, 'en')
    ).resolves.toEqual({
      status: { state: 'needs-assistance' },
      collection: null,
      collectable: null,
      carrier: null
    });
  });

  it('verifies only the exact payment-stage proof, protocol, correlation, and durable aggregate lifecycle', async () => {
    const input = {
      proofId: flowId,
      proofKind: BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND,
      protocolId: BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID,
      correlationId: paymentCorrelationId
    } as const;
    await expect(
      createBookingPaymentRepository(
        harness('resolve').database
      ).verifyPublicPaymentResumeHandoff(input)
    ).resolves.toBe(true);

    for (const changed of [
      { ...input, proofKind: 'booking-public-reservation-offer-v1' },
      { ...input, protocolId: 'booking.public-reservation.offer' },
      { ...input, correlationId: 'wrong-correlation' },
      { ...input, proofId: 'not-a-uuid' }
    ]) {
      await expect(
        createBookingPaymentRepository(
          harness('resolve').database
        ).verifyPublicPaymentResumeHandoff(changed)
      ).resolves.toBe(false);
    }

    const lifecycle = harness('resolve');
    lifecycle.state.flow.stage = 'offer-review';
    await expect(
      createBookingPaymentRepository(
        lifecycle.database
      ).verifyPublicPaymentResumeHandoff(input)
    ).resolves.toBe(false);

    const drift = harness('resolve');
    drift.state.schedule.quoteSnapshotHash = 'f'.repeat(64);
    await expect(
      createBookingPaymentRepository(
        drift.database
      ).verifyPublicPaymentResumeHandoff(input)
    ).resolves.toBe(false);
  });

  it('projects every accepted public payment status without leaking payment evidence', async () => {
    const awaiting = await createBookingPaymentRepository(
      harness('resolve').database
    ).resolvePublicPaymentResume(carrier(2));
    expect(awaiting?.status).toEqual({
      state: 'awaiting-payment',
      expiresAt: '2026-08-28T14:00:00.000Z'
    });

    const processingState = harness('resolve', {
      schedule: scheduleFixture({ state: 'pending-binding' }),
      items: [
        itemFixture({
          state: 'provisioning',
          obligationId: null,
          boundAt: null
        }),
        scheduleItemFixture(1)
      ]
    });
    const processing = await createBookingPaymentRepository(
      processingState.database
    ).resolvePublicPaymentResume(carrier(2));
    expect(processing?.status).toEqual({
      state: 'processing',
      expiresAt: '2026-08-28T14:00:00.000Z'
    });
    expect(processing?.collectable).toBeNull();

    const confirmedState = harness('resolve', {
      flow: publicFlow({
        stage: 'payment-pending',
        paymentHoldId,
        lockVersion: 3,
        state: 'completed',
        completedAt: now,
        expiresAt: new Date('2026-08-28T14:00:00.000Z')
      }),
      intake: intakeFixture({
        paymentHoldId,
        state: 'confirmed',
        confirmedAt: now
      }),
      paymentHold: paymentHoldFixture({ state: 'confirmed', confirmedAt: now }),
      schedule: scheduleFixture({ state: 'confirmed', closedAt: now }),
      items: [
        itemFixture({
          state: 'settled',
          settledAmountMinor: 700,
          settledAt: now
        }),
        scheduleItemFixture(1)
      ],
      settlementReceipts: [
        {
          id: 'receipt-1',
          scheduleItemId: itemId,
          paymentHoldId,
          outcome: 'confirmed'
        }
      ]
    });
    const confirmed = await createBookingPaymentRepository(
      confirmedState.database
    ).resolvePublicPaymentResume(carrier(2));
    expect(confirmed?.status).toEqual({ state: 'confirmed' });

    const expiredState = harness('resolve', {
      flow: publicFlow({
        stage: 'payment-pending',
        paymentHoldId,
        lockVersion: 3,
        state: 'expired',
        expiresAt: new Date('2026-08-28T11:59:00.000Z')
      }),
      paymentHold: paymentHoldFixture({
        state: 'expired',
        expiresAt: new Date('2026-08-28T11:59:00.000Z')
      }),
      schedule: scheduleFixture({ state: 'expired', closedAt: now })
    });
    const expired = await createBookingPaymentRepository(
      expiredState.database
    ).resolvePublicPaymentResume(carrier(2));
    expect(expired?.status).toEqual({ state: 'expired' });

    const assistanceState = harness('resolve', {
      reconciliationCases: [
        {
          id: 'case-1',
          scheduleId,
          paymentHoldId,
          state: 'open',
          receiptId: 'receipt-1'
        }
      ]
    });
    const assistance = await createBookingPaymentRepository(
      assistanceState.database
    ).resolvePublicPaymentResume(carrier(2));
    expect(assistance?.status).toEqual({ state: 'needs-assistance' });

    for (const result of [
      awaiting,
      processing,
      confirmed,
      expired,
      assistance
    ]) {
      expect(JSON.stringify(result?.status)).not.toMatch(
        /id|provider|failure|obligation|attempt|schedule|reservation|amount|currency|carrier|collectable/i
      );
    }
  });

  it('rejects the stale/original carrier and every non-collectable payment condition', async () => {
    const scenarios: Array<[string, Record<string, unknown>]> = [
      [
        'privacy-restricted',
        { intake: intakeFixture({ paymentHoldId, privacyState: 'restricted' }) }
      ],
      [
        'inactive-hold',
        { paymentHold: paymentHoldFixture({ state: 'released' }) }
      ],
      [
        'expired-flow',
        {
          flow: publicFlow({
            stage: 'payment-pending',
            paymentHoldId,
            lockVersion: 2,
            expiresAt: new Date('2026-08-28T11:59:00.000Z')
          })
        }
      ],
      [
        'expired-hold',
        {
          paymentHold: paymentHoldFixture({
            expiresAt: new Date('2026-08-28T11:59:00.000Z')
          })
        }
      ],
      [
        'schedule-linkage-mismatch',
        { schedule: scheduleFixture({ intakeId: 'other-intake' }) }
      ],
      ['closed-schedule', { schedule: scheduleFixture({ closedAt: now }) }],
      [
        'unbound-item',
        {
          items: [
            itemFixture({ obligationId: null, state: 'pending-binding' }),
            scheduleItemFixture(1)
          ]
        }
      ],
      [
        'settled-item',
        {
          items: [
            itemFixture({ state: 'settled', settledAmountMinor: 700 }),
            scheduleItemFixture(1)
          ]
        }
      ]
    ];
    for (const [name, overrides] of scenarios) {
      const state = harness('resolve', overrides);
      const repository = createBookingPaymentRepository(state.database);
      const result = await repository.resolvePublicPaymentResume(carrier(2));
      if (name === 'unbound-item' || name === 'settled-item') {
        expect(result?.collectable, name).toBeNull();
      } else {
        expect(result, name).toBeNull();
      }
    }

    const state = harness('resolve');
    const repository = createBookingPaymentRepository(state.database);
    await expect(
      repository.resolvePublicPaymentResume(carrier(1))
    ).resolves.toBeNull();
    await expect(
      repository.resolvePublicPaymentResume({ ...carrier(2) })
    ).resolves.toBeNull();
  });

  it('allows an explicit public continuation to pay a required deposit before its due-by time', async () => {
    const state = harness('resolve', {
      schedule: scheduleFixtureWithDepositDue(2),
      items: [
        itemFixture({ dueKind: 'after-creation', dueOffsetHours: 2 }),
        scheduleItemFixture(1)
      ]
    });

    await expect(
      createBookingPaymentRepository(state.database).resolvePublicPaymentResume(
        carrier(2)
      )
    ).resolves.toMatchObject({
      status: { state: 'awaiting-payment' },
      collectable: { obligationId, amountMinor: 700, currency: 'PLN' }
    });
  });

  it('rejects corrupted schedule snapshots and row evidence before exposing a collectable instruction', async () => {
    const scenarios: Array<[string, (state: Record<string, any>) => void]> = [
      [
        'corrupt snapshot',
        (state) => {
          state.schedule.snapshot = {};
        }
      ],
      [
        'snapshot hash mismatch',
        (state) => {
          state.schedule.snapshotHash = 'f'.repeat(64);
        }
      ],
      [
        'header mismatch',
        (state) => {
          state.schedule.resourceTimezone = 'UTC';
        }
      ],
      [
        'row amount drift',
        (state) => {
          state.items[0].amountMinor = 701;
        }
      ],
      [
        'row due drift',
        (state) => {
          state.items[0].dueOffsetHours = 2;
        }
      ]
    ];
    for (const [name, mutate] of scenarios) {
      const state = harness('resolve');
      mutate(state.state);
      const repository = createBookingPaymentRepository(state.database);
      expect(
        await repository.resolvePublicPaymentResume(carrier(2)),
        name
      ).toBeNull();
    }
  });

  it('rejects corrupted immutable schedule evidence before provisioning or settlement side effects', async () => {
    const provisioning = harness('resolve', {
      items: [
        scheduleItemFixture(0, {
          state: 'pending-binding',
          obligationId: null,
          boundAt: null
        }),
        scheduleItemFixture(1)
      ]
    });
    provisioning.state.schedule.snapshotHash = 'f'.repeat(64);
    let providerCalls = 0;
    const provisioningRepository = createBookingPaymentRepository(
      provisioning.database,
      {
        obligationProvisioning: {
          async provisionObligation() {
            providerCalls += 1;
            throw new Error('provider must not be reached');
          },
          async recoverObligation() {
            providerCalls += 1;
            throw new Error('provider must not be reached');
          }
        }
      }
    );
    await expect(
      provisioningRepository.provisionAndBindObligation(itemId)
    ).resolves.toEqual({ kind: 'conflict' });
    expect(providerCalls).toBe(0);

    const settlement = harness('settlement');
    settlement.state.schedule.snapshotHash = 'f'.repeat(64);
    const settlementRepository = createBookingPaymentRepository(
      settlement.database
    );
    const evidence: PaymentSettlementEvidence = {
      settlementId: 'corrupt-snapshot-settlement',
      obligationId,
      amountMinor: 700,
      currency: 'PLN',
      settledAt: '2026-08-28T11:59:00.000Z',
      idempotencyKey: 'corrupt-snapshot-settlement-key',
      correlationId: 'corrupt-snapshot-settlement-correlation'
    };
    await expect(
      settlementRepository.consumeVerifiedPaymentSettlement(evidence)
    ).resolves.toEqual({ kind: 'conflict' });
    expect(settlement.state.settlementReceipts).toEqual([]);
    expect(settlement.updates).toEqual([]);
  });

  it('does not replay the original carrier after terminal or mismatched payment evidence', async () => {
    const scenarios: Array<[string, (state: Record<string, any>) => void]> = [
      [
        'completed flow',
        (state) => {
          state.flow.state = 'completed';
        }
      ],
      [
        'expired flow',
        (state) => {
          state.flow.state = 'expired';
        }
      ],
      [
        'revoked flow',
        (state) => {
          state.flow.state = 'revoked';
        }
      ],
      [
        'expired payment hold',
        (state) => {
          state.paymentHold.state = 'expired';
        }
      ],
      [
        'expired schedule',
        (state) => {
          state.schedule.state = 'expired';
        }
      ],
      [
        'closed schedule',
        (state) => {
          state.schedule.closedAt = now;
        }
      ],
      [
        'payment-hold linkage drift',
        (state) => {
          state.schedule.paymentHoldId = 'other-payment-hold';
        }
      ]
    ];
    for (const [name, mutate] of scenarios) {
      const state = harness('prepare');
      const repository = createBookingPaymentRepository(state.database, {
        nextId: publicIdFactory()
      });
      const original = carrier();
      await expect(
        repository.preparePublicPaymentResume(publicPaymentRequest(original))
      ).resolves.toMatchObject({ kind: 'created' });
      mutate(state.state);
      await expect(
        repository.preparePublicPaymentResume(publicPaymentRequest(original)),
        name
      ).resolves.toEqual({ kind: 'conflict' });
    }
  });

  it('materializes payment-hold expiry and terminalizes the payment-stage public flow', async () => {
    const state = harness('expiry');
    const repository = createBookingPaymentRepository(state.database);
    await expect(repository.materializeExpiredPaymentHolds(1)).resolves.toBe(1);
    expect(state.state.paymentHold.state).toBe('expired');
    expect(state.state.schedule.state).toBe('expired');
    expect(state.state.flow.state).toBe('expired');
    expect(
      state.updates.some(
        (entry) =>
          entry.table === bookingPublicReservationResumeFlows &&
          (entry.value as any).state === 'expired'
      )
    ).toBe(true);
  });

  it('confirms accepted settlement and never resurrects a payment flow after late settlement', async () => {
    const accepted = harness('settlement');
    const acceptedRepository = createBookingPaymentRepository(
      accepted.database,
      { nextId: () => 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }
    );
    const evidence: PaymentSettlementEvidence = {
      settlementId: 'settlement-1',
      obligationId,
      amountMinor: 700,
      currency: 'PLN',
      settledAt: '2026-08-28T11:59:00.000Z',
      idempotencyKey: 'settlement-key-1',
      correlationId: 'settlement-correlation-1'
    };
    await expect(
      acceptedRepository.consumeVerifiedPaymentSettlement(evidence)
    ).resolves.toEqual({ kind: 'recorded' });
    expect(accepted.state.flow.state).toBe('completed');
    expect(accepted.state.schedule.state).toBe('confirmed');
    expect(accepted.state.paymentHold.state).toBe('confirmed');

    const late = harness('late-settlement');
    const lateRepository = createBookingPaymentRepository(late.database);
    await expect(
      lateRepository.consumeVerifiedPaymentSettlement(evidence)
    ).resolves.toEqual({ kind: 'recorded' });
    expect(late.state.flow.state).toBe('expired');
    expect(
      late.updates.some(
        (entry) =>
          entry.table === bookingPublicReservationResumeFlows &&
          (entry.value as any).state === 'completed'
      )
    ).toBe(false);
    expect(
      late.inserted.some(
        (entry) => entry.table === bookingPaymentReconciliationCases
      )
    ).toBe(true);
    await expect(
      lateRepository.resolvePublicPaymentResume(carrier(2))
    ).resolves.toMatchObject({
      status: { state: 'needs-assistance' },
      collectable: null
    });
  });
});
