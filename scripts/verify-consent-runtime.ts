import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/mysql2';
import { createPool } from 'mysql2/promise';
import * as coreSchema from '@carlinacms/sveltekit/server/db/schema/core';
import * as consentSchema from '@carlinacms/module-consent/server/db-schema';
import type { ConsentDatabase } from '@carlinacms/module-consent/server/database';
import {
  computeConsentContentHash,
  type ConsentPreferenceService,
  type ConsentReplaceOptionalPreferencesRequest
} from '@carlinacms/module-consent/server/contracts';
import { createConsentEvidenceRepository } from '@carlinacms/module-consent/server/evidence-repository';
import { createConsentEvidenceService } from '@carlinacms/module-consent/server/evidence-service';
import { createConsentLegalReceiptProvider } from '@carlinacms/module-consent/server/legal-receipt-provider';
import { createConsentCatalogueRepository } from '@carlinacms/module-consent/server/catalogue-repository';
import { createConsentCatalogueService } from '@carlinacms/module-consent/server/catalogue-service';
import { createConsentCatalogueAdminService } from '@carlinacms/module-consent/server/catalogue-admin-service';
import { evaluateConsentControllerReadiness } from '@carlinacms/module-consent/server/controller-readiness';
import { createConsentPreferenceService } from '@carlinacms/module-consent/server/preference-service';
import { createConsentPrivacyParticipantComposition } from '@carlinacms/module-consent/server/privacy-participant';
import { createDataSubjectRetentionCoordinatorV2 } from '@carlinacms/sveltekit/server/data-subject-retention';
import { dataSubjectRetentionAuditContextFromOperation } from '@carlinacms/sveltekit/server/privacy-audit';
import { issueDataSubjectRetentionReviewTokenCarrierV2 } from '@carlinacms/sveltekit/server/privacy-review-token';
import {
  normalizeDataSubjectRetentionCompositionV2,
  type DataSubjectActionEvidenceV2,
  type DataSubjectIdentityResolution,
  type DataSubjectRetentionParticipantV2
} from '@carlinacms/core/data-subject-retention';

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);
const migrationRoot = path.join(
  repositoryRoot,
  'packages/modules/consent/migrations'
);
const databaseUrl = process.env.MIGRATION_TEST_DATABASE_URL?.trim();
if (!databaseUrl) throw new Error('MIGRATION_TEST_DATABASE_URL is required.');
const parsed = new URL(databaseUrl);
const databaseName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
if (
  !['mysql:', 'mariadb:'].includes(parsed.protocol) ||
  !['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname) ||
  !/^[A-Za-z0-9_]+$/u.test(databaseName) ||
  !/(^|[_-])(test|verify)([_-]|$)/iu.test(databaseName)
) {
  throw new Error(
    'Consent runtime verification requires a loopback disposable test/verify database.'
  );
}

const pool = createPool({
  host: parsed.hostname,
  port: Number(parsed.port || 3306),
  user: decodeURIComponent(parsed.username),
  password: decodeURIComponent(parsed.password),
  database: databaseName,
  timezone: 'Z',
  multipleStatements: true,
  connectionLimit: 4
});
const schema = { ...coreSchema, ...consentSchema };
const database = drizzle(pool, {
  schema,
  mode: 'default'
}) as unknown as ConsentDatabase;
const now = new Date('2026-08-24T12:00:00.000Z');
let clockNow = new Date(now);
let sequence = 0;
const idFactory = {
  next: () => `privacy-action-${String(++sequence).padStart(4, '0')}`
};
const clock = { now: () => new Date(clockNow) };
const audit = dataSubjectRetentionAuditContextFromOperation(
  {
    surface: 'admin',
    principal: {
      kind: 'staff',
      userId: 'staff-consent-runtime',
      isAdmin: true,
      canPublish: true,
      ipAddress: '127.0.0.1'
    }
  },
  'consent-runtime-audit'
);

function createSeparateConsentDatabase(): {
  readonly pool: ReturnType<typeof createPool>;
  readonly database: ConsentDatabase;
} {
  const separatePool = createPool({
    host: parsed.hostname,
    port: Number(parsed.port || 3306),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: databaseName,
    timezone: 'Z',
    connectionLimit: 1
  });
  return {
    pool: separatePool,
    database: drizzle(separatePool, {
      schema,
      mode: 'default'
    }) as unknown as ConsentDatabase
  };
}

async function configureBoundedLockWait(
  poolToConfigure: ReturnType<typeof createPool>
): Promise<number> {
  const connection = await poolToConfigure.getConnection();
  try {
    await connection.query('SET SESSION innodb_lock_wait_timeout = 15');
    const [rows] = await connection.query(
      'SELECT CONNECTION_ID() AS connectionId'
    );
    const connectionId = Number(
      (rows as Array<{ readonly connectionId: number }>)[0]?.connectionId
    );
    if (!Number.isSafeInteger(connectionId) || connectionId <= 0) {
      throw new Error(
        'Could not identify the isolated Consent race connection.'
      );
    }
    return connectionId;
  } finally {
    connection.release();
  }
}

let lockWaitEngine: 'mysql' | 'mariadb' | undefined;

async function consentLockWaitEngine(): Promise<'mysql' | 'mariadb'> {
  if (lockWaitEngine) return lockWaitEngine;
  const [rows] = await pool.query('SELECT VERSION() AS version');
  const version = String(
    (rows as Array<{ readonly version: string }>)[0]?.version ?? ''
  );
  lockWaitEngine = version.toLowerCase().includes('mariadb')
    ? 'mariadb'
    : 'mysql';
  return lockWaitEngine;
}

async function waitingDocumentConnectionIds(
  documentId: string,
  documentCode: string
): Promise<ReadonlySet<number>> {
  const engine = await consentLockWaitEngine();
  const quotedLockData = `'${documentId.replaceAll("'", "''")}'`;
  if (engine === 'mariadb') {
    const [lockRows] = await pool.query(
      `
      SELECT DISTINCT transactions.trx_mysql_thread_id AS connectionId
        FROM information_schema.INNODB_LOCK_WAITS waits
        JOIN information_schema.INNODB_LOCKS locks
          ON locks.lock_id = waits.requested_lock_id
        JOIN information_schema.INNODB_TRX transactions
          ON transactions.trx_id = waits.requesting_trx_id
       WHERE locks.lock_table = ?
         AND locks.lock_type = 'RECORD'
         AND (locks.lock_data LIKE ? OR locks.lock_data LIKE ?)
    `,
      [
        `\`${databaseName}\`.\`consent_documents\``,
        `%${documentId}%`,
        `%${documentCode}%`
      ]
    );
    // MariaDB 11.8 does not report every SELECT ... FOR UPDATE wait in
    // INNODB_LOCK_WAITS (notably, the exact primary-row query below can remain
    // in PROCESSLIST state `Statistics`). The barrier already owns this row,
    // so a still-active, connection-scoped primary-row locking query is the
    // engine-specific observable fallback. The controlled worker IDs are
    // checked by the caller, preventing unrelated server waits from matching.
    const [processRows] = await pool.query(
      `
      SELECT ID AS connectionId
        FROM information_schema.PROCESSLIST
       WHERE DB = ?
         AND COMMAND = 'Query'
         AND INFO LIKE '%consent_documents%'
         AND INFO LIKE '%for update%'
         AND INFO LIKE ?
    `,
      [databaseName, `%${documentId}%`]
    );
    return new Set(
      [
        ...(lockRows as Array<{ readonly connectionId: number }>),
        ...(processRows as Array<{ readonly connectionId: number }>)
      ].map((row) => Number(row.connectionId))
    );
  }
  const [rows] = await pool.query(
    `
    SELECT DISTINCT threads.PROCESSLIST_ID AS connectionId
      FROM performance_schema.data_lock_waits waits
      JOIN performance_schema.data_locks locks
        ON locks.ENGINE_LOCK_ID = waits.REQUESTING_ENGINE_LOCK_ID
      JOIN performance_schema.threads threads
        ON threads.THREAD_ID = locks.THREAD_ID
     WHERE locks.OBJECT_SCHEMA = ?
       AND locks.OBJECT_NAME = 'consent_documents'
       AND locks.LOCK_TYPE = 'RECORD'
       AND locks.LOCK_DATA = ?
  `,
    [databaseName, quotedLockData]
  );
  return new Set(
    (rows as Array<{ readonly connectionId: number }>).map((row) =>
      Number(row.connectionId)
    )
  );
}

async function waitForDocumentLockWaiters(
  documentId: string,
  documentCode: string,
  expectedConnectionIds: readonly number[],
  label: string
): Promise<void> {
  const deadline = Date.now() + 10_000;
  let lastWaiting = new Set<number>();
  while (Date.now() < deadline) {
    lastWaiting = new Set(
      await waitingDocumentConnectionIds(documentId, documentCode)
    );
    if (
      expectedConnectionIds.every((connectionId) =>
        lastWaiting.has(connectionId)
      )
    )
      return;
    await new Promise<void>((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(
    `Timed out waiting for document-lock connection(s) ${expectedConnectionIds.join(',')} ` +
      `(observed ${[...lastWaiting].join(',') || 'none'}): ${label}`
  );
}

async function assertOperationQueuedOnDocument<T>(
  documentId: string,
  documentCode: string,
  expectedConnectionIds: readonly number[],
  operation: Promise<T>,
  label: string
): Promise<void> {
  const outcome = await Promise.race([
    waitForDocumentLockWaiters(
      documentId,
      documentCode,
      expectedConnectionIds,
      label
    ).then(() => ({ waiting: true as const })),
    operation.then(
      (value) => ({
        waiting: false as const,
        detail: `completed early: ${JSON.stringify(value)}`
      }),
      (error: unknown) => ({
        waiting: false as const,
        detail: `failed early: ${String(error)}`
      })
    )
  ]);
  if (!outcome.waiting)
    throw new Error(
      `Expected operation to wait on the document lock (${label}); ${outcome.detail}`
    );
}

async function lockDocumentBarrier(documentId: string) {
  const connection = await pool.getConnection();
  await connection.query('SET SESSION innodb_lock_wait_timeout = 15');
  await connection.beginTransaction();
  await connection.query(
    'SELECT id FROM consent_documents WHERE id = ? FOR UPDATE',
    [documentId]
  );
  return {
    async release() {
      try {
        await connection.commit();
      } finally {
        connection.release();
      }
    },
    async abandon() {
      try {
        await connection.rollback();
      } finally {
        connection.release();
      }
    }
  };
}

function commitment(
  input: Omit<DataSubjectIdentityResolution, 'familyCommitment'>
): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        input.canonicalSubjectId,
        input.canonicalState,
        input.canonicalVersion,
        input.memberSubjectIds
      ])
    )
    .digest('hex');
}

function submitPreferences(
  service: ConsentPreferenceService,
  request: ConsentReplaceOptionalPreferencesRequest & {
    /** Legacy fixture-only key used to model a stable guarded correlation. */
    readonly requestId?: string;
    readonly channelCode?: string;
    readonly id?: string;
    readonly subjectId?: string;
  }
) {
  const {
    requestId: _fixtureRequestId,
    channelCode: _untrustedChannel,
    id: _fixtureId,
    subjectId: _fixtureSubjectId,
    ...publicRequest
  } = request;
  return service.replaceOptionalPreferences(publicRequest, {
    correlationId: `public:${request.requestId ?? 'missing-request-id'}`,
    channelCode: 'web'
  });
}

function identity(
  partyId: string,
  canonicalState: DataSubjectIdentityResolution['canonicalState'],
  canonicalVersion: number
): DataSubjectIdentityResolution {
  const base = {
    requestedSubjectId: partyId,
    canonicalSubjectId: partyId,
    memberSubjectIds: [partyId] as const,
    canonicalState,
    canonicalVersion,
    correlationId: `consent-runtime-${partyId}`
  };
  return { ...base, familyCommitment: commitment(base) };
}

function action<TOperation extends DataSubjectActionEvidenceV2['operation']>(
  participantId: string,
  current: DataSubjectIdentityResolution,
  operation: TOperation,
  requestId: string
): Omit<DataSubjectActionEvidenceV2, 'operation'> & {
  readonly operation: TOperation;
} {
  return {
    participantId,
    requestId,
    operation,
    canonicalSubjectId: current.canonicalSubjectId,
    canonicalVersion: current.canonicalVersion,
    familyCommitment: current.familyCommitment,
    correlationId: current.correlationId,
    completed: true,
    outcome: 'completed',
    blockerCodes: []
  };
}

async function clearFixture(): Promise<void> {
  await pool.query(`
    SET FOREIGN_KEY_CHECKS = 0;
    DROP TABLE IF EXISTS consent_legal_hold_states;
    DROP TABLE IF EXISTS consent_preference_actions;
    DROP TABLE IF EXISTS consent_privacy_action_blockers;
    DROP TABLE IF EXISTS consent_purpose_events;
    DROP TABLE IF EXISTS consent_document_receipts;
    DROP TABLE IF EXISTS consent_privacy_actions;
    DROP TABLE IF EXISTS consent_subjects;
    DROP TABLE IF EXISTS consent_purposes;
    DROP TABLE IF EXISTS consent_document_localizations;
    DROP TABLE IF EXISTS consent_document_versions;
    DROP TABLE IF EXISTS consent_documents;
    DROP TABLE IF EXISTS audit_events;
    DROP TABLE IF EXISTS site_locales;
    SET FOREIGN_KEY_CHECKS = 1
  `);
}

let ownsFixture = false;
try {
  const [existing] = await pool.query('SHOW TABLES');
  assert.equal(
    Array.isArray(existing) ? existing.length : -1,
    0,
    'runtime database must be empty'
  );
  ownsFixture = true;
  await pool.query(
    'CREATE TABLE site_locales (code VARCHAR(35) NOT NULL PRIMARY KEY) ENGINE=InnoDB'
  );
  await pool.query(`
    CREATE TABLE audit_events (
      id VARCHAR(36) NOT NULL PRIMARY KEY,
      actor_id VARCHAR(36) NULL,
      action VARCHAR(120) NOT NULL,
      entity_type VARCHAR(40) NULL,
      entity_id VARCHAR(36) NULL,
      payload JSON NULL,
      ip_address VARCHAR(64) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB
  `);
  await pool.query("INSERT INTO site_locales (code) VALUES ('pl'), ('en')");
  await pool.query(
    await readFile(
      path.join(migrationRoot, '0001-consent-evidence-foundation.sql'),
      'utf8'
    )
  );
  await pool.query(
    await readFile(
      path.join(migrationRoot, '0002-privacy-request-fingerprint.sql'),
      'utf8'
    )
  );
  await pool.query(
    await readFile(
      path.join(migrationRoot, '0003-preference-action-ledger.sql'),
      'utf8'
    )
  );
  await pool.query(
    await readFile(
      path.join(migrationRoot, '0004-purpose-event-subject-sequence.sql'),
      'utf8'
    )
  );
  await pool.query(
    await readFile(
      path.join(migrationRoot, '0005-private-preference-identities.sql'),
      'utf8'
    )
  );
  await pool.query(
    await readFile(
      path.join(migrationRoot, '0006-legal-receipt-correlation.sql'),
      'utf8'
    )
  );
  await pool.query(
    await readFile(
      path.join(migrationRoot, '0007-legal-receipt-timestamp-precision.sql'),
      'utf8'
    )
  );
  await pool.query(
    await readFile(
      path.join(migrationRoot, '0008-document-publication-precision.sql'),
      'utf8'
    )
  );

  const snapshot = {
    documentCode: 'terms' as never,
    versionLabel: '2026-08-24',
    locale: 'pl',
    title: 'Regulamin testowy',
    bodyHtml: '<p>Dokładna, kanoniczna treść.</p>'
  };
  const contentHash = computeConsentContentHash(snapshot);
  await database.insert(consentSchema.consentDocuments).values({
    id: 'document-terms',
    code: 'terms',
    kind: 'terms',
    enabled: true,
    lockVersion: 1,
    createdAt: now,
    updatedAt: now
  });
  await database.insert(consentSchema.consentDocumentVersions).values({
    id: 'document-version-1',
    documentId: 'document-terms',
    versionLabel: snapshot.versionLabel,
    state: 'published',
    effectiveAt: null,
    publishedAt: new Date('2026-08-23T12:00:00.000Z'),
    publishedBy: 'staff-consent-runtime',
    lockVersion: 1,
    createdAt: now,
    updatedAt: now
  });
  await database.insert(consentSchema.consentDocumentLocalizations).values({
    id: 'document-localization-pl',
    versionId: 'document-version-1',
    locale: 'pl',
    title: snapshot.title,
    bodyHtml: snapshot.bodyHtml,
    contentHash,
    lockVersion: 1,
    createdAt: now,
    updatedAt: now
  });
  await database.insert(consentSchema.consentPurposes).values({
    id: 'purpose-analytics',
    code: 'analytics',
    categoryCode: 'analytics',
    policyCode: 'optional-consent',
    labelMessageKey: 'consent.analytics.label',
    descriptionMessageKey: 'consent.analytics.description',
    active: true,
    sortOrder: 10,
    lockVersion: 1,
    createdAt: now,
    updatedAt: now
  });
  const preferenceSnapshot = {
    documentCode: 'analytics-notice' as never,
    versionLabel: '2026-08',
    locale: 'pl',
    title: 'Analityka',
    bodyHtml: '<p>Dobrowolna analityka.</p>'
  };
  await database.insert(consentSchema.consentDocuments).values({
    id: 'document-analytics-notice',
    code: 'analytics-notice',
    kind: 'purpose-notice',
    enabled: true,
    lockVersion: 1,
    createdAt: now,
    updatedAt: now
  });
  await database.insert(consentSchema.consentDocumentVersions).values({
    id: 'document-analytics-version',
    documentId: 'document-analytics-notice',
    versionLabel: preferenceSnapshot.versionLabel,
    state: 'published',
    effectiveAt: null,
    publishedAt: new Date('2026-08-23T12:00:00.000Z'),
    publishedBy: 'staff-consent-runtime',
    lockVersion: 1,
    createdAt: now,
    updatedAt: now
  });
  await database.insert(consentSchema.consentDocumentLocalizations).values({
    id: 'document-analytics-localization-pl',
    versionId: 'document-analytics-version',
    locale: 'pl',
    title: preferenceSnapshot.title,
    bodyHtml: preferenceSnapshot.bodyHtml,
    contentHash: computeConsentContentHash(preferenceSnapshot),
    lockVersion: 1,
    createdAt: now,
    updatedAt: now
  });

  const evidence = createConsentEvidenceService({
    repository: createConsentEvidenceRepository({ database, clock }),
    clock
  });
  const legalOccurredAt = new Date('2026-08-24T12:00:00.123Z');
  const legalReceiptProvider = createConsentLegalReceiptProvider({
    evidenceService: evidence,
    clock: { now: () => new Date(legalOccurredAt) }
  });
  const preferencePolicy = {
    policyVersion: '2026-08',
    publicProtocolId: 'consent.preference.replace',
    optionalPurposes: [
      {
        purposeCode: 'analytics' as never,
        expectedPolicyCode: 'optional-consent' as never,
        legalBasis: 'consent' as const,
        noticeDocumentCode: 'analytics-notice' as never,
        retentionPolicyCode: 'consent-evidence-24m' as never,
        providerGateIds: ['analytics-provider']
      }
    ]
  };
  const presentedPreferenceNotice = {
    documentCode: 'analytics-notice' as never,
    versionLabel: preferenceSnapshot.versionLabel,
    locale: preferenceSnapshot.locale
  };
  const preferenceDecision = (
    granted: boolean,
    presentedNotice = presentedPreferenceNotice
  ) => ({ purposeCode: 'analytics' as never, granted, presentedNotice });
  const preferenceRepository = createConsentCatalogueRepository({
    database,
    clock
  });
  const catalogueAdmin = createConsentCatalogueAdminService({
    repository: preferenceRepository,
    activeLocales: ['pl'],
    sanitizer: {
      sanitize: ({ title, bodyHtml }) => ({
        title: title.normalize('NFC').replace(/\s+/gu, ' ').trim(),
        bodyHtml: bodyHtml
          .normalize('NFC')
          .replace(/<script[^>]*>[\s\S]*?<\/script>/giu, '')
          .trim()
      })
    }
  });
  const catalogueAdminActor = {
    userId: 'staff-consent-runtime',
    ipAddress: '127.0.0.1',
    surface: 'admin' as const
  };
  async function publishPrecisionFixture(input: {
    readonly suffix: string;
    readonly publishedAt: Date;
    readonly effectiveAt?: Date;
  }): Promise<{
    readonly documentCode: string;
    readonly versionLabel: string;
  }> {
    const previousClock = new Date(clockNow);
    clockNow = new Date(input.publishedAt);
    const documentCode = `precision-${input.suffix}`;
    const documentId = `precision-doc-${input.suffix}`;
    const versionId = `precision-ver-${input.suffix}`;
    const versionLabel = `v-${input.suffix}`;
    const localizationId = `precision-loc-${input.suffix}`;
    const title = `Publication precision ${input.suffix}`;
    const bodyHtml = `<p>Publication precision ${input.suffix}</p>`;
    const sqlTimestamp = (value: Date | undefined) =>
      value
        ? value.toISOString().replace('T', ' ').replace(/Z$/u, '000')
        : null;

    try {
      assert.equal(
        (
          await catalogueAdmin.writeDocument(
            {
              id: documentId,
              code: documentCode as never,
              kind: 'other',
              enabled: true
            },
            catalogueAdminActor
          )
        ).ok,
        true,
        `${documentCode} document must be created through the admin service`
      );
      assert.equal(
        (
          await catalogueAdmin.createDraftVersion(
            {
              id: versionId,
              documentId,
              versionLabel,
              expectedDocumentLockVersion: 1
            },
            catalogueAdminActor
          )
        ).ok,
        true,
        `${documentCode} draft must be created through the admin service`
      );
      assert.equal(
        (
          await catalogueAdmin.writeDraftLocalization(
            versionId,
            { id: localizationId, locale: 'pl', title, bodyHtml },
            catalogueAdminActor
          )
        ).ok,
        true,
        `${documentCode} localization must pass through the sanitizer`
      );
      assert.equal(
        (
          await catalogueAdmin.publishVersion(
            {
              versionId,
              expectedLockVersion: 1,
              ...(input.effectiveAt === undefined
                ? {}
                : { effectiveAt: input.effectiveAt })
            },
            catalogueAdminActor
          )
        ).ok,
        true,
        `${documentCode} version must publish through the admin service`
      );

      const [storedTimestamps] = await pool.query(
        `SELECT DATE_FORMAT(effective_at, '%Y-%m-%d %H:%i:%s.%f') AS effective_at,
                DATE_FORMAT(published_at, '%Y-%m-%d %H:%i:%s.%f') AS published_at
           FROM consent_document_versions
          WHERE id = ?`,
        [versionId]
      );
      assert.deepEqual(
        storedTimestamps,
        [
          {
            effective_at: sqlTimestamp(input.effectiveAt),
            published_at: sqlTimestamp(input.publishedAt)
          }
        ],
        `${documentCode} publication timestamps must retain exact milliseconds`
      );
      return { documentCode, versionLabel };
    } finally {
      clockNow = previousClock;
    }
  }

  const readinessCatalogue =
    await catalogueAdmin.listCatalogue(catalogueAdminActor);
  assert.equal(
    readinessCatalogue.ok,
    true,
    'controller readiness requires the private catalogue projection'
  );
  if (!readinessCatalogue.ok)
    throw new Error('Consent catalogue readiness fixture was unavailable.');
  const controllerReady = evaluateConsentControllerReadiness({
    policy: preferencePolicy,
    activeLocales: ['pl'],
    catalogue: readinessCatalogue.data,
    providerGateBindings: [
      { gateId: 'analytics-provider', purposeCode: 'analytics' as never }
    ],
    presentationReady: true,
    at: clock.now()
  });
  assert.equal(
    controllerReady.ready,
    true,
    'a complete code-owned policy, binding, purpose, and exact current notice must be ready'
  );
  const missingBindingReadiness = evaluateConsentControllerReadiness({
    policy: preferencePolicy,
    activeLocales: ['pl'],
    catalogue: readinessCatalogue.data,
    providerGateBindings: [],
    presentationReady: true,
    at: clock.now()
  });
  assert.equal(
    missingBindingReadiness.ready,
    false,
    'an optional purpose without its exact code-owned provider binding must fail closed'
  );
  assert.equal(
    missingBindingReadiness.diagnostics.some(
      (item) =>
        item.reasonCode === 'provider-gate-missing' &&
        item.gateId === 'analytics-provider'
    ),
    true
  );
  const missingLocaleReadiness = evaluateConsentControllerReadiness({
    policy: preferencePolicy,
    activeLocales: ['pl', 'en'],
    catalogue: readinessCatalogue.data,
    providerGateBindings: [
      { gateId: 'analytics-provider', purposeCode: 'analytics' as never }
    ],
    presentationReady: true,
    at: clock.now()
  });
  assert.equal(
    missingLocaleReadiness.ready,
    false,
    'every active locale must exist on the same globally current notice version'
  );
  assert.equal(
    missingLocaleReadiness.diagnostics.some(
      (item) =>
        item.reasonCode === 'notice-localization-missing' &&
        item.locale === 'en'
    ),
    true
  );
  assert.equal(
    (
      await catalogueAdmin.writeDocument(
        {
          id: 'admin-privacy-document',
          code: 'admin-privacy-notice' as never,
          kind: 'privacy-notice',
          enabled: true
        },
        catalogueAdminActor
      )
    ).ok,
    true
  );
  const repeatedDocumentCreate = await catalogueAdmin.writeDocument(
    {
      id: 'admin-privacy-document',
      code: 'admin-privacy-notice' as never,
      kind: 'privacy-notice',
      enabled: true
    },
    catalogueAdminActor
  );
  assert.equal(
    repeatedDocumentCreate.ok,
    false,
    'a create of an existing catalogue document must be refused'
  );
  assert.equal(
    repeatedDocumentCreate.ok === false && repeatedDocumentCreate.code,
    'conflict',
    'a repeated create is a refusal, not a stale version to retry'
  );
  assert.equal(
    (
      await catalogueAdmin.createDraftVersion(
        {
          id: 'admin-privacy-version',
          documentId: 'admin-privacy-document',
          versionLabel: '2026.08-admin',
          expectedDocumentLockVersion: 1
        },
        catalogueAdminActor
      )
    ).ok,
    true
  );
  assert.equal(
    (
      await catalogueAdmin.writeDraftLocalization(
        'admin-privacy-version',
        {
          id: 'admin-privacy-localization-pl',
          locale: 'pl',
          title: '  Prywatność   testowa  ',
          bodyHtml:
            '<p>Dokładna treść administratora.</p><script>should-not-persist()</script>'
        },
        catalogueAdminActor
      )
    ).ok,
    true
  );
  const repeatedLocalizationCreate =
    await catalogueAdmin.writeDraftLocalization(
      'admin-privacy-version',
      {
        id: 'admin-privacy-localization-pl',
        locale: 'pl',
        title: 'Druga treść.',
        bodyHtml: '<p>Druga treść.</p>'
      },
      catalogueAdminActor
    );
  assert.equal(
    repeatedLocalizationCreate.ok,
    false,
    'a create of an existing localization must be refused'
  );
  assert.equal(
    repeatedLocalizationCreate.ok === false && repeatedLocalizationCreate.code,
    'conflict',
    'a repeated localization create is a refusal, not a stale version'
  );
  assert.equal(
    (
      await catalogueAdmin.publishVersion(
        {
          versionId: 'admin-privacy-version',
          expectedLockVersion: 1
        },
        catalogueAdminActor
      )
    ).ok,
    true
  );
  const [adminLocalizationRows] = await pool.query(
    "SELECT title, body_html, content_hash FROM consent_document_localizations WHERE id = 'admin-privacy-localization-pl'"
  );
  assert.deepEqual(
    adminLocalizationRows,
    [
      {
        title: 'Prywatność testowa',
        body_html: '<p>Dokładna treść administratora.</p>',
        content_hash: computeConsentContentHash({
          documentCode: 'admin-privacy-notice' as never,
          versionLabel: '2026.08-admin',
          locale: 'pl',
          title: 'Prywatność testowa',
          bodyHtml: '<p>Dokładna treść administratora.</p>'
        })
      }
    ],
    'admin ingestion must persist and hash exactly the sanitizer result'
  );
  const [catalogueAuditRows] = await pool.query(`
    SELECT action, entity_type, entity_id, payload, actor_id, ip_address
      FROM audit_events
     WHERE action LIKE 'consent.%'
     ORDER BY created_at, action
  `);
  assert.equal(
    (catalogueAuditRows as unknown[]).length,
    4,
    'every successful admin catalogue mutation must write one audit event'
  );
  const serializedCatalogueAudit = JSON.stringify(catalogueAuditRows);
  assert.equal(
    serializedCatalogueAudit.includes('Dokładna treść administratora'),
    false
  );
  assert.equal(serializedCatalogueAudit.includes('Prywatność testowa'), false);
  assert.equal(serializedCatalogueAudit.includes('contentHash'), false);
  assert.equal(serializedCatalogueAudit.includes('should-not-persist'), false);
  const staleAdminWrite = await catalogueAdmin.writeDocument(
    {
      id: 'admin-privacy-document',
      code: 'admin-privacy-notice' as never,
      kind: 'privacy-notice',
      enabled: false,
      expectedLockVersion: 1
    },
    catalogueAdminActor
  );
  assert.equal(staleAdminWrite.ok, false, 'a stale admin write must conflict');
  assert.equal(
    staleAdminWrite.ok === false && staleAdminWrite.code,
    'consent.changed_elsewhere',
    'a stale admin write says the record changed, not a bare conflict'
  );
  const [auditCountAfterStaleRows] = await pool.query(
    "SELECT COUNT(*) AS count FROM audit_events WHERE action LIKE 'consent.%'"
  );
  assert.deepEqual(
    auditCountAfterStaleRows,
    [{ count: 4 }],
    'a stale admin write must not leave an audit event'
  );
  assert.equal(
    (
      await catalogueAdmin.writeDocument(
        {
          id: 'admin-privacy-document',
          code: 'admin-privacy-notice' as never,
          kind: 'other',
          enabled: true,
          expectedLockVersion: 2
        },
        catalogueAdminActor
      )
    ).ok,
    true
  );
  await pool.query(`
    CREATE TRIGGER consent_runtime_reject_audit
    BEFORE INSERT ON audit_events
    FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'runtime audit rollback proof'
  `);
  try {
    assert.equal(
      (
        await catalogueAdmin.writeDocument(
          {
            id: 'admin-privacy-document',
            code: 'admin-privacy-notice' as never,
            kind: 'privacy-notice',
            enabled: false,
            expectedLockVersion: 3
          },
          catalogueAdminActor
        )
      ).ok,
      false,
      'an audit failure must fail the catalogue mutation'
    );
  } finally {
    await pool.query('DROP TRIGGER IF EXISTS consent_runtime_reject_audit');
  }
  const [rolledBackDocumentRows] = await pool.query(
    "SELECT kind, enabled, lock_version FROM consent_documents WHERE id = 'admin-privacy-document'"
  );
  assert.deepEqual(
    rolledBackDocumentRows,
    [{ kind: 'other', enabled: 1, lock_version: 3 }],
    'an audit failure must roll back the catalogue update in the same transaction'
  );
  const purposeInput = {
    id: 'runtime-purpose',
    code: 'runtime-purpose' as never,
    categoryCode: 'required' as never,
    policyCode: 'runtime-policy' as never,
    labelMessageKey: 'consent.purpose.runtime',
    active: true,
    sortOrder: 10
  };
  assert.notEqual(
    await preferenceRepository.writePurpose(purposeInput, catalogueAdminActor),
    null,
    'a first-time purpose create must write the purpose'
  );
  assert.equal(
    await preferenceRepository.writePurpose(purposeInput, catalogueAdminActor),
    null,
    'a create of an existing purpose is refused, not reported as changed'
  );
  const [purposeAfterCreate] = await pool.query(
    "SELECT lock_version, sort_order FROM consent_purposes WHERE id = 'runtime-purpose'"
  );
  assert.deepEqual(
    purposeAfterCreate,
    [{ lock_version: 1, sort_order: 10 }],
    'a refused purpose create must not overwrite the stored purpose'
  );

  for (const suffix of ['000', '499', '500', '999'] as const) {
    const publishedAt = new Date(`2026-08-24T12:30:00.${suffix}Z`);
    const published = await publishPrecisionFixture({ suffix, publishedAt });
    const exactRead = await evidence.readPublishedDocumentVersion({
      documentCode: published.documentCode as never,
      versionLabel: published.versionLabel,
      locale: 'pl',
      at: publishedAt
    });
    assert.equal(
      exactRead.ok,
      true,
      `${suffix} publication must be readable at its exact injected clock`
    );
    assert.equal(
      exactRead.ok && exactRead.data.bodyHtml,
      `<p>Publication precision ${suffix}</p>`
    );
    const beforePublication = await evidence.readPublishedDocumentVersion({
      documentCode: published.documentCode as never,
      versionLabel: published.versionLabel,
      locale: 'pl',
      at: new Date(publishedAt.getTime() - 1)
    });
    assert.equal(
      beforePublication.ok,
      false,
      `${suffix} publication must not be readable one millisecond early`
    );
    assert.equal(beforePublication.status, 404);
  }

  const effectivePublicationAt = new Date('2026-08-24T12:30:00.000Z');
  const futureEffectiveAt = new Date('2026-08-24T12:30:10.500Z');
  const scheduled = await publishPrecisionFixture({
    suffix: 'effective',
    publishedAt: effectivePublicationAt,
    effectiveAt: futureEffectiveAt
  });
  const beforeEffective = await evidence.readPublishedDocumentVersion({
    documentCode: scheduled.documentCode as never,
    versionLabel: scheduled.versionLabel,
    locale: 'pl',
    at: new Date(futureEffectiveAt.getTime() - 1)
  });
  assert.equal(
    beforeEffective.ok,
    false,
    'a scheduled version must remain unavailable one millisecond before its fractional effective time'
  );
  assert.equal(beforeEffective.status, 404);
  const atEffective = await evidence.readPublishedDocumentVersion({
    documentCode: scheduled.documentCode as never,
    versionLabel: scheduled.versionLabel,
    locale: 'pl',
    at: futureEffectiveAt
  });
  assert.equal(
    atEffective.ok,
    true,
    'a scheduled version must become available at its exact fractional effective time'
  );

  const preferences = createConsentPreferenceService({
    repository: preferenceRepository,
    policy: preferencePolicy,
    clock
  });
  const necessaryOnlyPreferences = createConsentPreferenceService({
    repository: preferenceRepository,
    policy: {
      policyVersion: 'necessary-only',
      publicProtocolId: 'consent.preference.replace',
      optionalPurposes: []
    },
    clock
  });
  assert.equal(
    (
      await submitPreferences(necessaryOnlyPreferences, {
        id: 'preference-action-necessary-only',
        subjectId: 'consent-subject-necessary-only',
        protectedToken: {
          tokenHash: 'e'.repeat(64),
          tokenKeyId: 'consent-key-2026'
        },
        requestId: 'preference-request-necessary-only',
        policyVersion: 'necessary-only',
        locale: 'pl',
        decisions: [],
        channelCode: 'web'
      })
    ).ok,
    false,
    'necessary-only writes must be rejected before storage'
  );
  const [necessaryOnlySubjects] = await pool.query(
    "SELECT id FROM consent_subjects WHERE id = 'consent-subject-necessary-only'"
  );
  assert.deepEqual(
    necessaryOnlySubjects,
    [],
    'necessary-only writes must not create a subject'
  );
  const missingNoticePreferences = createConsentPreferenceService({
    repository: preferenceRepository,
    policy: {
      ...preferencePolicy,
      optionalPurposes: [
        {
          ...preferencePolicy.optionalPurposes[0]!,
          noticeDocumentCode: 'missing-notice' as never
        }
      ]
    },
    clock
  });
  assert.equal(
    (
      await submitPreferences(missingNoticePreferences, {
        id: 'preference-action-invalid-1',
        subjectId: 'consent-subject-invalid-1',
        protectedToken: {
          tokenHash: 'b'.repeat(64),
          tokenKeyId: 'consent-key-2026'
        },
        requestId: 'preference-request-invalid-1',
        policyVersion: '2026-08',
        locale: 'pl',
        decisions: [
          preferenceDecision(true, {
            ...presentedPreferenceNotice,
            documentCode: 'missing-notice' as never
          })
        ],
        channelCode: 'web'
      })
    ).ok,
    false,
    'a missing notice must fail closed'
  );
  const [invalidSubjectRows] = await pool.query(
    "SELECT id FROM consent_subjects WHERE id = 'consent-subject-invalid-1'"
  );
  assert.deepEqual(
    invalidSubjectRows,
    [],
    'a failed preference write must not create a subject'
  );
  const created = await evidence.createSubject({
    subjectId: 'consent-subject-party-1',
    protectedToken: {
      tokenHash: 'a'.repeat(64),
      tokenKeyId: 'consent-key-2026'
    }
  });
  assert.equal(created.ok, true);
  const preferencesWritten = await submitPreferences(preferences, {
    id: 'preference-action-party-1',
    subjectId: 'consent-subject-party-1',
    protectedToken: {
      tokenHash: 'a'.repeat(64),
      tokenKeyId: 'consent-key-2026'
    },
    requestId: 'preference-request-party-1',
    policyVersion: '2026-08',
    locale: 'pl',
    decisions: [preferenceDecision(true)],
    channelCode: 'web'
  });
  assert.equal(preferencesWritten.ok && !preferencesWritten.replayed, true);
  assert.equal(
    preferencesWritten.ok &&
      preferencesWritten.data.proof.id === 'preference-action-party-1',
    false,
    'public handoff proof must not expose the internal preference action ID'
  );
  assert.match(
    preferencesWritten.ok ? preferencesWritten.data.proof.id : '',
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
    'public handoff proof must be a separate canonical UUID'
  );
  const [preferenceActionRows] = await pool.query(
    "SELECT id, request_id, handoff_proof_id, protocol_id, correlation_id FROM consent_preference_actions WHERE protocol_id = 'consent.preference.replace' AND correlation_id = 'public:preference-request-party-1'"
  );
  assert.equal(
    Array.isArray(preferenceActionRows) && preferenceActionRows.length,
    1,
    'the trusted protocol correlation must identify one durable action'
  );
  const preferenceAction = Array.isArray(preferenceActionRows)
    ? (preferenceActionRows[0] as Record<string, string>)
    : {};
  assert.match(
    preferenceAction.id ?? '',
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
  );
  assert.match(
    preferenceAction.request_id ?? '',
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
  );
  assert.equal(
    preferenceAction.handoff_proof_id,
    preferencesWritten.ok ? preferencesWritten.data.proof.id : ''
  );
  assert.equal(preferenceAction.protocol_id, preferencePolicy.publicProtocolId);
  assert.equal(
    preferenceAction.correlation_id,
    'public:preference-request-party-1'
  );
  const preferenceProofId = preferencesWritten.ok
    ? preferencesWritten.data.proof.id
    : '';
  assert.equal(
    await preferenceRepository.verifyPreferenceHandoff({
      proofId: preferenceProofId,
      protocolId: preferencePolicy.publicProtocolId,
      correlationId: 'public:preference-request-party-1'
    }),
    true,
    'the handoff must prove its exact public protocol and correlation'
  );
  assert.equal(
    await preferenceRepository.verifyPreferenceHandoff({
      proofId: preferenceProofId,
      protocolId: preferencePolicy.publicProtocolId,
      correlationId: 'public:wrong-correlation'
    }),
    false,
    'the handoff must not authorize a different public correlation'
  );

  const legacyRotationToken = {
    tokenHash: '6'.repeat(64),
    tokenKeyId: 'consent-subject-legacy'
  };
  const activeRotationToken = {
    tokenHash: '7'.repeat(64),
    tokenKeyId: 'consent-subject-active'
  };
  assert.equal(
    (
      await evidence.createSubject({
        subjectId: 'consent-subject-rotation-replay',
        protectedToken: legacyRotationToken
      })
    ).ok,
    true
  );
  const preRotationAction = await submitPreferences(preferences, {
    protectedToken: legacyRotationToken,
    requestId: 'preference-request-rotation-replay',
    policyVersion: '2026-08',
    locale: 'pl',
    decisions: [preferenceDecision(false)],
    channelCode: 'web'
  });
  assert.equal(
    preRotationAction.ok && !preRotationAction.replayed,
    true,
    'the legacy-key preference fixture must be recorded before rotation'
  );
  const legacyReadThroughKeyring = await preferences.readPublicCatalogue({
    protectedToken: activeRotationToken,
    protectedTokenCandidates: [activeRotationToken, legacyRotationToken],
    locale: 'pl'
  });
  assert.equal(
    legacyReadThroughKeyring.ok,
    true,
    'an active-first keyring must resolve a legacy-key subject in one repository query'
  );
  const rotatedReplay = await submitPreferences(preferences, {
    protectedToken: activeRotationToken,
    protectedTokenCandidates: [activeRotationToken, legacyRotationToken],
    requestId: 'preference-request-rotation-replay',
    policyVersion: '2026-08',
    locale: 'pl',
    decisions: [preferenceDecision(false)],
    channelCode: 'web'
  });
  assert.equal(
    rotatedReplay.ok && rotatedReplay.replayed,
    true,
    'a pre-rotation action must replay through its legacy request fingerprint'
  );
  const [rotatedReplayRows] = await pool.query(`
    SELECT token_hash, token_key_id, lock_version
      FROM consent_subjects
     WHERE id = 'consent-subject-rotation-replay'
  `);
  assert.deepEqual(
    rotatedReplayRows,
    [
      {
        token_hash: activeRotationToken.tokenHash,
        token_key_id: activeRotationToken.tokenKeyId,
        lock_version: 2
      }
    ],
    'a successful replay must atomically re-protect the subject with the active key'
  );
  const [rotatedReplayActionCount] = await pool.query(`
    SELECT COUNT(*) AS count
      FROM consent_preference_actions
     WHERE correlation_id = 'public:preference-request-rotation-replay'
  `);
  assert.deepEqual(
    rotatedReplayActionCount,
    [{ count: 1 }],
    'rotation replay must not duplicate durable preference evidence'
  );

  const legacyRaceToken = {
    tokenHash: '8'.repeat(64),
    tokenKeyId: 'consent-subject-race-legacy'
  };
  const activeRaceToken = {
    tokenHash: '9'.repeat(64),
    tokenKeyId: 'consent-subject-race-active'
  };
  assert.equal(
    (
      await evidence.createSubject({
        subjectId: 'consent-subject-rotation-race',
        protectedToken: legacyRaceToken
      })
    ).ok,
    true
  );
  const raceRequest = (
    requestId: string
  ): ConsentReplaceOptionalPreferencesRequest & {
    readonly requestId: string;
  } => ({
    protectedToken: activeRaceToken,
    protectedTokenCandidates: [activeRaceToken, legacyRaceToken],
    requestId,
    policyVersion: '2026-08',
    locale: 'pl',
    decisions: [preferenceDecision(false)]
  });
  const rotationRace = await Promise.all([
    submitPreferences(
      preferences,
      raceRequest('preference-request-rotation-race-a')
    ),
    submitPreferences(
      preferences,
      raceRequest('preference-request-rotation-race-b')
    )
  ]);
  assert.equal(
    rotationRace.every((result) => result.ok),
    true,
    'concurrent active-first writes must serialize without duplicating the subject'
  );
  const [rotationRaceRows] = await pool.query(`
    SELECT token_hash, token_key_id, lock_version
      FROM consent_subjects
     WHERE id = 'consent-subject-rotation-race'
  `);
  assert.deepEqual(
    rotationRaceRows,
    [
      {
        token_hash: activeRaceToken.tokenHash,
        token_key_id: activeRaceToken.tokenKeyId,
        lock_version: 2
      }
    ],
    'concurrent rotation must re-protect the subject exactly once'
  );
  assert.equal(
    (
      await submitPreferences(preferences, {
        id: 'preference-action-party-1',
        subjectId: 'consent-subject-party-1',
        protectedToken: {
          tokenHash: 'a'.repeat(64),
          tokenKeyId: 'consent-key-2026'
        },
        requestId: 'preference-request-party-1',
        policyVersion: '2026-08',
        locale: 'pl',
        decisions: [preferenceDecision(true)],
        channelCode: 'web'
      })
    ).ok,
    true,
    'preference action must replay'
  );
  await pool.query(`
    UPDATE consent_purpose_events
       SET action = 'withdrawn'
     WHERE subject_id = 'consent-subject-party-1'
       AND purpose_id = 'purpose-analytics'
  `);
  assert.equal(
    (
      await submitPreferences(preferences, {
        id: 'preference-action-party-1',
        subjectId: 'consent-subject-party-1',
        protectedToken: {
          tokenHash: 'a'.repeat(64),
          tokenKeyId: 'consent-key-2026'
        },
        requestId: 'preference-request-party-1',
        policyVersion: '2026-08',
        locale: 'pl',
        decisions: [preferenceDecision(true)],
        channelCode: 'web'
      })
    ).ok,
    false,
    'replay must fail closed when persisted decision evidence no longer matches'
  );
  await pool.query(`
    UPDATE consent_purpose_events
       SET action = 'granted'
     WHERE subject_id = 'consent-subject-party-1'
       AND purpose_id = 'purpose-analytics'
  `);
  assert.equal(
    (
      await submitPreferences(preferences, {
        id: 'preference-action-party-1',
        subjectId: 'consent-subject-party-1',
        protectedToken: {
          tokenHash: 'a'.repeat(64),
          tokenKeyId: 'consent-key-2026'
        },
        requestId: 'preference-request-party-1',
        policyVersion: '2026-08',
        locale: 'pl',
        decisions: [preferenceDecision(false)],
        channelCode: 'web'
      })
    ).ok,
    false,
    'changed preference action must conflict'
  );
  clockNow = new Date(now.getTime() + 100);
  const tokenResolved = await submitPreferences(preferences, {
    id: 'preference-action-token-resolved',
    protectedToken: {
      tokenHash: 'a'.repeat(64),
      tokenKeyId: 'consent-key-2026'
    },
    requestId: 'preference-request-token-resolved',
    policyVersion: '2026-08',
    locale: 'pl',
    decisions: [preferenceDecision(false)],
    channelCode: 'web'
  });
  assert.equal(
    tokenResolved.ok,
    true,
    'an existing subject must resolve by its protected token'
  );
  assert.equal(
    tokenResolved.ok && 'subjectId' in tokenResolved.data,
    false,
    'token-resolved preference confirmation must remain public-safe'
  );
  clockNow = new Date(now.getTime() + 200);
  assert.equal(
    (
      await submitPreferences(preferences, {
        id: 'preference-action-regrant',
        protectedToken: {
          tokenHash: 'a'.repeat(64),
          tokenKeyId: 'consent-key-2026'
        },
        requestId: 'preference-request-same-second-regrant',
        policyVersion: '2026-08',
        locale: 'pl',
        decisions: [preferenceDecision(true)],
        channelCode: 'web'
      })
    ).ok,
    true
  );
  const sameSecondProjection = await preferences.readPublicCatalogue({
    protectedToken: {
      tokenHash: 'a'.repeat(64),
      tokenKeyId: 'consent-key-2026'
    },
    locale: 'pl'
  });
  assert.equal(
    sameSecondProjection.ok && sameSecondProjection.data.purposes[0]?.selected,
    true,
    'same-second preference changes must project by fractional server time, never hashed event ID'
  );
  assert.equal(
    (
      await evidence.createSubject({
        subjectId: 'consent-subject-token-collision',
        protectedToken: {
          tokenHash: 'c'.repeat(64),
          tokenKeyId: 'consent-key-2026'
        }
      })
    ).ok,
    true
  );
  assert.equal(
    (
      await submitPreferences(preferences, {
        id: 'preference-action-token-collision',
        subjectId: 'consent-subject-token-collision',
        protectedToken: {
          tokenHash: 'a'.repeat(64),
          tokenKeyId: 'consent-key-2026'
        },
        requestId: 'preference-request-token-collision',
        policyVersion: '2026-08',
        locale: 'pl',
        decisions: [preferenceDecision(false)],
        channelCode: 'web'
      })
    ).ok,
    true,
    'the public candidate identity must be ignored; protected-token resolution is authoritative'
  );
  const changedPolicyPreferences = createConsentPreferenceService({
    repository: preferenceRepository,
    policy: {
      ...preferencePolicy,
      optionalPurposes: [
        {
          ...preferencePolicy.optionalPurposes[0]!,
          retentionPolicyCode: 'consent-evidence-36m' as never
        }
      ]
    },
    clock
  });
  assert.equal(
    (
      await submitPreferences(changedPolicyPreferences, {
        id: 'preference-action-party-1',
        subjectId: 'consent-subject-party-1',
        protectedToken: {
          tokenHash: 'a'.repeat(64),
          tokenKeyId: 'consent-key-2026'
        },
        requestId: 'preference-request-party-1',
        policyVersion: '2026-08',
        locale: 'pl',
        decisions: [preferenceDecision(true)],
        channelCode: 'web'
      })
    ).ok,
    false,
    'a changed normalized policy contract must conflict on replay'
  );

  const catalogue = createConsentCatalogueService({
    repository: preferenceRepository
  });
  assert.equal(
    (
      await catalogue.createDraftVersion({
        id: 'document-analytics-version-draft',
        documentId: 'document-analytics-notice',
        versionLabel: '2026-10',
        expectedDocumentLockVersion: 1
      })
    ).ok,
    true
  );
  assert.equal(
    (
      await catalogue.createDraftVersion({
        id: 'document-analytics-version-draft-stale',
        documentId: 'document-analytics-notice',
        versionLabel: '2026-11',
        expectedDocumentLockVersion: 1
      })
    ).ok,
    false,
    'draft creation must advance the parent document lock'
  );
  const [analyticsDocumentRows] = await pool.query(
    "SELECT lock_version FROM consent_documents WHERE id = 'document-analytics-notice'"
  );
  assert.deepEqual(analyticsDocumentRows, [{ lock_version: 2 }]);
  assert.equal(
    (
      await catalogue.createDraftVersion({
        id: 'document-terms-version-draft',
        documentId: 'document-terms',
        versionLabel: '2026-09',
        expectedDocumentLockVersion: 1
      })
    ).ok,
    true
  );
  const termsDraftLocalization = {
    id: 'document-terms-localization-draft-pl',
    locale: 'pl',
    title: 'Regulamin wersja robocza',
    bodyHtml: '<p>Wersja robocza.</p>'
  };
  assert.equal(
    (
      await catalogue.writeDraftLocalization(
        'document-terms-version-draft',
        termsDraftLocalization
      )
    ).ok,
    true
  );
  assert.equal(
    (
      await catalogue.publishVersion({
        versionId: 'document-terms-version-draft',
        actorId: 'staff-consent-runtime',
        expectedLockVersion: 1,
        effectiveAt: new Date(now.getTime() - 1_000),
        localizations: [termsDraftLocalization]
      })
    ).ok,
    false,
    'an effectiveAt in the past must be a conflict, not a database error'
  );
  const publicPreference = await preferences.readPublicCatalogue({
    protectedToken: {
      tokenHash: 'a'.repeat(64),
      tokenKeyId: 'consent-key-2026'
    },
    locale: 'pl'
  });
  assert.deepEqual(
    publicPreference.ok &&
      publicPreference.data.purposes[0]?.activeProviderGateIds,
    [],
    'the later token-resolved withdrawal must keep optional providers inactive'
  );
  if (publicPreference.ok) {
    assert.deepEqual(
      Object.keys(publicPreference.data.purposes[0]!.notice).sort(),
      ['documentCode', 'locale', 'versionLabel']
    );
    assert.equal(
      JSON.stringify(publicPreference.data).includes('consent-subject-party-1'),
      false
    );
    assert.equal(
      JSON.stringify(publicPreference.data).includes('contentHash'),
      false
    );
  }
  const updatedPreferenceSnapshot = {
    ...preferenceSnapshot,
    versionLabel: '2026-09',
    bodyHtml: '<p>Nowa dobrowolna analityka.</p>'
  };
  await database.insert(consentSchema.consentDocumentVersions).values({
    id: 'document-analytics-version-2',
    documentId: 'document-analytics-notice',
    versionLabel: updatedPreferenceSnapshot.versionLabel,
    state: 'published',
    effectiveAt: new Date('2026-08-24T11:00:00.000Z'),
    publishedAt: new Date('2026-08-24T10:00:00.000Z'),
    publishedBy: 'staff-consent-runtime',
    lockVersion: 1,
    createdAt: now,
    updatedAt: now
  });
  await database.insert(consentSchema.consentDocumentLocalizations).values({
    id: 'document-analytics-localization-pl-2',
    versionId: 'document-analytics-version-2',
    locale: 'pl',
    title: updatedPreferenceSnapshot.title,
    bodyHtml: updatedPreferenceSnapshot.bodyHtml,
    contentHash: computeConsentContentHash(updatedPreferenceSnapshot),
    lockVersion: 1,
    createdAt: now,
    updatedAt: now
  });
  const immutableReplay = await submitPreferences(preferences, {
    id: 'preference-action-party-1',
    subjectId: 'consent-subject-party-1',
    protectedToken: {
      tokenHash: 'a'.repeat(64),
      tokenKeyId: 'consent-key-2026'
    },
    requestId: 'preference-request-party-1',
    policyVersion: '2026-08',
    locale: 'pl',
    decisions: [preferenceDecision(true)],
    channelCode: 'web'
  });
  assert.equal(
    immutableReplay.ok && immutableReplay.replayed,
    true,
    'a successful action must replay against its immutable accepted notice after a later publication'
  );
  const [countsBeforeStale] = await pool.query(
    'SELECT (SELECT COUNT(*) FROM consent_subjects) AS subjects, (SELECT COUNT(*) FROM consent_preference_actions) AS actions, (SELECT COUNT(*) FROM consent_purpose_events) AS events'
  );
  const stalePresentation = await submitPreferences(preferences, {
    protectedToken: {
      tokenHash: 'f'.repeat(64),
      tokenKeyId: 'consent-key-2026'
    },
    requestId: 'preference-request-stale-v1',
    policyVersion: '2026-08',
    locale: 'pl',
    decisions: [preferenceDecision(true)],
    channelCode: 'web'
  });
  assert.equal(
    stalePresentation.ok,
    false,
    'a rendered v1 identity must conflict after v2 is published and effective'
  );
  const [countsAfterStale] = await pool.query(
    'SELECT (SELECT COUNT(*) FROM consent_subjects) AS subjects, (SELECT COUNT(*) FROM consent_preference_actions) AS actions, (SELECT COUNT(*) FROM consent_purpose_events) AS events'
  );
  assert.deepEqual(
    countsAfterStale,
    countsBeforeStale,
    'a stale rendered notice must create no subject, action, or purpose event'
  );
  const staleNoticePreference = await preferences.readPublicCatalogue({
    protectedToken: {
      tokenHash: 'a'.repeat(64),
      tokenKeyId: 'consent-key-2026'
    },
    locale: 'pl'
  });
  assert.equal(
    staleNoticePreference.ok &&
      staleNoticePreference.data.purposes[0]?.selected,
    false
  );
  assert.deepEqual(
    staleNoticePreference.ok &&
      staleNoticePreference.data.purposes[0]?.activeProviderGateIds,
    []
  );
  const reloadedNotice = await preferences.readPublicCatalogue({
    locale: 'pl'
  });
  assert.deepEqual(
    reloadedNotice.ok && reloadedNotice.data.purposes[0]?.notice,
    {
      documentCode: 'analytics-notice',
      versionLabel: '2026-09',
      locale: 'pl'
    },
    'a fresh render must expose only the public v2 notice identity'
  );
  const v2Decision = preferenceDecision(true, {
    documentCode: 'analytics-notice' as never,
    versionLabel: updatedPreferenceSnapshot.versionLabel,
    locale: updatedPreferenceSnapshot.locale
  });
  assert.equal(
    (
      await submitPreferences(preferences, {
        protectedToken: {
          tokenHash: 'f'.repeat(64),
          tokenKeyId: 'consent-key-2026'
        },
        requestId: 'preference-request-fresh-v2',
        policyVersion: '2026-08',
        locale: 'pl',
        decisions: [v2Decision],
        channelCode: 'web'
      })
    ).ok,
    true,
    'a reloaded v2 identity must be accepted'
  );
  const [v2Events] = await pool.query(
    'SELECT notice_document_code, notice_version_label, notice_locale, notice_content_hash FROM consent_purpose_events WHERE subject_id = (SELECT id FROM consent_subjects WHERE token_hash = ?) ORDER BY created_at DESC LIMIT 1',
    ['f'.repeat(64)]
  );
  assert.deepEqual(
    v2Events,
    [
      {
        notice_document_code: 'analytics-notice',
        notice_version_label: '2026-09',
        notice_locale: 'pl',
        notice_content_hash: computeConsentContentHash(
          updatedPreferenceSnapshot
        )
      }
    ],
    'the accepted event must persist only the server-resolved v2 tuple and hash'
  );

  const exactV1 = await evidence.readPublishedDocumentVersion({
    documentCode: 'analytics-notice' as never,
    versionLabel: '2026-08',
    locale: 'pl'
  });
  assert.equal(
    exactV1.ok,
    true,
    'the exact reader must keep an older published version readable after v2 becomes current'
  );
  assert.equal(
    exactV1.ok && exactV1.data.bodyHtml,
    preferenceSnapshot.bodyHtml
  );
  const currentV2 = await evidence.readPublishedDocument({
    documentCode: 'analytics-notice' as never,
    locale: 'pl'
  });
  assert.equal(
    currentV2.ok,
    true,
    'the current reader must still resolve the newest eligible version'
  );
  assert.equal(currentV2.ok && currentV2.data.versionLabel, '2026-09');

  async function seedExactDocument(input: {
    readonly code: string;
    readonly versionLabel: string;
    readonly state: 'draft' | 'published' | 'retired';
    readonly effectiveAt?: Date | null;
    readonly publishedAt?: Date | null;
    readonly contentHash?: string;
  }): Promise<void> {
    const documentId = `exact-${input.code}-document`;
    const versionId = `exact-${input.code}-version`;
    const localizationId = `exact-${input.code}-localization`;
    const snapshot = {
      documentCode: input.code as never,
      versionLabel: input.versionLabel,
      locale: 'pl',
      title: `Exact ${input.code}`,
      bodyHtml: `<p>${input.code}</p>`
    };
    await database.insert(consentSchema.consentDocuments).values({
      id: documentId,
      code: input.code as never,
      kind: 'other',
      enabled: true,
      lockVersion: 1,
      createdAt: now,
      updatedAt: now
    });
    await database.insert(consentSchema.consentDocumentVersions).values({
      id: versionId,
      documentId,
      versionLabel: input.versionLabel,
      state: input.state,
      effectiveAt: input.effectiveAt ?? null,
      publishedAt: input.publishedAt ?? null,
      publishedBy: input.state === 'draft' ? null : 'staff-consent-runtime',
      lockVersion: 1,
      createdAt: now,
      updatedAt: now
    });
    await database.insert(consentSchema.consentDocumentLocalizations).values({
      id: localizationId,
      versionId,
      locale: 'pl',
      title: snapshot.title,
      bodyHtml: snapshot.bodyHtml,
      contentHash: input.contentHash ?? computeConsentContentHash(snapshot),
      lockVersion: 1,
      createdAt: now,
      updatedAt: now
    });
  }

  await seedExactDocument({
    code: 'exact-draft',
    versionLabel: 'v1',
    state: 'draft'
  });
  await seedExactDocument({
    code: 'exact-future',
    versionLabel: 'v1',
    state: 'published',
    effectiveAt: new Date(now.getTime() + 86_400_000),
    publishedAt: new Date(now.getTime() - 1_000)
  });
  await seedExactDocument({
    code: 'exact-retired',
    versionLabel: 'v1',
    state: 'retired',
    publishedAt: new Date(now.getTime() - 1_000)
  });
  await seedExactDocument({
    code: 'exact-corrupt',
    versionLabel: 'v1',
    state: 'published',
    publishedAt: new Date(now.getTime() - 1_000),
    contentHash: 'f'.repeat(64)
  });
  for (const code of [
    'exact-draft',
    'exact-future',
    'exact-retired',
    'missing-document'
  ] as const) {
    const result = await evidence.readPublishedDocumentVersion({
      documentCode: code as never,
      versionLabel: 'v1',
      locale: 'pl'
    });
    assert.equal(result.ok, false, `${code} exact read must fail closed`);
    assert.equal(result.status, 404, `${code} exact read must be not-found`);
  }
  const corruptExact = await evidence.readPublishedDocumentVersion({
    documentCode: 'exact-corrupt' as never,
    versionLabel: 'v1',
    locale: 'pl'
  });
  assert.equal(
    corruptExact.ok,
    false,
    'a corrupt exact snapshot must fail closed'
  );
  assert.equal(
    corruptExact.status,
    503,
    'a corrupt exact snapshot must be unavailable'
  );

  assert.equal(
    (
      await evidence.createSubject({
        subjectId: 'consent-subject-party-1',
        protectedToken: {
          tokenHash: 'a'.repeat(64),
          tokenKeyId: 'consent-key-2026'
        }
      })
    ).ok,
    true,
    'subject create must replay'
  );
  const bound = await evidence.bindSubject({
    subjectId: 'consent-subject-party-1',
    partyId: 'party-1',
    expectedLockVersion: 1
  });
  assert.equal(bound.ok, true);
  const document = await evidence.readPublishedDocument({
    documentCode: 'terms' as never,
    locale: 'pl'
  });
  assert.equal(document.ok, true);
  if (!document.ok) throw new Error('published document missing');
  const receiptRequest = {
    id: 'receipt-party-1',
    subjectId: 'consent-subject-party-1',
    localization: document.data,
    kind: 'acknowledged' as const,
    channelCode: 'web' as const,
    requestId: 'receipt-request-party-1',
    correlationId: 'receipt-correlation-party-1',
    occurredAt: now
  };
  assert.equal((await evidence.recordDocumentReceipt(receiptRequest)).ok, true);
  assert.equal(
    (await evidence.recordDocumentReceipt(receiptRequest)).ok,
    true,
    'receipt must replay'
  );
  assert.equal(
    (
      await evidence.recordDocumentReceipt({
        ...receiptRequest,
        kind: 'presented'
      })
    ).ok,
    false,
    'changed receipt request must conflict'
  );

  const legalReceiptRequest = {
    subjectId: 'legal-provider-subject',
    partyId: 'party-legal-provider',
    receiptId: 'legal-provider-receipt',
    documentCode: 'terms',
    versionLabel: snapshot.versionLabel,
    locale: 'pl',
    kind: 'acknowledged' as const,
    channel: 'web' as const,
    requestId: 'legal-provider-request',
    occurredAt: legalOccurredAt,
    correlationId: 'legal-provider-correlation'
  } as const;
  const legalRecorded =
    await legalReceiptProvider.value.recordReceipt(legalReceiptRequest);
  assert.equal(legalRecorded.ok && legalRecorded.outcome, 'recorded');
  assert.equal(
    legalRecorded.ok && legalRecorded.value.occurredAt,
    legalOccurredAt.toISOString()
  );
  const legalReplayed =
    await legalReceiptProvider.value.recordReceipt(legalReceiptRequest);
  assert.equal(legalReplayed.ok && legalReplayed.outcome, 'replayed');
  assert.equal(
    legalReplayed.ok && legalReplayed.value.occurredAt,
    legalOccurredAt.toISOString()
  );
  const [legalReceiptRows] = await pool.query(
    "SELECT DATE_FORMAT(occurred_at, '%Y-%m-%d %H:%i:%s.%f') AS occurred_at FROM consent_document_receipts WHERE request_id = 'legal-provider-request'"
  );
  const storedLegalOccurredAt = (
    legalReceiptRows as Array<{ readonly occurred_at: string }>
  )[0]?.occurred_at;
  assert.ok(storedLegalOccurredAt, 'runtime legal receipt must be persisted');
  assert.equal(
    storedLegalOccurredAt,
    `${legalOccurredAt.toISOString().slice(0, 23).replace('T', ' ')}000`,
    'MariaDB/MySQL legal receipt persistence must retain .123 milliseconds'
  );
  await database
    .update(consentSchema.consentDocuments)
    .set({ enabled: false })
    .where(eq(consentSchema.consentDocuments.id, 'document-terms'));
  const legalReplayAfterRetire =
    await legalReceiptProvider.value.recordReceipt(legalReceiptRequest);
  assert.equal(
    legalReplayAfterRetire.ok && legalReplayAfterRetire.outcome,
    'replayed',
    'stored legal receipts must replay after publication is disabled'
  );
  await database
    .update(consentSchema.consentDocuments)
    .set({ enabled: true })
    .where(eq(consentSchema.consentDocuments.id, 'document-terms'));
  assert.equal(
    (
      await evidence.recordPurposeEvent({
        id: 'purpose-grant-party-1',
        subjectId: 'consent-subject-party-1',
        purposeId: 'purpose-analytics',
        action: 'granted',
        notice: document.data,
        channelCode: 'web',
        requestId: 'purpose-grant-request-party-1',
        occurredAt: now
      })
    ).ok,
    true
  );
  assert.equal(
    (
      await evidence.recordPurposeEvent({
        id: 'purpose-withdraw-party-1',
        subjectId: 'consent-subject-party-1',
        purposeId: 'purpose-analytics',
        action: 'withdrawn',
        notice: null,
        channelCode: 'web',
        requestId: 'purpose-withdraw-request-party-1',
        occurredAt: new Date(now.getTime() + 1_000)
      })
    ).ok,
    true
  );
  const purposeState = await evidence.readPurposeState(
    'consent-subject-party-1'
  );
  assert.equal(purposeState.ok && purposeState.data[0]?.active, false);
  await database.insert(consentSchema.consentPurposeEvents).values({
    id: 'purpose-future-grant',
    subjectId: 'consent-subject-party-1',
    purposeId: 'purpose-analytics',
    action: 'granted',
    documentLocalizationId: 'document-analytics-localization-pl-2',
    noticeDocumentCode: 'analytics-notice',
    noticeVersionLabel: updatedPreferenceSnapshot.versionLabel,
    noticeLocale: 'pl',
    noticeContentHash: computeConsentContentHash(updatedPreferenceSnapshot),
    channelCode: 'web',
    requestId: 'purpose-future-request',
    subjectSequence: 9_999,
    occurredAt: new Date(now.getTime() + 60_000),
    createdAt: now
  });
  const futureEventPreference = await preferences.readPublicCatalogue({
    protectedToken: {
      tokenHash: 'a'.repeat(64),
      tokenKeyId: 'consent-key-2026'
    },
    locale: 'pl'
  });
  assert.equal(
    futureEventPreference.ok &&
      futureEventPreference.data.purposes[0]?.selected,
    false,
    'future preference events must not become current grants'
  );

  const consent = createConsentPrivacyParticipantComposition({
    database,
    legalHoldReasonCode: 'controller-legal-dispute' as never,
    clock,
    idFactory
  });
  const restrictedProjectionToken = {
    tokenHash: 'd'.repeat(64),
    tokenKeyId: 'consent-key-2026'
  };
  assert.equal(
    (
      await evidence.createSubject({
        subjectId: 'consent-subject-rp',
        protectedToken: restrictedProjectionToken
      })
    ).ok,
    true
  );
  clockNow = new Date(now.getTime() + 1_000);
  assert.equal(
    (
      await submitPreferences(preferences, {
        id: 'preference-action-restricted-rp',
        subjectId: 'consent-subject-rp',
        protectedToken: restrictedProjectionToken,
        requestId: 'preference-request-restricted-projection',
        policyVersion: '2026-08',
        locale: 'pl',
        decisions: [v2Decision],
        channelCode: 'web'
      })
    ).ok,
    true
  );
  const staleBind = await evidence.bindSubject({
    subjectId: 'consent-subject-rp',
    partyId: 'party-restricted-projection',
    expectedLockVersion: 9
  });
  assert.equal(
    staleBind.ok === false && staleBind.code,
    'consent.changed_elsewhere',
    'binding at a stale version says the subject changed'
  );
  assert.equal(
    (
      await evidence.bindSubject({
        subjectId: 'consent-subject-rp',
        partyId: 'party-restricted-projection',
        expectedLockVersion: 1
      })
    ).ok,
    true
  );
  const rebind = await evidence.bindSubject({
    subjectId: 'consent-subject-rp',
    partyId: 'party-another',
    expectedLockVersion: 2
  });
  assert.equal(
    rebind.ok === false && rebind.code,
    'conflict',
    'a subject bound to another party is a refusal, not a stale version'
  );
  assert.equal(
    (
      await consent.repository.restrict(
        {
          identityResolution: identity(
            'party-restricted-projection',
            'active',
            1
          ),
          requestId: 'privacy-restrict-projection'
        },
        audit
      )
    ).completed,
    true
  );
  const restrictedProjection = await preferences.readPublicCatalogue({
    protectedToken: restrictedProjectionToken,
    locale: 'pl'
  });
  assert.equal(
    restrictedProjection.ok && restrictedProjection.data.purposes[0]?.selected,
    false,
    'restricted subjects must not project optional grants'
  );
  assert.deepEqual(
    restrictedProjection.ok &&
      restrictedProjection.data.purposes[0]?.activeProviderGateIds,
    [],
    'restricted subjects must not activate provider gates'
  );
  clockNow = new Date(now.getTime() + 2_000);
  assert.equal(
    (
      await submitPreferences(preferences, {
        id: 'preference-action-restricted-rp-wd',
        subjectId: 'consent-subject-rp',
        protectedToken: restrictedProjectionToken,
        requestId: 'preference-request-restricted-projection-withdraw',
        policyVersion: '2026-08',
        locale: 'pl',
        decisions: [{ ...v2Decision, granted: false }],
        channelCode: 'web'
      })
    ).ok,
    true,
    'restricted subjects may replace with a complete all-false set'
  );
  const activeIdentity = identity('party-1', 'active', 1);
  assert.equal(
    (await consent.repository.inspect(activeIdentity)).subjectExists,
    true
  );
  const exported = await consent.repository.export(
    {
      identityResolution: activeIdentity,
      requestId: 'privacy-export-party-1',
      maxRecords: 100,
      maxBytes: 100_000
    },
    audit
  );
  assert.equal(exported.completed, true);
  assert.ok(
    exported.records.some(
      (record) => record.recordType === 'consent.document-receipt'
    )
  );
  assert.equal(
    (
      await consent.repository.export(
        {
          identityResolution: activeIdentity,
          requestId: 'privacy-export-party-1',
          maxRecords: 101,
          maxBytes: 100_000
        },
        audit
      )
    ).outcome,
    'blocked',
    'changed export replay must fail closed'
  );
  assert.equal(
    (
      await consent.repository.restrict(
        {
          identityResolution: activeIdentity,
          requestId: 'privacy-restrict-party-1'
        },
        audit
      )
    ).completed,
    true
  );
  assert.equal(
    (
      await evidence.recordPurposeEvent({
        id: 'purpose-withdraw-restricted-party-1',
        subjectId: 'consent-subject-party-1',
        purposeId: 'purpose-analytics',
        action: 'withdrawn',
        notice: null,
        channelCode: 'web',
        requestId: 'purpose-withdraw-restricted-request-party-1',
        occurredAt: new Date(now.getTime() + 2_000)
      })
    ).ok,
    true,
    'withdrawal must remain available while processing is restricted'
  );
  assert.equal(
    (
      await evidence.recordPurposeEvent({
        id: 'purpose-grant-restricted-party-1',
        subjectId: 'consent-subject-party-1',
        purposeId: 'purpose-analytics',
        action: 'granted',
        notice: document.data,
        channelCode: 'web',
        requestId: 'purpose-grant-restricted-request-party-1',
        occurredAt: new Date(now.getTime() + 3_000)
      })
    ).ok,
    false,
    'new optional grants stay blocked while processing is restricted'
  );
  clockNow = new Date(now.getTime() + 4_000);
  const restrictedWithdrawal = await submitPreferences(preferences, {
    id: 'preference-action-restricted-wd',
    subjectId: 'consent-subject-party-1',
    protectedToken: {
      tokenHash: 'a'.repeat(64),
      tokenKeyId: 'consent-key-2026'
    },
    requestId: 'preference-request-restricted-withdrawal',
    policyVersion: '2026-08',
    locale: 'pl',
    decisions: [{ ...v2Decision, granted: false }],
    channelCode: 'web'
  });
  assert.equal(
    restrictedWithdrawal.ok,
    true,
    `restricted subjects may withdraw optional purposes: ${JSON.stringify(restrictedWithdrawal)}`
  );
  clockNow = new Date(now.getTime() + 5_000);
  assert.equal(
    (
      await submitPreferences(preferences, {
        id: 'preference-action-restricted-grant',
        subjectId: 'consent-subject-party-1',
        protectedToken: {
          tokenHash: 'a'.repeat(64),
          tokenKeyId: 'consent-key-2026'
        },
        requestId: 'preference-request-restricted-grant',
        policyVersion: '2026-08',
        locale: 'pl',
        decisions: [v2Decision],
        channelCode: 'web'
      })
    ).ok,
    false,
    'restricted subjects may not create optional grants'
  );
  const restrictedIdentity = identity('party-1', 'restricted', 2);
  assert.equal(
    (
      await consent.repository.placeLegalHold(
        {
          identityResolution: restrictedIdentity,
          requestId: 'privacy-hold-party-1'
        },
        audit
      )
    ).completed,
    true
  );
  assert.equal(
    (await consent.repository.inspect(restrictedIdentity)).legalHold,
    true
  );
  const heldAnonymization = {
    identityResolution: restrictedIdentity,
    requestId: 'privacy-anonymize-held-party-1',
    expectedCanonicalVersion: 2,
    retainEvidence: true
  } as const;
  assert.deepEqual(
    (await consent.repository.anonymize(heldAnonymization, audit)).blockerCodes,
    ['legal-hold-active']
  );
  assert.deepEqual(
    (await consent.repository.anonymize(heldAnonymization, audit)).blockerCodes,
    ['legal-hold-active'],
    'an exact blocked retry must replay its recorded blocker'
  );
  assert.equal(
    (
      await consent.repository.releaseLegalHold(
        {
          identityResolution: restrictedIdentity,
          requestId: 'privacy-release-party-1'
        },
        audit
      )
    ).completed,
    true
  );
  assert.equal(
    (
      await consent.repository.anonymize(
        {
          identityResolution: restrictedIdentity,
          requestId: 'privacy-anonymize-party-1',
          expectedCanonicalVersion: 2,
          retainEvidence: true
        },
        audit
      )
    ).completed,
    true
  );
  const [anonymizedRows] = await pool.query(
    "SELECT state, party_id, token_hash FROM consent_subjects WHERE id = 'consent-subject-party-1'"
  );
  assert.deepEqual(anonymizedRows, [
    { state: 'anonymized', party_id: null, token_hash: null }
  ]);
  const anonymizedRead = await preferences.readPublicCatalogue({
    protectedToken: {
      tokenHash: 'a'.repeat(64),
      tokenKeyId: 'consent-key-2026'
    },
    locale: 'pl'
  });
  assert.equal(
    anonymizedRead.ok && anonymizedRead.data.purposes[0]?.selected,
    false,
    'anonymized subjects must not project optional grants'
  );
  assert.deepEqual(
    anonymizedRead.ok && anonymizedRead.data.purposes[0]?.activeProviderGateIds,
    []
  );
  clockNow = new Date(now.getTime() + 6_000);
  assert.equal(
    (
      await submitPreferences(preferences, {
        id: 'preference-action-anonymized',
        subjectId: 'consent-subject-party-1',
        protectedToken: {
          tokenHash: 'a'.repeat(64),
          tokenKeyId: 'consent-key-2026'
        },
        requestId: 'preference-request-anonymized',
        policyVersion: '2026-08',
        locale: 'pl',
        decisions: [{ ...v2Decision, granted: false }],
        channelCode: 'web'
      })
    ).ok,
    true,
    'a detached old token is deliberately indistinguishable from a new anonymous token'
  );
  const [detachedTokenRows] = await pool.query(`
    SELECT subjects.state, subjects.party_id
      FROM consent_preference_actions actions
      JOIN consent_subjects subjects ON subjects.id = actions.subject_id
     WHERE actions.protocol_id = 'consent.preference.replace'
       AND actions.correlation_id = 'public:preference-request-anonymized'
  `);
  assert.deepEqual(
    detachedTokenRows,
    [{ state: 'active', party_id: null }],
    'reuse after detachment must create only a new unbound anonymous subject'
  );
  const [receiptRows] = await pool.query(
    'SELECT COUNT(*) AS count FROM consent_document_receipts'
  );
  assert.equal(
    Number((receiptRows as Array<{ count: number }>)[0]?.count),
    2,
    'anonymization retains detached evidence'
  );

  assert.equal(
    (
      await evidence.createSubject({
        subjectId: 'consent-subject-party-2',
        partyId: 'party-2'
      })
    ).ok,
    true
  );
  let coordinatorIdentity = identity('party-2', 'active', 1);
  const calls: string[] = [];
  const crmFinalizer = Object.freeze({
    descriptor: Object.freeze({
      participantId: 'crm',
      label: 'CRM test finalizer',
      contractVersion: 2,
      dataClasses: Object.freeze(['party'] as const),
      operations: Object.freeze([
        'export',
        'restrict',
        'rectify',
        'anonymize',
        'place-legal-hold',
        'release-legal-hold'
      ] as const)
    }),
    async inspect(context) {
      calls.push('crm:inspect');
      return {
        participantId: 'crm',
        canonicalSubjectId: context.identityResolution.canonicalSubjectId,
        canonicalVersion: context.identityResolution.canonicalVersion,
        familyCommitment: context.identityResolution.familyCommitment,
        correlationId: context.identityResolution.correlationId,
        available: true,
        subjectExists: true,
        subjectVersion: context.identityResolution.canonicalVersion,
        restricted: context.identityResolution.canonicalState === 'restricted',
        legalHold: false,
        blockerCodes: []
      };
    },
    async export(request) {
      return {
        participantId: 'crm',
        requestId: request.requestId,
        canonicalSubjectId: request.identityResolution.canonicalSubjectId,
        canonicalVersion: request.identityResolution.canonicalVersion,
        familyCommitment: request.identityResolution.familyCommitment,
        correlationId: request.identityResolution.correlationId,
        records: [],
        truncated: false,
        completed: true,
        outcome: 'completed',
        blockerCodes: []
      };
    },
    async restrict(request) {
      calls.push('crm:restrict');
      return action(
        'crm',
        request.identityResolution,
        'restrict',
        request.requestId
      );
    },
    async rectify(request) {
      return {
        ...action(
          'crm',
          request.identityResolution,
          'rectify',
          request.requestId
        ),
        appliedFieldCodes: []
      };
    },
    async anonymize(request, _audit, carrier) {
      calls.push(`crm:anonymize:${carrier ? 'carrier' : 'no-carrier'}`);
      return action(
        'crm',
        request.identityResolution,
        'anonymize',
        request.requestId
      );
    },
    async redact(request) {
      return action(
        'crm',
        request.identityResolution,
        'redact',
        request.requestId
      );
    },
    async placeLegalHold(request) {
      return action(
        'crm',
        request.identityResolution,
        'place-legal-hold',
        request.requestId
      );
    },
    async releaseLegalHold(request) {
      return action(
        'crm',
        request.identityResolution,
        'release-legal-hold',
        request.requestId
      );
    }
  } satisfies DataSubjectRetentionParticipantV2);
  const composition = normalizeDataSubjectRetentionCompositionV2([
    consent.registration,
    {
      participant: crmFinalizer,
      anonymizationRole: 'identity-finalizer',
      rectificationFieldCodes: []
    }
  ]);
  const coordinator = createDataSubjectRetentionCoordinatorV2({
    composition,
    identityResolver: {
      async resolveIdentityFamily() {
        return { ok: true as const, value: coordinatorIdentity };
      }
    }
  });
  assert.equal(
    (
      await coordinator.restrict(
        {
          subjectId: 'party-2',
          correlationId: coordinatorIdentity.correlationId,
          requestId: 'coordinator-restrict-party-2'
        },
        audit
      )
    ).completed,
    true
  );
  coordinatorIdentity = identity('party-2', 'restricted', 2);
  const carrier = issueDataSubjectRetentionReviewTokenCarrierV2(
    audit,
    { operation: 'anonymize', requestId: 'coordinator-anonymize-party-2' },
    'r'.repeat(43)
  );
  assert.equal(
    (
      await coordinator.anonymize(
        {
          subjectId: 'party-2',
          correlationId: coordinatorIdentity.correlationId,
          requestId: 'coordinator-anonymize-party-2',
          expectedCanonicalVersion: 2,
          retainEvidence: true
        },
        audit,
        carrier
      )
    ).completed,
    true
  );
  assert.ok(
    calls.indexOf('crm:anonymize:carrier') > calls.indexOf('crm:restrict')
  );
  const [partyTwo] = await pool.query(
    "SELECT state, party_id FROM consent_subjects WHERE id = 'consent-subject-party-2'"
  );
  assert.deepEqual(partyTwo, [{ state: 'anonymized', party_id: null }]);

  // These are real two-connection lock-order proofs. The raw barrier only
  // holds the document row; the preference replacement and v2 publication
  // themselves go through their public repository/service paths.
  async function prepareNoticeRaceFixture(name: 'a' | 'b') {
    const prefix = `race-${name}`;
    const documentId = `${prefix}-document`;
    const purposeId = `${prefix}-purpose`;
    const versionOneId = `${prefix}-version-1`;
    const localizationOneId = `${prefix}-localization-1`;
    const versionTwoId = `${prefix}-version-2`;
    const localizationTwoId = `${prefix}-localization-2`;
    const documentCode = `${prefix}-notice` as never;
    const purposeCode = `${prefix}-optional` as never;
    const versionOne = `${prefix}-v1`;
    const versionTwo = `${prefix}-v2`;
    const current = new Date(clockNow);
    const v1 = {
      documentCode,
      versionLabel: versionOne,
      locale: 'pl',
      title: `Notice ${name} v1`,
      bodyHtml: `<p>Notice ${name} v1.</p>`
    };
    await database.insert(consentSchema.consentDocuments).values({
      id: documentId,
      code: documentCode,
      kind: 'purpose-notice',
      enabled: true,
      lockVersion: 1,
      createdAt: current,
      updatedAt: current
    });
    await database.insert(consentSchema.consentDocumentVersions).values({
      id: versionOneId,
      documentId,
      versionLabel: versionOne,
      state: 'published',
      effectiveAt: null,
      publishedAt: new Date(current.getTime() - 1_000),
      publishedBy: 'race-fixture',
      lockVersion: 1,
      createdAt: current,
      updatedAt: current
    });
    await database.insert(consentSchema.consentDocumentLocalizations).values({
      id: localizationOneId,
      versionId: versionOneId,
      locale: 'pl',
      title: v1.title,
      bodyHtml: v1.bodyHtml,
      contentHash: computeConsentContentHash(v1),
      lockVersion: 1,
      createdAt: current,
      updatedAt: current
    });
    await database.insert(consentSchema.consentPurposes).values({
      id: purposeId,
      code: purposeCode,
      categoryCode: 'measurement',
      policyCode: `${prefix}-policy`,
      labelMessageKey: `${prefix}.label`,
      descriptionMessageKey: null,
      active: true,
      sortOrder: name === 'a' ? 91 : 92,
      lockVersion: 1,
      createdAt: current,
      updatedAt: current
    });
    const policy = {
      policyVersion: `${prefix}-policy-v1`,
      publicProtocolId: 'consent.preference.replace',
      optionalPurposes: [
        {
          purposeCode,
          expectedPolicyCode: `${prefix}-policy` as never,
          legalBasis: 'consent' as const,
          noticeDocumentCode: documentCode,
          retentionPolicyCode: 'consent-evidence-24m' as never,
          providerGateIds: [`${prefix}-gate`]
        }
      ]
    };
    const catalogue = createConsentCatalogueService({
      repository: createConsentCatalogueRepository({ database, clock })
    });
    assert.equal(
      (
        await catalogue.createDraftVersion({
          id: versionTwoId,
          documentId,
          versionLabel: versionTwo,
          expectedDocumentLockVersion: 1
        })
      ).ok,
      true,
      `${prefix}: public draft creation must succeed`
    );
    const v2Draft = {
      id: localizationTwoId,
      locale: 'pl',
      title: `Notice ${name} v2`,
      bodyHtml: `<p>Notice ${name} v2.</p>`
    };
    assert.equal(
      (await catalogue.writeDraftLocalization(versionTwoId, v2Draft)).ok,
      true,
      `${prefix}: public draft localization must succeed`
    );
    return {
      prefix,
      documentId,
      purposeCode,
      versionTwoId,
      policy,
      v1,
      v2: {
        documentCode,
        versionLabel: versionTwo,
        locale: 'pl',
        title: v2Draft.title,
        bodyHtml: v2Draft.bodyHtml
      },
      publish: () =>
        catalogue.publishVersion({
          versionId: versionTwoId,
          actorId: 'race-fixture',
          expectedLockVersion: 1,
          localizations: [v2Draft]
        })
    };
  }

  async function raceMutationCounts(tokenHash: string, correlationId: string) {
    const [rows] = await pool.query(
      `
      SELECT
        (SELECT COUNT(*) FROM consent_subjects WHERE token_hash = ?) AS subjects,
        (SELECT COUNT(*) FROM consent_preference_actions WHERE correlation_id = ?) AS actions,
        (SELECT COUNT(*) FROM consent_purpose_events events
           JOIN consent_subjects subjects ON subjects.id = events.subject_id
          WHERE subjects.token_hash = ?) AS events
    `,
      [tokenHash, correlationId, tokenHash]
    );
    return (
      rows as Array<{
        readonly subjects: number;
        readonly actions: number;
        readonly events: number;
      }>
    )[0];
  }

  async function runPreferenceRace(
    fixture: Awaited<ReturnType<typeof prepareNoticeRaceFixture>>,
    tokenHash: string,
    correlationId: string
  ) {
    const worker = createSeparateConsentDatabase();
    const connectionId = await configureBoundedLockWait(worker.pool);
    const service = createConsentPreferenceService({
      repository: createConsentCatalogueRepository({
        database: worker.database,
        clock
      }),
      policy: fixture.policy,
      clock
    });
    const request = {
      protectedToken: { tokenHash, tokenKeyId: 'race-consent-key' },
      policyVersion: fixture.policy.policyVersion,
      locale: 'pl',
      decisions: [
        {
          purposeCode: fixture.purposeCode,
          granted: true,
          presentedNotice: {
            documentCode: fixture.v1.documentCode,
            versionLabel: fixture.v1.versionLabel,
            locale: 'pl'
          }
        }
      ]
    };
    return {
      connectionId,
      async run() {
        try {
          return await service.replaceOptionalPreferences(request, {
            correlationId,
            channelCode: 'web'
          });
        } finally {
          await worker.pool.end();
        }
      }
    };
  }

  async function runPublicationRace(
    fixture: Awaited<ReturnType<typeof prepareNoticeRaceFixture>>
  ) {
    const worker = createSeparateConsentDatabase();
    const connectionId = await configureBoundedLockWait(worker.pool);
    const catalogue = createConsentCatalogueService({
      repository: createConsentCatalogueRepository({
        database: worker.database,
        clock
      })
    });
    return {
      connectionId,
      async run() {
        try {
          return await catalogue.publishVersion({
            versionId: fixture.versionTwoId,
            actorId: 'race-publisher',
            expectedLockVersion: 1,
            localizations: [
              {
                id: `${fixture.prefix}-localization-2`,
                locale: 'pl',
                title: fixture.v2.title,
                bodyHtml: fixture.v2.bodyHtml
              }
            ]
          });
        } finally {
          await worker.pool.end();
        }
      }
    };
  }

  const raceA = await prepareNoticeRaceFixture('a');
  const raceAPreference = await runPreferenceRace(
    raceA,
    '1'.repeat(64),
    'race-a-preference'
  );
  const raceAPublication = await runPublicationRace(raceA);
  const raceABarrier = await lockDocumentBarrier(raceA.documentId);
  let raceAPreferenceResult: ReturnType<typeof raceAPreference.run> | undefined;
  let raceAPublicationResult:
    ReturnType<typeof raceAPublication.run> | undefined;
  try {
    raceAPreferenceResult = raceAPreference.run();
    await assertOperationQueuedOnDocument(
      raceA.documentId,
      raceA.v1.documentCode,
      [raceAPreference.connectionId],
      raceAPreferenceResult,
      'preference queued before publication'
    );
    raceAPublicationResult = raceAPublication.run();
    await assertOperationQueuedOnDocument(
      raceA.documentId,
      raceA.v1.documentCode,
      [raceAPreference.connectionId, raceAPublication.connectionId],
      raceAPublicationResult,
      'publication queued after preference'
    );
    await raceABarrier.release();
    const [preferenceResult, publicationResult] = await Promise.all([
      raceAPreferenceResult,
      raceAPublicationResult
    ]);
    assert.equal(
      preferenceResult.ok,
      true,
      'race A: v1 preference must complete first without deadlock'
    );
    assert.equal(
      publicationResult.ok,
      true,
      'race A: queued v2 publication must complete without deadlock'
    );
    const [events] = await pool.query(
      `
      SELECT events.notice_document_code, events.notice_version_label, events.notice_locale, events.notice_content_hash
        FROM consent_purpose_events events
        JOIN consent_subjects subjects ON subjects.id = events.subject_id
       WHERE subjects.token_hash = ?
    `,
      ['1'.repeat(64)]
    );
    assert.deepEqual(
      events,
      [
        {
          notice_document_code: 'race-a-notice',
          notice_version_label: 'race-a-v1',
          notice_locale: 'pl',
          notice_content_hash: computeConsentContentHash(raceA.v1)
        }
      ],
      'race A: accepted preference must persist the server-resolved v1 tuple and hash'
    );
  } catch (error) {
    await raceABarrier.abandon().catch(() => undefined);
    await Promise.allSettled([
      ...(raceAPreferenceResult === undefined ? [] : [raceAPreferenceResult]),
      ...(raceAPublicationResult === undefined ? [] : [raceAPublicationResult])
    ]);
    throw error;
  }

  const raceB = await prepareNoticeRaceFixture('b');
  const raceBPreferenceCorrelation = 'race-b-stale-preference';
  const raceBToken = '2'.repeat(64);
  const raceBCountsBefore = await raceMutationCounts(
    raceBToken,
    raceBPreferenceCorrelation
  );
  const raceBPublication = await runPublicationRace(raceB);
  const raceBPreference = await runPreferenceRace(
    raceB,
    raceBToken,
    raceBPreferenceCorrelation
  );
  const raceBBarrier = await lockDocumentBarrier(raceB.documentId);
  let raceBPublicationResult:
    ReturnType<typeof raceBPublication.run> | undefined;
  let raceBPreferenceResult: ReturnType<typeof raceBPreference.run> | undefined;
  try {
    raceBPublicationResult = raceBPublication.run();
    await assertOperationQueuedOnDocument(
      raceB.documentId,
      raceB.v1.documentCode,
      [raceBPublication.connectionId],
      raceBPublicationResult,
      'publication queued before stale preference'
    );
    raceBPreferenceResult = raceBPreference.run();
    await assertOperationQueuedOnDocument(
      raceB.documentId,
      raceB.v1.documentCode,
      [raceBPublication.connectionId, raceBPreference.connectionId],
      raceBPreferenceResult,
      'stale preference queued after publication'
    );
    await raceBBarrier.release();
    const [publicationResult, preferenceResult] = await Promise.all([
      raceBPublicationResult,
      raceBPreferenceResult
    ]);
    assert.equal(
      publicationResult.ok,
      true,
      'race B: v2 publication must win the document lock without deadlock'
    );
    assert.equal(
      preferenceResult.ok,
      false,
      'race B: stale v1 preference must conflict after v2 publication'
    );
    assert.equal(
      preferenceResult.ok ? undefined : preferenceResult.code,
      'conflict'
    );
    assert.deepEqual(
      await raceMutationCounts(raceBToken, raceBPreferenceCorrelation),
      raceBCountsBefore,
      'race B: stale preference must create no subject, action, or event'
    );
  } catch (error) {
    await raceBBarrier.abandon().catch(() => undefined);
    await Promise.allSettled([
      ...(raceBPublicationResult === undefined ? [] : [raceBPublicationResult]),
      ...(raceBPreferenceResult === undefined ? [] : [raceBPreferenceResult])
    ]);
    throw error;
  }

  console.log(
    `Verified consent evidence runtime, privacy participant, and coordinator composition in ${databaseName}.`
  );
} finally {
  try {
    if (ownsFixture) await clearFixture();
  } finally {
    await pool.end();
  }
}
