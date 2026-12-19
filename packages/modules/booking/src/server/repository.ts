import type { BookingCommunicationPresentationFactory } from './communication-presentation';
import { projectBookingQuoteCommercialTermsForDisplay } from './quote-commercial-terms';
import { retryBookingTransaction } from './repository-internals/transaction-retry';
export {
  retryBookingTransaction,
  isRetryableBookingTransactionError
} from './repository-internals/transaction-retry';
export type { BookingRetryOptions } from './repository-internals/transaction-retry';
import { bookingCancellationRequests } from './db-schema';
import { createBookingReadRepository } from './repository-internals/reads';
import { bookingDatabaseNow } from './repository-internals/database-time';
import {
  holdDetail,
  reservationIntakeDetail,
  reservationDetail
} from './repository-internals/reservation-projections';
import {
  quoteDetail,
  verifiedReservationQuote
} from './repository-internals/quote-projections';
import {
  resource,
  block,
  pricingPlanSummary,
  pricingDetail,
  reservationPolicySummary,
  reservationPolicyDetail,
  evaluatorPlan
} from './repository-internals/catalog-projections';
import { randomUUID } from 'node:crypto';
import { and, asc, eq, gt, inArray, lt, lte, sql } from 'drizzle-orm';
import { auditEvents } from '@carlinacms/sveltekit/server/db/schema/core';
import type {
  BookingAvailabilityBlockSummary,
  BookingReservationDetail,
  BookingResourceSummary
} from '../types';
import type {
  BookingCommandContext,
  BookingIdFactory,
  BookingMutation,
  BookingRepository
} from './contracts';
import type { BookingDatabase } from './database';
import {
  bookingAvailabilityBlocks,
  bookingCommandReceipts,
  bookingHolds,
  bookingPaymentHolds,
  bookingQuotes,
  bookingPricingPlans,
  bookingPricingRules,
  bookingReservations,
  bookingResources,
  bookingReservationPolicies,
  bookingReservationIntakes,
  bookingReservationGuestSnapshots,
  bookingReservationSpecialWishes,
  bookingReservationLegalReceiptSnapshots,
  bookingPublicReservationCompletionProofs,
  bookingPublicReservationResumeFlows
} from './db-schema';
import {
  validateBookingPricingPublication,
  type BookingPricingPublicationResult
} from './pricing-validation';
import { evaluateBookingPricing, type BookingPricingRequest } from '../pricing';
import type {
  BookingNormalizedPricingRule,
  BookingQuery,
  BookingNormalizedQuoteIssueInput,
  BookingQuoteDetail,
  BookingQuoteIssueMutation,
  BookingNormalizedHoldCreateInput,
  BookingNormalizedHoldExtendInput,
  BookingNormalizedReservationPolicyInput
} from './contracts';
import type {
  BookingNormalizedPublicReservationPreparationInput,
  BookingPublicReservationPreparation,
  BookingPublicReservationConfirmation,
  BookingPublicReservationHandoffProof,
  BookingPublicReservationResumeResolution
} from './contracts';

import {
  BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID
} from '../public/contracts';
import { evaluateBookingPublicReservationNoPaymentEligibility } from './public-reservation';

const BLOCKING_RESERVATION_STATES = [
  'confirmed',
  'checked-in',
  'completed'
] as const;
import {
  BOOKING_QUOTE_SNAPSHOT_V2_VERSION,
  createBookingQuoteSnapshotV2,
  serializeBookingQuoteSnapshotV2
} from './quote-snapshot';
import {
  createBookingReservationPolicySnapshot,
  rehydrateBookingReservationPolicySnapshot,
  serializeBookingReservationPolicySnapshot,
  type BookingReservationPolicySnapshot
} from './reservation-policy';
import {
  BOOKING_RESERVATION_INTAKE_SNAPSHOT_VERSION,
  createBookingReservationIntakeBundle,
  rehydrateBookingGuestSnapshot,
  rehydrateBookingLegalReceiptSnapshot,
  rehydrateBookingReservationIntakeSnapshot,
  serializeBookingSpecialWishes
} from './reservation-intake';
import {
  normalizeBookingCommunicationDispatchConfiguration,
  persistBookingCommunicationDispatches,
  planBookingCommunicationDispatches,
  type BookingCommunicationDispatchConfiguration
} from './communication-dispatch';
import {
  issueBookingPublicReservationResumeCarrier,
  resolveBookingPublicReservationNextAction,
  type BookingPublicReservationResumeTokenMaterial
} from './public-reservation-resume';

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const PUBLIC_CORRELATION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u;
type BookingPublicReservationCompletionProtocolId =
  | typeof BOOKING_PUBLIC_RESERVATION_OPERATION_ID
  | typeof BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID;
type BookingTransaction = Parameters<
  Parameters<BookingDatabase['transaction']>[0]
>[0];

const retry = retryBookingTransaction;

function boundedId(idFactory: BookingIdFactory): string {
  const id = idFactory.next();
  if (
    typeof id !== 'string' ||
    id.length < 1 ||
    id.length > 36 ||
    id.trim() !== id ||
    Array.from(id).some((character) => {
      const code = character.charCodeAt(0);
      return code <= 0x1f || code === 0x7f;
    })
  ) {
    throw new Error('Booking id factory returned an invalid id.');
  }
  return id;
}

function boundedPublicCorrelationId(value: string): string {
  if (!PUBLIC_CORRELATION_ID.test(value)) {
    throw new Error('Booking public reservation correlation is invalid.');
  }
  return value;
}

function publicReservationProof(
  id: string
): BookingPublicReservationHandoffProof {
  if (!UUID_V4.test(id))
    throw new Error('Booking public reservation proof id is invalid.');
  return Object.freeze({
    id,
    kind: BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
  });
}

function reservationLocalDate(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    calendar: 'iso8601',
    numberingSystem: 'latn',
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(now);
  const dateParts = Object.fromEntries(
    parts.map((part) => [part.type, part.value])
  );
  const year = dateParts.year;
  const month = dateParts.month;
  const day = dateParts.day;
  if (!year || !month || !day)
    throw new Error('invalid booking resource timezone date');
  return `${year.padStart(4, '0')}-${month}-${day}`;
}

function pricingRuleValues(
  id: string,
  planId: string,
  rule: BookingNormalizedPricingRule,
  now: Date
): typeof bookingPricingRules.$inferInsert {
  const common = {
    id,
    planId,
    kind: rule.kind,
    priority: rule.priority,
    lockVersion: 1,
    createdAt: now,
    updatedAt: now
  };
  switch (rule.kind) {
    case 'nightly-base':
      return {
        ...common,
        rateMinor: rule.rateMinor,
        weekdayMask: rule.weekdays?.reduce(
          (mask, day) => mask | (1 << (day - 1)),
          0
        )
      };
    case 'nightly-season':
      return {
        ...common,
        rateMinor: rule.rateMinor,
        startDate: rule.startDate,
        endDate: rule.endDate,
        weekdayMask: rule.weekdays?.reduce(
          (mask, day) => mask | (1 << (day - 1)),
          0
        )
      };
    case 'nightly-date-override':
      return {
        ...common,
        rateMinor: rule.rateMinor,
        overrideDate: rule.overrideDate
      };
    case 'minimum-stay':
      return {
        ...common,
        minimumNights: rule.minimumNights,
        dateMatch: rule.dateMatch,
        startDate: rule.startDate,
        endDate: rule.endDate,
        weekdayMask: rule.weekdays?.reduce(
          (mask, day) => mask | (1 << (day - 1)),
          0
        )
      };
    case 'cleaning-fee':
      return {
        ...common,
        basis: rule.basis,
        amountMinor: rule.amountMinor,
        minGuests: rule.minGuests,
        maxGuests: rule.maxGuests
      };
    case 'occupancy-surcharge':
      return {
        ...common,
        basis: rule.basis,
        amountMinor: rule.amountMinor,
        includedGuests: rule.includedGuests
      };
    case 'pet-surcharge':
      return { ...common, basis: rule.basis, amountMinor: rule.amountMinor };
    case 'length-of-stay-discount':
      return {
        ...common,
        minimumNights: rule.minimumNights,
        basisPoints: rule.basisPoints
      };
    case 'stay-discount-exclusion':
      return { ...common, startDate: rule.startDate, endDate: rule.endDate };
    case 'full-payment-discount':
      return {
        ...common,
        discountMode: rule.discountMode,
        amountMinor: rule.amountMinor,
        basisPoints: rule.basisPoints
      };
  }
}

async function audit(
  tx: BookingTransaction,
  command: BookingCommandContext,
  action: string,
  entityType: string,
  entityId: string,
  outcome: string,
  version: number,
  evidence: Readonly<Record<string, string | number | boolean | null>> = {}
): Promise<void> {
  await tx.insert(auditEvents).values({
    id: randomUUID(),
    actorId:
      command.actor.surface !== 'system'
        ? command.actor.userId
        : command.actor.systemActorId,
    action,
    entityType,
    entityId,
    ipAddress:
      command.actor.surface !== 'system' ? command.actor.ipAddress : null,
    createdAt: command.now,
    payload: { ...evidence, surface: command.actor.surface, outcome, version }
  });
}

async function receipt(
  tx: BookingTransaction,
  command: BookingCommandContext
): Promise<typeof bookingCommandReceipts.$inferSelect | undefined> {
  return (
    await tx
      .select()
      .from(bookingCommandReceipts)
      .where(
        and(
          eq(bookingCommandReceipts.operationId, command.operationId),
          eq(bookingCommandReceipts.requestId, command.requestId)
        )
      )
      .limit(1)
      .for('update')
  )[0];
}

async function replay<T>(
  tx: BookingTransaction,
  command: BookingCommandContext,
  load: (id: string) => Promise<T | null>
): Promise<
  | { readonly handled: true; readonly value?: T; readonly conflict?: true }
  | { readonly handled: false }
> {
  const prior = await receipt(tx, command);
  if (!prior) {
    return { handled: false };
  }
  if (!command.acceptedRequestHashes.includes(prior.requestHash)) {
    return { handled: true, conflict: true };
  }
  const value = await load(prior.entityId);
  return value ? { handled: true, value } : { handled: true, conflict: true };
}

async function writeReceipt(
  tx: BookingTransaction,
  command: BookingCommandContext,
  entityType: string,
  entityId: string,
  outcome: 'created' | 'updated' | 'archived' | 'released'
): Promise<void> {
  await tx.insert(bookingCommandReceipts).values({
    id: boundedId(command.idFactory),
    operationId: command.operationId,
    requestId: command.requestId,
    requestHash: command.requestHash,
    entityType,
    entityId,
    outcome,
    createdAt: command.now,
    updatedAt: command.now
  });
}

/** Database authority for private booking resource and interval commands. */
export function createBookingRepository(
  database: BookingDatabase,
  options: {
    readonly communication?: BookingCommunicationDispatchConfiguration;
    readonly communicationPresentation?: BookingCommunicationPresentationFactory;
  } = {}
): BookingRepository {
  const reads = createBookingReadRepository(database);
  const communication = normalizeBookingCommunicationDispatchConfiguration(
    options.communication
  );
  const lockedResource = async (tx: BookingTransaction, id: string) =>
    (
      await tx
        .select()
        .from(bookingResources)
        .where(eq(bookingResources.id, id))
        .limit(1)
        .for('update')
    )[0];
  const lockedBlock = async (tx: BookingTransaction, id: string) =>
    (
      await tx
        .select()
        .from(bookingAvailabilityBlocks)
        .where(eq(bookingAvailabilityBlocks.id, id))
        .limit(1)
        .for('update')
    )[0];
  const lockedPricingPlan = async (tx: BookingTransaction, id: string) =>
    (
      await tx
        .select()
        .from(bookingPricingPlans)
        .where(eq(bookingPricingPlans.id, id))
        .limit(1)
        .for('update')
    )[0];
  const lockedQuote = async (tx: BookingTransaction, id: string) =>
    (
      await tx
        .select()
        .from(bookingQuotes)
        .where(eq(bookingQuotes.id, id))
        .limit(1)
        .for('update')
    )[0];
  const lockedHold = async (tx: BookingTransaction, id: string) =>
    (
      await tx
        .select()
        .from(bookingHolds)
        .where(eq(bookingHolds.id, id))
        .limit(1)
        .for('update')
    )[0];
  const lockedReservation = async (tx: BookingTransaction, id: string) =>
    (
      await tx
        .select()
        .from(bookingReservations)
        .where(eq(bookingReservations.id, id))
        .limit(1)
        .for('update')
    )[0];
  const lockedPublicCompletionByCorrelation = async (
    tx: BookingTransaction,
    correlationId: string,
    protocolId: BookingPublicReservationCompletionProtocolId = BOOKING_PUBLIC_RESERVATION_OPERATION_ID
  ) =>
    (
      await tx
        .select()
        .from(bookingPublicReservationCompletionProofs)
        .where(
          and(
            eq(
              bookingPublicReservationCompletionProofs.publicProtocolId,
              protocolId
            ),
            eq(
              bookingPublicReservationCompletionProofs.correlationId,
              correlationId
            )
          )
        )
        .limit(1)
        .for('update')
    )[0];
  const lockedPublicResumeFlowByToken = async (
    tx: BookingTransaction,
    token: BookingPublicReservationResumeTokenMaterial
  ) =>
    (
      await tx
        .select()
        .from(bookingPublicReservationResumeFlows)
        .where(
          and(
            eq(bookingPublicReservationResumeFlows.resumeKeyId, token.keyId),
            eq(bookingPublicReservationResumeFlows.resumeTokenHash, token.hash)
          )
        )
        .limit(1)
        .for('update')
    )[0];
  const publicResumeFlowByToken = async (
    tx: BookingTransaction,
    token: BookingPublicReservationResumeTokenMaterial
  ) =>
    (
      await tx
        .select()
        .from(bookingPublicReservationResumeFlows)
        .where(
          and(
            eq(bookingPublicReservationResumeFlows.resumeKeyId, token.keyId),
            eq(bookingPublicReservationResumeFlows.resumeTokenHash, token.hash)
          )
        )
        .limit(1)
    )[0];
  const lockedReservationIntake = async (tx: BookingTransaction, id: string) =>
    (
      await tx
        .select()
        .from(bookingReservationIntakes)
        .where(eq(bookingReservationIntakes.id, id))
        .limit(1)
        .for('update')
    )[0];
  const lockedPricingRules = async (tx: BookingTransaction, planId: string) =>
    await tx
      .select()
      .from(bookingPricingRules)
      .where(eq(bookingPricingRules.planId, planId))
      .orderBy(asc(bookingPricingRules.priority), asc(bookingPricingRules.id))
      .for('update');
  const lockedReservationPolicy = async (tx: BookingTransaction, id: string) =>
    (
      await tx
        .select()
        .from(bookingReservationPolicies)
        .where(eq(bookingReservationPolicies.id, id))
        .limit(1)
        .for('update')
    )[0];
  const lockedPricingPlansForResource = async (
    tx: BookingTransaction,
    resourceId: string
  ) =>
    await tx
      .select()
      .from(bookingPricingPlans)
      .where(eq(bookingPricingPlans.resourceId, resourceId))
      .orderBy(asc(bookingPricingPlans.id))
      .for('update');
  const lockedReservationPoliciesForResource = async (
    tx: BookingTransaction,
    resourceId: string
  ) =>
    await tx
      .select()
      .from(bookingReservationPolicies)
      .where(eq(bookingReservationPolicies.resourceId, resourceId))
      .orderBy(asc(bookingReservationPolicies.id))
      .for('update');
  const pricingRules = async (tx: BookingTransaction, planId: string) =>
    await tx
      .select()
      .from(bookingPricingRules)
      .where(eq(bookingPricingRules.planId, planId))
      .orderBy(asc(bookingPricingRules.priority), asc(bookingPricingRules.id));
  const activePricingForResource = async (
    tx: BookingTransaction,
    resourceId: string
  ) =>
    (
      await tx
        .select()
        .from(bookingPricingPlans)
        .where(
          and(
            eq(bookingPricingPlans.resourceId, resourceId),
            eq(bookingPricingPlans.state, 'active')
          )
        )
        .limit(1)
        .for('update')
    )[0];
  const activeReservationPolicyForResource = async (
    tx: BookingTransaction,
    resourceId: string
  ) =>
    (
      await tx
        .select()
        .from(bookingReservationPolicies)
        .where(
          and(
            eq(bookingReservationPolicies.resourceId, resourceId),
            eq(bookingReservationPolicies.state, 'active')
          )
        )
        .limit(1)
        .for('update')
    )[0];
  const loadResource = async (tx: BookingTransaction, id: string) => {
    const row = await lockedResource(tx, id);
    return row ? resource(row) : null;
  };
  const loadBlock = async (tx: BookingTransaction, id: string) => {
    const row = await lockedBlock(tx, id);
    return row ? block(row) : null;
  };
  const loadHold = async (tx: BookingTransaction, id: string, now: Date) => {
    const row = await lockedHold(tx, id);
    return row ? holdDetail(row, now) : null;
  };
  const loadReservation = async (tx: BookingTransaction, id: string) => {
    const row = await lockedReservation(tx, id);
    return row ? reservationDetail(row) : null;
  };
  const loadReservationForTransition = async (
    tx: BookingTransaction,
    id: string,
    now: Date
  ): Promise<BookingReservationDetail | null> => {
    const row = await lockedReservation(tx, id);
    if (!row) return null;
    const value = reservationDetail(row);
    const quote = await lockedQuote(tx, row.quoteId);
    if (!quote) throw new Error('corrupt booking reservation quote');
    verifiedReservationQuote(row, quote, now);
    return value;
  };
  const loadPublicReservationCompletion = async (
    tx: BookingTransaction,
    reservationId: string,
    correlationId: string,
    protocolId: BookingPublicReservationCompletionProtocolId = BOOKING_PUBLIC_RESERVATION_OPERATION_ID
  ): Promise<BookingPublicReservationConfirmation | null> => {
    const reservation = await lockedReservation(tx, reservationId);
    if (!reservation) return null;
    const proofRows = await tx
      .select()
      .from(bookingPublicReservationCompletionProofs)
      .where(
        and(
          eq(
            bookingPublicReservationCompletionProofs.reservationId,
            reservationId
          ),
          eq(
            bookingPublicReservationCompletionProofs.publicProtocolId,
            protocolId
          ),
          eq(
            bookingPublicReservationCompletionProofs.correlationId,
            correlationId
          )
        )
      )
      .limit(1)
      .for('update');
    const proofRow = proofRows[0];
    if (!proofRow) return null;
    return Object.freeze({
      reservation: reservationDetail(reservation),
      durableHandoffProof: publicReservationProof(proofRow.handoffProofId)
    });
  };
  const loadReservationIntake = async (tx: BookingTransaction, id: string) => {
    const row = await lockedReservationIntake(tx, id);
    return row ? reservationIntakeDetail(row) : null;
  };
  const publicResumeResolutionReadonly = async (
    tx: BookingTransaction,
    flow: typeof bookingPublicReservationResumeFlows.$inferSelect,
    now: Date,
    locale: string
  ): Promise<BookingPublicReservationResumeResolution | null> => {
    if (
      flow.locale !== locale ||
      flow.state !== 'active' ||
      flow.stage !== 'offer-review' ||
      flow.paymentHoldId !== null ||
      flow.expiresAt <= now
    )
      return null;
    const [resourceRow] = await tx
      .select()
      .from(bookingResources)
      .where(eq(bookingResources.id, flow.resourceId))
      .limit(1);
    const [hold] = await tx
      .select()
      .from(bookingHolds)
      .where(eq(bookingHolds.id, flow.holdId))
      .limit(1);
    const [intake] = await tx
      .select()
      .from(bookingReservationIntakes)
      .where(eq(bookingReservationIntakes.id, flow.intakeId))
      .limit(1);
    const [quote] = await tx
      .select()
      .from(bookingQuotes)
      .where(eq(bookingQuotes.id, flow.quoteId))
      .limit(1);
    if (
      !resourceRow ||
      !hold ||
      !intake ||
      !quote ||
      resourceRow.state !== 'active' ||
      hold.resourceId !== flow.resourceId ||
      intake.resourceId !== flow.resourceId ||
      quote.resourceId !== flow.resourceId ||
      hold.quoteId !== flow.quoteId ||
      intake.quoteId !== flow.quoteId ||
      intake.holdId !== hold.id ||
      hold.quoteSnapshotHash !== flow.quoteSnapshotHash ||
      intake.quoteSnapshotHash !== flow.quoteSnapshotHash ||
      quote.snapshotHash !== flow.quoteSnapshotHash ||
      hold.state !== 'active' ||
      hold.expiresAt <= now ||
      (intake.state !== 'draft' && intake.state !== 'prepared') ||
      intake.privacyState !== 'active'
    )
      return null;
    let detail: BookingQuoteDetail;
    try {
      detail = quoteDetail(quote, now);
    } catch {
      return null;
    }
    if (detail.status !== 'offered') return null;
    const nextAction = resolveBookingPublicReservationNextAction(
      detail.payment,
      detail.snapshot.snapshotVersion === BOOKING_QUOTE_SNAPSHOT_V2_VERSION
        ? detail.snapshot.reservationPolicy
        : undefined,
      flow.detailsPublicProtocolCorrelationId
    );
    if (!nextAction) return null;
    let commercialTerms;
    try {
      commercialTerms = projectBookingQuoteCommercialTermsForDisplay(
        detail.snapshot
      );
    } catch {
      return null;
    }
    return Object.freeze({
      review: Object.freeze({
        state: 'active',
        expiresAt: flow.expiresAt.toISOString(),
        locale: flow.locale,
        nextAction,
        ...(commercialTerms === undefined ? {} : { commercialTerms }),
        ...(detail.snapshot.snapshotVersion ===
          BOOKING_QUOTE_SNAPSHOT_V2_VERSION &&
        'securityDeposit' in detail.snapshot.reservationPolicy
          ? {
              securityDeposit: Object.freeze({
                ...detail.snapshot.reservationPolicy.securityDeposit
              })
            }
          : {}),
        stay: Object.freeze({
          arrival: quote.arrival,
          departure: quote.departure,
          adults: quote.adults,
          children: quote.children,
          pets: quote.pets
        }),
        quote: Object.freeze({
          currency: quote.resourceCurrency,
          accommodationTotalMinor: quote.accommodationTotalMinor,
          mandatoryFeesTotalMinor: quote.mandatoryFeesTotalMinor,
          discountTotalMinor: quote.discountTotalMinor,
          grandTotalMinor: quote.grandTotalMinor
        })
      }),
      preparation: Object.freeze({
        state:
          intake.state === 'draft' ? ('draft' as const) : ('prepared' as const),
        intake: reservationIntakeDetail(intake),
        hold: Object.freeze({
          id: hold.id,
          version: hold.lockVersion,
          expiresAt: hold.expiresAt.toISOString()
        })
      }),
      carrier: issueBookingPublicReservationResumeCarrier({
        flowId: flow.id,
        resourceId: flow.resourceId,
        quoteId: flow.quoteId,
        quoteSnapshotHash: flow.quoteSnapshotHash,
        holdId: flow.holdId,
        intakeId: flow.intakeId,
        correlationId: flow.publicProtocolCorrelationId,
        locale: flow.locale,
        lockVersion: flow.lockVersion
      })
    });
  };
  const loadPublicReservationPreparation = async (
    tx: BookingTransaction,
    intakeId: string,
    now: Date,
    correlationId: string,
    proof:
      typeof bookingPublicReservationCompletionProofs.$inferSelect | undefined
  ): Promise<BookingPublicReservationPreparation | null> => {
    // Keep replay locking in the same resource -> receipt -> public proof ->
    // hold -> intake -> quote -> reservation order as confirmation. The first
    // read is only a key probe; all rows used in the returned projection are
    // subsequently locked and revalidated.
    const observed = await tx
      .select({
        resourceId: bookingReservationIntakes.resourceId,
        holdId: bookingReservationIntakes.holdId,
        quoteId: bookingReservationIntakes.quoteId,
        quoteSnapshotHash: bookingReservationIntakes.quoteSnapshotHash
      })
      .from(bookingReservationIntakes)
      .where(eq(bookingReservationIntakes.id, intakeId))
      .limit(1);
    if (!observed[0]) return null;
    const hold = await lockedHold(tx, observed[0].holdId);
    if (
      !hold ||
      hold.resourceId !== observed[0].resourceId ||
      hold.quoteId !== observed[0].quoteId ||
      hold.quoteSnapshotHash !== observed[0].quoteSnapshotHash
    )
      return null;
    const intake = await lockedReservationIntake(tx, intakeId);
    if (
      !intake ||
      intake.resourceId !== hold.resourceId ||
      intake.holdId !== hold.id ||
      intake.quoteId !== hold.quoteId ||
      intake.quoteSnapshotHash !== hold.quoteSnapshotHash ||
      intake.arrival !== hold.arrival ||
      intake.departure !== hold.departure ||
      (intake.state !== 'draft' &&
        intake.state !== 'prepared' &&
        intake.state !== 'confirmed')
    )
      return null;
    const quote = await lockedQuote(tx, hold.quoteId);
    if (
      !quote ||
      quote.resourceId !== hold.resourceId ||
      quote.snapshotHash !== hold.quoteSnapshotHash ||
      quote.arrival !== hold.arrival ||
      quote.departure !== hold.departure
    )
      return null;
    if (
      quote.snapshotVersion !== BOOKING_QUOTE_SNAPSHOT_V2_VERSION ||
      !quote.offerExpiresAt ||
      quote.offerExpiresAt.getTime() !== hold.expiresAt.getTime()
    )
      return null;
    try {
      const quoteProjection = quoteDetail(quote, now);
      const intakeProjection = reservationIntakeDetail(intake);
      if (intake.state === 'confirmed') {
        if (
          !proof ||
          proof.publicProtocolId !== BOOKING_PUBLIC_RESERVATION_OPERATION_ID ||
          proof.correlationId !== correlationId ||
          !UUID_V4.test(proof.handoffProofId) ||
          hold.state !== 'confirmed' ||
          !hold.confirmedAt ||
          !intake.confirmedAt ||
          !intake.snapshotHash ||
          !intake.partyId ||
          !intake.partyVersion ||
          !intake.snapshotVersion ||
          !intake.snapshot
        )
          return null;
        const reservation = await lockedReservation(tx, proof.reservationId);
        const reservationValue = reservation
          ? reservationDetail(reservation)
          : null;
        if (
          !reservation ||
          reservation.resourceId !== hold.resourceId ||
          reservation.holdId !== hold.id ||
          reservation.quoteId !== quote.id ||
          reservation.quoteSnapshotHash !== quote.snapshotHash ||
          reservation.arrival !== hold.arrival ||
          reservation.departure !== hold.departure ||
          reservation.intakeId !== intake.id ||
          reservation.intakeSnapshotHash !== intake.snapshotHash ||
          !reservationValue ||
          !reservation.confirmedAt ||
          reservation.confirmedAt.getTime() !== hold.confirmedAt.getTime() ||
          reservation.confirmedAt.getTime() !== intake.confirmedAt.getTime() ||
          reservation.confirmedAt.getTime() !== proof.completedAt.getTime() ||
          proof.createdAt.getTime() !== proof.completedAt.getTime()
        )
          return null;
        return Object.freeze({
          state: 'confirmed' as const,
          confirmation: Object.freeze({
            reservation: reservationValue,
            durableHandoffProof: publicReservationProof(proof.handoffProofId)
          })
        });
      }
      // A public proof for a non-confirmed intake is a mismatched/corrupt
      // aggregate, not a reason to reveal an earlier progress state.
      if (
        proof ||
        hold.state !== 'active' ||
        hold.expiresAt <= now ||
        intake.privacyState !== 'active' ||
        quoteProjection.status !== 'offered'
      )
        return null;
      return Object.freeze({
        state: intake.state,
        intake: intakeProjection,
        hold: Object.freeze({
          id: hold.id,
          version: hold.lockVersion,
          expiresAt: hold.expiresAt.toISOString()
        })
      });
    } catch {
      return null;
    }
  };
  const overlap = (resourceId: string, arrival: string, departure: string) =>
    and(
      eq(bookingAvailabilityBlocks.resourceId, resourceId),
      eq(bookingAvailabilityBlocks.state, 'active'),
      lt(bookingAvailabilityBlocks.startDate, departure),
      gt(bookingAvailabilityBlocks.endDate, arrival)
    );
  const holdOverlap = (
    resourceId: string,
    arrival: string,
    departure: string,
    now: Date,
    exceptId?: string
  ) =>
    and(
      eq(bookingHolds.resourceId, resourceId),
      eq(bookingHolds.state, 'active'),
      gt(bookingHolds.expiresAt, now),
      lt(bookingHolds.arrival, departure),
      gt(bookingHolds.departure, arrival),
      ...(exceptId ? [sql`${bookingHolds.id} <> ${exceptId}`] : [])
    );
  const reservationOverlap = (
    resourceId: string,
    arrival: string,
    departure: string
  ) =>
    and(
      eq(bookingReservations.resourceId, resourceId),
      inArray(bookingReservations.state, BLOCKING_RESERVATION_STATES),
      lt(bookingReservations.arrival, departure),
      gt(bookingReservations.departure, arrival)
    );
  const paymentHoldOverlap = (
    resourceId: string,
    arrival: string,
    departure: string,
    now: Date,
    exceptId?: string
  ) =>
    and(
      eq(bookingPaymentHolds.resourceId, resourceId),
      eq(bookingPaymentHolds.state, 'active'),
      gt(bookingPaymentHolds.expiresAt, now),
      lt(bookingPaymentHolds.arrival, departure),
      gt(bookingPaymentHolds.departure, arrival),
      ...(exceptId ? [sql`${bookingPaymentHolds.id} <> ${exceptId}`] : [])
    );
  const hasAvailabilityConflict = async (
    tx: BookingTransaction,
    resourceId: string,
    arrival: string,
    departure: string,
    now: Date,
    exceptHoldId?: string
  ): Promise<boolean> => {
    const blockRows = await tx
      .select({ id: bookingAvailabilityBlocks.id })
      .from(bookingAvailabilityBlocks)
      .where(overlap(resourceId, arrival, departure))
      .limit(1)
      .for('update');
    if (blockRows[0]) return true;
    const holdRows = await tx
      .select({ id: bookingHolds.id })
      .from(bookingHolds)
      .where(holdOverlap(resourceId, arrival, departure, now, exceptHoldId))
      .limit(1)
      .for('update');
    if (holdRows[0]) return true;
    const paymentHoldRows = await tx
      .select({ id: bookingPaymentHolds.id })
      .from(bookingPaymentHolds)
      .where(paymentHoldOverlap(resourceId, arrival, departure, now))
      .limit(1)
      .for('update');
    if (paymentHoldRows[0]) return true;
    const reservationRows = await tx
      .select({ id: bookingReservations.id })
      .from(bookingReservations)
      .where(reservationOverlap(resourceId, arrival, departure))
      .limit(1)
      .for('update');
    return Boolean(reservationRows[0]);
  };
  const loadPricingDetail = async (
    tx: BookingTransaction,
    planRow: typeof bookingPricingPlans.$inferSelect
  ) => pricingDetail(planRow, await pricingRules(tx, planRow.id));
  const replayPricingSummary = async (tx: BookingTransaction, id: string) => {
    const observed = await tx
      .select()
      .from(bookingPricingPlans)
      .where(eq(bookingPricingPlans.id, id))
      .limit(1);
    if (!observed[0]) return null;
    const parent = await lockedResource(tx, observed[0].resourceId);
    if (!parent) return null;
    const row = await lockedPricingPlan(tx, id);
    return row ? pricingPlanSummary(row) : null;
  };
  const replayPricingDetail = async (tx: BookingTransaction, id: string) => {
    const observed = await tx
      .select()
      .from(bookingPricingPlans)
      .where(eq(bookingPricingPlans.id, id))
      .limit(1);
    if (!observed[0]) return null;
    const parent = await lockedResource(tx, observed[0].resourceId);
    if (!parent) return null;
    const row = await lockedPricingPlan(tx, id);
    if (!row) return null;
    const rules = await lockedPricingRules(tx, id);
    return pricingDetail(row, rules);
  };
  const replayReservationPolicySummary = async (
    tx: BookingTransaction,
    id: string
  ) => {
    const observed = await tx
      .select()
      .from(bookingReservationPolicies)
      .where(eq(bookingReservationPolicies.id, id))
      .limit(1);
    if (!observed[0]) return null;
    const parent = await lockedResource(tx, observed[0].resourceId);
    if (!parent) return null;
    const row = await lockedReservationPolicy(tx, id);
    return row ? reservationPolicySummary(row) : null;
  };
  const replayReservationPolicyDetail = async (
    tx: BookingTransaction,
    id: string
  ) => {
    const observed = await tx
      .select()
      .from(bookingReservationPolicies)
      .where(eq(bookingReservationPolicies.id, id))
      .limit(1);
    if (!observed[0]) return null;
    const parent = await lockedResource(tx, observed[0].resourceId);
    if (!parent) return null;
    const row = await lockedReservationPolicy(tx, id);
    return row ? reservationPolicyDetail(row) : null;
  };
  const reservationPolicySnapshot = (
    id: string,
    resourceId: string,
    version: number,
    input: BookingNormalizedReservationPolicyInput
  ): BookingReservationPolicySnapshot =>
    createBookingReservationPolicySnapshot({
      id,
      resourceId,
      version,
      label: input.label,
      deposit: input.deposit,
      balanceDue: input.balanceDue,
      cancellation: input.cancellation,
      ...(input.securityDeposit === undefined
        ? {}
        : { securityDeposit: input.securityDeposit })
    });
  const commandRetry = { allowDuplicateRace: true } as const;

  /**
   * Complete one prepared intake. Public completion supplies a correlation and
   * receives a durable proof; private confirmation deliberately supplies
   * neither, so it cannot create a public proof by accident.
   */
  const confirmPreparedReservation = async <T>(
    intakeId: string,
    expectedVersion: number,
    command: BookingCommandContext,
    publicCorrelationId: string | undefined,
    publicProtocolId: BookingPublicReservationCompletionProtocolId | undefined,
    buildValue: (
      reservation: BookingReservationDetail,
      proof: BookingPublicReservationHandoffProof | undefined
    ) => T
  ): Promise<BookingMutation<T>> =>
    retry(
      () =>
        database.transaction(async (tx) => {
          const observed = await tx
            .select({
              resourceId: bookingReservationIntakes.resourceId,
              holdId: bookingReservationIntakes.holdId
            })
            .from(bookingReservationIntakes)
            .where(eq(bookingReservationIntakes.id, intakeId))
            .limit(1);
          if (!observed[0]) return { kind: 'not-found' };
          // A resume lookup necessarily locks by bearer flow before resource. Lock
          // any child flow for this intake before the resource as well, so public
          // completion cannot invert that order under a simultaneous resume read.
          await tx
            .select({ id: bookingPublicReservationResumeFlows.id })
            .from(bookingPublicReservationResumeFlows)
            .where(eq(bookingPublicReservationResumeFlows.intakeId, intakeId))
            .for('update');
          const parent = await lockedResource(tx, observed[0].resourceId);
          if (!parent) return { kind: 'not-found' };
          const now = await bookingDatabaseNow(tx);
          const previous =
            publicCorrelationId === undefined
              ? await replay(tx, command, (id) => loadReservation(tx, id))
              : await replay(tx, command, (id) =>
                  loadPublicReservationCompletion(
                    tx,
                    id,
                    publicCorrelationId,
                    publicProtocolId
                  )
                );
          if (previous.handled) {
            if (previous.conflict || previous.value === undefined)
              return { kind: 'conflict' };
            const replayReservation =
              publicCorrelationId === undefined
                ? (previous.value as BookingReservationDetail)
                : (previous.value as BookingPublicReservationConfirmation)
                    .reservation;
            const replayProof =
              publicCorrelationId === undefined
                ? undefined
                : (previous.value as BookingPublicReservationConfirmation)
                    .durableHandoffProof;
            return {
              kind: 'ok',
              value: buildValue(replayReservation, replayProof),
              created: false,
              replayed: true
            };
          }
          /* Resource -> receipt -> public-proof -> hold -> intake -> quote. */
          if (
            publicCorrelationId !== undefined &&
            (await lockedPublicCompletionByCorrelation(
              tx,
              publicCorrelationId,
              publicProtocolId
            ))
          ) {
            return { kind: 'conflict' };
          }
          const hold = await lockedHold(tx, observed[0].holdId);
          if (!hold || hold.resourceId !== parent.id)
            return { kind: 'unavailable' };
          const intake = await lockedReservationIntake(tx, intakeId);
          if (
            !intake ||
            intake.resourceId !== parent.id ||
            intake.holdId !== hold.id
          )
            return { kind: 'not-found' };
          const quote = await lockedQuote(tx, intake.quoteId);
          if (
            !quote ||
            quote.resourceId !== parent.id ||
            quote.snapshotHash !== intake.quoteSnapshotHash
          )
            return { kind: 'unavailable' };
          if (
            parent.state !== 'active' ||
            intake.state !== 'prepared' ||
            intake.privacyState !== 'active' ||
            hold.state !== 'active' ||
            hold.expiresAt <= now ||
            hold.quoteId !== intake.quoteId ||
            hold.quoteSnapshotHash !== intake.quoteSnapshotHash ||
            hold.arrival !== intake.arrival ||
            hold.departure !== intake.departure
          )
            return { kind: 'conflict' };
          let quoteValue: BookingQuoteDetail;
          try {
            quoteValue = quoteDetail(quote, now);
          } catch {
            return { kind: 'unavailable' };
          }
          if (quoteValue.status !== 'offered') return { kind: 'conflict' };
          if (publicCorrelationId !== undefined) {
            // Public 5A is intentionally no-payment. The policy is accepted only
            // from the immutable v2 quote snapshot, never from the caller.
            if (
              quoteValue.snapshot.snapshotVersion !==
                BOOKING_QUOTE_SNAPSHOT_V2_VERSION ||
              !evaluateBookingPublicReservationNoPaymentEligibility(
                quoteValue.snapshot.reservationPolicy
              ).ok
            ) {
              return { kind: 'conflict' };
            }
          }
          if (
            await hasAvailabilityConflict(
              tx,
              parent.id,
              intake.arrival,
              intake.departure,
              now,
              hold.id
            )
          )
            return { kind: 'conflict' };
          if (intake.lockVersion !== expectedVersion)
            return { kind: 'changed' };
          if (
            !intake.partyId ||
            !intake.partyVersion ||
            !intake.snapshotHash ||
            !intake.snapshot
          )
            return { kind: 'unavailable' };
          const guestRows = await tx
            .select()
            .from(bookingReservationGuestSnapshots)
            .where(eq(bookingReservationGuestSnapshots.intakeId, intake.id))
            .limit(2)
            .for('update');
          const legalRows = await tx
            .select()
            .from(bookingReservationLegalReceiptSnapshots)
            .where(
              eq(bookingReservationLegalReceiptSnapshots.intakeId, intake.id)
            )
            .orderBy(
              asc(bookingReservationLegalReceiptSnapshots.requirementCode)
            )
            .for('update');
          if (
            guestRows.length !== 1 ||
            legalRows.length < 1 ||
            legalRows.length > 8
          )
            return { kind: 'unavailable' };
          let root;
          let guest;
          let legal;
          try {
            root = rehydrateBookingReservationIntakeSnapshot(
              intake.snapshot,
              intake.snapshotHash
            );
            guest = rehydrateBookingGuestSnapshot(
              guestRows[0].snapshot,
              guestRows[0].snapshotHash
            );
            legal = legalRows.map((row) =>
              rehydrateBookingLegalReceiptSnapshot(
                row.snapshot,
                row.snapshotHash
              )
            );
          } catch {
            return { kind: 'unavailable' };
          }
          if (
            intake.snapshotVersion !==
              BOOKING_RESERVATION_INTAKE_SNAPSHOT_VERSION ||
            root.snapshotVersion !==
              BOOKING_RESERVATION_INTAKE_SNAPSHOT_VERSION ||
            root.id !== intake.id ||
            root.resourceId !== intake.resourceId ||
            root.holdId !== intake.holdId ||
            root.quoteId !== intake.quoteId ||
            root.quoteSnapshotHash !== intake.quoteSnapshotHash ||
            root.arrival !== intake.arrival ||
            root.departure !== intake.departure ||
            root.partyId !== intake.partyId ||
            root.partyVersion !== intake.partyVersion ||
            guest.partyId !== intake.partyId ||
            guest.partyVersion !== intake.partyVersion ||
            root.guestSnapshotHash !== guestRows[0].snapshotHash
          )
            return { kind: 'unavailable' };
          const guestRow = guestRows[0];
          if (
            guestRow.snapshotId !== guest.snapshotId ||
            guestRow.partyId !== guest.partyId ||
            guestRow.partyVersion !== guest.partyVersion ||
            guestRow.preferredLocale !== guest.preferredLocale ||
            guestRow.givenName !== guest.givenName ||
            guestRow.familyName !== guest.familyName ||
            guestRow.email !== guest.email ||
            guestRow.phone !== guest.phone ||
            guestRow.streetAddress !== guest.address.streetAddress ||
            guestRow.postalCode !== guest.address.postalCode ||
            guestRow.locality !== guest.address.locality ||
            guestRow.region !== (guest.address.region ?? null) ||
            guestRow.countryCode !== guest.address.countryCode ||
            guestRow.snapshotVersion !== guest.snapshotVersion
          ) {
            return { kind: 'unavailable' };
          }
          if (root.legalReceiptReferences.length !== legal.length)
            return { kind: 'unavailable' };
          for (let index = 0; index < legal.length; index += 1) {
            const row = legalRows[index];
            const item = legal[index];
            const reference = root.legalReceiptReferences.find(
              (candidate) => candidate.requirementCode === item.requirementCode
            );
            if (
              row.requirementCode !== item.requirementCode ||
              row.receiptId !== item.receipt.receiptId ||
              row.subjectId !== item.receipt.subjectId ||
              row.partyId !== item.receipt.partyId ||
              row.documentCode !== item.receipt.documentCode ||
              row.versionLabel !== item.receipt.versionLabel ||
              row.locale !== item.receipt.locale ||
              row.contentHash !== item.receipt.contentHash ||
              row.kind !== item.receipt.kind ||
              row.channel !== item.receipt.channel ||
              row.requestId !== item.receipt.requestId ||
              row.correlationId !== item.receipt.correlationId ||
              row.occurredAt.toISOString() !== item.receipt.occurredAt ||
              row.recordedAt.toISOString() !== item.receipt.recordedAt ||
              row.snapshotVersion !== item.snapshotVersion ||
              !reference ||
              reference.snapshotHash !== row.snapshotHash ||
              reference.receiptId !== item.receipt.receiptId ||
              reference.requestId !== item.receipt.requestId ||
              item.receipt.subjectId !== intake.id ||
              item.receipt.partyId !== intake.partyId ||
              row.partyId !== intake.partyId
            )
              return { kind: 'unavailable' };
          }
          const id = boundedId(command.idFactory);
          if (await lockedReservation(tx, id)) return { kind: 'conflict' };
          await tx.insert(bookingReservations).values({
            id,
            resourceId: parent.id,
            holdId: hold.id,
            quoteId: hold.quoteId,
            quoteSnapshotHash: hold.quoteSnapshotHash,
            arrival: hold.arrival,
            departure: hold.departure,
            intakeId: intake.id,
            intakeSnapshotHash: intake.snapshotHash,
            state: 'confirmed',
            lockVersion: 1,
            confirmedAt: now,
            createdAt: now,
            updatedAt: now
          });
          let proof: BookingPublicReservationHandoffProof | undefined;
          if (publicCorrelationId !== undefined) {
            // Proof entropy belongs to the command's injected server id factory so
            // tests and installations can validate the UUIDv4 boundary. It is
            // generated after the reservation id and is intentionally absent from
            // the command request hash.
            proof = publicReservationProof(boundedId(command.idFactory));
            await tx.insert(bookingPublicReservationCompletionProofs).values({
              handoffProofId: proof.id,
              reservationId: id,
              publicProtocolId: publicProtocolId!,
              correlationId: publicCorrelationId,
              createdAt: now,
              completedAt: now
            });
          }
          if (communication) {
            const communicationPlans = planBookingCommunicationDispatches({
              reservationId: id,
              partyId: intake.partyId,
              guest,
              arrival: intake.arrival,
              departure: intake.departure,
              resourceName: quoteValue.snapshot.resource.label,
              guestCount: quoteValue.snapshot.evaluation.request.guests,
              now,
              // Communication identities have a stricter UUIDv4 contract than
              // ordinary Booking entity IDs. Keep that capability separate so
              // enabling communications cannot change the installation's general
              // Booking ID-factory contract or consumption order.
              dispatchIds: [randomUUID(), randomUUID()],
              configuration: communication,
              presentation: options.communicationPresentation,
              ...(options.communicationPresentation === undefined
                ? {}
                : {
                    commercialTerms:
                      projectBookingQuoteCommercialTermsForDisplay(
                        quoteValue.snapshot
                      )
                  })
            });
            await persistBookingCommunicationDispatches(
              tx,
              communicationPlans,
              now
            );
          }
          // A confirmed reservation must never leave an active bearer flow behind.
          // Terminal hash-only flow rows are retained for bounded reconciliation.
          await tx
            .update(bookingPublicReservationResumeFlows)
            .set({
              state: 'completed',
              completedAt: now,
              lockVersion: sql`${bookingPublicReservationResumeFlows.lockVersion} + 1`,
              updatedAt: now
            })
            .where(
              and(
                eq(bookingPublicReservationResumeFlows.intakeId, intake.id),
                eq(bookingPublicReservationResumeFlows.state, 'active')
              )
            );
          await tx
            .update(bookingHolds)
            .set({
              state: 'confirmed',
              confirmedAt: now,
              lockVersion: hold.lockVersion + 1,
              updatedAt: now
            })
            .where(eq(bookingHolds.id, hold.id));
          await tx
            .update(bookingReservationIntakes)
            .set({
              state: 'confirmed',
              confirmedAt: now,
              lockVersion: intake.lockVersion + 1,
              updatedAt: now
            })
            .where(eq(bookingReservationIntakes.id, intake.id));
          const createdRow = await lockedReservation(tx, id);
          const confirmedHold = await lockedHold(tx, hold.id);
          const confirmedIntake = await lockedReservationIntake(tx, intake.id);
          if (!createdRow || !confirmedHold || !confirmedIntake)
            throw new Error('reservation confirmation failed');
          const created = reservationDetail(createdRow);
          const value = buildValue(created, proof);
          await writeReceipt(tx, command, 'booking_reservation', id, 'created');
          await audit(
            tx,
            command,
            'booking.reservation-intake.confirm',
            'booking_reservation_intake',
            intake.id,
            'updated',
            confirmedIntake.lockVersion,
            {
              holdId: hold.id,
              quoteId: hold.quoteId,
              legalReceiptCount: legal.length,
              reservationId: id
            }
          );
          await audit(
            tx,
            command,
            'booking.hold.confirm',
            'booking_hold',
            hold.id,
            'confirmed',
            confirmedHold.lockVersion,
            { quoteId: hold.quoteId, reservationId: id }
          );
          await audit(
            tx,
            command,
            'booking.reservation.confirm',
            'booking_reservation',
            id,
            'created',
            created.version,
            {
              holdId: hold.id,
              quoteId: hold.quoteId,
              intakeId: intake.id,
              publicCompletion: publicCorrelationId !== undefined
            }
          );
          return { kind: 'ok', value, created: true, replayed: false };
        }),
      commandRetry
    );

  return {
    listResources: reads.listResources,
    readResource: reads.readResource,
    listBlocks: reads.listBlocks,
    listPricingPlans: reads.listPricingPlans,
    readPricingPlan: reads.readPricingPlan,
    listReservationPolicies: reads.listReservationPolicies,
    readReservationPolicy: reads.readReservationPolicy,
    listQuotes: reads.listQuotes,
    readQuote: reads.readQuote,
    async issueQuote(
      input: BookingNormalizedQuoteIssueInput,
      command: BookingCommandContext
    ): Promise<BookingQuoteIssueMutation> {
      return retry(
        () =>
          database.transaction(async (tx) => {
            // Resource is always the first lock in the Booking write graph. This
            // serializes quote issue with availability and pricing publication.
            const parent = await lockedResource(tx, input.resourceId);
            if (!parent) return { kind: 'not-found' };
            const databaseNow = await bookingDatabaseNow(tx);
            const previous = await replay(tx, command, async (id) => {
              const row = await lockedQuote(tx, id);
              return row ? quoteDetail(row, databaseNow) : null;
            });
            if (previous.handled) {
              return previous.conflict
                ? { kind: 'conflict' }
                : {
                    kind: 'ok',
                    value: previous.value!,
                    created: false,
                    replayed: true
                  };
            }
            if (
              input.offerExpiresAt &&
              input.offerExpiresAt.getTime() <= databaseNow.getTime()
            ) {
              return { kind: 'conflict' };
            }
            if (parent.state !== 'active') return { kind: 'conflict' };
            const planRow = await activePricingForResource(tx, parent.id);
            if (!planRow || planRow.currency !== parent.defaultCurrency)
              return { kind: 'conflict' };
            // The quote write graph is resource -> active pricing plan -> active
            // reservation policy -> availability. New quotes always bind a
            // complete policy; historical v1 rows remain readable below.
            const policyRow = await activeReservationPolicyForResource(
              tx,
              parent.id
            );
            if (!policyRow) return { kind: 'conflict' };
            if (
              await hasAvailabilityConflict(
                tx,
                parent.id,
                input.facts.arrival,
                input.facts.departure,
                databaseNow
              )
            )
              return { kind: 'conflict' };
            const ruleRows = await lockedPricingRules(tx, planRow.id);
            const detail = pricingDetail(planRow, ruleRows);
            const request: BookingPricingRequest = {
              resourceId: parent.id,
              timezone: parent.timezone,
              currency: parent.defaultCurrency,
              ...input.facts
            };
            const evaluated = evaluateBookingPricing(
              evaluatorPlan(detail),
              request
            );
            if (!evaluated.ok)
              return { kind: 'pricing-failure', value: evaluated };
            const policy = rehydrateBookingReservationPolicySnapshot(
              policyRow.snapshot,
              policyRow.snapshotHash
            );
            const snapshot = createBookingQuoteSnapshotV2(
              {
                id: parent.id,
                version: parent.lockVersion,
                code: parent.code,
                label: parent.label,
                timezone: parent.timezone,
                currency: parent.defaultCurrency
              },
              evaluatorPlan(detail),
              detail.label,
              evaluated.value,
              policy
            );
            const serialized = serializeBookingQuoteSnapshotV2(snapshot);
            const id = boundedId(command.idFactory);
            if (await lockedQuote(tx, id)) return { kind: 'conflict' };
            await tx.insert(bookingQuotes).values({
              id,
              resourceId: parent.id,
              resourceVersion: parent.lockVersion,
              resourceCode: parent.code,
              resourceLabel: parent.label,
              resourceTimezone: parent.timezone,
              resourceCurrency: parent.defaultCurrency,
              pricingPlanId: planRow.id,
              pricingPlanVersion: planRow.lockVersion,
              reservationPolicyId: policyRow.id,
              reservationPolicyVersion: policyRow.policyVersion,
              reservationPolicyHash: policyRow.snapshotHash,
              evaluatorVersion: evaluated.value.evaluatorVersion,
              snapshotVersion: snapshot.snapshotVersion,
              snapshotHash: serialized.hash,
              snapshot: JSON.parse(serialized.json) as unknown,
              arrival: input.facts.arrival,
              departure: input.facts.departure,
              adults: input.facts.adults,
              children: input.facts.children,
              pets: input.facts.pets,
              payment: input.facts.payment,
              accommodationTotalMinor: evaluated.value.accommodationTotalMinor,
              mandatoryFeesTotalMinor: evaluated.value.mandatoryFeesTotalMinor,
              discountTotalMinor: evaluated.value.discountTotalMinor,
              grandTotalMinor: evaluated.value.grandTotalMinor,
              issuedAt: databaseNow,
              offerExpiresAt: input.offerExpiresAt ?? null,
              createdAt: databaseNow
            });
            const createdRow = await lockedQuote(tx, id);
            if (!createdRow) throw new Error('quote insertion failed');
            const created = quoteDetail(createdRow, databaseNow);
            await writeReceipt(tx, command, 'booking_quote', id, 'created');
            await audit(
              tx,
              command,
              'booking.quote.issue',
              'booking_quote',
              id,
              'created',
              1,
              {
                planId: planRow.id,
                planVersion: planRow.lockVersion,
                policyVersion: policyRow.policyVersion,
                currency: parent.defaultCurrency,
                totalMinor: evaluated.value.grandTotalMinor,
                nights: evaluated.value.request.nights,
                expiryPresent: input.offerExpiresAt !== undefined
              }
            );
            return {
              kind: 'ok',
              value: created,
              created: true,
              replayed: false
            };
          }),
        { allowDuplicateRace: true }
      );
    },
    async preparePublicReservation(
      input: BookingNormalizedPublicReservationPreparationInput,
      command: BookingCommandContext
    ): Promise<BookingMutation<BookingPublicReservationPreparation>> {
      return retry(
        () =>
          database.transaction(async (tx) => {
            // The public preparation graph is one command: resource -> receipt
            // -> pricing/policy -> availability -> quote -> hold -> intake.
            // Resume-capable preparation begins with the bearer-key uniqueness
            // lock, matching resolution/revocation (flow -> resource -> hold ->
            // intake -> quote) and avoiding a token/resource lock inversion.
            const existingResumeByToken = input.resumeFlow
              ? await lockedPublicResumeFlowByToken(tx, input.resumeFlow.token)
              : undefined;
            if (
              existingResumeByToken &&
              existingResumeByToken.publicProtocolCorrelationId !==
                input.correlationId
            )
              return { kind: 'conflict' };
            const parent = await lockedResource(tx, input.resourceId);
            if (!parent) return { kind: 'not-found' };
            const databaseNow = await bookingDatabaseNow(tx);
            const atomicCommand = Object.freeze({
              ...command,
              now: databaseNow
            });
            const previous = await replay(tx, atomicCommand, async (id) => {
              // `replay` has already locked the command receipt. Locking the
              // public proof here preserves the confirmation graph order before
              // the aggregate hold/intake/quote locks.
              const proof = await lockedPublicCompletionByCorrelation(
                tx,
                input.correlationId
              );
              return loadPublicReservationPreparation(
                tx,
                id,
                databaseNow,
                input.correlationId,
                proof
              );
            });
            if (previous.handled) {
              return previous.conflict
                ? { kind: 'conflict' }
                : {
                    kind: 'ok',
                    value: previous.value!,
                    created: false,
                    replayed: true
                  };
            }
            if (existingResumeByToken) return { kind: 'conflict' };
            // A proof with this correlation but no preparation receipt is an
            // incomplete/corrupt prior aggregate. Never mint a replacement.
            if (
              await lockedPublicCompletionByCorrelation(tx, input.correlationId)
            )
              return { kind: 'conflict' };
            if (parent.state !== 'active') return { kind: 'conflict' };
            const planRow = await activePricingForResource(tx, parent.id);
            if (!planRow || planRow.currency !== parent.defaultCurrency)
              return { kind: 'conflict' };
            const policyRow = await activeReservationPolicyForResource(
              tx,
              parent.id
            );
            if (!policyRow) return { kind: 'conflict' };
            let policy: BookingReservationPolicySnapshot;
            try {
              policy = rehydrateBookingReservationPolicySnapshot(
                policyRow.snapshot,
                policyRow.snapshotHash
              );
            } catch {
              return { kind: 'unavailable' };
            }
            // Preparing a stay offer is not payment evidence. A valid immutable
            // policy may require payment; the resume projection then routes the
            // browser through payment details and collection before Booking can
            // confirm. Keep the stricter no-payment eligibility check on the
            // direct public-confirmation path above.
            const offerEligibility =
              evaluateBookingPublicReservationNoPaymentEligibility(policy);
            if (
              !offerEligibility.ok &&
              offerEligibility.code !== 'payment-required'
            ) {
              return { kind: 'conflict' };
            }
            if (
              await hasAvailabilityConflict(
                tx,
                parent.id,
                input.facts.arrival,
                input.facts.departure,
                databaseNow
              )
            )
              return { kind: 'conflict' };
            const ruleRows = await lockedPricingRules(tx, planRow.id);
            const pricingPlan = pricingDetail(planRow, ruleRows);
            const request: BookingPricingRequest = {
              resourceId: parent.id,
              timezone: parent.timezone,
              currency: parent.defaultCurrency,
              ...input.facts
            };
            const evaluated = evaluateBookingPricing(
              evaluatorPlan(pricingPlan),
              request
            );
            if (!evaluated.ok) return { kind: 'conflict' };
            const holdExpiresAt = new Date(
              databaseNow.getTime() + input.publicHoldDurationSeconds * 1_000
            );
            if (
              !Number.isFinite(holdExpiresAt.getTime()) ||
              holdExpiresAt <= databaseNow
            )
              return { kind: 'conflict' };
            const snapshot = createBookingQuoteSnapshotV2(
              {
                id: parent.id,
                version: parent.lockVersion,
                code: parent.code,
                label: parent.label,
                timezone: parent.timezone,
                currency: parent.defaultCurrency
              },
              evaluatorPlan(pricingPlan),
              pricingPlan.label,
              evaluated.value,
              policy
            );
            const serialized = serializeBookingQuoteSnapshotV2(snapshot);
            const quoteId = boundedId(command.idFactory);
            const holdId = boundedId(command.idFactory);
            const intakeId = boundedId(command.idFactory);
            const resumeFlowId = input.resumeFlow
              ? boundedId(command.idFactory)
              : undefined;
            // Probe all generated identifiers before any insert. These are
            // intentionally non-locking probes: the resource lock serializes
            // same-resource preparation, while avoiding a cross-table ID probe
            // lock cycle with legacy quote/hold/intake commands. Database PKs
            // remain the final race-safe boundary on different resources.
            if (
              new Set([
                quoteId,
                holdId,
                intakeId,
                ...(resumeFlowId ? [resumeFlowId] : [])
              ]).size !== (resumeFlowId ? 4 : 3) ||
              (resumeFlowId !== undefined && !UUID_V4.test(resumeFlowId))
            )
              return { kind: 'conflict' };
            const existingQuote = await tx
              .select({ id: bookingQuotes.id })
              .from(bookingQuotes)
              .where(eq(bookingQuotes.id, quoteId))
              .limit(1);
            const existingHold = await tx
              .select({ id: bookingHolds.id })
              .from(bookingHolds)
              .where(eq(bookingHolds.id, holdId))
              .limit(1);
            const existingIntake = await tx
              .select({ id: bookingReservationIntakes.id })
              .from(bookingReservationIntakes)
              .where(eq(bookingReservationIntakes.id, intakeId))
              .limit(1);
            const existingResumeFlow = resumeFlowId
              ? await tx
                  .select({ id: bookingPublicReservationResumeFlows.id })
                  .from(bookingPublicReservationResumeFlows)
                  .where(
                    eq(bookingPublicReservationResumeFlows.id, resumeFlowId)
                  )
                  .limit(1)
              : [];
            if (
              existingQuote[0] ||
              existingHold[0] ||
              existingIntake[0] ||
              existingResumeFlow[0]
            )
              return { kind: 'conflict' };
            await tx.insert(bookingQuotes).values({
              id: quoteId,
              resourceId: parent.id,
              resourceVersion: parent.lockVersion,
              resourceCode: parent.code,
              resourceLabel: parent.label,
              resourceTimezone: parent.timezone,
              resourceCurrency: parent.defaultCurrency,
              pricingPlanId: planRow.id,
              pricingPlanVersion: planRow.lockVersion,
              reservationPolicyId: policyRow.id,
              reservationPolicyVersion: policyRow.policyVersion,
              reservationPolicyHash: policyRow.snapshotHash,
              evaluatorVersion: evaluated.value.evaluatorVersion,
              snapshotVersion: snapshot.snapshotVersion,
              snapshotHash: serialized.hash,
              snapshot: JSON.parse(serialized.json) as unknown,
              arrival: input.facts.arrival,
              departure: input.facts.departure,
              adults: input.facts.adults,
              children: input.facts.children,
              pets: input.facts.pets,
              payment: input.facts.payment,
              accommodationTotalMinor: evaluated.value.accommodationTotalMinor,
              mandatoryFeesTotalMinor: evaluated.value.mandatoryFeesTotalMinor,
              discountTotalMinor: evaluated.value.discountTotalMinor,
              grandTotalMinor: evaluated.value.grandTotalMinor,
              issuedAt: databaseNow,
              offerExpiresAt: holdExpiresAt,
              createdAt: databaseNow
            });
            const createdQuote = await lockedQuote(tx, quoteId);
            if (!createdQuote)
              throw new Error('public reservation quote insertion failed');
            await tx.insert(bookingHolds).values({
              id: holdId,
              resourceId: parent.id,
              quoteId,
              quoteSnapshotHash: createdQuote.snapshotHash,
              arrival: createdQuote.arrival,
              departure: createdQuote.departure,
              state: 'active',
              expiresAt: holdExpiresAt,
              releasedAt: null,
              confirmedAt: null,
              lockVersion: 1,
              createdAt: databaseNow,
              updatedAt: databaseNow
            });
            const createdHold = await lockedHold(tx, holdId);
            if (!createdHold)
              throw new Error('public reservation hold insertion failed');
            await tx.insert(bookingReservationIntakes).values({
              id: intakeId,
              resourceId: parent.id,
              holdId,
              quoteId,
              quoteSnapshotHash: createdQuote.snapshotHash,
              arrival: createdQuote.arrival,
              departure: createdQuote.departure,
              state: 'draft',
              privacyState: 'active',
              lockVersion: 1,
              createdAt: databaseNow,
              updatedAt: databaseNow
            });
            const createdIntake = await lockedReservationIntake(tx, intakeId);
            if (!createdIntake)
              throw new Error('public reservation intake insertion failed');
            if (input.resumeFlow && resumeFlowId) {
              await tx.insert(bookingPublicReservationResumeFlows).values({
                id: resumeFlowId,
                resumeKeyId: input.resumeFlow.token.keyId,
                resumeTokenHash: input.resumeFlow.token.hash,
                resourceId: parent.id,
                quoteId,
                quoteSnapshotHash: createdQuote.snapshotHash,
                holdId,
                paymentHoldId: null,
                detailsPublicProtocolCorrelationId: null,
                intakeId,
                locale: input.resumeFlow.locale,
                publicProtocolCorrelationId: input.correlationId,
                state: 'active',
                stage: 'offer-review',
                expiresAt: createdHold.expiresAt,
                completedAt: null,
                revokedAt: null,
                lockVersion: 1,
                createdAt: databaseNow,
                updatedAt: databaseNow
              });
            }
            const value = Object.freeze({
              intake: reservationIntakeDetail(createdIntake),
              hold: Object.freeze({
                id: createdHold.id,
                version: createdHold.lockVersion,
                expiresAt: createdHold.expiresAt.toISOString()
              })
            });
            // This command intentionally has one receipt for the aggregate
            // preparation. The audit payload is bounded and contains no PII or
            // serialized quote snapshot.
            await writeReceipt(
              tx,
              atomicCommand,
              'booking_reservation_intake',
              intakeId,
              'created'
            );
            await audit(
              tx,
              atomicCommand,
              'booking.public-reservation.prepare',
              'booking_reservation_intake',
              intakeId,
              'created',
              1,
              {
                resourceId: parent.id,
                quoteId,
                holdId,
                pricingPaymentMode: input.facts.payment,
                holdDurationSeconds: input.publicHoldDurationSeconds
              }
            );
            return {
              kind: 'ok',
              value: Object.freeze({ state: 'draft' as const, ...value }),
              created: true,
              replayed: false
            };
          }),
        commandRetry
      );
    },
    async resolvePublicReservationResumeFlow(
      token,
      locale
    ): Promise<BookingQuery<BookingPublicReservationResumeResolution>> {
      return database.transaction(async (tx) => {
        const now = await bookingDatabaseNow(tx);
        const flow = await publicResumeFlowByToken(tx, token);
        if (!flow || flow.locale !== locale) return { kind: 'not-found' };
        // GET resolution is read-only: trusted database time fails an expired
        // offer closed, while explicit maintenance materializes expiry and
        // releases its hold outside the public review request.
        const resolved = await publicResumeResolutionReadonly(
          tx,
          flow,
          now,
          locale
        );
        return resolved
          ? { kind: 'ok', value: resolved }
          : { kind: 'not-found' };
      });
    },
    async resolvePublicReservationResumeCarrier(
      carrier,
      locale
    ): Promise<BookingQuery<BookingPublicReservationResumeResolution>> {
      return database.transaction(async (tx) => {
        const now = await bookingDatabaseNow(tx);
        const rows = await tx
          .select()
          .from(bookingPublicReservationResumeFlows)
          .where(eq(bookingPublicReservationResumeFlows.id, carrier.flowId))
          .limit(1);
        const flow = rows[0];
        // A server carrier is a precise aggregate snapshot, never a wildcard.
        // This makes stale, cross-locale, structurally copied, or previously
        // terminal capabilities indistinguishable from a missing flow.
        if (
          !flow ||
          flow.locale !== locale ||
          flow.locale !== carrier.locale ||
          flow.resourceId !== carrier.resourceId ||
          flow.quoteId !== carrier.quoteId ||
          flow.quoteSnapshotHash !== carrier.quoteSnapshotHash ||
          flow.holdId !== carrier.holdId ||
          flow.intakeId !== carrier.intakeId ||
          flow.publicProtocolCorrelationId !== carrier.correlationId ||
          flow.lockVersion !== carrier.lockVersion
        )
          return { kind: 'not-found' };
        const resolved = await publicResumeResolutionReadonly(
          tx,
          flow,
          now,
          locale
        );
        return resolved
          ? { kind: 'ok', value: resolved }
          : { kind: 'not-found' };
      });
    },
    async recoverPublicReservationResumeCompletion(
      token,
      locale,
      correlationId
    ) {
      if (!PUBLIC_CORRELATION_ID.test(correlationId))
        return { kind: 'not-found' };
      return database.transaction(async (tx) => {
        // Keep this recovery read-only: it is solely the durable-answer path
        // for a confirmation that committed before the transport response was
        // lost. Token/hash, flow IDs, and reservation IDs never cross it.
        await bookingDatabaseNow(tx);
        const flow = await publicResumeFlowByToken(tx, token);
        if (
          !flow ||
          flow.locale !== locale ||
          flow.state !== 'completed' ||
          flow.completedAt === null
        ) {
          return { kind: 'not-found' };
        }
        const reservations = await tx
          .select({ id: bookingReservations.id })
          .from(bookingReservations)
          .where(eq(bookingReservations.intakeId, flow.intakeId))
          .limit(1);
        if (!reservations[0]) return { kind: 'not-found' };
        const proofs = await tx
          .select({
            handoffProofId:
              bookingPublicReservationCompletionProofs.handoffProofId
          })
          .from(bookingPublicReservationCompletionProofs)
          .where(
            and(
              eq(
                bookingPublicReservationCompletionProofs.reservationId,
                reservations[0].id
              ),
              eq(
                bookingPublicReservationCompletionProofs.publicProtocolId,
                BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID
              ),
              eq(
                bookingPublicReservationCompletionProofs.correlationId,
                correlationId
              )
            )
          )
          .limit(1);
        return proofs[0]
          ? {
              kind: 'ok',
              value: Object.freeze({
                durableHandoffProof: publicReservationProof(
                  proofs[0].handoffProofId
                )
              })
            }
          : { kind: 'not-found' };
      });
    },
    async revokePublicReservationResumeFlow(
      carrier,
      command
    ): Promise<BookingMutation<{ readonly state: 'revoked' }>> {
      return retry(
        () =>
          database.transaction(async (tx) => {
            // The first flow read is only an identity probe. The public
            // continuation aggregate always locks resource -> intake -> offer
            // hold -> resume flow; taking the bearer-flow lock first can deadlock
            // against public payment preparation at the offer-review boundary.
            const flowProbe = (
              await tx
                .select({
                  resourceId: bookingPublicReservationResumeFlows.resourceId,
                  intakeId: bookingPublicReservationResumeFlows.intakeId,
                  holdId: bookingPublicReservationResumeFlows.holdId
                })
                .from(bookingPublicReservationResumeFlows)
                .where(
                  eq(bookingPublicReservationResumeFlows.id, carrier.flowId)
                )
                .limit(1)
            )[0];
            if (!flowProbe) return { kind: 'not-found' };
            const parent = await lockedResource(tx, flowProbe.resourceId);
            if (!parent) return { kind: 'not-found' };
            const intake = await lockedReservationIntake(
              tx,
              flowProbe.intakeId
            );
            if (
              !intake ||
              intake.resourceId !== parent.id ||
              intake.holdId !== flowProbe.holdId
            )
              return { kind: 'not-found' };
            const hold = await lockedHold(tx, flowProbe.holdId);
            if (
              !hold ||
              hold.resourceId !== parent.id ||
              hold.id !== intake.holdId
            )
              return { kind: 'not-found' };
            const flow = (
              await tx
                .select()
                .from(bookingPublicReservationResumeFlows)
                .where(
                  eq(bookingPublicReservationResumeFlows.id, carrier.flowId)
                )
                .limit(1)
                .for('update')
            )[0];
            if (
              !flow ||
              flow.resourceId !== carrier.resourceId ||
              flow.quoteId !== carrier.quoteId ||
              flow.quoteSnapshotHash !== carrier.quoteSnapshotHash ||
              flow.holdId !== carrier.holdId ||
              flow.intakeId !== carrier.intakeId ||
              flow.locale !== carrier.locale ||
              flow.publicProtocolCorrelationId !== carrier.correlationId
            )
              return { kind: 'not-found' };
            const now = await bookingDatabaseNow(tx);
            const previous = await replay(tx, command, async (id) =>
              id === flow.id
                ? Object.freeze({ state: 'revoked' as const })
                : null
            );
            if (previous.handled)
              return previous.conflict
                ? { kind: 'conflict' }
                : {
                    kind: 'ok',
                    value: previous.value!,
                    created: false,
                    replayed: true
                  };
            if (flow.lockVersion !== carrier.lockVersion)
              return { kind: 'conflict' };
            // Payment-stage revocation is fail closed: whether collection is
            // harmless is owned by Payments/installation policy, not Booking.
            if (
              flow.state !== 'active' ||
              flow.stage !== 'offer-review' ||
              flow.paymentHoldId !== null
            )
              return { kind: 'conflict' };
            if (
              hold.quoteId !== flow.quoteId ||
              hold.quoteSnapshotHash !== flow.quoteSnapshotHash
            )
              return { kind: 'unavailable' };
            await tx
              .update(bookingPublicReservationResumeFlows)
              .set({
                state: 'revoked',
                revokedAt: now,
                lockVersion: flow.lockVersion + 1,
                updatedAt: now
              })
              .where(
                and(
                  eq(bookingPublicReservationResumeFlows.id, flow.id),
                  eq(
                    bookingPublicReservationResumeFlows.lockVersion,
                    flow.lockVersion
                  )
                )
              );
            if (hold.state === 'active') {
              await tx
                .update(bookingHolds)
                .set({
                  state: 'released',
                  releasedAt: now,
                  lockVersion: hold.lockVersion + 1,
                  updatedAt: now
                })
                .where(
                  and(
                    eq(bookingHolds.id, hold.id),
                    eq(bookingHolds.lockVersion, hold.lockVersion)
                  )
                );
            }
            await writeReceipt(
              tx,
              command,
              'booking_public_reservation_resume_flow',
              flow.id,
              'released'
            );
            await audit(
              tx,
              command,
              'booking.public-reservation.resume.revoke',
              'booking_public_reservation_resume_flow',
              flow.id,
              'revoked',
              flow.lockVersion + 1,
              { holdReleased: hold.state === 'active' }
            );
            return {
              kind: 'ok',
              value: Object.freeze({ state: 'revoked' as const }),
              created: false,
              replayed: false
            };
          }),
        commandRetry
      );
    },
    async materializeExpiredPublicReservationResumeFlows(
      limit
    ): Promise<number> {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1_000)
        throw new TypeError('Invalid Booking resume cleanup limit.');
      // This is an unlocked work-list probe. Each candidate below locks its
      // own aggregate in the public-payment order, so a slow candidate neither
      // monopolizes unrelated resume flows nor holds flow rows before their
      // parent resource.
      const candidates = await database
        .select({
          id: bookingPublicReservationResumeFlows.id,
          resourceId: bookingPublicReservationResumeFlows.resourceId,
          intakeId: bookingPublicReservationResumeFlows.intakeId,
          holdId: bookingPublicReservationResumeFlows.holdId
        })
        .from(bookingPublicReservationResumeFlows)
        .where(
          and(
            eq(bookingPublicReservationResumeFlows.state, 'active'),
            eq(bookingPublicReservationResumeFlows.stage, 'offer-review')
          )
        )
        .orderBy(
          asc(bookingPublicReservationResumeFlows.expiresAt),
          asc(bookingPublicReservationResumeFlows.id)
        )
        .limit(limit);
      let materialized = 0;
      for (const candidate of candidates) {
        const changed = await retry(() =>
          database.transaction(async (tx) => {
            const parent = await lockedResource(tx, candidate.resourceId);
            if (!parent) return false;
            const intake = await lockedReservationIntake(
              tx,
              candidate.intakeId
            );
            if (
              !intake ||
              intake.resourceId !== parent.id ||
              intake.holdId !== candidate.holdId
            )
              return false;
            const hold = await lockedHold(tx, candidate.holdId);
            if (
              !hold ||
              hold.resourceId !== parent.id ||
              hold.id !== intake.holdId
            )
              return false;
            const flow = (
              await tx
                .select()
                .from(bookingPublicReservationResumeFlows)
                .where(eq(bookingPublicReservationResumeFlows.id, candidate.id))
                .limit(1)
                .for('update')
            )[0];
            if (
              !flow ||
              flow.resourceId !== parent.id ||
              flow.intakeId !== intake.id ||
              flow.holdId !== hold.id ||
              flow.state !== 'active' ||
              flow.stage !== 'offer-review'
            )
              return false;
            const now = await bookingDatabaseNow(tx);
            if (flow.expiresAt >= now) return false;
            if (
              hold.quoteId !== flow.quoteId ||
              hold.quoteSnapshotHash !== flow.quoteSnapshotHash
            )
              return false;
            await tx
              .update(bookingPublicReservationResumeFlows)
              .set({
                state: 'expired',
                lockVersion: flow.lockVersion + 1,
                updatedAt: now
              })
              .where(
                and(
                  eq(bookingPublicReservationResumeFlows.id, flow.id),
                  eq(
                    bookingPublicReservationResumeFlows.lockVersion,
                    flow.lockVersion
                  )
                )
              );
            if (hold.state === 'active' && hold.expiresAt <= now) {
              await tx
                .update(bookingHolds)
                .set({
                  state: 'released',
                  releasedAt: now,
                  lockVersion: hold.lockVersion + 1,
                  updatedAt: now
                })
                .where(
                  and(
                    eq(bookingHolds.id, hold.id),
                    eq(bookingHolds.lockVersion, hold.lockVersion)
                  )
                );
            }
            return true;
          })
        );
        if (changed) materialized += 1;
      }
      return materialized;
    },
    async pruneTerminalPublicReservationResumeFlows(
      retentionSeconds,
      limit
    ): Promise<number> {
      if (
        !Number.isSafeInteger(retentionSeconds) ||
        retentionSeconds < 3_600 ||
        retentionSeconds > 31_536_000
      ) {
        throw new TypeError(
          'Booking resume retention must be an integer between one hour and one year.'
        );
      }
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1_000)
        throw new TypeError('Invalid Booking resume prune limit.');
      return database.transaction(async (tx) => {
        // The retention cut-off is derived from database time: callers control
        // policy duration, never the wall-clock value used to delete evidence.
        const now = await bookingDatabaseNow(tx);
        const cutoff = new Date(now.getTime() - retentionSeconds * 1_000);
        const rows = await tx
          .select({ id: bookingPublicReservationResumeFlows.id })
          .from(bookingPublicReservationResumeFlows)
          .where(
            and(
              inArray(bookingPublicReservationResumeFlows.state, [
                'completed',
                'expired',
                'revoked'
              ]),
              lte(bookingPublicReservationResumeFlows.updatedAt, cutoff)
            )
          )
          .orderBy(
            asc(bookingPublicReservationResumeFlows.updatedAt),
            asc(bookingPublicReservationResumeFlows.id)
          )
          .limit(limit)
          .for('update');
        if (rows.length === 0) return 0;
        const idsToPrune = rows.map((row) => row.id);
        await tx
          .delete(bookingPublicReservationResumeFlows)
          .where(
            and(
              inArray(bookingPublicReservationResumeFlows.id, idsToPrune),
              inArray(bookingPublicReservationResumeFlows.state, [
                'completed',
                'expired',
                'revoked'
              ]),
              lte(bookingPublicReservationResumeFlows.updatedAt, cutoff)
            )
          );
        return rows.length;
      });
    },
    async verifyPublicReservationResumeHandoff(input) {
      if (
        input.proofKind !==
          BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND ||
        input.protocolId !== BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID ||
        !UUID_V4.test(input.proofId) ||
        !PUBLIC_CORRELATION_ID.test(input.correlationId)
      )
        return false;
      const rows = await database
        .select({
          id: bookingPublicReservationResumeFlows.id,
          correlationId:
            bookingPublicReservationResumeFlows.publicProtocolCorrelationId,
          state: bookingPublicReservationResumeFlows.state
        })
        .from(bookingPublicReservationResumeFlows)
        .where(eq(bookingPublicReservationResumeFlows.id, input.proofId))
        .limit(1);
      // A flow is a committed handoff even after expiry/revocation/completion;
      // status is intentionally not disclosed to the public-protocol guard.
      return (
        rows[0]?.id === input.proofId &&
        rows[0].correlationId === input.correlationId &&
        (rows[0].state === 'active' ||
          rows[0].state === 'completed' ||
          rows[0].state === 'expired' ||
          rows[0].state === 'revoked')
      );
    },
    listHolds: reads.listHolds,
    readHold: reads.readHold,
    async createHold(
      input: BookingNormalizedHoldCreateInput,
      command: BookingCommandContext
    ) {
      return retry(
        () =>
          database.transaction(async (tx) => {
            // The quote is an unlocked discovery read only; every subsequent
            // availability mutation locks its resource before any other row.
            const observedQuote = await tx
              .select({ resourceId: bookingQuotes.resourceId })
              .from(bookingQuotes)
              .where(eq(bookingQuotes.id, input.quoteId))
              .limit(1);
            if (!observedQuote[0]) return { kind: 'not-found' };
            const parent = await lockedResource(
              tx,
              observedQuote[0].resourceId
            );
            if (!parent) return { kind: 'not-found' };
            const now = await bookingDatabaseNow(tx);
            const previous = await replay(tx, command, (id) =>
              loadHold(tx, id, now)
            );
            if (previous.handled) {
              return previous.conflict
                ? { kind: 'conflict' }
                : {
                    kind: 'ok',
                    value: previous.value!,
                    created: false,
                    replayed: true
                  };
            }
            if (parent.state !== 'active') return { kind: 'conflict' };
            const quote = await lockedQuote(tx, input.quoteId);
            if (!quote || quote.resourceId !== parent.id)
              return { kind: 'not-found' };
            let detail: BookingQuoteDetail;
            try {
              detail = quoteDetail(quote, now);
            } catch {
              return { kind: 'unavailable' };
            }
            if (detail.status !== 'offered') return { kind: 'conflict' };
            if (
              input.expiresAt.getTime() <= now.getTime() ||
              (quote.offerExpiresAt &&
                input.expiresAt.getTime() > quote.offerExpiresAt.getTime())
            ) {
              return { kind: 'conflict' };
            }
            const existingQuoteHold = await tx
              .select({ id: bookingHolds.id })
              .from(bookingHolds)
              .where(eq(bookingHolds.quoteId, quote.id))
              .limit(1)
              .for('update');
            if (existingQuoteHold[0]) return { kind: 'conflict' };
            if (
              await hasAvailabilityConflict(
                tx,
                parent.id,
                quote.arrival,
                quote.departure,
                now
              )
            ) {
              return { kind: 'conflict' };
            }
            const id = boundedId(command.idFactory);
            if (await lockedHold(tx, id)) return { kind: 'conflict' };
            await tx.insert(bookingHolds).values({
              id,
              resourceId: parent.id,
              quoteId: quote.id,
              quoteSnapshotHash: quote.snapshotHash,
              arrival: quote.arrival,
              departure: quote.departure,
              state: 'active',
              expiresAt: input.expiresAt,
              releasedAt: null,
              confirmedAt: null,
              lockVersion: 1,
              createdAt: now,
              updatedAt: now
            });
            const createdRow = await lockedHold(tx, id);
            if (!createdRow) throw new Error('hold insertion failed');
            const created = holdDetail(createdRow, now);
            await writeReceipt(tx, command, 'booking_hold', id, 'created');
            await audit(
              tx,
              command,
              'booking.hold.create',
              'booking_hold',
              id,
              'created',
              1,
              {
                quoteId: quote.id,
                arrival: quote.arrival,
                departure: quote.departure
              }
            );
            return {
              kind: 'ok',
              value: created,
              created: true,
              replayed: false
            };
          }),
        commandRetry
      );
    },
    async extendHold(
      input: BookingNormalizedHoldExtendInput,
      command: BookingCommandContext
    ) {
      return retry(
        () =>
          database.transaction(async (tx) => {
            const observedHold = await tx
              .select({ resourceId: bookingHolds.resourceId })
              .from(bookingHolds)
              .where(eq(bookingHolds.id, input.holdId))
              .limit(1);
            if (!observedHold[0]) return { kind: 'not-found' };
            const parent = await lockedResource(tx, observedHold[0].resourceId);
            if (!parent) return { kind: 'not-found' };
            const now = await bookingDatabaseNow(tx);
            const previous = await replay(tx, command, (id) =>
              loadHold(tx, id, now)
            );
            if (previous.handled) {
              return previous.conflict
                ? { kind: 'conflict' }
                : {
                    kind: 'ok',
                    value: previous.value!,
                    created: false,
                    replayed: true
                  };
            }
            const current = await lockedHold(tx, input.holdId);
            if (!current || current.resourceId !== parent.id)
              return { kind: 'not-found' };
            if (
              parent.state !== 'active' ||
              current.state !== 'active' ||
              current.expiresAt.getTime() <= now.getTime() ||
              input.expiresAt.getTime() <= current.expiresAt.getTime() ||
              input.expiresAt.getTime() <= now.getTime()
            )
              return { kind: 'conflict' };
            const quote = await lockedQuote(tx, current.quoteId);
            if (
              !quote ||
              quote.resourceId !== parent.id ||
              quote.snapshotHash !== current.quoteSnapshotHash
            ) {
              return { kind: 'conflict' };
            }
            let detail: BookingQuoteDetail;
            try {
              detail = quoteDetail(quote, now);
            } catch {
              return { kind: 'unavailable' };
            }
            if (
              detail.status !== 'offered' ||
              (quote.offerExpiresAt &&
                input.expiresAt.getTime() > quote.offerExpiresAt.getTime())
            ) {
              return { kind: 'conflict' };
            }
            if (
              await hasAvailabilityConflict(
                tx,
                parent.id,
                current.arrival,
                current.departure,
                now,
                current.id
              )
            ) {
              return { kind: 'conflict' };
            }
            if (current.lockVersion !== input.lockVersion)
              return { kind: 'changed' };
            await tx
              .update(bookingHolds)
              .set({
                expiresAt: input.expiresAt,
                lockVersion: current.lockVersion + 1,
                updatedAt: now
              })
              .where(eq(bookingHolds.id, current.id));
            const updatedRow = await lockedHold(tx, current.id);
            if (!updatedRow) throw new Error('hold extension failed');
            const updated = holdDetail(updatedRow, now);
            await writeReceipt(
              tx,
              command,
              'booking_hold',
              current.id,
              'updated'
            );
            await audit(
              tx,
              command,
              'booking.hold.extend',
              'booking_hold',
              current.id,
              'updated',
              updated.version,
              {
                quoteId: current.quoteId,
                previousExpiresAt: current.expiresAt.toISOString(),
                expiresAt: input.expiresAt.toISOString()
              }
            );
            return {
              kind: 'ok',
              value: updated,
              created: false,
              replayed: false
            };
          }),
        commandRetry
      );
    },
    async releaseHold(holdId, expectedVersion, command) {
      return retry(
        () =>
          database.transaction(async (tx) => {
            const observedHold = await tx
              .select({ resourceId: bookingHolds.resourceId })
              .from(bookingHolds)
              .where(eq(bookingHolds.id, holdId))
              .limit(1);
            if (!observedHold[0]) return { kind: 'not-found' };
            const parent = await lockedResource(tx, observedHold[0].resourceId);
            if (!parent) return { kind: 'not-found' };
            const now = await bookingDatabaseNow(tx);
            const previous = await replay(tx, command, (id) =>
              loadHold(tx, id, now)
            );
            if (previous.handled) {
              return previous.conflict
                ? { kind: 'conflict' }
                : {
                    kind: 'ok',
                    value: previous.value!,
                    created: false,
                    replayed: true
                  };
            }
            const current = await lockedHold(tx, holdId);
            if (!current || current.resourceId !== parent.id)
              return { kind: 'not-found' };
            if (
              parent.state !== 'active' ||
              current.state !== 'active' ||
              current.expiresAt.getTime() <= now.getTime()
            )
              return { kind: 'conflict' };
            if (current.lockVersion !== expectedVersion)
              return { kind: 'changed' };
            await tx
              .update(bookingHolds)
              .set({
                state: 'released',
                releasedAt: now,
                lockVersion: current.lockVersion + 1,
                updatedAt: now
              })
              .where(eq(bookingHolds.id, current.id));
            const releasedRow = await lockedHold(tx, current.id);
            if (!releasedRow) throw new Error('hold release failed');
            const released = holdDetail(releasedRow, now);
            await writeReceipt(
              tx,
              command,
              'booking_hold',
              current.id,
              'released'
            );
            await audit(
              tx,
              command,
              'booking.hold.release',
              'booking_hold',
              current.id,
              'released',
              released.version,
              {
                quoteId: current.quoteId
              }
            );
            return {
              kind: 'ok',
              value: released,
              created: false,
              replayed: false
            };
          }),
        commandRetry
      );
    },
    listReservations: reads.listReservations,
    readReservation: reads.readReservation,
    async transitionReservation(
      reservationId,
      expectedVersion,
      target,
      command
    ) {
      return retry(
        () =>
          database.transaction(async (tx) => {
            // Resolve the parent key without locking it, then preserve the shared
            // resource -> receipt -> reservation lock order for every mutation.
            const observed = await tx
              .select({ resourceId: bookingReservations.resourceId })
              .from(bookingReservations)
              .where(eq(bookingReservations.id, reservationId))
              .limit(1);
            if (!observed[0]) return { kind: 'not-found' };
            const parent = await lockedResource(tx, observed[0].resourceId);
            if (!parent) return { kind: 'not-found' };
            const now = await bookingDatabaseNow(tx);
            const databaseCommand = { ...command, now };
            const previous = await replay(tx, databaseCommand, (id) =>
              loadReservationForTransition(tx, id, now)
            );
            if (previous.handled)
              return previous.conflict || previous.value === undefined
                ? { kind: 'conflict' }
                : {
                    kind: 'ok',
                    value: previous.value,
                    created: false,
                    replayed: true
                  };

            const current = await lockedReservation(tx, reservationId);
            if (!current) return { kind: 'not-found' };
            if (current.resourceId !== parent.id)
              return { kind: 'unavailable' };
            let before: BookingReservationDetail;
            try {
              before = reservationDetail(current);
            } catch {
              return { kind: 'unavailable' };
            }
            if (
              (target === 'checked-in' && current.state !== 'confirmed') ||
              (target === 'completed' && current.state !== 'checked-in')
            ) {
              return { kind: 'conflict' };
            }

            const [cancellation] = await tx
              .select({ id: bookingCancellationRequests.id })
              .from(bookingCancellationRequests)
              .where(eq(bookingCancellationRequests.reservationId, current.id))
              .limit(1)
              .for('update');
            if (cancellation) return { kind: 'conflict' };

            const quote = await lockedQuote(tx, current.quoteId);
            if (!quote) return { kind: 'unavailable' };
            let quoteValue: BookingQuoteDetail;
            try {
              quoteValue = verifiedReservationQuote(current, quote, now);
            } catch {
              return { kind: 'unavailable' };
            }
            if (target === 'checked-in') {
              const localDate = reservationLocalDate(
                now,
                quoteValue.resourceTimezone
              );
              if (
                localDate < current.arrival ||
                localDate >= current.departure
              ) {
                return { kind: 'conflict' };
              }
            }
            if (current.lockVersion !== expectedVersion)
              return { kind: 'changed' };

            const nextVersion = current.lockVersion + 1;
            const lifecycleUpdate =
              target === 'checked-in'
                ? {
                    state: 'checked-in',
                    checkedInAt: now,
                    lockVersion: nextVersion,
                    updatedAt: now
                  }
                : {
                    state: 'completed',
                    completedAt: now,
                    lockVersion: nextVersion,
                    updatedAt: now
                  };
            await tx
              .update(bookingReservations)
              .set(lifecycleUpdate)
              .where(
                and(
                  eq(bookingReservations.id, current.id),
                  eq(bookingReservations.lockVersion, expectedVersion)
                )
              );
            const updatedRow = await lockedReservation(tx, current.id);
            if (
              !updatedRow ||
              updatedRow.state !== target ||
              updatedRow.lockVersion !== nextVersion ||
              updatedRow.updatedAt.getTime() !== now.getTime() ||
              (target === 'checked-in' &&
                updatedRow.checkedInAt?.getTime() !== now.getTime()) ||
              (target === 'completed' &&
                updatedRow.completedAt?.getTime() !== now.getTime())
            ) {
              throw new Error('booking reservation transition did not persist');
            }
            const value = reservationDetail(updatedRow);
            await writeReceipt(
              tx,
              databaseCommand,
              'booking_reservation',
              current.id,
              'updated'
            );
            await audit(
              tx,
              databaseCommand,
              command.operationId,
              'booking_reservation',
              current.id,
              'updated',
              value.version,
              { from: before.state, to: target, expectedVersion }
            );
            return { kind: 'ok', value, created: false, replayed: false };
          }),
        commandRetry
      );
    },
    readReservationIntake: reads.readReservationIntake,
    async beginReservationIntake(holdId, expectedVersion, command) {
      return retry(
        () =>
          database.transaction(async (tx) => {
            const observed = await tx
              .select({ resourceId: bookingHolds.resourceId })
              .from(bookingHolds)
              .where(eq(bookingHolds.id, holdId))
              .limit(1);
            if (!observed[0]) return { kind: 'not-found' };
            const parent = await lockedResource(tx, observed[0].resourceId);
            if (!parent) return { kind: 'not-found' };
            const now = await bookingDatabaseNow(tx);
            const previous = await replay(tx, command, (id) =>
              loadReservationIntake(tx, id)
            );
            if (previous.handled)
              return previous.conflict
                ? { kind: 'conflict' }
                : {
                    kind: 'ok',
                    value: previous.value!,
                    created: false,
                    replayed: true
                  };
            const hold = await lockedHold(tx, holdId);
            if (!hold || hold.resourceId !== parent.id)
              return { kind: 'not-found' };
            if (
              parent.state !== 'active' ||
              hold.state !== 'active' ||
              hold.expiresAt <= now
            )
              return { kind: 'conflict' };
            const quote = await lockedQuote(tx, hold.quoteId);
            if (
              !quote ||
              quote.resourceId !== parent.id ||
              quote.snapshotHash !== hold.quoteSnapshotHash
            )
              return { kind: 'conflict' };
            try {
              if (quoteDetail(quote, now).status !== 'offered')
                return { kind: 'conflict' };
            } catch {
              return { kind: 'unavailable' };
            }
            if (
              await hasAvailabilityConflict(
                tx,
                parent.id,
                hold.arrival,
                hold.departure,
                now,
                hold.id
              )
            )
              return { kind: 'conflict' };
            const existing = await tx
              .select({ id: bookingReservationIntakes.id })
              .from(bookingReservationIntakes)
              .where(eq(bookingReservationIntakes.holdId, hold.id))
              .limit(1)
              .for('update');
            if (existing[0]) return { kind: 'conflict' };
            const id = boundedId(command.idFactory);
            if (await lockedReservationIntake(tx, id))
              return { kind: 'conflict' };
            if (hold.lockVersion !== expectedVersion)
              return { kind: 'changed' };
            await tx.insert(bookingReservationIntakes).values({
              id,
              resourceId: parent.id,
              holdId: hold.id,
              quoteId: hold.quoteId,
              quoteSnapshotHash: hold.quoteSnapshotHash,
              arrival: hold.arrival,
              departure: hold.departure,
              state: 'draft',
              privacyState: 'active',
              lockVersion: 1,
              createdAt: now,
              updatedAt: now
            });
            const createdRow = await lockedReservationIntake(tx, id);
            if (!createdRow)
              throw new Error('reservation intake insertion failed');
            const created = reservationIntakeDetail(createdRow);
            await writeReceipt(
              tx,
              command,
              'booking_reservation_intake',
              id,
              'created'
            );
            await audit(
              tx,
              command,
              'booking.reservation-intake.begin',
              'booking_reservation_intake',
              id,
              'created',
              created.version,
              { holdId: hold.id, quoteId: hold.quoteId }
            );
            return {
              kind: 'ok',
              value: created,
              created: true,
              replayed: false
            };
          }),
        commandRetry
      );
    },
    async prepareReservationIntake(input, command) {
      return retry(
        () =>
          database.transaction(async (tx) => {
            const observed = await tx
              .select({
                resourceId: bookingReservationIntakes.resourceId,
                holdId: bookingReservationIntakes.holdId
              })
              .from(bookingReservationIntakes)
              .where(eq(bookingReservationIntakes.id, input.intakeId))
              .limit(1);
            if (!observed[0]) return { kind: 'not-found' };
            const parent = await lockedResource(tx, observed[0].resourceId);
            if (!parent) return { kind: 'not-found' };
            const now = await bookingDatabaseNow(tx);
            const previous = await replay(tx, command, (id) =>
              loadReservationIntake(tx, id)
            );
            if (previous.handled)
              return previous.conflict
                ? { kind: 'conflict' }
                : {
                    kind: 'ok',
                    value: previous.value!,
                    created: false,
                    replayed: true
                  };
            const hold = await lockedHold(tx, observed[0].holdId);
            if (!hold || hold.resourceId !== parent.id)
              return { kind: 'unavailable' };
            const intake = await lockedReservationIntake(tx, input.intakeId);
            if (
              !intake ||
              intake.resourceId !== parent.id ||
              intake.holdId !== hold.id
            )
              return { kind: 'not-found' };
            const quote = await lockedQuote(tx, intake.quoteId);
            if (
              !quote ||
              quote.resourceId !== parent.id ||
              quote.snapshotHash !== intake.quoteSnapshotHash
            )
              return { kind: 'unavailable' };
            if (
              parent.state !== 'active' ||
              intake.state !== 'draft' ||
              intake.privacyState !== 'active' ||
              hold.state !== 'active' ||
              hold.expiresAt <= now ||
              hold.quoteId !== intake.quoteId ||
              hold.quoteSnapshotHash !== intake.quoteSnapshotHash ||
              hold.arrival !== intake.arrival ||
              hold.departure !== intake.departure
            )
              return { kind: 'conflict' };
            try {
              if (quoteDetail(quote, now).status !== 'offered')
                return { kind: 'conflict' };
            } catch {
              return { kind: 'unavailable' };
            }
            if (
              await hasAvailabilityConflict(
                tx,
                parent.id,
                intake.arrival,
                intake.departure,
                now,
                hold.id
              )
            )
              return { kind: 'conflict' };
            if (intake.lockVersion !== input.lockVersion)
              return { kind: 'changed' };
            let bundle;
            try {
              bundle = createBookingReservationIntakeBundle({
                id: intake.id,
                resourceId: intake.resourceId,
                holdId: intake.holdId,
                quoteId: intake.quoteId,
                quoteSnapshotHash: intake.quoteSnapshotHash,
                arrival: intake.arrival,
                departure: intake.departure,
                partyId: input.partyId,
                partyVersion: input.partyVersion,
                guestSnapshot: input.guestSnapshot,
                legalReceipts: input.legalReceipts
              });
            } catch {
              return { kind: 'unavailable' };
            }
            await tx
              .update(bookingReservationIntakes)
              .set({
                state: 'prepared',
                partyId: input.partyId,
                partyVersion: input.partyVersion,
                snapshotVersion: BOOKING_RESERVATION_INTAKE_SNAPSHOT_VERSION,
                snapshotHash: bundle.serializations.root.hash,
                snapshot: JSON.parse(
                  bundle.serializations.root.json
                ) as unknown,
                preparedAt: now,
                lockVersion: intake.lockVersion + 1,
                updatedAt: now
              })
              .where(eq(bookingReservationIntakes.id, intake.id));
            const guest = bundle.guest;
            await tx.insert(bookingReservationGuestSnapshots).values({
              intakeId: intake.id,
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
              region: guest.address.region,
              countryCode: guest.address.countryCode,
              snapshotVersion: guest.snapshotVersion,
              snapshotHash: bundle.serializations.guest.hash,
              snapshot: JSON.parse(bundle.serializations.guest.json) as unknown,
              createdAt: now
            });
            await tx.insert(bookingReservationLegalReceiptSnapshots).values(
              bundle.legalReceipts.map((legal, index) => ({
                intakeId: intake.id,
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
                snapshotHash: bundle.serializations.legalReceipts[index].hash,
                snapshot: JSON.parse(
                  bundle.serializations.legalReceipts[index].json
                ) as unknown,
                createdAt: now
              }))
            );
            if (input.specialWishes !== undefined) {
              const wishes = serializeBookingSpecialWishes(input.specialWishes);
              await tx.insert(bookingReservationSpecialWishes).values({
                intakeId: intake.id,
                content: input.specialWishes,
                contentHash: wishes.hash,
                createdAt: now,
                updatedAt: now
              });
            }
            const preparedRow = await lockedReservationIntake(tx, intake.id);
            if (!preparedRow)
              throw new Error('reservation intake preparation failed');
            const prepared = reservationIntakeDetail(preparedRow);
            await writeReceipt(
              tx,
              command,
              'booking_reservation_intake',
              intake.id,
              'updated'
            );
            await audit(
              tx,
              command,
              'booking.reservation-intake.prepare',
              'booking_reservation_intake',
              intake.id,
              'updated',
              prepared.version,
              {
                holdId: intake.holdId,
                quoteId: intake.quoteId,
                legalReceiptCount: bundle.legalReceipts.length,
                specialWishes: input.specialWishes !== undefined
              }
            );
            return {
              kind: 'ok',
              value: prepared,
              created: false,
              replayed: false
            };
          }),
        commandRetry
      );
    },
    async confirmReservation(intakeId, expectedVersion, command) {
      return confirmPreparedReservation(
        intakeId,
        expectedVersion,
        command,
        undefined,
        undefined,
        (reservation) => reservation
      );
    },
    async confirmPublicReservation(
      intakeId,
      expectedVersion,
      correlationId,
      protocolId,
      command
    ) {
      const publicCorrelation = boundedPublicCorrelationId(correlationId);
      if (
        protocolId !== BOOKING_PUBLIC_RESERVATION_OPERATION_ID &&
        protocolId !== BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID
      )
        throw new Error('Booking public reservation protocol is invalid.');
      return confirmPreparedReservation(
        intakeId,
        expectedVersion,
        command,
        publicCorrelation,
        protocolId,
        (reservation, proof) => {
          if (!proof)
            throw new Error(
              'Booking public reservation proof was not created.'
            );
          return Object.freeze({ reservation, durableHandoffProof: proof });
        }
      );
    },
    async verifyPublicReservationHandoff(input) {
      if (
        input.proofKind !== BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND ||
        (input.protocolId !== BOOKING_PUBLIC_RESERVATION_OPERATION_ID &&
          input.protocolId !==
            BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID) ||
        !UUID_V4.test(input.proofId) ||
        !PUBLIC_CORRELATION_ID.test(input.correlationId)
      )
        return false;
      const rows = await database
        .select({
          handoffProofId:
            bookingPublicReservationCompletionProofs.handoffProofId,
          publicProtocolId:
            bookingPublicReservationCompletionProofs.publicProtocolId,
          correlationId: bookingPublicReservationCompletionProofs.correlationId
        })
        .from(bookingPublicReservationCompletionProofs)
        .where(
          eq(
            bookingPublicReservationCompletionProofs.handoffProofId,
            input.proofId
          )
        )
        .limit(1);
      return (
        rows[0]?.handoffProofId === input.proofId &&
        rows[0].publicProtocolId === input.protocolId &&
        rows[0].correlationId === input.correlationId
      );
    },
    async createPricingPlanDraft(input, command) {
      return retry(
        () =>
          database.transaction(async (tx) => {
            const previous = await replay(tx, command, (id) =>
              replayPricingSummary(tx, id)
            );
            if (previous.handled) {
              return previous.conflict
                ? { kind: 'conflict' }
                : {
                    kind: 'ok',
                    value: previous.value!,
                    created: false,
                    replayed: true
                  };
            }
            const parent = await lockedResource(tx, input.resourceId);
            if (!parent) return { kind: 'not-found' };
            if (
              parent.state !== 'active' ||
              parent.defaultCurrency !== input.currency
            ) {
              return { kind: 'conflict' };
            }
            const id = boundedId(command.idFactory);
            if (await lockedPricingPlan(tx, id)) return { kind: 'conflict' };
            await tx.insert(bookingPricingPlans).values({
              id,
              resourceId: input.resourceId,
              label: input.label,
              currency: input.currency,
              state: 'draft',
              lockVersion: 1,
              createdAt: command.now,
              updatedAt: command.now
            });
            const createdRow = await lockedPricingPlan(tx, id);
            if (!createdRow) throw new Error('pricing plan insertion failed');
            const created = pricingPlanSummary(createdRow);
            await writeReceipt(
              tx,
              command,
              'booking_pricing_plan',
              id,
              'created'
            );
            await audit(
              tx,
              command,
              'booking.pricing-plan.create-draft',
              'booking_pricing_plan',
              id,
              'created',
              created.version
            );
            return {
              kind: 'ok',
              value: created,
              created: true,
              replayed: false
            };
          }),
        commandRetry
      );
    },
    async replacePricingPlanRules(planId, rules, expectedVersion, command) {
      return retry(
        () =>
          database.transaction(async (tx) => {
            const previous = await replay(tx, command, (id) =>
              replayPricingDetail(tx, id)
            );
            if (previous.handled) {
              return previous.conflict
                ? { kind: 'conflict' }
                : {
                    kind: 'ok',
                    value: previous.value!,
                    created: false,
                    replayed: true
                  };
            }
            const observed = await tx
              .select()
              .from(bookingPricingPlans)
              .where(eq(bookingPricingPlans.id, planId))
              .limit(1);
            if (!observed[0]) return { kind: 'not-found' };
            const parent = await lockedResource(tx, observed[0].resourceId);
            if (!parent) return { kind: 'not-found' };
            const current = await lockedPricingPlan(tx, planId);
            if (!current) return { kind: 'not-found' };
            if (parent.state !== 'active' || current.state !== 'draft')
              return { kind: 'conflict' };
            if (current.lockVersion !== expectedVersion)
              return { kind: 'changed' };
            await lockedPricingRules(tx, planId);
            await tx
              .delete(bookingPricingRules)
              .where(eq(bookingPricingRules.planId, planId));
            for (const rule of rules) {
              await tx
                .insert(bookingPricingRules)
                .values(
                  pricingRuleValues(
                    boundedId(command.idFactory),
                    planId,
                    rule,
                    command.now
                  )
                );
            }
            await tx
              .update(bookingPricingPlans)
              .set({
                lockVersion: current.lockVersion + 1,
                updatedAt: command.now
              })
              .where(eq(bookingPricingPlans.id, planId));
            const updatedRow = await lockedPricingPlan(tx, planId);
            if (!updatedRow)
              throw new Error('pricing plan rule replacement failed');
            const updated = await loadPricingDetail(tx, updatedRow);
            await writeReceipt(
              tx,
              command,
              'booking_pricing_plan',
              planId,
              'updated'
            );
            await audit(
              tx,
              command,
              'booking.pricing-plan.replace-rules',
              'booking_pricing_plan',
              planId,
              'updated',
              updated.version
            );
            return {
              kind: 'ok',
              value: updated,
              created: false,
              replayed: false
            };
          }),
        commandRetry
      );
    },
    previewPricingPlan: reads.previewPricingPlan,
    async publishPricingPlan(planId, expectedVersion, command) {
      return retry(
        () =>
          database.transaction(async (tx) => {
            const previous = await replay(tx, command, (id) =>
              replayPricingSummary(tx, id)
            );
            if (previous.handled) {
              return previous.conflict
                ? { kind: 'conflict' }
                : {
                    kind: 'ok',
                    value: previous.value!,
                    created: false,
                    replayed: true
                  };
            }
            const observed = await tx
              .select()
              .from(bookingPricingPlans)
              .where(eq(bookingPricingPlans.id, planId))
              .limit(1);
            if (!observed[0]) return { kind: 'not-found' };
            const parent = await lockedResource(tx, observed[0].resourceId);
            if (!parent) return { kind: 'not-found' };
            const plans = await lockedPricingPlansForResource(tx, parent.id);
            const current = plans.find((row) => row.id === planId);
            if (!current) return { kind: 'not-found' };
            if (current.state !== 'draft') return { kind: 'conflict' };
            if (
              parent.state !== 'active' ||
              current.currency !== parent.defaultCurrency
            )
              return { kind: 'conflict' };
            const ruleRows = await lockedPricingRules(tx, planId);
            const detail = pricingDetail(current, ruleRows);
            const validity: BookingPricingPublicationResult =
              validateBookingPricingPublication(detail);
            if (!validity.ok) return { kind: 'conflict' };
            if (current.lockVersion !== expectedVersion)
              return { kind: 'changed' };
            const prior = plans.find((row) => row.state === 'active');
            if (prior) {
              await tx
                .update(bookingPricingPlans)
                .set({
                  state: 'retired',
                  activeResourceId: null,
                  retiredAt: command.now,
                  lockVersion: prior.lockVersion + 1,
                  updatedAt: command.now
                })
                .where(eq(bookingPricingPlans.id, prior.id));
              await audit(
                tx,
                command,
                'booking.pricing-plan.retire',
                'booking_pricing_plan',
                prior.id,
                'replaced',
                prior.lockVersion + 1,
                { replacementPlanId: planId }
              );
            }
            await tx
              .update(bookingPricingPlans)
              .set({
                state: 'active',
                activeResourceId: parent.id,
                publishedAt: command.now,
                retiredAt: null,
                lockVersion: current.lockVersion + 1,
                updatedAt: command.now
              })
              .where(eq(bookingPricingPlans.id, current.id));
            const publishedRow = await lockedPricingPlan(tx, current.id);
            if (!publishedRow)
              throw new Error('pricing plan publication failed');
            const published = pricingPlanSummary(publishedRow);
            await writeReceipt(
              tx,
              command,
              'booking_pricing_plan',
              planId,
              'updated'
            );
            await audit(
              tx,
              command,
              'booking.pricing-plan.publish',
              'booking_pricing_plan',
              planId,
              'updated',
              published.version,
              prior ? { retiredPlanId: prior.id } : {}
            );
            return {
              kind: 'ok',
              value: published,
              created: false,
              replayed: false
            };
          }),
        commandRetry
      );
    },
    async retirePricingPlan(planId, expectedVersion, command) {
      return retry(
        () =>
          database.transaction(async (tx) => {
            const previous = await replay(tx, command, (id) =>
              replayPricingSummary(tx, id)
            );
            if (previous.handled) {
              return previous.conflict
                ? { kind: 'conflict' }
                : {
                    kind: 'ok',
                    value: previous.value!,
                    created: false,
                    replayed: true
                  };
            }
            const observed = await tx
              .select()
              .from(bookingPricingPlans)
              .where(eq(bookingPricingPlans.id, planId))
              .limit(1);
            if (!observed[0]) return { kind: 'not-found' };
            const parent = await lockedResource(tx, observed[0].resourceId);
            if (!parent) return { kind: 'not-found' };
            const plans = await lockedPricingPlansForResource(tx, parent.id);
            const current = plans.find((row) => row.id === planId);
            if (!current) return { kind: 'not-found' };
            if (current.state !== 'active') return { kind: 'conflict' };
            if (current.lockVersion !== expectedVersion)
              return { kind: 'changed' };
            await tx
              .update(bookingPricingPlans)
              .set({
                state: 'retired',
                activeResourceId: null,
                retiredAt: command.now,
                lockVersion: current.lockVersion + 1,
                updatedAt: command.now
              })
              .where(eq(bookingPricingPlans.id, planId));
            const retiredRow = await lockedPricingPlan(tx, planId);
            if (!retiredRow) throw new Error('pricing plan retirement failed');
            const retired = pricingPlanSummary(retiredRow);
            await writeReceipt(
              tx,
              command,
              'booking_pricing_plan',
              planId,
              'updated'
            );
            await audit(
              tx,
              command,
              'booking.pricing-plan.retire',
              'booking_pricing_plan',
              planId,
              'updated',
              retired.version
            );
            return {
              kind: 'ok',
              value: retired,
              created: false,
              replayed: false
            };
          }),
        commandRetry
      );
    },
    async createReservationPolicyDraft(resourceId, input, command) {
      return retry(
        () =>
          database.transaction(async (tx) => {
            const previous = await replay(tx, command, (id) =>
              replayReservationPolicySummary(tx, id)
            );
            if (previous.handled) {
              return previous.conflict
                ? { kind: 'conflict' }
                : {
                    kind: 'ok',
                    value: previous.value!,
                    created: false,
                    replayed: true
                  };
            }
            const parent = await lockedResource(tx, resourceId);
            if (!parent) return { kind: 'not-found' };
            if (parent.state !== 'active') return { kind: 'conflict' };
            const id = boundedId(command.idFactory);
            if (await lockedReservationPolicy(tx, id))
              return { kind: 'conflict' };
            const snapshot = reservationPolicySnapshot(
              id,
              resourceId,
              1,
              input
            );
            const serialized =
              serializeBookingReservationPolicySnapshot(snapshot);
            await tx.insert(bookingReservationPolicies).values({
              id,
              resourceId,
              label: input.label,
              state: 'draft',
              activeResourceId: null,
              policyVersion: 1,
              snapshotVersion: snapshot.snapshotVersion,
              snapshotHash: serialized.hash,
              snapshot: JSON.parse(serialized.json) as unknown,
              lockVersion: 1,
              createdAt: command.now,
              updatedAt: command.now,
              publishedAt: null,
              retiredAt: null
            });
            const createdRow = await lockedReservationPolicy(tx, id);
            if (!createdRow)
              throw new Error('reservation policy insertion failed');
            const created = reservationPolicySummary(createdRow);
            await writeReceipt(
              tx,
              command,
              'booking_reservation_policy',
              id,
              'created'
            );
            await audit(
              tx,
              command,
              'booking.reservation-policy.create-draft',
              'booking_reservation_policy',
              id,
              'created',
              created.version
            );
            return {
              kind: 'ok',
              value: created,
              created: true,
              replayed: false
            };
          }),
        commandRetry
      );
    },
    async replaceReservationPolicy(
      policyId,
      input,
      expectedLockVersion,
      command
    ) {
      return retry(
        () =>
          database.transaction(async (tx) => {
            const previous = await replay(tx, command, (id) =>
              replayReservationPolicyDetail(tx, id)
            );
            if (previous.handled) {
              return previous.conflict
                ? { kind: 'conflict' }
                : {
                    kind: 'ok',
                    value: previous.value!,
                    created: false,
                    replayed: true
                  };
            }
            const observed = await tx
              .select()
              .from(bookingReservationPolicies)
              .where(eq(bookingReservationPolicies.id, policyId))
              .limit(1);
            if (!observed[0]) return { kind: 'not-found' };
            const parent = await lockedResource(tx, observed[0].resourceId);
            if (!parent) return { kind: 'not-found' };
            const current = await lockedReservationPolicy(tx, policyId);
            if (!current) return { kind: 'not-found' };
            if (parent.state !== 'active' || current.state !== 'draft')
              return { kind: 'conflict' };
            if (current.lockVersion !== expectedLockVersion)
              return { kind: 'changed' };
            const version = current.policyVersion + 1;
            const snapshot = reservationPolicySnapshot(
              policyId,
              current.resourceId,
              version,
              input
            );
            const serialized =
              serializeBookingReservationPolicySnapshot(snapshot);
            await tx
              .update(bookingReservationPolicies)
              .set({
                label: input.label,
                snapshotVersion: snapshot.snapshotVersion,
                snapshotHash: serialized.hash,
                snapshot: JSON.parse(serialized.json) as unknown,
                policyVersion: version,
                lockVersion: current.lockVersion + 1,
                updatedAt: command.now
              })
              .where(eq(bookingReservationPolicies.id, policyId));
            const updatedRow = await lockedReservationPolicy(tx, policyId);
            if (!updatedRow)
              throw new Error('reservation policy replacement failed');
            const updated = reservationPolicyDetail(updatedRow);
            await writeReceipt(
              tx,
              command,
              'booking_reservation_policy',
              policyId,
              'updated'
            );
            await audit(
              tx,
              command,
              'booking.reservation-policy.replace',
              'booking_reservation_policy',
              policyId,
              'updated',
              updated.version
            );
            return {
              kind: 'ok',
              value: updated,
              created: false,
              replayed: false
            };
          }),
        commandRetry
      );
    },
    async publishReservationPolicy(policyId, expectedLockVersion, command) {
      return retry(
        () =>
          database.transaction(async (tx) => {
            const previous = await replay(tx, command, (id) =>
              replayReservationPolicySummary(tx, id)
            );
            if (previous.handled) {
              return previous.conflict
                ? { kind: 'conflict' }
                : {
                    kind: 'ok',
                    value: previous.value!,
                    created: false,
                    replayed: true
                  };
            }
            const observed = await tx
              .select()
              .from(bookingReservationPolicies)
              .where(eq(bookingReservationPolicies.id, policyId))
              .limit(1);
            if (!observed[0]) return { kind: 'not-found' };
            const parent = await lockedResource(tx, observed[0].resourceId);
            if (!parent) return { kind: 'not-found' };
            const policies = await lockedReservationPoliciesForResource(
              tx,
              parent.id
            );
            const current = policies.find((row) => row.id === policyId);
            if (!current) return { kind: 'not-found' };
            if (parent.state !== 'active' || current.state !== 'draft')
              return { kind: 'conflict' };
            if (current.lockVersion !== expectedLockVersion)
              return { kind: 'changed' };
            // Re-validate the complete draft before making it current.
            reservationPolicyDetail(current);
            const prior = policies.find((row) => row.state === 'active');
            if (prior) {
              await tx
                .update(bookingReservationPolicies)
                .set({
                  state: 'retired',
                  activeResourceId: null,
                  retiredAt: command.now,
                  lockVersion: prior.lockVersion + 1,
                  updatedAt: command.now
                })
                .where(eq(bookingReservationPolicies.id, prior.id));
              await audit(
                tx,
                command,
                'booking.reservation-policy.retire',
                'booking_reservation_policy',
                prior.id,
                'replaced',
                prior.lockVersion + 1,
                { replacementPolicyId: policyId }
              );
            }
            await tx
              .update(bookingReservationPolicies)
              .set({
                state: 'active',
                activeResourceId: parent.id,
                publishedAt: command.now,
                retiredAt: null,
                lockVersion: current.lockVersion + 1,
                updatedAt: command.now
              })
              .where(eq(bookingReservationPolicies.id, current.id));
            const publishedRow = await lockedReservationPolicy(tx, policyId);
            if (!publishedRow)
              throw new Error('reservation policy publication failed');
            const published = reservationPolicySummary(publishedRow);
            await writeReceipt(
              tx,
              command,
              'booking_reservation_policy',
              policyId,
              'updated'
            );
            await audit(
              tx,
              command,
              'booking.reservation-policy.publish',
              'booking_reservation_policy',
              policyId,
              'updated',
              published.version,
              prior ? { retiredPolicyId: prior.id } : {}
            );
            return {
              kind: 'ok',
              value: published,
              created: false,
              replayed: false
            };
          }),
        commandRetry
      );
    },
    async retireReservationPolicy(policyId, expectedLockVersion, command) {
      return retry(
        () =>
          database.transaction(async (tx) => {
            const previous = await replay(tx, command, (id) =>
              replayReservationPolicySummary(tx, id)
            );
            if (previous.handled) {
              return previous.conflict
                ? { kind: 'conflict' }
                : {
                    kind: 'ok',
                    value: previous.value!,
                    created: false,
                    replayed: true
                  };
            }
            const observed = await tx
              .select()
              .from(bookingReservationPolicies)
              .where(eq(bookingReservationPolicies.id, policyId))
              .limit(1);
            if (!observed[0]) return { kind: 'not-found' };
            const parent = await lockedResource(tx, observed[0].resourceId);
            if (!parent) return { kind: 'not-found' };
            const current = await lockedReservationPolicy(tx, policyId);
            if (!current) return { kind: 'not-found' };
            if (current.state !== 'active') return { kind: 'conflict' };
            if (current.lockVersion !== expectedLockVersion)
              return { kind: 'changed' };
            await tx
              .update(bookingReservationPolicies)
              .set({
                state: 'retired',
                activeResourceId: null,
                retiredAt: command.now,
                lockVersion: current.lockVersion + 1,
                updatedAt: command.now
              })
              .where(eq(bookingReservationPolicies.id, policyId));
            const retiredRow = await lockedReservationPolicy(tx, policyId);
            if (!retiredRow)
              throw new Error('reservation policy retirement failed');
            const retired = reservationPolicySummary(retiredRow);
            await writeReceipt(
              tx,
              command,
              'booking_reservation_policy',
              policyId,
              'updated'
            );
            await audit(
              tx,
              command,
              'booking.reservation-policy.retire',
              'booking_reservation_policy',
              policyId,
              'updated',
              retired.version
            );
            return {
              kind: 'ok',
              value: retired,
              created: false,
              replayed: false
            };
          }),
        commandRetry
      );
    },
    async createResource(input, command) {
      return retry(
        () =>
          database.transaction(async (tx) => {
            const previous = await replay(tx, command, (id) =>
              loadResource(tx, id)
            );
            if (previous.handled) {
              return previous.conflict
                ? { kind: 'conflict' }
                : ({
                    kind: 'ok',
                    value: previous.value!,
                    created: false,
                    replayed: true
                  } satisfies BookingMutation<BookingResourceSummary>);
            }

            const id = boundedId(command.idFactory);
            const byId = await lockedResource(tx, id);
            const byCode = (
              await tx
                .select()
                .from(bookingResources)
                .where(eq(bookingResources.code, input.code))
                .limit(1)
                .for('update')
            )[0];
            if (byId || byCode) {
              const existing = byId ?? byCode!;
              if (
                existing.createRequestId === command.requestId &&
                existing.createRequestHash === command.requestHash
              ) {
                return {
                  kind: 'ok',
                  value: resource(existing),
                  created: false,
                  replayed: true
                };
              }
              return { kind: 'conflict' };
            }

            await tx.insert(bookingResources).values({
              id,
              code: input.code,
              label: input.label,
              timezone: input.timezone,
              defaultCurrency: input.currency,
              state: 'active',
              createRequestId: command.requestId,
              createRequestHash: command.requestHash,
              lockVersion: 1,
              createdAt: command.now,
              updatedAt: command.now
            });
            const created = await loadResource(tx, id);
            if (!created) {
              throw new Error('resource insertion failed');
            }
            await writeReceipt(tx, command, 'booking_resource', id, 'created');
            await audit(
              tx,
              command,
              'booking.resource.create',
              'booking_resource',
              id,
              'created',
              created.version
            );
            return {
              kind: 'ok',
              value: created,
              created: true,
              replayed: false
            };
          }),
        commandRetry
      );
    },
    async updateResource(id, input, expectedVersion, command) {
      return retry(
        () =>
          database.transaction(async (tx) => {
            const previous = await replay(tx, command, (entityId) =>
              loadResource(tx, entityId)
            );
            if (previous.handled) {
              return previous.conflict
                ? { kind: 'conflict' }
                : ({
                    kind: 'ok',
                    value: previous.value!,
                    created: false,
                    replayed: true
                  } satisfies BookingMutation<BookingResourceSummary>);
            }

            const current = await lockedResource(tx, id);
            if (!current) {
              return { kind: 'not-found' };
            }
            if (current.state !== 'active') return { kind: 'conflict' };
            if (
              current.defaultCurrency !== input.currency &&
              (await activePricingForResource(tx, id))
            ) {
              return { kind: 'conflict' };
            }
            const codeConflict = (
              await tx
                .select()
                .from(bookingResources)
                .where(eq(bookingResources.code, input.code))
                .limit(1)
                .for('update')
            )[0];
            if (codeConflict && codeConflict.id !== id) {
              return { kind: 'conflict' };
            }
            if (current.lockVersion !== expectedVersion)
              return { kind: 'changed' };

            await tx
              .update(bookingResources)
              .set({
                code: input.code,
                label: input.label,
                timezone: input.timezone,
                defaultCurrency: input.currency,
                lockVersion: current.lockVersion + 1,
                updatedAt: command.now
              })
              .where(eq(bookingResources.id, id));
            const updated = await loadResource(tx, id);
            if (!updated) {
              throw new Error('resource update failed');
            }
            await writeReceipt(tx, command, 'booking_resource', id, 'updated');
            await audit(
              tx,
              command,
              'booking.resource.update',
              'booking_resource',
              id,
              'updated',
              updated.version
            );
            return {
              kind: 'ok',
              value: updated,
              created: false,
              replayed: false
            };
          }),
        commandRetry
      );
    },
    async archiveResource(id, expectedVersion, command) {
      return retry(
        () =>
          database.transaction(async (tx) => {
            const previous = await replay(tx, command, (entityId) =>
              loadResource(tx, entityId)
            );
            if (previous.handled) {
              return previous.conflict
                ? { kind: 'conflict' }
                : ({
                    kind: 'ok',
                    value: previous.value!,
                    created: false,
                    replayed: true
                  } satisfies BookingMutation<BookingResourceSummary>);
            }

            const current = await lockedResource(tx, id);
            if (!current) {
              return { kind: 'not-found' };
            }
            if (current.state !== 'active') return { kind: 'conflict' };
            const databaseNow = await bookingDatabaseNow(tx);
            const active = await tx
              .select({ id: bookingAvailabilityBlocks.id })
              .from(bookingAvailabilityBlocks)
              .where(
                and(
                  eq(bookingAvailabilityBlocks.resourceId, id),
                  eq(bookingAvailabilityBlocks.state, 'active')
                )
              )
              .limit(1)
              .for('update');
            if (active[0]) {
              return { kind: 'conflict' };
            }
            const activeHold = await tx
              .select({ id: bookingHolds.id })
              .from(bookingHolds)
              .where(
                and(
                  eq(bookingHolds.resourceId, id),
                  eq(bookingHolds.state, 'active'),
                  gt(bookingHolds.expiresAt, databaseNow)
                )
              )
              .limit(1)
              .for('update');
            if (activeHold[0]) {
              return { kind: 'conflict' };
            }
            const blockingReservation = await tx
              .select({ id: bookingReservations.id })
              .from(bookingReservations)
              .where(
                and(
                  eq(bookingReservations.resourceId, id),
                  inArray(
                    bookingReservations.state,
                    BLOCKING_RESERVATION_STATES
                  )
                )
              )
              .limit(1)
              .for('update');
            if (blockingReservation[0]) {
              return { kind: 'conflict' };
            }
            if (await activePricingForResource(tx, id)) {
              return { kind: 'conflict' };
            }
            if (current.lockVersion !== expectedVersion)
              return { kind: 'changed' };

            await tx
              .update(bookingResources)
              .set({
                state: 'archived',
                lockVersion: current.lockVersion + 1,
                updatedAt: command.now
              })
              .where(eq(bookingResources.id, id));
            const archived = await loadResource(tx, id);
            if (!archived) {
              throw new Error('resource archive failed');
            }
            await writeReceipt(tx, command, 'booking_resource', id, 'archived');
            await audit(
              tx,
              command,
              'booking.resource.archive',
              'booking_resource',
              id,
              'archived',
              archived.version
            );
            return {
              kind: 'ok',
              value: archived,
              created: false,
              replayed: false
            };
          }),
        commandRetry
      );
    },
    async createBlock(input, command) {
      return retry(
        () =>
          database.transaction(async (tx) => {
            const previous = await replay(tx, command, (id) =>
              loadBlock(tx, id)
            );
            if (previous.handled) {
              return previous.conflict
                ? { kind: 'conflict' }
                : ({
                    kind: 'ok',
                    value: previous.value!,
                    created: false,
                    replayed: true
                  } satisfies BookingMutation<BookingAvailabilityBlockSummary>);
            }

            const parent = await lockedResource(tx, input.resourceId);
            if (!parent) {
              return { kind: 'not-found' };
            }
            if (parent.state !== 'active') {
              return { kind: 'conflict' };
            }
            const sameSource = (
              await tx
                .select()
                .from(bookingAvailabilityBlocks)
                .where(
                  and(
                    eq(bookingAvailabilityBlocks.resourceId, input.resourceId),
                    eq(bookingAvailabilityBlocks.sourceCode, input.sourceCode),
                    eq(bookingAvailabilityBlocks.sourceKey, input.sourceKey)
                  )
                )
                .limit(1)
                .for('update')
            )[0];
            if (sameSource) {
              if (
                sameSource.createRequestId === command.requestId &&
                sameSource.createRequestHash === command.requestHash
              ) {
                return {
                  kind: 'ok',
                  value: block(sameSource),
                  created: false,
                  replayed: true
                };
              }
              return { kind: 'conflict' };
            }

            const id = boundedId(command.idFactory);
            const existing = await lockedBlock(tx, id);
            if (existing) {
              return { kind: 'conflict' };
            }
            await tx.insert(bookingAvailabilityBlocks).values({
              id,
              resourceId: input.resourceId,
              origin: input.origin,
              sourceCode: input.sourceCode,
              sourceKey: input.sourceKey,
              startDate: input.startDate,
              endDate: input.endDate,
              state: 'active',
              createRequestId: command.requestId,
              createRequestHash: command.requestHash,
              lockVersion: 1,
              createdAt: command.now,
              updatedAt: command.now
            });
            const created = await loadBlock(tx, id);
            if (!created) {
              throw new Error('block insertion failed');
            }
            await writeReceipt(
              tx,
              command,
              'booking_availability_block',
              id,
              'created'
            );
            await audit(
              tx,
              command,
              'booking.availability-block.create',
              'booking_availability_block',
              id,
              'created',
              created.version
            );
            return {
              kind: 'ok',
              value: created,
              created: true,
              replayed: false
            };
          }),
        commandRetry
      );
    },
    async releaseBlock(resourceId, blockId, expectedVersion, command) {
      return retry(
        () =>
          database.transaction(async (tx) => {
            const previous = await replay(tx, command, (id) =>
              loadBlock(tx, id)
            );
            if (previous.handled) {
              return previous.conflict
                ? { kind: 'conflict' }
                : ({
                    kind: 'ok',
                    value: previous.value!,
                    created: false,
                    replayed: true
                  } satisfies BookingMutation<BookingAvailabilityBlockSummary>);
            }

            const parent = await lockedResource(tx, resourceId);
            if (!parent) {
              return { kind: 'not-found' };
            }
            const current = await lockedBlock(tx, blockId);
            if (!current || current.resourceId !== resourceId) {
              return { kind: 'not-found' };
            }
            if (current.state !== 'active') return { kind: 'conflict' };
            if (current.lockVersion !== expectedVersion)
              return { kind: 'changed' };

            await tx
              .update(bookingAvailabilityBlocks)
              .set({
                state: 'released',
                releaseRequestId: command.requestId,
                releaseRequestHash: command.requestHash,
                releasedAt: command.now,
                lockVersion: current.lockVersion + 1,
                updatedAt: command.now
              })
              .where(eq(bookingAvailabilityBlocks.id, blockId));
            const released = await loadBlock(tx, blockId);
            if (!released) {
              throw new Error('block release failed');
            }
            await writeReceipt(
              tx,
              command,
              'booking_availability_block',
              blockId,
              'released'
            );
            await audit(
              tx,
              command,
              'booking.availability-block.release',
              'booking_availability_block',
              blockId,
              'released',
              released.version
            );
            return {
              kind: 'ok',
              value: released,
              created: false,
              replayed: false
            };
          }),
        commandRetry
      );
    }
  } satisfies BookingRepository;
}
