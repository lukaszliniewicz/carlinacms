import { and, asc, desc, eq, inArray, isNull, lte, or } from 'drizzle-orm';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import { auditEvents } from '@carlinacms/sveltekit/server/db/schema/core';
import { randomUUID } from 'node:crypto';
import {
  consentDocumentLocalizations,
  consentDocuments,
  consentDocumentVersions,
  consentPreferenceActions,
  consentPurposeEvents,
  consentPurposes,
  consentSubjects
} from './db-schema';
import { ambientTransaction } from '@carlinacms/sveltekit/server/db/ambient-transaction';
import { retryTransaction } from '@carlinacms/sveltekit/server/db/transaction-retry';
import type { ConsentDatabase } from './database';
import { isDuplicateKeyError } from '@carlinacms/sveltekit/server/db/errors';
import { isRetryableConsentDatabaseError } from './database-errors';
import {
  computeConsentContentHash,
  type ConsentCatalogueAdminActor,
  type ConsentCatalogueAdminRepository,
  type ConsentCatalogueChanged,
  type ConsentCatalogueDocumentInput,
  type ConsentCataloguePublishRequest,
  type ConsentCatalogueRepository,
  type ConsentCatalogueSnapshot,
  type ConsentCatalogueVersionInput,
  type ConsentDocumentLocalizationRecord,
  type ConsentDocumentRecord,
  type ConsentDocumentVersionRecord,
  type ConsentPreferenceActionRecord,
  type ConsentPreferencePolicy,
  type ConsentPreferencePublicPurpose,
  type ConsentPreferenceRepository,
  type ConsentProtectedSubjectToken,
  type ConsentPurposeInput,
  type ConsentPurposeRecord,
  type ConsentRecordOptionalPreferencesRequest,
  type ConsentSubjectRecord,
  type ConsentTrustedLocalizedContentInput
} from './contracts';

type Transaction = Parameters<Parameters<ConsentDatabase['transaction']>[0]>[0];
const CONSENT_CATALOGUE_CHANGED: ConsentCatalogueChanged = Object.freeze({
  outcome: 'changed'
});

function now(): Date {
  return new Date();
}

function validAdminActor(actor: ConsentCatalogueAdminActor): boolean {
  return (
    (actor.surface === 'admin' || actor.surface === 'mcp') &&
    // eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
    /^[^\u0000-\u001f\u007f]{1,36}$/u.test(actor.userId) &&
    actor.userId.trim() === actor.userId &&
    // eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
    /^[^\u0000-\u001f\u007f]{1,64}$/u.test(actor.ipAddress) &&
    actor.ipAddress.trim() === actor.ipAddress &&
    (actor.surface === 'mcp' || actor.credentialId === undefined) &&
    (actor.surface === 'mcp' || actor.operatorAttested === undefined) &&
    (actor.credentialId === undefined ||
      // eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
      (/^[^\u0000-\u001f\u007f]{1,36}$/u.test(actor.credentialId) &&
        actor.credentialId.trim() === actor.credentialId)) &&
    (actor.operatorAttested === undefined || actor.operatorAttested === true)
  );
}

async function writeAdminAudit(
  tx: Transaction,
  actor: ConsentCatalogueAdminActor | undefined,
  action: string,
  entityType: string,
  entityId: string,
  payload: Record<string, string | number | boolean | null>,
  createdAt = now()
): Promise<void> {
  if (!actor) return;
  if (!validAdminActor(actor))
    throw new Error(
      'Consent catalogue administration requires a valid admin actor.'
    );
  await tx.insert(auditEvents).values({
    id: randomUUID(),
    actorId: actor.userId,
    action,
    entityType,
    entityId,
    payload: {
      ...payload,
      surface: actor.surface,
      ...(actor.credentialId ? { credentialId: actor.credentialId } : {}),
      ...(actor.operatorAttested ? { operatorAttested: true } : {})
    },
    ipAddress: actor.ipAddress,
    createdAt
  });
}

function compareCodePoints(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function retry<T>(operation: () => Promise<T>): Promise<T> {
  // Inside the API idempotency envelope a deadlock aborts the envelope's
  // whole transaction, so the error must reach it and the caller retries the
  // request; retrying a savepoint here would run in an aborted transaction.
  if (ambientTransaction() !== undefined) return operation();
  return retryTransaction(operation, {
    isRetryable: isRetryableConsentDatabaseError
  });
}

function document(
  row: typeof consentDocuments.$inferSelect
): ConsentDocumentRecord {
  return Object.freeze({ ...row }) as ConsentDocumentRecord;
}
function version(
  row: typeof consentDocumentVersions.$inferSelect
): ConsentDocumentVersionRecord {
  return Object.freeze({ ...row }) as ConsentDocumentVersionRecord;
}
function localization(row: {
  readonly localization: typeof consentDocumentLocalizations.$inferSelect;
  readonly documentCode: string;
  readonly versionLabel: string;
}): ConsentDocumentLocalizationRecord {
  const item = row.localization;
  return Object.freeze({
    id: item.id,
    versionId: item.versionId,
    documentCode: row.documentCode as never,
    versionLabel: row.versionLabel,
    locale: item.locale,
    title: item.title,
    bodyHtml: item.bodyHtml,
    contentHash: item.contentHash,
    lockVersion: item.lockVersion,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt
  }) as ConsentDocumentLocalizationRecord;
}
function purpose(
  row: typeof consentPurposes.$inferSelect
): ConsentPurposeRecord {
  return Object.freeze({ ...row }) as ConsentPurposeRecord;
}
function subject(
  row: typeof consentSubjects.$inferSelect
): ConsentSubjectRecord {
  return Object.freeze({ ...row }) as ConsentSubjectRecord;
}
function action(
  row: typeof consentPreferenceActions.$inferSelect
): ConsentPreferenceActionRecord {
  return Object.freeze({ ...row }) as ConsentPreferenceActionRecord;
}

async function selectedDocument(
  database: ConsentDatabase | Transaction,
  id: string,
  lock = false
) {
  let query = database
    .select()
    .from(consentDocuments)
    .where(eq(consentDocuments.id, id))
    .limit(1);
  if (lock) query = query.for('update') as typeof query;
  return query;
}
async function selectedDocumentByCode(
  database: ConsentDatabase | Transaction,
  code: string,
  lock = false
) {
  let query = database
    .select()
    .from(consentDocuments)
    .where(eq(consentDocuments.code, code))
    .limit(1);
  if (lock) query = query.for('update') as typeof query;
  return query;
}
async function selectedVersion(
  database: ConsentDatabase | Transaction,
  id: string,
  lock = false
) {
  let query = database
    .select()
    .from(consentDocumentVersions)
    .where(eq(consentDocumentVersions.id, id))
    .limit(1);
  if (lock) query = query.for('update') as typeof query;
  return query;
}
async function selectedSubject(
  database: ConsentDatabase | Transaction,
  id: string,
  lock = false
) {
  let query = database
    .select()
    .from(consentSubjects)
    .where(eq(consentSubjects.id, id))
    .limit(1);
  if (lock) query = query.for('update') as typeof query;
  return query;
}
async function selectedSubjectByProtectedToken(
  database: ConsentDatabase | Transaction,
  protectedToken: ConsentProtectedSubjectToken,
  lock = false
) {
  let query = database
    .select()
    .from(consentSubjects)
    .where(
      and(
        eq(consentSubjects.tokenHash, protectedToken.tokenHash),
        eq(consentSubjects.tokenKeyId, protectedToken.tokenKeyId)
      )
    )
    .limit(1);
  if (lock) query = query.for('update') as typeof query;
  return query;
}

function normalizedProtectedTokenCandidates(
  active: ConsentProtectedSubjectToken,
  candidates: readonly ConsentProtectedSubjectToken[] | undefined
): readonly ConsentProtectedSubjectToken[] | null {
  const values = candidates ?? [active];
  if (values.length < 1 || values.length > 4) return null;
  if (
    values[0]?.tokenHash !== active.tokenHash ||
    values[0]?.tokenKeyId !== active.tokenKeyId
  )
    return null;
  const hashes = new Set<string>();
  const keyIds = new Set<string>();
  for (const value of values) {
    if (
      !/^[a-f0-9]{64}$/u.test(value.tokenHash) ||
      // eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
      !/^[^\u0000-\u001f\u007f]{1,64}$/u.test(value.tokenKeyId) ||
      value.tokenKeyId.trim() !== value.tokenKeyId ||
      hashes.has(value.tokenHash) ||
      keyIds.has(value.tokenKeyId)
    )
      return null;
    hashes.add(value.tokenHash);
    keyIds.add(value.tokenKeyId);
  }
  return values;
}

async function selectedSubjectsByProtectedTokens(
  database: ConsentDatabase | Transaction,
  protectedTokens: readonly ConsentProtectedSubjectToken[],
  lock = false
) {
  const condition = or(
    ...protectedTokens.map((protectedToken) =>
      and(
        eq(consentSubjects.tokenHash, protectedToken.tokenHash),
        eq(consentSubjects.tokenKeyId, protectedToken.tokenKeyId)
      )
    )
  )!;
  let query = database.select().from(consentSubjects).where(condition).limit(2);
  if (lock) query = query.for('update') as typeof query;
  return query;
}

function localizationSnapshot(
  content: ConsentTrustedLocalizedContentInput,
  documentCode: string,
  versionLabel: string
) {
  return {
    documentCode: documentCode as never,
    versionLabel,
    locale: content.locale,
    title: content.title,
    bodyHtml: content.bodyHtml
  };
}

function eventRequestId(requestId: string, purposeCode: string): string {
  // The per-event unique ID must not expose the caller's request identifier.
  return computeConsentContentHash({
    documentCode: 'preference-event' as never,
    versionLabel: requestId,
    locale: purposeCode,
    title: 'event',
    bodyHtml: 'v1'
  });
}
function eventId(requestId: string, purposeCode: string): string {
  return `pref-${eventRequestId(requestId, purposeCode).slice(0, 31)}`;
}

async function currentNotice(
  database: ConsentDatabase | Transaction,
  documentCode: string,
  localeCode: string,
  at: Date,
  lock = false
): Promise<ConsentDocumentLocalizationRecord | null> {
  let query = database
    .select({
      localization: consentDocumentLocalizations,
      documentCode: consentDocuments.code,
      versionLabel: consentDocumentVersions.versionLabel
    })
    .from(consentDocumentLocalizations)
    .innerJoin(
      consentDocumentVersions,
      eq(consentDocumentLocalizations.versionId, consentDocumentVersions.id)
    )
    .innerJoin(
      consentDocuments,
      eq(consentDocumentVersions.documentId, consentDocuments.id)
    )
    .where(
      and(
        eq(consentDocuments.code, documentCode),
        eq(consentDocuments.enabled, true),
        eq(consentDocumentVersions.state, 'published'),
        eq(consentDocumentLocalizations.locale, localeCode),
        lte(consentDocumentVersions.publishedAt, at),
        or(
          isNull(consentDocumentVersions.effectiveAt),
          lte(consentDocumentVersions.effectiveAt, at)
        )
      )
    )
    .orderBy(
      desc(consentDocumentVersions.effectiveAt),
      desc(consentDocumentVersions.publishedAt),
      asc(consentDocumentVersions.id)
    )
    .limit(1);
  if (lock) query = query.for('update') as typeof query;
  const rows = await query;
  return rows[0] ? localization(rows[0]) : null;
}

async function replayMatchesRecordedAction(
  database: ConsentDatabase | Transaction,
  actionRecord: ConsentPreferenceActionRecord,
  request: ConsentRecordOptionalPreferencesRequest,
  policy: ConsentPreferencePolicy,
  subjectId: string
): Promise<boolean> {
  if (
    actionRecord.subjectId !== subjectId ||
    actionRecord.policyVersion !== policy.policyVersion ||
    actionRecord.protocolId !== policy.publicProtocolId ||
    actionRecord.correlationId !== request.correlationId ||
    actionRecord.locale !== request.locale ||
    actionRecord.channelCode !== request.channelCode
  )
    return false;
  for (const entry of policy.optionalPurposes) {
    const decision = request.decisions.find(
      (item) => item.purposeCode === entry.purposeCode
    );
    if (!decision) return false;
    const eventRows = await database
      .select({
        event: consentPurposeEvents,
        purposeCode: consentPurposes.code,
        localization: consentDocumentLocalizations,
        documentCode: consentDocuments.code,
        versionLabel: consentDocumentVersions.versionLabel
      })
      .from(consentPurposeEvents)
      .innerJoin(
        consentPurposes,
        eq(consentPurposeEvents.purposeId, consentPurposes.id)
      )
      .innerJoin(
        consentDocumentLocalizations,
        eq(
          consentPurposeEvents.documentLocalizationId,
          consentDocumentLocalizations.id
        )
      )
      .innerJoin(
        consentDocumentVersions,
        eq(consentDocumentLocalizations.versionId, consentDocumentVersions.id)
      )
      .innerJoin(
        consentDocuments,
        eq(consentDocumentVersions.documentId, consentDocuments.id)
      )
      .where(
        eq(
          consentPurposeEvents.requestId,
          eventRequestId(actionRecord.requestId, entry.purposeCode)
        )
      )
      .limit(1);
    // Pre-0005 rows were migrated to server-generated event IDs without a
    // durable action FK. Fall back to the exact accepted timestamp for those
    // historical rows; all new rows use the action-derived opaque ID above.
    const historicalRows =
      eventRows.length === 0
        ? await database
            .select({
              event: consentPurposeEvents,
              purposeCode: consentPurposes.code,
              localization: consentDocumentLocalizations,
              documentCode: consentDocuments.code,
              versionLabel: consentDocumentVersions.versionLabel
            })
            .from(consentPurposeEvents)
            .innerJoin(
              consentPurposes,
              eq(consentPurposeEvents.purposeId, consentPurposes.id)
            )
            .innerJoin(
              consentDocumentLocalizations,
              eq(
                consentPurposeEvents.documentLocalizationId,
                consentDocumentLocalizations.id
              )
            )
            .innerJoin(
              consentDocumentVersions,
              eq(
                consentDocumentLocalizations.versionId,
                consentDocumentVersions.id
              )
            )
            .innerJoin(
              consentDocuments,
              eq(consentDocumentVersions.documentId, consentDocuments.id)
            )
            .where(
              and(
                eq(consentPurposeEvents.subjectId, subjectId),
                eq(consentPurposes.code, entry.purposeCode),
                eq(consentPurposeEvents.occurredAt, actionRecord.occurredAt)
              )
            )
            .limit(1)
        : [];
    const record = eventRows[0] ?? historicalRows[0];
    const event = record?.event;
    if (
      !record ||
      !event ||
      event.subjectId !== subjectId ||
      record.purposeCode !== entry.purposeCode ||
      event.action !== (decision.granted ? 'granted' : 'withdrawn') ||
      event.noticeDocumentCode !== decision.presentedNotice.documentCode ||
      event.noticeVersionLabel !== decision.presentedNotice.versionLabel ||
      event.noticeLocale !== decision.presentedNotice.locale ||
      record.documentCode !== decision.presentedNotice.documentCode ||
      record.versionLabel !== decision.presentedNotice.versionLabel ||
      record.localization.locale !== decision.presentedNotice.locale ||
      event.noticeContentHash !== record.localization.contentHash
    )
      return false;
  }
  return true;
}

async function resolveSubject(
  database: ConsentDatabase | Transaction,
  request: ConsentRecordOptionalPreferencesRequest,
  lock = false
): Promise<{
  readonly subject?: ConsentSubjectRecord;
  readonly conflict: boolean;
}> {
  const candidates = normalizedProtectedTokenCandidates(
    request.protectedToken,
    request.protectedTokenCandidates
  );
  if (!candidates) return { conflict: true };
  const tokenRows = await selectedSubjectsByProtectedTokens(
    database,
    candidates,
    lock
  );
  if (tokenRows.length > 1) return { conflict: true };
  return {
    subject: tokenRows[0] ? subject(tokenRows[0]) : undefined,
    conflict: false
  };
}

async function nextSubjectEventSequence(
  database: ConsentDatabase | Transaction,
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

function sameToken(
  current: ConsentSubjectRecord,
  token: ConsentProtectedSubjectToken
): boolean {
  return (
    current.tokenHash === token.tokenHash &&
    current.tokenKeyId === token.tokenKeyId
  );
}

async function reprotectSubject(
  tx: Transaction,
  current: ConsentSubjectRecord,
  active: ConsentProtectedSubjectToken,
  updatedAt: Date
): Promise<ConsentSubjectRecord | null> {
  if (sameToken(current, active)) return current;
  if (!current.tokenHash || !current.tokenKeyId) return null;
  const updated = await tx
    .update(consentSubjects)
    .set({
      tokenHash: active.tokenHash,
      tokenKeyId: active.tokenKeyId,
      lockVersion: current.lockVersion + 1,
      updatedAt
    })
    .where(
      and(
        eq(consentSubjects.id, current.id),
        eq(consentSubjects.tokenHash, current.tokenHash),
        eq(consentSubjects.tokenKeyId, current.tokenKeyId),
        eq(consentSubjects.lockVersion, current.lockVersion)
      )
    );
  if (affectedRowCount(updated) !== 1) return null;
  const rows = await selectedSubject(tx, current.id, true);
  return rows[0] ? subject(rows[0]) : null;
}

export function createConsentCatalogueRepository(options: {
  readonly database: ConsentDatabase;
  readonly clock?: { now(): Date };
}): ConsentCatalogueRepository &
  ConsentCatalogueAdminRepository &
  ConsentPreferenceRepository {
  const clock = () => options.clock?.now() ?? now();
  const database = options.database;
  // A catalogue command run through the API idempotency envelope writes in
  // the envelope's transaction, on the same connection pool, so the change
  // and its stored result commit together. Elsewhere it opens its own.
  const inTransaction = <T>(work: (tx: Transaction) => Promise<T>) => {
    const ambient = ambientTransaction() as unknown as Transaction | undefined;
    return ambient ? ambient.transaction(work) : database.transaction(work);
  };
  const repository: ConsentCatalogueRepository &
    ConsentCatalogueAdminRepository &
    ConsentPreferenceRepository = {
    async readSubjectByProtectedToken(protectedToken) {
      const rows = await selectedSubjectByProtectedToken(
        database,
        protectedToken
      );
      return rows[0] ? subject(rows[0]) : null;
    },
    async verifyPreferenceHandoff(input) {
      const rows = await database
        .select({
          handoffProofId: consentPreferenceActions.handoffProofId,
          protocolId: consentPreferenceActions.protocolId,
          correlationId: consentPreferenceActions.correlationId
        })
        .from(consentPreferenceActions)
        .where(eq(consentPreferenceActions.handoffProofId, input.proofId))
        .limit(1);
      return (
        rows[0]?.handoffProofId === input.proofId &&
        rows[0].protocolId === input.protocolId &&
        rows[0].correlationId === input.correlationId
      );
    },
    async listCatalogue(): Promise<ConsentCatalogueSnapshot> {
      const [documents, versions, localizations, purposes] = await Promise.all([
        database
          .select()
          .from(consentDocuments)
          .orderBy(asc(consentDocuments.code)),
        database
          .select()
          .from(consentDocumentVersions)
          .orderBy(
            asc(consentDocumentVersions.documentId),
            asc(consentDocumentVersions.versionLabel)
          ),
        database
          .select({
            localization: consentDocumentLocalizations,
            documentCode: consentDocuments.code,
            versionLabel: consentDocumentVersions.versionLabel
          })
          .from(consentDocumentLocalizations)
          .innerJoin(
            consentDocumentVersions,
            eq(
              consentDocumentLocalizations.versionId,
              consentDocumentVersions.id
            )
          )
          .innerJoin(
            consentDocuments,
            eq(consentDocumentVersions.documentId, consentDocuments.id)
          )
          .orderBy(
            asc(consentDocuments.code),
            asc(consentDocumentVersions.versionLabel),
            asc(consentDocumentLocalizations.locale)
          ),
        database
          .select()
          .from(consentPurposes)
          .orderBy(asc(consentPurposes.sortOrder), asc(consentPurposes.code))
      ]);
      return Object.freeze({
        documents: documents.map(document),
        versions: versions.map(version),
        localizations: localizations.map(localization),
        purposes: purposes.map(purpose)
      });
    },
    async readDocument(code) {
      const rows = await database
        .select()
        .from(consentDocuments)
        .where(eq(consentDocuments.code, code))
        .limit(1);
      return rows[0] ? document(rows[0]) : null;
    },
    async writeDocument(
      input: ConsentCatalogueDocumentInput,
      actor?: ConsentCatalogueAdminActor
    ) {
      return retry(() =>
        inTransaction(async (tx) => {
          const byId = await selectedDocument(tx, input.id, true);
          const byCode = await tx
            .select()
            .from(consentDocuments)
            .where(eq(consentDocuments.code, input.code))
            .limit(1)
            .for('update');
          const existing = byId[0] ?? byCode[0];
          const current = clock();
          if (!existing) {
            if (input.expectedLockVersion !== undefined) return null;
            await tx.insert(consentDocuments).values({
              id: input.id,
              code: input.code,
              kind: input.kind,
              enabled: input.enabled,
              lockVersion: 1,
              createdAt: current,
              updatedAt: current
            });
            const created = document(
              (await selectedDocument(tx, input.id, true))[0]!
            );
            await writeAdminAudit(
              tx,
              actor,
              'consent.document.create',
              'consent_document',
              created.id,
              {
                documentCode: created.code,
                kind: created.kind,
                enabled: created.enabled,
                lockVersion: created.lockVersion
              },
              current
            );
            return created;
          }
          if (existing.id !== input.id || existing.code !== input.code)
            return null;
          // A create is not an update: the row already exists, so there is
          // nothing to retry. The caller asked for a new document.
          if (input.expectedLockVersion === undefined) return null;
          if (input.expectedLockVersion !== existing.lockVersion)
            return CONSENT_CATALOGUE_CHANGED;
          const updated = await tx
            .update(consentDocuments)
            .set({
              kind: input.kind,
              enabled: input.enabled,
              lockVersion: existing.lockVersion + 1,
              updatedAt: clock()
            })
            .where(
              and(
                eq(consentDocuments.id, existing.id),
                eq(consentDocuments.lockVersion, existing.lockVersion)
              )
            );
          if (affectedRowCount(updated) !== 1) return null;
          const written = document(
            (await selectedDocument(tx, existing.id, true))[0]!
          );
          await writeAdminAudit(
            tx,
            actor,
            'consent.document.update',
            'consent_document',
            written.id,
            {
              documentCode: written.code,
              kind: written.kind,
              enabled: written.enabled,
              lockVersion: written.lockVersion
            },
            current
          );
          return written;
        })
      );
    },
    async createDraftVersion(
      input: ConsentCatalogueVersionInput,
      actor?: ConsentCatalogueAdminActor
    ) {
      return retry(() =>
        inTransaction(async (tx) => {
          const docs = await selectedDocument(tx, input.documentId, true);
          const parent = docs[0];
          if (!parent) return null;
          const duplicate = await tx
            .select()
            .from(consentDocumentVersions)
            .where(
              and(
                eq(consentDocumentVersions.documentId, input.documentId),
                eq(consentDocumentVersions.versionLabel, input.versionLabel)
              )
            )
            .limit(1)
            .for('update');
          if (duplicate[0]) return null;
          if (parent.lockVersion !== input.expectedDocumentLockVersion)
            return CONSENT_CATALOGUE_CHANGED;
          const current = clock();
          const parentUpdated = await tx
            .update(consentDocuments)
            .set({
              lockVersion: parent.lockVersion + 1,
              updatedAt: current
            })
            .where(
              and(
                eq(consentDocuments.id, parent.id),
                eq(consentDocuments.lockVersion, parent.lockVersion)
              )
            );
          if (affectedRowCount(parentUpdated) !== 1) return null;
          await tx.insert(consentDocumentVersions).values({
            id: input.id,
            documentId: input.documentId,
            versionLabel: input.versionLabel,
            state: 'draft',
            effectiveAt: null,
            publishedAt: null,
            publishedBy: null,
            lockVersion: 1,
            createdAt: current,
            updatedAt: current
          });
          const created = version(
            (await selectedVersion(tx, input.id, true))[0]!
          );
          await writeAdminAudit(
            tx,
            actor,
            'consent.document-version.create',
            'consent_document_version',
            created.id,
            {
              documentId: created.documentId,
              versionLabel: created.versionLabel,
              state: created.state,
              lockVersion: created.lockVersion
            },
            current
          );
          return created;
        })
      );
    },
    async writeDraftLocalization(
      versionId,
      input,
      actor?: ConsentCatalogueAdminActor
    ) {
      return retry(() =>
        inTransaction(async (tx) => {
          // Learn the immutable parent before taking locks, then consistently
          // acquire document -> version -> localization.
          const discovered = await selectedVersion(tx, versionId);
          if (!discovered[0]) return null;
          const docs = await selectedDocument(
            tx,
            discovered[0].documentId,
            true
          );
          const parentDocument = docs[0];
          if (!parentDocument) return null;
          const versions = await selectedVersion(tx, versionId, true);
          const parent = versions[0];
          if (!parent || parent.state !== 'draft') return null;
          if (parent.documentId !== parentDocument.id) return null;
          const currentRows = await tx
            .select()
            .from(consentDocumentLocalizations)
            .where(
              and(
                eq(consentDocumentLocalizations.versionId, versionId),
                eq(consentDocumentLocalizations.locale, input.locale)
              )
            )
            .limit(1)
            .for('update');
          const existing = currentRows[0];
          const current = clock();
          const contentHash = computeConsentContentHash(
            localizationSnapshot(
              input,
              parentDocument.code,
              parent.versionLabel
            )
          );
          if (!existing) {
            if (input.expectedLockVersion !== undefined) return null;
            await tx.insert(consentDocumentLocalizations).values({
              id: input.id,
              versionId,
              locale: input.locale,
              title: input.title,
              bodyHtml: input.bodyHtml,
              contentHash,
              lockVersion: 1,
              createdAt: current,
              updatedAt: current
            });
          } else {
            if (existing.id !== input.id) return null;
            // A create of a localization that already exists is refused, not
            // sent back as a changed record to retry.
            if (input.expectedLockVersion === undefined) return null;
            if (existing.lockVersion !== input.expectedLockVersion)
              return CONSENT_CATALOGUE_CHANGED;
            const updated = await tx
              .update(consentDocumentLocalizations)
              .set({
                title: input.title,
                bodyHtml: input.bodyHtml,
                contentHash,
                lockVersion: existing.lockVersion + 1,
                updatedAt: current
              })
              .where(
                and(
                  eq(consentDocumentLocalizations.id, existing.id),
                  eq(
                    consentDocumentLocalizations.lockVersion,
                    existing.lockVersion
                  )
                )
              );
            if (affectedRowCount(updated) !== 1) return null;
          }
          const rows = await tx
            .select({
              localization: consentDocumentLocalizations,
              documentCode: consentDocuments.code,
              versionLabel: consentDocumentVersions.versionLabel
            })
            .from(consentDocumentLocalizations)
            .innerJoin(
              consentDocumentVersions,
              eq(
                consentDocumentLocalizations.versionId,
                consentDocumentVersions.id
              )
            )
            .innerJoin(
              consentDocuments,
              eq(consentDocumentVersions.documentId, consentDocuments.id)
            )
            .where(eq(consentDocumentLocalizations.id, input.id))
            .limit(1);
          const written = rows[0] ? localization(rows[0]) : null;
          if (written)
            await writeAdminAudit(
              tx,
              actor,
              'consent.document-localization.save',
              'consent_document_localization',
              written.id,
              {
                documentId: parentDocument.id,
                versionId: written.versionId,
                documentCode: written.documentCode,
                versionLabel: written.versionLabel,
                locale: written.locale,
                lockVersion: written.lockVersion
              },
              current
            );
          return written;
        })
      );
    },
    async publishVersion(
      request: ConsentCataloguePublishRequest,
      actor?: ConsentCatalogueAdminActor
    ) {
      return retry(() =>
        inTransaction(async (tx) => {
          // Document locks serialize publication with preference writes. Re-read
          // the version after acquiring its parent to avoid a version->document
          // lock inversion with all other catalogue mutations.
          const discovered = await selectedVersion(tx, request.versionId);
          if (!discovered[0]) return null;
          const docs = await selectedDocument(
            tx,
            discovered[0].documentId,
            true
          );
          const currentDocument = docs[0];
          if (!currentDocument) return null;
          const versions = await selectedVersion(tx, request.versionId, true);
          const currentVersion = versions[0];
          if (!currentVersion || currentVersion.state !== 'draft') return null;
          if (currentVersion.documentId !== currentDocument.id) return null;
          const current = clock();
          if (
            request.effectiveAt &&
            request.effectiveAt.getTime() < current.getTime()
          )
            return null;
          const stored = await tx
            .select()
            .from(consentDocumentLocalizations)
            .where(
              eq(consentDocumentLocalizations.versionId, currentVersion.id)
            )
            .for('update');
          if (stored.length !== request.localizations.length) return null;
          const supplied = new Map(
            request.localizations.map((item) => [item.locale, item])
          );
          for (const item of stored) {
            const suppliedItem = supplied.get(item.locale);
            if (
              !suppliedItem ||
              suppliedItem.id !== item.id ||
              suppliedItem.title !== item.title ||
              suppliedItem.bodyHtml !== item.bodyHtml ||
              computeConsentContentHash(
                localizationSnapshot(
                  suppliedItem,
                  currentDocument.code,
                  currentVersion.versionLabel
                )
              ) !== item.contentHash
            )
              return null;
          }
          // Only a request that would otherwise be accepted can be a stale
          // version: another refusal stays null, as the contract requires.
          if (currentVersion.lockVersion !== request.expectedLockVersion)
            return CONSENT_CATALOGUE_CHANGED;
          const updated = await tx
            .update(consentDocumentVersions)
            .set({
              state: 'published',
              effectiveAt: request.effectiveAt ?? null,
              publishedAt: current,
              publishedBy: request.actorId,
              lockVersion: currentVersion.lockVersion + 1,
              updatedAt: current
            })
            .where(
              and(
                eq(consentDocumentVersions.id, currentVersion.id),
                eq(
                  consentDocumentVersions.lockVersion,
                  currentVersion.lockVersion
                ),
                eq(consentDocumentVersions.state, 'draft')
              )
            );
          if (affectedRowCount(updated) !== 1) return null;
          const published = version(
            (await selectedVersion(tx, currentVersion.id, true))[0]!
          );
          await writeAdminAudit(
            tx,
            actor,
            'consent.document-version.publish',
            'consent_document_version',
            published.id,
            {
              documentId: published.documentId,
              versionLabel: published.versionLabel,
              state: published.state,
              lockVersion: published.lockVersion,
              effectiveAt: published.effectiveAt
                ? published.effectiveAt.toISOString()
                : null
            },
            current
          );
          return published;
        })
      );
    },
    async retireVersion(request, actor?: ConsentCatalogueAdminActor) {
      return retry(() =>
        inTransaction(async (tx) => {
          const discovered = await selectedVersion(tx, request.versionId);
          if (!discovered[0]) return null;
          const docs = await selectedDocument(
            tx,
            discovered[0].documentId,
            true
          );
          const currentDocument = docs[0];
          if (!currentDocument) return null;
          const versions = await selectedVersion(tx, request.versionId, true);
          const currentVersion = versions[0];
          if (!currentVersion || currentVersion.state !== 'published')
            return null;
          if (currentVersion.documentId !== currentDocument.id) return null;
          if (currentVersion.lockVersion !== request.expectedLockVersion)
            return CONSENT_CATALOGUE_CHANGED;
          const current = clock();
          const updated = await tx
            .update(consentDocumentVersions)
            .set({
              state: 'retired',
              lockVersion: currentVersion.lockVersion + 1,
              updatedAt: current
            })
            .where(
              and(
                eq(consentDocumentVersions.id, currentVersion.id),
                eq(
                  consentDocumentVersions.lockVersion,
                  currentVersion.lockVersion
                ),
                eq(consentDocumentVersions.state, 'published')
              )
            );
          if (affectedRowCount(updated) !== 1) return null;
          const retired = version(
            (await selectedVersion(tx, currentVersion.id, true))[0]!
          );
          await writeAdminAudit(
            tx,
            actor,
            'consent.document-version.retire',
            'consent_document_version',
            retired.id,
            {
              documentId: retired.documentId,
              versionLabel: retired.versionLabel,
              state: retired.state,
              lockVersion: retired.lockVersion
            },
            current
          );
          return retired;
        })
      );
    },
    async writePurpose(
      input: ConsentPurposeInput,
      actor?: ConsentCatalogueAdminActor
    ) {
      return retry(() =>
        inTransaction(async (tx) => {
          const byId = await tx
            .select()
            .from(consentPurposes)
            .where(eq(consentPurposes.id, input.id))
            .limit(1)
            .for('update');
          const byCode = await tx
            .select()
            .from(consentPurposes)
            .where(eq(consentPurposes.code, input.code))
            .limit(1)
            .for('update');
          const existing = byId[0] ?? byCode[0];
          const current = clock();
          const auditAction = !existing
            ? 'consent.purpose.create'
            : 'consent.purpose.update';
          if (!existing) {
            if (input.expectedLockVersion !== undefined) return null;
            await tx.insert(consentPurposes).values({
              id: input.id,
              code: input.code,
              categoryCode: input.categoryCode,
              policyCode: input.policyCode,
              labelMessageKey: input.labelMessageKey,
              descriptionMessageKey: input.descriptionMessageKey ?? null,
              active: input.active,
              sortOrder: input.sortOrder,
              lockVersion: 1,
              createdAt: current,
              updatedAt: current
            });
          } else {
            if (existing.id !== input.id || existing.code !== input.code)
              return null;
            // As with documents: a create cannot overwrite an existing row.
            if (input.expectedLockVersion === undefined) return null;
            if (existing.lockVersion !== input.expectedLockVersion)
              return CONSENT_CATALOGUE_CHANGED;
            const updated = await tx
              .update(consentPurposes)
              .set({
                categoryCode: input.categoryCode,
                policyCode: input.policyCode,
                labelMessageKey: input.labelMessageKey,
                descriptionMessageKey: input.descriptionMessageKey ?? null,
                active: input.active,
                sortOrder: input.sortOrder,
                lockVersion: existing.lockVersion + 1,
                updatedAt: current
              })
              .where(
                and(
                  eq(consentPurposes.id, existing.id),
                  eq(consentPurposes.lockVersion, existing.lockVersion)
                )
              );
            if (affectedRowCount(updated) !== 1) return null;
          }
          const rows = await tx
            .select()
            .from(consentPurposes)
            .where(eq(consentPurposes.id, input.id))
            .limit(1);
          const written = rows[0] ? purpose(rows[0]) : null;
          if (written)
            await writeAdminAudit(
              tx,
              actor,
              auditAction,
              'consent_purpose',
              written.id,
              {
                purposeCode: written.code,
                categoryCode: written.categoryCode,
                policyCode: written.policyCode,
                active: written.active,
                sortOrder: written.sortOrder,
                lockVersion: written.lockVersion
              },
              current
            );
          return written;
        })
      );
    },
    async readPublicCatalogue(
      protectedToken,
      policy,
      localeCode,
      at,
      protectedTokenCandidates
    ) {
      const entries = policy.optionalPurposes;
      if (entries.length === 0)
        return Object.freeze({
          policyVersion: policy.policyVersion,
          locale: localeCode,
          purposes: []
        });
      const codes = entries.map((entry) => entry.purposeCode);
      const dbPurposes = await database
        .select()
        .from(consentPurposes)
        .where(inArray(consentPurposes.code, codes));
      if (dbPurposes.length !== entries.length) return null;
      const byCode = new Map(
        dbPurposes.map((item) => [item.code, purpose(item)])
      );
      const lookupTokens = protectedToken
        ? normalizedProtectedTokenCandidates(
            protectedToken,
            protectedTokenCandidates
          )
        : protectedTokenCandidates === undefined
          ? []
          : null;
      if (lookupTokens === null) return null;
      const tokenRows =
        lookupTokens.length > 0
          ? await selectedSubjectsByProtectedTokens(database, lookupTokens)
          : [];
      if (tokenRows.length > 1) return null;
      const resolvedSubject = tokenRows[0] ? subject(tokenRows[0]) : null;
      const activeSubjectId =
        resolvedSubject?.state === 'active' ? resolvedSubject.id : undefined;
      const purposes: ConsentPreferencePublicPurpose[] = [];
      for (const entry of entries) {
        const dbPurpose = byCode.get(entry.purposeCode);
        if (
          !dbPurpose ||
          !dbPurpose.active ||
          dbPurpose.policyCode !== entry.expectedPolicyCode
        )
          return null;
        const notice = await currentNotice(
          database,
          entry.noticeDocumentCode,
          localeCode,
          at
        );
        if (!notice) return null;
        // A current grant remains valid only when it binds this exact visible notice.
        let selected = false;
        if (activeSubjectId) {
          const latestRows = await database
            .select()
            .from(consentPurposeEvents)
            .where(
              and(
                eq(consentPurposeEvents.subjectId, activeSubjectId),
                eq(consentPurposeEvents.purposeId, dbPurpose.id),
                lte(consentPurposeEvents.occurredAt, at)
              )
            )
            .orderBy(
              desc(consentPurposeEvents.occurredAt),
              desc(consentPurposeEvents.subjectSequence)
            )
            .limit(1);
          const latest = latestRows[0];
          selected =
            latest?.action === 'granted' &&
            latest.documentLocalizationId === notice.id &&
            latest.noticeContentHash === notice.contentHash &&
            latest.noticeDocumentCode === notice.documentCode &&
            latest.noticeVersionLabel === notice.versionLabel &&
            latest.noticeLocale === notice.locale;
        }
        purposes.push(
          Object.freeze({
            purposeCode: entry.purposeCode,
            categoryCode: dbPurpose.categoryCode,
            labelMessageKey: dbPurpose.labelMessageKey,
            descriptionMessageKey: dbPurpose.descriptionMessageKey,
            // The public projection needs the notice identity for rendering, but
            // its evidence hash remains server-side and is persisted with events.
            notice: Object.freeze({
              documentCode: notice.documentCode,
              versionLabel: notice.versionLabel,
              locale: notice.locale
            }),
            selected,
            activeProviderGateIds: selected
              ? Object.freeze([...entry.providerGateIds])
              : Object.freeze([])
          })
        );
      }
      return Object.freeze({
        policyVersion: policy.policyVersion,
        locale: localeCode,
        purposes: Object.freeze(purposes)
      });
    },
    async replaceOptionalPreferences(
      request,
      policy,
      requestHash,
      acceptedRequestHashes
    ) {
      const replayHashes = acceptedRequestHashes ?? [requestHash];
      if (
        replayHashes.length < 1 ||
        replayHashes.length > 4 ||
        replayHashes[0] !== requestHash ||
        replayHashes.some((value) => !/^[a-f0-9]{64}$/u.test(value)) ||
        new Set(replayHashes).size !== replayHashes.length
      ) {
        return { outcome: 'conflict' } as const;
      }
      const acceptedHashes = new Set(replayHashes);
      const execute = () =>
        retry(() =>
          inTransaction(async (tx) => {
            if (policy.optionalPurposes.length === 0)
              return { outcome: 'conflict' } as const;
            const configuredCodes = new Set(
              policy.optionalPurposes.map((entry) => entry.purposeCode)
            );
            if (
              request.decisions.length !== configuredCodes.size ||
              request.decisions.some(
                (decision) => !configuredCodes.delete(decision.purposeCode)
              )
            ) {
              return { outcome: 'conflict' } as const;
            }
            const resolved = await resolveSubject(tx, request, true);
            if (resolved.conflict) return { outcome: 'conflict' } as const;
            let currentSubject = resolved.subject;
            if (currentSubject) {
              if (currentSubject.state === 'anonymized')
                return { outcome: 'conflict' } as const;
              if (
                currentSubject.state === 'restricted' &&
                request.decisions.some((decision) => decision.granted)
              ) {
                return { outcome: 'conflict' } as const;
              }
            }
            const existingAction = await tx
              .select()
              .from(consentPreferenceActions)
              .where(
                and(
                  eq(
                    consentPreferenceActions.protocolId,
                    policy.publicProtocolId
                  ),
                  eq(
                    consentPreferenceActions.correlationId,
                    request.correlationId
                  )
                )
              )
              .limit(1)
              .for('update');
            if (existingAction[0]) {
              const saved = action(existingAction[0]);
              if (!currentSubject) return { outcome: 'conflict' } as const;
              const matches =
                acceptedHashes.has(saved.requestHash) &&
                (await replayMatchesRecordedAction(
                  tx,
                  saved,
                  request,
                  policy,
                  currentSubject.id
                ));
              if (
                matches &&
                !sameToken(currentSubject, request.protectedToken)
              ) {
                const reprotected = await reprotectSubject(
                  tx,
                  currentSubject,
                  request.protectedToken,
                  clock()
                );
                if (!reprotected) return { outcome: 'conflict' } as const;
              }
              return {
                outcome: matches ? 'replayed' : 'conflict',
                action: matches ? saved : undefined
              } as const;
            }
            const byPolicyCode = new Map(
              policy.optionalPurposes.map((entry) => [entry.purposeCode, entry])
            );
            const rows = await tx
              .select()
              .from(consentPurposes)
              .where(inArray(consentPurposes.code, [...byPolicyCode.keys()]))
              .orderBy(asc(consentPurposes.code))
              .for('update');
            if (rows.length !== byPolicyCode.size)
              return { outcome: 'conflict' } as const;
            for (const entry of policy.optionalPurposes) {
              const dbPurpose = rows.find(
                (item) => item.code === entry.purposeCode
              );
              if (
                !dbPurpose ||
                !dbPurpose.active ||
                dbPurpose.policyCode !== entry.expectedPolicyCode
              ) {
                return { outcome: 'conflict' } as const;
              }
            }
            // Acquire every document lock in locale-independent code-point order
            // before sampling time or resolving its current version. Publication
            // and retirement use the same document -> version ordering.
            const distinctNoticeCodes = [
              ...new Set(
                policy.optionalPurposes.map((entry) => entry.noticeDocumentCode)
              )
            ].sort(compareCodePoints);
            for (const documentCode of distinctNoticeCodes) {
              // Document codes are immutable. Discover the primary identity first,
              // then lock that primary row so preference replacement, publication,
              // retirement, and document updates all serialize on the same lock on
              // both MySQL and MariaDB. Revalidate after acquiring the lock.
              const discovered = await selectedDocumentByCode(tx, documentCode);
              if (!discovered[0]) return { outcome: 'conflict' } as const;
              const documents = await selectedDocument(
                tx,
                discovered[0].id,
                true
              );
              if (
                !documents[0] ||
                documents[0].code !== documentCode ||
                !documents[0].enabled
              ) {
                return { outcome: 'conflict' } as const;
              }
            }
            // The subject, purpose, and document locks above are the serialization
            // point. A delayed request cannot sort ahead of a later accepted one.
            const acceptedAt = clock();
            if (
              !(acceptedAt instanceof Date) ||
              !Number.isFinite(acceptedAt.getTime())
            ) {
              throw new Error(
                'The consent repository clock returned an invalid timestamp.'
              );
            }
            const notices = new Map<
              string,
              ConsentDocumentLocalizationRecord
            >();
            for (const entry of policy.optionalPurposes) {
              const notice = await currentNotice(
                tx,
                entry.noticeDocumentCode,
                request.locale,
                acceptedAt,
                true
              );
              const decision = request.decisions.find(
                (item) => item.purposeCode === entry.purposeCode
              );
              if (
                !notice ||
                !decision ||
                notice.documentCode !== decision.presentedNotice.documentCode ||
                notice.versionLabel !== decision.presentedNotice.versionLabel ||
                notice.locale !== decision.presentedNotice.locale
              )
                return { outcome: 'conflict' } as const;
              notices.set(entry.purposeCode, notice);
            }
            // Defer anonymous-subject creation until every policy and notice
            // precondition has passed. A conflict must not leave a subject behind.
            if (
              currentSubject &&
              !sameToken(currentSubject, request.protectedToken)
            ) {
              const reprotected = await reprotectSubject(
                tx,
                currentSubject,
                request.protectedToken,
                acceptedAt
              );
              if (!reprotected) return { outcome: 'conflict' } as const;
              currentSubject = reprotected;
            }
            if (!currentSubject) {
              const subjectId = randomUUID();
              await tx.insert(consentSubjects).values({
                id: subjectId,
                tokenHash: request.protectedToken.tokenHash,
                tokenKeyId: request.protectedToken.tokenKeyId,
                partyId: null,
                state: 'active',
                lockVersion: 1,
                createdAt: acceptedAt,
                updatedAt: acceptedAt
              });
              currentSubject = subject(
                (await selectedSubject(tx, subjectId, true))[0]!
              );
            }
            const occurredAt = new Date(acceptedAt.getTime());
            const actionRequestId = randomUUID();
            let subjectSequence = await nextSubjectEventSequence(
              tx,
              currentSubject.id
            );
            await tx.insert(consentPreferenceActions).values({
              id: randomUUID(),
              handoffProofId: randomUUID(),
              requestId: actionRequestId,
              requestHash,
              subjectId: currentSubject.id,
              protocolId: policy.publicProtocolId,
              correlationId: request.correlationId,
              policyVersion: policy.policyVersion,
              locale: request.locale,
              channelCode: request.channelCode,
              occurredAt,
              createdAt: acceptedAt
            });
            for (const decision of request.decisions) {
              const dbPurpose = rows.find(
                (item) => item.code === decision.purposeCode
              )!;
              const notice = notices.get(decision.purposeCode)!;
              await tx.insert(consentPurposeEvents).values({
                id: eventId(actionRequestId, decision.purposeCode),
                subjectId: currentSubject.id,
                purposeId: dbPurpose.id,
                action: decision.granted ? 'granted' : 'withdrawn',
                documentLocalizationId: notice.id,
                noticeDocumentCode: notice.documentCode,
                noticeVersionLabel: notice.versionLabel,
                noticeLocale: notice.locale,
                noticeContentHash: notice.contentHash,
                channelCode: request.channelCode,
                requestId: eventRequestId(
                  actionRequestId,
                  decision.purposeCode
                ),
                subjectSequence,
                occurredAt,
                createdAt: acceptedAt
              });
              subjectSequence += 1;
            }
            const saved = await tx
              .select()
              .from(consentPreferenceActions)
              .where(
                and(
                  eq(
                    consentPreferenceActions.protocolId,
                    policy.publicProtocolId
                  ),
                  eq(
                    consentPreferenceActions.correlationId,
                    request.correlationId
                  )
                )
              )
              .limit(1);
            return { outcome: 'created', action: action(saved[0]!) } as const;
          })
        );
      try {
        return await execute();
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        const rows = await database
          .select()
          .from(consentPreferenceActions)
          .where(
            and(
              eq(consentPreferenceActions.protocolId, policy.publicProtocolId),
              eq(consentPreferenceActions.correlationId, request.correlationId)
            )
          )
          .limit(1);
        if (!rows[0] || !acceptedHashes.has(rows[0].requestHash))
          return { outcome: 'conflict' as const };
        const saved = action(rows[0]);
        const resolved = await resolveSubject(database, request);
        const replayableSubject =
          resolved.subject?.state === 'active' ||
          (resolved.subject?.state === 'restricted' &&
            request.decisions.every((decision) => !decision.granted));
        return resolved.subject &&
          !resolved.conflict &&
          replayableSubject &&
          (await replayMatchesRecordedAction(
            database,
            saved,
            request,
            policy,
            resolved.subject.id
          ))
          ? { outcome: 'replayed' as const, action: saved }
          : { outcome: 'conflict' as const };
      }
    }
  };
  return Object.freeze(repository);
}
