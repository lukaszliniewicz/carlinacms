import { and, asc, eq, inArray } from 'drizzle-orm';
import { createHash, randomUUID } from 'node:crypto';
import { privateDomainBounds } from '@carlinacms/core/private-domain-capabilities';
import {
  validateDataSubjectIdentityResolution,
  type DataSubjectActionEvidenceV2,
  type DataSubjectExportRecord,
  type DataSubjectExportResultV2,
  type DataSubjectIdentityResolution,
  type DataSubjectInspectionV2,
  type DataSubjectRetentionAuditReferenceV2,
  type DataSubjectRetentionExecutionContext,
  type DataSubjectRetentionParticipantExportRequestV2,
  type RetentionBlockerCode,
  type RetentionCompletionOutcome
} from '@carlinacms/core/data-subject-retention';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import {
  consentDocumentReceipts,
  consentLegalHoldStates,
  consentPrivacyActionBlockers,
  consentPrivacyActions,
  consentPurposeEvents,
  consentSubjects
} from './db-schema';
import type { ConsentDatabase } from './database';
import {
  canonicalizeConsentPrivacyRequest,
  type ConsentClock,
  type ConsentPrivacyActionRecord,
  type ConsentPrivacyHashProvider,
  type ConsentPrivacyRepository,
  type ConsentPrivacyRepositoryOptions,
  type ConsentPrivacyRequest
} from './contracts';
import type { ConsentPrivacyOperation } from '../types';
import { isRetryableConsentDatabaseError } from './database-errors';

type ConsentTransaction = Parameters<
  Parameters<ConsentDatabase['transaction']>[0]
>[0];
type PrivacyActionRow = typeof consentPrivacyActions.$inferSelect;
const MAX_TRANSACTION_ATTEMPTS = 3;
const MAX_TEXT = privateDomainBounds.exportJsonStringCharacters;

class ConsentPrivacyConflict extends Error {}
class ConsentPrivacyExportBoundExceeded extends Error {}

function opaque(value: unknown, max: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= max &&
    value.trim() === value &&
    // eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
    !/[\u0000-\u001f\u007f]/u.test(value)
  );
}

function sha256(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);
}

function currentDate(clock: ConsentClock): Date {
  const value = clock.now();
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new Error('Consent privacy clock is invalid.');
  }
  return value;
}

function familyIds(identity: DataSubjectIdentityResolution): readonly string[] {
  return [...new Set(identity.memberSubjectIds)].sort((left, right) =>
    left.localeCompare(right)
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
    participantId: 'consent',
    ...identityEvidence(identity),
    ...values,
    blockerCodes: Object.freeze([...values.blockerCodes])
  });
}

function actionEvidence(
  identity: DataSubjectIdentityResolution,
  requestId: string,
  operation: Exclude<ConsentPrivacyOperation, 'export'>,
  outcome: RetentionCompletionOutcome,
  blockerCodes: readonly RetentionBlockerCode[]
): DataSubjectActionEvidenceV2 {
  return Object.freeze({
    participantId: 'consent',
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
    participantId: 'consent',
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
    throw new ConsentPrivacyExportBoundExceeded();
  }
  return value;
}

function dateText(value: Date): string {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new ConsentPrivacyExportBoundExceeded();
  }
  return value.toISOString();
}

type JsonField = string | number | boolean | null;
function fields(entries: readonly [string, JsonField | undefined][]): {
  readonly [key: string]: JsonField;
} {
  const result: Record<string, JsonField> = Object.create(null) as Record<
    string,
    JsonField
  >;
  for (const [key, value] of entries)
    if (value !== undefined) result[key] = value;
  return Object.freeze(result);
}

function actionRecord(row: PrivacyActionRow): ConsentPrivacyActionRecord {
  return Object.freeze({
    id: row.id,
    requestId: row.requestId,
    requestHash: row.requestHash,
    operation: row.operation as ConsentPrivacyActionRecord['operation'],
    outcome: row.outcome as ConsentPrivacyActionRecord['outcome'],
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
  tx: ConsentTransaction,
  requestId: string
): Promise<ConsentPrivacyActionRecord | undefined> {
  const rows = await tx
    .select()
    .from(consentPrivacyActions)
    .where(eq(consentPrivacyActions.requestId, requestId))
    .limit(1)
    .for('update');
  return rows[0] ? actionRecord(rows[0]) : undefined;
}

async function readActionBlockers(
  tx: ConsentTransaction,
  actionId: string
): Promise<readonly RetentionBlockerCode[]> {
  const rows = await tx
    .select({ blockerCode: consentPrivacyActionBlockers.blockerCode })
    .from(consentPrivacyActionBlockers)
    .where(eq(consentPrivacyActionBlockers.actionId, actionId))
    .orderBy(asc(consentPrivacyActionBlockers.blockerCode));
  return Object.freeze(
    rows.map((row) => row.blockerCode as RetentionBlockerCode)
  );
}

function matchesAction(
  action: ConsentPrivacyActionRecord,
  operation: ConsentPrivacyOperation,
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
  tx: ConsentTransaction,
  input: {
    readonly id: string;
    readonly requestId: string;
    readonly requestHash: string;
    readonly operation: ConsentPrivacyOperation;
    readonly outcome: RetentionCompletionOutcome;
    readonly identity: DataSubjectIdentityResolution;
    readonly audit: DataSubjectRetentionAuditReferenceV2;
    readonly retainEvidence: boolean | null;
    readonly blockers?: readonly RetentionBlockerCode[];
    readonly now: Date;
  }
): Promise<void> {
  await tx.insert(consentPrivacyActions).values({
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
    await tx.insert(consentPrivacyActionBlockers).values(
      input.blockers.map((blockerCode) => ({
        actionId: input.id,
        blockerCode,
        createdAt: input.now
      }))
    );
  }
}

function validAudit(audit: DataSubjectRetentionAuditReferenceV2): boolean {
  return (
    audit?.surface === 'admin' &&
    opaque(audit.actorId, 120) &&
    opaque(
      audit.auditCorrelationId,
      privateDomainBounds.correlationIdCharacters
    )
  );
}

function requestHash(
  provider: ConsentPrivacyHashProvider,
  operation: ConsentPrivacyOperation,
  request: ConsentPrivacyRequest,
  audit: DataSubjectRetentionAuditReferenceV2,
  legalHoldReasonCode?: ConsentPrivacyRepositoryOptions['legalHoldReasonCode']
): string | null {
  const value = provider.hash(
    canonicalizeConsentPrivacyRequest(
      operation,
      request,
      audit,
      legalHoldReasonCode
    )
  );
  return sha256(value) ? value : null;
}

async function inspectOnce(
  database: ConsentDatabase,
  identity: DataSubjectIdentityResolution
): Promise<DataSubjectInspectionV2> {
  const ids = familyIds(identity);
  return database.transaction(async (tx) => {
    const subjectRows = await tx
      .select({ state: consentSubjects.state })
      .from(consentSubjects)
      .where(inArray(consentSubjects.partyId, ids))
      .orderBy(asc(consentSubjects.partyId), asc(consentSubjects.id))
      .for('update');
    const holdRows = await tx
      .select({ active: consentLegalHoldStates.active })
      .from(consentLegalHoldStates)
      .where(inArray(consentLegalHoldStates.partyId, ids))
      .orderBy(asc(consentLegalHoldStates.partyId))
      .for('update');
    return inspection(identity, {
      available: true,
      // The upstream resolver proved the identity. Zero local rows is a safe
      // completed no-op, not a global subject-not-found claim.
      subjectExists: true,
      subjectVersion: identity.canonicalVersion,
      restricted: subjectRows.some((row) => row.state === 'restricted'),
      legalHold: holdRows.some((row) => Boolean(row.active)),
      blockerCodes: []
    });
  });
}

async function exportRows(
  tx: ConsentTransaction,
  identity: DataSubjectIdentityResolution,
  request: DataSubjectRetentionParticipantExportRequestV2
): Promise<DataSubjectExportResultV2> {
  const ids = familyIds(identity);
  const subjects = await tx
    .select({
      id: consentSubjects.id,
      state: consentSubjects.state,
      lockVersion: consentSubjects.lockVersion
    })
    .from(consentSubjects)
    .where(inArray(consentSubjects.partyId, ids))
    .orderBy(asc(consentSubjects.id))
    .limit(request.maxRecords + 1)
    .for('update');
  const subjectIds = subjects.map((row) => row.id);
  const receipts =
    subjectIds.length === 0
      ? []
      : await tx
          .select({
            id: consentDocumentReceipts.id,
            subjectId: consentDocumentReceipts.subjectId,
            documentCode: consentDocumentReceipts.documentCode,
            versionLabel: consentDocumentReceipts.versionLabel,
            locale: consentDocumentReceipts.locale,
            contentHash: consentDocumentReceipts.contentHash,
            kind: consentDocumentReceipts.kind,
            channelCode: consentDocumentReceipts.channelCode,
            occurredAt: consentDocumentReceipts.occurredAt
          })
          .from(consentDocumentReceipts)
          .where(inArray(consentDocumentReceipts.subjectId, subjectIds))
          .orderBy(
            asc(consentDocumentReceipts.subjectId),
            asc(consentDocumentReceipts.occurredAt),
            asc(consentDocumentReceipts.id)
          )
          .limit(request.maxRecords + 1)
          .for('update');
  const events =
    subjectIds.length === 0
      ? []
      : await tx
          .select({
            id: consentPurposeEvents.id,
            subjectId: consentPurposeEvents.subjectId,
            purposeId: consentPurposeEvents.purposeId,
            action: consentPurposeEvents.action,
            noticeDocumentCode: consentPurposeEvents.noticeDocumentCode,
            noticeVersionLabel: consentPurposeEvents.noticeVersionLabel,
            noticeLocale: consentPurposeEvents.noticeLocale,
            noticeContentHash: consentPurposeEvents.noticeContentHash,
            channelCode: consentPurposeEvents.channelCode,
            occurredAt: consentPurposeEvents.occurredAt
          })
          .from(consentPurposeEvents)
          .where(inArray(consentPurposeEvents.subjectId, subjectIds))
          .orderBy(
            asc(consentPurposeEvents.subjectId),
            asc(consentPurposeEvents.occurredAt),
            asc(consentPurposeEvents.id)
          )
          .limit(request.maxRecords + 1)
          .for('update');
  if (
    subjects.length > request.maxRecords ||
    receipts.length > request.maxRecords ||
    events.length > request.maxRecords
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
    for (const row of subjects)
      records.push({
        recordType: 'consent.subject',
        recordId: text(row.id),
        fields: fields([
          ['state', text(row.state)],
          ['version', row.lockVersion]
        ])
      });
    for (const row of receipts)
      records.push({
        recordType: 'consent.document-receipt',
        recordId: text(row.id),
        fields: fields([
          ['subjectId', text(row.subjectId)],
          ['documentCode', text(row.documentCode)],
          ['versionLabel', text(row.versionLabel)],
          ['locale', text(row.locale)],
          ['contentHash', text(row.contentHash)],
          ['kind', text(row.kind)],
          ['channel', text(row.channelCode)],
          ['occurredAt', dateText(row.occurredAt)]
        ])
      });
    for (const row of events)
      records.push({
        recordType: 'consent.purpose-event',
        recordId: text(row.id),
        fields: fields([
          ['subjectId', text(row.subjectId)],
          ['purposeId', text(row.purposeId)],
          ['action', text(row.action)],
          [
            'noticeDocumentCode',
            row.noticeDocumentCode === null
              ? undefined
              : text(row.noticeDocumentCode)
          ],
          [
            'noticeVersionLabel',
            row.noticeVersionLabel === null
              ? undefined
              : text(row.noticeVersionLabel)
          ],
          [
            'noticeLocale',
            row.noticeLocale === null ? undefined : text(row.noticeLocale)
          ],
          [
            'noticeContentHash',
            row.noticeContentHash === null
              ? undefined
              : text(row.noticeContentHash)
          ],
          ['channel', text(row.channelCode)],
          ['occurredAt', dateText(row.occurredAt)]
        ])
      });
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
    if (error instanceof ConsentPrivacyExportBoundExceeded) {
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

async function retry<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (
        attempt + 1 < MAX_TRANSACTION_ATTEMPTS &&
        isRetryableConsentDatabaseError(error)
      )
        continue;
      throw error;
    }
  }
  throw new Error('Consent privacy transaction retry bound was exhausted.');
}

export function createConsentPrivacyRepository(
  options: ConsentPrivacyRepositoryOptions
): ConsentPrivacyRepository {
  if (
    !opaque(options.legalHoldReasonCode, 64) ||
    !/^[a-z][a-z0-9-]*$/u.test(options.legalHoldReasonCode)
  ) {
    throw new Error('Consent legal-hold reason policy is invalid.');
  }
  const clock = options.clock ?? { now: () => new Date() };
  const idFactory = options.idFactory ?? { next: () => randomUUID() };
  const hashProvider = options.hashProvider ?? {
    hash(value: string) {
      return createHash('sha256').update(value, 'utf8').digest('hex');
    }
  };

  async function mutation(
    operation: Exclude<ConsentPrivacyOperation, 'export' | 'anonymize'>,
    request: DataSubjectRetentionExecutionContext,
    audit: DataSubjectRetentionAuditReferenceV2
  ): Promise<DataSubjectActionEvidenceV2> {
    if (!validAudit(audit)) {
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
          if (existing)
            return matchesAction(
              existing,
              operation,
              hash,
              request.identityResolution,
              audit,
              null
            ) && existing.outcome === 'completed'
              ? actionEvidence(
                  request.identityResolution,
                  request.requestId,
                  operation,
                  'completed',
                  []
                )
              : actionEvidence(
                  request.identityResolution,
                  request.requestId,
                  operation,
                  'blocked',
                  ['conflict']
                );
          const now = currentDate(clock);
          const ids = familyIds(request.identityResolution);
          const subjects = await tx
            .select({
              id: consentSubjects.id,
              state: consentSubjects.state,
              lockVersion: consentSubjects.lockVersion
            })
            .from(consentSubjects)
            .where(inArray(consentSubjects.partyId, ids))
            .orderBy(asc(consentSubjects.partyId), asc(consentSubjects.id))
            .for('update');

          if (operation === 'restrict') {
            for (const subject of subjects) {
              if (subject.state === 'anonymized')
                throw new ConsentPrivacyConflict();
              if (subject.state === 'active') {
                const updated = await tx
                  .update(consentSubjects)
                  .set({
                    state: 'restricted',
                    lockVersion: subject.lockVersion + 1,
                    updatedAt: now
                  })
                  .where(
                    and(
                      eq(consentSubjects.id, subject.id),
                      eq(consentSubjects.state, 'active'),
                      eq(consentSubjects.lockVersion, subject.lockVersion)
                    )
                  );
                if (affectedRowCount(updated) !== 1)
                  throw new ConsentPrivacyConflict();
              }
            }
            await insertAction(tx, {
              id: idFactory.next(),
              requestId: request.requestId,
              requestHash: hash,
              operation,
              outcome: 'completed',
              identity: request.identityResolution,
              audit,
              retainEvidence: null,
              now
            });
            return actionEvidence(
              request.identityResolution,
              request.requestId,
              operation,
              'completed',
              []
            );
          }

          const actionId = idFactory.next();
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
          const holds = await tx
            .select()
            .from(consentLegalHoldStates)
            .where(inArray(consentLegalHoldStates.partyId, ids))
            .orderBy(asc(consentLegalHoldStates.partyId))
            .for('update');
          const holdsByParty = new Map(holds.map((row) => [row.partyId, row]));
          if (operation === 'place-legal-hold') {
            for (const partyId of ids) {
              const hold = holdsByParty.get(partyId);
              if (!hold) {
                await tx.insert(consentLegalHoldStates).values({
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
                  .update(consentLegalHoldStates)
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
                      eq(consentLegalHoldStates.partyId, partyId),
                      eq(consentLegalHoldStates.active, false),
                      eq(consentLegalHoldStates.lockVersion, hold.lockVersion)
                    )
                  );
                if (affectedRowCount(updated) !== 1)
                  throw new ConsentPrivacyConflict();
              }
            }
          } else {
            for (const hold of holds.filter((value) => Boolean(value.active))) {
              const updated = await tx
                .update(consentLegalHoldStates)
                .set({
                  active: false,
                  releasedActionId: actionId,
                  releasedAt: now,
                  lockVersion: hold.lockVersion + 1,
                  updatedAt: now
                })
                .where(
                  and(
                    eq(consentLegalHoldStates.partyId, hold.partyId),
                    eq(consentLegalHoldStates.active, true),
                    eq(consentLegalHoldStates.lockVersion, hold.lockVersion)
                  )
                );
              if (affectedRowCount(updated) !== 1)
                throw new ConsentPrivacyConflict();
            }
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
      if (error instanceof ConsentPrivacyConflict) {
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

  const repository: ConsentPrivacyRepository = {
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
      if (!validAudit(audit)) {
        return exportResult(
          request.identityResolution,
          request.requestId,
          'blocked',
          ['conflict']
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
            if (existing)
              return exportResult(
                request.identityResolution,
                request.requestId,
                'blocked',
                ['conflict']
              );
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
      return mutation('restrict', request, audit);
    },

    async anonymize(request, audit) {
      if (!validAudit(audit) || request.retainEvidence !== true) {
        return actionEvidence(
          request.identityResolution,
          request.requestId,
          'anonymize',
          'blocked',
          ['validation']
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
              const blockers = await readActionBlockers(tx, existing.id);
              return actionEvidence(
                request.identityResolution,
                request.requestId,
                'anonymize',
                existing.outcome,
                blockers.length > 0 ? blockers : ['conflict']
              );
            }
            if (
              request.identityResolution.canonicalState !== 'restricted' ||
              (request.expectedCanonicalVersion !== undefined &&
                request.expectedCanonicalVersion !==
                  request.identityResolution.canonicalVersion)
            ) {
              return actionEvidence(
                request.identityResolution,
                request.requestId,
                'anonymize',
                'blocked',
                ['conflict']
              );
            }
            const now = currentDate(clock);
            const ids = familyIds(request.identityResolution);
            const subjects = await tx
              .select({
                id: consentSubjects.id,
                state: consentSubjects.state,
                lockVersion: consentSubjects.lockVersion
              })
              .from(consentSubjects)
              .where(inArray(consentSubjects.partyId, ids))
              .orderBy(asc(consentSubjects.partyId), asc(consentSubjects.id))
              .for('update');
            const holds = await tx
              .select({ active: consentLegalHoldStates.active })
              .from(consentLegalHoldStates)
              .where(inArray(consentLegalHoldStates.partyId, ids))
              .orderBy(asc(consentLegalHoldStates.partyId))
              .for('update');
            if (holds.some((hold) => Boolean(hold.active))) {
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
            if (subjects.some((subject) => subject.state !== 'restricted')) {
              return actionEvidence(
                request.identityResolution,
                request.requestId,
                'anonymize',
                'blocked',
                ['conflict']
              );
            }
            for (const subject of subjects) {
              const updated = await tx
                .update(consentSubjects)
                .set({
                  partyId: null,
                  tokenHash: null,
                  tokenKeyId: null,
                  state: 'anonymized',
                  lockVersion: subject.lockVersion + 1,
                  updatedAt: now
                })
                .where(
                  and(
                    eq(consentSubjects.id, subject.id),
                    eq(consentSubjects.state, 'restricted'),
                    eq(consentSubjects.lockVersion, subject.lockVersion)
                  )
                );
              if (affectedRowCount(updated) !== 1)
                throw new ConsentPrivacyConflict();
            }
            await insertAction(tx, {
              id: idFactory.next(),
              requestId: request.requestId,
              requestHash: hash,
              operation: 'anonymize',
              outcome: 'completed',
              identity: request.identityResolution,
              audit,
              retainEvidence: true,
              now
            });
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
        if (error instanceof ConsentPrivacyConflict) {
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
    },

    placeLegalHold(request, audit) {
      return mutation('place-legal-hold', request, audit);
    },

    releaseLegalHold(request, audit) {
      return mutation('release-legal-hold', request, audit);
    }
  };
  return Object.freeze(repository);
}
