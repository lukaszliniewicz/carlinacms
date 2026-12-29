import { createHash, randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { privateDomainBounds } from '@carlinacms/domain-contracts';
import {
  validateDataSubjectIdentityResolution,
  validateDataSubjectRetentionRequestId,
  type DataSubjectActionEvidenceV2,
  type DataSubjectExportRecord,
  type DataSubjectExportResultV2,
  type DataSubjectIdentityResolution,
  type DataSubjectInspectionV2,
  type DataSubjectRetentionAuditReferenceV2,
  type DataSubjectRetentionExecutionContext,
  type DataSubjectRetentionParticipantAnonymizationRequestV2,
  type DataSubjectRetentionParticipantExportRequestV2,
  type RetentionBlockerCode,
  type RetentionCompletionOutcome
} from '@carlinacms/core/data-subject-retention';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import {
  bookingResources,
  bookingPartyLegalHoldStates,
  bookingCommunicationDispatches,
  bookingScheduledMailDispatches,
  bookingPaymentHolds,
  bookingPaymentReconciliationCases,
  bookingPaymentScheduleItems,
  bookingPaymentSchedules,
  bookingPaymentSettlementReceipts,
  bookingPrivacyActionBlockers,
  bookingPrivacyActions,
  bookingReservationAdjustments,
  bookingReservationGuestSnapshots,
  bookingReservationIntakes,
  bookingReservationLegalReceiptSnapshots,
  bookingReservations,
  bookingReservationRetainedLegalEvidence,
  bookingReservationSpecialWishes
} from './db-schema';
import { durableOutboxJobs } from '@carlinacms/sveltekit/server/db/schema/core';
import {
  terminalizeAndRedactDurableWorkInTransaction,
  type DurableOutboxJob
} from '@carlinacms/sveltekit/server/durable-work';
import type { BookingDatabase } from './database';
import { retryBookingTransaction } from './repository';
import {
  canonicalizeBookingPrivacyRequest,
  isSafeBookingPaymentPrivacyExport,
  type BookingPrivacyActionOperation,
  type BookingPrivacyActionRecord,
  type BookingPrivacyHashProvider,
  type BookingPrivacyOperation,
  type BookingPrivacyRepository,
  type BookingPrivacyRepositoryOptions,
  type BookingPrivacyRequest
} from './privacy-contracts';
import type { BookingClock } from './contracts';
import {
  rehydrateBookingPaymentSchedule,
  type BookingPaymentScheduleDue,
  type BookingPaymentScheduleSnapshot
} from './payment-schedule';

type BookingTransaction = Parameters<
  Parameters<BookingDatabase['transaction']>[0]
>[0];
type PrivacyActionRow = typeof bookingPrivacyActions.$inferSelect;
const MAX_TEXT = privateDomainBounds.exportJsonStringCharacters;
const SHA256 = /^[a-f0-9]{64}$/u;
// eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
const CONTROL = /[\u0000-\u001f\u007f]/u;
const LEGAL_HOLD_REASON = /^[a-z][a-z0-9-]*$/u;

class BookingPrivacyConflict extends Error {}
class BookingPrivacyExportBoundExceeded extends Error {}
class BookingPrivacyExportRecordLimitExceeded extends Error {}

function opaque(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    value.trim() === value &&
    !CONTROL.test(value)
  );
}

function sha256(value: unknown): value is string {
  return typeof value === 'string' && SHA256.test(value);
}

function currentDate(clock: BookingClock): Date {
  const value = clock.now();
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new Error('Booking privacy clock is invalid.');
  }
  return value;
}

function familyIds(identity: DataSubjectIdentityResolution): readonly string[] {
  return [...new Set(identity.memberSubjectIds)].sort((left, right) =>
    left < right ? -1 : left > right ? 1 : 0
  );
}

function identityEvidence(identity: DataSubjectIdentityResolution) {
  return {
    canonicalSubjectId: identity.canonicalSubjectId,
    canonicalVersion: identity.canonicalVersion,
    familyCommitment: identity.familyCommitment,
    correlationId: identity.correlationId
  } as const;
}

function inspection(
  identity: DataSubjectIdentityResolution,
  values: Omit<
    DataSubjectInspectionV2,
    | 'participantId'
    | 'canonicalSubjectId'
    | 'canonicalVersion'
    | 'familyCommitment'
    | 'correlationId'
  >
): DataSubjectInspectionV2 {
  return Object.freeze({
    participantId: 'booking',
    ...identityEvidence(identity),
    ...values,
    blockerCodes: Object.freeze([...values.blockerCodes])
  });
}

function actionEvidence(
  identity: DataSubjectIdentityResolution,
  requestId: string,
  operation: BookingPrivacyActionOperation,
  outcome: RetentionCompletionOutcome,
  blockerCodes: readonly RetentionBlockerCode[]
): DataSubjectActionEvidenceV2 {
  return Object.freeze({
    participantId: 'booking',
    requestId,
    operation,
    ...identityEvidence(identity),
    completed: outcome === 'completed',
    outcome,
    subjectVersion: identity.canonicalVersion,
    blockerCodes: Object.freeze([...blockerCodes])
  });
}

function exportResult(
  identity: DataSubjectIdentityResolution,
  requestId: string,
  outcome: RetentionCompletionOutcome,
  blockerCodes: readonly RetentionBlockerCode[],
  records: readonly DataSubjectExportRecord[] = [],
  truncated = false
): DataSubjectExportResultV2 {
  return Object.freeze({
    participantId: 'booking',
    requestId,
    ...identityEvidence(identity),
    records: Object.freeze([...records]),
    truncated,
    completed: outcome === 'completed',
    outcome,
    blockerCodes: Object.freeze([...blockerCodes])
  });
}

function text(value: unknown): string {
  if (typeof value !== 'string' || value.length > MAX_TEXT) {
    throw new BookingPrivacyExportBoundExceeded();
  }
  return value;
}

function dateText(value: Date): string {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new BookingPrivacyExportBoundExceeded();
  }
  return value.toISOString();
}

type JsonField = string | number | boolean | null;

function fields(entries: readonly [string, JsonField | undefined][]): {
  readonly [key: string]: JsonField;
} {
  const output: Record<string, JsonField> = Object.create(null) as Record<
    string,
    JsonField
  >;
  for (const [key, value] of entries)
    if (value !== undefined) output[key] = value;
  return Object.freeze(output);
}

const COMMUNICATION_EXPORT_CHUNK_CHARACTERS =
  privateDomainBounds.exportJsonStringCharacters;

/**
 * Split at the export wire bound without cutting a UTF-16 surrogate pair. The
 * resulting records are explicitly indexed/count-tagged and therefore
 * reassemble byte-for-byte to the original JavaScript string.
 */
export function chunkBookingCommunicationExportText(
  value: unknown
): readonly string[] {
  if (typeof value !== 'string') throw new BookingPrivacyExportBoundExceeded();
  if (value.length === 0) return Object.freeze(['']);
  const chunks: string[] = [];
  for (let start = 0; start < value.length;) {
    let end = Math.min(
      value.length,
      start + COMMUNICATION_EXPORT_CHUNK_CHARACTERS
    );
    if (
      end < value.length &&
      /[\uD800-\uDBFF]/u.test(value.charAt(end - 1)) &&
      /[\uDC00-\uDFFF]/u.test(value.charAt(end))
    ) {
      end -= 1;
    }
    if (end <= start) throw new BookingPrivacyExportBoundExceeded();
    chunks.push(value.slice(start, end));
    start = end;
  }
  return Object.freeze(chunks);
}

function communicationChunkRecords(
  dispatchId: string,
  field: 'recipient' | 'renderedSubject' | 'renderedText',
  value: string | null
): readonly DataSubjectExportRecord[] {
  if (value === null) return Object.freeze([]);
  const chunks = chunkBookingCommunicationExportText(value);
  return Object.freeze(
    chunks.map((content, index) =>
      Object.freeze({
        recordType: 'booking.communication-dispatch-field-chunk',
        recordId: text(`${dispatchId}:${field}:${index + 1}`),
        fields: fields([
          ['dispatchId', text(dispatchId)],
          ['field', field],
          ['chunkIndex', index + 1],
          ['chunkCount', chunks.length],
          ['content', content]
        ])
      })
    )
  );
}

type BookingCommunicationExportDispatch = Omit<
  Pick<
    typeof bookingCommunicationDispatches.$inferSelect,
    | 'id'
    | 'reservationId'
    | 'partyId'
    | 'topic'
    | 'recipientKind'
    | 'recipient'
    | 'locale'
    | 'templateId'
    | 'templateVersion'
    | 'templateHash'
    | 'renderedSubject'
    | 'renderedText'
    | 'renderedHash'
    | 'messageId'
    | 'deduplicationKey'
    | 'correlationId'
    | 'outboxJobId'
    | 'dispatchState'
    | 'acceptedAt'
    | 'providerMessageReference'
    | 'crmRecordedAt'
    | 'privacyState'
    | 'privacyVersion'
    | 'retentionExpiresAt'
    | 'payloadRedactedAt'
  >,
  'reservationId'
> & { readonly reservationId: string | null };

function communicationDispatchExportRecords(
  dispatch: BookingCommunicationExportDispatch,
  job: DurableOutboxJob,
  additionalFields: readonly [string, JsonField | undefined][] = []
): readonly DataSubjectExportRecord[] {
  return Object.freeze([
    Object.freeze({
      recordType: 'booking.communication-dispatch',
      recordId: text(dispatch.id),
      fields: fields([
        [
          'reservationId',
          dispatch.reservationId === null
            ? undefined
            : text(dispatch.reservationId)
        ],
        ...additionalFields,
        [
          'partyId',
          dispatch.partyId === null ? undefined : text(dispatch.partyId)
        ],
        ['topic', text(dispatch.topic)],
        ['recipientKind', text(dispatch.recipientKind)],
        ['locale', text(dispatch.locale)],
        ['templateId', text(dispatch.templateId)],
        ['templateVersion', dispatch.templateVersion],
        ['templateHash', text(dispatch.templateHash)],
        [
          'renderedHash',
          dispatch.renderedHash === null
            ? undefined
            : text(dispatch.renderedHash)
        ],
        ['messageId', text(dispatch.messageId)],
        ['deduplicationKey', text(dispatch.deduplicationKey)],
        ['correlationId', text(dispatch.correlationId)],
        ['dispatchState', text(dispatch.dispatchState)],
        [
          'acceptedAt',
          dispatch.acceptedAt === null
            ? undefined
            : dateText(dispatch.acceptedAt)
        ],
        [
          'providerMessageReference',
          dispatch.providerMessageReference === null
            ? undefined
            : text(dispatch.providerMessageReference)
        ],
        [
          'crmRecordedAt',
          dispatch.crmRecordedAt === null
            ? undefined
            : dateText(dispatch.crmRecordedAt)
        ],
        ['privacyState', text(dispatch.privacyState)],
        ['privacyVersion', dispatch.privacyVersion],
        ['retentionExpiresAt', dateText(dispatch.retentionExpiresAt)],
        [
          'payloadRedactedAt',
          dispatch.payloadRedactedAt === null
            ? undefined
            : dateText(dispatch.payloadRedactedAt)
        ],
        ['outboxJobId', text(job.id)],
        ['outboxStatus', text(job.status)],
        ['outboxAttempts', job.attempts],
        ['outboxMaxAttempts', job.maxAttempts],
        ['outboxAvailableAt', dateText(job.availableAt)],
        ['outboxRetentionExpiresAt', dateText(job.retentionExpiresAt)],
        ['outboxPayloadHash', text(job.payloadHash)],
        [
          'outboxPayloadRedactedAt',
          job.payloadRedactedAt === null
            ? undefined
            : dateText(job.payloadRedactedAt)
        ],
        [
          'outboxCompletedAt',
          job.completedAt === null ? undefined : dateText(job.completedAt)
        ],
        [
          'outboxDeadLetteredAt',
          job.deadLetteredAt === null ? undefined : dateText(job.deadLetteredAt)
        ]
      ])
    }),
    ...communicationChunkRecords(dispatch.id, 'recipient', dispatch.recipient),
    ...communicationChunkRecords(
      dispatch.id,
      'renderedSubject',
      dispatch.renderedSubject
    ),
    ...communicationChunkRecords(
      dispatch.id,
      'renderedText',
      dispatch.renderedText
    )
  ]);
}

function actionRecord(row: PrivacyActionRow): BookingPrivacyActionRecord {
  return Object.freeze({
    id: row.id,
    requestId: row.requestId,
    requestHash: row.requestHash,
    operation: row.operation as BookingPrivacyOperation,
    outcome: row.outcome as RetentionCompletionOutcome,
    familyCommitment: row.familyCommitment,
    canonicalVersion: row.canonicalVersion,
    actorId: row.actorId,
    auditCorrelationId: row.auditCorrelationId,
    retainEvidence: row.retainEvidence,
    createdAt: row.createdAt,
    completedAt: row.completedAt
  });
}

async function readAction(
  tx: BookingTransaction,
  requestId: string
): Promise<BookingPrivacyActionRecord | undefined> {
  const rows = await tx
    .select()
    .from(bookingPrivacyActions)
    .where(eq(bookingPrivacyActions.requestId, requestId))
    .limit(1)
    .for('update');
  return rows[0] ? actionRecord(rows[0]) : undefined;
}

async function readActionBlockers(
  tx: BookingTransaction,
  actionId: string
): Promise<readonly RetentionBlockerCode[]> {
  const rows = await tx
    .select({ blockerCode: bookingPrivacyActionBlockers.blockerCode })
    .from(bookingPrivacyActionBlockers)
    .where(eq(bookingPrivacyActionBlockers.actionId, actionId))
    .orderBy(asc(bookingPrivacyActionBlockers.blockerCode));
  return Object.freeze(
    rows.map((row) => row.blockerCode as RetentionBlockerCode)
  );
}

function matchesAction(
  action: BookingPrivacyActionRecord,
  operation: BookingPrivacyOperation,
  requestHash: string,
  identity: DataSubjectIdentityResolution,
  audit: DataSubjectRetentionAuditReferenceV2,
  retainEvidence: boolean | null
): boolean {
  return (
    action.operation === operation &&
    action.requestHash === requestHash &&
    action.familyCommitment === identity.familyCommitment &&
    action.canonicalVersion === identity.canonicalVersion &&
    action.actorId === audit.actorId &&
    action.auditCorrelationId === audit.auditCorrelationId &&
    action.retainEvidence === retainEvidence
  );
}

async function insertAction(
  tx: BookingTransaction,
  input: {
    readonly id: string;
    readonly requestId: string;
    readonly requestHash: string;
    readonly operation: BookingPrivacyOperation;
    readonly outcome: RetentionCompletionOutcome;
    readonly identity: DataSubjectIdentityResolution;
    readonly audit: DataSubjectRetentionAuditReferenceV2;
    readonly retainEvidence: boolean | null;
    readonly blockers?: readonly RetentionBlockerCode[];
    readonly now: Date;
  }
): Promise<void> {
  await tx.insert(bookingPrivacyActions).values({
    id: input.id,
    requestId: input.requestId,
    requestHash: input.requestHash,
    operation: input.operation,
    outcome: input.outcome,
    familyCommitment: input.identity.familyCommitment,
    canonicalVersion: input.identity.canonicalVersion,
    actorId: input.audit.actorId,
    auditCorrelationId: input.audit.auditCorrelationId,
    retainEvidence: input.retainEvidence,
    createdAt: input.now,
    completedAt: input.outcome === 'completed' ? input.now : null
  });
  if (input.blockers?.length) {
    await tx.insert(bookingPrivacyActionBlockers).values(
      input.blockers.map((blockerCode) => ({
        actionId: input.id,
        blockerCode,
        createdAt: input.now
      }))
    );
  }
}

/**
 * Complete a previously pending action in place. The action row is locked by
 * readAction, but the full immutable evidence is repeated in the predicate so
 * a stale or malformed row can never be promoted accidentally. Existing
 * blocker rows are retained as the action's retry history.
 */
async function completePendingAction(
  tx: BookingTransaction,
  action: BookingPrivacyActionRecord,
  operation: BookingPrivacyOperation,
  request: BookingPrivacyRequest,
  hash: string,
  audit: DataSubjectRetentionAuditReferenceV2,
  retainEvidence: boolean | null,
  now: Date
): Promise<void> {
  const retainEvidencePredicate =
    retainEvidence === null
      ? isNull(bookingPrivacyActions.retainEvidence)
      : eq(bookingPrivacyActions.retainEvidence, retainEvidence);
  const updated = await tx
    .update(bookingPrivacyActions)
    .set({
      outcome: 'completed',
      completedAt: now
    })
    .where(
      and(
        eq(bookingPrivacyActions.id, action.id),
        eq(bookingPrivacyActions.requestId, request.requestId),
        eq(bookingPrivacyActions.requestHash, hash),
        eq(bookingPrivacyActions.operation, operation),
        eq(
          bookingPrivacyActions.familyCommitment,
          request.identityResolution.familyCommitment
        ),
        eq(
          bookingPrivacyActions.canonicalVersion,
          request.identityResolution.canonicalVersion
        ),
        eq(bookingPrivacyActions.actorId, audit.actorId),
        eq(bookingPrivacyActions.auditCorrelationId, audit.auditCorrelationId),
        retainEvidencePredicate,
        eq(bookingPrivacyActions.outcome, 'pending'),
        isNull(bookingPrivacyActions.completedAt)
      )
    );
  if (affectedRowCount(updated) !== 1) throw new BookingPrivacyConflict();
}

function validAudit(audit: DataSubjectRetentionAuditReferenceV2): boolean {
  return (
    (audit?.surface === 'admin' || audit?.surface === 'worker') &&
    opaque(audit.actorId, privateDomainBounds.idCharacters) &&
    opaque(
      audit.auditCorrelationId,
      privateDomainBounds.correlationIdCharacters
    )
  );
}

function validExportBounds(
  request: DataSubjectRetentionParticipantExportRequestV2
): boolean {
  return (
    Number.isSafeInteger(request.maxRecords) &&
    request.maxRecords > 0 &&
    request.maxRecords <= privateDomainBounds.exportRecords &&
    Number.isSafeInteger(request.maxBytes) &&
    request.maxBytes > 0 &&
    request.maxBytes <= privateDomainBounds.exportMaxBytes
  );
}

function validatePrivacyRequest<T extends BookingPrivacyRequest>(
  request: T
): T {
  validateDataSubjectRetentionRequestId(request.requestId);
  const identity = validateDataSubjectIdentityResolution(
    request.identityResolution
  );
  return { ...request, identityResolution: identity };
}

function requestHash(
  provider: BookingPrivacyHashProvider,
  operation: BookingPrivacyOperation,
  request: BookingPrivacyRequest,
  audit: DataSubjectRetentionAuditReferenceV2,
  legalHoldReasonCode?: string
): string | null {
  try {
    const value = provider.hash(
      canonicalizeBookingPrivacyRequest(
        operation,
        request,
        audit,
        legalHoldReasonCode
      )
    );
    return sha256(value) ? value : null;
  } catch {
    return null;
  }
}

async function lockIntakes(tx: BookingTransaction, ids: readonly string[]) {
  return tx
    .select()
    .from(bookingReservationIntakes)
    .where(inArray(bookingReservationIntakes.partyId, ids))
    .orderBy(asc(bookingReservationIntakes.id))
    .for('update');
}

interface PrivacyIntakeReference {
  readonly id: string;
  readonly partyId: string | null;
  readonly resourceId: string;
}

interface LockedPrivacyResources {
  readonly intakeReferences: readonly PrivacyIntakeReference[];
  readonly resourceIds: ReadonlySet<string>;
}

async function lockResourcesForIdentity(
  tx: BookingTransaction,
  partyIds: readonly string[],
  intakeLimit?: number
): Promise<LockedPrivacyResources> {
  if (partyIds.length === 0) {
    return Object.freeze({
      intakeReferences: Object.freeze([]),
      resourceIds: new Set<string>()
    });
  }
  const query = tx
    .select({
      id: bookingReservationIntakes.id,
      partyId: bookingReservationIntakes.partyId,
      resourceId: bookingReservationIntakes.resourceId
    })
    .from(bookingReservationIntakes)
    .where(inArray(bookingReservationIntakes.partyId, partyIds))
    .orderBy(asc(bookingReservationIntakes.id));
  const references = await (intakeLimit === undefined
    ? query
    : query.limit(intakeLimit));
  const resourceIds = [
    ...new Set(references.map((row) => row.resourceId))
  ].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
  if (resourceIds.length === 0) {
    return Object.freeze({
      intakeReferences: Object.freeze(references),
      resourceIds: new Set<string>()
    });
  }
  const resources = await tx
    .select({ id: bookingResources.id })
    .from(bookingResources)
    .where(inArray(bookingResources.id, resourceIds))
    .orderBy(asc(bookingResources.id))
    .for('update');
  if (
    resources.length !== resourceIds.length ||
    resources.some((resource, index) => resource.id !== resourceIds[index])
  ) {
    throw new BookingPrivacyConflict();
  }
  return Object.freeze({
    intakeReferences: Object.freeze(references),
    resourceIds: new Set<string>(resourceIds)
  });
}

function requireLockedIntakeFamily(
  intakes: readonly PrivacyIntakeReference[],
  resources: LockedPrivacyResources
): void {
  if (
    intakes.length !== resources.intakeReferences.length ||
    intakes.some((intake, index) => {
      const reference = resources.intakeReferences[index];
      return (
        !reference ||
        intake.id !== reference.id ||
        intake.partyId !== reference.partyId ||
        intake.resourceId !== reference.resourceId ||
        !resources.resourceIds.has(intake.resourceId)
      );
    })
  ) {
    throw new BookingPrivacyConflict();
  }
}

async function inspectOnce(
  database: BookingDatabase,
  identity: DataSubjectIdentityResolution
): Promise<DataSubjectInspectionV2> {
  const ids = familyIds(identity);
  return database.transaction(async (tx) => {
    const lockedResources = await lockResourcesForIdentity(tx, ids);
    const intakes = await tx
      .select({
        id: bookingReservationIntakes.id,
        partyId: bookingReservationIntakes.partyId,
        resourceId: bookingReservationIntakes.resourceId,
        privacyState: bookingReservationIntakes.privacyState
      })
      .from(bookingReservationIntakes)
      .where(inArray(bookingReservationIntakes.partyId, ids))
      .orderBy(asc(bookingReservationIntakes.id))
      .for('update');
    requireLockedIntakeFamily(intakes, lockedResources);
    const intakeIds = intakes.map((row) => row.id);
    const payment = await lockBookingPayments(tx, intakeIds);
    const holds = await tx
      .select({
        partyId: bookingPartyLegalHoldStates.partyId,
        active: bookingPartyLegalHoldStates.active
      })
      .from(bookingPartyLegalHoldStates)
      .where(inArray(bookingPartyLegalHoldStates.partyId, ids))
      .orderBy(asc(bookingPartyLegalHoldStates.partyId))
      .for('update');
    const communications = await lockBookingCommunications(tx, ids, intakes);
    const communicationDispatches =
      privacyCommunicationDispatches(communications);
    if (
      intakes.some(
        (row) =>
          row.privacyState !== 'active' &&
          row.privacyState !== 'restricted' &&
          row.privacyState !== 'anonymized'
      ) ||
      communicationDispatches.some(
        (row) =>
          row.row.privacyState !== 'active' &&
          row.row.privacyState !== 'restricted' &&
          row.row.privacyState !== 'anonymized'
      )
    ) {
      throw new BookingPrivacyConflict();
    }
    if (!validPaymentRetentionEvidence(payment, intakeIds)) {
      throw new BookingPrivacyConflict();
    }
    return inspection(identity, {
      available: true,
      // The upstream resolver proves the identity. A Booking-free family is a
      // safe completed no-op, never a global subject-not-found result.
      subjectExists: true,
      subjectVersion: identity.canonicalVersion,
      restricted:
        intakes.some((row) => row.privacyState === 'restricted') ||
        communicationDispatches.some(
          (dispatch) => dispatch.row.privacyState === 'restricted'
        ),
      legalHold: holds.some((row) => Boolean(row.active)),
      blockerCodes: []
    });
  });
}

async function exportRows(
  tx: BookingTransaction,
  identity: DataSubjectIdentityResolution,
  request: DataSubjectRetentionParticipantExportRequestV2
): Promise<DataSubjectExportResultV2> {
  const ids = familyIds(identity);
  const lockedResources = await lockResourcesForIdentity(
    tx,
    ids,
    request.maxRecords + 1
  );
  const intakes = await tx
    .select({
      id: bookingReservationIntakes.id,
      partyId: bookingReservationIntakes.partyId,
      resourceId: bookingReservationIntakes.resourceId,
      holdId: bookingReservationIntakes.holdId,
      quoteId: bookingReservationIntakes.quoteId,
      quoteSnapshotHash: bookingReservationIntakes.quoteSnapshotHash,
      arrival: bookingReservationIntakes.arrival,
      departure: bookingReservationIntakes.departure,
      state: bookingReservationIntakes.state,
      privacyState: bookingReservationIntakes.privacyState,
      lockVersion: bookingReservationIntakes.lockVersion,
      preparedAt: bookingReservationIntakes.preparedAt,
      confirmedAt: bookingReservationIntakes.confirmedAt,
      anonymizedAt: bookingReservationIntakes.anonymizedAt
    })
    .from(bookingReservationIntakes)
    .where(inArray(bookingReservationIntakes.partyId, ids))
    .orderBy(asc(bookingReservationIntakes.id))
    .limit(request.maxRecords + 1)
    .for('update');
  const intakeIds = intakes.map((row) => row.id);
  requireLockedIntakeFamily(intakes, lockedResources);
  const reservations =
    intakeIds.length === 0
      ? []
      : await tx
          .select({
            id: bookingReservations.id,
            intakeId: bookingReservations.intakeId,
            resourceId: bookingReservations.resourceId,
            holdId: bookingReservations.holdId,
            quoteId: bookingReservations.quoteId,
            arrival: bookingReservations.arrival,
            departure: bookingReservations.departure,
            state: bookingReservations.state,
            confirmedAt: bookingReservations.confirmedAt,
            checkedInAt: bookingReservations.checkedInAt,
            completedAt: bookingReservations.completedAt,
            cancelledAt: bookingReservations.cancelledAt
          })
          .from(bookingReservations)
          .where(inArray(bookingReservations.intakeId, intakeIds))
          .orderBy(asc(bookingReservations.id))
          .limit(request.maxRecords + 1)
          .for('update');
  const guests =
    intakeIds.length === 0
      ? []
      : await tx
          .select({
            intakeId: bookingReservationGuestSnapshots.intakeId,
            preferredLocale: bookingReservationGuestSnapshots.preferredLocale,
            givenName: bookingReservationGuestSnapshots.givenName,
            familyName: bookingReservationGuestSnapshots.familyName,
            email: bookingReservationGuestSnapshots.email,
            phone: bookingReservationGuestSnapshots.phone,
            streetAddress: bookingReservationGuestSnapshots.streetAddress,
            postalCode: bookingReservationGuestSnapshots.postalCode,
            locality: bookingReservationGuestSnapshots.locality,
            region: bookingReservationGuestSnapshots.region,
            countryCode: bookingReservationGuestSnapshots.countryCode
          })
          .from(bookingReservationGuestSnapshots)
          .where(inArray(bookingReservationGuestSnapshots.intakeId, intakeIds))
          .orderBy(asc(bookingReservationGuestSnapshots.intakeId))
          .limit(request.maxRecords + 1)
          .for('update');
  const wishes =
    intakeIds.length === 0
      ? []
      : await tx
          .select({
            intakeId: bookingReservationSpecialWishes.intakeId,
            content: bookingReservationSpecialWishes.content
          })
          .from(bookingReservationSpecialWishes)
          .where(inArray(bookingReservationSpecialWishes.intakeId, intakeIds))
          .orderBy(asc(bookingReservationSpecialWishes.intakeId))
          .limit(request.maxRecords + 1)
          .for('update');
  const legal =
    intakeIds.length === 0
      ? []
      : await tx
          .select({
            intakeId: bookingReservationLegalReceiptSnapshots.intakeId,
            requirementCode:
              bookingReservationLegalReceiptSnapshots.requirementCode,
            documentCode: bookingReservationLegalReceiptSnapshots.documentCode,
            versionLabel: bookingReservationLegalReceiptSnapshots.versionLabel,
            locale: bookingReservationLegalReceiptSnapshots.locale,
            contentHash: bookingReservationLegalReceiptSnapshots.contentHash,
            kind: bookingReservationLegalReceiptSnapshots.kind,
            channel: bookingReservationLegalReceiptSnapshots.channel,
            occurredAt: bookingReservationLegalReceiptSnapshots.occurredAt,
            recordedAt: bookingReservationLegalReceiptSnapshots.recordedAt
          })
          .from(bookingReservationLegalReceiptSnapshots)
          .where(
            inArray(bookingReservationLegalReceiptSnapshots.intakeId, intakeIds)
          )
          .orderBy(
            asc(bookingReservationLegalReceiptSnapshots.intakeId),
            asc(bookingReservationLegalReceiptSnapshots.requirementCode)
          )
          .limit(request.maxRecords + 1)
          .for('update');
  const payment = await lockBookingPayments(tx, intakeIds);
  const adjustments =
    reservations.length === 0
      ? []
      : await tx
          .select()
          .from(bookingReservationAdjustments)
          .where(
            inArray(
              bookingReservationAdjustments.reservationId,
              reservations.map((row) => row.id)
            )
          )
          .orderBy(
            asc(bookingReservationAdjustments.reservationId),
            asc(bookingReservationAdjustments.sequence)
          )
          .limit(request.maxRecords + 1)
          .for('update');
  // Privacy enters with intake rows already locked, then takes payment hold ->
  // schedule -> item -> receipt -> case locks before the legal-hold, outbox,
  // and dispatch locks. It exports immutable dispatch/payment metadata, never
  // raw outbox or provider payloads, and cannot race a worker into a mixed view.
  await lockHolds(tx, ids);
  const communications = await lockBookingCommunications(
    tx,
    ids,
    intakes,
    request.maxRecords + 1
  );

  if (
    intakes.length > request.maxRecords ||
    reservations.length > request.maxRecords ||
    guests.length > request.maxRecords ||
    wishes.length > request.maxRecords ||
    legal.length > request.maxRecords ||
    adjustments.length > request.maxRecords ||
    payment.holds.length > request.maxRecords ||
    payment.schedules.length > request.maxRecords ||
    payment.items.length > request.maxRecords ||
    payment.receipts.length > request.maxRecords ||
    payment.cases.length > request.maxRecords ||
    communications.dispatches.length +
      communications.scheduledDispatches.length >
      request.maxRecords
  ) {
    return exportResult(
      identity,
      request.requestId,
      'pending',
      ['validation'],
      [],
      true
    );
  }

  try {
    const records: DataSubjectExportRecord[] = [];
    const recordLimit = Math.min(
      request.maxRecords,
      privateDomainBounds.exportRecords
    );
    const pushRecords = (
      ...items: readonly DataSubjectExportRecord[]
    ): void => {
      if (records.length + items.length > recordLimit) {
        throw new BookingPrivacyExportRecordLimitExceeded();
      }
      records.push(...items);
    };
    for (const row of intakes)
      pushRecords({
        recordType: 'booking.reservation-intake',
        recordId: text(row.id),
        fields: fields([
          ['resourceId', text(row.resourceId)],
          ['holdId', text(row.holdId)],
          ['quoteId', text(row.quoteId)],
          ['arrival', text(row.arrival)],
          ['departure', text(row.departure)],
          ['state', text(row.state)],
          ['privacyState', text(row.privacyState)],
          ['version', row.lockVersion],
          [
            'preparedAt',
            row.preparedAt === null ? undefined : dateText(row.preparedAt)
          ],
          [
            'confirmedAt',
            row.confirmedAt === null ? undefined : dateText(row.confirmedAt)
          ],
          [
            'anonymizedAt',
            row.anonymizedAt === null ? undefined : dateText(row.anonymizedAt)
          ]
        ])
      });
    for (const row of reservations)
      pushRecords({
        recordType: 'booking.reservation',
        recordId: text(row.id),
        fields: fields([
          ['intakeId', row.intakeId === null ? undefined : text(row.intakeId)],
          ['resourceId', text(row.resourceId)],
          ['holdId', text(row.holdId)],
          ['quoteId', text(row.quoteId)],
          ['arrival', text(row.arrival)],
          ['departure', text(row.departure)],
          ['state', text(row.state)],
          ['confirmedAt', dateText(row.confirmedAt)],
          [
            'checkedInAt',
            row.checkedInAt === null ? undefined : dateText(row.checkedInAt)
          ],
          [
            'completedAt',
            row.completedAt === null ? undefined : dateText(row.completedAt)
          ],
          [
            'cancelledAt',
            row.cancelledAt === null ? undefined : dateText(row.cancelledAt)
          ]
        ])
      });
    for (const row of adjustments)
      pushRecords({
        recordType: 'booking.price-adjustment',
        recordId: text(row.id),
        fields: fields([
          ['reservationId', text(row.reservationId)],
          ['sequence', row.sequence],
          ['kind', text(row.kind)],
          ['basisPoints', row.basisPoints ?? undefined],
          ['deltaMinor', row.deltaMinor],
          ['totalMinor', row.totalMinor],
          ['currency', text(row.currency)],
          ['adults', row.adults],
          ['children', row.children],
          ['pets', row.pets],
          // A note may span lines, which the export contract does not carry.
          ['reason', row.reason?.replace(/\s+/gu, ' ') || undefined],
          ['state', text(row.state)],
          ['refundMinor', row.refundMinor],
          ['refundState', text(row.refundState)],
          ['refundedMinor', row.refundedMinor],
          ['createdAt', dateText(row.createdAt)],
          [
            'appliedAt',
            row.appliedAt === null ? undefined : dateText(row.appliedAt)
          ]
        ])
      });
    for (const row of guests)
      pushRecords({
        recordType: 'booking.guest',
        recordId: text(row.intakeId),
        fields: fields([
          ['preferredLocale', text(row.preferredLocale)],
          ['givenName', text(row.givenName)],
          ['familyName', text(row.familyName)],
          ['email', text(row.email)],
          ['phone', text(row.phone)],
          ['streetAddress', text(row.streetAddress)],
          ['postalCode', text(row.postalCode)],
          ['locality', text(row.locality)],
          ['region', row.region === null ? undefined : text(row.region)],
          ['countryCode', text(row.countryCode)]
        ])
      });
    for (const row of wishes)
      pushRecords({
        recordType: 'booking.special-wishes',
        recordId: text(row.intakeId),
        fields: fields([['content', text(row.content)]])
      });
    for (const row of legal)
      pushRecords({
        recordType: 'booking.legal-acceptance',
        recordId: text(`${row.intakeId}:${row.requirementCode}`),
        fields: fields([
          ['requirementCode', text(row.requirementCode)],
          ['documentCode', text(row.documentCode)],
          ['versionLabel', text(row.versionLabel)],
          ['locale', text(row.locale)],
          ['contentHash', text(row.contentHash)],
          ['kind', text(row.kind)],
          ['channel', text(row.channel)],
          ['occurredAt', dateText(row.occurredAt)],
          ['recordedAt', dateText(row.recordedAt)]
        ])
      });
    for (const row of payment.holds)
      pushRecords({
        recordType: 'booking.payment-hold',
        recordId: text(row.id),
        fields: fields([
          ['resourceId', text(row.resourceId)],
          ['offerHoldId', text(row.offerHoldId)],
          ['quoteId', text(row.quoteId)],
          ['quoteSnapshotHash', text(row.quoteSnapshotHash)],
          ['arrival', text(row.arrival)],
          ['departure', text(row.departure)],
          ['currency', text(row.currency)],
          ['state', text(row.state)],
          ['expiresAt', dateText(row.expiresAt)],
          [
            'releasedAt',
            row.releasedAt === null ? undefined : dateText(row.releasedAt)
          ],
          [
            'confirmedAt',
            row.confirmedAt === null ? undefined : dateText(row.confirmedAt)
          ],
          ['lockVersion', row.lockVersion],
          ['createdAt', dateText(row.createdAt)],
          ['updatedAt', dateText(row.updatedAt)]
        ])
      });
    for (const row of payment.schedules)
      pushRecords({
        recordType: 'booking.payment-schedule',
        recordId: text(row.id),
        fields: fields([
          ['resourceId', text(row.resourceId)],
          ['intakeId', text(row.intakeId)],
          ['paymentHoldId', text(row.paymentHoldId)],
          ['quoteId', text(row.quoteId)],
          ['quoteSnapshotVersion', text(row.quoteSnapshotVersion)],
          ['quoteSnapshotHash', text(row.quoteSnapshotHash)],
          ['resourceVersion', row.resourceVersion],
          ['resourceTimezone', text(row.resourceTimezone)],
          ['pricingPlanId', text(row.pricingPlanId)],
          ['pricingPlanVersion', row.pricingPlanVersion],
          ['reservationPolicyId', text(row.reservationPolicyId)],
          ['reservationPolicyVersion', row.reservationPolicyVersion],
          ['reservationPolicyHash', text(row.reservationPolicyHash)],
          ['currency', text(row.currency)],
          ['arrival', text(row.arrival)],
          ['departure', text(row.departure)],
          ['scheduleMode', text(row.scheduleMode)],
          ['totalMinor', row.totalMinor],
          ['rounding', text(row.rounding)],
          ['snapshotVersion', text(row.snapshotVersion)],
          ['scheduleEvidenceHash', text(row.snapshotHash)],
          ['state', text(row.state)],
          ['lockVersion', row.lockVersion],
          ['createdAt', dateText(row.createdAt)],
          [
            'closedAt',
            row.closedAt === null ? undefined : dateText(row.closedAt)
          ]
        ])
      });
    for (const row of payment.items)
      pushRecords({
        recordType: 'booking.payment-schedule-item',
        recordId: text(row.id),
        fields: fields([
          ['scheduleId', text(row.scheduleId)],
          ['position', row.position],
          ['ownerReference', text(row.ownerReference)],
          ['kind', text(row.kind)],
          ['obligationCreateRequestId', text(row.obligationCreateRequestId)],
          [
            'obligationCreateRequestHash',
            text(row.obligationCreateRequestHash)
          ],
          [
            'obligationId',
            row.obligationId === null ? undefined : text(row.obligationId)
          ],
          ['dueKind', text(row.dueKind)],
          ['dueRule', row.dueRule === null ? undefined : text(row.dueRule)],
          ['dueAt', row.dueAt === null ? undefined : dateText(row.dueAt)],
          [
            'dueOffsetHours',
            row.dueOffsetHours === null ? undefined : row.dueOffsetHours
          ],
          [
            'dueTimezone',
            row.dueTimezone === null ? undefined : text(row.dueTimezone)
          ],
          [
            'dueLocalDate',
            row.dueLocalDate === null ? undefined : text(row.dueLocalDate)
          ],
          [
            'dueUtcOffsetSeconds',
            row.dueUtcOffsetSeconds === null
              ? undefined
              : row.dueUtcOffsetSeconds
          ],
          ['amountMinor', row.amountMinor],
          ['settledAmountMinor', row.settledAmountMinor],
          ['adjustedMinor', row.adjustedMinor],
          ['requiredToConfirm', Boolean(row.requiredToConfirm)],
          ['state', text(row.state)],
          ['lockVersion', row.lockVersion],
          ['createdAt', dateText(row.createdAt)],
          [
            'provisioningStartedAt',
            row.provisioningStartedAt == null
              ? undefined
              : dateText(row.provisioningStartedAt)
          ],
          ['boundAt', row.boundAt === null ? undefined : dateText(row.boundAt)],
          [
            'settledAt',
            row.settledAt === null ? undefined : dateText(row.settledAt)
          ]
        ])
      });
    for (const row of payment.receipts)
      pushRecords({
        recordType: 'booking.payment-settlement-receipt',
        recordId: text(row.id),
        fields: fields([
          ['scheduleItemId', text(row.scheduleItemId)],
          ['paymentHoldId', text(row.paymentHoldId)],
          ['settlementId', text(row.settlementId)],
          ['obligationId', text(row.obligationId)],
          ['idempotencyKey', text(row.idempotencyKey)],
          ['evidenceHash', text(row.evidenceHash)],
          ['amountMinor', row.amountMinor],
          ['currency', text(row.currency)],
          ['settledAt', dateText(row.settledAt)],
          ['outcome', text(row.outcome)],
          ['createdAt', dateText(row.createdAt)]
        ])
      });
    for (const row of payment.cases)
      pushRecords({
        recordType: 'booking.payment-reconciliation-case',
        recordId: text(row.id),
        fields: fields([
          ['receiptId', text(row.receiptId)],
          ['scheduleId', text(row.scheduleId)],
          ['paymentHoldId', text(row.paymentHoldId)],
          ['caseCode', text(row.caseCode)],
          ['state', text(row.state)],
          ['createdAt', dateText(row.createdAt)],
          [
            'closedAt',
            row.closedAt === null ? undefined : dateText(row.closedAt)
          ]
        ])
      });
    for (const dispatch of communications.dispatches) {
      const job = communications.jobsById.get(dispatch.outboxJobId);
      if (!job) throw new BookingPrivacyExportBoundExceeded();
      pushRecords(...communicationDispatchExportRecords(dispatch, job));
    }
    for (const dispatch of communications.scheduledDispatches) {
      const job = communications.jobsById.get(dispatch.outboxJobId);
      if (!job) throw new BookingPrivacyExportBoundExceeded();
      pushRecords(
        ...communicationDispatchExportRecords(dispatch, job, [
          ['basis', text(dispatch.basis)],
          ['resourceId', text(dispatch.resourceId)],
          ['intakeId', text(dispatch.intakeId)],
          [
            'paymentScheduleId',
            dispatch.paymentScheduleId === null
              ? undefined
              : text(dispatch.paymentScheduleId)
          ],
          [
            'paymentScheduleItemId',
            dispatch.paymentScheduleItemId === null
              ? undefined
              : text(dispatch.paymentScheduleItemId)
          ],
          [
            'paymentHoldId',
            dispatch.paymentHoldId === null
              ? undefined
              : text(dispatch.paymentHoldId)
          ],
          ['sourceHash', text(dispatch.sourceHash)],
          ['policyVersion', dispatch.policyVersion],
          ['policyHash', text(dispatch.policyHash)],
          ['availableAt', dateText(dispatch.availableAt)],
          ['eligibleUntil', dateText(dispatch.eligibleUntil)]
        ])
      );
    }
    if (!isSafeBookingPaymentPrivacyExport(records)) {
      return exportResult(
        identity,
        request.requestId,
        'blocked',
        ['conflict'],
        [],
        true
      );
    }
    if (
      records.length > request.maxRecords ||
      records.length > privateDomainBounds.exportRecords
    ) {
      return exportResult(
        identity,
        request.requestId,
        'pending',
        ['validation'],
        [],
        true
      );
    }
    const bytes = new TextEncoder().encode(JSON.stringify(records)).byteLength;
    if (
      bytes > request.maxBytes ||
      bytes > privateDomainBounds.exportMaxBytes
    ) {
      return exportResult(
        identity,
        request.requestId,
        'pending',
        ['validation'],
        [],
        true
      );
    }
    return exportResult(identity, request.requestId, 'completed', [], records);
  } catch (error) {
    if (error instanceof BookingPrivacyExportRecordLimitExceeded) {
      return exportResult(
        identity,
        request.requestId,
        'pending',
        ['validation'],
        [],
        true
      );
    }
    if (error instanceof BookingPrivacyExportBoundExceeded) {
      return exportResult(
        identity,
        request.requestId,
        'blocked',
        ['validation'],
        [],
        true
      );
    }
    throw error;
  }
}

function retry<T>(operation: () => Promise<T>): Promise<T> {
  return retryBookingTransaction(operation, { allowDuplicateRace: true });
}

function validateIntakeState(
  row: typeof bookingReservationIntakes.$inferSelect
): boolean {
  return (
    row.privacyState === 'active' ||
    row.privacyState === 'restricted' ||
    row.privacyState === 'anonymized'
  );
}

async function lockChildren(
  tx: BookingTransaction,
  intakeIds: readonly string[]
) {
  if (intakeIds.length === 0) {
    return { guests: [], wishes: [], legal: [] } as const;
  }
  const guests = await tx
    .select()
    .from(bookingReservationGuestSnapshots)
    .where(inArray(bookingReservationGuestSnapshots.intakeId, intakeIds))
    .orderBy(asc(bookingReservationGuestSnapshots.intakeId))
    .for('update');
  const wishes = await tx
    .select()
    .from(bookingReservationSpecialWishes)
    .where(inArray(bookingReservationSpecialWishes.intakeId, intakeIds))
    .orderBy(asc(bookingReservationSpecialWishes.intakeId))
    .for('update');
  const legal = await tx
    .select()
    .from(bookingReservationLegalReceiptSnapshots)
    .where(inArray(bookingReservationLegalReceiptSnapshots.intakeId, intakeIds))
    .orderBy(
      asc(bookingReservationLegalReceiptSnapshots.intakeId),
      asc(bookingReservationLegalReceiptSnapshots.requirementCode)
    )
    .for('update');
  return { guests, wishes, legal };
}

async function lockHolds(tx: BookingTransaction, ids: readonly string[]) {
  return tx
    .select()
    .from(bookingPartyLegalHoldStates)
    .where(inArray(bookingPartyLegalHoldStates.partyId, ids))
    .orderBy(asc(bookingPartyLegalHoldStates.partyId))
    .for('update');
}

interface BookingCommunicationReference {
  readonly id: string;
  readonly outboxJobId: string;
}

interface LockedBookingCommunicationReferenceSet {
  readonly dispatches: readonly BookingCommunicationReference[];
  readonly scheduledDispatches: readonly BookingCommunicationReference[];
}

interface LockedBookingCommunications {
  readonly dispatches: readonly (typeof bookingCommunicationDispatches.$inferSelect)[];
  readonly scheduledDispatches: readonly (typeof bookingScheduledMailDispatches.$inferSelect)[];
  readonly jobsById: ReadonlyMap<string, DurableOutboxJob>;
}

type BookingPrivacyCommunicationDispatch =
  | {
      readonly ledger: 'reservation';
      readonly row: typeof bookingCommunicationDispatches.$inferSelect;
    }
  | {
      readonly ledger: 'scheduled';
      readonly row: typeof bookingScheduledMailDispatches.$inferSelect;
    };

function privacyCommunicationDispatches(
  communications: LockedBookingCommunications
): readonly BookingPrivacyCommunicationDispatch[] {
  return Object.freeze([
    ...communications.dispatches.map((row) =>
      Object.freeze({ ledger: 'reservation' as const, row })
    ),
    ...communications.scheduledDispatches.map((row) =>
      Object.freeze({ ledger: 'scheduled' as const, row })
    )
  ]);
}

interface LockedBookingPayments {
  readonly holds: readonly (typeof bookingPaymentHolds.$inferSelect)[];
  readonly schedules: readonly (typeof bookingPaymentSchedules.$inferSelect)[];
  readonly items: readonly (typeof bookingPaymentScheduleItems.$inferSelect)[];
  readonly receipts: readonly (typeof bookingPaymentSettlementReceipts.$inferSelect)[];
  readonly cases: readonly (typeof bookingPaymentReconciliationCases.$inferSelect)[];
}

const EMPTY_BOOKING_PAYMENTS: LockedBookingPayments = Object.freeze({
  holds: Object.freeze([]),
  schedules: Object.freeze([]),
  items: Object.freeze([]),
  receipts: Object.freeze([]),
  cases: Object.freeze([])
});

function validPaymentState(
  value: unknown
): value is 'active' | 'released' | 'confirmed' | 'expired' {
  return (
    value === 'active' ||
    value === 'released' ||
    value === 'confirmed' ||
    value === 'expired'
  );
}

function validPaymentScheduleState(
  value: unknown
): value is
  'pending-binding' | 'collectable' | 'confirmed' | 'expired' | 'reconciled' {
  return (
    value === 'pending-binding' ||
    value === 'collectable' ||
    value === 'confirmed' ||
    value === 'expired' ||
    value === 'reconciled'
  );
}

function validPaymentItemState(
  value: unknown
): value is
  | 'pending-binding'
  | 'provisioning'
  | 'bound'
  | 'bound-expired'
  | 'expired-unprovisioned'
  | 'partial'
  | 'settled' {
  return (
    value === 'pending-binding' ||
    value === 'provisioning' ||
    value === 'bound' ||
    value === 'bound-expired' ||
    value === 'expired-unprovisioned' ||
    value === 'partial' ||
    value === 'settled'
  );
}

function validPaymentReceiptOutcome(
  value: unknown
): value is 'recorded' | 'confirmed' | 'reconciled' {
  return (
    value === 'recorded' || value === 'confirmed' || value === 'reconciled'
  );
}

function validPaymentCaseCode(
  value: unknown
): value is
  | 'late-settlement'
  | 'inactive-hold'
  | 'excess-settlement'
  | 'availability-conflict'
  | 'confirmation-unavailable' {
  return (
    value === 'late-settlement' ||
    value === 'inactive-hold' ||
    value === 'excess-settlement' ||
    value === 'availability-conflict' ||
    value === 'confirmation-unavailable'
  );
}

function validPaymentCaseState(value: unknown): value is 'open' | 'resolved' {
  return value === 'open' || value === 'resolved';
}

function validMinor(value: unknown, allowZero = false): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    (allowZero ? value >= 0 : value >= 1) &&
    value <= Number.MAX_SAFE_INTEGER
  );
}

function validDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function validOptionalDate(value: unknown): value is Date | null {
  return value === null || validDate(value);
}

function paymentScheduleSnapshot(
  row: typeof bookingPaymentSchedules.$inferSelect
): BookingPaymentScheduleSnapshot | null {
  try {
    return rehydrateBookingPaymentSchedule(row.snapshot, {
      snapshotVersion: row.snapshotVersion,
      quoteId: row.quoteId,
      quoteSnapshotVersion: row.quoteSnapshotVersion,
      quoteSnapshotHash: row.quoteSnapshotHash,
      resourceId: row.resourceId,
      resourceVersion: row.resourceVersion,
      resourceTimezone: row.resourceTimezone,
      pricingPlanId: row.pricingPlanId,
      pricingPlanVersion: row.pricingPlanVersion,
      reservationPolicyId: row.reservationPolicyId,
      reservationPolicyVersion: row.reservationPolicyVersion,
      reservationPolicyHash: row.reservationPolicyHash,
      currency: row.currency,
      arrival: row.arrival,
      departure: row.departure,
      scheduleMode: row.scheduleMode as 'full' | 'deposit',
      totalMinor: row.totalMinor,
      rounding: row.rounding as 'half-up',
      createdAt: row.createdAt.toISOString(),
      snapshotHash: row.snapshotHash
    });
  } catch {
    return null;
  }
}

function sameDate(left: Date, right: string): boolean {
  return (
    validDate(left) &&
    Number.isFinite(new Date(right).getTime()) &&
    left.getTime() === new Date(right).getTime()
  );
}

function validDueEvidence(
  row: typeof bookingPaymentScheduleItems.$inferSelect,
  due: BookingPaymentScheduleDue
): boolean {
  const noDueExtras =
    row.dueRule === null &&
    row.dueAt === null &&
    row.dueOffsetHours === null &&
    row.dueTimezone === null &&
    row.dueLocalDate === null &&
    row.dueUtcOffsetSeconds === null;
  if (due.kind === 'immediate')
    return row.dueKind === 'immediate' && noDueExtras;
  if (due.kind === 'after-creation') {
    return (
      row.dueKind === 'after-creation' &&
      row.dueRule === null &&
      row.dueAt === null &&
      row.dueOffsetHours === due.hours &&
      row.dueTimezone === null &&
      row.dueLocalDate === null &&
      row.dueUtcOffsetSeconds === null
    );
  }
  return (
    row.dueKind === 'local-date' &&
    row.dueRule === due.rule &&
    sameDate(row.dueAt as Date, due.dueAt) &&
    row.dueOffsetHours === null &&
    row.dueTimezone === due.timezone &&
    row.dueLocalDate === due.date &&
    row.dueUtcOffsetSeconds === due.utcOffsetSeconds
  );
}

function validPaymentHoldLifecycle(
  row: typeof bookingPaymentHolds.$inferSelect
): boolean {
  if (
    !validDate(row.createdAt) ||
    !validDate(row.updatedAt) ||
    !validDate(row.expiresAt) ||
    !validOptionalDate(row.releasedAt) ||
    !validOptionalDate(row.confirmedAt) ||
    row.createdAt > row.updatedAt ||
    row.expiresAt <= row.createdAt
  )
    return false;
  if (row.state === 'active') {
    return (
      row.releasedAt === null &&
      row.confirmedAt === null &&
      row.updatedAt < row.expiresAt
    );
  }
  if (row.state === 'released' || row.state === 'expired') {
    return (
      row.releasedAt !== null &&
      row.confirmedAt === null &&
      row.releasedAt.getTime() === row.updatedAt.getTime() &&
      row.releasedAt >= row.createdAt
    );
  }
  return (
    row.releasedAt === null &&
    row.confirmedAt !== null &&
    row.confirmedAt.getTime() === row.updatedAt.getTime() &&
    row.confirmedAt >= row.createdAt &&
    row.confirmedAt < row.expiresAt
  );
}

function validPaymentItemLifecycle(
  row: typeof bookingPaymentScheduleItems.$inferSelect
): boolean {
  if (
    !validDate(row.createdAt) ||
    !validOptionalDate(row.provisioningStartedAt) ||
    !validOptionalDate(row.boundAt) ||
    !validOptionalDate(row.settledAt) ||
    !validMinor(row.amountMinor) ||
    !validMinor(row.settledAmountMinor, true) ||
    row.settledAmountMinor > row.amountMinor ||
    (row.requiredToConfirm !== true && row.requiredToConfirm !== false) ||
    (row.provisioningStartedAt !== null &&
      row.provisioningStartedAt < row.createdAt) ||
    (row.provisioningStartedAt !== null &&
      row.boundAt !== null &&
      row.boundAt < row.provisioningStartedAt) ||
    (row.boundAt !== null &&
      row.settledAt !== null &&
      row.settledAt < row.boundAt)
  )
    return false;
  if (row.state === 'pending-binding') {
    return (
      row.obligationId === null &&
      row.provisioningStartedAt === null &&
      row.boundAt === null &&
      row.settledAmountMinor === 0 &&
      row.settledAt === null
    );
  }
  if (row.state === 'provisioning') {
    return (
      row.obligationId === null &&
      row.provisioningStartedAt !== null &&
      row.boundAt === null &&
      row.settledAmountMinor === 0 &&
      row.settledAt === null
    );
  }
  if (row.state === 'expired-unprovisioned') {
    // This terminal state has two valid origins: direct expiry before the
    // provider-I/O fence (NULL start) or replay recovery after the fence
    // (non-NULL start). Both retain no obligation or settlement.
    return (
      row.obligationId === null &&
      row.boundAt === null &&
      row.settledAmountMinor === 0 &&
      row.settledAt === null
    );
  }
  if (row.obligationId === null || row.boundAt === null) return false;
  if (row.provisioningStartedAt === null) return false;
  if (row.state === 'bound' || row.state === 'bound-expired') {
    return row.settledAmountMinor === 0 && row.settledAt === null;
  }
  if (row.state === 'partial')
    return (
      row.settledAmountMinor > 0 &&
      row.settledAmountMinor < row.amountMinor &&
      row.settledAt === null
    );
  if (row.state === 'settled') {
    return row.settledAmountMinor === row.amountMinor && row.settledAt !== null;
  }
  return false;
}

function validPaymentRetentionEvidence(
  payment: LockedBookingPayments,
  intakeIds: readonly string[]
): boolean {
  const intakeSet = new Set(intakeIds);
  const scheduleById = new Map(payment.schedules.map((row) => [row.id, row]));
  const holdById = new Map(payment.holds.map((row) => [row.id, row]));
  const itemById = new Map(payment.items.map((row) => [row.id, row]));
  const receiptById = new Map(payment.receipts.map((row) => [row.id, row]));
  const caseIds = new Set(payment.cases.map((row) => row.id));
  if (
    scheduleById.size !== payment.schedules.length ||
    holdById.size !== payment.holds.length ||
    itemById.size !== payment.items.length ||
    receiptById.size !== payment.receipts.length ||
    caseIds.size !== payment.cases.length
  )
    return false;
  const snapshots = new Map<string, BookingPaymentScheduleSnapshot>();
  if (
    payment.schedules.some((row) => {
      const hold = holdById.get(row.paymentHoldId);
      const snapshot = paymentScheduleSnapshot(row);
      if (snapshot) snapshots.set(row.id, snapshot);
      return (
        !intakeSet.has(row.intakeId) ||
        !hold ||
        hold.resourceId !== row.resourceId ||
        hold.quoteId !== row.quoteId ||
        hold.quoteSnapshotHash !== row.quoteSnapshotHash ||
        hold.arrival !== row.arrival ||
        hold.departure !== row.departure ||
        hold.currency !== row.currency ||
        !validPaymentScheduleState(row.state) ||
        !snapshot ||
        !validMinor(row.totalMinor) ||
        !validDate(row.createdAt) ||
        !validOptionalDate(row.closedAt) ||
        (row.closedAt !== null && row.closedAt < row.createdAt) ||
        (row.state === 'pending-binding' || row.state === 'collectable') !==
          (row.closedAt === null)
      );
    })
  )
    return false;
  if (
    payment.holds.some(
      (row) =>
        !validPaymentState(row.state) ||
        !validPaymentHoldLifecycle(row) ||
        !opaque(row.currency, 3) ||
        !opaque(row.resourceId, 36) ||
        !opaque(row.offerHoldId, 36) ||
        !opaque(row.quoteId, 36) ||
        !sha256(row.quoteSnapshotHash)
    )
  )
    return false;
  const itemsBySchedule = new Map<string, (typeof payment.items)[number][]>();
  for (const row of payment.items) {
    const current = itemsBySchedule.get(row.scheduleId) ?? [];
    current.push(row);
    itemsBySchedule.set(row.scheduleId, current);
  }
  if (
    payment.schedules.some((schedule) => {
      const snapshot = snapshots.get(schedule.id);
      const items = itemsBySchedule.get(schedule.id) ?? [];
      if (
        !snapshot ||
        items.length !== snapshot.items.length ||
        new Set(items.map((item) => item.position)).size !== items.length
      )
        return true;
      const ordered = [...items].sort(
        (left, right) => left.position - right.position
      );
      return ordered.some((row, position) => {
        const expected = snapshot.items[position];
        return (
          !expected ||
          row.position !== position ||
          row.kind !== expected.kind ||
          row.amountMinor - row.adjustedMinor !== expected.amountMinor ||
          row.requiredToConfirm !== expected.requiredToConfirm ||
          row.ownerReference !== `booking:${schedule.id}:${position}` ||
          row.obligationCreateRequestId !==
            `booking-obligation:${schedule.id}:${position}` ||
          !validDueEvidence(row, expected.due) ||
          !validPaymentItemLifecycle(row)
        );
      });
    })
  )
    return false;
  if (
    payment.items.some((row) => {
      const schedule = scheduleById.get(row.scheduleId);
      return (
        !schedule ||
        !validPaymentItemState(row.state) ||
        !opaque(row.ownerReference, 191) ||
        !opaque(row.obligationCreateRequestId, 128) ||
        !sha256(row.obligationCreateRequestHash) ||
        (row.obligationId !== null && !opaque(row.obligationId, 128)) ||
        !validPaymentItemLifecycle(row)
      );
    })
  )
    return false;
  const receiptsByItem = new Map<string, (typeof payment.receipts)[number][]>();
  for (const row of payment.receipts) {
    const current = receiptsByItem.get(row.scheduleItemId) ?? [];
    current.push(row);
    receiptsByItem.set(row.scheduleItemId, current);
  }
  if (
    payment.receipts.some((row) => {
      const item = itemById.get(row.scheduleItemId);
      const schedule = item ? scheduleById.get(item.scheduleId) : undefined;
      const hold = schedule ? holdById.get(schedule.paymentHoldId) : undefined;
      return (
        !item ||
        !schedule ||
        !hold ||
        row.paymentHoldId !== schedule.paymentHoldId ||
        !validPaymentReceiptOutcome(row.outcome) ||
        !opaque(row.settlementId, 128) ||
        !opaque(row.obligationId, 128) ||
        !opaque(row.idempotencyKey, 128) ||
        !sha256(row.evidenceHash) ||
        !validMinor(row.amountMinor) ||
        !opaque(row.currency, 3) ||
        !validDate(row.settledAt) ||
        !validDate(row.createdAt) ||
        row.settledAt < row.createdAt ||
        row.obligationId !== item.obligationId ||
        // Reconciled receipts are immutable financial evidence for late,
        // duplicate, or otherwise exceptional provider deliveries. They may
        // therefore exceed the schedule item amount, while receipts that were
        // recorded/applied by Booking must remain bounded by that item.
        (row.outcome !== 'reconciled' && row.amountMinor > item.amountMinor) ||
        row.currency !== schedule.currency
      );
    })
  )
    return false;
  if (
    [...receiptsByItem.entries()].some(([itemId, receipts]) => {
      const item = itemById.get(itemId);
      const total = receipts.reduce((sum, row) => sum + row.amountMinor, 0);
      // Reconciled late/duplicate/overpayment evidence is immutable retention
      // material even when it was not applied to the schedule item. Never make
      // privacy unavailable merely because retained receipts exceed the amount
      // that Booking applied; individual receipt bounds and links are checked
      // above, while the applied amount must still be represented by receipts.
      return (
        !item || !Number.isSafeInteger(total) || total < item.settledAmountMinor
      );
    })
  )
    return false;
  return payment.cases.every((row) => {
    const receipt = receiptById.get(row.receiptId);
    const schedule = receipt
      ? scheduleById.get(itemById.get(receipt.scheduleItemId)?.scheduleId ?? '')
      : undefined;
    const hold = schedule ? holdById.get(schedule.paymentHoldId) : undefined;
    if (!receipt || !schedule || !hold) return false;
    return (
      row.scheduleId === schedule.id &&
      row.paymentHoldId === hold.id &&
      validPaymentCaseCode(row.caseCode) &&
      validPaymentCaseState(row.state) &&
      validDate(row.createdAt) &&
      validOptionalDate(row.closedAt) &&
      (row.closedAt === null || row.closedAt >= row.createdAt) &&
      ((row.state === 'open' && row.closedAt === null) ||
        (row.state === 'resolved' && row.closedAt !== null))
    );
  });
}

/**
 * Lock the payment evidence reachable from the selected intake family. Privacy
 * enters with intake rows already locked; the first read only discovers hold
 * ids, then the second pass takes payment hold -> schedule -> item -> receipt
 * -> case locks. All relationships are rechecked while locked so a concurrent
 * writer cannot turn an export or anonymization into a mixed payment view.
 */
async function lockBookingPayments(
  tx: BookingTransaction,
  intakeIds: readonly string[]
): Promise<LockedBookingPayments> {
  if (intakeIds.length === 0) return EMPTY_BOOKING_PAYMENTS;
  const references = await tx
    .select({
      id: bookingPaymentSchedules.id,
      paymentHoldId: bookingPaymentSchedules.paymentHoldId
    })
    .from(bookingPaymentSchedules)
    .where(inArray(bookingPaymentSchedules.intakeId, intakeIds))
    .orderBy(asc(bookingPaymentSchedules.id));
  if (references.length === 0) return EMPTY_BOOKING_PAYMENTS;
  const scheduleIds = references.map((row) => row.id);
  const holdIds = [...new Set(references.map((row) => row.paymentHoldId))].sort(
    (left, right) => left.localeCompare(right)
  );
  if (holdIds.length !== references.length) throw new BookingPrivacyConflict();
  const holds = await tx
    .select()
    .from(bookingPaymentHolds)
    .where(inArray(bookingPaymentHolds.id, holdIds))
    .orderBy(asc(bookingPaymentHolds.id))
    .for('update');
  if (holds.length !== holdIds.length) throw new BookingPrivacyConflict();
  const schedules = await tx
    .select()
    .from(bookingPaymentSchedules)
    .where(inArray(bookingPaymentSchedules.id, scheduleIds))
    .orderBy(asc(bookingPaymentSchedules.id))
    .for('update');
  if (
    schedules.length !== scheduleIds.length ||
    schedules.some(
      (row, index) =>
        row.id !== scheduleIds[index] ||
        row.paymentHoldId !== references[index]?.paymentHoldId ||
        !intakeIds.includes(row.intakeId)
    )
  ) {
    throw new BookingPrivacyConflict();
  }
  const items = await tx
    .select()
    .from(bookingPaymentScheduleItems)
    .where(inArray(bookingPaymentScheduleItems.scheduleId, scheduleIds))
    .orderBy(
      asc(bookingPaymentScheduleItems.scheduleId),
      asc(bookingPaymentScheduleItems.position),
      asc(bookingPaymentScheduleItems.id)
    )
    .for('update');
  if (
    items.length === 0 ||
    schedules.some(
      (schedule) => !items.some((item) => item.scheduleId === schedule.id)
    )
  ) {
    throw new BookingPrivacyConflict();
  }
  const itemIds = items.map((row) => row.id);
  const receipts =
    itemIds.length === 0
      ? []
      : await tx
          .select()
          .from(bookingPaymentSettlementReceipts)
          .where(
            inArray(bookingPaymentSettlementReceipts.scheduleItemId, itemIds)
          )
          .orderBy(
            asc(bookingPaymentSettlementReceipts.scheduleItemId),
            asc(bookingPaymentSettlementReceipts.createdAt),
            asc(bookingPaymentSettlementReceipts.id)
          )
          .for('update');
  const receiptIds = receipts.map((row) => row.id);
  const cases =
    receiptIds.length === 0
      ? []
      : await tx
          .select()
          .from(bookingPaymentReconciliationCases)
          .where(
            inArray(bookingPaymentReconciliationCases.receiptId, receiptIds)
          )
          .orderBy(
            asc(bookingPaymentReconciliationCases.receiptId),
            asc(bookingPaymentReconciliationCases.id)
          )
          .for('update');
  const result = Object.freeze({
    holds: Object.freeze(holds),
    schedules: Object.freeze(schedules),
    items: Object.freeze(items),
    receipts: Object.freeze(receipts),
    cases: Object.freeze(cases)
  });
  if (!validPaymentRetentionEvidence(result, intakeIds))
    throw new BookingPrivacyConflict();
  return result;
}

/**
 * After the idempotency action lookup, privacy locks resource, intake, child,
 * payment aggregate, legal hold, outbox job, reservation dispatch, then
 * scheduled dispatch. Delivery workers take outbox before their dispatch row,
 * so privacy never forms a dispatch-to-outbox lock inversion.
 */
async function discoverBookingCommunicationReferences(
  tx: BookingTransaction,
  partyIds: readonly string[],
  intakeIds: readonly string[],
  limit?: number
): Promise<LockedBookingCommunicationReferenceSet> {
  if (partyIds.length === 0) {
    return Object.freeze({
      dispatches: Object.freeze([]),
      scheduledDispatches: Object.freeze([])
    });
  }
  const reservationQuery = tx
    .select({
      id: bookingCommunicationDispatches.id,
      outboxJobId: bookingCommunicationDispatches.outboxJobId
    })
    .from(bookingCommunicationDispatches)
    .innerJoin(
      bookingReservations,
      eq(bookingCommunicationDispatches.reservationId, bookingReservations.id)
    )
    .innerJoin(
      bookingReservationIntakes,
      eq(bookingReservations.intakeId, bookingReservationIntakes.id)
    )
    .where(
      and(
        inArray(bookingReservationIntakes.partyId, partyIds),
        inArray(bookingCommunicationDispatches.partyId, partyIds)
      )
    )
    .orderBy(asc(bookingCommunicationDispatches.id));
  const reservationRows = await (limit === undefined
    ? reservationQuery
    : reservationQuery.limit(limit));
  const reservationReferences = Object.freeze(
    reservationRows.map((row) =>
      Object.freeze({ id: row.id, outboxJobId: row.outboxJobId })
    )
  );
  const remainingLimit =
    limit === undefined
      ? undefined
      : Math.max(0, limit - reservationRows.length);
  if (intakeIds.length === 0 || remainingLimit === 0) {
    return Object.freeze({
      dispatches: reservationReferences,
      scheduledDispatches: Object.freeze([])
    });
  }
  const scheduledQuery = tx
    .select({
      id: bookingScheduledMailDispatches.id,
      outboxJobId: bookingScheduledMailDispatches.outboxJobId
    })
    .from(bookingScheduledMailDispatches)
    .where(
      and(
        inArray(bookingScheduledMailDispatches.intakeId, intakeIds),
        inArray(bookingScheduledMailDispatches.partyId, partyIds)
      )
    )
    .orderBy(asc(bookingScheduledMailDispatches.id));
  const scheduledRows = await (remainingLimit === undefined
    ? scheduledQuery
    : scheduledQuery.limit(remainingLimit));
  return Object.freeze({
    dispatches: reservationReferences,
    scheduledDispatches: Object.freeze(
      scheduledRows.map((row) =>
        Object.freeze({ id: row.id, outboxJobId: row.outboxJobId })
      )
    )
  });
}

async function lockBookingCommunications(
  tx: BookingTransaction,
  partyIds: readonly string[],
  intakes: readonly PrivacyIntakeReference[],
  limit?: number
): Promise<LockedBookingCommunications> {
  const intakeIds = intakes.map((intake) => intake.id);
  const references = await discoverBookingCommunicationReferences(
    tx,
    partyIds,
    intakeIds,
    limit
  );
  if (
    references.dispatches.length === 0 &&
    references.scheduledDispatches.length === 0
  ) {
    return Object.freeze({
      dispatches: Object.freeze([]),
      scheduledDispatches: Object.freeze([]),
      jobsById: new Map()
    });
  }
  const dispatchIds = references.dispatches.map((reference) => reference.id);
  const scheduledDispatchIds = references.scheduledDispatches.map(
    (reference) => reference.id
  );
  const allReferences = [
    ...references.dispatches,
    ...references.scheduledDispatches
  ];
  const jobIds = [
    ...new Set(allReferences.map((reference) => reference.outboxJobId))
  ].sort((left, right) => left.localeCompare(right));
  if (jobIds.length !== allReferences.length)
    throw new BookingPrivacyConflict();
  const jobs = await tx
    .select()
    .from(durableOutboxJobs)
    .where(inArray(durableOutboxJobs.id, jobIds))
    .orderBy(asc(durableOutboxJobs.id))
    .for('update');
  if (jobs.length !== jobIds.length) throw new BookingPrivacyConflict();
  const dispatches = await tx
    .select()
    .from(bookingCommunicationDispatches)
    .where(inArray(bookingCommunicationDispatches.id, dispatchIds))
    .orderBy(asc(bookingCommunicationDispatches.id))
    .for('update');
  if (
    dispatches.length !== dispatchIds.length ||
    dispatches.some(
      (dispatch, index) =>
        dispatch.id !== dispatchIds[index] ||
        dispatch.outboxJobId !== references.dispatches[index]?.outboxJobId
    )
  ) {
    throw new BookingPrivacyConflict();
  }
  const scheduledDispatches =
    scheduledDispatchIds.length === 0
      ? []
      : await tx
          .select()
          .from(bookingScheduledMailDispatches)
          .where(
            inArray(bookingScheduledMailDispatches.id, scheduledDispatchIds)
          )
          .orderBy(asc(bookingScheduledMailDispatches.id))
          .for('update');
  const intakesById = new Map(intakes.map((intake) => [intake.id, intake]));
  if (
    scheduledDispatches.length !== scheduledDispatchIds.length ||
    scheduledDispatches.some(
      (dispatch, index) =>
        dispatch.id !== scheduledDispatchIds[index] ||
        dispatch.outboxJobId !==
          references.scheduledDispatches[index]?.outboxJobId ||
        dispatch.partyId === null ||
        !partyIds.includes(dispatch.partyId) ||
        dispatch.resourceId !==
          intakesById.get(dispatch.intakeId)?.resourceId ||
        dispatch.partyId !== intakesById.get(dispatch.intakeId)?.partyId
    )
  ) {
    throw new BookingPrivacyConflict();
  }
  return Object.freeze({
    dispatches: Object.freeze(dispatches),
    scheduledDispatches: Object.freeze(scheduledDispatches),
    jobsById: new Map(jobs.map((job) => [job.id, job as DurableOutboxJob]))
  });
}

function hasProcessingCommunication(
  communications: LockedBookingCommunications
): boolean {
  return privacyCommunicationDispatches(communications).some(
    ({ row }) =>
      communications.jobsById.get(row.outboxJobId)?.status === 'processing'
  );
}

async function terminalizeCommunicationJobs(
  tx: BookingTransaction,
  communications: LockedBookingCommunications,
  now: Date
): Promise<void> {
  for (const { row: dispatch } of privacyCommunicationDispatches(
    communications
  )) {
    const result = await terminalizeAndRedactDurableWorkInTransaction(
      tx,
      dispatch.outboxJobId,
      { now: () => now }
    );
    if (
      result.outcome !== 'terminalized' &&
      result.outcome !== 'already-terminalized'
    ) {
      throw new BookingPrivacyConflict();
    }
  }
}

function validPrivacyCommunicationState(
  dispatch: Pick<
    typeof bookingCommunicationDispatches.$inferSelect,
    'privacyState' | 'dispatchState'
  >
): boolean {
  return (
    (dispatch.privacyState === 'active' &&
      (dispatch.dispatchState === 'queued' ||
        dispatch.dispatchState === 'suppressed' ||
        dispatch.dispatchState === 'sending' ||
        dispatch.dispatchState === 'accepted' ||
        dispatch.dispatchState === 'failed' ||
        dispatch.dispatchState === 'uncertain')) ||
    (dispatch.privacyState === 'restricted' &&
      (dispatch.dispatchState === 'suppressed' ||
        dispatch.dispatchState === 'accepted' ||
        dispatch.dispatchState === 'failed' ||
        dispatch.dispatchState === 'uncertain'))
  );
}

async function updateCommunicationPrivacy(
  tx: BookingTransaction,
  dispatch: BookingPrivacyCommunicationDispatch,
  privacyState: 'restricted' | 'anonymized',
  now: Date
): Promise<void> {
  const state = dispatch.row;
  const values = {
    dispatchState:
      state.dispatchState === 'queued'
        ? 'suppressed'
        : state.dispatchState === 'sending'
          ? 'uncertain'
          : state.dispatchState,
    failureCode:
      state.dispatchState === 'queued'
        ? null
        : state.dispatchState === 'sending'
          ? 'uncertain'
          : state.failureCode,
    privacyState,
    privacyVersion: state.privacyVersion + 1,
    ...(privacyState === 'anonymized'
      ? {
          partyId: null,
          recipient: null,
          renderedSubject: null,
          renderedText: null,
          renderedHash: null,
          providerMessageReference: null,
          payloadRedactedAt: now
        }
      : {})
  };
  const result =
    dispatch.ledger === 'reservation'
      ? await tx
          .update(bookingCommunicationDispatches)
          .set(values)
          .where(
            and(
              eq(bookingCommunicationDispatches.id, state.id),
              eq(
                bookingCommunicationDispatches.privacyState,
                state.privacyState
              ),
              eq(
                bookingCommunicationDispatches.privacyVersion,
                state.privacyVersion
              )
            )
          )
      : await tx
          .update(bookingScheduledMailDispatches)
          .set(values)
          .where(
            and(
              eq(bookingScheduledMailDispatches.id, state.id),
              eq(
                bookingScheduledMailDispatches.privacyState,
                state.privacyState
              ),
              eq(
                bookingScheduledMailDispatches.privacyVersion,
                state.privacyVersion
              )
            )
          );
  if (affectedRowCount(result) !== 1) throw new BookingPrivacyConflict();
}

function holdRowsHaveActive(
  rows: readonly { readonly active: boolean }[]
): boolean {
  return rows.some((row) => Boolean(row.active));
}

async function mutate(
  options: BookingPrivacyRepositoryOptions,
  operation: Exclude<BookingPrivacyOperation, 'export' | 'anonymize'>,
  request: DataSubjectRetentionExecutionContext,
  audit: DataSubjectRetentionAuditReferenceV2,
  clock: BookingClock,
  idFactory: { next(): string },
  hashProvider: BookingPrivacyHashProvider
): Promise<DataSubjectActionEvidenceV2> {
  request = validatePrivacyRequest(request);
  if (!validAudit(audit)) {
    return actionEvidence(
      request.identityResolution,
      request.requestId,
      operation,
      'blocked',
      ['conflict']
    );
  }
  if (request.identityResolution.canonicalState === 'anonymized') {
    return actionEvidence(
      request.identityResolution,
      request.requestId,
      operation,
      'blocked',
      ['conflict']
    );
  }
  const hash = requestHash(
    hashProvider,
    operation,
    request,
    audit,
    operation === 'place-legal-hold' ? options.legalHoldReasonCode : undefined
  );
  if (!hash)
    return actionEvidence(
      request.identityResolution,
      request.requestId,
      operation,
      'blocked',
      ['conflict']
    );
  try {
    return await retry(() =>
      options.database.transaction(async (tx) => {
        const existing = await readAction(tx, request.requestId);
        let pendingAction: BookingPrivacyActionRecord | undefined;
        if (existing) {
          if (
            !matchesAction(
              existing,
              operation,
              hash,
              request.identityResolution,
              audit,
              null
            )
          ) {
            return actionEvidence(
              request.identityResolution,
              request.requestId,
              operation,
              'blocked',
              ['conflict']
            );
          }
          if (existing.outcome === 'completed') {
            return actionEvidence(
              request.identityResolution,
              request.requestId,
              operation,
              'completed',
              []
            );
          }
          if (existing.outcome !== 'pending') {
            const blockers = await readActionBlockers(tx, existing.id);
            return actionEvidence(
              request.identityResolution,
              request.requestId,
              operation,
              existing.outcome,
              blockers.length > 0 ? blockers : ['conflict']
            );
          }
          if (operation !== 'restrict') {
            const blockers = await readActionBlockers(tx, existing.id);
            return actionEvidence(
              request.identityResolution,
              request.requestId,
              operation,
              'pending',
              blockers.length > 0 ? blockers : ['conflict']
            );
          }
          pendingAction = existing;
        }

        const ids = familyIds(request.identityResolution);
        const lockedResources = await lockResourcesForIdentity(tx, ids);
        const intakes = await lockIntakes(tx, ids);
        requireLockedIntakeFamily(intakes, lockedResources);
        if (
          intakes.some(
            (row) =>
              !validateIntakeState(row) || row.privacyState === 'anonymized'
          )
        ) {
          throw new BookingPrivacyConflict();
        }
        const intakeIds = intakes.map((row) => row.id);
        // Restriction follows the same resource/intake-first lock order as
        // anonymization so workers cannot see a dispatch before its outbox fence.
        if (operation === 'restrict') await lockChildren(tx, intakeIds);
        // Payment-required intakes are part of the same privacy family. Their
        // immutable schedule/evidence is locked even though it has no PII and
        // therefore is retained across restriction and legal-hold operations.
        const payment = await lockBookingPayments(tx, intakeIds);
        const holds = await lockHolds(tx, ids);
        const communications =
          operation === 'restrict'
            ? await lockBookingCommunications(tx, ids, intakes)
            : undefined;
        const now = currentDate(clock);
        const actionId = pendingAction?.id ?? idFactory.next();

        if (operation === 'restrict') {
          if (!communications) throw new BookingPrivacyConflict();
          if (
            hasProcessingCommunication(communications) ||
            payment.items.some((item) => item.state === 'provisioning')
          ) {
            if (pendingAction) {
              const blockers = await readActionBlockers(tx, pendingAction.id);
              return actionEvidence(
                request.identityResolution,
                request.requestId,
                operation,
                'pending',
                blockers.length > 0 ? blockers : ['conflict']
              );
            }
            await insertAction(tx, {
              id: actionId,
              requestId: request.requestId,
              requestHash: hash,
              operation,
              outcome: 'pending',
              identity: request.identityResolution,
              audit,
              retainEvidence: null,
              blockers: ['conflict'],
              now
            });
            return actionEvidence(
              request.identityResolution,
              request.requestId,
              operation,
              'pending',
              ['conflict']
            );
          }
          await terminalizeCommunicationJobs(tx, communications, now);
          for (const intake of intakes) {
            if (intake.privacyState !== 'active') continue;
            const updated = await tx
              .update(bookingReservationIntakes)
              .set({
                privacyState: 'restricted',
                lockVersion: intake.lockVersion + 1,
                updatedAt: now
              })
              .where(
                and(
                  eq(bookingReservationIntakes.id, intake.id),
                  eq(bookingReservationIntakes.privacyState, 'active'),
                  eq(bookingReservationIntakes.lockVersion, intake.lockVersion)
                )
              );
            if (affectedRowCount(updated) !== 1)
              throw new BookingPrivacyConflict();
          }
          for (const dispatch of privacyCommunicationDispatches(
            communications
          )) {
            if (!validPrivacyCommunicationState(dispatch.row)) {
              throw new BookingPrivacyConflict();
            }
            if (dispatch.row.privacyState === 'restricted') continue;
            await updateCommunicationPrivacy(tx, dispatch, 'restricted', now);
          }
          if (pendingAction) {
            await completePendingAction(
              tx,
              pendingAction,
              operation,
              request,
              hash,
              audit,
              null,
              now
            );
          } else {
            await insertAction(tx, {
              id: actionId,
              requestId: request.requestId,
              requestHash: hash,
              operation,
              outcome: 'completed',
              identity: request.identityResolution,
              audit,
              retainEvidence: null,
              now
            });
          }
          return actionEvidence(
            request.identityResolution,
            request.requestId,
            operation,
            'completed',
            []
          );
        }

        if (operation === 'place-legal-hold') {
          await insertAction(tx, {
            id: actionId,
            requestId: request.requestId,
            requestHash: hash,
            operation,
            outcome: 'completed',
            identity: request.identityResolution,
            audit,
            retainEvidence: null,
            now
          });
          const byParty = new Map(holds.map((row) => [row.partyId, row]));
          for (const partyId of ids) {
            const hold = byParty.get(partyId);
            if (!hold) {
              await tx.insert(bookingPartyLegalHoldStates).values({
                partyId,
                active: true,
                reasonCode: options.legalHoldReasonCode,
                placedActionId: actionId,
                releasedActionId: null,
                placedAt: now,
                releasedAt: null,
                lockVersion: 1,
                updatedAt: now
              });
            } else if (!hold.active) {
              const updated = await tx
                .update(bookingPartyLegalHoldStates)
                .set({
                  active: true,
                  reasonCode: options.legalHoldReasonCode,
                  placedActionId: actionId,
                  releasedActionId: null,
                  placedAt: now,
                  releasedAt: null,
                  lockVersion: hold.lockVersion + 1,
                  updatedAt: now
                })
                .where(
                  and(
                    eq(bookingPartyLegalHoldStates.partyId, partyId),
                    eq(bookingPartyLegalHoldStates.active, false),
                    eq(
                      bookingPartyLegalHoldStates.lockVersion,
                      hold.lockVersion
                    )
                  )
                );
              if (affectedRowCount(updated) !== 1)
                throw new BookingPrivacyConflict();
            }
          }
          return actionEvidence(
            request.identityResolution,
            request.requestId,
            operation,
            'completed',
            []
          );
        }

        await insertAction(tx, {
          id: actionId,
          requestId: request.requestId,
          requestHash: hash,
          operation,
          outcome: 'completed',
          identity: request.identityResolution,
          audit,
          retainEvidence: null,
          now
        });
        for (const hold of holds.filter((row) => Boolean(row.active))) {
          const updated = await tx
            .update(bookingPartyLegalHoldStates)
            .set({
              active: false,
              releasedActionId: actionId,
              releasedAt: now,
              lockVersion: hold.lockVersion + 1,
              updatedAt: now
            })
            .where(
              and(
                eq(bookingPartyLegalHoldStates.partyId, hold.partyId),
                eq(bookingPartyLegalHoldStates.active, true),
                eq(bookingPartyLegalHoldStates.lockVersion, hold.lockVersion)
              )
            );
          if (affectedRowCount(updated) !== 1)
            throw new BookingPrivacyConflict();
        }
        return actionEvidence(
          request.identityResolution,
          request.requestId,
          operation,
          'completed',
          []
        );
      })
    );
  } catch (error) {
    if (error instanceof BookingPrivacyConflict) {
      return actionEvidence(
        request.identityResolution,
        request.requestId,
        operation,
        'blocked',
        ['conflict']
      );
    }
    return actionEvidence(
      request.identityResolution,
      request.requestId,
      operation,
      'unavailable',
      ['participant-unavailable']
    );
  }
}

async function anonymize(
  options: BookingPrivacyRepositoryOptions,
  request: DataSubjectRetentionParticipantAnonymizationRequestV2,
  audit: DataSubjectRetentionAuditReferenceV2,
  clock: BookingClock,
  idFactory: { next(): string },
  hashProvider: BookingPrivacyHashProvider
): Promise<DataSubjectActionEvidenceV2> {
  request = validatePrivacyRequest(request);
  if (
    !validAudit(audit) ||
    request.retainEvidence !== true ||
    (request.expectedCanonicalVersion !== undefined &&
      (request.expectedCanonicalVersion !==
        request.identityResolution.canonicalVersion ||
        !Number.isSafeInteger(request.expectedCanonicalVersion) ||
        request.expectedCanonicalVersion < 1))
  ) {
    return actionEvidence(
      request.identityResolution,
      request.requestId,
      'anonymize',
      'blocked',
      ['validation']
    );
  }
  if (request.identityResolution.canonicalState !== 'restricted') {
    return actionEvidence(
      request.identityResolution,
      request.requestId,
      'anonymize',
      'blocked',
      ['conflict']
    );
  }
  const hash = requestHash(hashProvider, 'anonymize', request, audit);
  if (!hash)
    return actionEvidence(
      request.identityResolution,
      request.requestId,
      'anonymize',
      'blocked',
      ['conflict']
    );
  try {
    return await retry(() =>
      options.database.transaction(async (tx) => {
        const existing = await readAction(tx, request.requestId);
        let pendingAction: BookingPrivacyActionRecord | undefined;
        if (existing) {
          if (
            !matchesAction(
              existing,
              'anonymize',
              hash,
              request.identityResolution,
              audit,
              true
            )
          ) {
            return actionEvidence(
              request.identityResolution,
              request.requestId,
              'anonymize',
              'blocked',
              ['conflict']
            );
          }
          if (existing.outcome === 'completed') {
            return actionEvidence(
              request.identityResolution,
              request.requestId,
              'anonymize',
              'completed',
              []
            );
          }
          if (existing.outcome !== 'pending') {
            const blockers = await readActionBlockers(tx, existing.id);
            return actionEvidence(
              request.identityResolution,
              request.requestId,
              'anonymize',
              existing.outcome,
              blockers.length > 0 ? blockers : ['conflict']
            );
          }
          pendingAction = existing;
        }
        const ids = familyIds(request.identityResolution);
        // Every Booking privacy mutation uses action -> resource -> intake ->
        // children -> payment -> hold -> outbox -> dispatch ordering. This
        // matches worker locks and prevents a dispatch/outbox inversion.
        const lockedResources = await lockResourcesForIdentity(tx, ids);
        const intakes = await lockIntakes(tx, ids);
        requireLockedIntakeFamily(intakes, lockedResources);
        if (
          intakes.some((row) => {
            const partyVersion = row.partyVersion;
            return (
              !validateIntakeState(row) ||
              row.privacyState !== 'restricted' ||
              (row.state !== 'prepared' && row.state !== 'confirmed') ||
              !opaque(row.partyId, privateDomainBounds.idCharacters) ||
              typeof partyVersion !== 'number' ||
              !Number.isSafeInteger(partyVersion) ||
              partyVersion < 1 ||
              row.snapshotVersion !== 'booking-reservation-intake-v1' ||
              !sha256(row.snapshotHash) ||
              !row.preparedAt
            );
          })
        ) {
          return actionEvidence(
            request.identityResolution,
            request.requestId,
            'anonymize',
            'blocked',
            ['conflict']
          );
        }
        const intakeIds = intakes.map((row) => row.id);
        const children = await lockChildren(tx, intakeIds);
        const payment = await lockBookingPayments(tx, intakeIds);
        const holds = await lockHolds(tx, ids);
        const communications = await lockBookingCommunications(
          tx,
          ids,
          intakes
        );
        const now = currentDate(clock);
        const actionId = pendingAction?.id ?? idFactory.next();
        // Payment rows contain only immutable schedule, opaque obligation, and
        // settlement/legal evidence.  Keep them linked to the now-anonymized
        // intake for referential integrity; the intake update below removes the
        // only party/identity linkage.  Any malformed or unexpected payment
        // state fails closed before child PII is deleted.
        if (!validPaymentRetentionEvidence(payment, intakeIds)) {
          return actionEvidence(
            request.identityResolution,
            request.requestId,
            'anonymize',
            'blocked',
            ['conflict']
          );
        }
        if (payment.items.some((item) => item.state === 'provisioning')) {
          if (pendingAction) {
            const blockers = await readActionBlockers(tx, pendingAction.id);
            return actionEvidence(
              request.identityResolution,
              request.requestId,
              'anonymize',
              'pending',
              blockers.length > 0 ? blockers : ['conflict']
            );
          }
          await insertAction(tx, {
            id: actionId,
            requestId: request.requestId,
            requestHash: hash,
            operation: 'anonymize',
            outcome: 'pending',
            identity: request.identityResolution,
            audit,
            retainEvidence: true,
            blockers: ['conflict'],
            now
          });
          return actionEvidence(
            request.identityResolution,
            request.requestId,
            'anonymize',
            'pending',
            ['conflict']
          );
        }
        if (holdRowsHaveActive(holds)) {
          if (pendingAction) {
            const blockers = await readActionBlockers(tx, pendingAction.id);
            return actionEvidence(
              request.identityResolution,
              request.requestId,
              'anonymize',
              'pending',
              blockers.length > 0 ? blockers : ['conflict']
            );
          }
          const actionId = idFactory.next();
          await insertAction(tx, {
            id: actionId,
            requestId: request.requestId,
            requestHash: hash,
            operation: 'anonymize',
            outcome: 'blocked',
            identity: request.identityResolution,
            audit,
            retainEvidence: true,
            blockers: ['legal-hold-active'],
            now
          });
          return actionEvidence(
            request.identityResolution,
            request.requestId,
            'anonymize',
            'blocked',
            ['legal-hold-active']
          );
        }
        if (hasProcessingCommunication(communications)) {
          if (pendingAction) {
            const blockers = await readActionBlockers(tx, pendingAction.id);
            return actionEvidence(
              request.identityResolution,
              request.requestId,
              'anonymize',
              'pending',
              blockers.length > 0 ? blockers : ['conflict']
            );
          }
          await insertAction(tx, {
            id: actionId,
            requestId: request.requestId,
            requestHash: hash,
            operation: 'anonymize',
            outcome: 'pending',
            identity: request.identityResolution,
            audit,
            retainEvidence: true,
            blockers: ['conflict'],
            now
          });
          return actionEvidence(
            request.identityResolution,
            request.requestId,
            'anonymize',
            'pending',
            ['conflict']
          );
        }

        const guestsByIntake = new Map(
          children.guests.map((row) => [row.intakeId, row])
        );
        const legalByIntake = new Map<
          string,
          Array<(typeof children.legal)[number]>
        >();
        for (const row of children.legal) {
          const current = legalByIntake.get(row.intakeId) ?? [];
          current.push(row);
          legalByIntake.set(row.intakeId, current);
        }
        for (const intake of intakes) {
          const guest = guestsByIntake.get(intake.id);
          const legalRows = legalByIntake.get(intake.id) ?? [];
          if (!guest || legalRows.length < 1 || legalRows.length > 8) {
            return actionEvidence(
              request.identityResolution,
              request.requestId,
              'anonymize',
              'blocked',
              ['conflict']
            );
          }
        }
        const communicationDispatches =
          privacyCommunicationDispatches(communications);
        for (const dispatch of communicationDispatches) {
          if (!validPrivacyCommunicationState(dispatch.row)) {
            return actionEvidence(
              request.identityResolution,
              request.requestId,
              'anonymize',
              'blocked',
              ['conflict']
            );
          }
        }
        await terminalizeCommunicationJobs(tx, communications, now);
        for (const intake of intakes) {
          const legalRows = legalByIntake.get(intake.id) ?? [];
          await tx.insert(bookingReservationRetainedLegalEvidence).values(
            legalRows.map((row) => ({
              intakeId: row.intakeId,
              requirementCode: row.requirementCode,
              documentCode: row.documentCode,
              versionLabel: row.versionLabel,
              locale: row.locale,
              contentHash: row.contentHash,
              kind: row.kind,
              channel: row.channel,
              occurredAt: row.occurredAt,
              recordedAt: row.recordedAt,
              retainedAt: now
            }))
          );
          // The locked child rows are deleted as one family operation. The
          // retained table receives only the explicit legal-evidence fields.
        }
        // Send-attempt metadata is non-PII delivery evidence and is retained.
        for (const dispatch of communicationDispatches) {
          await updateCommunicationPrivacy(tx, dispatch, 'anonymized', now);
        }
        if (intakeIds.length > 0) {
          await tx
            .delete(bookingReservationGuestSnapshots)
            .where(
              inArray(bookingReservationGuestSnapshots.intakeId, intakeIds)
            );
          await tx
            .delete(bookingReservationSpecialWishes)
            .where(
              inArray(bookingReservationSpecialWishes.intakeId, intakeIds)
            );
          await tx
            .delete(bookingReservationLegalReceiptSnapshots)
            .where(
              inArray(
                bookingReservationLegalReceiptSnapshots.intakeId,
                intakeIds
              )
            );
        }
        for (const intake of intakes) {
          const updated = await tx
            .update(bookingReservationIntakes)
            .set({
              privacyState: 'anonymized',
              partyId: null,
              partyVersion: null,
              snapshotVersion: null,
              snapshot: null,
              anonymizedAt: now,
              lockVersion: intake.lockVersion + 1,
              updatedAt: now
            })
            .where(
              and(
                eq(bookingReservationIntakes.id, intake.id),
                eq(bookingReservationIntakes.privacyState, 'restricted'),
                eq(bookingReservationIntakes.lockVersion, intake.lockVersion)
              )
            );
          if (affectedRowCount(updated) !== 1)
            throw new BookingPrivacyConflict();
        }
        if (intakeIds.length > 0) {
          // The amounts stay as financial evidence; the note is free text and
          // may say something about the guest.
          await tx
            .update(bookingReservationAdjustments)
            .set({ reason: null })
            .where(
              inArray(
                bookingReservationAdjustments.reservationId,
                tx
                  .select({ id: bookingReservations.id })
                  .from(bookingReservations)
                  .where(inArray(bookingReservations.intakeId, intakeIds))
              )
            );
        }
        // No active hold was observed while the family rows were locked. Old
        // inactive mappings are now unnecessary and contain no legal evidence.
        if (ids.length > 0) {
          await tx
            .delete(bookingPartyLegalHoldStates)
            .where(inArray(bookingPartyLegalHoldStates.partyId, ids));
        }
        if (pendingAction) {
          await completePendingAction(
            tx,
            pendingAction,
            'anonymize',
            request,
            hash,
            audit,
            true,
            now
          );
        } else {
          await insertAction(tx, {
            id: actionId,
            requestId: request.requestId,
            requestHash: hash,
            operation: 'anonymize',
            outcome: 'completed',
            identity: request.identityResolution,
            audit,
            retainEvidence: true,
            now
          });
        }
        return actionEvidence(
          request.identityResolution,
          request.requestId,
          'anonymize',
          'completed',
          []
        );
      })
    );
  } catch (error) {
    if (error instanceof BookingPrivacyConflict) {
      return actionEvidence(
        request.identityResolution,
        request.requestId,
        'anonymize',
        'blocked',
        ['conflict']
      );
    }
    return actionEvidence(
      request.identityResolution,
      request.requestId,
      'anonymize',
      'unavailable',
      ['participant-unavailable']
    );
  }
}

export function createBookingPrivacyRepository(
  options: BookingPrivacyRepositoryOptions
): BookingPrivacyRepository {
  if (
    !opaque(options.legalHoldReasonCode, 64) ||
    !LEGAL_HOLD_REASON.test(options.legalHoldReasonCode)
  ) {
    throw new Error('Booking legal-hold reason policy is invalid.');
  }
  const clock = options.clock ?? { now: () => new Date() };
  const idFactory = options.idFactory ?? { next: () => randomUUID() };
  const hashProvider = options.hashProvider ?? {
    hash(value: string) {
      return createHash('sha256').update(value, 'utf8').digest('hex');
    }
  };
  const repository: BookingPrivacyRepository = {
    async inspect(identity) {
      const validIdentity = validateDataSubjectIdentityResolution(identity);
      try {
        return await retry(() => inspectOnce(options.database, validIdentity));
      } catch {
        return inspection(validIdentity, {
          available: false,
          subjectExists: true,
          restricted: false,
          legalHold: false,
          blockerCodes: ['participant-unavailable']
        });
      }
    },
    async export(request, audit) {
      request = validatePrivacyRequest(request);
      if (!validAudit(audit) || !validExportBounds(request)) {
        return exportResult(
          request.identityResolution,
          request.requestId,
          'blocked',
          ['validation']
        );
      }
      const hash = requestHash(hashProvider, 'export', request, audit);
      if (!hash)
        return exportResult(
          request.identityResolution,
          request.requestId,
          'blocked',
          ['conflict']
        );
      try {
        return await retry(() =>
          options.database.transaction(async (tx) => {
            const existing = await readAction(tx, request.requestId);
            if (existing) {
              if (
                !matchesAction(
                  existing,
                  'export',
                  hash,
                  request.identityResolution,
                  audit,
                  null
                )
              ) {
                return exportResult(
                  request.identityResolution,
                  request.requestId,
                  'blocked',
                  ['conflict']
                );
              }
              if (existing.outcome !== 'completed') {
                const blockers = await readActionBlockers(tx, existing.id);
                return exportResult(
                  request.identityResolution,
                  request.requestId,
                  existing.outcome,
                  blockers.length > 0 ? blockers : ['conflict']
                );
              }
              return exportRows(tx, request.identityResolution, request);
            }
            const exported = await exportRows(
              tx,
              request.identityResolution,
              request
            );
            if (!exported.completed) return exported;
            const now = currentDate(clock);
            await insertAction(tx, {
              id: idFactory.next(),
              requestId: request.requestId,
              requestHash: hash,
              operation: 'export',
              outcome: 'completed',
              identity: request.identityResolution,
              audit,
              retainEvidence: null,
              now
            });
            return exported;
          })
        );
      } catch {
        return exportResult(
          request.identityResolution,
          request.requestId,
          'unavailable',
          ['participant-unavailable']
        );
      }
    },
    restrict(request, audit) {
      return mutate(
        options,
        'restrict',
        request,
        audit,
        clock,
        idFactory,
        hashProvider
      );
    },
    anonymize(request, audit) {
      return anonymize(options, request, audit, clock, idFactory, hashProvider);
    },
    placeLegalHold(request, audit) {
      return mutate(
        options,
        'place-legal-hold',
        request,
        audit,
        clock,
        idFactory,
        hashProvider
      );
    },
    releaseLegalHold(request, audit) {
      return mutate(
        options,
        'release-legal-hold',
        request,
        audit,
        clock,
        idFactory,
        hashProvider
      );
    }
  };
  return Object.freeze(repository);
}
