import { and, asc, desc, eq, isNull, lte, or } from 'drizzle-orm';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import { privateDomainBounds } from '@carlinacms/core/private-domain-capabilities';
import {
  consentDocumentLocalizations,
  consentDocumentReceipts,
  consentDocuments,
  consentDocumentVersions,
  consentPurposeEvents,
  consentPurposes,
  consentSubjects
} from './db-schema';
import type { ConsentDatabase } from './database';
import {
  projectConsentPurposeState,
  type ConsentDocumentLocalizationRecord,
  type ConsentDocumentReceiptRecord,
  type ConsentEvidenceRepository,
  type ConsentEvidenceRepositoryOptions,
  type ConsentPurposeEventRecord,
  type ConsentRecordDocumentReceiptRequest,
  type ConsentRecordPurposeEventRequest,
  type ConsentSubjectRecord,
  type ConsentWriteOutcome
} from './contracts';
import { isDuplicateKeyError } from '@carlinacms/sveltekit/server/db/errors';
import { isRetryableConsentDatabaseError } from './database-errors';

type ConsentTransaction = Parameters<
  Parameters<ConsentDatabase['transaction']>[0]
>[0];
const MAX_TRANSACTION_ATTEMPTS = 3;

function sameDate(left: Date, right: Date): boolean {
  return (
    left instanceof Date &&
    right instanceof Date &&
    left.getTime() === right.getTime()
  );
}

function subjectRecord(
  row: typeof consentSubjects.$inferSelect
): ConsentSubjectRecord {
  return Object.freeze({
    id: row.id,
    tokenHash: row.tokenHash,
    tokenKeyId: row.tokenKeyId,
    partyId: row.partyId,
    state: row.state as ConsentSubjectRecord['state'],
    lockVersion: row.lockVersion,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  });
}

function localizationRecord(row: {
  readonly id: string;
  readonly versionId: string;
  readonly documentCode: string;
  readonly versionLabel: string;
  readonly locale: string;
  readonly title: string;
  readonly bodyHtml: string;
  readonly contentHash: string;
  readonly lockVersion: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}): ConsentDocumentLocalizationRecord {
  return Object.freeze({ ...row }) as ConsentDocumentLocalizationRecord;
}

function receiptRecord(
  row: typeof consentDocumentReceipts.$inferSelect
): ConsentDocumentReceiptRecord {
  return Object.freeze({
    id: row.id,
    subjectId: row.subjectId,
    documentLocalizationId: row.documentLocalizationId,
    documentCode: row.documentCode,
    versionLabel: row.versionLabel,
    locale: row.locale,
    contentHash: row.contentHash,
    kind: row.kind as ConsentDocumentReceiptRecord['kind'],
    channelCode: row.channelCode as ConsentDocumentReceiptRecord['channelCode'],
    requestId: row.requestId,
    correlationId: row.correlationId,
    occurredAt: row.occurredAt,
    createdAt: row.createdAt
  }) as ConsentDocumentReceiptRecord;
}

function purposeEventRecord(
  row: typeof consentPurposeEvents.$inferSelect
): ConsentPurposeEventRecord {
  const hasNotice = row.documentLocalizationId !== null;
  return Object.freeze({
    id: row.id,
    subjectId: row.subjectId,
    purposeId: row.purposeId,
    action: row.action as ConsentPurposeEventRecord['action'],
    notice: hasNotice
      ? Object.freeze({
          documentCode: row.noticeDocumentCode!,
          versionLabel: row.noticeVersionLabel!,
          locale: row.noticeLocale!,
          contentHash: row.noticeContentHash!
        })
      : null,
    channelCode: row.channelCode as ConsentPurposeEventRecord['channelCode'],
    requestId: row.requestId,
    subjectSequence: row.subjectSequence,
    occurredAt: row.occurredAt,
    createdAt: row.createdAt
  }) as ConsentPurposeEventRecord;
}

async function selectSubject(
  database: ConsentDatabase | ConsentTransaction,
  subjectId: string,
  lock = false
): Promise<ConsentSubjectRecord | undefined> {
  let query = database
    .select()
    .from(consentSubjects)
    .where(eq(consentSubjects.id, subjectId))
    .limit(1);
  if (lock) query = query.for('update') as typeof query;
  const rows = await query;
  return rows[0] ? subjectRecord(rows[0]) : undefined;
}

async function selectPublishedLocalization(
  database: ConsentDatabase | ConsentTransaction,
  documentCode: string,
  locale: string,
  at: Date,
  localizationId?: string
): Promise<ConsentDocumentLocalizationRecord | null> {
  const conditions = [
    eq(consentDocuments.code, documentCode),
    eq(consentDocuments.enabled, true),
    eq(consentDocumentVersions.state, 'published'),
    eq(consentDocumentLocalizations.locale, locale),
    lte(consentDocumentVersions.publishedAt, at),
    or(
      isNull(consentDocumentVersions.effectiveAt),
      lte(consentDocumentVersions.effectiveAt, at)
    )!
  ];
  if (localizationId)
    conditions.push(eq(consentDocumentLocalizations.id, localizationId));
  const rows = await database
    .select({
      id: consentDocumentLocalizations.id,
      versionId: consentDocumentLocalizations.versionId,
      documentCode: consentDocuments.code,
      versionLabel: consentDocumentVersions.versionLabel,
      locale: consentDocumentLocalizations.locale,
      title: consentDocumentLocalizations.title,
      bodyHtml: consentDocumentLocalizations.bodyHtml,
      contentHash: consentDocumentLocalizations.contentHash,
      lockVersion: consentDocumentLocalizations.lockVersion,
      createdAt: consentDocumentLocalizations.createdAt,
      updatedAt: consentDocumentLocalizations.updatedAt
    })
    .from(consentDocumentLocalizations)
    .innerJoin(
      consentDocumentVersions,
      eq(consentDocumentVersions.id, consentDocumentLocalizations.versionId)
    )
    .innerJoin(
      consentDocuments,
      eq(consentDocuments.id, consentDocumentVersions.documentId)
    )
    .where(and(...conditions))
    .orderBy(
      desc(consentDocumentVersions.effectiveAt),
      desc(consentDocumentVersions.publishedAt),
      asc(consentDocumentVersions.id)
    )
    .limit(1);
  return rows[0] ? localizationRecord(rows[0]) : null;
}

async function selectPublishedLocalizationVersion(
  database: ConsentDatabase | ConsentTransaction,
  documentCode: string,
  versionLabel: string,
  locale: string,
  at: Date
): Promise<ConsentDocumentLocalizationRecord | null> {
  const rows = await database
    .select({
      id: consentDocumentLocalizations.id,
      versionId: consentDocumentLocalizations.versionId,
      documentCode: consentDocuments.code,
      versionLabel: consentDocumentVersions.versionLabel,
      locale: consentDocumentLocalizations.locale,
      title: consentDocumentLocalizations.title,
      bodyHtml: consentDocumentLocalizations.bodyHtml,
      contentHash: consentDocumentLocalizations.contentHash,
      lockVersion: consentDocumentLocalizations.lockVersion,
      createdAt: consentDocumentLocalizations.createdAt,
      updatedAt: consentDocumentLocalizations.updatedAt
    })
    .from(consentDocumentLocalizations)
    .innerJoin(
      consentDocumentVersions,
      eq(consentDocumentVersions.id, consentDocumentLocalizations.versionId)
    )
    .innerJoin(
      consentDocuments,
      eq(consentDocuments.id, consentDocumentVersions.documentId)
    )
    .where(
      and(
        eq(consentDocuments.code, documentCode),
        eq(consentDocuments.enabled, true),
        eq(consentDocumentVersions.versionLabel, versionLabel),
        eq(consentDocumentVersions.state, 'published'),
        eq(consentDocumentLocalizations.locale, locale),
        lte(consentDocumentVersions.publishedAt, at),
        or(
          isNull(consentDocumentVersions.effectiveAt),
          lte(consentDocumentVersions.effectiveAt, at)
        )!
      )
    )
    .limit(1);
  return rows[0] ? localizationRecord(rows[0]) : null;
}

function sameLocalization(
  left: ConsentDocumentLocalizationRecord,
  right: ConsentDocumentLocalizationRecord
): boolean {
  return (
    left.id === right.id &&
    left.versionId === right.versionId &&
    left.documentCode === right.documentCode &&
    left.versionLabel === right.versionLabel &&
    left.locale === right.locale &&
    left.contentHash === right.contentHash
  );
}

function receiptMatches(
  row: ConsentDocumentReceiptRecord,
  request: ConsentRecordDocumentReceiptRequest
): boolean {
  return (
    row.id === request.id &&
    row.subjectId === request.subjectId &&
    row.documentLocalizationId === request.localization.id &&
    row.documentCode === request.localization.documentCode &&
    row.versionLabel === request.localization.versionLabel &&
    row.locale === request.localization.locale &&
    row.contentHash === request.localization.contentHash &&
    row.kind === request.kind &&
    row.channelCode === request.channelCode &&
    row.requestId === request.requestId &&
    row.correlationId === request.correlationId &&
    sameDate(row.occurredAt, request.occurredAt)
  );
}

function eventMatches(
  row: ConsentPurposeEventRecord,
  request: ConsentRecordPurposeEventRequest
): boolean {
  const notice = request.notice ?? null;
  const rowNotice = row.notice ?? null;
  return (
    row.id === request.id &&
    row.subjectId === request.subjectId &&
    row.purposeId === request.purposeId &&
    row.action === request.action &&
    row.channelCode === request.channelCode &&
    row.requestId === request.requestId &&
    sameDate(row.occurredAt, request.occurredAt) &&
    ((rowNotice === null && notice === null) ||
      (rowNotice !== null &&
        notice !== null &&
        rowNotice.documentCode === notice.documentCode &&
        rowNotice.versionLabel === notice.versionLabel &&
        rowNotice.locale === notice.locale &&
        rowNotice.contentHash === notice.contentHash))
  );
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
  throw new Error('Consent transaction retry bound was exhausted.');
}

async function readExistingReceipt(
  database: ConsentDatabase | ConsentTransaction,
  requestId: string
): Promise<ConsentDocumentReceiptRecord | undefined> {
  const rows = await database
    .select()
    .from(consentDocumentReceipts)
    .where(eq(consentDocumentReceipts.requestId, requestId))
    .limit(1);
  return rows[0] ? receiptRecord(rows[0]) : undefined;
}

async function readExistingEvent(
  database: ConsentDatabase | ConsentTransaction,
  requestId: string
): Promise<ConsentPurposeEventRecord | undefined> {
  const rows = await database
    .select()
    .from(consentPurposeEvents)
    .where(eq(consentPurposeEvents.requestId, requestId))
    .limit(1);
  return rows[0] ? purposeEventRecord(rows[0]) : undefined;
}

async function nextSubjectEventSequence(
  database: ConsentDatabase | ConsentTransaction,
  subjectId: string
): Promise<number> {
  const rows = await database
    .select({ subjectSequence: consentPurposeEvents.subjectSequence })
    .from(consentPurposeEvents)
    .where(eq(consentPurposeEvents.subjectId, subjectId))
    .orderBy(desc(consentPurposeEvents.subjectSequence))
    .limit(1);
  const next = (rows[0]?.subjectSequence ?? 0) + 1;
  if (!Number.isSafeInteger(next) || next < 1) {
    throw new Error('Consent subject event sequence is exhausted.');
  }
  return next;
}

export function createConsentEvidenceRepository(
  options: ConsentEvidenceRepositoryOptions
): ConsentEvidenceRepository {
  const repository: ConsentEvidenceRepository = {
    async readDocumentReceipt(requestId) {
      const receipt = await readExistingReceipt(options.database, requestId);
      return receipt ?? null;
    },

    readPublishedDocument(request) {
      return selectPublishedLocalization(
        options.database,
        request.documentCode,
        request.locale,
        request.at
      );
    },

    readPublishedDocumentVersion(request) {
      return selectPublishedLocalizationVersion(
        options.database,
        request.documentCode,
        request.versionLabel,
        request.locale,
        request.at
      );
    },

    async createSubject(request) {
      const execute = async () =>
        retry(() =>
          options.database.transaction(async (tx) => {
            const existing = await selectSubject(tx, request.subjectId, true);
            if (existing) {
              const same =
                existing.partyId === (request.partyId ?? null) &&
                existing.tokenHash ===
                  (request.protectedToken?.tokenHash ?? null) &&
                existing.tokenKeyId ===
                  (request.protectedToken?.tokenKeyId ?? null);
              return {
                outcome: same ? 'replayed' : 'conflict',
                subject: same ? existing : undefined
              } as const;
            }
            const current = options.clock?.now() ?? new Date();
            await tx.insert(consentSubjects).values({
              id: request.subjectId,
              partyId: request.partyId ?? null,
              tokenHash: request.protectedToken?.tokenHash ?? null,
              tokenKeyId: request.protectedToken?.tokenKeyId ?? null,
              state: 'active',
              lockVersion: 1,
              createdAt: current,
              updatedAt: current
            });
            const created = await selectSubject(tx, request.subjectId, true);
            return { outcome: 'created', subject: created } as const;
          })
        );
      try {
        return await execute();
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        const existing = await selectSubject(
          options.database,
          request.subjectId
        );
        const same =
          existing?.partyId === (request.partyId ?? null) &&
          existing?.tokenHash === (request.protectedToken?.tokenHash ?? null) &&
          existing?.tokenKeyId === (request.protectedToken?.tokenKeyId ?? null);
        return {
          outcome: (same ? 'replayed' : 'conflict') as ConsentWriteOutcome,
          subject: same ? existing : undefined
        };
      }
    },

    async bindSubject(request) {
      return retry(() =>
        options.database.transaction(async (tx) => {
          const existing = await selectSubject(tx, request.subjectId, true);
          if (!existing) return { outcome: 'not-found' } as const;
          if (existing.state !== 'active')
            return { outcome: 'conflict' } as const;
          if (existing.partyId === request.partyId) {
            return { outcome: 'replayed', subject: existing } as const;
          }
          if (
            existing.partyId !== null ||
            existing.lockVersion !== request.expectedLockVersion
          ) {
            return { outcome: 'conflict' } as const;
          }
          const current = options.clock?.now() ?? new Date();
          const updated = await tx
            .update(consentSubjects)
            .set({
              partyId: request.partyId,
              lockVersion: existing.lockVersion + 1,
              updatedAt: current
            })
            .where(
              and(
                eq(consentSubjects.id, existing.id),
                eq(consentSubjects.lockVersion, existing.lockVersion),
                isNull(consentSubjects.partyId),
                eq(consentSubjects.state, 'active')
              )
            );
          if (affectedRowCount(updated) !== 1)
            return { outcome: 'conflict' } as const;
          return {
            outcome: 'created',
            subject: await selectSubject(tx, existing.id, true)
          } as const;
        })
      );
    },

    async recordDocumentReceipt(request) {
      const execute = () =>
        retry(() =>
          options.database.transaction(async (tx) => {
            const replay = await readExistingReceipt(tx, request.requestId);
            if (replay)
              return {
                outcome: receiptMatches(replay, request)
                  ? 'replayed'
                  : 'conflict',
                receipt: receiptMatches(replay, request) ? replay : undefined
              } as const;
            const subject = await selectSubject(tx, request.subjectId, true);
            if (!subject) return { outcome: 'not-found' } as const;
            if (subject.state !== 'active')
              return { outcome: 'conflict' } as const;
            const localization = await selectPublishedLocalization(
              tx,
              request.localization.documentCode,
              request.localization.locale,
              request.occurredAt,
              request.localization.id
            );
            if (
              !localization ||
              !sameLocalization(localization, request.localization)
            ) {
              return { outcome: 'conflict' } as const;
            }
            await tx.insert(consentDocumentReceipts).values({
              id: request.id,
              subjectId: request.subjectId,
              documentLocalizationId: request.localization.id,
              documentCode: request.localization.documentCode,
              versionLabel: request.localization.versionLabel,
              locale: request.localization.locale,
              contentHash: request.localization.contentHash,
              kind: request.kind,
              channelCode: request.channelCode,
              requestId: request.requestId,
              correlationId: request.correlationId,
              occurredAt: request.occurredAt
            });
            return {
              outcome: 'created',
              receipt: await readExistingReceipt(tx, request.requestId)
            } as const;
          })
        );
      try {
        return await execute();
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        const replay = await readExistingReceipt(
          options.database,
          request.requestId
        );
        return {
          outcome:
            replay && receiptMatches(replay, request) ? 'replayed' : 'conflict',
          receipt:
            replay && receiptMatches(replay, request) ? replay : undefined
        };
      }
    },

    async recordPurposeEvent(request) {
      const execute = () =>
        retry(() =>
          options.database.transaction(async (tx) => {
            const replay = await readExistingEvent(tx, request.requestId);
            if (replay)
              return {
                outcome: eventMatches(replay, request)
                  ? 'replayed'
                  : 'conflict',
                event: eventMatches(replay, request) ? replay : undefined
              } as const;
            const subject = await selectSubject(tx, request.subjectId, true);
            if (!subject) return { outcome: 'not-found' } as const;
            if (
              subject.state === 'anonymized' ||
              (subject.state === 'restricted' && request.action === 'granted')
            ) {
              return { outcome: 'conflict' } as const;
            }
            const purposes = await tx
              .select({
                id: consentPurposes.id,
                active: consentPurposes.active
              })
              .from(consentPurposes)
              .where(eq(consentPurposes.id, request.purposeId))
              .limit(1)
              .for('update');
            const purpose = purposes[0];
            if (!purpose) return { outcome: 'not-found' } as const;
            if (request.action === 'granted' && !purpose.active)
              return { outcome: 'conflict' } as const;
            const notice = request.notice ?? null;
            if (request.action === 'granted' && notice === null)
              return { outcome: 'conflict' } as const;
            if (notice) {
              const currentNotice = await selectPublishedLocalization(
                tx,
                notice.documentCode,
                notice.locale,
                request.occurredAt,
                notice.id
              );
              if (!currentNotice || !sameLocalization(currentNotice, notice)) {
                return { outcome: 'conflict' } as const;
              }
            }
            const subjectSequence = await nextSubjectEventSequence(
              tx,
              request.subjectId
            );
            await tx.insert(consentPurposeEvents).values({
              id: request.id,
              subjectId: request.subjectId,
              purposeId: request.purposeId,
              action: request.action,
              documentLocalizationId: notice?.id ?? null,
              noticeDocumentCode: notice?.documentCode ?? null,
              noticeVersionLabel: notice?.versionLabel ?? null,
              noticeLocale: notice?.locale ?? null,
              noticeContentHash: notice?.contentHash ?? null,
              channelCode: request.channelCode,
              requestId: request.requestId,
              subjectSequence,
              occurredAt: request.occurredAt
            });
            return {
              outcome: 'created',
              event: await readExistingEvent(tx, request.requestId)
            } as const;
          })
        );
      try {
        return await execute();
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        const replay = await readExistingEvent(
          options.database,
          request.requestId
        );
        return {
          outcome:
            replay && eventMatches(replay, request) ? 'replayed' : 'conflict',
          event: replay && eventMatches(replay, request) ? replay : undefined
        };
      }
    },

    async readPurposeState(subjectId) {
      if (!(await selectSubject(options.database, subjectId))) return null;
      const rows = await options.database
        .select()
        .from(consentPurposeEvents)
        .where(eq(consentPurposeEvents.subjectId, subjectId))
        .orderBy(
          asc(consentPurposeEvents.purposeId),
          asc(consentPurposeEvents.occurredAt),
          asc(consentPurposeEvents.subjectSequence)
        )
        .limit(privateDomainBounds.exportRecords + 1);
      if (rows.length > privateDomainBounds.exportRecords) {
        throw new Error(
          'Consent purpose-state projection exceeds the supported bound.'
        );
      }
      return projectConsentPurposeState(rows.map(purposeEventRecord));
    }
  };
  return Object.freeze(repository);
}
