import { describe, expect, it } from 'vitest';
import {
  bookingPaymentHolds,
  bookingPaymentSchedules,
  bookingPaymentSettlementReceipts,
  bookingPaymentReconciliationCases,
  bookingCommandReceipts,
  bookingPaymentScheduleItems,
  bookingQuotes,
  bookingReservationGuestSnapshots,
  bookingReservationLegalReceiptSnapshots,
  bookingReservationIntakes,
  bookingResources
} from '../../packages/modules/booking/src/server/db-schema';
import { durableOutboxJobs } from '@carlinacms/sveltekit/server/db/schema/core';
import { durablePayloadHash } from '@carlinacms/sveltekit/server/durable-work';
import type { BookingDatabase } from '../../packages/modules/booking/src/server/database';
import type {
  PaymentObligationProvisioningContract,
  PaymentObligationProvisioningRequest,
  PaymentSettlementEvidence
} from '@carlinacms/domain-contracts';
import { createBookingPaymentRepository } from '../../packages/modules/booking/src/server/payment-repository';
import {
  createBookingGuestSnapshot,
  createBookingLegalReceiptSnapshot,
  createBookingReservationIntakeBundle,
  serializeBookingGuestSnapshot
} from '../../packages/modules/booking/src/server/reservation-intake';
import {
  createBookingQuoteSnapshotV2,
  serializeBookingQuoteSnapshotV2
} from '../../packages/modules/booking/src/server/quote-snapshot';
import {
  bookingReservationPolicySnapshotHash,
  createBookingReservationPolicySnapshot
} from '../../packages/modules/booking/src/server/reservation-policy';
import { evaluateBookingPricing } from '../../packages/modules/booking/src/pricing';
import type { BookingCommunicationDispatchConfiguration } from '../../packages/modules/booking/src/server/communication-dispatch';
import {
  serializeBookingPaymentScheduleSnapshot,
  type BookingPaymentScheduleItem,
  type BookingPaymentScheduleItemKind,
  type BookingPaymentScheduleDue,
  type BookingPaymentScheduleSnapshot
} from '../../packages/modules/booking/src/server/payment-schedule';

const at = new Date('2026-08-28T12:00:00.123Z');
const scheduleAt = new Date('2026-08-28T12:00:00.000Z');
const itemId = '11111111-1111-4111-8111-111111111111';
const obligationId = 'obligation-1';
const scheduleId = '22222222-2222-4222-8222-222222222222';
const paymentHoldId = '33333333-3333-4333-8333-333333333333';
const settlementEvidence = {
  settlementId: 'settlement-1',
  obligationId: obligationId,
  amountMinor: 700,
  currency: 'PLN',
  settledAt: '2026-08-28T11:59:00.000Z',
  idempotencyKey: 'settlement-key-1',
  correlationId: 'settlement-correlation-1'
} as const;

type BookingPaymentScheduleAuditItem = Omit<
  typeof bookingPaymentScheduleItems.$inferSelect,
  'kind'
> & { readonly kind: BookingPaymentScheduleItemKind };

const communicationConfiguration: BookingCommunicationDispatchConfiguration = {
  internalRecipient: 'bookings@example.com',
  internalLocale: 'pl',
  messageIdDomain: 'mail.example.com',
  retentionDays: 30
};

/** Build the immutable evidence required by the first-confirmation path. */
function communicationFixture() {
  const policy = createBookingReservationPolicySnapshot({
    id: 'policy-1',
    resourceId: 'resource-1',
    version: 1,
    label: 'Villa policy',
    deposit: { mode: 'fixed-minor', amountMinor: 700, dueWithinHours: 24 },
    balanceDue: { mode: 'on-arrival' },
    cancellation: { mode: 'non-refundable' }
  });
  const pricingPlan = {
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
  } as const;
  const pricing = evaluateBookingPricing(pricingPlan, {
    resourceId: 'resource-1',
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
  const quote = createBookingQuoteSnapshotV2(
    {
      id: 'resource-1',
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
  const quoteSerialized = serializeBookingQuoteSnapshotV2(quote);
  const guest = createBookingGuestSnapshot({
    snapshotId: 'guest-snapshot-1',
    partyId: 'party-1',
    partyVersion: 1,
    preferredLocale: 'pl-PL',
    givenName: 'Alicja',
    familyName: 'Gosc',
    email: 'guest@example.com',
    phone: '+48123456789',
    address: {
      streetAddress: 'ul. Testowa 1',
      postalCode: '00-001',
      locality: 'Warsaw',
      countryCode: 'PL'
    }
  });
  const legal = createBookingLegalReceiptSnapshot({
    requirementCode: 'terms-and-conditions',
    receipt: {
      receiptId: 'legal-receipt-1',
      subjectId: 'intake-1',
      partyId: 'party-1',
      documentCode: 'terms-and-conditions',
      versionLabel: '2026-08-01',
      locale: 'pl-PL',
      contentHash: 'a'.repeat(64),
      kind: 'acknowledged',
      channel: 'web',
      requestId: 'legal-request-1',
      occurredAt: '2026-08-26T10:20:30.000Z',
      recordedAt: '2026-08-26T10:20:31.000Z',
      correlationId: 'legal-correlation-1'
    }
  });
  const bundle = createBookingReservationIntakeBundle({
    id: 'intake-1',
    resourceId: 'resource-1',
    holdId: 'hold-1',
    quoteId: 'quote-1',
    quoteSnapshotHash: quoteSerialized.hash,
    arrival: '2026-09-01',
    departure: '2026-09-03',
    partyId: 'party-1',
    partyVersion: 1,
    guestSnapshot: guest,
    legalReceipts: [legal]
  });
  const legalSnapshot = bundle.legalReceipts[0]!;
  const legalSerialized = bundle.serializations.legalReceipts[0]!;
  return {
    quote: {
      id: 'quote-1',
      resourceId: 'resource-1',
      resourceVersion: 1,
      resourceCode: 'seaside-villa',
      resourceLabel: 'Seaside Villa',
      resourceTimezone: 'Europe/Warsaw',
      resourceCurrency: 'PLN',
      pricingPlanId: 'plan-1',
      pricingPlanVersion: 1,
      reservationPolicyId: 'policy-1',
      reservationPolicyVersion: 1,
      reservationPolicyHash: bookingReservationPolicySnapshotHash(policy),
      evaluatorVersion: 'booking-pricing-v1',
      snapshotVersion: quote.snapshotVersion,
      snapshotHash: quoteSerialized.hash,
      snapshot: JSON.parse(quoteSerialized.json) as unknown,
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
      issuedAt: new Date('2026-08-28T10:00:00.000Z'),
      offerExpiresAt: new Date('2026-08-28T11:00:00.000Z'),
      createdAt: at
    },
    guest: {
      intakeId: 'intake-1',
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
      snapshotHash: bundle.serializations.guest.hash,
      snapshot: JSON.parse(
        serializeBookingGuestSnapshot(guest).json
      ) as unknown,
      createdAt: at
    },
    legal: {
      intakeId: 'intake-1',
      requirementCode: legalSnapshot.requirementCode,
      receiptId: legalSnapshot.receipt.receiptId,
      subjectId: legalSnapshot.receipt.subjectId,
      partyId: legalSnapshot.receipt.partyId,
      documentCode: legalSnapshot.receipt.documentCode,
      versionLabel: legalSnapshot.receipt.versionLabel,
      locale: legalSnapshot.receipt.locale,
      contentHash: legalSnapshot.receipt.contentHash,
      kind: legalSnapshot.receipt.kind,
      channel: legalSnapshot.receipt.channel,
      requestId: legalSnapshot.receipt.requestId,
      occurredAt: new Date(legalSnapshot.receipt.occurredAt),
      recordedAt: new Date(legalSnapshot.receipt.recordedAt),
      correlationId: legalSnapshot.receipt.correlationId,
      snapshotVersion: legalSnapshot.snapshotVersion,
      snapshotHash: legalSerialized.hash,
      snapshot: JSON.parse(legalSerialized.json) as unknown,
      createdAt: at
    },
    intake: {
      id: 'intake-1',
      resourceId: 'resource-1',
      holdId: 'hold-1',
      paymentHoldId: 'hold-1',
      quoteId: 'quote-1',
      quoteSnapshotHash: quoteSerialized.hash,
      arrival: '2026-09-01',
      departure: '2026-09-03',
      privacyState: 'active',
      state: 'prepared',
      partyId: 'party-1',
      partyVersion: 1,
      snapshotVersion: bundle.root.snapshotVersion,
      snapshotHash: bundle.serializations.root.hash,
      snapshot: JSON.parse(bundle.serializations.root.json) as unknown,
      lockVersion: 1,
      createdAt: at,
      updatedAt: at,
      preparedAt: at,
      confirmedAt: null,
      anonymizedAt: null
    },
    hold: {
      id: 'hold-1',
      resourceId: 'resource-1',
      quoteId: 'quote-1',
      quoteSnapshotHash: quoteSerialized.hash,
      arrival: '2026-09-01',
      departure: '2026-09-03',
      state: 'active',
      expiresAt: new Date('2026-08-28T13:00:00.000Z'),
      releasedAt: null,
      confirmedAt: null,
      lockVersion: 1,
      createdAt: at,
      updatedAt: at
    },
    schedule: {
      id: scheduleId,
      resourceId: 'resource-1',
      intakeId: 'intake-1',
      paymentHoldId: 'hold-1',
      quoteId: 'quote-1',
      quoteSnapshotVersion: quote.snapshotVersion,
      quoteSnapshotHash: quoteSerialized.hash,
      resourceVersion: 1,
      resourceTimezone: 'Europe/Warsaw',
      pricingPlanId: 'plan-1',
      pricingPlanVersion: 1,
      reservationPolicyId: 'policy-1',
      reservationPolicyVersion: 1,
      reservationPolicyHash: bookingReservationPolicySnapshotHash(policy),
      currency: 'PLN',
      arrival: '2026-09-01',
      departure: '2026-09-03',
      scheduleMode: 'deposit',
      totalMinor: 2_000,
      rounding: 'half-up',
      snapshotVersion: 'booking-payment-schedule-v1',
      snapshotHash: 'b'.repeat(64),
      snapshot: {},
      state: 'collectable',
      lockVersion: 1,
      createdAt: at,
      closedAt: null
    },
    item: {
      ...pendingItem(),
      obligationId: settlementEvidence.obligationId,
      state: 'bound',
      boundAt: at
    }
  };
}

function pendingItem(): BookingPaymentScheduleAuditItem {
  return {
    id: itemId,
    scheduleId,
    position: 0,
    ownerReference: `booking:${scheduleId}:0`,
    kind: 'deposit',
    obligationCreateRequestId: `booking-obligation:${scheduleId}:0`,
    obligationCreateRequestHash: 'a'.repeat(64),
    obligationId: null,
    dueKind: 'after-creation',
    dueRule: null,
    dueAt: null,
    dueOffsetHours: 1,
    dueTimezone: null,
    dueLocalDate: null,
    dueUtcOffsetSeconds: null,
    amountMinor: 700,
    settledAmountMinor: 0,
    adjustedMinor: 0,
    requiredToConfirm: true,
    state: 'pending-binding',
    lockVersion: 1,
    createdAt: at,
    provisioningStartedAt: null,
    boundAt: null,
    settledAt: null
  };
}

function scheduleDueFromRow(
  row: BookingPaymentScheduleAuditItem
): BookingPaymentScheduleDue {
  if (row.dueKind === 'immediate') return { kind: 'immediate' };
  if (
    row.dueKind === 'after-creation' &&
    typeof row.dueOffsetHours === 'number'
  ) {
    return { kind: 'after-creation', hours: row.dueOffsetHours };
  }
  throw new Error('Audit fixture payment due evidence is invalid.');
}

function authenticatedScheduleRow(
  rows: readonly BookingPaymentScheduleAuditItem[],
  overrides: Record<string, unknown> = {}
) {
  const quoteSnapshotHash =
    typeof overrides.quoteSnapshotHash === 'string'
      ? overrides.quoteSnapshotHash
      : 'b'.repeat(64);
  const reservationPolicyHash =
    typeof overrides.reservationPolicyHash === 'string'
      ? overrides.reservationPolicyHash
      : 'c'.repeat(64);
  const items: BookingPaymentScheduleItem[] = rows.map((row) => ({
    kind: row.kind,
    amountMinor: row.amountMinor,
    requiredToConfirm: row.requiredToConfirm,
    due: scheduleDueFromRow(row)
  }));
  const snapshot: BookingPaymentScheduleSnapshot = {
    snapshotVersion: 'booking-payment-schedule-v1',
    quoteId: 'quote-1',
    quoteSnapshotVersion: 'booking-quote-snapshot-v2',
    quoteSnapshotHash,
    resourceId: 'resource-1',
    resourceVersion: 1,
    resourceTimezone: 'Europe/Warsaw',
    pricingPlanId: 'plan-1',
    pricingPlanVersion: 1,
    reservationPolicyId: 'policy-1',
    reservationPolicyVersion: 1,
    reservationPolicyHash,
    currency: 'PLN',
    arrival: '2026-09-01',
    departure: '2026-09-03',
    scheduleMode: items[0]?.kind === 'full' ? 'full' : 'deposit',
    totalMinor: items.reduce((total, item) => total + item.amountMinor, 0),
    rounding: 'half-up',
    createdAt: scheduleAt.toISOString(),
    items
  };
  const serialized = serializeBookingPaymentScheduleSnapshot(snapshot);
  return {
    id: scheduleId,
    resourceId: snapshot.resourceId,
    intakeId: 'intake-1',
    paymentHoldId,
    quoteId: snapshot.quoteId,
    quoteSnapshotVersion: snapshot.quoteSnapshotVersion,
    quoteSnapshotHash: snapshot.quoteSnapshotHash,
    resourceVersion: snapshot.resourceVersion,
    resourceTimezone: snapshot.resourceTimezone,
    pricingPlanId: snapshot.pricingPlanId,
    pricingPlanVersion: snapshot.pricingPlanVersion,
    reservationPolicyId: snapshot.reservationPolicyId,
    reservationPolicyVersion: snapshot.reservationPolicyVersion,
    reservationPolicyHash: snapshot.reservationPolicyHash,
    currency: snapshot.currency,
    arrival: snapshot.arrival,
    departure: snapshot.departure,
    scheduleMode: snapshot.scheduleMode,
    totalMinor: snapshot.totalMinor,
    rounding: snapshot.rounding,
    snapshotVersion: snapshot.snapshotVersion,
    snapshotHash: serialized.hash,
    snapshot: JSON.parse(serialized.json) as unknown,
    state: 'pending-binding',
    lockVersion: 1,
    createdAt: scheduleAt,
    closedAt: null,
    ...overrides
  };
}

function provisioner(
  transform: (request: PaymentObligationProvisioningRequest) => unknown = (
    request
  ) => ({
    ok: true,
    outcome: 'provisioned',
    proof: {
      proofVersion: 'payment-obligation-proof-v1',
      obligationId,
      ...request
    }
  }),
  recover: (request: PaymentObligationProvisioningRequest) => unknown = (
    request
  ) => ({
    ok: false,
    error: {
      code: 'not-provisioned',
      retryable: false,
      correlationId: request.correlationId
    }
  })
): PaymentObligationProvisioningContract {
  return {
    async provisionObligation(request) {
      return transform(request) as never;
    },
    async recoverObligation(request) {
      return recover(request) as never;
    }
  };
}

/** Small query-shaped harness for the receipt/audit transaction boundary. */

function harness(
  privacyState: 'active' | 'restricted' | 'anonymized' = 'active',
  stateOverrides: {
    readonly holdState?: string;
    readonly holdExpiresAt?: Date;
    readonly expireAfterFirstRead?: boolean;
    readonly scheduleState?: string;
    readonly scheduleClosedAt?: Date | null;
    readonly itemState?: string;
    readonly provisioningStartedAt?: Date | null;
    readonly replayReceiptReadLimit?: number;
    readonly failScheduleUpdateOnce?: boolean;
    readonly updateResult?: unknown;
  } = {}
) {
  const inserted: unknown[] = [];
  const updates: unknown[] = [];
  const lockedTables: string[] = [];
  const durableJobs: Record<string, unknown>[] = [];
  let itemReads = 0;
  let receiptReads = 0;
  let scheduleUpdateFailurePending =
    stateOverrides.failScheduleUpdateOnce === true;
  let paymentHoldReads = 0;
  let replayReceipt: unknown;
  const currentItem = {
    ...pendingItem(),
    state: stateOverrides.itemState ?? 'pending-binding',
    provisioningStartedAt: stateOverrides.provisioningStartedAt ?? null
  };
  const query = (_selection?: unknown) => {
    let table: unknown;
    const chain: Record<string, unknown> = {};
    chain.from = (value: unknown) => {
      table = value;
      return chain;
    };
    chain.where = () => chain;
    chain.orderBy = () => chain;
    chain.limit = () => chain;
    chain.for = () => {
      if (table === bookingResources) lockedTables.push('resource');
      else if (table === bookingReservationIntakes) lockedTables.push('intake');
      else if (table === bookingPaymentHolds) lockedTables.push('paymentHold');
      else if (table === bookingPaymentSchedules) lockedTables.push('schedule');
      else if (table === bookingPaymentScheduleItems)
        lockedTables.push('scheduleItem');
      return chain;
    };
    chain.then = (
      resolve: (value: unknown[]) => unknown,
      reject?: (reason: unknown) => unknown
    ) => {
      let rows: unknown[] = [];
      if (table === bookingPaymentScheduleItems) {
        const read = itemReads++;
        rows =
          read === 5 && currentItem.state === 'bound'
            ? [{ state: 'bound' }]
            : [
                replayReceipt && currentItem.state !== 'provisioning'
                  ? {
                      ...currentItem,
                      state: 'bound',
                      obligationId,
                      boundAt: at
                    }
                  : currentItem
              ];
      } else if (table === bookingPaymentSchedules) {
        rows = [
          authenticatedScheduleRow([currentItem], {
            state: stateOverrides.scheduleState ?? 'pending-binding',
            closedAt: stateOverrides.scheduleClosedAt ?? null
          })
        ];
      } else if (table === bookingResources) {
        rows = [{ id: 'resource-1', state: 'active' }];
      } else if (table === bookingReservationIntakes) {
        rows = [
          {
            id: 'intake-1',
            resourceId: 'resource-1',
            paymentHoldId,
            privacyState,
            lockVersion: 1
          }
        ];
      } else if (table === bookingPaymentHolds) {
        const expiredAfterProvider =
          stateOverrides.expireAfterFirstRead === true &&
          paymentHoldReads++ > 0;
        rows = [
          {
            id: paymentHoldId,
            resourceId: 'resource-1',
            lockVersion: 1,
            state: expiredAfterProvider
              ? 'expired'
              : (stateOverrides.holdState ?? 'active'),
            expiresAt:
              stateOverrides.holdExpiresAt ??
              new Date('2026-08-28T13:00:00.000Z'),
            createdAt: at
          }
        ];
      } else if (table === bookingCommandReceipts && replayReceipt) {
        receiptReads += 1;
        rows =
          stateOverrides.replayReceiptReadLimit === undefined ||
          receiptReads <= stateOverrides.replayReceiptReadLimit
            ? [replayReceipt]
            : [];
      } else if (table === durableOutboxJobs && durableJobs.length > 0) {
        rows = [durableJobs[durableJobs.length - 1]];
      }
      return Promise.resolve(rows).then(resolve, reject);
    };
    return chain;
  };
  const tx = {
    select: query,
    insert: () => {
      let insertedValue: unknown;
      return {
        values(value: unknown) {
          insertedValue = value;
          inserted.push(value);
          const result = Promise.resolve({ affectedRows: 1 });
          return {
            then: result.then.bind(result),
            onDuplicateKeyUpdate() {
              const input = insertedValue as Record<string, unknown>;
              if (
                input.owner === 'carlinacms.booking' &&
                input.topic === 'payment-obligation-provisioning'
              ) {
                durableJobs.push({
                  ...input,
                  id: '44444444-4444-4444-8444-444444444444',
                  payloadHash: durablePayloadHash(input.payload as never),
                  status: 'queued',
                  attempts: 0,
                  maxAttempts: 8,
                  payloadRedactedAt: null,
                  leaseOwner: null,
                  leaseToken: null,
                  leaseExpiresAt: null,
                  completedAt: null,
                  deadLetteredAt: null,
                  lastErrorCode: null,
                  lastErrorDiagnostic: null,
                  inboxReceiptId: null,
                  createdAt: at,
                  updatedAt: at
                });
              }
              return result;
            }
          };
        }
      };
    },
    update: (table: unknown) => {
      const chain: Record<string, unknown> = {};
      chain.set = (value: unknown) => {
        updates.push(value);
        if (
          table === bookingPaymentScheduleItems &&
          typeof value === 'object' &&
          value !== null
        ) {
          Object.assign(currentItem, value);
        }
        return chain;
      };
      chain.where = () => {
        if (table === bookingPaymentSchedules && scheduleUpdateFailurePending) {
          scheduleUpdateFailurePending = false;
          return Promise.resolve({ affectedRows: 0, rowsAffected: 0 });
        }
        return Promise.resolve(
          stateOverrides.updateResult ?? { affectedRows: 1, rowsAffected: 1 }
        );
      };
      return chain;
    },
    execute: () => Promise.resolve([[{ now: at }], []])
  };
  const database = {
    transaction: async (callback: (value: typeof tx) => unknown) => {
      const insertedLength = inserted.length;
      const updatesLength = updates.length;
      const durableJobsLength = durableJobs.length;
      const itemBefore = { ...currentItem };
      try {
        return await callback(tx);
      } catch (error) {
        inserted.splice(insertedLength);
        updates.splice(updatesLength);
        durableJobs.splice(durableJobsLength);
        Object.assign(currentItem, itemBefore);
        throw error;
      }
    }
  } as unknown as BookingDatabase;
  return {
    database,
    inserted,
    updates,
    lockedTables,
    currentItem,
    setReplayReceipt(value: unknown) {
      replayReceipt = value;
    }
  };
}

function expiryHarness(replayReceipt?: unknown, lockVersion = 1) {
  const inserted: unknown[] = [];
  const updates: unknown[] = [];
  const lockedTables: string[] = [];
  const hold = {
    id: '33333333-3333-4333-8333-333333333333',
    resourceId: 'resource-1',
    expiresAt: new Date('2026-08-28T11:59:00.000Z'),
    lockVersion,
    state: 'active'
  };
  const schedule = {
    id: scheduleId,
    resourceId: hold.resourceId,
    intakeId: 'intake-1',
    paymentHoldId: hold.id,
    state: 'pending-binding',
    closedAt: null,
    lockVersion: 1
  };
  const query = () => {
    let table: unknown;
    const chain: Record<string, unknown> = {};
    chain.from = (value: unknown) => {
      table = value;
      return chain;
    };
    chain.where = () => chain;
    chain.orderBy = () => chain;
    chain.limit = () => chain;
    chain.for = () => {
      if (table === bookingResources) lockedTables.push('resource');
      else if (table === bookingReservationIntakes) lockedTables.push('intake');
      else if (table === bookingPaymentHolds) lockedTables.push('paymentHold');
      else if (table === bookingPaymentSchedules) lockedTables.push('schedule');
      return chain;
    };
    chain.then = (
      resolve: (value: unknown[]) => unknown,
      reject?: (reason: unknown) => unknown
    ) => {
      const rows =
        table === bookingPaymentHolds
          ? [hold]
          : table === bookingPaymentSchedules
            ? [schedule]
            : table === bookingResources
              ? [{ id: hold.resourceId }]
              : table === bookingReservationIntakes
                ? [
                    {
                      id: 'intake-1',
                      resourceId: hold.resourceId,
                      paymentHoldId: hold.id
                    }
                  ]
                : table === bookingCommandReceipts && replayReceipt
                  ? [replayReceipt]
                  : [];
      return Promise.resolve(rows).then(resolve, reject);
    };
    return chain;
  };
  const tx = {
    select: query,
    insert: () => ({
      values(value: unknown) {
        inserted.push(value);
        return Promise.resolve({ affectedRows: 1 });
      }
    }),
    update: () => {
      const chain: Record<string, unknown> = {};
      chain.set = (value: unknown) => {
        updates.push(value);
        return chain;
      };
      chain.where = () => Promise.resolve({ affectedRows: 1, rowsAffected: 1 });
      return chain;
    },
    execute: () => Promise.resolve([[{ now: at }], []])
  };
  const database = {
    select: query,
    transaction: async (callback: (value: typeof tx) => unknown) => callback(tx)
  } as unknown as BookingDatabase;
  return { database, inserted, updates, lockedTables, hold };
}

function settlementHarness(
  privacyState: 'active' | 'restricted' | 'anonymized',
  replay?: {
    readonly commandReceipt: unknown;
    readonly settlementReceipt: unknown;
    readonly caseId: string;
  },
  evidence: PaymentSettlementEvidence = settlementEvidence,
  confirmed = false,
  withCommunication = false,
  forceLate = false,
  itemAmountMinor = evidence.amountMinor,
  itemSettledAmountMinor = 0,
  failItemUpdateOnce = false
) {
  const inserted: unknown[] = [];
  const updates: unknown[] = [];
  const lockedTables: string[] = [];
  const durableJobs: unknown[] = [];
  const fixture = withCommunication ? communicationFixture() : undefined;
  let holdReads = 0;
  let itemUpdateFailurePending = failItemUpdateOnce;
  const targetItem = {
    ...pendingItem(),
    obligationId: evidence.obligationId,
    amountMinor: itemAmountMinor,
    settledAmountMinor: itemSettledAmountMinor,
    adjustedMinor: 0,
    kind: confirmed ? ('balance' as const) : ('deposit' as const),
    requiredToConfirm: !confirmed,
    state: forceLate ? 'bound-expired' : 'bound',
    boundAt: at,
    ...(confirmed
      ? {
          position: 1,
          ownerReference: `booking:${scheduleId}:1`,
          obligationCreateRequestId: `booking-obligation:${scheduleId}:1`
        }
      : {})
  };
  const scheduleItems = confirmed
    ? [
        {
          ...pendingItem(),
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          obligationId: 'confirmed-deposit-obligation',
          amountMinor: 700,
          settledAmountMinor: 700,
          state: 'settled',
          settledAt: at,
          boundAt: at
        },
        targetItem
      ]
    : [targetItem];
  const schedule = authenticatedScheduleRow(scheduleItems, {
    paymentHoldId: 'hold-1',
    state: forceLate ? 'expired' : confirmed ? 'confirmed' : 'collectable',
    ...(fixture
      ? {
          quoteSnapshotHash: fixture.schedule.quoteSnapshotHash,
          reservationPolicyHash: fixture.schedule.reservationPolicyHash
        }
      : {})
  });
  const query = (selection?: unknown) => {
    let table: unknown;
    const chain: Record<string, unknown> = {};
    chain.from = (value: unknown) => {
      table = value;
      return chain;
    };
    chain.where = () => chain;
    chain.orderBy = () => chain;
    chain.limit = () => chain;
    chain.for = () => {
      if (table === bookingResources) lockedTables.push('resource');
      else if (table === bookingReservationIntakes) lockedTables.push('intake');
      else if (table === bookingPaymentHolds) lockedTables.push('paymentHold');
      else if (table === bookingPaymentSchedules) lockedTables.push('schedule');
      else if (table === bookingPaymentScheduleItems)
        lockedTables.push('scheduleItem');
      return chain;
    };
    chain.then = (
      resolve: (value: unknown[]) => unknown,
      reject?: (reason: unknown) => unknown
    ) => {
      let rows: unknown[] = [];
      if (table === bookingPaymentScheduleItems)
        rows = selection ? [targetItem] : scheduleItems;
      else if (table === bookingPaymentSchedules) rows = [schedule];
      else if (table === bookingResources) rows = [{ id: 'resource-1' }];
      else if (table === bookingReservationIntakes)
        rows = [
          fixture
            ? { ...fixture.intake, privacyState }
            : {
                id: 'intake-1',
                privacyState,
                state: confirmed ? 'confirmed' : 'prepared',
                paymentHoldId: 'hold-1',
                lockVersion: 1
              }
        ];
      else if (table === bookingPaymentHolds) {
        const read = holdReads++;
        rows =
          read === 0
            ? [
                fixture
                  ? {
                      ...fixture.hold,
                      state: forceLate
                        ? 'expired'
                        : confirmed
                          ? 'confirmed'
                          : 'active',
                      expiresAt: forceLate
                        ? new Date('2026-08-28T11:00:00.000Z')
                        : fixture.hold.expiresAt
                    }
                  : {
                      id: 'hold-1',
                      resourceId: 'resource-1',
                      state: forceLate
                        ? 'expired'
                        : confirmed
                          ? 'confirmed'
                          : 'active',
                      expiresAt: new Date(
                        forceLate
                          ? '2026-08-28T11:00:00.000Z'
                          : '2026-08-28T13:00:00.000Z'
                      ),
                      lockVersion: 1
                    }
              ]
            : withCommunication
              ? []
              : [
                  {
                    id: 'hold-1',
                    resourceId: 'resource-1',
                    state: confirmed ? 'confirmed' : 'active',
                    expiresAt: new Date('2026-08-28T13:00:00.000Z'),
                    lockVersion: 1
                  }
                ];
      } else if (table === bookingQuotes && fixture) rows = [fixture.quote];
      else if (table === bookingReservationGuestSnapshots && fixture)
        rows = [fixture.guest];
      else if (table === bookingReservationLegalReceiptSnapshots && fixture)
        rows = [fixture.legal];
      else if (table === bookingPaymentSettlementReceipts && replay)
        rows = [replay.settlementReceipt];
      else if (table === bookingCommandReceipts && replay?.commandReceipt)
        rows = [replay.commandReceipt];
      else if (table === bookingPaymentReconciliationCases && replay)
        rows = [{ id: replay.caseId }];
      else if (table === durableOutboxJobs)
        rows =
          durableJobs.length > 0 ? [durableJobs[durableJobs.length - 1]] : [];
      return Promise.resolve(rows).then(resolve, reject);
    };
    return chain;
  };
  const tx = {
    select: query,
    insert: () => {
      let value: unknown;
      const result = {
        onDuplicateKeyUpdate: () => {
          const row = value as Record<string, unknown>;
          const payload = row.payload;
          durableJobs.push({
            ...row,
            id:
              typeof row.id === 'string'
                ? row.id
                : `aaaaaaaa-aaaa-4aaa-8aaa-${String(durableJobs.length + 1).padStart(12, '0')}`,
            payloadHash: durablePayloadHash(payload as never),
            status: 'queued',
            attempts: 0,
            maxAttempts: row.maxAttempts,
            payloadRedactedAt: null,
            leaseOwner: null,
            leaseToken: null,
            leaseExpiresAt: null,
            completedAt: null,
            deadLetteredAt: null,
            lastErrorCode: null,
            lastErrorDiagnostic: null,
            inboxReceiptId: null,
            createdAt: at,
            updatedAt: at
          });
          return Promise.resolve({ affectedRows: 1 });
        }
      };
      return {
        values(input: unknown) {
          value = input;
          inserted.push(input);
          return result;
        }
      };
    },
    update: (table: unknown) => {
      const chain: Record<string, unknown> = {};
      chain.set = (value: unknown) => {
        updates.push(value);
        return chain;
      };
      chain.where = () => {
        if (table === bookingPaymentScheduleItems && itemUpdateFailurePending) {
          itemUpdateFailurePending = false;
          return Promise.resolve({ affectedRows: 0, rowsAffected: 0 });
        }
        return Promise.resolve({ affectedRows: 1, rowsAffected: 1 });
      };
      return chain;
    },
    execute: () => Promise.resolve([[{ now: at }], []])
  };
  const database = {
    transaction: async (callback: (value: typeof tx) => unknown) => {
      const insertedLength = inserted.length;
      const updatesLength = updates.length;
      const durableJobsLength = durableJobs.length;
      try {
        return await callback(tx);
      } catch (error) {
        inserted.splice(insertedLength);
        updates.splice(updatesLength);
        durableJobs.splice(durableJobsLength);
        throw error;
      }
    }
  } as unknown as BookingDatabase;
  return { database, inserted, updates, lockedTables, durableJobs };
}

describe('Booking payment command receipts and audit evidence', () => {
  it('provisions and binds the exact Core request, with no caller-supplied obligation proof', async () => {
    const state = harness();
    const calls: PaymentObligationProvisioningRequest[] = [];
    const repository = createBookingPaymentRepository(state.database, {
      obligationProvisioning: provisioner((request) => {
        calls.push(request);
        return {
          ok: true,
          outcome: 'provisioned',
          proof: {
            proofVersion: 'payment-obligation-proof-v1',
            obligationId,
            ...request
          }
        };
      })
    });

    await expect(
      repository.provisionAndBindObligation(itemId)
    ).resolves.toEqual({ kind: 'bound' });

    const receipt = state.inserted.find(
      (value) =>
        typeof value === 'object' &&
        value !== null &&
        'operationId' in value &&
        value.operationId === 'booking.payment.obligation.bind'
    ) as Record<string, unknown>;
    const audit = state.inserted.find(
      (value) =>
        typeof value === 'object' &&
        value !== null &&
        'action' in value &&
        value.action === 'booking.payment.obligation.bind'
    ) as Record<string, unknown>;
    expect(calls).toEqual([
      expect.objectContaining({
        ownerReference: `booking:${scheduleId}:0`,
        kind: 'deposit',
        amountMinor: 700,
        currency: 'PLN',
        idempotencyKey: `booking-obligation:${scheduleId}:0`,
        ownerRequestHash: 'a'.repeat(64),
        provisioningDeadlineAt: '2026-08-28T13:00:00.000Z',
        dueAt: '2026-08-28T13:00:00.000Z',
        expiresAt: '2026-08-28T13:00:00.000Z'
      })
    ]);
    expect(receipt).toMatchObject({
      operationId: 'booking.payment.obligation.bind',
      requestId: `booking-obligation:${scheduleId}:0`,
      entityType: 'booking_payment_schedule_item',
      entityId: itemId,
      outcome: 'updated'
    });
    expect(receipt.requestHash).toMatch(/^[0-9a-f]{64}$/u);
    expect(audit).toMatchObject({
      action: 'booking.payment.obligation.bind',
      entityType: 'booking_payment_schedule_item',
      entityId: itemId,
      actorId: 'booking-payment-worker',
      ipAddress: null
    });
    const payload = audit.payload as Record<string, unknown>;
    expect(payload).toMatchObject({
      surface: 'system',
      outcome: 'updated',
      obligationId,
      scheduleId
    });
    expect(JSON.stringify(payload)).not.toMatch(
      /email|phone|provider.?payload|secret|token/iu
    );
    expect(JSON.stringify(payload).length).toBeLessThan(4096);
    expect(state.updates).toHaveLength(3);
    expect(state.lockedTables.slice(0, 5)).toEqual([
      'resource',
      'intake',
      'paymentHold',
      'schedule',
      'scheduleItem'
    ]);
  });

  it('accepts mysql2 tuple update results only when every guarded payment CAS affects one row', async () => {
    const tuple = [{ affectedRows: 1 }, []] as const;
    const accepted = harness('active', { updateResult: tuple });
    await expect(
      createBookingPaymentRepository(accepted.database, {
        obligationProvisioning: provisioner()
      }).provisionAndBindObligation(itemId)
    ).resolves.toEqual({ kind: 'bound' });

    for (const result of [[{ affectedRows: 0 }, []], [{}]] as const) {
      const rejected = harness('active', { updateResult: result });
      await expect(
        createBookingPaymentRepository(rejected.database, {
          obligationProvisioning: provisioner()
        }).provisionAndBindObligation(itemId)
      ).rejects.toThrow('compare-and-set invariant');
      expect(rejected.currentItem).toMatchObject({
        state: 'pending-binding',
        obligationId: null
      });
      expect(rejected.inserted).toEqual([]);
    }
  });

  it('makes exact replay receipt-authoritative and rejects a changed provider proof without writes', async () => {
    const first = harness();
    const repository = createBookingPaymentRepository(first.database, {
      obligationProvisioning: provisioner()
    });
    await expect(
      repository.provisionAndBindObligation(itemId)
    ).resolves.toEqual({ kind: 'bound' });
    const originalReceipt = first.inserted.find(
      (value) =>
        typeof value === 'object' &&
        value !== null &&
        'operationId' in value &&
        value.operationId === 'booking.payment.obligation.bind'
    );
    expect(originalReceipt).toBeDefined();

    const replay = harness();
    replay.setReplayReceipt(originalReceipt);
    await expect(
      createBookingPaymentRepository(replay.database, {
        obligationProvisioning: provisioner()
      }).provisionAndBindObligation(itemId)
    ).resolves.toEqual({ kind: 'replayed' });
    expect(replay.inserted).toEqual([]);
    expect(replay.updates).toEqual([]);

    // A locally bound item is authoritative even if the other schedule item
    // remains pending: no provider call (and therefore no provider-proof
    // drift) is permitted on this replay path.
    const drift = harness();
    drift.setReplayReceipt(originalReceipt);
    await expect(
      createBookingPaymentRepository(drift.database, {
        obligationProvisioning: provisioner((request) => ({
          ok: true,
          outcome: 'replayed',
          proof: {
            proofVersion: 'payment-obligation-proof-v1',
            obligationId: 'obligation-drift',
            ...request
          }
        }))
      }).provisionAndBindObligation(itemId)
    ).resolves.toEqual({ kind: 'replayed' });
    expect(drift.inserted).toEqual([]);
    expect(drift.updates).toEqual([]);
  });

  it('rolls back a provisional item bind when the final collectable schedule CAS drifts', async () => {
    const state = harness('active', { failScheduleUpdateOnce: true });
    await expect(
      createBookingPaymentRepository(state.database, {
        obligationProvisioning: provisioner()
      }).provisionAndBindObligation(itemId)
    ).rejects.toThrow('collectable compare-and-set invariant');
    // The begin transaction remains a valid durable fence, but the failed
    // final transaction leaves neither a binding receipt/audit nor a bound
    // item for a later recovery attempt to misinterpret.
    expect(state.currentItem).toMatchObject({
      state: 'provisioning',
      obligationId: null,
      boundAt: null
    });
    expect(
      state.inserted.filter(
        (value) =>
          typeof value === 'object' &&
          value !== null &&
          (('operationId' in value &&
            value.operationId === 'booking.payment.obligation.bind') ||
            ('action' in value &&
              value.action === 'booking.payment.obligation.bind'))
      )
    ).toEqual([]);
  });

  it.each(['restricted', 'anonymized'] as const)(
    'does not provision a new obligation while intake privacy is %s',
    async (privacyState) => {
      const state = harness(privacyState);
      await expect(
        createBookingPaymentRepository(state.database, {
          obligationProvisioning: provisioner()
        }).provisionAndBindObligation(itemId)
      ).resolves.toEqual({ kind: 'expired-unprovisioned' });
      expect(state.updates).toHaveLength(2);
    }
  );

  it('uses one exact idempotent provision call after active replay recovery reports not-provisioned', async () => {
    const crashed = harness();
    await expect(
      createBookingPaymentRepository(
        crashed.database
      ).provisionAndBindObligation(itemId)
    ).resolves.toEqual({ kind: 'unavailable' });
    const intent = crashed.inserted.find(
      (value) =>
        typeof value === 'object' &&
        value !== null &&
        'operationId' in value &&
        value.operationId === 'booking.payment.obligation.provision-intent'
    );
    expect(intent).toBeDefined();

    const recovered = harness('active', {
      itemState: 'provisioning',
      provisioningStartedAt: at,
      replayReceiptReadLimit: 1
    });
    recovered.setReplayReceipt(intent);
    let recoveryCalls = 0;
    let provisionCalls = 0;
    const repository = createBookingPaymentRepository(recovered.database, {
      obligationProvisioning: provisioner(
        (request) => {
          provisionCalls += 1;
          return {
            ok: true,
            outcome: 'provisioned',
            proof: {
              proofVersion: 'payment-obligation-proof-v1',
              obligationId,
              ...request
            }
          };
        },
        (request) => {
          recoveryCalls += 1;
          return {
            ok: false,
            error: {
              code: 'not-provisioned',
              retryable: false,
              correlationId: request.correlationId
            }
          };
        }
      )
    });
    await expect(
      repository.provisionAndBindObligation(itemId)
    ).resolves.toEqual({ kind: 'bound' });
    expect(recoveryCalls).toBe(1);
    expect(provisionCalls).toBe(1);
  });

  it('locally replays direct pending expiry with zero provider calls', async () => {
    const state = harness('active', {
      itemState: 'expired-unprovisioned',
      provisioningStartedAt: null,
      holdState: 'expired',
      scheduleState: 'expired',
      scheduleClosedAt: at
    });
    let providerCalls = 0;
    const repository = createBookingPaymentRepository(state.database, {
      obligationProvisioning: provisioner(
        () => {
          providerCalls += 1;
          throw new Error('provider must not be called');
        },
        () => {
          providerCalls += 1;
          throw new Error('provider must not be called');
        }
      )
    });
    await expect(
      repository.provisionAndBindObligation(itemId)
    ).resolves.toEqual({ kind: 'replayed' });
    expect(providerCalls).toBe(0);
  });

  it('preserves the durable provisioning fence when the Core capability is absent or unavailable', async () => {
    const absent = harness();
    await expect(
      createBookingPaymentRepository(
        absent.database
      ).provisionAndBindObligation(itemId)
    ).resolves.toEqual({ kind: 'unavailable' });
    expect(absent.inserted).toHaveLength(3);
    expect(absent.updates).toHaveLength(1);

    const unavailable = harness();
    await expect(
      createBookingPaymentRepository(unavailable.database, {
        obligationProvisioning: provisioner((request) => ({
          ok: false,
          error: {
            code: 'unavailable',
            retryable: true,
            correlationId: request.correlationId
          }
        }))
      }).provisionAndBindObligation(itemId)
    ).resolves.toEqual({ kind: 'unavailable' });
    expect(unavailable.inserted).toHaveLength(3);
    expect(unavailable.updates).toHaveLength(1);
  });

  it('fails closed on malformed or unrelated provider output', async () => {
    const malformed = harness();
    await expect(
      createBookingPaymentRepository(malformed.database, {
        obligationProvisioning: provisioner(() => ({
          ok: true,
          outcome: 'provisioned',
          proof: { obligationId }
        }))
      }).provisionAndBindObligation(itemId)
    ).resolves.toEqual({ kind: 'conflict' });
    expect(malformed.inserted).toHaveLength(3);
    expect(malformed.updates).toHaveLength(1);

    const unrelated = harness();
    await expect(
      createBookingPaymentRepository(unrelated.database, {
        obligationProvisioning: provisioner((request) => ({
          ok: true,
          outcome: 'provisioned',
          proof: {
            proofVersion: 'payment-obligation-proof-v1',
            obligationId,
            ...request,
            ignored: true
          }
        }))
      }).provisionAndBindObligation(itemId)
    ).resolves.toEqual({ kind: 'conflict' });
    expect(unrelated.inserted).toHaveLength(3);
    expect(unrelated.updates).toHaveLength(1);
  });

  it.each([
    [
      'ownerReference',
      (request: PaymentObligationProvisioningRequest) => ({
        ...request,
        ownerReference: 'booking:wrong:0'
      })
    ],
    [
      'request identity',
      (request: PaymentObligationProvisioningRequest) => ({
        ...request,
        idempotencyKey: 'different-request'
      })
    ],
    [
      'request hash',
      (request: PaymentObligationProvisioningRequest) => ({
        ...request,
        ownerRequestHash: 'b'.repeat(64)
      })
    ],
    [
      'amount',
      (request: PaymentObligationProvisioningRequest) => ({
        ...request,
        amountMinor: 701
      })
    ],
    [
      'currency',
      (request: PaymentObligationProvisioningRequest) => ({
        ...request,
        currency: 'EUR'
      })
    ],
    [
      'due timing',
      (request: PaymentObligationProvisioningRequest) => ({
        ...request,
        dueAt: '2026-08-29T12:00:00.123Z'
      })
    ]
  ] as const)(
    'rejects %s provider-proof drift before mutation',
    async (_label, drift) => {
      const state = harness();
      await expect(
        createBookingPaymentRepository(state.database, {
          obligationProvisioning: provisioner((request) => ({
            ok: true,
            outcome: 'provisioned',
            proof: {
              proofVersion: 'payment-obligation-proof-v1',
              obligationId,
              ...drift(request)
            }
          }))
        }).provisionAndBindObligation(itemId)
      ).resolves.toEqual({ kind: 'conflict' });
      expect(state.inserted).toHaveLength(3);
      expect(state.updates).toHaveLength(1);
    }
  );

  it('binds provider success after expiry as bound-expired without reviving the schedule', async () => {
    const state = harness('active', {
      expireAfterFirstRead: true
    });
    await expect(
      createBookingPaymentRepository(state.database, {
        obligationProvisioning: provisioner()
      }).provisionAndBindObligation(itemId)
    ).resolves.toEqual({ kind: 'bound-expired' });
    expect(state.updates).toHaveLength(2);
  });

  it('records expiry as one replay-safe release and fails closed on row drift', async () => {
    const first = expiryHarness();
    await expect(
      createBookingPaymentRepository(
        first.database
      ).materializeExpiredPaymentHolds(1)
    ).resolves.toBe(1);
    const receipt = first.inserted.find(
      (value) =>
        typeof value === 'object' && value !== null && 'operationId' in value
    );
    expect(receipt).toMatchObject({
      operationId: 'booking.payment-hold.expire',
      requestId: `booking-payment-hold:${first.hold.id}`,
      entityType: 'booking_payment_hold',
      entityId: first.hold.id,
      outcome: 'released'
    });
    expect(
      first.inserted.filter(
        (value) =>
          typeof value === 'object' && value !== null && 'action' in value
      )
    ).toHaveLength(2);
    expect(first.lockedTables.slice(0, 4)).toEqual([
      'resource',
      'intake',
      'paymentHold',
      'schedule'
    ]);

    const replay = expiryHarness(receipt);
    await expect(
      createBookingPaymentRepository(
        replay.database
      ).materializeExpiredPaymentHolds(1)
    ).resolves.toBe(0);
    expect(replay.inserted).toEqual([]);
    expect(replay.updates).toEqual([]);

    const drift = expiryHarness(receipt, 2);
    await expect(
      createBookingPaymentRepository(
        drift.database
      ).materializeExpiredPaymentHolds(1)
    ).rejects.toThrow('receipt drift');
    expect(drift.inserted).toEqual([]);
    expect(drift.updates).toEqual([]);
  });

  it.each(['restricted', 'anonymized'] as const)(
    'retains settlement evidence but does not process %s intake data',
    async (privacyState) => {
      const first = settlementHarness(privacyState);
      await expect(
        createBookingPaymentRepository(
          first.database
        ).consumeVerifiedPaymentSettlement(settlementEvidence)
      ).resolves.toEqual({ kind: 'recorded' });
      const settlementReceipt = first.inserted.find(
        (value) =>
          typeof value === 'object' && value !== null && 'settlementId' in value
      ) as Record<string, unknown>;
      const commandReceipt = first.inserted.find(
        (value) =>
          typeof value === 'object' && value !== null && 'operationId' in value
      ) as Record<string, unknown>;
      const caseId = (
        first.inserted.find(
          (value) =>
            typeof value === 'object' && value !== null && 'caseCode' in value
        ) as Record<string, unknown>
      ).id as string;
      expect(settlementReceipt).toMatchObject({
        settlementId: settlementEvidence.settlementId,
        outcome: 'reconciled',
        evidenceHash: expect.stringMatching(/^[0-9a-f]{64}$/u)
      });
      expect(commandReceipt).toMatchObject({
        entityType: 'booking_payment_settlement_receipt',
        outcome: 'updated'
      });
      expect(caseId).toHaveLength(36);
      expect(first.updates).toEqual([]);

      const replay = settlementHarness(privacyState, {
        commandReceipt,
        settlementReceipt,
        caseId
      });
      await expect(
        createBookingPaymentRepository(
          replay.database
        ).consumeVerifiedPaymentSettlement(settlementEvidence)
      ).resolves.toEqual({ kind: 'replayed' });
      expect(replay.inserted).toEqual([]);
      expect(replay.updates).toEqual([]);
      expect(first.lockedTables.slice(0, 5)).toEqual([
        'resource',
        'intake',
        'paymentHold',
        'schedule',
        'scheduleItem'
      ]);
    }
  );

  it('uses the complete idempotency key for domain-separated bounded evidence IDs', async () => {
    const sharedPrefix = 'k'.repeat(100);
    const firstEvidence = {
      ...settlementEvidence,
      idempotencyKey: `${sharedPrefix}a`
    };
    const secondEvidence = {
      ...settlementEvidence,
      settlementId: 'settlement-2',
      idempotencyKey: `${sharedPrefix}b`
    };
    const first = settlementHarness('restricted', undefined, firstEvidence);
    const second = settlementHarness('restricted', undefined, secondEvidence);
    await expect(
      createBookingPaymentRepository(
        first.database
      ).consumeVerifiedPaymentSettlement(firstEvidence)
    ).resolves.toEqual({ kind: 'recorded' });
    await expect(
      createBookingPaymentRepository(
        second.database
      ).consumeVerifiedPaymentSettlement(secondEvidence)
    ).resolves.toEqual({ kind: 'recorded' });
    const firstReceipt = first.inserted.find(
      (value) =>
        typeof value === 'object' && value !== null && 'settlementId' in value
    ) as Record<string, unknown>;
    const secondReceipt = second.inserted.find(
      (value) =>
        typeof value === 'object' && value !== null && 'settlementId' in value
    ) as Record<string, unknown>;
    const firstCase = first.inserted.find(
      (value) =>
        typeof value === 'object' && value !== null && 'caseCode' in value
    ) as Record<string, unknown>;
    const secondCase = second.inserted.find(
      (value) =>
        typeof value === 'object' && value !== null && 'caseCode' in value
    ) as Record<string, unknown>;
    expect(firstReceipt.id).toHaveLength(36);
    expect(secondReceipt.id).toHaveLength(36);
    expect(secondReceipt.id).not.toBe(firstReceipt.id);
    expect(firstCase.id).toHaveLength(36);
    expect(secondCase.id).toHaveLength(36);
    expect(secondCase.id).not.toBe(firstCase.id);
    expect(
      first.inserted.some((value) =>
        JSON.stringify(value).includes(sharedPrefix)
      )
    ).toBe(true);
  });

  it('rejects a settlement-id collision with changed idempotency or evidence without a database exception', async () => {
    const first = settlementHarness('restricted');
    await expect(
      createBookingPaymentRepository(
        first.database
      ).consumeVerifiedPaymentSettlement(settlementEvidence)
    ).resolves.toEqual({ kind: 'recorded' });
    const settlementReceipt = first.inserted.find(
      (value) =>
        typeof value === 'object' && value !== null && 'settlementId' in value
    );
    const changed = {
      ...settlementEvidence,
      idempotencyKey: 'changed-settlement-key',
      obligationId: 'obligation-drift',
      amountMinor: 699
    };
    const replay = settlementHarness(
      'restricted',
      { commandReceipt: undefined, settlementReceipt, caseId: 'case-1' },
      changed
    );
    await expect(
      createBookingPaymentRepository(
        replay.database
      ).consumeVerifiedPaymentSettlement(changed)
    ).resolves.toEqual({ kind: 'conflict' });
    expect(replay.inserted).toEqual([]);
    expect(replay.updates).toEqual([]);
  });

  it('accepts a non-required balance settlement after a confirmed deposit and keeps replay exact', async () => {
    const balanceEvidence = {
      ...settlementEvidence,
      settlementId: 'settlement-balance',
      obligationId: 'obligation-balance',
      amountMinor: 300,
      idempotencyKey: 'balance-key-1'
    };
    const first = settlementHarness('active', undefined, balanceEvidence, true);
    await expect(
      createBookingPaymentRepository(
        first.database
      ).consumeVerifiedPaymentSettlement(balanceEvidence)
    ).resolves.toEqual({ kind: 'recorded' });
    const settlementReceipt = first.inserted.find(
      (value) =>
        typeof value === 'object' && value !== null && 'settlementId' in value
    );
    const commandReceipt = first.inserted.find(
      (value) =>
        typeof value === 'object' && value !== null && 'operationId' in value
    );
    expect(settlementReceipt).toMatchObject({
      outcome: 'recorded',
      settlementId: balanceEvidence.settlementId
    });
    expect(
      first.inserted.some(
        (value) =>
          typeof value === 'object' && value !== null && 'caseCode' in value
      )
    ).toBe(false);

    const replay = settlementHarness(
      'active',
      { commandReceipt, settlementReceipt, caseId: 'unused' },
      balanceEvidence,
      true
    );
    await expect(
      createBookingPaymentRepository(
        replay.database
      ).consumeVerifiedPaymentSettlement(balanceEvidence)
    ).resolves.toEqual({ kind: 'replayed' });
    expect(replay.inserted).toEqual([]);
    expect(replay.updates).toEqual([]);

    const drift = settlementHarness(
      'active',
      { commandReceipt, settlementReceipt, caseId: 'unused' },
      { ...balanceEvidence, amountMinor: 299 },
      true
    );
    await expect(
      createBookingPaymentRepository(
        drift.database
      ).consumeVerifiedPaymentSettlement({
        ...balanceEvidence,
        amountMinor: 299
      })
    ).resolves.toEqual({ kind: 'conflict' });
    expect(drift.inserted).toEqual([]);
    expect(drift.updates).toEqual([]);
  });

  it('aborts and rolls back when the guarded item update affects zero rows, allowing a same-delivery retry', async () => {
    const evidence = {
      ...settlementEvidence,
      settlementId: 'compare-and-set-retry',
      idempotencyKey: 'compare-and-set-retry-key'
    };
    const state = settlementHarness(
      'active',
      undefined,
      evidence,
      false,
      false,
      false,
      700,
      0,
      true
    );
    const repository = createBookingPaymentRepository(state.database);

    await expect(
      repository.consumeVerifiedPaymentSettlement(evidence)
    ).rejects.toThrow('compare-and-set invariant');
    expect(
      state.inserted.some(
        (value) =>
          typeof value === 'object' && value !== null && 'settlementId' in value
      )
    ).toBe(false);
    expect(state.updates).toEqual([]);
    expect(state.durableJobs).toEqual([]);

    await expect(
      repository.consumeVerifiedPaymentSettlement(evidence)
    ).resolves.toEqual({ kind: 'recorded' });
    expect(
      state.inserted.some(
        (value) =>
          typeof value === 'object' &&
          value !== null &&
          'settlementId' in value &&
          (value as Record<string, unknown>).settlementId ===
            evidence.settlementId
      )
    ).toBe(true);
  });

  it('persists exactly the guest and internal dispatches and outbox jobs on first configured confirmation', async () => {
    const evidence = {
      ...settlementEvidence,
      settlementId: 'configured-confirmation',
      idempotencyKey: 'configured-confirmation-key'
    };
    const state = settlementHarness('active', undefined, evidence, false, true);
    const repository = createBookingPaymentRepository(state.database, {
      communication: communicationConfiguration,
      nextId: () => '44444444-4444-4444-8444-444444444444'
    });

    await expect(
      repository.consumeVerifiedPaymentSettlement(evidence)
    ).resolves.toEqual({ kind: 'recorded' });

    const dispatches = state.inserted.filter(
      (value): value is Record<string, unknown> =>
        typeof value === 'object' &&
        value !== null &&
        'reservationId' in value &&
        'topic' in value &&
        'outboxJobId' in value
    );
    expect(dispatches).toHaveLength(2);
    expect(dispatches.map((dispatch) => dispatch.topic)).toEqual([
      'reservation-confirmation',
      'reservation-internal-notification'
    ]);
    expect(
      dispatches.every(
        (dispatch) =>
          typeof dispatch.id === 'string' &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
            dispatch.id
          )
      )
    ).toBe(true);
    expect(
      new Set(dispatches.map((dispatch) => dispatch.deduplicationKey)).size
    ).toBe(2);
    expect(state.durableJobs).toHaveLength(2);
    expect(
      state.durableJobs.map((job) => (job as Record<string, unknown>).topic)
    ).toEqual([
      'reservation-confirmation',
      'reservation-internal-notification'
    ]);
    expect(
      state.durableJobs.every(
        (job) =>
          !JSON.stringify((job as Record<string, unknown>).payload).match(
            /guest@example\.com|Alicja|Gosc|\+48123456789/iu
          )
      )
    ).toBe(true);
    expect(
      state.durableJobs.every(
        (job) =>
          !JSON.stringify((job as Record<string, unknown>).payload).match(
            /provider.?payload/iu
          )
      )
    ).toBe(true);
  });

  it('keeps configured confirmation replay receipt-authoritative without duplicate communication work', async () => {
    const evidence = {
      ...settlementEvidence,
      settlementId: 'configured-replay',
      idempotencyKey: 'configured-replay-key'
    };
    const first = settlementHarness('active', undefined, evidence, false, true);
    const options = {
      communication: communicationConfiguration,
      nextId: () => '55555555-5555-4555-8555-555555555555'
    };
    await expect(
      createBookingPaymentRepository(
        first.database,
        options
      ).consumeVerifiedPaymentSettlement(evidence)
    ).resolves.toEqual({ kind: 'recorded' });
    const settlementReceipt = first.inserted.find(
      (value) =>
        typeof value === 'object' && value !== null && 'settlementId' in value
    );
    const commandReceipt = first.inserted.find(
      (value) =>
        typeof value === 'object' && value !== null && 'operationId' in value
    );
    expect(first.durableJobs).toHaveLength(2);

    const replay = settlementHarness(
      'active',
      { commandReceipt, settlementReceipt, caseId: 'unused' },
      evidence,
      false,
      true
    );
    await expect(
      createBookingPaymentRepository(
        replay.database,
        options
      ).consumeVerifiedPaymentSettlement(evidence)
    ).resolves.toEqual({ kind: 'replayed' });
    expect(replay.inserted).toEqual([]);
    expect(replay.updates).toEqual([]);
    expect(replay.durableJobs).toEqual([]);
  });

  it('preserves confirmation without communication jobs when communication is not configured', async () => {
    const evidence = {
      ...settlementEvidence,
      settlementId: 'unconfigured-confirmation',
      idempotencyKey: 'unconfigured-confirmation-key'
    };
    const state = settlementHarness('active', undefined, evidence, false, true);
    await expect(
      createBookingPaymentRepository(state.database, {
        nextId: () => '66666666-6666-4666-8666-666666666666'
      }).consumeVerifiedPaymentSettlement(evidence)
    ).resolves.toEqual({ kind: 'recorded' });
    expect(
      state.inserted.some(
        (value) =>
          typeof value === 'object' &&
          value !== null &&
          'reservationId' in value &&
          'topic' in value &&
          'outboxJobId' in value
      )
    ).toBe(false);
    expect(state.durableJobs).toEqual([]);
  });

  it.each([
    ['restricted', false],
    ['anonymized', false],
    ['active', true]
  ] as const)(
    'does not enqueue communication for %s/reconciled payment outcomes',
    async (privacyState, late) => {
      const evidence = {
        ...settlementEvidence,
        settlementId: `no-dispatch-${privacyState}-${late ? 'late' : 'restricted'}`,
        idempotencyKey: `no-dispatch-key-${privacyState}-${late ? 'late' : 'restricted'}`
      };
      const state = settlementHarness(
        privacyState,
        undefined,
        evidence,
        false,
        true,
        late
      );
      await expect(
        createBookingPaymentRepository(state.database, {
          communication: communicationConfiguration,
          nextId: () => '77777777-7777-4777-8777-777777777777'
        }).consumeVerifiedPaymentSettlement(evidence)
      ).resolves.toEqual({ kind: 'recorded' });
      expect(
        state.inserted.some(
          (value) =>
            typeof value === 'object' &&
            value !== null &&
            'reservationId' in value &&
            'topic' in value &&
            'outboxJobId' in value
        )
      ).toBe(false);
      expect(state.durableJobs).toEqual([]);
    }
  );

  it('does not enqueue communication for a confirmed aggregate balance settlement', async () => {
    const evidence = {
      ...settlementEvidence,
      settlementId: 'no-dispatch-balance',
      obligationId: 'obligation-balance',
      amountMinor: 300,
      idempotencyKey: 'no-dispatch-balance-key'
    };
    const state = settlementHarness('active', undefined, evidence, true, true);
    await expect(
      createBookingPaymentRepository(state.database, {
        communication: communicationConfiguration
      }).consumeVerifiedPaymentSettlement(evidence)
    ).resolves.toEqual({ kind: 'recorded' });
    expect(
      state.inserted.some(
        (value) =>
          typeof value === 'object' &&
          value !== null &&
          'reservationId' in value &&
          'topic' in value &&
          'outboxJobId' in value
      )
    ).toBe(false);
    expect(state.durableJobs).toEqual([]);
  });

  it('reconciles a late overpayment without applying it to the expired schedule', async () => {
    const evidence = {
      ...settlementEvidence,
      settlementId: 'late-overpayment',
      idempotencyKey: 'late-overpayment-key',
      amountMinor: 800
    };
    const state = settlementHarness(
      'active',
      undefined,
      evidence,
      false,
      false,
      true,
      700
    );
    await expect(
      createBookingPaymentRepository(
        state.database
      ).consumeVerifiedPaymentSettlement(evidence)
    ).resolves.toEqual({ kind: 'recorded' });
    const receipt = state.inserted.find(
      (value) =>
        typeof value === 'object' && value !== null && 'settlementId' in value
    ) as Record<string, unknown>;
    const reconciliation = state.inserted.find(
      (value) =>
        typeof value === 'object' && value !== null && 'caseCode' in value
    ) as Record<string, unknown>;
    expect(receipt).toMatchObject({ outcome: 'reconciled', amountMinor: 800 });
    expect(reconciliation).toMatchObject({ caseCode: 'late-settlement' });
    expect(state.updates).toEqual([]);
  });

  it('reconciles an active-schedule excess instead of confirming or mutating the item', async () => {
    const evidence = {
      ...settlementEvidence,
      settlementId: 'active-excess',
      idempotencyKey: 'active-excess-key',
      amountMinor: 701
    };
    const state = settlementHarness(
      'active',
      undefined,
      evidence,
      false,
      true,
      false,
      700
    );
    await expect(
      createBookingPaymentRepository(
        state.database
      ).consumeVerifiedPaymentSettlement(evidence)
    ).resolves.toEqual({ kind: 'recorded' });
    const receipt = state.inserted.find(
      (value) =>
        typeof value === 'object' && value !== null && 'settlementId' in value
    ) as Record<string, unknown>;
    const reconciliation = state.inserted.find(
      (value) =>
        typeof value === 'object' && value !== null && 'caseCode' in value
    ) as Record<string, unknown>;
    expect(receipt).toMatchObject({ outcome: 'reconciled', amountMinor: 701 });
    expect(reconciliation).toMatchObject({ caseCode: 'excess-settlement' });
    expect(state.updates).toEqual([]);
    expect(state.durableJobs).toEqual([]);
  });
});
