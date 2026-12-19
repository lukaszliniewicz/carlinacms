import { createHash, createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { drizzle } from 'drizzle-orm/mysql2';
import { createPool, type Pool, type PoolConnection } from 'mysql2/promise';
import * as coreSchema from '@carlinacms/sveltekit/server/db/schema/core';
import * as crmSchema from '@carlinacms/module-crm/server/db-schema';
import { createCrmPartyDirectoryProvider } from '@carlinacms/module-crm/server/provider';
import { createCrmDataSubjectIdentityProvider } from '@carlinacms/module-crm/server/provider';
import { computeCrmIdentityFamilyCommitment } from '@carlinacms/module-crm/server/identity-contracts';
import type { CrmDatabase } from '@carlinacms/module-crm/server/database';
import type {
  CrmIdFactory,
  CrmLookupProtector
} from '@carlinacms/module-crm/server/contracts';
import { createCrmAdminService } from '@carlinacms/module-crm/server/admin-service';
import { createCrmPrivacyParticipantComposition } from '@carlinacms/module-crm/server/privacy-participant';
import {
  canonicalCrmPrivacyExportRequest,
  canonicalCrmPrivacyRectificationRequest
} from '@carlinacms/module-crm/server/privacy-contracts';
import { dataSubjectRetentionAuditContextFromOperation } from '@carlinacms/sveltekit/server/privacy-audit';
import { issueDataSubjectRetentionReviewTokenCarrierV2 } from '@carlinacms/sveltekit/server/privacy-review-token';
import {
  CRM_MANUAL_SOURCE,
  type CrmAdminPartyInput
} from '@carlinacms/module-crm/server/admin-contracts';
import type { CrmAssociationCatalog } from '@carlinacms/module-crm/server/association-contracts';
import type { PackageMigrationManifest } from '@carlinacms/core/migrations';
// The regression deliberately exercises the production package migration
// executor and MySQL adapter, rather than a serial copy of their behavior.
import {
  createBackupReceipt,
  createPackageMigrationPlan,
  executePackageMigrationPlan
} from '../../packages/cms-cli/src/migration-executor.mjs';
import { createMysqlMigrationAdapter } from '../../packages/cms-cli/src/mysql-migration-adapter.mjs';
import type {
  DataSubjectIdentityResolution,
  DataSubjectIdentityResolver
} from '@carlinacms/core/data-subject-retention';
import type {
  PartyDirectoryContract,
  PartySnapshot,
  UpsertPartyBySourceKeyRequest,
  UpsertPartyBySourceKeyResult
} from '@carlinacms/domain-contracts';

type MigrationPlanInput = Parameters<typeof createPackageMigrationPlan>[0];
type ResolvedPackageMigration = MigrationPlanInput['migrations'][number];
type PackageMigrationManifestInput = Pick<
  PackageMigrationManifest,
  'owner' | 'migrations'
>;
type MysqlMigrationAdapter = Awaited<
  ReturnType<typeof createMysqlMigrationAdapter>
>;
type MigrationPlanAdapter = Pick<
  MysqlMigrationAdapter,
  'databaseFingerprint' | 'listApplied'
>;

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
const migrationRoot = path.join(repositoryRoot, 'packages');
const testDatabaseUrl = process.env.MIGRATION_TEST_DATABASE_URL?.trim();

if (!testDatabaseUrl) {
  throw new Error(
    'crm:verify:mariadb requires MIGRATION_TEST_DATABASE_URL for a disposable MariaDB database.'
  );
}

const parsedDatabaseUrl = new URL(testDatabaseUrl);
const databaseName = decodeURIComponent(
  parsedDatabaseUrl.pathname.replace(/^\/+/, '')
);
if (!['mysql:', 'mariadb:'].includes(parsedDatabaseUrl.protocol)) {
  throw new Error(
    'MIGRATION_TEST_DATABASE_URL must use mysql:// or mariadb://.'
  );
}
if (!['127.0.0.1', 'localhost', '::1'].includes(parsedDatabaseUrl.hostname)) {
  throw new Error(
    'MIGRATION_TEST_DATABASE_URL must target a loopback disposable database.'
  );
}
if (
  !/^[A-Za-z0-9_]+$/.test(databaseName) ||
  !/(^|[_-])(test|verify)([_-]|$)/iu.test(databaseName)
) {
  throw new Error(
    'MIGRATION_TEST_DATABASE_URL must name a simple database containing test or verify.'
  );
}

const schema = { ...coreSchema, ...crmSchema };
const associationCatalog: CrmAssociationCatalog = {
  defaultLocale: 'en',
  fallbackLocale: 'pl',
  tags: [
    {
      key: 'vip',
      labels: { en: 'VIP', pl: 'Ważny' },
      fallbackLabel: 'VIP',
      color: '#123456'
    },
    {
      key: 'newsletter',
      labels: { en: 'Newsletter' },
      fallbackLabel: 'Newsletter'
    },
    { key: 'prospect', labels: { en: 'Prospect' }, fallbackLabel: 'Prospect' }
  ],
  relationshipTypes: [
    {
      key: 'colleague',
      sourceLabels: { en: 'Colleague' },
      targetLabels: { en: 'Colleague' },
      fallbackSourceLabel: 'Colleague',
      fallbackTargetLabel: 'Colleague'
    },
    {
      key: 'employer',
      sourceLabels: { en: 'Employs' },
      targetLabels: { en: 'Is employed by' },
      fallbackSourceLabel: 'Employs',
      fallbackTargetLabel: 'Is employed by',
      sourceKinds: ['organization'],
      targetKinds: ['person']
    }
  ]
};
let pool: Pool | undefined;
let database: CrmDatabase | undefined;
let ownsSchema = false;

function requireDatabase(): CrmDatabase {
  if (!database)
    throw new Error('The MariaDB test database was not initialized.');
  return database;
}

function requirePool(): Pool {
  if (!pool) throw new Error('The MariaDB test pool was not initialized.');
  return pool;
}

async function migrationSql(
  packageName: string,
  file: string
): Promise<string> {
  return readFile(
    path.join(migrationRoot, packageName, 'migrations', file),
    'utf8'
  );
}

async function loadCrmMigrationDefinitions(): Promise<
  ResolvedPackageMigration[]
> {
  const packageManifest = JSON.parse(
    await readFile(
      path.join(migrationRoot, 'modules/crm', 'package.json'),
      'utf8'
    )
  ) as { version: string };
  const migrationManifest = JSON.parse(
    await readFile(
      path.join(migrationRoot, 'modules/crm', 'migrations/manifest.json'),
      'utf8'
    )
  ) as PackageMigrationManifestInput;
  const crmArtifact = (file: string) =>
    migrationSql('modules/crm', file.replace(/^migrations\//, ''));
  const crmMigrations: ResolvedPackageMigration[] = await Promise.all(
    migrationManifest.migrations.map(async (entry) => {
      // The manifest adoption artifact is unresolved until its SQL is loaded below.
      const { adoption: _manifestAdoption, ...migrationDefinition } = entry;
      const safety = {
        backup: entry.safety.backup,
        preflight: {
          ...entry.safety.preflight,
          sql: await crmArtifact(entry.safety.preflight.file)
        },
        postflight: {
          ...entry.safety.postflight,
          sql: await crmArtifact(entry.safety.postflight.file)
        },
        rollback: {
          ...entry.safety.rollback,
          sql: await crmArtifact(entry.safety.rollback.file)
        },
        postRollback: {
          ...entry.safety.postRollback,
          sql: await crmArtifact(entry.safety.postRollback.file)
        }
      };
      const adoption: ResolvedPackageMigration['adoption'] = entry.adoption
        ? {
            ...entry.adoption,
            postflight: {
              ...entry.adoption.postflight,
              sql: await crmArtifact(entry.adoption.postflight.file)
            }
          }
        : undefined;
      return {
        ...migrationDefinition,
        owner: migrationManifest.owner,
        packageVersion: packageManifest.version,
        sql: await crmArtifact(entry.file),
        safety,
        ...(adoption ? { adoption } : {})
      };
    })
  );
  const coreManifest = JSON.parse(
    await readFile(
      path.join(migrationRoot, 'cms-sveltekit', 'migrations/manifest.json'),
      'utf8'
    )
  ) as PackageMigrationManifestInput;
  const coreEntry = coreManifest.migrations.find(
    (entry) => entry.id === '@carlinacms/sveltekit:0001'
  );
  if (!coreEntry)
    throw new Error('Core 0001 migration definition was not found.');
  if (coreEntry.adoption !== undefined) {
    throw new Error('Core 0001 fixture expects no adoption oracle.');
  }
  const { adoption: _coreAdoption, ...coreDefinition } = coreEntry;
  const coreArtifact = (file: string) =>
    migrationSql('cms-sveltekit', file.replace(/^migrations\//, ''));
  const coreSafety = {
    backup: coreEntry.safety.backup,
    preflight: {
      ...coreEntry.safety.preflight,
      sql: await coreArtifact(coreEntry.safety.preflight.file)
    },
    postflight: {
      ...coreEntry.safety.postflight,
      sql: await coreArtifact(coreEntry.safety.postflight.file)
    },
    rollback: {
      ...coreEntry.safety.rollback,
      sql: await coreArtifact(coreEntry.safety.rollback.file)
    },
    postRollback: {
      ...coreEntry.safety.postRollback,
      sql: await coreArtifact(coreEntry.safety.postRollback.file)
    }
  };
  return [
    {
      ...coreDefinition,
      owner: coreManifest.owner,
      packageVersion: '0.5.3',
      sql: await coreArtifact(coreEntry.file),
      safety: coreSafety
    },
    ...crmMigrations
  ];
}

async function scalar<
  T extends Record<string, unknown> = Record<string, unknown>
>(sql: string, params: (string | number | null)[] = []): Promise<T> {
  const [result] = await requirePool().query(sql, params);
  const row = Array.isArray(result) ? result[0] : undefined;
  if (!row || typeof row !== 'object')
    throw new Error('Expected a MariaDB result row.');
  return row as T;
}

async function rows<
  T extends Record<string, unknown> = Record<string, unknown>
>(sql: string, params: (string | number | null)[] = []): Promise<T[]> {
  const [result] = await requirePool().query(sql, params);
  if (!Array.isArray(result)) throw new Error('Expected MariaDB result rows.');
  return result as T[];
}

async function waitForInnoDbLockWait(
  tablePattern: string,
  queryFragment = tablePattern,
  timeoutMs = 5000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const transactions = await rows<{
      trx_state: string;
      trx_query: string | null;
    }>(
      `SELECT trx_state, trx_query
         FROM information_schema.INNODB_TRX
        WHERE trx_state = 'LOCK WAIT'
          AND trx_query LIKE ?`,
      [`%${queryFragment}%`]
    );
    if (transactions.length > 0) return;
    const row = await scalar<{ waits: number | string }>(
      `SELECT COUNT(*) AS waits
         FROM information_schema.INNODB_LOCK_WAITS AS waits
         JOIN information_schema.INNODB_LOCKS AS requested
           ON requested.lock_id = waits.requested_lock_id
        WHERE requested.lock_table LIKE ?`,
      [`%${tablePattern}%`]
    );
    if (Number(row.waits) > 0) return;
    // MariaDB 11.8 may omit a SELECT ... FOR UPDATE wait from both InnoDB
    // lock views while the statement remains active. The exact locking query
    // in PROCESSLIST is the bounded fallback barrier for that server behavior.
    const active = await rows<{ state: string | null; info: string | null }>(
      `SELECT state, info
         FROM information_schema.PROCESSLIST
        WHERE id <> CONNECTION_ID()
          AND command = 'Query'
          AND LOWER(info) LIKE LOWER(?)`,
      [`%${queryFragment}%`]
    );
    if (
      active.some(
        (process) =>
          process.state?.toLowerCase().includes('metadata lock') ||
          (process.info?.toLowerCase().includes('for update') &&
            process.state !== 'Sleep')
      )
    )
      return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Timed out waiting for an InnoDB lock on ${tablePattern}.`);
}

async function expectContract(sql: string, label: string): Promise<void> {
  const [result] = await requirePool().query(sql);
  const candidates = Array.isArray(result)
    ? result.flatMap((candidate) =>
        Array.isArray(candidate) ? candidate : [candidate]
      )
    : [];
  const row = [...candidates]
    .reverse()
    .find(
      (candidate) =>
        candidate && typeof candidate === 'object' && 'ok' in candidate
    ) as { ok: number; message: string } | undefined;
  if (!row)
    throw new Error(`${label}: contract query did not return an ok row.`);
  if (Number(row.ok) !== 1) throw new Error(`${label}: ${row.message}`);
}

async function installFreshSchema(
  includeOperationReviews = true
): Promise<void> {
  const existing = await rows<{ table_name: string }>(
    'SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()'
  );
  if (existing.length > 0) {
    throw new Error(
      `Refusing non-empty disposable database "${databaseName}".`
    );
  }
  ownsSchema = true;

  // These are the smallest installation-owned prerequisites for the immutable
  // migrations under test. Their shape is intentionally not a second copy of
  // the CRM production DDL.
  await requirePool().query(`
    CREATE TABLE pages (
      id VARCHAR(36) NOT NULL PRIMARY KEY,
      body_html LONGTEXT NOT NULL
    ) ENGINE=InnoDB;
    CREATE TABLE site_locales (
      code VARCHAR(35) NOT NULL PRIMARY KEY,
      english_name VARCHAR(120) NOT NULL,
      native_name VARCHAR(120) NOT NULL,
      direction VARCHAR(3) NOT NULL DEFAULT 'ltr',
      og_locale VARCHAR(35) NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'published',
      sort_order INT NOT NULL DEFAULT 0,
      lock_version INT NOT NULL DEFAULT 1,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX site_locales_status_order_idx (status, sort_order)
    ) ENGINE=InnoDB;
    CREATE TABLE audit_events (
      id VARCHAR(36) NOT NULL PRIMARY KEY,
      actor_id VARCHAR(36) NULL,
      action VARCHAR(120) NOT NULL,
      entity_type VARCHAR(40) NULL,
      entity_id VARCHAR(36) NULL,
      payload JSON NULL,
      ip_address VARCHAR(64) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX audit_entity_idx (entity_type, entity_id),
      INDEX audit_created_idx (created_at, id)
    ) ENGINE=InnoDB;
    INSERT INTO site_locales
      (code, english_name, native_name, direction, og_locale, status)
    VALUES
      ('en', 'English', 'English', 'ltr', 'en_US', 'active'),
      ('pl', 'Polish', 'Polski', 'ltr', 'pl_PL', 'active');
  `);

  const corePreflight = await migrationSql(
    'cms-sveltekit',
    '0001-structured-content.preflight.sql'
  );
  const coreApply = await migrationSql(
    'cms-sveltekit',
    '0001-structured-content.sql'
  );
  const corePostflight = await migrationSql(
    'cms-sveltekit',
    '0001-structured-content.postflight.sql'
  );
  await expectContract(corePreflight, 'Core 0001 preflight');
  await requirePool().query(coreApply);
  await expectContract(corePostflight, 'Core 0001 postflight');

  const crmPreflight = await migrationSql(
    'modules/crm',
    '0001-private-directory-foundation.preflight.sql'
  );
  const crmApply = await migrationSql(
    'modules/crm',
    '0001-private-directory-foundation.sql'
  );
  const crmPostflight = await migrationSql(
    'modules/crm',
    '0001-private-directory-foundation.postflight.sql'
  );
  await expectContract(crmPreflight, 'CRM 0001 preflight');
  await requirePool().query(crmApply);
  await expectContract(crmPostflight, 'CRM 0001 postflight');

  const crmTimelinePreflight = await migrationSql(
    'modules/crm',
    '0002-interaction-request-id.preflight.sql'
  );
  const crmTimelineApply = await migrationSql(
    'modules/crm',
    '0002-interaction-request-id.sql'
  );
  const crmTimelinePostflight = await migrationSql(
    'modules/crm',
    '0002-interaction-request-id.postflight.sql'
  );
  await expectContract(
    crmTimelinePreflight,
    'CRM 0002 interaction request-id preflight'
  );
  await requirePool().query(crmTimelineApply);
  await expectContract(
    crmTimelinePostflight,
    'CRM 0002 interaction request-id postflight'
  );

  const crmMergePreflight = await migrationSql(
    'modules/crm',
    '0003-party-merge-redirects.preflight.sql'
  );
  const crmMergeApply = await migrationSql(
    'modules/crm',
    '0003-party-merge-redirects.sql'
  );
  const crmMergePostflight = await migrationSql(
    'modules/crm',
    '0003-party-merge-redirects.postflight.sql'
  );
  await expectContract(crmMergePreflight, 'CRM 0003 party-merge preflight');
  await requirePool().query(crmMergeApply);
  await expectContract(crmMergePostflight, 'CRM 0003 party-merge postflight');

  const crmPrivacyPreflight = await migrationSql(
    'modules/crm',
    '0004-privacy-lifecycle-foundation.preflight.sql'
  );
  const crmPrivacyApply = await migrationSql(
    'modules/crm',
    '0004-privacy-lifecycle-foundation.sql'
  );
  const crmPrivacyPostflight = await migrationSql(
    'modules/crm',
    '0004-privacy-lifecycle-foundation.postflight.sql'
  );
  await expectContract(
    crmPrivacyPreflight,
    'CRM 0004 privacy lifecycle preflight'
  );
  await requirePool().query(crmPrivacyApply);
  await expectContract(
    crmPrivacyPostflight,
    'CRM 0004 privacy lifecycle postflight'
  );

  const crmPrivacyFamilyPreflight = await migrationSql(
    'modules/crm',
    '0005-privacy-family-commitment.preflight.sql'
  );
  const crmPrivacyFamilyApply = await migrationSql(
    'modules/crm',
    '0005-privacy-family-commitment.sql'
  );
  const crmPrivacyFamilyPostflight = await migrationSql(
    'modules/crm',
    '0005-privacy-family-commitment.postflight.sql'
  );
  await expectContract(
    crmPrivacyFamilyPreflight,
    'CRM 0005 privacy family commitment preflight'
  );
  await requirePool().query(crmPrivacyFamilyApply);
  await expectContract(
    crmPrivacyFamilyPostflight,
    'CRM 0005 privacy family commitment postflight'
  );

  if (includeOperationReviews) {
    const crmPrivacyReviewsPreflight = await migrationSql(
      'modules/crm',
      '0006-privacy-operation-reviews.preflight.sql'
    );
    const crmPrivacyReviewsApply = await migrationSql(
      'modules/crm',
      '0006-privacy-operation-reviews.sql'
    );
    const crmPrivacyReviewsPostflight = await migrationSql(
      'modules/crm',
      '0006-privacy-operation-reviews.postflight.sql'
    );
    await expectContract(
      crmPrivacyReviewsPreflight,
      'CRM 0006 privacy operation reviews preflight'
    );
    await requirePool().query(crmPrivacyReviewsApply);
    await expectContract(
      crmPrivacyReviewsPostflight,
      'CRM 0006 privacy operation reviews postflight'
    );
  }
}

async function cleanFreshSchema(): Promise<void> {
  // This hook only runs after the validated loopback/database-name checks above.
  await requirePool().query(`
    SET FOREIGN_KEY_CHECKS = 0;
    DROP TABLE IF EXISTS carlinacms_migrations;
    DROP TABLE IF EXISTS crm_party_privacy_operation_reviews;
    DROP TABLE IF EXISTS crm_party_privacy_operation_reviews__0006_rollback_retired;
    DROP TABLE IF EXISTS crm_party_privacy_export_reviews__0006_retired;
    DROP TABLE IF EXISTS crm_party_privacy_export_reviews;
    DROP TABLE IF EXISTS crm_party_legal_hold_state;
    DROP TABLE IF EXISTS crm_party_privacy_action_fields;
    DROP TABLE IF EXISTS crm_party_privacy_action_blockers;
    DROP TABLE IF EXISTS crm_party_privacy_actions;
    DROP TABLE IF EXISTS crm_party_merge_reviews;
    DROP TABLE IF EXISTS crm_party_merge_redirects;
    DROP TABLE IF EXISTS crm_party_sources;
    DROP TABLE IF EXISTS crm_interactions;
    DROP TABLE IF EXISTS crm_party_tags;
    DROP TABLE IF EXISTS crm_tags;
    DROP TABLE IF EXISTS crm_party_relationships;
    DROP TABLE IF EXISTS crm_party_addresses;
    DROP TABLE IF EXISTS crm_addresses;
    DROP TABLE IF EXISTS crm_contact_points;
    DROP TABLE IF EXISTS crm_party_names;
    DROP TABLE IF EXISTS crm_parties;
    DROP TABLE IF EXISTS audit_events;
    DROP TABLE IF EXISTS site_locales;
    DROP TABLE IF EXISTS pages;
    SET FOREIGN_KEY_CHECKS = 1;
  `);
}

function keyedProtector(
  currentVersion: string,
  activeVersions: readonly string[] = [currentVersion]
): CrmLookupProtector {
  return {
    async protect({ namespace, value }) {
      const key = (version: string) =>
        `key-${version}-${createHmac('sha256', `crm-fixture-${version}`)
          .update(`${namespace}\u0000${value}`)
          .digest('hex')}`;
      return {
        currentKey: key(currentVersion),
        activeKeys: activeVersions.map(key)
      };
    }
  };
}

function privacyRectificationProtector() {
  return {
    async protect(value: string): Promise<string> {
      return createHmac(
        'sha256',
        'crm-privacy-rectification-fixture-secret-32-bytes'
      )
        .update(value)
        .digest('hex');
    }
  };
}

function sequenceFactory(...ids: string[]): CrmIdFactory {
  let index = 0;
  return {
    next() {
      const value = ids[index];
      if (!value) throw new Error('CRM fixture id factory exhausted.');
      index += 1;
      return value;
    }
  };
}

function prefixFactory(prefix: string): CrmIdFactory {
  let index = 0;
  return {
    next() {
      const value = `${prefix}-${index.toString(36)}`;
      index += 1;
      return value;
    }
  };
}

async function insertIdentityParty(
  id: string,
  state: 'active' | 'restricted' | 'anonymized' | 'merged' = 'active',
  lockVersion = 1
): Promise<void> {
  await requirePool().query(
    "INSERT INTO crm_parties (id, kind, state, lock_version) VALUES (?, 'person', ?, ?)",
    [id, state, lockVersion]
  );
}

async function insertIdentityRedirect(
  loserPartyId: string,
  survivorPartyId: string,
  suffix: string,
  allowMissingSurvivor = false
): Promise<void> {
  const now = new Date('2026-08-22T12:00:00.000Z');
  const connection = allowMissingSurvivor
    ? await requirePool().getConnection()
    : undefined;
  try {
    const queryTarget = connection ?? requirePool();
    if (connection) await connection.query('SET FOREIGN_KEY_CHECKS = 0');
    await queryTarget.query(
      `INSERT INTO crm_party_merge_redirects
        (id, loser_party_id, survivor_party_id, request_id,
         loser_commitment_version, survivor_commitment_version, plan_hash,
         actor_id, audit_correlation_id, merged_at)
       VALUES (?, ?, ?, ?, 2, 2, ?, ?, ?, ?)`,
      [
        `identity-redirect-${suffix}`,
        loserPartyId,
        survivorPartyId,
        `identity-request-${suffix}`,
        'a'.repeat(64),
        `identity-actor-${suffix}`,
        `identity-audit-${suffix}`,
        now
      ]
    );
  } finally {
    if (connection) {
      try {
        await connection.query('SET FOREIGN_KEY_CHECKS = 1');
      } finally {
        connection.release();
      }
    }
  }
}

async function insertIdentityRedirectOnConnection(
  connection: PoolConnection,
  loserPartyId: string,
  survivorPartyId: string,
  suffix: string
): Promise<void> {
  await connection.query(
    `INSERT INTO crm_party_merge_redirects
      (id, loser_party_id, survivor_party_id, request_id,
       loser_commitment_version, survivor_commitment_version, plan_hash,
       actor_id, audit_correlation_id, merged_at)
     VALUES (?, ?, ?, ?, 2, 2, ?, ?, ?, ?)`,
    [
      `identity-redirect-${suffix}`,
      loserPartyId,
      survivorPartyId,
      `identity-request-${suffix}`,
      'a'.repeat(64),
      `identity-actor-${suffix}`,
      `identity-audit-${suffix}`,
      new Date('2026-08-22T12:00:00.000Z')
    ]
  );
}

async function insertLegalHold(
  partyId: string,
  active: boolean,
  suffix: string,
  connection: Pool | PoolConnection = requirePool()
): Promise<void> {
  const placedAt = new Date('2026-08-22T12:00:00.000Z');
  const releasedAt = active ? null : new Date('2026-08-22T12:30:00.000Z');
  await connection.query(
    `INSERT INTO crm_party_legal_hold_state
      (party_id, active, lock_version, placed_at, placed_by,
       placed_audit_correlation_id, released_at, released_by,
       released_audit_correlation_id)
     VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?)`,
    [
      partyId,
      active ? 1 : 0,
      placedAt,
      `legal-hold-staff-${suffix}`,
      `legal-hold-audit-${suffix}`,
      releasedAt,
      active ? null : `legal-hold-release-${suffix}`,
      active ? null : `legal-hold-release-audit-${suffix}`
    ]
  );
}

function identityProvider(): DataSubjectIdentityResolver {
  return createCrmDataSubjectIdentityProvider({ database: requireDatabase() })
    .value;
}

function auditFactory(prefix: string): { next(): string } {
  let index = 0;
  return { next: () => `${prefix}-${index++}` };
}

function provider(
  options: {
    protector?: CrmLookupProtector;
    idFactory?: CrmIdFactory;
    auditPrefix?: string;
  } = {}
): PartyDirectoryContract {
  return createCrmPartyDirectoryProvider({
    database: requireDatabase(),
    lookupProtector: options.protector ?? keyedProtector('v1'),
    defaultPhoneCountry: 'PL',
    idFactory: options.idFactory,
    auditCorrelationIdFactory: auditFactory(
      options.auditPrefix ?? 'audit-default'
    ),
    systemAuditMetadata: { systemActorId: 'system-fixture' },
    clock: { now: () => new Date('2026-08-22T12:00:00.000Z') }
  }).value;
}

function partyRequest(
  prefix: string,
  options: {
    source?: string;
    sourceKey?: string;
    email?: string;
    phone?: string;
    names?: UpsertPartyBySourceKeyRequest['names'];
    contactPoints?: UpsertPartyBySourceKeyRequest['contactPoints'];
    addresses?: UpsertPartyBySourceKeyRequest['addresses'];
    expectedVersion?: number;
    correlationId?: string;
  } = {}
): UpsertPartyBySourceKeyRequest {
  return {
    source: options.source ?? 'crm-test',
    sourceKey: options.sourceKey ?? `${prefix}-source-key`,
    kind: 'person',
    names: options.names ?? [{ given: 'Ada', family: prefix }],
    contactPoints: options.contactPoints ?? [
      {
        kind: 'email',
        value: options.email ?? `${prefix}@example.test`,
        verified: true
      },
      {
        kind: 'email',
        value: `${prefix}.alternate@example.test`,
        verified: false
      },
      {
        kind: 'phone',
        value: options.phone ?? '+48 600 123 456',
        verified: false
      }
    ],
    addresses: options.addresses ?? [
      {
        street: `${prefix} Street 1`,
        locality: 'Warsaw',
        postalCode: '00-001',
        countryCode: 'PL'
      },
      {
        street: `${prefix} Street 2`,
        locality: 'Krakow',
        postalCode: '30-001',
        countryCode: 'PL'
      }
    ],
    correlationId: options.correlationId ?? `caller-${prefix}`,
    ...(options.expectedVersion === undefined
      ? {}
      : { expectedVersion: options.expectedVersion })
  };
}

function adminPartyInput(
  prefix: string,
  variant = 'initial'
): CrmAdminPartyInput {
  const token = `${prefix}-${variant}`;
  return {
    kind: 'person',
    names: [{ display: `${token} Person` }],
    contactPoints: [
      { kind: 'email', value: `${token}@example.test`, verified: true }
    ],
    addresses: [
      {
        street: `${token} Street 1`,
        locality: 'Warsaw',
        postalCode: '00-001',
        countryCode: 'PL'
      }
    ]
  };
}

function adminService(options: {
  idPrefix: string;
  auditPrefix: string;
  catalog?: CrmAssociationCatalog;
}): ReturnType<typeof createCrmAdminService> {
  return createCrmAdminService({
    database: requireDatabase(),
    lookupProtector: keyedProtector('v1'),
    defaultPhoneCountry: 'PL',
    idFactory: prefixFactory(options.idPrefix),
    auditCorrelationIdFactory: auditFactory(options.auditPrefix),
    associationCatalog: options.catalog ?? associationCatalog,
    clock: { now: () => new Date('2026-08-22T12:00:00.000Z') }
  });
}

async function adminAggregate(
  partyId: string
): Promise<Record<string, unknown>> {
  return {
    party: await rows(
      'SELECT id, kind, state, lock_version, updated_at FROM crm_parties WHERE id = ?',
      [partyId]
    ),
    names: await rows(
      'SELECT id, purpose, given_name, family_name, organization_name, display_name, preferred, sort_order, lock_version FROM crm_party_names WHERE party_id = ? ORDER BY id',
      [partyId]
    ),
    contacts: await rows(
      'SELECT id, kind, value, lookup_key, preferred, verified_at, lock_version FROM crm_contact_points WHERE party_id = ? ORDER BY id',
      [partyId]
    ),
    addressLinks: await rows(
      'SELECT id, address_id, role, label, preferred, sort_order, lock_version FROM crm_party_addresses WHERE party_id = ? ORDER BY id',
      [partyId]
    ),
    addresses: await rows(
      'SELECT a.id, a.line1, a.locality, a.postal_code, a.country_code, a.lookup_key, a.lock_version FROM crm_addresses a JOIN crm_party_addresses p ON p.address_id = a.id WHERE p.party_id = ? ORDER BY a.id',
      [partyId]
    ),
    sources: await rows(
      'SELECT id, source, source_key, correlation_id, lock_version FROM crm_party_sources WHERE party_id = ? ORDER BY id',
      [partyId]
    ),
    audits: await rows(
      'SELECT id, actor_id, action, entity_type, entity_id, payload, ip_address FROM audit_events WHERE entity_id = ? ORDER BY id',
      [partyId]
    )
  };
}

async function upsert(
  directory: PartyDirectoryContract,
  request: UpsertPartyBySourceKeyRequest
): Promise<UpsertPartyBySourceKeyResult> {
  const result = await directory.upsertBySourceKey(request);
  if (!result.ok) {
    const errorCode = 'error' in result ? result.error.code : 'unknown';
    throw new Error(`Expected CRM upsert success (${errorCode}).`);
  }
  return result.value;
}

async function readSnapshot(
  directory: PartyDirectoryContract,
  partyId: string,
  correlationId: string
): Promise<PartySnapshot> {
  const result = await directory.readPartySnapshot({ partyId, correlationId });
  if (!result.ok || !result.value) {
    const errorCode = 'error' in result ? result.error.code : 'empty';
    throw new Error(`Expected CRM snapshot success (${errorCode}).`);
  }
  return result.value;
}

async function setPartyState(
  partyId: string,
  state: 'restricted' | 'anonymized'
): Promise<void> {
  await requirePool().query('UPDATE crm_parties SET state = ? WHERE id = ?', [
    state,
    partyId
  ]);
}

async function shareFirstAddress(
  firstPartyId: string,
  secondPartyId: string
): Promise<string> {
  const first = await scalar<{ address_id: string }>(
    'SELECT address_id FROM crm_party_addresses WHERE party_id = ? ORDER BY id LIMIT 1',
    [firstPartyId]
  );
  const second = await scalar<{ address_id: string }>(
    'SELECT address_id FROM crm_party_addresses WHERE party_id = ? ORDER BY id LIMIT 1',
    [secondPartyId]
  );
  await requirePool().query(
    'UPDATE crm_party_addresses SET address_id = ? WHERE party_id = ? AND address_id = ?',
    [first.address_id, secondPartyId, second.address_id]
  );
  await requirePool().query('DELETE FROM crm_addresses WHERE id = ?', [
    second.address_id
  ]);
  return first.address_id;
}

async function insertRelationship(
  id: string,
  sourcePartyId: string,
  targetPartyId: string,
  active: boolean
): Promise<void> {
  await requirePool().query(
    `INSERT INTO crm_party_relationships
      (id, source_party_id, target_party_id, relation_type, active, lock_version, created_at, updated_at)
     VALUES (?, ?, ?, 'colleague', ?, 1, ?, ?)`,
    [
      id,
      sourcePartyId,
      targetPartyId,
      active ? 1 : 0,
      new Date('2026-08-22T12:00:00.000Z'),
      new Date('2026-08-22T12:00:00.000Z')
    ]
  );
}

function barrier(expected: number): { wait(): Promise<void> } {
  let arrived = 0;
  let release: (() => void) | undefined;
  const opened = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    wait() {
      arrived += 1;
      if (arrived === expected) release?.();
      return Promise.race([
        opened,
        new Promise<void>((_, reject) => {
          setTimeout(
            () =>
              reject(
                new Error(`CRM test barrier stalled (${arrived}/${expected}).`)
              ),
            15_000
          );
        })
      ]);
    }
  };
}

function gatedProtector(
  base: CrmLookupProtector,
  gate: { wait(): Promise<void> }
): CrmLookupProtector {
  let first = true;
  return {
    async protect(input) {
      const protectedLookup = await base.protect(input);
      if (first) {
        first = false;
        await gate.wait();
      }
      return protectedLookup;
    }
  };
}

async function waitForTable(
  tableName: string,
  expected: number,
  timeoutMs = 10_000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const row = await scalar<{ present: number | string }>(
      `SELECT COUNT(*) AS present
         FROM information_schema.tables
        WHERE table_schema = DATABASE() AND table_name = ?`,
      [tableName]
    );
    if (Number(row.present) === expected) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Timed out waiting for table ${tableName} (${expected}).`);
}

async function createSixthExecutionPlan(
  migrations: ResolvedPackageMigration[],
  adapter: MigrationPlanAdapter,
  direction: 'apply' | 'rollback' = 'apply'
) {
  const generatedAt = new Date(Date.now() - 2_000).toISOString();
  const plan = createPackageMigrationPlan({
    migrations,
    applied: await adapter.listApplied(),
    databaseFingerprint: await adapter.databaseFingerprint(),
    direction,
    migrationIds: ['@carlinacms/module-crm:0006'],
    generatedAt
  });
  const backupReceipt = createBackupReceipt({
    plan,
    provider: 'crm-mariadb-test',
    reference: 'disposable-mariadb-backup',
    completedAt: new Date(Date.now() - 1_000).toISOString(),
    verifiedAt: new Date(Date.now() - 500).toISOString(),
    restorable: true
  });
  return { plan, backupReceipt };
}

async function ensureFullCrmAdoptionFixture(
  migrations: ResolvedPackageMigration[]
): Promise<void> {
  const existing = await scalar<{ present: number | string }>(
    `SELECT COUNT(*) AS present
       FROM information_schema.tables
      WHERE table_schema = DATABASE()
        AND table_name = 'crm_party_privacy_operation_reviews'`
  );
  if (Number(existing.present) === 1) return;

  const sixth = migrations.find(
    (migration) => migration.id === '@carlinacms/module-crm:0006'
  );
  if (!sixth) throw new Error('CRM 0006 migration definition was not loaded.');

  await requirePool().query(`
    CREATE TABLE IF NOT EXISTS carlinacms_migrations (
      id VARCHAR(191) NOT NULL PRIMARY KEY,
      owner VARCHAR(191) NOT NULL,
      package_version VARCHAR(64) NOT NULL,
      checksum VARCHAR(64) NOT NULL,
      applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      execution_ms INT NULL,
      INDEX carlinacms_migrations_owner_idx (owner, applied_at)
    ) ENGINE=InnoDB
  `);
  for (const migration of migrations.filter(
    (candidate) => candidate.id !== sixth.id
  )) {
    await requirePool().query(
      `INSERT IGNORE INTO carlinacms_migrations (id, owner, package_version, checksum, execution_ms)
       VALUES (?, ?, ?, ?, 1)`,
      [
        migration.id,
        migration.owner,
        migration.packageVersion,
        migration.checksum
      ]
    );
  }

  const adapter = await createMysqlMigrationAdapter(testDatabaseUrl);
  try {
    const { plan, backupReceipt } = await createSixthExecutionPlan(
      migrations,
      adapter
    );
    await executePackageMigrationPlan({
      plan,
      migrations,
      backupReceipt,
      approvalDigest: plan.approvalDigest,
      adapter
    });
  } finally {
    await adapter.close();
  }
}

describe('CRM private directory MariaDB behavior', () => {
  beforeAll(async () => {
    pool = createPool({
      uri: testDatabaseUrl,
      multipleStatements: true,
      timezone: 'Z',
      connectionLimit: 10
    });
    await requirePool().query('SELECT 1');
    await installFreshSchema(false);
    database = drizzle(requirePool(), {
      schema,
      mode: 'default'
    }) as unknown as CrmDatabase;
  });

  afterAll(async () => {
    if (pool) {
      try {
        if (ownsSchema && process.env.KEEP_CRM_VERIFY_DB !== '1')
          await cleanFreshSchema();
      } finally {
        await pool.end();
        pool = undefined;
        database = undefined;
        ownsSchema = false;
      }
    }
  });

  it('preserves a legacy write across a blocked real 0006 rename and auto-rollback', async () => {
    const migrations = await loadCrmMigrationDefinitions();
    const sixth = migrations.find(
      (migration) => migration.id === '@carlinacms/module-crm:0006'
    );
    if (!sixth)
      throw new Error('CRM 0006 migration definition was not loaded.');

    await requirePool().query(`
      CREATE TABLE carlinacms_migrations (
        id VARCHAR(191) NOT NULL PRIMARY KEY,
        owner VARCHAR(191) NOT NULL,
        package_version VARCHAR(64) NOT NULL,
        checksum VARCHAR(64) NOT NULL,
        applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        execution_ms INT NULL,
        INDEX carlinacms_migrations_owner_idx (owner, applied_at)
      ) ENGINE=InnoDB
    `);
    const historical = migrations.filter(
      (migration) => migration.id !== sixth.id
    );
    for (const migration of historical) {
      await requirePool().query(
        `INSERT INTO carlinacms_migrations (id, owner, package_version, checksum, execution_ms)
         VALUES (?, ?, ?, ?, 1)`,
        [
          migration.id,
          migration.owner,
          migration.packageVersion,
          migration.checksum
        ]
      );
    }

    const blocker = await requirePool().getConnection();
    let adapter: MysqlMigrationAdapter | undefined;
    let applyPromise: Promise<unknown> | undefined;
    try {
      await insertIdentityParty('race-party');
      await blocker.beginTransaction();
      await blocker.query(
        'SELECT id FROM crm_party_privacy_export_reviews FOR UPDATE'
      );

      adapter = await createMysqlMigrationAdapter(testDatabaseUrl);
      const { plan, backupReceipt } = await createSixthExecutionPlan(
        migrations,
        adapter
      );
      applyPromise = executePackageMigrationPlan({
        plan,
        migrations,
        backupReceipt,
        approvalDigest: plan.approvalDigest,
        adapter
      });

      await waitForTable('crm_party_privacy_operation_reviews', 1);
      await waitForInnoDbLockWait(
        'crm_party_privacy_export_reviews',
        'RENAME TABLE',
        10_000
      );
      await blocker.query(`
        INSERT INTO crm_party_privacy_export_reviews (
          id, token_hash, request_id, party_id, subject_version, family_hash,
          actor_id, audit_correlation_id, expires_at
        ) VALUES (
          'race-preserved-old-row',
          'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          'race-preserved-old-request', 'race-party', 1,
          'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
          'race-actor', 'race-audit', DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 1 HOUR)
        )
      `);
      await blocker.commit();

      await expect(applyPromise).rejects.toThrow(/0006/);
      expect(
        await scalar<{ old_rows: number }>(
          "SELECT COUNT(*) AS old_rows FROM crm_party_privacy_export_reviews WHERE id = 'race-preserved-old-row'"
        )
      ).toEqual({ old_rows: 1 });
      expect(
        await scalar<{ new_tables: number; retired_tables: number }>(
          `SELECT
          (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'crm_party_privacy_operation_reviews') new_tables,
          (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'crm_party_privacy_export_reviews__0006_retired') retired_tables`
        )
      ).toEqual({ new_tables: 0, retired_tables: 0 });
      expect(
        await rows<{ id: string }>(
          `SELECT id FROM carlinacms_migrations
          WHERE id = '@carlinacms/module-crm:0006'`
        )
      ).toEqual([]);

      await requirePool().query(
        `DELETE FROM crm_party_privacy_export_reviews WHERE id = 'race-preserved-old-row'`
      );
    } finally {
      try {
        await blocker.rollback();
      } catch {
        // The successful commit above intentionally ends the transaction.
      }
      blocker.release();
      await applyPromise?.catch(() => undefined);
      await adapter?.close();
    }

    const successfulAdapter =
      await createMysqlMigrationAdapter(testDatabaseUrl);
    try {
      const { plan, backupReceipt } = await createSixthExecutionPlan(
        migrations,
        successfulAdapter
      );
      await executePackageMigrationPlan({
        plan,
        migrations,
        backupReceipt,
        approvalDigest: plan.approvalDigest,
        adapter: successfulAdapter
      });
      expect(
        await scalar<{
          new_tables: number;
          old_tables: number;
          retired_tables: number;
        }>(
          `SELECT
          (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'crm_party_privacy_operation_reviews') new_tables,
          (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'crm_party_privacy_export_reviews') old_tables,
          (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'crm_party_privacy_export_reviews__0006_retired') retired_tables`
        )
      ).toEqual({ new_tables: 1, old_tables: 0, retired_tables: 0 });
      expect(
        await rows<{ id: string }>(
          `SELECT id FROM carlinacms_migrations
          WHERE id = '@carlinacms/module-crm:0006'`
        )
      ).toEqual([{ id: '@carlinacms/module-crm:0006' }]);
    } finally {
      await successfulAdapter.close();
    }
  });

  it('rejects full CRM adoption for index and intentional-collation drift under the portable GROUP_CONCAT limit', async () => {
    const migrations = await loadCrmMigrationDefinitions();
    await ensureFullCrmAdoptionFixture(migrations);
    const sixth = migrations.find(
      (migration) => migration.id === '@carlinacms/module-crm:0006'
    );
    const oracleSql = sixth?.adoption?.postflight?.sql;
    if (typeof oracleSql !== 'string') {
      throw new Error('CRM 0006 adoption oracle was not loaded.');
    }

    const connection = await requirePool().getConnection();
    const oracleAdapter = await createMysqlMigrationAdapter(testDatabaseUrl);
    const readOracle = async (): Promise<{ ok: boolean; message?: string }> =>
      oracleAdapter.validate(oracleSql, {
        migrationId: '@carlinacms/module-crm:0006',
        stage: 'postflight'
      });

    try {
      await oracleAdapter.execute('SET SESSION group_concat_max_len = 1024');
      expect(await readOracle()).toMatchObject({ ok: true });

      await connection.query(
        'ALTER TABLE crm_tags DROP INDEX crm_tags_normalized_key_unique'
      );
      try {
        expect((await readOracle()).ok).toBe(false);
      } finally {
        await connection.query(
          'ALTER TABLE crm_tags ADD UNIQUE KEY crm_tags_normalized_key_unique (normalized_key)'
        );
      }

      for (const [table, column] of [
        ['crm_party_privacy_action_blockers', 'code'],
        ['crm_party_privacy_action_fields', 'field_code']
      ] as const) {
        await connection.query(
          `ALTER TABLE ${table} MODIFY ${column} VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL`
        );
        try {
          expect((await readOracle()).ok).toBe(false);
        } finally {
          await connection.query(
            `ALTER TABLE ${table} MODIFY ${column} VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL`
          );
        }
      }
    } finally {
      connection.release();
      await oracleAdapter.close();
    }
  });

  it('preserves a new review across a blocked real 0006 rollback rename and auto-recovery', async () => {
    const migrations = await loadCrmMigrationDefinitions();
    const blocker = await requirePool().getConnection();
    let adapter: MysqlMigrationAdapter | undefined;
    let rollbackPromise: Promise<unknown> | undefined;
    try {
      await insertIdentityParty('rollback-race-party');
      await blocker.beginTransaction();
      await blocker.query(
        'SELECT id FROM crm_party_privacy_operation_reviews FOR UPDATE'
      );

      adapter = await createMysqlMigrationAdapter(testDatabaseUrl);
      const { plan, backupReceipt } = await createSixthExecutionPlan(
        migrations,
        adapter,
        'rollback'
      );
      rollbackPromise = executePackageMigrationPlan({
        plan,
        migrations,
        backupReceipt,
        approvalDigest: plan.approvalDigest,
        adapter
      });

      await waitForInnoDbLockWait(
        'crm_party_privacy_operation_reviews',
        'RENAME TABLE',
        10_000
      );
      await blocker.query(`
        INSERT INTO crm_party_privacy_operation_reviews (
          id, operation, token_hash, request_id, request_hash, party_id,
          subject_version, family_commitment, actor_id, audit_correlation_id,
          expires_at
        ) VALUES (
          'rollback-race-new-row', 'export',
          'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          'rollback-race-request',
          'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
          'rollback-race-party', 1,
          'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
          'rollback-race-actor', 'rollback-race-audit',
          DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 1 HOUR)
        )
      `);
      await blocker.commit();

      await expect(rollbackPromise).rejects.toThrow(/0006/);
      expect(
        await scalar<{ new_rows: number }>(
          `SELECT COUNT(*) AS new_rows
           FROM crm_party_privacy_operation_reviews
          WHERE id = 'rollback-race-new-row'`
        )
      ).toEqual({ new_rows: 1 });
      expect(
        await scalar<{
          old_tables: number;
          retired_old_tables: number;
          rollback_retired_tables: number;
        }>(
          `SELECT
          (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'crm_party_privacy_export_reviews') old_tables,
          (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'crm_party_privacy_export_reviews__0006_retired') retired_old_tables,
          (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'crm_party_privacy_operation_reviews__0006_rollback_retired') rollback_retired_tables`
        )
      ).toEqual({
        old_tables: 0,
        retired_old_tables: 0,
        rollback_retired_tables: 0
      });
      expect(
        await rows<{ id: string }>(
          `SELECT id FROM carlinacms_migrations
          WHERE id = '@carlinacms/module-crm:0006'`
        )
      ).toEqual([{ id: '@carlinacms/module-crm:0006' }]);

      await requirePool().query(
        `DELETE FROM crm_party_privacy_operation_reviews WHERE id = 'rollback-race-new-row'`
      );
    } finally {
      try {
        await blocker.rollback();
      } catch {
        // The successful commit above intentionally ends the transaction.
      }
      blocker.release();
      await rollbackPromise?.catch(() => undefined);
      await adapter?.close();
    }
  });

  it('creates, reads, and idempotently upserts a complete party aggregate', async () => {
    const directory = provider({
      idFactory: prefixFactory('one'),
      auditPrefix: 'audit-one'
    });
    const request = partyRequest('one');
    const created = await upsert(directory, request);
    expect(created.outcome).toBe('created');
    const snapshot = await readSnapshot(directory, created.partyId, 'read-one');
    expect(snapshot).toMatchObject({
      partyId: created.partyId,
      kind: 'person',
      state: 'active',
      version: 1
    });
    expect(snapshot.names).toHaveLength(1);
    expect(snapshot.contactPoints).toHaveLength(3);
    expect(snapshot.addresses).toHaveLength(2);
    expect(snapshot.provenance).toEqual([
      { source: request.source, sourceKey: request.sourceKey }
    ]);

    const unchanged = await upsert(directory, {
      ...request,
      correlationId: 'caller-one-repeat'
    });
    expect(unchanged).toMatchObject({
      outcome: 'unchanged',
      partyId: created.partyId,
      version: 1
    });
    const counts = await scalar<{
      parties: number;
      names: number;
      contacts: number;
      addresses: number;
      sources: number;
      audit: number;
    }>(
      `SELECT
        (SELECT COUNT(*) FROM crm_parties WHERE id = ?) parties,
        (SELECT COUNT(*) FROM crm_party_names WHERE party_id = ?) names,
        (SELECT COUNT(*) FROM crm_contact_points WHERE party_id = ?) contacts,
        (SELECT COUNT(*) FROM crm_party_addresses WHERE party_id = ?) addresses,
        (SELECT COUNT(*) FROM crm_party_sources WHERE party_id = ?) sources,
        (SELECT COUNT(*) FROM audit_events WHERE entity_id = ?) audit`,
      [
        created.partyId,
        created.partyId,
        created.partyId,
        created.partyId,
        created.partyId,
        created.partyId
      ]
    );
    expect(counts).toMatchObject({
      parties: 1,
      names: 1,
      contacts: 3,
      addresses: 2,
      sources: 1,
      audit: 2
    });
    const audits = await rows<{ action: string; payload: string }>(
      'SELECT action, payload FROM audit_events WHERE entity_id = ? ORDER BY created_at, id',
      [created.partyId]
    );
    expect(audits.map((audit) => audit.action)).toEqual([
      'crm.party.create',
      'crm.party.unchanged'
    ]);
    for (const audit of audits) {
      const serialized = JSON.stringify(audit.payload);
      expect(serialized).not.toContain(request.sourceKey);
      expect(serialized).not.toContain(request.contactPoints[0]?.value);
      expect(serialized).not.toContain(request.addresses[0]?.street);
    }
  });

  it('enforces the privacy evidence, legal-hold, and operation-review shape', async () => {
    await requirePool().query(
      "INSERT INTO crm_parties (id, kind) VALUES ('privacy-shape-party', 'person')"
    );
    await requirePool().query(`
      INSERT INTO crm_party_privacy_actions (
        id, party_id, operation, request_id, request_hash, subject_version,
        family_commitment, outcome, actor_id, audit_correlation_id
      ) VALUES (
        'privacy-shape-action', 'privacy-shape-party', 'export', 'privacy-shape-request',
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 1,
        'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'completed', 'privacy-shape-staff', 'privacy-shape-audit'
      );
      INSERT INTO crm_party_privacy_action_blockers (action_id, position, code)
        VALUES ('privacy-shape-action', 0, 'provider-timeout');
      INSERT INTO crm_party_privacy_action_fields (action_id, position, field_code)
        VALUES ('privacy-shape-action', 0, 'contact.email');
      INSERT INTO crm_party_legal_hold_state (
        party_id, active, placed_at, placed_by, placed_audit_correlation_id
      ) VALUES (
        'privacy-shape-party', TRUE, CURRENT_TIMESTAMP, 'privacy-shape-staff', 'privacy-shape-hold-audit'
      );
      INSERT INTO crm_party_privacy_operation_reviews (
        id, operation, token_hash, request_id, request_hash, party_id,
        subject_version, family_commitment, actor_id, audit_correlation_id, expires_at
      ) VALUES (
        'privacy-shape-review',
        'export',
        'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'privacy-shape-export-request',
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'privacy-shape-party', 1,
        'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
        'privacy-shape-staff', 'privacy-shape-export-audit', DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 1 HOUR)
      )
    `);
    await requirePool().query(`
      INSERT INTO crm_party_privacy_operation_reviews (
        id, operation, token_hash, request_id, request_hash, party_id,
        subject_version, family_commitment, actor_id, audit_correlation_id, expires_at
      ) VALUES (
        'privacy-shape-anonymize', 'anonymize',
        'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
        'privacy-shape-anonymize-request',
        'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',
        'privacy-shape-party', 1,
        'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
        'Staff-Case', 'Audit-Case', DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 1 HOUR)
      )
    `);
    await requirePool().query(`
      INSERT INTO crm_party_privacy_operation_reviews (
        id, operation, token_hash, request_id, request_hash, party_id,
        subject_version, family_commitment, actor_id, audit_correlation_id, expires_at
      ) VALUES (
        'privacy-shape-binary', 'export',
        'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',
        'privacy-shape-case-sensitive',
        'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
        'privacy-shape-party', 1,
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'staff-case', 'audit-case', DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 1 HOUR)
      )
    `);
    await expect(
      requirePool().query(`
      INSERT INTO crm_party_privacy_operation_reviews (
        id, operation, token_hash, request_id, request_hash, party_id,
        subject_version, family_commitment, actor_id, audit_correlation_id, expires_at
      ) VALUES (
        '', 'export',
        'abababababababababababababababababababababababababababababababab',
        'privacy-shape-empty-id-request',
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'privacy-shape-party', 1,
        'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'privacy-shape-staff', 'privacy-shape-empty-id-audit', DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 1 HOUR)
      )
    `)
    ).rejects.toThrow();
    const binaryReviewRows = await rows<{
      request_id: string;
      actor_id: string;
      audit_correlation_id: string;
    }>(`
      SELECT request_id, actor_id, audit_correlation_id
        FROM crm_party_privacy_operation_reviews
       WHERE id IN ('privacy-shape-anonymize', 'privacy-shape-binary')
       ORDER BY id
    `);
    expect(binaryReviewRows).toEqual([
      {
        request_id: 'privacy-shape-anonymize-request',
        actor_id: 'Staff-Case',
        audit_correlation_id: 'Audit-Case'
      },
      {
        request_id: 'privacy-shape-case-sensitive',
        actor_id: 'staff-case',
        audit_correlation_id: 'audit-case'
      }
    ]);
    await expect(
      requirePool().query(`
      INSERT INTO crm_party_privacy_operation_reviews (
        id, operation, token_hash, request_id, request_hash, party_id,
        subject_version, family_commitment, actor_id, audit_correlation_id, expires_at
      ) VALUES (
        'privacy-shape-invalid-operation', 'restrict',
        'abababababababababababababababababababababababababababababababab',
        'privacy-shape-invalid-operation-request',
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'privacy-shape-party', 1,
        'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'privacy-shape-staff', 'privacy-shape-invalid-operation-audit', DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 1 HOUR)
      )
    `)
    ).rejects.toThrow();
    await expect(
      requirePool().query(`
      INSERT INTO crm_party_privacy_operation_reviews (
        id, operation, token_hash, request_id, request_hash, party_id,
        subject_version, family_commitment, actor_id, audit_correlation_id, expires_at
      ) VALUES (
        'privacy-shape-uppercase-token', 'export',
        'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        'privacy-shape-uppercase-token-request',
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'privacy-shape-party', 1,
        'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'privacy-shape-staff', 'privacy-shape-uppercase-token-audit', DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 1 HOUR)
      )
    `)
    ).rejects.toThrow();
    await expect(
      requirePool().query(`
      INSERT INTO crm_party_privacy_operation_reviews (
        id, operation, token_hash, request_id, request_hash, party_id,
        subject_version, family_commitment, actor_id, audit_correlation_id, expires_at
      ) VALUES (
        'privacy-shape-uppercase-request-hash', 'export',
        'abababababababababababababababababababababababababababababababab',
        'privacy-shape-uppercase-request-hash-request',
        'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        'privacy-shape-party', 1,
        'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'privacy-shape-staff', 'privacy-shape-uppercase-request-hash-audit', DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 1 HOUR)
      )
    `)
    ).rejects.toThrow();
    await expect(
      requirePool().query(`
      INSERT INTO crm_party_privacy_operation_reviews (
        id, operation, token_hash, request_id, request_hash, party_id,
        subject_version, family_commitment, actor_id, audit_correlation_id, expires_at
      ) VALUES (
        'privacy-shape-missing-party', 'export',
        'abababababababababababababababababababababababababababababababab',
        'privacy-shape-missing-party-request',
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'privacy-shape-no-such-party', 1,
        'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'privacy-shape-staff', 'privacy-shape-missing-party-audit', DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 1 HOUR)
      )
    `)
    ).rejects.toThrow();
    await expect(
      requirePool().query(`
      INSERT INTO crm_party_privacy_operation_reviews (
        id, operation, token_hash, request_id, request_hash, party_id,
        subject_version, family_commitment, actor_id, audit_correlation_id, expires_at
      ) VALUES (
        'privacy-shape-duplicate-request', 'anonymize',
        'cdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcd',
        'privacy-shape-export-request',
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'privacy-shape-party', 1,
        'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'privacy-shape-staff', 'privacy-shape-duplicate-request-audit', DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 1 HOUR)
      )
    `)
    ).rejects.toThrow();
    await expect(
      requirePool().query(`
      INSERT INTO crm_party_privacy_operation_reviews (
        id, operation, token_hash, request_id, request_hash, party_id,
        subject_version, family_commitment, actor_id, audit_correlation_id, expires_at
      ) VALUES (
        'privacy-shape-duplicate-token', 'anonymize',
        'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'privacy-shape-duplicate-token-request',
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'privacy-shape-party', 1,
        'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
        'privacy-shape-staff', 'privacy-shape-duplicate-token-audit', DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 1 HOUR)
      )
    `)
    ).rejects.toThrow();
    await expect(
      requirePool().query(`
      INSERT INTO crm_party_privacy_actions (
        id, party_id, operation, request_id, request_hash, family_commitment,
        subject_version, outcome, actor_id, audit_correlation_id
      ) VALUES (
        'privacy-shape-uppercase-family', 'privacy-shape-party', 'export',
        'privacy-shape-uppercase-family-request',
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        1, 'completed', 'privacy-shape-staff', 'privacy-shape-uppercase-family-audit'
      )
    `)
    ).rejects.toThrow();
    await expect(
      requirePool().query(`
      INSERT INTO crm_party_privacy_action_blockers (action_id, position, code)
      VALUES ('privacy-shape-action', 16, 'too-many-blockers')
    `)
    ).rejects.toThrow();
    await expect(
      requirePool().query(`
      INSERT INTO crm_party_privacy_action_blockers (action_id, position, code)
      VALUES ('privacy-shape-action', 1, 'Provider-Timeout')
    `)
    ).rejects.toThrow();
    await expect(
      requirePool().query(`
      INSERT INTO crm_party_privacy_action_fields (action_id, position, field_code)
      VALUES ('privacy-shape-action', 1, 'field with whitespace')
    `)
    ).rejects.toThrow();
    await expect(
      requirePool().query(`
      INSERT INTO crm_party_privacy_action_fields (action_id, position, field_code)
      VALUES ('privacy-shape-action', 1, 'field.with.valid-code')
    `)
    ).resolves.toBeDefined();
    await expect(
      requirePool().query(`
      INSERT INTO crm_party_privacy_operation_reviews (
        id, operation, token_hash, request_id, request_hash, party_id,
        subject_version, family_commitment, actor_id, audit_correlation_id, expires_at
      ) VALUES (
        'privacy-shape-expired',
        'export',
        'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
        'privacy-shape-expired-request',
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'privacy-shape-party', 1,
        'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
        'privacy-shape-staff', 'privacy-shape-expired-audit', CURRENT_TIMESTAMP
      )
    `)
    ).rejects.toThrow();
    await expect(
      requirePool().query(`
      INSERT INTO crm_party_legal_hold_state (
        party_id, active, placed_at, placed_by, placed_audit_correlation_id,
        released_at, released_by, released_audit_correlation_id
      ) VALUES (
        'privacy-shape-party', FALSE, CURRENT_TIMESTAMP, 'privacy-shape-staff',
        'privacy-shape-hold-audit', DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 1 HOUR),
        'privacy-shape-staff', 'privacy-shape-release-audit'
      )
    `)
    ).rejects.toThrow();
    await expect(
      requirePool().query(`
      INSERT INTO crm_party_privacy_operation_reviews (
        id, operation, token_hash, request_id, request_hash, party_id,
        subject_version, family_commitment, actor_id, audit_correlation_id, expires_at, consumed_at
      ) VALUES (
        'privacy-shape-consumed-after-expiry',
        'export',
        '1111111111111111111111111111111111111111111111111111111111111111',
        'privacy-shape-consumed-after-expiry-request',
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'privacy-shape-party', 1,
        '2222222222222222222222222222222222222222222222222222222222222222',
        'privacy-shape-staff', 'privacy-shape-consumed-after-expiry-audit',
        DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 1 HOUR),
        DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 2 HOUR)
      )
    `)
    ).rejects.toThrow();
  });

  it('executes a reviewed CRM export exactly once with bounded PII projection', async () => {
    const directory = provider({
      idFactory: prefixFactory('privacy-export-directory'),
      auditPrefix: 'privacy-export-directory-audit'
    });
    const created = await upsert(
      directory,
      partyRequest('privacy-export-live')
    );
    const identityResult = await identityProvider().resolveIdentityFamily({
      subjectId: created.partyId,
      correlationId: 'privacy-export-live-identity'
    });
    if (!identityResult.ok)
      throw new Error(
        `Expected privacy export identity, got ${identityResult.error.code}.`
      );
    let currentTime = new Date('2026-08-22T12:00:00.000Z');
    const privacyTokens = [
      'privacy-live-raw-token-0123456789abcdef012345678901',
      'privacy-stale-raw-token-0123456789abcdef0123456789',
      'privacy-actor-raw-token-0123456789abcdef01234567890',
      'privacy-delay-raw-token-0123456789abcdef01234567890',
      'privacy-expiry-raw-token-0123456789abcdef0123456789'
    ];
    let privacyTokenIndex = 0;
    const composition = createCrmPrivacyParticipantComposition({
      database: requireDatabase(),
      rectificationFingerprintProtector: privacyRectificationProtector(),
      clock: { now: () => currentTime },
      idFactory: sequenceFactory(
        'privacy-live-review',
        'privacy-live-action',
        'privacy-stale-review',
        'privacy-actor-review',
        'privacy-delay-review',
        'privacy-expiry-review'
      ),
      tokenProvider: {
        next: () => {
          const token = privacyTokens[privacyTokenIndex];
          privacyTokenIndex += 1;
          if (!token) throw new Error('Privacy test token sequence exhausted.');
          return token;
        }
      }
    });
    const request = {
      identityResolution: identityResult.value,
      requestId: 'privacy-export-live-request',
      maxRecords: 100,
      maxBytes: 100_000
    };
    const audit = dataSubjectRetentionAuditContextFromOperation(
      {
        surface: 'admin',
        principal: {
          kind: 'staff',
          userId: 'privacy-export-live-actor',
          isAdmin: true,
          canPublish: true,
          ipAddress: '127.0.0.1'
        }
      },
      'privacy-export-live-audit'
    );
    const beforeReview = await composition.participant.export(request, audit);
    expect(beforeReview).toMatchObject({
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['conflict']
    });

    const prepared = await composition.service.prepareExport(request, audit);
    if (!prepared.ok)
      throw new Error(
        `Expected privacy export review, got ${prepared.status}.`
      );
    const confirmations = await Promise.all([
      composition.service.confirmExport(
        { ...request, reviewToken: prepared.data.reviewToken },
        audit
      ),
      composition.service.confirmExport(
        { ...request, reviewToken: prepared.data.reviewToken },
        audit
      )
    ]);
    expect(confirmations.filter((value) => value.ok)).toHaveLength(1);
    expect(
      confirmations.filter((value) => !value.ok && value.status === 409)
    ).toHaveLength(1);
    const completed = confirmations.find((value) => value.ok);
    if (!completed || !completed.ok)
      throw new Error('Expected one completed privacy export.');
    expect(completed.data.records.length).toBeGreaterThan(0);
    const serialized = JSON.stringify(completed.data.records);
    expect(serialized).not.toContain('lookupKey');
    expect(serialized).not.toContain('sourceKey');
    expect(serialized).not.toContain('privacy-export-live-source-key');
    const persisted = await scalar<{
      reviews: number;
      consumed: number;
      actions: number;
      token_hash: string;
    }>(
      `SELECT
        (SELECT COUNT(*) FROM crm_party_privacy_operation_reviews WHERE request_id = ?) reviews,
        (SELECT COUNT(*) FROM crm_party_privacy_operation_reviews WHERE request_id = ? AND consumed_at IS NOT NULL) consumed,
        (SELECT COUNT(*) FROM crm_party_privacy_actions WHERE request_id = ?) actions,
        (SELECT token_hash FROM crm_party_privacy_operation_reviews WHERE request_id = ?) token_hash`,
      [
        request.requestId,
        request.requestId,
        request.requestId,
        request.requestId
      ]
    );
    expect(persisted.reviews).toBe(1);
    expect(persisted.consumed).toBe(1);
    expect(persisted.actions).toBe(1);
    expect(persisted.token_hash).not.toBe(prepared.data.reviewToken);
    expect(JSON.stringify(persisted)).not.toContain(prepared.data.reviewToken);
    const replay = await composition.participant.export(request, audit);
    expect(replay).toMatchObject({
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['conflict']
    });

    const staleRequest = { ...request, requestId: 'privacy-export-live-stale' };
    const stalePrepared = await composition.service.prepareExport(
      staleRequest,
      audit
    );
    if (!stalePrepared.ok)
      throw new Error('Expected stale privacy review preparation.');
    await requirePool().query(
      'UPDATE crm_parties SET lock_version = lock_version + 1 WHERE id = ?',
      [created.partyId]
    );
    expect(
      await composition.service.confirmExport(
        { ...staleRequest, reviewToken: stalePrepared.data.reviewToken },
        audit
      )
    ).toMatchObject({ ok: false, status: 409, code: 'conflict' });
    const staleAction = await scalar<{ actions: number }>(
      'SELECT COUNT(*) AS actions FROM crm_party_privacy_actions WHERE request_id = ?',
      [staleRequest.requestId]
    );
    expect(staleAction.actions).toBe(0);

    const refreshedIdentity = await identityProvider().resolveIdentityFamily({
      subjectId: created.partyId,
      correlationId: 'privacy-export-live-identity-refreshed'
    });
    if (!refreshedIdentity.ok)
      throw new Error('Expected refreshed privacy export identity.');
    const refreshedRequest = {
      ...request,
      identityResolution: refreshedIdentity.value
    };
    const actorRequest = {
      ...refreshedRequest,
      requestId: 'privacy-export-live-actor-mismatch'
    };
    const actorPrepared = await composition.service.prepareExport(
      actorRequest,
      audit
    );
    if (!actorPrepared.ok)
      throw new Error('Expected actor privacy review preparation.');
    expect(
      await composition.service.confirmExport(
        { ...actorRequest, reviewToken: actorPrepared.data.reviewToken },
        dataSubjectRetentionAuditContextFromOperation(
          {
            surface: 'admin',
            principal: {
              kind: 'staff',
              userId: 'privacy-export-other-actor',
              isAdmin: true,
              canPublish: true,
              ipAddress: '127.0.0.1'
            }
          },
          'privacy-export-live-audit'
        )
      )
    ).toMatchObject({ ok: false, status: 409, code: 'conflict' });

    const delayedRequest = {
      ...refreshedRequest,
      requestId: 'privacy-export-live-delayed'
    };
    const delayedPrepared = await composition.service.prepareExport(
      delayedRequest,
      audit
    );
    if (!delayedPrepared.ok)
      throw new Error('Expected delayed privacy review preparation.');
    const delayedRequestHash = createHash('sha256')
      .update(canonicalCrmPrivacyExportRequest(delayedRequest))
      .digest('hex');
    const delayedTokenHash = createHash('sha256')
      .update(delayedPrepared.data.reviewToken)
      .digest('hex');
    await expect(
      composition.repository.consumeReview({
        ...delayedRequest,
        reviewToken: delayedPrepared.data.reviewToken,
        requestHash: delayedRequestHash,
        tokenHash: delayedTokenHash,
        actorId: audit.actorId,
        auditCorrelationId: audit.auditCorrelationId,
        now: currentTime
      })
    ).resolves.toBe('consumed');

    const expiryRequest = {
      ...refreshedRequest,
      requestId: 'privacy-export-live-expired'
    };
    const expiryPrepared = await composition.service.prepareExport(
      expiryRequest,
      audit
    );
    if (!expiryPrepared.ok)
      throw new Error('Expected expiry privacy review preparation.');
    currentTime = new Date('2026-08-22T12:11:00.000Z');
    expect(
      await composition.participant.export(delayedRequest, audit)
    ).toMatchObject({
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['conflict']
    });
    const delayedAction = await scalar<{ actions: number }>(
      'SELECT COUNT(*) AS actions FROM crm_party_privacy_actions WHERE request_id = ?',
      [delayedRequest.requestId]
    );
    expect(delayedAction.actions).toBe(0);
    expect(
      await composition.service.confirmExport(
        { ...expiryRequest, reviewToken: expiryPrepared.data.reviewToken },
        audit
      )
    ).toMatchObject({ ok: false, status: 409, code: 'conflict' });
  });

  it('restricts exactly once and preserves PII while managing canonical legal holds idempotently', async () => {
    const directory = provider({
      idFactory: prefixFactory('privacy-action-party'),
      auditPrefix: 'privacy-action-directory'
    });
    const created = await upsert(
      directory,
      partyRequest('privacy-action', {
        names: [{ given: 'Privacy', family: 'Action' }],
        email: 'privacy-action@example.test'
      })
    );
    const privateRowsBeforeRestriction = await scalar<{
      names: number;
      contacts: number;
    }>(
      `SELECT
        (SELECT COUNT(*) FROM crm_party_names WHERE party_id = ?) AS names,
        (SELECT COUNT(*) FROM crm_contact_points WHERE party_id = ?) AS contacts`,
      [created.partyId, created.partyId]
    );
    const identityResult = await identityProvider().resolveIdentityFamily({
      subjectId: created.partyId,
      correlationId: 'privacy-action-identity'
    });
    if (!identityResult.ok)
      throw new Error('Expected privacy action identity.');
    const composition = createCrmPrivacyParticipantComposition({
      database: requireDatabase(),
      rectificationFingerprintProtector: privacyRectificationProtector(),
      idFactory: prefixFactory('privacy-action-ledger'),
      clock: { now: () => new Date('2026-08-22T12:00:00.000Z') }
    });
    const audit = dataSubjectRetentionAuditContextFromOperation(
      {
        surface: 'admin',
        principal: {
          kind: 'staff',
          userId: 'privacy-action-actor',
          isAdmin: true,
          canPublish: true,
          ipAddress: '127.0.0.1'
        }
      },
      'privacy-action-audit'
    );
    const restrictRequest = {
      identityResolution: identityResult.value,
      requestId: 'privacy-action-restrict'
    };
    const timeline = adminService({
      idPrefix: 'privacy-action-timeline',
      auditPrefix: 'privacy-action-timeline-audit'
    });
    const timelineActor = {
      userId: 'privacy-action-timeline-actor',
      ipAddress: '127.0.0.1',
      surface: 'admin' as const
    };
    const note = await timeline.createInteraction(
      created.partyId,
      { title: 'Restriction-private title', body: 'Restriction-private body' },
      'privacy-action-note',
      timelineActor
    );
    if (!note.ok) throw new Error('Expected pre-restriction timeline note.');
    const restrictions = await Promise.all([
      composition.participant.restrict(restrictRequest, audit),
      composition.participant.restrict(restrictRequest, audit)
    ]);
    expect(
      restrictions.every(
        (value) => value.completed && value.outcome === 'completed'
      )
    ).toBe(true);
    const restricted = await scalar<{
      state: string;
      lock_version: number;
      names: number;
      contacts: number;
    }>(
      `SELECT p.state, p.lock_version,
        (SELECT COUNT(*) FROM crm_party_names WHERE party_id = p.id) AS names,
        (SELECT COUNT(*) FROM crm_contact_points WHERE party_id = p.id) AS contacts
       FROM crm_parties p WHERE p.id = ?`,
      [created.partyId]
    );
    expect(restricted).toEqual({
      state: 'restricted',
      lock_version: 2,
      names: privateRowsBeforeRestriction.names,
      contacts: privateRowsBeforeRestriction.contacts
    });
    expect(
      (
        await directory.readPartySnapshot({
          partyId: created.partyId,
          correlationId: 'privacy-action-read'
        })
      ).ok
    ).toBe(false);
    const hiddenTimeline = await timeline.listInteractions(
      { partyId: created.partyId },
      timelineActor
    );
    expect(hiddenTimeline).toEqual({
      ok: false,
      status: 404,
      message: 'CRM party not found or not active.'
    });
    expect(JSON.stringify(hiddenTimeline)).not.toContain('Restriction-private');
    expect(
      await timeline.createInteraction(
        created.partyId,
        { title: 'Must not persist', body: 'Must not persist' },
        'privacy-action-note-after-restrict',
        timelineActor
      )
    ).toEqual({
      ok: false,
      status: 404,
      message: 'CRM party not found or not active.'
    });
    expect(
      (
        await scalar<{ actions: number }>(
          'SELECT COUNT(*) AS actions FROM crm_party_privacy_actions WHERE request_id = ?',
          [restrictRequest.requestId]
        )
      ).actions
    ).toBe(1);
    const changedReplay = await composition.participant.restrict(
      {
        ...restrictRequest,
        identityResolution: {
          ...identityResult.value,
          correlationId: 'privacy-action-changed-correlation'
        }
      },
      audit
    );
    expect(changedReplay).toMatchObject({
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['conflict']
    });
    const otherAudit = dataSubjectRetentionAuditContextFromOperation(
      {
        surface: 'admin',
        principal: {
          kind: 'staff',
          userId: 'privacy-action-other',
          isAdmin: true,
          canPublish: true,
          ipAddress: '127.0.0.1'
        }
      },
      'privacy-action-audit'
    );
    expect(
      await composition.participant.restrict(restrictRequest, otherAudit)
    ).toMatchObject({
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['conflict']
    });
    expect(
      await composition.participant.placeLegalHold(restrictRequest, audit)
    ).toMatchObject({
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['conflict']
    });
    expect(
      await composition.service.restrict(restrictRequest, {
        ...audit
      } as unknown as typeof audit)
    ).toMatchObject({ ok: false, status: 400, code: 'invalid-input' });

    const restrictedIdentityResult =
      await identityProvider().resolveIdentityFamily({
        subjectId: created.partyId,
        correlationId: 'privacy-action-restricted-identity'
      });
    if (!restrictedIdentityResult.ok)
      throw new Error('Expected restricted privacy identity.');
    expect(
      await composition.participant.restrict(
        {
          identityResolution: restrictedIdentityResult.value,
          requestId: 'privacy-action-restrict-already-restricted'
        },
        audit
      )
    ).toMatchObject({ completed: true, outcome: 'completed' });
    expect(
      await scalar<{ state: string; lock_version: number; actions: number }>(
        `SELECT p.state, p.lock_version,
        (SELECT COUNT(*) FROM crm_party_privacy_actions
          WHERE party_id = p.id AND operation = 'restrict') AS actions
       FROM crm_parties p WHERE p.id = ?`,
        [created.partyId]
      )
    ).toEqual({ state: 'restricted', lock_version: 2, actions: 2 });

    const staleParty = await upsert(
      directory,
      partyRequest('privacy-action-stale')
    );
    const staleIdentityResult = await identityProvider().resolveIdentityFamily({
      subjectId: staleParty.partyId,
      correlationId: 'privacy-action-stale-identity'
    });
    if (!staleIdentityResult.ok)
      throw new Error('Expected stale privacy identity fixture.');
    await requirePool().query(
      'UPDATE crm_parties SET lock_version = lock_version + 1 WHERE id = ?',
      [staleParty.partyId]
    );
    const staleRestrictionRequest = {
      identityResolution: staleIdentityResult.value,
      requestId: 'privacy-action-stale-restrict'
    };
    expect(
      await composition.participant.restrict(staleRestrictionRequest, audit)
    ).toMatchObject({
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['conflict']
    });
    expect(
      (
        await scalar<{ actions: number }>(
          'SELECT COUNT(*) AS actions FROM crm_party_privacy_actions WHERE request_id = ?',
          [staleRestrictionRequest.requestId]
        )
      ).actions
    ).toBe(0);

    const holdParty = await upsert(
      directory,
      partyRequest('privacy-hold', {
        names: [{ given: 'Hold', family: 'Subject' }],
        email: 'privacy-hold@example.test'
      })
    );
    const holdIdentityResult = await identityProvider().resolveIdentityFamily({
      subjectId: holdParty.partyId,
      correlationId: 'privacy-hold-identity'
    });
    if (!holdIdentityResult.ok)
      throw new Error('Expected legal hold identity.');
    const holdContext = {
      identityResolution: holdIdentityResult.value,
      requestId: 'privacy-hold-place'
    };
    await expect(
      composition.participant.placeLegalHold(holdContext, audit)
    ).resolves.toMatchObject({ completed: true, outcome: 'completed' });
    await expect(
      composition.participant.placeLegalHold(holdContext, audit)
    ).resolves.toMatchObject({ completed: true, outcome: 'completed' });
    expect(
      await scalar<{ active: number; lock_version: number }>(
        'SELECT active, lock_version FROM crm_party_legal_hold_state WHERE party_id = ?',
        [holdParty.partyId]
      )
    ).toMatchObject({ active: 1, lock_version: 1 });
    expect(
      (
        await scalar<{ actions: number }>(
          'SELECT COUNT(*) AS actions FROM crm_party_privacy_actions WHERE request_id = ?',
          [holdContext.requestId]
        )
      ).actions
    ).toBe(1);
    const secondPlace = await composition.participant.placeLegalHold(
      {
        ...holdContext,
        requestId: 'privacy-hold-place-second'
      },
      audit
    );
    expect(secondPlace).toMatchObject({
      completed: true,
      outcome: 'completed'
    });
    expect(
      await scalar<{ active: number; lock_version: number }>(
        'SELECT active, lock_version FROM crm_party_legal_hold_state WHERE party_id = ?',
        [holdParty.partyId]
      )
    ).toMatchObject({ active: 1, lock_version: 1 });

    const releaseContext = {
      identityResolution: holdIdentityResult.value,
      requestId: 'privacy-hold-release'
    };
    expect(
      await composition.participant.releaseLegalHold(releaseContext, audit)
    ).toMatchObject({ completed: true, outcome: 'completed' });
    expect(
      await composition.participant.releaseLegalHold(releaseContext, audit)
    ).toMatchObject({ completed: true, outcome: 'completed' });
    expect(
      await scalar<{
        active: number;
        lock_version: number;
        released_by: string;
      }>(
        'SELECT active, lock_version, released_by FROM crm_party_legal_hold_state WHERE party_id = ?',
        [holdParty.partyId]
      )
    ).toMatchObject({
      active: 0,
      lock_version: 2,
      released_by: 'privacy-action-actor'
    });
    expect(
      await composition.participant.releaseLegalHold(
        {
          ...releaseContext,
          requestId: 'privacy-hold-release-second'
        },
        audit
      )
    ).toMatchObject({ completed: true, outcome: 'completed' });
    expect(
      await composition.participant.placeLegalHold(
        {
          ...holdContext,
          requestId: 'privacy-hold-place-third'
        },
        audit
      )
    ).toMatchObject({ completed: true, outcome: 'completed' });
    expect(
      await scalar<{ active: number; lock_version: number }>(
        'SELECT active, lock_version FROM crm_party_legal_hold_state WHERE party_id = ?',
        [holdParty.partyId]
      )
    ).toMatchObject({ active: 1, lock_version: 3 });
    expect(
      (
        await scalar<{ actions: number }>(
          'SELECT COUNT(*) AS actions FROM crm_party_privacy_actions WHERE party_id = ?',
          [holdParty.partyId]
        )
      ).actions
    ).toBe(5);
  });

  it('rectifies only the CRM-owned preferred locale with exact action-field evidence', async () => {
    const directory = provider({
      idFactory: prefixFactory('privacy-rectify-party'),
      auditPrefix: 'privacy-rectify-directory'
    });
    const created = await upsert(directory, partyRequest('privacy-rectify'));
    const identityResult = await identityProvider().resolveIdentityFamily({
      subjectId: created.partyId,
      correlationId: 'privacy-rectify-identity'
    });
    if (!identityResult.ok)
      throw new Error('Expected privacy rectification identity.');
    const composition = createCrmPrivacyParticipantComposition({
      database: requireDatabase(),
      rectificationFingerprintProtector: privacyRectificationProtector(),
      idFactory: prefixFactory('privacy-rectify-ledger'),
      clock: { now: () => new Date('2026-08-22T12:00:00.000Z') }
    });
    const audit = dataSubjectRetentionAuditContextFromOperation(
      {
        surface: 'admin',
        principal: {
          kind: 'staff',
          userId: 'privacy-rectify-actor',
          isAdmin: true,
          canPublish: true,
          ipAddress: '127.0.0.1'
        }
      },
      'privacy-rectify-audit'
    );
    const pendingReviewRequest = {
      identityResolution: identityResult.value,
      requestId: 'privacy-rectify-review-collision',
      maxRecords: 100,
      maxBytes: 100_000
    };
    expect(
      await composition.service.prepareExport(pendingReviewRequest, audit)
    ).toMatchObject({ ok: true });
    expect(
      await composition.participant.rectify(
        {
          identityResolution: identityResult.value,
          requestId: pendingReviewRequest.requestId,
          fields: [{ fieldCode: 'crm.party.preferred-locale', value: 'pl' }]
        },
        audit
      )
    ).toMatchObject({
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['conflict']
    });
    expect(
      await composition.participant.restrict(
        {
          identityResolution: identityResult.value,
          requestId: pendingReviewRequest.requestId
        },
        audit
      )
    ).toMatchObject({
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['conflict']
    });
    const request = {
      identityResolution: identityResult.value,
      requestId: 'privacy-rectify-request',
      expectedCanonicalVersion: identityResult.value.canonicalVersion,
      fields: [{ fieldCode: 'crm.party.preferred-locale', value: 'pl' }]
    } as const;
    const completed = await composition.participant.rectify(request, audit);
    expect(completed).toMatchObject({
      completed: true,
      outcome: 'completed',
      operation: 'rectify',
      appliedFieldCodes: ['crm.party.preferred-locale']
    });
    expect(
      await scalar<{ preferred_locale: string; lock_version: number }>(
        'SELECT preferred_locale, lock_version FROM crm_parties WHERE id = ?',
        [created.partyId]
      )
    ).toEqual({ preferred_locale: 'pl', lock_version: 2 });
    const action = await scalar<{
      operation: string;
      request_hash: string;
      actions: number;
    }>(
      `SELECT operation, request_hash,
        (SELECT COUNT(*) FROM crm_party_privacy_actions WHERE request_id = ?) AS actions
       FROM crm_party_privacy_actions WHERE request_id = ?`,
      [request.requestId, request.requestId]
    );
    expect(action.operation).toBe('rectify');
    expect(action.request_hash).toMatch(/^[a-f0-9]{64}$/u);
    expect(action.actions).toBe(1);
    const unkeyedLocaleCandidateHashes = ['en', 'pl'].map((value) =>
      createHash('sha256')
        .update(
          canonicalCrmPrivacyRectificationRequest({
            ...request,
            fields: [{ fieldCode: 'crm.party.preferred-locale', value }]
          })
        )
        .digest('hex')
    );
    expect(unkeyedLocaleCandidateHashes).not.toContain(action.request_hash);
    expect(
      await rows<{ position: number; field_code: string }>(
        `SELECT position, field_code FROM crm_party_privacy_action_fields
       WHERE action_id = (SELECT id FROM crm_party_privacy_actions WHERE request_id = ?)
       ORDER BY position`,
        [request.requestId]
      )
    ).toEqual([{ position: 0, field_code: 'crm.party.preferred-locale' }]);
    expect(
      await composition.service.prepareExport(
        {
          identityResolution: identityResult.value,
          requestId: request.requestId,
          maxRecords: 100,
          maxBytes: 100_000
        },
        audit
      )
    ).toMatchObject({ ok: false, status: 409, code: 'conflict' });

    const retry = await composition.participant.rectify(request, audit);
    expect(retry).toMatchObject({
      completed: true,
      outcome: 'completed',
      appliedFieldCodes: ['crm.party.preferred-locale']
    });
    expect(
      await scalar<{ lock_version: number; actions: number }>(
        `SELECT lock_version,
        (SELECT COUNT(*) FROM crm_party_privacy_actions WHERE request_id = ?) AS actions
       FROM crm_parties WHERE id = ?`,
        [request.requestId, created.partyId]
      )
    ).toEqual({ lock_version: 2, actions: 1 });
    expect(
      await composition.participant.rectify(
        {
          ...request,
          fields: [{ fieldCode: 'crm.party.preferred-locale', value: 'en' }]
        },
        audit
      )
    ).toMatchObject({
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['conflict']
    });

    const postRectificationIdentity =
      await identityProvider().resolveIdentityFamily({
        subjectId: created.partyId,
        correlationId: 'privacy-rectify-post-update-identity'
      });
    if (!postRectificationIdentity.ok) {
      throw new Error('Expected post-rectification identity.');
    }

    const invalidRequests = [
      {
        requestId: 'privacy-rectify-unavailable-locale',
        fields: [{ fieldCode: 'crm.party.preferred-locale', value: 'de' }]
      },
      {
        requestId: 'privacy-rectify-null-locale',
        fields: [{ fieldCode: 'crm.party.preferred-locale', value: null }]
      },
      {
        requestId: 'privacy-rectify-unowned-field',
        fields: [
          { fieldCode: 'crm.party.display-name', value: 'Do not overwrite' }
        ]
      },
      {
        requestId: 'privacy-rectify-duplicate-field',
        fields: [
          { fieldCode: 'crm.party.preferred-locale', value: 'en' },
          { fieldCode: 'crm.party.preferred-locale', value: 'pl' }
        ]
      }
    ] as const;
    for (const invalid of invalidRequests) {
      expect(
        await composition.participant.rectify(
          {
            identityResolution: postRectificationIdentity.value,
            requestId: invalid.requestId,
            fields: invalid.fields
          },
          audit
        )
      ).toMatchObject({
        completed: false,
        outcome: 'blocked',
        blockerCodes: ['validation']
      });
    }
    expect(
      (
        await scalar<{ actions: number }>(
          'SELECT COUNT(*) AS actions FROM crm_party_privacy_actions WHERE party_id = ?',
          [created.partyId]
        )
      ).actions
    ).toBe(1);

    const staleParty = await upsert(
      directory,
      partyRequest('privacy-rectify-stale')
    );
    const staleIdentityResult = await identityProvider().resolveIdentityFamily({
      subjectId: staleParty.partyId,
      correlationId: 'privacy-rectify-stale-identity'
    });
    if (!staleIdentityResult.ok)
      throw new Error('Expected stale rectification identity.');
    await requirePool().query(
      'UPDATE crm_parties SET lock_version = lock_version + 1 WHERE id = ?',
      [staleParty.partyId]
    );
    expect(
      await composition.participant.rectify(
        {
          identityResolution: staleIdentityResult.value,
          requestId: 'privacy-rectify-stale-version',
          fields: [{ fieldCode: 'crm.party.preferred-locale', value: 'en' }]
        },
        audit
      )
    ).toMatchObject({
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['conflict']
    });
    expect(
      (
        await scalar<{ actions: number }>(
          'SELECT COUNT(*) AS actions FROM crm_party_privacy_actions WHERE request_id = ?',
          ['privacy-rectify-stale-version']
        )
      ).actions
    ).toBe(0);

    const anonymizedParty = await upsert(
      directory,
      partyRequest('privacy-rectify-anonymized')
    );
    await requirePool().query(
      "UPDATE crm_parties SET state = 'anonymized' WHERE id = ?",
      [anonymizedParty.partyId]
    );
    const anonymizedIdentityResult =
      await identityProvider().resolveIdentityFamily({
        subjectId: anonymizedParty.partyId,
        correlationId: 'privacy-rectify-anonymized-identity'
      });
    if (!anonymizedIdentityResult.ok)
      throw new Error('Expected anonymized rectification identity.');
    expect(
      await composition.participant.rectify(
        {
          identityResolution: anonymizedIdentityResult.value,
          requestId: 'privacy-rectify-anonymized',
          fields: [{ fieldCode: 'crm.party.preferred-locale', value: 'en' }]
        },
        audit
      )
    ).toMatchObject({
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['conflict']
    });
  });

  it('anonymizes an exact reviewed restricted identity family while preserving tombstones and shared addresses', async () => {
    const directory = provider({
      idFactory: prefixFactory('privacy-anonymize-directory'),
      auditPrefix: 'privacy-anonymize-directory-audit'
    });
    const canonical = await upsert(
      directory,
      partyRequest('privacy-anonymize-canonical')
    );
    const predecessor = await upsert(
      directory,
      partyRequest('privacy-anonymize-predecessor')
    );
    const unrelated = await upsert(
      directory,
      partyRequest('privacy-anonymize-unrelated')
    );
    const sharedAddressId = await shareFirstAddress(
      canonical.partyId,
      unrelated.partyId
    );
    await requirePool().query(
      "UPDATE crm_parties SET state = 'restricted' WHERE id = ?",
      [canonical.partyId]
    );
    await requirePool().query(
      "UPDATE crm_parties SET state = 'merged', preferred_locale = 'pl' WHERE id = ?",
      [predecessor.partyId]
    );
    // `insertIdentityRedirect` prefixes its suffix into a varchar(36) row id.
    await insertIdentityRedirect(
      predecessor.partyId,
      canonical.partyId,
      'anon-main'
    );
    await insertRelationship(
      'privacy-anonymize-relation-active',
      canonical.partyId,
      unrelated.partyId,
      true
    );
    await insertRelationship(
      'privacy-anonymize-relation-inactive',
      unrelated.partyId,
      predecessor.partyId,
      false
    );
    await insertRelationship(
      'privacy-anonymize-external-active',
      unrelated.partyId,
      canonical.partyId,
      true
    );
    const now = new Date('2026-08-22T12:00:00.000Z');
    await requirePool().query(
      `INSERT INTO crm_tags (id, normalized_key, label) VALUES ('privacy-anonymize-tag', 'privacy-anonymize', 'Privacy anonymize')`
    );
    await requirePool().query(
      `INSERT INTO crm_party_tags (party_id, tag_id) VALUES (?, 'privacy-anonymize-tag'), (?, 'privacy-anonymize-tag')`,
      [canonical.partyId, predecessor.partyId]
    );
    await requirePool().query(
      `INSERT INTO crm_interactions
        (id, party_id, origin_party_id, kind, occurred_at, title, body, sensitivity)
       VALUES
        ('privacy-anonymize-canonical-note', ?, NULL, 'note', ?, 'Canonical private title', 'Canonical private body', 'personal'),
        ('privacy-anonymize-predecessor-note', ?, NULL, 'note', ?, 'Predecessor private title', 'Predecessor private body', 'personal'),
        ('privacy-anonymize-unrelated-origin', ?, ?, 'note', ?, 'Unrelated title', 'Unrelated body', 'personal')`,
      [
        canonical.partyId,
        now,
        predecessor.partyId,
        now,
        unrelated.partyId,
        canonical.partyId,
        now
      ]
    );
    const identity = await identityProvider().resolveIdentityFamily({
      subjectId: predecessor.partyId,
      correlationId: 'privacy-anonymize-identity'
    });
    if (!identity.ok)
      throw new Error('Expected restricted anonymization family.');
    expect(identity.value).toMatchObject({
      canonicalSubjectId: canonical.partyId,
      canonicalState: 'restricted',
      memberSubjectIds: [canonical.partyId, predecessor.partyId].sort()
    });
    const rawToken = 'privacy-anonymize-reviewed-token-0123456789abcdef';
    const composition = createCrmPrivacyParticipantComposition({
      database: requireDatabase(),
      rectificationFingerprintProtector: privacyRectificationProtector(),
      clock: { now: () => now },
      idFactory: prefixFactory('privacy-anonymize-ledger'),
      tokenProvider: { next: () => rawToken }
    });
    const audit = dataSubjectRetentionAuditContextFromOperation(
      {
        surface: 'admin',
        principal: {
          kind: 'staff',
          userId: 'privacy-anonymize-actor',
          isAdmin: true,
          canPublish: true,
          ipAddress: '127.0.0.1'
        }
      },
      'privacy-anonymize-audit'
    );
    const request = {
      identityResolution: identity.value,
      requestId: 'privacy-anonymize-request',
      expectedCanonicalVersion: identity.value.canonicalVersion,
      retainEvidence: true
    } as const;
    expect(
      await composition.participant.anonymize(request, audit)
    ).toMatchObject({
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['conflict']
    });
    const prepared = await composition.service.prepareAnonymization(
      request,
      audit
    );
    if (!prepared.ok)
      throw new Error(`Expected anonymization review, got ${prepared.status}.`);
    expect(JSON.stringify(prepared.data)).toContain(rawToken);
    const carrier = issueDataSubjectRetentionReviewTokenCarrierV2(
      audit,
      { operation: 'anonymize', requestId: request.requestId },
      prepared.data.reviewToken
    );
    const randomCarrier = issueDataSubjectRetentionReviewTokenCarrierV2(
      audit,
      { operation: 'anonymize', requestId: request.requestId },
      'privacy-anonymize-random-before-confirm-0123456789'
    );
    expect(
      await composition.service.confirmAnonymization(
        request,
        audit,
        randomCarrier
      )
    ).toMatchObject({ ok: false, status: 409, code: 'conflict' });
    expect(
      await scalar<{ actions: number; consumed: number }>(
        `SELECT
        (SELECT COUNT(*) FROM crm_party_privacy_actions WHERE request_id = ?) actions,
        (SELECT COUNT(*) FROM crm_party_privacy_operation_reviews WHERE request_id = ? AND consumed_at IS NOT NULL) consumed`,
        [request.requestId, request.requestId]
      )
    ).toEqual({ actions: 0, consumed: 0 });
    const completed = await composition.service.confirmAnonymization(
      request,
      audit,
      carrier
    );
    expect(completed).toMatchObject({
      ok: true,
      data: { completed: true, outcome: 'completed', operation: 'anonymize' }
    });
    expect(JSON.stringify(completed)).not.toContain(rawToken);
    const post = await scalar<{
      canonical_state: string;
      canonical_version: number;
      canonical_locale: string | null;
      predecessor_state: string;
      names: number;
      contacts: number;
      sources: number;
      links: number;
      tags: number;
      family_interactions: number;
      touching_relationships: number;
      orphan_addresses: number;
      shared_address: number;
      unrelated_origin: string | null;
    }>(
      `SELECT
        (SELECT state FROM crm_parties WHERE id = ?) canonical_state,
        (SELECT lock_version FROM crm_parties WHERE id = ?) canonical_version,
        (SELECT preferred_locale FROM crm_parties WHERE id = ?) canonical_locale,
        (SELECT state FROM crm_parties WHERE id = ?) predecessor_state,
        (SELECT COUNT(*) FROM crm_party_names WHERE party_id IN (?, ?)) names,
        (SELECT COUNT(*) FROM crm_contact_points WHERE party_id IN (?, ?)) contacts,
        (SELECT COUNT(*) FROM crm_party_sources WHERE party_id IN (?, ?)) sources,
        (SELECT COUNT(*) FROM crm_party_addresses WHERE party_id IN (?, ?)) links,
        (SELECT COUNT(*) FROM crm_party_tags WHERE party_id IN (?, ?)) tags,
        (SELECT COUNT(*) FROM crm_interactions WHERE party_id IN (?, ?)) family_interactions,
        (SELECT COUNT(*) FROM crm_party_relationships WHERE source_party_id IN (?, ?) OR target_party_id IN (?, ?)) touching_relationships,
        (SELECT COUNT(*) FROM crm_addresses a WHERE NOT EXISTS (SELECT 1 FROM crm_party_addresses pa WHERE pa.address_id = a.id)) orphan_addresses,
        (SELECT COUNT(*) FROM crm_addresses WHERE id = ?) shared_address,
        (SELECT origin_party_id FROM crm_interactions WHERE id = 'privacy-anonymize-unrelated-origin') unrelated_origin`,
      [
        canonical.partyId,
        canonical.partyId,
        canonical.partyId,
        predecessor.partyId,
        canonical.partyId,
        predecessor.partyId,
        canonical.partyId,
        predecessor.partyId,
        canonical.partyId,
        predecessor.partyId,
        canonical.partyId,
        predecessor.partyId,
        canonical.partyId,
        predecessor.partyId,
        canonical.partyId,
        predecessor.partyId,
        canonical.partyId,
        predecessor.partyId,
        canonical.partyId,
        predecessor.partyId,
        sharedAddressId
      ]
    );
    expect(post).toEqual({
      canonical_state: 'anonymized',
      canonical_version: 2,
      canonical_locale: null,
      predecessor_state: 'merged',
      names: 0,
      contacts: 0,
      sources: 0,
      links: 0,
      tags: 0,
      family_interactions: 0,
      touching_relationships: 0,
      orphan_addresses: 0,
      shared_address: 1,
      unrelated_origin: null
    });
    const predecessorTombstone = await scalar<{
      state: string;
      preferred_locale: string | null;
      lock_version: number;
      updated_at: Date;
    }>(
      'SELECT state, preferred_locale, lock_version, updated_at FROM crm_parties WHERE id = ?',
      [predecessor.partyId]
    );
    expect(predecessorTombstone.state).toBe('merged');
    expect(predecessorTombstone.preferred_locale).toBeNull();
    expect(predecessorTombstone.lock_version).toBe(2);
    expect(predecessorTombstone.updated_at.getTime()).toBe(now.getTime());
    const externalSource = await scalar<{
      lock_version: number;
      updated_at: Date;
    }>('SELECT lock_version, updated_at FROM crm_parties WHERE id = ?', [
      unrelated.partyId
    ]);
    // Exactly one removed edge had this external active party as its source;
    // the inactive edge above must not cause a second version increment.
    expect(externalSource.lock_version).toBe(2);
    expect(externalSource.updated_at.getTime()).toBe(now.getTime());
    const [staleConditionalUpdate] = (await requirePool().query(
      'UPDATE crm_parties SET updated_at = updated_at WHERE id = ? AND lock_version = 1',
      [unrelated.partyId]
    )) as unknown as [{ affectedRows: number }];
    expect(staleConditionalUpdate.affectedRows).toBe(0);
    const ledger = await scalar<{ actions: number; consumed_reviews: number }>(
      `SELECT
        (SELECT COUNT(*) FROM crm_party_privacy_actions WHERE request_id = ? AND operation = 'anonymize') actions,
        (SELECT COUNT(*) FROM crm_party_privacy_operation_reviews WHERE request_id = ? AND consumed_at IS NOT NULL) consumed_reviews`,
      [request.requestId, request.requestId]
    );
    expect(ledger).toEqual({ actions: 1, consumed_reviews: 1 });
    // The ordinary party-directory resolver deliberately exposes only active
    // parties. The identity-family contract is the supported resolver for a
    // merged predecessor whose canonical tombstone is anonymized.
    const resolvedAnonymizedFamily =
      await identityProvider().resolveIdentityFamily({
        subjectId: predecessor.partyId,
        correlationId: 'privacy-anonymize-redirect'
      });
    if (!resolvedAnonymizedFamily.ok) {
      throw new Error(
        `Expected anonymized identity family, got ${resolvedAnonymizedFamily.error.code}.`
      );
    }
    const expectedAnonymizedFamily = {
      requestedSubjectId: predecessor.partyId,
      canonicalSubjectId: canonical.partyId,
      memberSubjectIds: [canonical.partyId, predecessor.partyId].sort(),
      canonicalState: 'anonymized',
      canonicalVersion: 2,
      correlationId: 'privacy-anonymize-redirect'
    } satisfies Omit<DataSubjectIdentityResolution, 'familyCommitment'>;
    expect(resolvedAnonymizedFamily.value).toEqual({
      ...expectedAnonymizedFamily,
      familyCommitment: computeCrmIdentityFamilyCommitment(
        expectedAnonymizedFamily
      )
    });
    expect(
      await composition.service.confirmAnonymization(request, audit, carrier)
    ).toMatchObject({
      ok: true,
      data: { completed: true, outcome: 'completed' }
    });
    const wrongCarrier = issueDataSubjectRetentionReviewTokenCarrierV2(
      audit,
      { operation: 'anonymize', requestId: request.requestId },
      'privacy-anonymize-random-token-0123456789abcdef'
    );
    expect(
      await composition.service.confirmAnonymization(
        request,
        audit,
        wrongCarrier
      )
    ).toMatchObject({ ok: false, status: 409, code: 'conflict' });
    expect(
      JSON.stringify(
        await rows(
          `SELECT request_hash, token_hash, actor_id, audit_correlation_id FROM crm_party_privacy_operation_reviews WHERE request_id = ?`,
          [request.requestId]
        )
      )
    ).not.toContain(rawToken);
  });

  it('blocks active holds and stale topology before an anonymization review can mutate', async () => {
    const directory = provider({
      idFactory: prefixFactory('privacy-anonymize-block-directory'),
      auditPrefix: 'privacy-anonymize-block-audit'
    });
    const canonical = await upsert(
      directory,
      partyRequest('privacy-anonymize-block-canonical')
    );
    const predecessor = await upsert(
      directory,
      partyRequest('privacy-anonymize-block-predecessor')
    );
    await requirePool().query(
      "UPDATE crm_parties SET state = 'restricted' WHERE id = ?",
      [canonical.partyId]
    );
    await requirePool().query(
      "UPDATE crm_parties SET state = 'merged' WHERE id = ?",
      [predecessor.partyId]
    );
    // Keep this helper suffix below 18 bytes: redirect ids are varchar(36).
    await insertIdentityRedirect(
      predecessor.partyId,
      canonical.partyId,
      'anon-held'
    );
    await insertLegalHold(
      predecessor.partyId,
      true,
      'privacy-anonymize-block-active'
    );
    const identity = await identityProvider().resolveIdentityFamily({
      subjectId: canonical.partyId,
      correlationId: 'privacy-anonymize-block-identity'
    });
    if (!identity.ok) throw new Error('Expected held anonymization identity.');
    const now = new Date('2026-08-22T12:00:00.000Z');
    const composition = createCrmPrivacyParticipantComposition({
      database: requireDatabase(),
      rectificationFingerprintProtector: privacyRectificationProtector(),
      clock: { now: () => now },
      idFactory: prefixFactory('privacy-anonymize-block-ledger'),
      tokenProvider: {
        next: () => 'privacy-anonymize-block-token-0123456789abcdef'
      }
    });
    const audit = dataSubjectRetentionAuditContextFromOperation(
      {
        surface: 'admin',
        principal: {
          kind: 'staff',
          userId: 'privacy-anonymize-block-actor',
          isAdmin: true,
          canPublish: true,
          ipAddress: '127.0.0.1'
        }
      },
      'privacy-anonymize-block-audit'
    );
    const heldRequest = {
      identityResolution: identity.value,
      requestId: 'privacy-anonymize-held-request',
      retainEvidence: true
    } as const;
    expect(
      await composition.service.prepareAnonymization(heldRequest, audit)
    ).toMatchObject({ ok: false, status: 409, code: 'conflict' });
    await requirePool().query(
      'UPDATE crm_party_legal_hold_state SET active = 0, released_at = ?, released_by = ?, released_audit_correlation_id = ? WHERE party_id = ?',
      [
        new Date('2026-08-22T12:01:00.000Z'),
        'privacy-anonymize-release',
        'privacy-anonymize-release-audit',
        predecessor.partyId
      ]
    );
    const prepared = await composition.service.prepareAnonymization(
      { ...heldRequest, requestId: 'privacy-anonymize-stale-request' },
      audit
    );
    if (!prepared.ok) throw new Error('Expected review after inactive hold.');
    await requirePool().query(
      'UPDATE crm_parties SET lock_version = lock_version + 1 WHERE id = ?',
      [canonical.partyId]
    );
    const carrier = issueDataSubjectRetentionReviewTokenCarrierV2(
      audit,
      { operation: 'anonymize', requestId: 'privacy-anonymize-stale-request' },
      prepared.data.reviewToken
    );
    expect(
      await composition.service.confirmAnonymization(
        { ...heldRequest, requestId: 'privacy-anonymize-stale-request' },
        audit,
        carrier
      )
    ).toMatchObject({ ok: false, status: 409, code: 'conflict' });
    expect(
      await scalar<{ actions: number; consumed: number; state: string }>(
        `SELECT
        (SELECT COUNT(*) FROM crm_party_privacy_actions WHERE request_id = ?) actions,
        (SELECT COUNT(*) FROM crm_party_privacy_operation_reviews WHERE request_id = ? AND consumed_at IS NOT NULL) consumed,
        (SELECT state FROM crm_parties WHERE id = ?) state`,
        [
          'privacy-anonymize-stale-request',
          'privacy-anonymize-stale-request',
          canonical.partyId
        ]
      )
    ).toEqual({ actions: 0, consumed: 0, state: 'restricted' });
  });

  it('does not consume an expired review and rechecks a hold placed after review before any family erase', async () => {
    const directory = provider({
      idFactory: prefixFactory('privacy-anonymize-race-directory'),
      auditPrefix: 'privacy-anonymize-race-audit'
    });
    const expired = await upsert(
      directory,
      partyRequest('privacy-anonymize-expired')
    );
    const raced = await upsert(
      directory,
      partyRequest('privacy-anonymize-race')
    );
    const rollback = await upsert(
      directory,
      partyRequest('privacy-anonymize-rollback')
    );
    await requirePool().query(
      "UPDATE crm_parties SET state = 'restricted' WHERE id IN (?, ?, ?)",
      [expired.partyId, raced.partyId, rollback.partyId]
    );
    let current = new Date('2026-08-22T12:00:00.000Z');
    const tokens = [
      'privacy-anonymize-expired-token-0123456789abcdef',
      'privacy-anonymize-race-token-0123456789abcdefabc',
      'privacy-anonymize-rollback-token-0123456789abcdef'
    ];
    const composition = createCrmPrivacyParticipantComposition({
      database: requireDatabase(),
      rectificationFingerprintProtector: privacyRectificationProtector(),
      clock: { now: () => current },
      idFactory: prefixFactory('privacy-anonymize-race-ledger'),
      tokenProvider: { next: () => tokens.shift() ?? '' }
    });
    const audit = dataSubjectRetentionAuditContextFromOperation(
      {
        surface: 'admin',
        principal: {
          kind: 'staff',
          userId: 'privacy-anonymize-race-actor',
          isAdmin: true,
          canPublish: true,
          ipAddress: '127.0.0.1'
        }
      },
      'privacy-anonymize-race-audit'
    );
    const expiredIdentity = await identityProvider().resolveIdentityFamily({
      subjectId: expired.partyId,
      correlationId: 'privacy-anonymize-expired-identity'
    });
    if (!expiredIdentity.ok)
      throw new Error('Expected expired review identity.');
    const expiredRequest = {
      identityResolution: expiredIdentity.value,
      requestId: 'privacy-anonymize-expired-request',
      retainEvidence: true
    } as const;
    const expiredReview = await composition.service.prepareAnonymization(
      expiredRequest,
      audit
    );
    if (!expiredReview.ok)
      throw new Error('Expected expiring anonymization review.');
    current = new Date('2026-08-22T12:11:00.000Z');
    const expiredCarrier = issueDataSubjectRetentionReviewTokenCarrierV2(
      audit,
      { operation: 'anonymize', requestId: expiredRequest.requestId },
      expiredReview.data.reviewToken
    );
    expect(
      await composition.service.confirmAnonymization(
        expiredRequest,
        audit,
        expiredCarrier
      )
    ).toMatchObject({ ok: false, status: 409, code: 'conflict' });

    current = new Date('2026-08-22T12:00:00.000Z');
    const racedIdentity = await identityProvider().resolveIdentityFamily({
      subjectId: raced.partyId,
      correlationId: 'privacy-anonymize-race-identity'
    });
    if (!racedIdentity.ok)
      throw new Error('Expected race anonymization identity.');
    const racedRequest = {
      identityResolution: racedIdentity.value,
      requestId: 'privacy-anonymize-race-request',
      retainEvidence: true
    } as const;
    const racedReview = await composition.service.prepareAnonymization(
      racedRequest,
      audit
    );
    if (!racedReview.ok) throw new Error('Expected race anonymization review.');
    const racedCarrier = issueDataSubjectRetentionReviewTokenCarrierV2(
      audit,
      { operation: 'anonymize', requestId: racedRequest.requestId },
      racedReview.data.reviewToken
    );
    const blocker = await requirePool().getConnection();
    let committed = false;
    try {
      await blocker.beginTransaction();
      await blocker.query(
        'SELECT id FROM crm_parties WHERE id = ? FOR UPDATE',
        [raced.partyId]
      );
      const confirmation = composition.service.confirmAnonymization(
        racedRequest,
        audit,
        racedCarrier
      );
      await waitForInnoDbLockWait('crm_parties', 'from `crm_parties` where');
      await insertLegalHold(
        raced.partyId,
        true,
        'privacy-anonymize-race',
        blocker
      );
      await blocker.commit();
      committed = true;
      await expect(confirmation).resolves.toMatchObject({
        ok: false,
        status: 409,
        code: 'conflict'
      });
    } finally {
      if (!committed) await blocker.rollback().catch(() => undefined);
      blocker.release();
    }
    const rollbackIdentity = await identityProvider().resolveIdentityFamily({
      subjectId: rollback.partyId,
      correlationId: 'privacy-anonymize-rollback-identity'
    });
    if (!rollbackIdentity.ok)
      throw new Error('Expected rollback anonymization identity.');
    const rollbackRequest = {
      identityResolution: rollbackIdentity.value,
      requestId: 'privacy-anonymize-rollback-request',
      retainEvidence: true
    } as const;
    const rollbackReview = await composition.service.prepareAnonymization(
      rollbackRequest,
      audit
    );
    if (!rollbackReview.ok)
      throw new Error('Expected rollback anonymization review.');
    const rollbackCarrier = issueDataSubjectRetentionReviewTokenCarrierV2(
      audit,
      { operation: 'anonymize', requestId: rollbackRequest.requestId },
      rollbackReview.data.reviewToken
    );
    await requirePool().query(
      `CREATE TRIGGER crm_privacy_anonymization_action_fail
       BEFORE INSERT ON crm_party_privacy_actions
       FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'anonymization action fixture failure'`
    );
    try {
      expect(
        await composition.service.confirmAnonymization(
          rollbackRequest,
          audit,
          rollbackCarrier
        )
      ).toMatchObject({ ok: false, status: 503, code: 'unavailable' });
    } finally {
      await requirePool().query(
        'DROP TRIGGER crm_privacy_anonymization_action_fail'
      );
    }
    expect(
      await scalar<{
        expired_actions: number;
        expired_consumed: number;
        raced_actions: number;
        raced_consumed: number;
        raced_state: string;
        rollback_actions: number;
        rollback_consumed: number;
        rollback_state: string;
        rollback_names: number;
      }>(
        `SELECT
        (SELECT COUNT(*) FROM crm_party_privacy_actions WHERE request_id = ?) expired_actions,
        (SELECT COUNT(*) FROM crm_party_privacy_operation_reviews WHERE request_id = ? AND consumed_at IS NOT NULL) expired_consumed,
        (SELECT COUNT(*) FROM crm_party_privacy_actions WHERE request_id = ?) raced_actions,
        (SELECT COUNT(*) FROM crm_party_privacy_operation_reviews WHERE request_id = ? AND consumed_at IS NOT NULL) raced_consumed,
        (SELECT state FROM crm_parties WHERE id = ?) raced_state,
        (SELECT COUNT(*) FROM crm_party_privacy_actions WHERE request_id = ?) rollback_actions,
        (SELECT COUNT(*) FROM crm_party_privacy_operation_reviews WHERE request_id = ? AND consumed_at IS NOT NULL) rollback_consumed,
        (SELECT state FROM crm_parties WHERE id = ?) rollback_state,
        (SELECT COUNT(*) FROM crm_party_names WHERE party_id = ?) rollback_names`,
        [
          expiredRequest.requestId,
          expiredRequest.requestId,
          racedRequest.requestId,
          racedRequest.requestId,
          raced.partyId,
          rollbackRequest.requestId,
          rollbackRequest.requestId,
          rollback.partyId,
          rollback.partyId
        ]
      )
    ).toEqual({
      expired_actions: 0,
      expired_consumed: 0,
      raced_actions: 0,
      raced_consumed: 0,
      raced_state: 'restricted',
      rollback_actions: 0,
      rollback_consumed: 0,
      rollback_state: 'restricted',
      rollback_names: 1
    });
  });

  it('rejects missing and stale versions, then atomically applies the correct version', async () => {
    const directory = provider({
      idFactory: prefixFactory('two'),
      auditPrefix: 'audit-two'
    });
    const original = partyRequest('two');
    const created = await upsert(directory, original);
    const changed = partyRequest('two', {
      sourceKey: original.sourceKey,
      names: [{ given: 'Grace', family: 'Hopper' }],
      correlationId: 'caller-two-changed'
    });
    const missingVersion = await directory.upsertBySourceKey(changed);
    expect(missingVersion).toEqual({
      ok: false,
      error: {
        code: 'conflict',
        retryable: false,
        correlationId: changed.correlationId
      }
    });
    const stale = await directory.upsertBySourceKey({
      ...changed,
      expectedVersion: 99,
      correlationId: 'caller-two-stale'
    });
    expect(stale).toEqual({
      ok: false,
      error: {
        code: 'conflict',
        retryable: false,
        correlationId: 'caller-two-stale'
      }
    });
    const intact = await readSnapshot(
      directory,
      created.partyId,
      'read-two-intact'
    );
    expect(intact.names).toEqual(original.names);
    expect(intact.contactPoints).toEqual(original.contactPoints);
    expect(intact.addresses).toEqual(original.addresses);
    expect(intact.version).toBe(1);
    const updated = await upsert(directory, { ...changed, expectedVersion: 1 });
    expect(updated).toMatchObject({
      outcome: 'updated',
      partyId: created.partyId,
      version: 2
    });
    const final = await readSnapshot(
      directory,
      created.partyId,
      'read-two-final'
    );
    expect(final.names).toEqual(changed.names);
    expect(final.version).toBe(2);
    const source = await scalar<{ correlation_id: string }>(
      'SELECT correlation_id FROM crm_party_sources WHERE party_id = ?',
      [created.partyId]
    );
    expect(source.correlation_id).toBe('audit-two-3');
    const audits = await rows<{ action: string; payload: string }>(
      'SELECT action, payload FROM audit_events WHERE entity_id = ? ORDER BY created_at, id',
      [created.partyId]
    );
    expect(audits.map((audit) => audit.action)).toEqual([
      'crm.party.create',
      'crm.party.update'
    ]);
    expect(
      audits.map(
        (audit) =>
          (typeof audit.payload === 'string'
            ? JSON.parse(audit.payload)
            : audit.payload
          ).correlationId
      )
    ).toEqual(['audit-two-0', 'audit-two-3']);
    for (const audit of audits) {
      const serialized = JSON.stringify(audit.payload);
      expect(serialized).not.toContain(changed.sourceKey);
      expect(serialized).not.toContain(changed.names[0]?.family);
      expect(serialized).not.toContain(changed.contactPoints[0]?.value);
      expect(serialized).not.toContain(changed.addresses[0]?.street);
    }
  });

  it('rekeys contact and address lookup material without changing party version', async () => {
    const v1 = provider({
      protector: keyedProtector('v1'),
      idFactory: prefixFactory('three'),
      auditPrefix: 'audit-three'
    });
    const request = partyRequest('three');
    const created = await upsert(v1, request);
    const before = await rows<{ lookup_key: string }>(
      'SELECT lookup_key FROM crm_contact_points WHERE party_id = ? ORDER BY id',
      [created.partyId]
    );
    const addressBefore = await rows<{ lookup_key: string | null }>(
      'SELECT a.lookup_key FROM crm_addresses a JOIN crm_party_addresses p ON p.address_id = a.id WHERE p.party_id = ? ORDER BY p.id',
      [created.partyId]
    );
    const v2 = provider({
      protector: keyedProtector('v2', ['v2', 'v1']),
      auditPrefix: 'audit-three-rotate'
    });
    const rotated = await upsert(v2, {
      ...request,
      correlationId: 'caller-three-rotate'
    });
    expect(rotated).toMatchObject({
      outcome: 'unchanged',
      partyId: created.partyId,
      version: 1
    });
    const after = await rows<{ lookup_key: string }>(
      'SELECT lookup_key FROM crm_contact_points WHERE party_id = ? ORDER BY id',
      [created.partyId]
    );
    const addressAfter = await rows<{ lookup_key: string | null }>(
      'SELECT a.lookup_key FROM crm_addresses a JOIN crm_party_addresses p ON p.address_id = a.id WHERE p.party_id = ? ORDER BY p.id',
      [created.partyId]
    );
    expect(before.every((row) => !row.lookup_key.startsWith('key-v2-'))).toBe(
      true
    );
    expect(
      addressBefore.every((row) => !row.lookup_key?.startsWith('key-v2-'))
    ).toBe(true);
    expect(after.every((row) => row.lookup_key.startsWith('key-v2-'))).toBe(
      true
    );
    expect(
      addressAfter.every((row) => row.lookup_key?.startsWith('key-v2-'))
    ).toBe(true);
    const candidates = await v2.findCandidates({
      contactPoints: [
        { kind: 'email', value: request.contactPoints[0]!.value }
      ],
      correlationId: 'candidate-three-v2',
      limit: 4
    });
    expect(candidates).toMatchObject({ ok: true });
    if (candidates.ok)
      expect(candidates.value.map((candidate) => candidate.partyId)).toContain(
        created.partyId
      );
    const audit = await scalar<{ action: string }>(
      "SELECT action FROM audit_events WHERE entity_id = ? AND action = 'crm.party.rekey' LIMIT 1",
      [created.partyId]
    );
    expect(audit.action).toBe('crm.party.rekey');
    const v2Only = provider({
      protector: keyedProtector('v2', ['v2']),
      auditPrefix: 'audit-three-retired'
    });
    const retiredLookup = await v2Only.findCandidates({
      contactPoints: [
        { kind: 'email', value: request.contactPoints[0]!.value }
      ],
      correlationId: 'candidate-three-retired',
      limit: 4
    });
    expect(retiredLookup).toMatchObject({ ok: true });
    if (retiredLookup.ok)
      expect(
        retiredLookup.value.map((candidate) => candidate.partyId)
      ).toContain(created.partyId);
  });

  it('fails closed for restricted and anonymized parties without returning private data', async () => {
    const directory = provider({
      idFactory: prefixFactory('four'),
      auditPrefix: 'audit-four'
    });
    const restricted = await upsert(directory, partyRequest('four-restricted'));
    const anonymized = await upsert(directory, partyRequest('four-anonymized'));
    await setPartyState(restricted.partyId, 'restricted');
    await setPartyState(anonymized.partyId, 'anonymized');
    const restrictedRead = await directory.readPartySnapshot({
      partyId: restricted.partyId,
      correlationId: 'private-four-restricted'
    });
    const anonymizedRead = await directory.readPartySnapshot({
      partyId: anonymized.partyId,
      correlationId: 'private-four-anonymized'
    });
    expect(restrictedRead).toEqual({
      ok: false,
      error: {
        code: 'conflict',
        retryable: false,
        correlationId: 'private-four-restricted'
      }
    });
    expect(anonymizedRead).toEqual({
      ok: false,
      error: {
        code: 'conflict',
        retryable: false,
        correlationId: 'private-four-anonymized'
      }
    });
    expect(JSON.stringify(restrictedRead)).not.toContain(
      'four-restricted@example.test'
    );
    expect(JSON.stringify(anonymizedRead)).not.toContain(
      'four-anonymized@example.test'
    );
    const candidates = await directory.findCandidates({
      contactPoints: [{ kind: 'email', value: 'four-restricted@example.test' }],
      correlationId: 'private-four-candidates',
      limit: 4
    });
    expect(candidates).toEqual({ ok: true, value: [] });
    const resolution = await directory.resolveCanonicalParty({
      partyId: restricted.partyId,
      correlationId: 'private-four-resolution'
    });
    expect(resolution).toEqual({
      ok: true,
      value: {
        status: 'not-found',
        requestedPartyId: restricted.partyId,
        correlationId: 'private-four-resolution'
      }
    });
  });

  it('serializes concurrent same-source creates into one party without an orphan', async () => {
    const gate = barrier(2);
    const base = keyedProtector('v1');
    const left = provider({
      protector: gatedProtector(base, gate),
      idFactory: prefixFactory('five-left'),
      auditPrefix: 'audit-five-left'
    });
    const right = provider({
      protector: gatedProtector(base, gate),
      idFactory: prefixFactory('five-right'),
      auditPrefix: 'audit-five-right'
    });
    const request = partyRequest('five', {
      contactPoints: [
        { kind: 'email', value: 'five@example.test', verified: true }
      ],
      addresses: [],
      source: 'crm-concurrent',
      sourceKey: 'five-shared-source-key'
    });
    const results = await Promise.all([
      left.upsertBySourceKey({ ...request, correlationId: 'caller-five-left' }),
      right.upsertBySourceKey({
        ...request,
        correlationId: 'caller-five-right'
      })
    ]);
    expect(
      results
        .map((result) =>
          result.ok
            ? { ok: true, outcome: result.value.outcome }
            : {
                ok: false,
                error: 'error' in result ? result.error.code : 'unknown'
              }
        )
        .sort((left, right) =>
          JSON.stringify(left).localeCompare(JSON.stringify(right), 'en')
        )
    ).toEqual(
      [
        { ok: true, outcome: 'created' },
        { ok: true, outcome: 'unchanged' }
      ].sort((left, right) =>
        JSON.stringify(left).localeCompare(JSON.stringify(right), 'en')
      )
    );
    const aggregate = await scalar<{
      parties: number;
      sources: number;
      names: number;
      contacts: number;
      audits: number;
    }>(
      `SELECT
        (SELECT COUNT(*) FROM crm_parties p JOIN crm_party_sources s ON s.party_id = p.id WHERE s.source = ? AND s.source_key = ?) parties,
        (SELECT COUNT(*) FROM crm_party_sources WHERE source = ? AND source_key = ?) sources,
        (SELECT COUNT(*) FROM crm_party_names n JOIN crm_party_sources s ON s.party_id = n.party_id WHERE s.source = ? AND s.source_key = ?) names,
        (SELECT COUNT(*) FROM crm_contact_points c JOIN crm_party_sources s ON s.party_id = c.party_id WHERE s.source = ? AND s.source_key = ?) contacts,
        (SELECT COUNT(*) FROM audit_events a JOIN crm_party_sources s ON s.party_id = a.entity_id WHERE s.source = ? AND s.source_key = ?) audits`,
      [
        'crm-concurrent',
        'five-shared-source-key',
        'crm-concurrent',
        'five-shared-source-key',
        'crm-concurrent',
        'five-shared-source-key',
        'crm-concurrent',
        'five-shared-source-key',
        'crm-concurrent',
        'five-shared-source-key'
      ]
    );
    expect(aggregate).toEqual({
      parties: 1,
      sources: 1,
      names: 1,
      contacts: 1,
      audits: 2
    });
  });

  it('rolls back the complete aggregate when the audit insert fails', async () => {
    await requirePool().query(
      "INSERT INTO audit_events (id, action, entity_type, entity_id, payload) VALUES ('six-audit-collision', 'fixture', 'fixture', NULL, JSON_OBJECT())"
    );
    const ids = sequenceFactory(
      'six-party',
      'six-name',
      'six-contact',
      'six-source',
      'six-audit-collision'
    );
    const directory = provider({ idFactory: ids, auditPrefix: 'audit-six' });
    const request = partyRequest('six', {
      contactPoints: [{ kind: 'email', value: 'six@example.test' }],
      addresses: []
    });
    const result = await directory.upsertBySourceKey(request);
    expect(result).toEqual({
      ok: false,
      error: {
        code: 'unavailable',
        retryable: true,
        correlationId: request.correlationId
      }
    });
    const counts = await scalar<{
      parties: number;
      sources: number;
      contacts: number;
      audits: number;
    }>(
      `SELECT
        (SELECT COUNT(*) FROM crm_parties WHERE id = 'six-party') parties,
        (SELECT COUNT(*) FROM crm_party_sources WHERE source = ? AND source_key = ?) sources,
        (SELECT COUNT(*) FROM crm_contact_points WHERE id = 'six-contact') contacts,
        (SELECT COUNT(*) FROM audit_events WHERE entity_id = 'six-party') audits`,
      [request.source, request.sourceKey]
    );
    expect(counts).toEqual({ parties: 0, sources: 0, contacts: 0, audits: 0 });
  });

  it('preserves a shared address and the other party link during an update', async () => {
    const directory = provider({
      idFactory: prefixFactory('seven'),
      auditPrefix: 'audit-seven'
    });
    const first = await upsert(
      directory,
      partyRequest('seven-first', {
        contactPoints: [{ kind: 'email', value: 'seven-first@example.test' }]
      })
    );
    const second = await upsert(
      directory,
      partyRequest('seven-second', {
        contactPoints: [{ kind: 'email', value: 'seven-second@example.test' }]
      })
    );
    const sharedAddressId = await shareFirstAddress(
      first.partyId,
      second.partyId
    );
    const updated = await upsert(
      directory,
      partyRequest('seven-first', {
        sourceKey: 'seven-first-source-key',
        names: [{ given: 'Updated', family: 'First' }],
        contactPoints: [
          { kind: 'email', value: 'seven-first-new@example.test' }
        ],
        addresses: [
          {
            street: 'seven-first Street 1',
            locality: 'Warsaw',
            postalCode: '00-001',
            countryCode: 'PL'
          }
        ],
        expectedVersion: 1
      })
    );
    expect(updated.outcome).toBe('updated');
    const retained = await scalar<{ links: number; address: number }>(
      `SELECT
        (SELECT COUNT(*) FROM crm_party_addresses WHERE party_id = ? AND address_id = ?) links,
        (SELECT COUNT(*) FROM crm_addresses WHERE id = ?) address`,
      [second.partyId, sharedAddressId, sharedAddressId]
    );
    expect(retained).toEqual({ links: 1, address: 1 });
  });

  it('converges shared-address rekeys and rejects divergent concurrent keys safely', async () => {
    const initial = provider({
      protector: keyedProtector('v1'),
      idFactory: prefixFactory('eight-same'),
      auditPrefix: 'audit-eight-same-initial'
    });
    const sameFirst = await upsert(
      initial,
      partyRequest('eight-same-first', {
        contactPoints: [
          { kind: 'email', value: 'eight-same-first@example.test' }
        ],
        addresses: [{ street: 'eight-same Street 1', countryCode: 'PL' }]
      })
    );
    const sameSecond = await upsert(
      initial,
      partyRequest('eight-same-second', {
        contactPoints: [
          { kind: 'email', value: 'eight-same-second@example.test' }
        ],
        addresses: [{ street: 'eight-same Street 1', countryCode: 'PL' }]
      })
    );
    const sharedSame = await shareFirstAddress(
      sameFirst.partyId,
      sameSecond.partyId
    );
    const sameGate = barrier(2);
    const sameA = provider({
      protector: gatedProtector(keyedProtector('v2', ['v2', 'v1']), sameGate),
      auditPrefix: 'audit-eight-same-a'
    });
    const sameB = provider({
      protector: gatedProtector(keyedProtector('v2', ['v2', 'v1']), sameGate),
      auditPrefix: 'audit-eight-same-b'
    });
    const sameResults = await Promise.all([
      sameA.upsertBySourceKey(
        partyRequest('eight-same-first', {
          sourceKey: 'eight-same-first-source-key',
          contactPoints: [
            { kind: 'email', value: 'eight-same-first@example.test' }
          ],
          addresses: [{ street: 'eight-same Street 1', countryCode: 'PL' }],
          correlationId: 'caller-eight-same-a'
        })
      ),
      sameB.upsertBySourceKey(
        partyRequest('eight-same-second', {
          sourceKey: 'eight-same-second-source-key',
          contactPoints: [
            { kind: 'email', value: 'eight-same-second@example.test' }
          ],
          addresses: [{ street: 'eight-same Street 1', countryCode: 'PL' }],
          correlationId: 'caller-eight-same-b'
        })
      )
    ]);
    expect(
      sameResults.map((result) =>
        result.ok
          ? { ok: true, outcome: result.value.outcome }
          : {
              ok: false,
              error: 'error' in result ? result.error.code : 'unknown'
            }
      )
    ).toEqual([
      { ok: true, outcome: 'unchanged' },
      { ok: true, outcome: 'unchanged' }
    ]);
    const sameAddress = await scalar<{
      lookup_key: string;
      lock_version: number;
    }>('SELECT lookup_key, lock_version FROM crm_addresses WHERE id = ?', [
      sharedSame
    ]);
    expect(sameAddress.lookup_key.startsWith('key-v2-')).toBe(true);
    expect(Number(sameAddress.lock_version)).toBe(2);

    const divergentInitial = provider({
      protector: keyedProtector('v1'),
      idFactory: prefixFactory('eight-different'),
      auditPrefix: 'audit-eight-different-initial'
    });
    const divergentFirst = await upsert(
      divergentInitial,
      partyRequest('eight-different-first', {
        contactPoints: [
          { kind: 'email', value: 'eight-different-first@example.test' }
        ],
        addresses: [{ street: 'eight-different Street 1', countryCode: 'PL' }]
      })
    );
    const divergentSecond = await upsert(
      divergentInitial,
      partyRequest('eight-different-second', {
        contactPoints: [
          { kind: 'email', value: 'eight-different-second@example.test' }
        ],
        addresses: [{ street: 'eight-different Street 1', countryCode: 'PL' }]
      })
    );
    const sharedDivergent = await shareFirstAddress(
      divergentFirst.partyId,
      divergentSecond.partyId
    );
    const divergentGate = barrier(2);
    const divergentA = provider({
      protector: gatedProtector(keyedProtector('v2a'), divergentGate),
      auditPrefix: 'audit-eight-divergent-a'
    });
    const divergentB = provider({
      protector: gatedProtector(keyedProtector('v2b'), divergentGate),
      auditPrefix: 'audit-eight-divergent-b'
    });
    const divergentResults = await Promise.all([
      divergentA.upsertBySourceKey(
        partyRequest('eight-different-first', {
          sourceKey: 'eight-different-first-source-key',
          contactPoints: [
            { kind: 'email', value: 'eight-different-first@example.test' }
          ],
          addresses: [
            { street: 'eight-different Street 1', countryCode: 'PL' }
          ],
          correlationId: 'caller-eight-divergent-a'
        })
      ),
      divergentB.upsertBySourceKey(
        partyRequest('eight-different-second', {
          sourceKey: 'eight-different-second-source-key',
          contactPoints: [
            { kind: 'email', value: 'eight-different-second@example.test' }
          ],
          addresses: [
            { street: 'eight-different Street 1', countryCode: 'PL' }
          ],
          correlationId: 'caller-eight-divergent-b'
        })
      )
    ]);
    expect(divergentResults.filter((result) => result.ok)).toHaveLength(1);
    expect(divergentResults.filter((result) => !result.ok)).toHaveLength(1);
    const divergentAddress = await scalar<{
      lookup_key: string;
      lock_version: number;
    }>('SELECT lookup_key, lock_version FROM crm_addresses WHERE id = ?', [
      sharedDivergent
    ]);
    expect(
      ['key-v2a-', 'key-v2b-'].some((prefix) =>
        divergentAddress.lookup_key.startsWith(prefix)
      )
    ).toBe(true);
    expect(Number(divergentAddress.lock_version)).toBe(2);
    const divergentContacts = await rows<{
      party_id: string;
      lookup_key: string;
    }>(
      'SELECT party_id, lookup_key FROM crm_contact_points WHERE party_id IN (?, ?) ORDER BY party_id',
      [divergentFirst.partyId, divergentSecond.partyId]
    );
    expect(
      divergentContacts.filter(
        (row) =>
          row.lookup_key.startsWith('key-v2a-') ||
          row.lookup_key.startsWith('key-v2b-')
      )
    ).toHaveLength(1);
    const divergentSources = await rows<{
      party_id: string;
      correlation_id: string;
    }>(
      'SELECT party_id, correlation_id FROM crm_party_sources WHERE party_id IN (?, ?) ORDER BY party_id',
      [divergentFirst.partyId, divergentSecond.partyId]
    );
    expect(
      divergentSources.filter((row) =>
        row.correlation_id.startsWith('audit-eight-divergent-')
      )
    ).toHaveLength(1);
    const divergentAudits = await rows<{ entity_id: string; action: string }>(
      'SELECT entity_id, action FROM audit_events WHERE entity_id IN (?, ?) ORDER BY entity_id, created_at, id',
      [divergentFirst.partyId, divergentSecond.partyId]
    );
    expect(
      divergentAudits.filter((row) => row.action === 'crm.party.rekey')
    ).toHaveLength(1);
  });

  it('orders exact candidate reasons and applies the requested limit deterministically', async () => {
    const a = provider({
      idFactory: sequenceFactory(
        'candidate-a-party',
        'candidate-a-name',
        'candidate-a-email',
        'candidate-a-phone',
        'candidate-a-source',
        'candidate-a-audit'
      ),
      auditPrefix: 'audit-nine-a'
    });
    const b = provider({
      idFactory: sequenceFactory(
        'candidate-b-party',
        'candidate-b-name',
        'candidate-b-email',
        'candidate-b-phone',
        'candidate-b-source',
        'candidate-b-audit'
      ),
      auditPrefix: 'audit-nine-b'
    });
    const c = provider({
      idFactory: sequenceFactory(
        'candidate-c-party',
        'candidate-c-name',
        'candidate-c-email',
        'candidate-c-source',
        'candidate-c-audit'
      ),
      auditPrefix: 'audit-nine-c'
    });
    await upsert(
      a,
      partyRequest('candidate-a', {
        source: 'candidate-source',
        sourceKey: 'candidate-a-key',
        email: 'shared-candidate@example.test',
        phone: '+48 600 111 111',
        contactPoints: [
          { kind: 'email', value: 'shared-candidate@example.test' },
          { kind: 'phone', value: '+48 600 111 111' }
        ],
        addresses: [],
        correlationId: 'caller-nine-a'
      })
    );
    await upsert(
      b,
      partyRequest('candidate-b', {
        source: 'candidate-source',
        sourceKey: 'candidate-b-key',
        email: 'shared-candidate@example.test',
        phone: '+48 600 222 222',
        contactPoints: [
          { kind: 'email', value: 'shared-candidate@example.test' },
          { kind: 'phone', value: '+48 600 222 222' }
        ],
        addresses: [],
        correlationId: 'caller-nine-b'
      })
    );
    await upsert(
      c,
      partyRequest('candidate-c', {
        source: 'candidate-source',
        sourceKey: 'candidate-c-key',
        email: 'shared-candidate@example.test',
        contactPoints: [
          { kind: 'email', value: 'shared-candidate@example.test' }
        ],
        addresses: [],
        correlationId: 'caller-nine-c'
      })
    );
    const directory = provider({
      protector: keyedProtector('v1'),
      auditPrefix: 'audit-nine-query'
    });
    const result = await directory.findCandidates({
      provenance: { source: 'candidate-source', sourceKey: 'candidate-a-key' },
      contactPoints: [
        { kind: 'email', value: 'shared-candidate@example.test' },
        { kind: 'phone', value: '+48 600 222 222' }
      ],
      correlationId: 'candidate-nine',
      limit: 3
    });
    expect(result).toMatchObject({ ok: true });
    if (result.ok) {
      expect(result.value.map((candidate) => candidate.partyId)).toEqual([
        'candidate-a-party',
        'candidate-b-party',
        'candidate-c-party'
      ]);
      expect(result.value.map((candidate) => candidate.rank)).toEqual([
        1, 2, 2
      ]);
      expect(result.value.map((candidate) => candidate.reasonCodes)).toEqual([
        ['exact-email', 'exact-source-key'],
        ['exact-email', 'exact-phone'],
        ['exact-email']
      ]);
    }
    const limited = await directory.findCandidates({
      provenance: { source: 'candidate-source', sourceKey: 'candidate-a-key' },
      contactPoints: [
        { kind: 'email', value: 'shared-candidate@example.test' }
      ],
      correlationId: 'candidate-nine-limited',
      limit: 1
    });
    expect(limited).toMatchObject({
      ok: true,
      value: [{ partyId: 'candidate-a-party', rank: 1 }]
    });
  });

  it('creates one manual party per request key, records trusted staff audit metadata, and retries unchanged', async () => {
    const service = adminService({
      idPrefix: 'admin-create-one',
      auditPrefix: 'admin-audit-one'
    });
    const actor = {
      userId: 'staff-admin-one',
      ipAddress: '198.51.100.41',
      surface: 'admin' as const
    };
    const requestId = 'admin-create-request-one';
    const input = adminPartyInput('admin-create-one');
    const first = await service.create(input, requestId, actor);
    if (!first.ok)
      throw new Error(
        `Expected manual CRM create, got ${first.status}: ${first.message}`
      );
    expect(first).toMatchObject({
      status: 201,
      data: { version: 1, outcome: 'created' }
    });

    const retry = await service.create(input, requestId, actor);
    if (!retry.ok)
      throw new Error(
        `Expected idempotent CRM retry, got ${retry.status}: ${retry.message}`
      );
    expect(retry).toMatchObject({
      status: 200,
      data: { partyId: first.data.partyId, version: 1, outcome: 'unchanged' }
    });

    const counts = await scalar<{ parties: number; sources: number }>(
      `SELECT
        (SELECT COUNT(*) FROM crm_parties WHERE id = ?) parties,
        (SELECT COUNT(*) FROM crm_party_sources WHERE party_id = ? AND source = ? AND source_key = ?) sources`,
      [first.data.partyId, first.data.partyId, CRM_MANUAL_SOURCE, requestId]
    );
    expect(counts).toEqual({ parties: 1, sources: 1 });

    const source = await scalar<{
      source: string;
      source_key: string;
      correlation_id: string;
    }>(
      'SELECT source, source_key, correlation_id FROM crm_party_sources WHERE party_id = ?',
      [first.data.partyId]
    );
    expect(source).toMatchObject({
      source: CRM_MANUAL_SOURCE,
      source_key: requestId,
      correlation_id: 'admin-audit-one-1'
    });

    const audits = await rows<{
      id: string;
      actor_id: string | null;
      action: string;
      payload: unknown;
      ip_address: string | null;
    }>(
      'SELECT id, actor_id, action, payload, ip_address FROM audit_events WHERE entity_id = ? ORDER BY id',
      [first.data.partyId]
    );
    // The directory records both the first write and the unchanged retry; the
    // retry must remain aggregate-idempotent without hiding that audit event.
    expect(audits.map((audit) => audit.action)).toEqual([
      'crm.party.create',
      'crm.party.unchanged'
    ]);
    expect(
      audits.map((audit) => ({ actorId: audit.actor_id, ip: audit.ip_address }))
    ).toEqual([
      { actorId: actor.userId, ip: actor.ipAddress },
      { actorId: actor.userId, ip: actor.ipAddress }
    ]);
    for (const audit of audits) {
      const serialized = JSON.stringify(audit.payload);
      expect(serialized).not.toContain(requestId);
      expect(serialized).not.toContain(input.contactPoints[0]?.value as string);
      expect(serialized).not.toContain(input.addresses[0]?.street as string);
      expect(serialized).toContain(
        audit.action === 'crm.party.create'
          ? 'admin-audit-one-0'
          : 'admin-audit-one-1'
      );
    }
  });

  it('updates the current manual version and leaves all child/source/audit rows unchanged on a stale write', async () => {
    const service = adminService({
      idPrefix: 'admin-update-two',
      auditPrefix: 'admin-audit-two'
    });
    const actor = {
      userId: 'staff-admin-two',
      ipAddress: '198.51.100.42',
      surface: 'admin' as const
    };
    const requestId = 'admin-update-request-two';
    const initial = await service.create(
      adminPartyInput('admin-update-two'),
      requestId,
      actor
    );
    if (!initial.ok)
      throw new Error(
        `Expected update fixture create, got ${initial.status}: ${initial.message}`
      );

    const current = await service.update(
      initial.data.partyId,
      adminPartyInput('admin-update-two', 'current'),
      initial.data.version,
      actor
    );
    if (!current.ok)
      throw new Error(
        `Expected current-version update, got ${current.status}: ${current.message}`
      );
    expect(current).toMatchObject({
      status: 200,
      data: { partyId: initial.data.partyId, version: 2, outcome: 'updated' }
    });
    const afterCurrent = await adminAggregate(initial.data.partyId);

    const stale = await service.update(
      initial.data.partyId,
      adminPartyInput('admin-update-two', 'stale'),
      initial.data.version,
      actor
    );
    // A version that moved is its own answer, one a resend can clear.
    expect(stale).toEqual({
      ok: false,
      status: 409,
      code: 'crm.record_changed',
      message: 'This record changed after it was read. Reload it before saving.'
    });
    // A refused change is the other: reading again does not clear it.
    const kindChange = await service.update(
      initial.data.partyId,
      { ...adminPartyInput('admin-update-two', 'kind'), kind: 'organization' },
      2,
      actor
    );
    expect(kindChange).toEqual({
      ok: false,
      status: 409,
      code: 'crm.record_conflict',
      message: 'This record is not editable or conflicts with another record.'
    });
    expect(await adminAggregate(initial.data.partyId)).toEqual(afterCurrent);
    expect(
      (
        await scalar<{ lock_version: number }>(
          'SELECT lock_version FROM crm_parties WHERE id = ?',
          [initial.data.partyId]
        )
      ).lock_version
    ).toBe(2);
  });

  it('keeps external-source and multi-source active records read-only to the manual administrator editor', async () => {
    const service = adminService({
      idPrefix: 'admin-readonly-three',
      auditPrefix: 'admin-audit-three'
    });
    const actor = {
      userId: 'staff-admin-three',
      ipAddress: '198.51.100.43',
      surface: 'admin' as const
    };

    const externalDirectory = provider({
      idFactory: prefixFactory('admin-external-source'),
      auditPrefix: 'admin-external-audit'
    });
    const external = await upsert(
      externalDirectory,
      partyRequest('admin-external', {
        source: 'external.crm',
        sourceKey: 'admin-external-source-key'
      })
    );
    const externalBefore = await adminAggregate(external.partyId);
    const externalUpdate = await service.update(
      external.partyId,
      adminPartyInput('admin-external', 'attempt'),
      1,
      actor
    );
    expect(externalUpdate).toEqual({
      ok: false,
      status: 409,
      code: 'crm.record_not_editable',
      message: 'Only active records created manually in CRM can be edited here.'
    });
    expect(await adminAggregate(external.partyId)).toEqual(externalBefore);

    const manual = await service.create(
      adminPartyInput('admin-multi-source'),
      'admin-multi-request',
      actor
    );
    if (!manual.ok)
      throw new Error(
        `Expected multi-source fixture create, got ${manual.status}: ${manual.message}`
      );
    await requirePool().query(
      `INSERT INTO crm_party_sources
        (id, party_id, source, source_key, correlation_id, first_seen_at, last_seen_at, lock_version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      [
        'admin-multi-source-row',
        manual.data.partyId,
        'external.crm',
        'admin-multi-external-key',
        'fixture-multi-correlation',
        new Date('2026-08-22T12:00:00.000Z'),
        new Date('2026-08-22T12:00:00.000Z'),
        new Date('2026-08-22T12:00:00.000Z'),
        new Date('2026-08-22T12:00:00.000Z')
      ]
    );
    const multiBefore = await adminAggregate(manual.data.partyId);
    const multiUpdate = await service.update(
      manual.data.partyId,
      adminPartyInput('admin-multi-source', 'attempt'),
      1,
      actor
    );
    expect(multiUpdate).toEqual({
      ok: false,
      status: 409,
      code: 'crm.record_not_editable',
      message: 'Only active records created manually in CRM can be edited here.'
    });
    expect(await adminAggregate(manual.data.partyId)).toEqual(multiBefore);
    expect(
      (
        await scalar<{ sources: number }>(
          'SELECT COUNT(*) sources FROM crm_party_sources WHERE party_id = ?',
          [manual.data.partyId]
        )
      ).sources
    ).toBe(2);
  });

  it('returns only generic non-PII metadata for restricted and anonymized administrator details', async () => {
    const service = adminService({
      idPrefix: 'admin-private-four',
      auditPrefix: 'admin-audit-four'
    });
    const actor = {
      userId: 'staff-admin-four',
      ipAddress: '198.51.100.44',
      surface: 'admin' as const
    };
    const restricted = await service.create(
      adminPartyInput('admin-restricted'),
      'admin-restricted-request',
      actor
    );
    const anonymized = await service.create(
      adminPartyInput('admin-anonymized'),
      'admin-anonymized-request',
      actor
    );
    if (!restricted.ok || !anonymized.ok)
      throw new Error('Expected private-state fixtures to be created.');
    await setPartyState(restricted.data.partyId, 'restricted');
    await setPartyState(anonymized.data.partyId, 'anonymized');

    const restrictedDetail = await service.read(restricted.data.partyId, actor);
    const anonymizedDetail = await service.read(anonymized.data.partyId, actor);
    expect(restrictedDetail).toMatchObject({
      ok: true,
      data: {
        id: restricted.data.partyId,
        state: 'restricted',
        displayName: 'Restricted party',
        names: [],
        contactPoints: [],
        addresses: [],
        sourceCount: 0,
        editable: false
      }
    });
    expect(anonymizedDetail).toMatchObject({
      ok: true,
      data: {
        id: anonymized.data.partyId,
        state: 'anonymized',
        displayName: 'Anonymized party',
        names: [],
        contactPoints: [],
        addresses: [],
        sourceCount: 0,
        editable: false
      }
    });
    expect(JSON.stringify(restrictedDetail)).not.toContain(
      'admin-restricted-initial@example.test'
    );
    expect(JSON.stringify(anonymizedDetail)).not.toContain(
      'admin-anonymized-initial@example.test'
    );
    expect(JSON.stringify(restrictedDetail)).not.toContain(
      'admin-restricted-initial Person'
    );
    expect(JSON.stringify(anonymizedDetail)).not.toContain(
      'admin-anonymized-initial Person'
    );
  });

  it('appends idempotent staff notes, stores the request key privately, and paginates stably', async () => {
    const service = adminService({
      idPrefix: 'timeline-one',
      auditPrefix: 'timeline-audit-one'
    });
    const actor = {
      userId: 'staff-timeline-one',
      ipAddress: '198.51.100.51',
      surface: 'admin' as const
    };
    const party = await service.create(
      adminPartyInput('timeline-one'),
      'timeline-party-request',
      actor
    );
    if (!party.ok)
      throw new Error(
        `Expected timeline party fixture, got ${party.status}: ${party.message}`
      );

    const first = await service.createInteraction(
      party.data.partyId,
      { title: '  Follow-up  ', body: 'Line one\r\nLine two' },
      'timeline-note-request-one',
      actor
    );
    if (!first.ok)
      throw new Error(
        `Expected timeline note, got ${first.status}: ${first.message}`
      );
    expect(first).toMatchObject({
      status: 201,
      data: {
        outcome: 'created',
        interaction: {
          kind: 'note',
          title: 'Follow-up',
          body: 'Line one\nLine two',
          actorId: actor.userId
        }
      }
    });

    const retry = await service.createInteraction(
      party.data.partyId,
      { title: 'Follow-up', body: 'Line one\nLine two' },
      'timeline-note-request-one',
      actor
    );
    expect(retry).toMatchObject({
      status: 200,
      data: {
        outcome: 'unchanged',
        interaction: { id: first.data.interaction.id }
      }
    });
    const mismatch = await service.createInteraction(
      party.data.partyId,
      { title: 'Different', body: 'Line one\nLine two' },
      'timeline-note-request-one',
      actor
    );
    expect(mismatch).toEqual({
      ok: false,
      status: 409,
      code: 'crm.note_request_conflict',
      message:
        'This note request is no longer current. Reload the party before retrying.'
    });

    const stored = await scalar<{
      request_id: string;
      correlation_id: string;
      actor_id: string;
    }>(
      'SELECT request_id, correlation_id, actor_id FROM crm_interactions WHERE id = ?',
      [first.data.interaction.id]
    );
    expect(stored).toMatchObject({
      request_id: 'timeline-note-request-one',
      actor_id: actor.userId
    });
    expect(stored.correlation_id).toBe('timeline-audit-one-1');
    const noteAudits = await rows<{
      action: string;
      entity_id: string;
      payload: string;
      actor_id: string;
      ip_address: string;
    }>(
      'SELECT action, entity_id, payload, actor_id, ip_address FROM audit_events WHERE entity_type = ? AND entity_id = ?',
      ['crm_interaction', first.data.interaction.id]
    );
    expect(noteAudits).toHaveLength(1);
    expect(noteAudits[0]).toMatchObject({
      actor_id: actor.userId,
      ip_address: actor.ipAddress
    });
    expect(JSON.stringify(noteAudits[0])).not.toContain(
      'timeline-note-request-one'
    );
    expect(JSON.stringify(noteAudits[0])).not.toContain('Follow-up');
    expect(JSON.stringify(noteAudits[0])).not.toContain('Line one');

    const notes = await Promise.all(
      Array.from({ length: 26 }, (_, index) =>
        service.createInteraction(
          party.data.partyId,
          { title: `Note ${index}`, body: `Body ${index}` },
          `timeline-pagination-${index}`,
          actor
        )
      )
    );
    expect(notes.every((result) => result.ok)).toBe(true);
    const firstPage = await service.listInteractions(
      { partyId: party.data.partyId, limit: 25 },
      actor
    );
    if (!firstPage.ok)
      throw new Error(
        `Expected timeline first page, got ${firstPage.status}: ${firstPage.message}`
      );
    expect(firstPage.data.items).toHaveLength(25);
    expect(firstPage.data.nextCursor).toBeTruthy();
    const secondPage = await service.listInteractions(
      {
        partyId: party.data.partyId,
        limit: 25,
        cursor: firstPage.data.nextCursor
      },
      actor
    );
    if (!secondPage.ok)
      throw new Error(
        `Expected timeline second page, got ${secondPage.status}: ${secondPage.message}`
      );
    expect(secondPage.data.items).toHaveLength(2);
    expect(
      new Set(
        [...firstPage.data.items, ...secondPage.data.items].map(
          (item) => item.id
        )
      ).size
    ).toBe(27);
  });

  it('converges concurrent note retries to one interaction and one audit event', async () => {
    const service = adminService({
      idPrefix: 'timeline-race',
      auditPrefix: 'timeline-audit-race'
    });
    const actor = {
      userId: 'staff-timeline-race',
      ipAddress: '198.51.100.52',
      surface: 'admin' as const
    };
    const party = await service.create(
      adminPartyInput('timeline-race'),
      'timeline-race-party',
      actor
    );
    if (!party.ok)
      throw new Error(
        `Expected race party fixture, got ${party.status}: ${party.message}`
      );
    const results = await Promise.all([
      service.createInteraction(
        party.data.partyId,
        { title: 'Race', body: 'Same note' },
        'timeline-race-request',
        actor
      ),
      service.createInteraction(
        party.data.partyId,
        { title: 'Race', body: 'Same note' },
        'timeline-race-request',
        actor
      )
    ]);
    expect(
      results
        .map((result) => (result.ok ? result.data.outcome : result.status))
        .sort()
    ).toEqual(['created', 'unchanged']);
    const counts = await scalar<{ interactions: number; audits: number }>(
      `SELECT
        (SELECT COUNT(*) FROM crm_interactions WHERE request_id = ?) interactions,
        (SELECT COUNT(*) FROM audit_events WHERE entity_type = 'crm_interaction' AND entity_id = (SELECT id FROM crm_interactions WHERE request_id = ?)) audits`,
      ['timeline-race-request', 'timeline-race-request']
    );
    expect(counts).toEqual({ interactions: 1, audits: 1 });
  });

  it('rolls back the note when its audit insert fails', async () => {
    const service = adminService({
      idPrefix: 'timeline-rollback',
      auditPrefix: 'timeline-audit-rollback'
    });
    const actor = {
      userId: 'staff-timeline-rollback',
      ipAddress: '198.51.100.53',
      surface: 'admin' as const
    };
    const party = await service.create(
      adminPartyInput('timeline-rollback'),
      'timeline-rollback-party',
      actor
    );
    if (!party.ok)
      throw new Error(
        `Expected rollback party fixture, got ${party.status}: ${party.message}`
      );
    const beforeAudit = (
      await scalar<{ count: number }>(
        "SELECT COUNT(*) count FROM audit_events WHERE entity_type = 'crm_interaction'"
      )
    ).count;
    await requirePool().query(`
      CREATE TRIGGER crm_timeline_audit_fail
      BEFORE INSERT ON audit_events
      FOR EACH ROW
      BEGIN
        IF NEW.action = 'crm.interaction.create' THEN
          SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'timeline audit fixture failure';
        END IF;
      END
    `);
    try {
      const result = await service.createInteraction(
        party.data.partyId,
        { title: 'Should roll back', body: 'Not persisted' },
        'timeline-rollback-request',
        actor
      );
      expect(result).toEqual({
        ok: false,
        status: 503,
        message: 'CRM is temporarily unavailable.'
      });
      const counts = await scalar<{ interactions: number; audits: number }>(
        `SELECT
          (SELECT COUNT(*) FROM crm_interactions WHERE request_id = ?) interactions,
          (SELECT COUNT(*) FROM audit_events WHERE entity_type = 'crm_interaction') audits`,
        ['timeline-rollback-request']
      );
      expect(counts.interactions).toBe(0);
      expect(counts.audits).toBe(beforeAudit);
    } finally {
      await requirePool().query('DROP TRIGGER crm_timeline_audit_fail');
    }
  });

  it('waits for an in-flight restriction before hydrating timeline PII', async () => {
    const service = adminService({
      idPrefix: 'timeline-restrict-race',
      auditPrefix: 'timeline-audit-restrict-race'
    });
    const actor = {
      userId: 'staff-timeline-restrict-race',
      ipAddress: '198.51.100.55',
      surface: 'admin' as const
    };
    const party = await service.create(
      adminPartyInput('timeline-restrict-race'),
      'timeline-restrict-race-party',
      actor
    );
    if (!party.ok)
      throw new Error(
        `Expected restriction-race party fixture, got ${party.status}: ${party.message}`
      );
    const note = await service.createInteraction(
      party.data.partyId,
      { title: 'Race-private title', body: 'Race-private body' },
      'timeline-restrict-race-note',
      actor
    );
    if (!note.ok)
      throw new Error(
        `Expected restriction-race note fixture, got ${note.status}: ${note.message}`
      );

    const restriction = await requirePool().getConnection();
    let restrictionCommitted = false;
    let listSettled = false;
    let listPromise: ReturnType<typeof service.listInteractions> | undefined;
    try {
      await restriction.beginTransaction();
      await restriction.query(
        "UPDATE crm_parties SET state = 'restricted', lock_version = lock_version + 1 WHERE id = ?",
        [party.data.partyId]
      );

      listPromise = service
        .listInteractions({ partyId: party.data.partyId }, actor)
        .finally(() => {
          listSettled = true;
        });
      await new Promise((resolve) => setTimeout(resolve, 75));
      expect(listSettled).toBe(false);

      await restriction.commit();
      restrictionCommitted = true;
      const result = await listPromise;
      expect(result).toEqual({
        ok: false,
        status: 404,
        message: 'CRM party not found or not active.'
      });
      expect(JSON.stringify(result)).not.toContain('Race-private');
    } finally {
      if (!restrictionCommitted) await restriction.rollback();
      restriction.release();
      await listPromise?.catch(() => undefined);
    }
  });

  it('guards the timeline by active party state before returning or accepting note PII', async () => {
    const service = adminService({
      idPrefix: 'timeline-state',
      auditPrefix: 'timeline-audit-state'
    });
    const actor = {
      userId: 'staff-timeline-state',
      ipAddress: '198.51.100.54',
      surface: 'admin' as const
    };
    const party = await service.create(
      adminPartyInput('timeline-state'),
      'timeline-state-party',
      actor
    );
    if (!party.ok)
      throw new Error(
        `Expected state party fixture, got ${party.status}: ${party.message}`
      );
    const note = await service.createInteraction(
      party.data.partyId,
      { title: 'Private note', body: 'Private body' },
      'timeline-state-note',
      actor
    );
    if (!note.ok)
      throw new Error(
        `Expected state note fixture, got ${note.status}: ${note.message}`
      );
    await setPartyState(party.data.partyId, 'restricted');
    expect(
      await service.listInteractions({ partyId: party.data.partyId }, actor)
    ).toEqual({
      ok: false,
      status: 404,
      message: 'CRM party not found or not active.'
    });
    expect(
      await service.createInteraction(
        party.data.partyId,
        { title: 'Nope', body: 'Nope' },
        'timeline-state-note-two',
        actor
      )
    ).toEqual({
      ok: false,
      status: 404,
      message: 'CRM party not found or not active.'
    });
    const stored = await scalar<{ title: string; body: string }>(
      'SELECT title, body FROM crm_interactions WHERE request_id = ?',
      ['timeline-state-note']
    );
    expect(stored).toEqual({ title: 'Private note', body: 'Private body' });
  });

  it('reconciles catalogue tags, supports unchanged retries, and writes one redacted audit', async () => {
    const service = adminService({
      idPrefix: 'association-tags',
      auditPrefix: 'association-tags-audit'
    });
    const actor = {
      userId: 'staff-association-tags',
      ipAddress: '198.51.100.60',
      surface: 'admin' as const
    };
    const party = await service.create(
      adminPartyInput('association-tags'),
      'association-tags-party',
      actor
    );
    if (!party.ok)
      throw new Error(
        `Expected association party, got ${party.status}: ${party.message}`
      );
    const first = await service.replaceTags(
      {
        partyId: party.data.partyId,
        lockVersion: party.data.version,
        tagKeys: ['vip', 'newsletter']
      },
      actor
    );
    expect(first).toMatchObject({
      ok: true,
      data: { outcome: 'updated', version: 2, added: 2, removed: 0 }
    });
    const retry = await service.replaceTags(
      {
        partyId: party.data.partyId,
        lockVersion: 1,
        tagKeys: ['newsletter', 'vip']
      },
      actor
    );
    expect(retry).toMatchObject({
      ok: true,
      data: { outcome: 'unchanged', version: 2 }
    });
    const stored = await scalar<{
      tags: number;
      audits: number;
      version: number;
    }>(
      `SELECT
        (SELECT COUNT(*) FROM crm_party_tags WHERE party_id = ?) tags,
        (SELECT COUNT(*) FROM audit_events WHERE entity_id = ? AND action = 'crm.party.tags.replace') audits,
        (SELECT lock_version FROM crm_parties WHERE id = ?) version`,
      [party.data.partyId, party.data.partyId, party.data.partyId]
    );
    expect(stored).toEqual({ tags: 2, audits: 1, version: 2 });
    const audit = await scalar<{ payload: string }>(
      "SELECT payload FROM audit_events WHERE entity_id = ? AND action = 'crm.party.tags.replace' LIMIT 1",
      [party.data.partyId]
    );
    expect(JSON.stringify(audit.payload)).not.toContain('vip');
    expect(JSON.stringify(audit.payload)).not.toContain('newsletter');
  });

  it('converges concurrent catalogue-tag reconciliation to one shared tag row', async () => {
    const left = adminService({
      idPrefix: 'association-catalog-left',
      auditPrefix: 'association-catalog-left-audit'
    });
    const right = adminService({
      idPrefix: 'association-catalog-right',
      auditPrefix: 'association-catalog-right-audit'
    });
    const actor = {
      userId: 'staff-association-catalog',
      ipAddress: '198.51.100.65',
      surface: 'admin' as const
    };
    const first = await left.create(
      adminPartyInput('association-catalog-first'),
      'association-catalog-first-party',
      actor
    );
    const second = await right.create(
      adminPartyInput('association-catalog-second'),
      'association-catalog-second-party',
      actor
    );
    if (!first.ok || !second.ok)
      throw new Error('Expected catalogue reconciliation parties.');
    const results = await Promise.all([
      left.replaceTags(
        { partyId: first.data.partyId, lockVersion: 1, tagKeys: ['prospect'] },
        actor
      ),
      right.replaceTags(
        { partyId: second.data.partyId, lockVersion: 1, tagKeys: ['prospect'] },
        actor
      )
    ]);
    expect(results.every((result) => result.ok)).toBe(true);
    const counts = await scalar<{ tags: number; memberships: number }>(
      `SELECT
        (SELECT COUNT(*) FROM crm_tags WHERE normalized_key = 'prospect') tags,
        (SELECT COUNT(*) FROM crm_party_tags pt JOIN crm_tags t ON t.id = pt.tag_id WHERE t.normalized_key = 'prospect') memberships`
    );
    expect(counts).toEqual({ tags: 1, memberships: 2 });
  });

  it('serializes concurrent differing tag replacements into one success and one stale conflict', async () => {
    const left = adminService({
      idPrefix: 'association-race-left',
      auditPrefix: 'association-race-left-audit'
    });
    const right = adminService({
      idPrefix: 'association-race-right',
      auditPrefix: 'association-race-right-audit'
    });
    const actor = {
      userId: 'staff-association-race',
      ipAddress: '198.51.100.61',
      surface: 'admin' as const
    };
    const party = await left.create(
      adminPartyInput('association-race'),
      'association-race-party',
      actor
    );
    if (!party.ok)
      throw new Error(
        `Expected association race party, got ${party.status}: ${party.message}`
      );
    const results = await Promise.all([
      left.replaceTags(
        { partyId: party.data.partyId, lockVersion: 1, tagKeys: ['vip'] },
        actor
      ),
      right.replaceTags(
        {
          partyId: party.data.partyId,
          lockVersion: 1,
          tagKeys: ['newsletter']
        },
        actor
      )
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(
      results.filter((result) => !result.ok && result.status === 409)
    ).toHaveLength(1);
  });

  it('serializes concurrent differing relationship replacements on one source', async () => {
    const left = adminService({
      idPrefix: 'association-link-race-left',
      auditPrefix: 'association-link-race-left-audit'
    });
    const right = adminService({
      idPrefix: 'association-link-race-right',
      auditPrefix: 'association-link-race-right-audit'
    });
    const actor = {
      userId: 'staff-association-link-race',
      ipAddress: '198.51.100.66',
      surface: 'admin' as const
    };
    const source = await left.create(
      adminPartyInput('association-link-race-source'),
      'association-link-race-source-party',
      actor
    );
    const firstTarget = await left.create(
      adminPartyInput('association-link-race-first'),
      'association-link-race-first-party',
      actor
    );
    const secondTarget = await left.create(
      adminPartyInput('association-link-race-second'),
      'association-link-race-second-party',
      actor
    );
    if (!source.ok || !firstTarget.ok || !secondTarget.ok)
      throw new Error('Expected relationship race parties.');
    const results = await Promise.all([
      left.replaceRelationships(
        {
          partyId: source.data.partyId,
          lockVersion: 1,
          relationships: [
            {
              targetPartyId: firstTarget.data.partyId,
              relationType: 'colleague'
            }
          ]
        },
        actor
      ),
      right.replaceRelationships(
        {
          partyId: source.data.partyId,
          lockVersion: 1,
          relationships: [
            {
              targetPartyId: secondTarget.data.partyId,
              relationType: 'colleague'
            }
          ]
        },
        actor
      )
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(
      results.filter((result) => !result.ok && result.status === 409)
    ).toHaveLength(1);
    const active = await scalar<{ count: number }>(
      'SELECT COUNT(*) count FROM crm_party_relationships WHERE source_party_id = ? AND active = 1',
      [source.data.partyId]
    );
    expect(active.count).toBe(1);
  });

  it('enforces catalogue party-kind rules in MariaDB and filters unavailable source types', async () => {
    const service = adminService({
      idPrefix: 'association-kinds',
      auditPrefix: 'association-kinds-audit'
    });
    const actor = {
      userId: 'staff-association-kinds',
      ipAddress: '198.51.100.67',
      surface: 'admin' as const
    };
    const source = await service.create(
      adminPartyInput('association-kinds-source'),
      'association-kinds-source-party',
      actor
    );
    const target = await service.create(
      adminPartyInput('association-kinds-target'),
      'association-kinds-target-party',
      actor
    );
    if (!source.ok || !target.ok)
      throw new Error('Expected relationship kind parties.');
    await expect(
      service.replaceRelationships(
        {
          partyId: source.data.partyId,
          lockVersion: 1,
          relationships: [
            { targetPartyId: target.data.partyId, relationType: 'employer' }
          ]
        },
        actor
      )
    ).resolves.toEqual({
      ok: false,
      status: 400,
      message:
        'The selected CRM association is not compatible with these parties.'
    });
    const projection = await service.readAssociations(
      { partyId: source.data.partyId },
      actor
    );
    if (!projection.ok)
      throw new Error(
        `Expected association projection, got ${projection.status}: ${projection.message}`
      );
    expect(
      projection.data.relationshipTypeOptions.map((option) => option.key)
    ).toEqual(['colleague']);
    const stored = await scalar<{ count: number }>(
      'SELECT COUNT(*) count FROM crm_party_relationships WHERE source_party_id = ?',
      [source.data.partyId]
    );
    expect(stored.count).toBe(0);
  });

  it('uses a deadlock-safe party-id order for opposite directed relationship writes', async () => {
    const left = adminService({
      idPrefix: 'association-link-left',
      auditPrefix: 'association-link-left-audit'
    });
    const right = adminService({
      idPrefix: 'association-link-right',
      auditPrefix: 'association-link-right-audit'
    });
    const actor = {
      userId: 'staff-association-link',
      ipAddress: '198.51.100.62',
      surface: 'admin' as const
    };
    const first = await left.create(
      adminPartyInput('association-link-first'),
      'association-link-first-party',
      actor
    );
    const second = await left.create(
      adminPartyInput('association-link-second'),
      'association-link-second-party',
      actor
    );
    if (!first.ok || !second.ok)
      throw new Error('Expected relationship parties.');
    const results = await Promise.all([
      left.replaceRelationships(
        {
          partyId: first.data.partyId,
          lockVersion: 1,
          relationships: [
            { targetPartyId: second.data.partyId, relationType: 'colleague' }
          ]
        },
        actor
      ),
      right.replaceRelationships(
        {
          partyId: second.data.partyId,
          lockVersion: 1,
          relationships: [
            { targetPartyId: first.data.partyId, relationType: 'colleague' }
          ]
        },
        actor
      )
    ]);
    expect(results.every((result) => result.ok)).toBe(true);
    const links = await rows<{
      source_party_id: string;
      target_party_id: string;
      active: number;
    }>(
      `SELECT source_party_id, target_party_id, active
       FROM crm_party_relationships
       WHERE relation_type = ?
         AND source_party_id IN (?, ?)
       ORDER BY source_party_id`,
      ['colleague', first.data.partyId, second.data.partyId]
    );
    expect(links.filter((link) => link.active)).toEqual(
      [
        {
          source_party_id: first.data.partyId,
          target_party_id: second.data.partyId,
          active: 1
        },
        {
          source_party_id: second.data.partyId,
          target_party_id: first.data.partyId,
          active: 1
        }
      ].sort((a, b) => a.source_party_id.localeCompare(b.source_party_id))
    );
  });

  it('projects removed catalogue keys and fails closed without deleting stored associations', async () => {
    const full = adminService({
      idPrefix: 'association-drift-full',
      auditPrefix: 'association-drift-full-audit'
    });
    const actor = {
      userId: 'staff-association-drift',
      ipAddress: '198.51.100.68',
      surface: 'admin' as const
    };
    const source = await full.create(
      adminPartyInput('association-drift-source'),
      'association-drift-source-party',
      actor
    );
    const target = await full.create(
      adminPartyInput('association-drift-target'),
      'association-drift-target-party',
      actor
    );
    if (!source.ok || !target.ok)
      throw new Error('Expected association drift parties.');
    const tags = await full.replaceTags(
      {
        partyId: source.data.partyId,
        lockVersion: source.data.version,
        tagKeys: ['vip']
      },
      actor
    );
    if (!tags.ok)
      throw new Error(
        `Expected drift tag fixture, got ${tags.status}: ${tags.message}`
      );
    const relationship = await full.replaceRelationships(
      {
        partyId: source.data.partyId,
        lockVersion: tags.data.version,
        relationships: [
          { targetPartyId: target.data.partyId, relationType: 'colleague' }
        ]
      },
      actor
    );
    if (!relationship.ok)
      throw new Error(
        `Expected drift link fixture, got ${relationship.status}: ${relationship.message}`
      );

    const reducedCatalog: CrmAssociationCatalog = {
      defaultLocale: 'en',
      tags: associationCatalog.tags.filter(
        (definition) => definition.key !== 'vip'
      ),
      relationshipTypes: associationCatalog.relationshipTypes.filter(
        (definition) => definition.key !== 'colleague'
      )
    };
    const reduced = adminService({
      idPrefix: 'association-drift-reduced',
      auditPrefix: 'association-drift-reduced-audit',
      catalog: reducedCatalog
    });
    const projection = await reduced.readAssociations(
      { partyId: source.data.partyId },
      actor
    );
    expect(projection).toMatchObject({
      ok: true,
      data: {
        tags: [],
        outgoing: [],
        configurationDrift: {
          tagKeys: ['vip'],
          tagKeyCount: 1,
          outgoingRelationshipTypes: ['colleague'],
          outgoingRelationshipTypeCount: 1
        }
      }
    });
    await expect(
      reduced.replaceTags(
        {
          partyId: source.data.partyId,
          lockVersion: relationship.data.version,
          tagKeys: []
        },
        actor
      )
    ).resolves.toMatchObject({ ok: false, status: 503 });
    await expect(
      reduced.replaceRelationships(
        {
          partyId: source.data.partyId,
          lockVersion: relationship.data.version,
          relationships: []
        },
        actor
      )
    ).resolves.toMatchObject({ ok: false, status: 503 });
    const targetProjection = await reduced.readAssociations(
      { partyId: target.data.partyId },
      actor
    );
    expect(targetProjection).toMatchObject({
      ok: true,
      data: {
        configurationDrift: {
          incomingRelationshipTypes: ['colleague'],
          incomingRelationshipTypeCount: 1
        }
      }
    });
    if (!targetProjection.ok)
      throw new Error('Expected incoming drift projection.');
    await expect(
      reduced.replaceRelationships(
        {
          partyId: target.data.partyId,
          lockVersion: targetProjection.data.version,
          relationships: []
        },
        actor
      )
    ).resolves.toMatchObject({
      ok: true,
      data: { outcome: 'unchanged' }
    });
    await setPartyState(target.data.partyId, 'restricted');
    const restrictedCounterpart = await reduced.readAssociations(
      { partyId: source.data.partyId },
      actor
    );
    expect(restrictedCounterpart).toMatchObject({
      ok: true,
      data: {
        outgoing: [],
        configurationDrift: {
          tagKeys: ['vip'],
          tagKeyCount: 1,
          outgoingRelationshipTypes: [],
          outgoingRelationshipTypeCount: 0
        }
      }
    });
    const stored = await scalar<{ tags: number; links: number }>(
      `SELECT
        (SELECT COUNT(*) FROM crm_party_tags WHERE party_id = ?) tags,
        (SELECT COUNT(*) FROM crm_party_relationships WHERE source_party_id = ? AND active = 1) links`,
      [source.data.partyId, source.data.partyId]
    );
    expect(stored).toEqual({ tags: 1, links: 1 });
  });

  it('waits for a related-party restriction before hydrating relationship names', async () => {
    const service = adminService({
      idPrefix: 'association-restrict-race',
      auditPrefix: 'association-restrict-race-audit'
    });
    const actor = {
      userId: 'staff-association-restrict-race',
      ipAddress: '198.51.100.64',
      surface: 'admin' as const
    };
    const source = await service.create(
      adminPartyInput('association-restrict-source'),
      'association-restrict-source-party',
      actor
    );
    const target = await service.create(
      adminPartyInput('association-restrict-target'),
      'association-restrict-target-party',
      actor
    );
    if (!source.ok || !target.ok)
      throw new Error('Expected association restriction-race parties.');
    const linked = await service.replaceRelationships(
      {
        partyId: source.data.partyId,
        lockVersion: source.data.version,
        relationships: [
          { targetPartyId: target.data.partyId, relationType: 'colleague' }
        ]
      },
      actor
    );
    expect(linked).toMatchObject({ ok: true });

    const restriction = await requirePool().getConnection();
    let restrictionCommitted = false;
    let readSettled = false;
    let readPromise: ReturnType<typeof service.readAssociations> | undefined;
    try {
      await restriction.beginTransaction();
      await restriction.query(
        "UPDATE crm_parties SET state = 'restricted', lock_version = lock_version + 1 WHERE id = ?",
        [target.data.partyId]
      );
      readPromise = service
        .readAssociations({ partyId: source.data.partyId }, actor)
        .finally(() => {
          readSettled = true;
        });
      await new Promise((resolve) => setTimeout(resolve, 75));
      expect(readSettled).toBe(false);

      await restriction.commit();
      restrictionCommitted = true;
      const result = await readPromise;
      expect(result).toMatchObject({ ok: true, data: { outgoing: [] } });
      expect(JSON.stringify(result)).not.toContain(
        'association-restrict-target Person'
      );
    } finally {
      if (!restrictionCommitted) await restriction.rollback();
      restriction.release();
      await readPromise?.catch(() => undefined);
    }
  });

  it('does not expose restricted related-party names and rolls back association writes on audit failure', async () => {
    const service = adminService({
      idPrefix: 'association-privacy',
      auditPrefix: 'association-privacy-audit'
    });
    const actor = {
      userId: 'staff-association-privacy',
      ipAddress: '198.51.100.63',
      surface: 'admin' as const
    };
    const source = await service.create(
      adminPartyInput('association-privacy-source'),
      'association-privacy-source-party',
      actor
    );
    const target = await service.create(
      adminPartyInput('association-privacy-target'),
      'association-privacy-target-party',
      actor
    );
    if (!source.ok || !target.ok)
      throw new Error('Expected association privacy parties.');
    const linked = await service.replaceRelationships(
      {
        partyId: source.data.partyId,
        lockVersion: 1,
        relationships: [
          { targetPartyId: target.data.partyId, relationType: 'colleague' }
        ]
      },
      actor
    );
    expect(linked).toMatchObject({ ok: true });
    await setPartyState(target.data.partyId, 'restricted');
    const projection = await service.readAssociations(
      { partyId: source.data.partyId },
      actor
    );
    expect(projection).toMatchObject({ ok: true, data: { outgoing: [] } });
    expect(JSON.stringify(projection)).not.toContain(
      'association-privacy-target Person'
    );

    await requirePool().query(`
      CREATE TRIGGER crm_association_audit_fail
      BEFORE INSERT ON audit_events
      FOR EACH ROW
      BEGIN
        IF NEW.action = 'crm.party.tags.replace' THEN
          SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'association audit fixture failure';
        END IF;
      END
    `);
    try {
      const failed = await service.replaceTags(
        {
          partyId: source.data.partyId,
          lockVersion: 2,
          tagKeys: ['vip']
        },
        actor
      );
      expect(failed).toEqual({
        ok: false,
        status: 503,
        message: 'CRM is temporarily unavailable.'
      });
      const counts = await scalar<{ tags: number; version: number }>(
        `SELECT
          (SELECT COUNT(*) FROM crm_party_tags WHERE party_id = ?) tags,
          (SELECT lock_version FROM crm_parties WHERE id = ?) version`,
        [source.data.partyId, source.data.partyId]
      );
      expect(counts).toEqual({ tags: 0, version: 2 });
    } finally {
      await requirePool().query('DROP TRIGGER crm_association_audit_fail');
    }
  });

  it('merges a complete party aggregate with canonical contacts, provenance, redacted audit, and redirect resolution', async () => {
    const directory = provider({
      idFactory: prefixFactory('merge-ordinary-directory'),
      auditPrefix: 'merge-ordinary-directory-audit'
    });
    const survivor = await upsert(
      directory,
      partyRequest('merge-ordinary-survivor', {
        names: [{ given: 'Survivor', family: 'Person' }],
        contactPoints: [
          { kind: 'email', value: 'survivor@example.test', verified: true },
          { kind: 'phone', value: '+48 600 123 456', verified: true }
        ],
        addresses: [
          {
            street: 'Survivor Street 1',
            locality: 'Warsaw',
            postalCode: '00-001',
            countryCode: 'PL'
          }
        ]
      })
    );
    const loser = await upsert(
      directory,
      partyRequest('merge-ordinary-loser', {
        names: [{ given: 'Loser', family: 'Private' }],
        contactPoints: [
          { kind: 'email', value: 'loser@example.test', verified: true },
          // This national representation has the same canonical PL number as
          // the survivor's international representation and must be deduped.
          { kind: 'phone', value: '600 123 456', verified: false }
        ],
        addresses: [
          {
            street: 'Loser Street 1',
            locality: 'Krakow',
            postalCode: '30-001',
            countryCode: 'PL'
          },
          {
            street: 'Loser Street 2',
            locality: 'Gdansk',
            postalCode: '80-001',
            countryCode: 'PL'
          }
        ]
      })
    );
    const actor = {
      userId: 'staff-merge-ordinary',
      ipAddress: '198.51.100.80',
      surface: 'admin' as const
    };
    const service = adminService({
      idPrefix: 'merge-ordinary-admin',
      auditPrefix: 'merge-ordinary-admin-audit'
    });
    const survivorTags = await service.replaceTags(
      { partyId: survivor.partyId, lockVersion: 1, tagKeys: ['vip'] },
      actor
    );
    const loserTags = await service.replaceTags(
      { partyId: loser.partyId, lockVersion: 1, tagKeys: ['newsletter'] },
      actor
    );
    expect(survivorTags).toMatchObject({ ok: true, data: { version: 2 } });
    expect(loserTags).toMatchObject({ ok: true, data: { version: 2 } });
    const note = await service.createInteraction(
      loser.partyId,
      {
        title: 'Loser private note',
        body: 'Do not leak this note into the merge audit.'
      },
      'merge-ordinary-note',
      actor
    );
    expect(note).toMatchObject({ ok: true, data: { outcome: 'created' } });

    const prepared = await service.prepareMerge(
      {
        survivorPartyId: survivor.partyId,
        loserPartyId: loser.partyId,
        requestId: 'merge-ordinary-prepare'
      },
      actor
    );
    if (!prepared.ok)
      throw new Error(
        `Expected merge prepare success, got ${prepared.status}: ${prepared.message}`
      );
    expect(prepared.data.plan.counts).toMatchObject({
      names: 2,
      contacts: 3,
      addresses: 3,
      sources: 2,
      tags: 2,
      interactions: 1
    });
    const applyInput = {
      survivorPartyId: survivor.partyId,
      loserPartyId: loser.partyId,
      survivorExpectedVersion: prepared.data.survivor.expectedVersion,
      loserExpectedVersion: prepared.data.loser.expectedVersion,
      planHash: prepared.data.planHash,
      reviewToken: prepared.data.reviewToken,
      requestId: 'merge-ordinary-apply'
    };
    const applied = await service.applyMerge(applyInput, actor);
    expect(applied).toMatchObject({
      ok: true,
      data: { outcome: 'merged', survivorPartyId: survivor.partyId, version: 3 }
    });

    const replay = await service.applyMerge(applyInput, actor);
    expect(replay).toMatchObject({
      ok: true,
      data: {
        outcome: 'unchanged',
        survivorPartyId: survivor.partyId,
        version: 3
      }
    });
    const otherActorReplay = await service.applyMerge(applyInput, {
      ...actor,
      userId: 'staff-merge-other-actor'
    });
    expect(otherActorReplay).toMatchObject({ ok: false, status: 409 });

    const aggregate = await scalar<{
      loser_state: string;
      loser_locale: string | null;
      survivor_names: number;
      loser_names: number;
      survivor_contacts: number;
      loser_contacts: number;
      survivor_addresses: number;
      loser_addresses: number;
      survivor_sources: number;
      loser_sources: number;
      survivor_tags: number;
      loser_tags: number;
      moved_interactions: number;
      provenance_interactions: number;
      redirects: number;
      consumed_reviews: number;
    }>(
      `SELECT
        (SELECT state FROM crm_parties WHERE id = ?) loser_state,
        (SELECT preferred_locale FROM crm_parties WHERE id = ?) loser_locale,
        (SELECT COUNT(*) FROM crm_party_names WHERE party_id = ?) survivor_names,
        (SELECT COUNT(*) FROM crm_party_names WHERE party_id = ?) loser_names,
        (SELECT COUNT(*) FROM crm_contact_points WHERE party_id = ?) survivor_contacts,
        (SELECT COUNT(*) FROM crm_contact_points WHERE party_id = ?) loser_contacts,
        (SELECT COUNT(*) FROM crm_party_addresses WHERE party_id = ?) survivor_addresses,
        (SELECT COUNT(*) FROM crm_party_addresses WHERE party_id = ?) loser_addresses,
        (SELECT COUNT(*) FROM crm_party_sources WHERE party_id = ?) survivor_sources,
        (SELECT COUNT(*) FROM crm_party_sources WHERE party_id = ?) loser_sources,
        (SELECT COUNT(*) FROM crm_party_tags WHERE party_id = ?) survivor_tags,
        (SELECT COUNT(*) FROM crm_party_tags WHERE party_id = ?) loser_tags,
        (SELECT COUNT(*) FROM crm_interactions WHERE party_id = ?) moved_interactions,
        (SELECT COUNT(*) FROM crm_interactions WHERE party_id = ? AND origin_party_id = ?) provenance_interactions,
        (SELECT COUNT(*) FROM crm_party_merge_redirects WHERE loser_party_id = ?) redirects,
        (SELECT COUNT(*) FROM crm_party_merge_reviews WHERE request_id = ? AND consumed_at IS NOT NULL) consumed_reviews`,
      [
        loser.partyId,
        loser.partyId,
        survivor.partyId,
        loser.partyId,
        survivor.partyId,
        loser.partyId,
        survivor.partyId,
        loser.partyId,
        survivor.partyId,
        loser.partyId,
        survivor.partyId,
        loser.partyId,
        survivor.partyId,
        survivor.partyId,
        loser.partyId,
        loser.partyId,
        'merge-ordinary-prepare'
      ]
    );
    expect(aggregate).toEqual({
      loser_state: 'merged',
      loser_locale: null,
      survivor_names: 2,
      loser_names: 0,
      survivor_contacts: 3,
      loser_contacts: 0,
      survivor_addresses: 3,
      loser_addresses: 0,
      survivor_sources: 2,
      loser_sources: 0,
      survivor_tags: 2,
      loser_tags: 0,
      moved_interactions: 1,
      provenance_interactions: 1,
      redirects: 1,
      consumed_reviews: 1
    });
    const phones = await rows<{ value: string }>(
      "SELECT value FROM crm_contact_points WHERE party_id = ? AND kind = 'phone' ORDER BY id",
      [survivor.partyId]
    );
    expect(phones).toEqual([{ value: '+48 600 123 456' }]);
    const sources = await rows<{ source_key: string }>(
      'SELECT source_key FROM crm_party_sources WHERE party_id = ? ORDER BY source_key',
      [survivor.partyId]
    );
    expect(sources.map((row) => row.source_key)).toEqual([
      'merge-ordinary-loser-source-key',
      'merge-ordinary-survivor-source-key'
    ]);

    const resolved = await directory.resolveCanonicalParty({
      partyId: loser.partyId,
      correlationId: 'merge-ordinary-resolution'
    });
    expect(resolved).toEqual({
      ok: true,
      value: {
        status: 'redirected',
        requestedPartyId: loser.partyId,
        canonicalPartyId: survivor.partyId,
        version: 3,
        correlationId: 'merge-ordinary-resolution'
      }
    });
    const loserProjection = await service.read(loser.partyId, actor);
    expect(loserProjection).toMatchObject({
      ok: true,
      data: {
        state: 'merged',
        displayName: 'Merged party',
        names: [],
        contactPoints: [],
        addresses: [],
        sourceCount: 0,
        editable: false,
        canonicalPartyId: survivor.partyId
      }
    });
    expect(JSON.stringify(loserProjection)).not.toContain('Loser');
    expect(JSON.stringify(loserProjection)).not.toContain('loser@example.test');
    expect(JSON.stringify(loserProjection)).not.toContain(
      'merge-ordinary-loser-source-key'
    );

    const mergeAudits = await rows<{
      action: string;
      payload: unknown;
      actor_id: string | null;
      ip_address: string | null;
    }>(
      `SELECT action, payload, actor_id, ip_address
       FROM audit_events
       WHERE entity_type = 'crm_party'
         AND entity_id = ?
         AND action IN ('crm.party.merge.prepare', 'crm.party.merge')
       ORDER BY created_at, id`,
      [survivor.partyId]
    );
    expect(mergeAudits.map((row) => row.action)).toEqual([
      'crm.party.merge.prepare',
      'crm.party.merge'
    ]);
    expect(
      mergeAudits.map((row) => ({
        actor_id: row.actor_id,
        ip_address: row.ip_address
      }))
    ).toEqual([
      { actor_id: actor.userId, ip_address: actor.ipAddress },
      { actor_id: actor.userId, ip_address: actor.ipAddress }
    ]);
    for (const audit of mergeAudits) {
      const serialized = JSON.stringify(audit.payload);
      expect(serialized).not.toContain(prepared.data.reviewToken);
      expect(serialized).not.toContain('Loser');
      expect(serialized).not.toContain('loser@example.test');
      expect(serialized).not.toContain('merge-ordinary-loser-source-key');
    }
    const review = await scalar<{
      token_hash: string;
      consumed_at: Date | null;
    }>(
      'SELECT token_hash, consumed_at FROM crm_party_merge_reviews WHERE request_id = ?',
      ['merge-ordinary-prepare']
    );
    expect(review.token_hash).not.toBe(prepared.data.reviewToken);
    expect(review.consumed_at).toBeTruthy();
  });

  it('preserves inactive relationship history while resolving inbound and outbound uniqueness collisions', async () => {
    const service = adminService({
      idPrefix: 'merge-relationships-admin',
      auditPrefix: 'merge-relationships-audit'
    });
    const actor = {
      userId: 'staff-merge-relationships',
      ipAddress: '198.51.100.81',
      surface: 'admin' as const
    };
    const create = async (prefix: string) => {
      const result = await service.create(
        adminPartyInput(prefix),
        `${prefix}-party`,
        actor
      );
      if (!result.ok)
        throw new Error(
          `Expected relationship fixture party, got ${result.status}: ${result.message}`
        );
      return result.data;
    };

    const inboundSurvivor = await create('merge-inbound-survivor');
    const inboundLoser = await create('merge-inbound-loser');
    const inboundCounterpart = await create('merge-inbound-counterpart');
    await insertRelationship(
      'merge-inbound-existing',
      inboundCounterpart.partyId,
      inboundSurvivor.partyId,
      false
    );
    await insertRelationship(
      'merge-inbound-loser',
      inboundCounterpart.partyId,
      inboundLoser.partyId,
      true
    );

    const outboundSurvivor = await create('merge-outbound-survivor');
    const outboundLoser = await create('merge-outbound-loser');
    const outboundCounterpart = await create('merge-outbound-counterpart');
    await insertRelationship(
      'merge-outbound-existing',
      outboundSurvivor.partyId,
      outboundCounterpart.partyId,
      false
    );
    await insertRelationship(
      'merge-outbound-loser',
      outboundLoser.partyId,
      outboundCounterpart.partyId,
      true
    );

    const merge = async (
      survivorPartyId: string,
      loserPartyId: string,
      requestId: string
    ) => {
      const prepared = await service.prepareMerge(
        { survivorPartyId, loserPartyId, requestId: `${requestId}-prepare` },
        actor
      );
      if (!prepared.ok)
        throw new Error(
          `Expected relationship merge prepare, got ${prepared.status}: ${prepared.message}`
        );
      const applied = await service.applyMerge(
        {
          survivorPartyId,
          loserPartyId,
          survivorExpectedVersion: prepared.data.survivor.expectedVersion,
          loserExpectedVersion: prepared.data.loser.expectedVersion,
          planHash: prepared.data.planHash,
          reviewToken: prepared.data.reviewToken,
          requestId
        },
        actor
      );
      if (!applied.ok)
        throw new Error(
          `Expected relationship merge apply, got ${applied.status}: ${applied.message}`
        );
    };
    await merge(
      inboundSurvivor.partyId,
      inboundLoser.partyId,
      'merge-inbound-apply'
    );
    await merge(
      outboundSurvivor.partyId,
      outboundLoser.partyId,
      'merge-outbound-apply'
    );

    const inboundRows = await rows<{
      id: string;
      source_party_id: string;
      target_party_id: string;
      active: number;
    }>(
      'SELECT id, source_party_id, target_party_id, active FROM crm_party_relationships WHERE id IN (?, ?) ORDER BY id',
      ['merge-inbound-existing', 'merge-inbound-loser']
    );
    expect(inboundRows).toEqual([
      {
        id: 'merge-inbound-existing',
        source_party_id: inboundCounterpart.partyId,
        target_party_id: inboundSurvivor.partyId,
        active: 1
      },
      // The loser row remains an inactive historical edge; only the
      // survivor-side collision row is reactivated.
      {
        id: 'merge-inbound-loser',
        source_party_id: inboundCounterpart.partyId,
        target_party_id: inboundLoser.partyId,
        active: 0
      }
    ]);
    const outboundRows = await rows<{
      id: string;
      source_party_id: string;
      target_party_id: string;
      active: number;
    }>(
      'SELECT id, source_party_id, target_party_id, active FROM crm_party_relationships WHERE id IN (?, ?) ORDER BY id',
      ['merge-outbound-existing', 'merge-outbound-loser']
    );
    expect(outboundRows).toEqual([
      {
        id: 'merge-outbound-existing',
        source_party_id: outboundSurvivor.partyId,
        target_party_id: outboundCounterpart.partyId,
        active: 1
      },
      {
        id: 'merge-outbound-loser',
        source_party_id: outboundLoser.partyId,
        target_party_id: outboundCounterpart.partyId,
        active: 0
      }
    ]);
  });

  it('blocks held merge families, allows inactive history, and rechecks a hold placed after preview', async () => {
    const directory = provider({
      idFactory: prefixFactory('merge-hold-directory'),
      auditPrefix: 'merge-hold-directory-audit'
    });
    const service = adminService({
      idPrefix: 'merge-hold-admin',
      auditPrefix: 'merge-hold-admin-audit'
    });
    const actor = {
      userId: 'staff-merge-hold',
      ipAddress: '198.51.100.84',
      surface: 'admin' as const
    };
    const createPair = async (prefix: string) => ({
      survivor: await upsert(
        directory,
        partyRequest(`${prefix}-survivor`, { addresses: [] })
      ),
      loser: await upsert(
        directory,
        partyRequest(`${prefix}-loser`, { addresses: [] })
      )
    });

    const heldSurvivor = await createPair('merge-hold-survivor');
    await insertLegalHold(heldSurvivor.survivor.partyId, true, 'survivor');
    expect(
      await service.prepareMerge(
        {
          survivorPartyId: heldSurvivor.survivor.partyId,
          loserPartyId: heldSurvivor.loser.partyId,
          requestId: 'merge-hold-survivor-prepare'
        },
        actor
      )
    ).toMatchObject({ ok: false, status: 400 });

    const heldLoser = await createPair('merge-hold-loser');
    await insertLegalHold(heldLoser.loser.partyId, true, 'loser');
    expect(
      await service.prepareMerge(
        {
          survivorPartyId: heldLoser.survivor.partyId,
          loserPartyId: heldLoser.loser.partyId,
          requestId: 'merge-hold-loser-prepare'
        },
        actor
      )
    ).toMatchObject({ ok: false, status: 400 });

    const inactiveHold = await createPair('merge-hold-inactive');
    await insertLegalHold(inactiveHold.survivor.partyId, false, 'inactive');
    const inactivePrepared = await service.prepareMerge(
      {
        survivorPartyId: inactiveHold.survivor.partyId,
        loserPartyId: inactiveHold.loser.partyId,
        requestId: 'merge-hold-inactive-prepare'
      },
      actor
    );
    if (!inactivePrepared.ok)
      throw new Error(
        `Expected inactive hold merge preview, got ${inactivePrepared.status}.`
      );
    await expect(
      service.applyMerge(
        {
          survivorPartyId: inactiveHold.survivor.partyId,
          loserPartyId: inactiveHold.loser.partyId,
          survivorExpectedVersion:
            inactivePrepared.data.survivor.expectedVersion,
          loserExpectedVersion: inactivePrepared.data.loser.expectedVersion,
          planHash: inactivePrepared.data.planHash,
          reviewToken: inactivePrepared.data.reviewToken,
          requestId: 'merge-hold-inactive-apply'
        },
        actor
      )
    ).resolves.toMatchObject({
      ok: true,
      data: {
        outcome: 'merged',
        survivorPartyId: inactiveHold.survivor.partyId
      }
    });

    const legacyHold = await createPair('merge-hold-legacy');
    const predecessorId = 'merge-hold-legacy-predecessor';
    await insertIdentityParty(predecessorId, 'merged', 1);
    await insertIdentityRedirect(
      predecessorId,
      legacyHold.survivor.partyId,
      'merge-hold-legacy'
    );
    await insertLegalHold(predecessorId, true, 'legacy');
    expect(
      await service.prepareMerge(
        {
          survivorPartyId: legacyHold.survivor.partyId,
          loserPartyId: legacyHold.loser.partyId,
          requestId: 'merge-hold-legacy-prepare'
        },
        actor
      )
    ).toMatchObject({ ok: false, status: 400 });

    const race = await createPair('merge-hold-race');
    const racePrepared = await service.prepareMerge(
      {
        survivorPartyId: race.survivor.partyId,
        loserPartyId: race.loser.partyId,
        requestId: 'merge-hold-race-prepare'
      },
      actor
    );
    if (!racePrepared.ok)
      throw new Error(
        `Expected hold-race merge preview, got ${racePrepared.status}.`
      );
    const raceInput = {
      survivorPartyId: race.survivor.partyId,
      loserPartyId: race.loser.partyId,
      survivorExpectedVersion: racePrepared.data.survivor.expectedVersion,
      loserExpectedVersion: racePrepared.data.loser.expectedVersion,
      planHash: racePrepared.data.planHash,
      reviewToken: racePrepared.data.reviewToken,
      requestId: 'merge-hold-race-apply'
    };
    const blocker = await requirePool().getConnection();
    let blockerCommitted = false;
    let applySettled = false;
    try {
      await blocker.beginTransaction();
      await blocker.query(
        'SELECT id FROM crm_parties WHERE id = ? FOR UPDATE',
        [race.survivor.partyId]
      );
      const applyPromise = service.applyMerge(raceInput, actor).finally(() => {
        applySettled = true;
      });
      await waitForInnoDbLockWait('crm_parties', 'from `crm_parties` where');
      expect(applySettled).toBe(false);
      await insertLegalHold(race.survivor.partyId, true, 'race', blocker);
      await blocker.commit();
      blockerCommitted = true;
      await expect(applyPromise).resolves.toMatchObject({
        ok: false,
        status: 409
      });
    } finally {
      if (!blockerCommitted) {
        try {
          await blocker.rollback();
        } catch {
          // The connection may already have been rolled back by the driver.
        }
      }
      blocker.release();
    }
    expect(
      await scalar<{
        survivor_state: string;
        loser_state: string;
        redirects: number;
        consumed_reviews: number;
      }>(
        `SELECT
        (SELECT state FROM crm_parties WHERE id = ?) survivor_state,
        (SELECT state FROM crm_parties WHERE id = ?) loser_state,
        (SELECT COUNT(*) FROM crm_party_merge_redirects WHERE request_id = ?) redirects,
        (SELECT COUNT(*) FROM crm_party_merge_reviews WHERE request_id = ? AND consumed_at IS NOT NULL) consumed_reviews`,
        [
          race.survivor.partyId,
          race.loser.partyId,
          raceInput.requestId,
          'merge-hold-race-prepare'
        ]
      )
    ).toEqual({
      survivor_state: 'active',
      loser_state: 'active',
      redirects: 0,
      consumed_reviews: 0
    });
  });

  it('makes merge preparation idempotent and rejects a stale review before mutation', async () => {
    const directory = provider({
      idFactory: prefixFactory('merge-stale-directory'),
      auditPrefix: 'merge-stale-directory-audit'
    });
    const survivor = await upsert(
      directory,
      partyRequest('merge-stale-survivor', { addresses: [] })
    );
    const loser = await upsert(
      directory,
      partyRequest('merge-stale-loser', { addresses: [] })
    );
    const actor = {
      userId: 'staff-merge-stale',
      ipAddress: '198.51.100.82',
      surface: 'admin' as const
    };
    const service = adminService({
      idPrefix: 'merge-stale-admin',
      auditPrefix: 'merge-stale-admin-audit'
    });
    const input = {
      survivorPartyId: survivor.partyId,
      loserPartyId: loser.partyId,
      requestId: 'merge-stale-prepare'
    };
    const first = await service.prepareMerge(input, actor);
    if (!first.ok)
      throw new Error(
        `Expected stale merge prepare success, got ${first.status}: ${first.message}`
      );
    const duplicate = await service.prepareMerge(input, actor);
    expect(duplicate).toMatchObject({ ok: false, status: 409 });
    const counts = await scalar<{ reviews: number; prepare_audits: number }>(
      `SELECT
        (SELECT COUNT(*) FROM crm_party_merge_reviews WHERE request_id = ?) reviews,
        (SELECT COUNT(*) FROM audit_events WHERE entity_id = ? AND action = 'crm.party.merge.prepare') prepare_audits`,
      ['merge-stale-prepare', survivor.partyId]
    );
    expect(counts).toEqual({ reviews: 1, prepare_audits: 1 });

    await requirePool().query(
      'UPDATE crm_parties SET lock_version = lock_version + 1 WHERE id = ?',
      [survivor.partyId]
    );
    const stale = await service.applyMerge(
      {
        survivorPartyId: survivor.partyId,
        loserPartyId: loser.partyId,
        survivorExpectedVersion: first.data.survivor.expectedVersion,
        loserExpectedVersion: first.data.loser.expectedVersion,
        planHash: first.data.planHash,
        reviewToken: first.data.reviewToken,
        requestId: 'merge-stale-apply'
      },
      actor
    );
    expect(stale).toMatchObject({ ok: false, status: 409 });
    const unchanged = await scalar<{
      survivor_state: string;
      loser_state: string;
      redirects: number;
    }>(
      `SELECT
        (SELECT state FROM crm_parties WHERE id = ?) survivor_state,
        (SELECT state FROM crm_parties WHERE id = ?) loser_state,
        (SELECT COUNT(*) FROM crm_party_merge_redirects WHERE request_id = ?) redirects`,
      [survivor.partyId, loser.partyId, 'merge-stale-apply']
    );
    expect(unchanged).toEqual({
      survivor_state: 'active',
      loser_state: 'active',
      redirects: 0
    });
  });

  it('refuses an aggregate that grows beyond a merge bound after review without consuming the receipt', async () => {
    const directory = provider({
      idFactory: prefixFactory('merge-capacity-directory'),
      auditPrefix: 'merge-capacity-directory-audit'
    });
    const survivor = await upsert(
      directory,
      partyRequest('merge-capacity-survivor', { addresses: [] })
    );
    const loser = await upsert(
      directory,
      partyRequest('merge-capacity-loser', { addresses: [] })
    );
    const actor = {
      userId: 'staff-merge-capacity',
      ipAddress: '198.51.100.83',
      surface: 'admin' as const
    };
    const service = adminService({
      idPrefix: 'merge-capacity-admin',
      auditPrefix: 'merge-capacity-admin-audit'
    });
    const prepared = await service.prepareMerge(
      {
        survivorPartyId: survivor.partyId,
        loserPartyId: loser.partyId,
        requestId: 'merge-capacity-prepare'
      },
      actor
    );
    if (!prepared.ok)
      throw new Error(
        `Expected capacity merge prepare success, got ${prepared.status}: ${prepared.message}`
      );

    // Provider-owned data may arrive after a review without changing the
    // party metadata version. Seven aliases take the reviewed aggregate from
    // two names to nine, one beyond the published directory bound.
    const now = new Date('2026-08-22T12:30:00.000Z');
    for (let index = 0; index < 7; index += 1) {
      await requirePool().query(
        `INSERT INTO crm_party_names
          (id, party_id, purpose, display_name, preferred, sort_order, lock_version, created_at, updated_at)
         VALUES (?, ?, 'alias', ?, 0, ?, 1, ?, ?)`,
        [
          `merge-capacity-alias-${index}`,
          loser.partyId,
          `Capacity alias ${index}`,
          index + 1,
          now,
          now
        ]
      );
    }
    const refused = await service.applyMerge(
      {
        survivorPartyId: survivor.partyId,
        loserPartyId: loser.partyId,
        survivorExpectedVersion: prepared.data.survivor.expectedVersion,
        loserExpectedVersion: prepared.data.loser.expectedVersion,
        planHash: prepared.data.planHash,
        reviewToken: prepared.data.reviewToken,
        requestId: 'merge-capacity-apply'
      },
      actor
    );
    expect(refused).toMatchObject({ ok: false, status: 413 });
    const unchanged = await scalar<{
      survivor_state: string;
      loser_state: string;
      redirects: number;
      consumed_reviews: number;
    }>(
      `SELECT
        (SELECT state FROM crm_parties WHERE id = ?) survivor_state,
        (SELECT state FROM crm_parties WHERE id = ?) loser_state,
        (SELECT COUNT(*) FROM crm_party_merge_redirects WHERE request_id = ?) redirects,
        (SELECT COUNT(*) FROM crm_party_merge_reviews WHERE request_id = ? AND consumed_at IS NOT NULL) consumed_reviews`,
      [
        survivor.partyId,
        loser.partyId,
        'merge-capacity-apply',
        'merge-capacity-prepare'
      ]
    );
    expect(unchanged).toEqual({
      survivor_state: 'active',
      loser_state: 'active',
      redirects: 0,
      consumed_reviews: 0
    });
  });

  it('resolves an active merged family with reverse branches using only topology columns', async () => {
    await insertIdentityParty('identity-family-canonical', 'active', 7);
    await insertIdentityParty('identity-family-loser', 'merged', 2);
    await insertIdentityParty('identity-family-branch-a', 'merged', 2);
    await insertIdentityParty('identity-family-branch-b', 'merged', 2);
    await insertIdentityRedirect(
      'identity-family-loser',
      'identity-family-canonical',
      'family-loser'
    );
    await insertIdentityRedirect(
      'identity-family-branch-a',
      'identity-family-loser',
      'family-branch-a'
    );
    await insertIdentityRedirect(
      'identity-family-branch-b',
      'identity-family-loser',
      'family-branch-b'
    );
    await requirePool().query(
      `INSERT INTO crm_party_names (id, party_id, purpose, display_name)
       VALUES ('identity-family-private-name', 'identity-family-canonical', 'display', 'PII that must not cross the identity port')`
    );

    const result = await identityProvider().resolveIdentityFamily({
      subjectId: 'identity-family-branch-a',
      correlationId: 'identity-family-correlation'
    });
    expect(result).toEqual({
      ok: true,
      value: {
        requestedSubjectId: 'identity-family-branch-a',
        canonicalSubjectId: 'identity-family-canonical',
        memberSubjectIds: [
          'identity-family-branch-a',
          'identity-family-branch-b',
          'identity-family-canonical',
          'identity-family-loser'
        ],
        canonicalState: 'active',
        canonicalVersion: 7,
        familyCommitment: computeCrmIdentityFamilyCommitment({
          canonicalSubjectId: 'identity-family-canonical',
          canonicalState: 'active',
          canonicalVersion: 7,
          memberSubjectIds: [
            'identity-family-branch-a',
            'identity-family-branch-b',
            'identity-family-canonical',
            'identity-family-loser'
          ]
        }),
        correlationId: 'identity-family-correlation'
      }
    });
    expect(JSON.stringify(result)).not.toContain('PII that must not cross');
  });

  it('fails closed for orphan, cycle, and depth-limited topology', async () => {
    await insertIdentityParty('identity-orphan', 'merged');
    await insertIdentityRedirect(
      'identity-orphan',
      'identity-missing-target',
      'orphan',
      true
    );
    await insertIdentityParty('identity-cycle-a', 'merged');
    await insertIdentityParty('identity-cycle-b', 'merged');
    await insertIdentityRedirect(
      'identity-cycle-a',
      'identity-cycle-b',
      'cycle-a'
    );
    await insertIdentityRedirect(
      'identity-cycle-b',
      'identity-cycle-a',
      'cycle-b'
    );
    await insertIdentityParty('identity-depth-a', 'merged');
    await insertIdentityParty('identity-depth-b', 'merged');
    await insertIdentityParty('identity-depth-c', 'active');
    await insertIdentityRedirect(
      'identity-depth-a',
      'identity-depth-b',
      'depth-a'
    );
    await insertIdentityRedirect(
      'identity-depth-b',
      'identity-depth-c',
      'depth-b'
    );

    const resolver = identityProvider();
    await expect(
      resolver.resolveIdentityFamily({
        subjectId: 'identity-orphan',
        correlationId: 'identity-orphan-correlation'
      })
    ).resolves.toEqual({
      ok: false,
      error: {
        code: 'missing-redirect',
        retryable: false,
        correlationId: 'identity-orphan-correlation'
      }
    });
    await expect(
      resolver.resolveIdentityFamily({
        subjectId: 'identity-cycle-a',
        correlationId: 'identity-cycle-correlation'
      })
    ).resolves.toEqual({
      ok: false,
      error: {
        code: 'cycle-detected',
        retryable: false,
        correlationId: 'identity-cycle-correlation'
      }
    });
    await expect(
      resolver.resolveIdentityFamily({
        subjectId: 'identity-depth-a',
        correlationId: 'identity-depth-correlation',
        maxRedirectDepth: 1
      })
    ).resolves.toEqual({
      ok: false,
      error: {
        code: 'limit-exceeded',
        retryable: false,
        correlationId: 'identity-depth-correlation'
      }
    });
  });

  it('rejects a redirect from a non-merged party as a topology conflict', async () => {
    await insertIdentityParty('identity-conflict-canonical', 'active');
    await insertIdentityParty('identity-conflict-active', 'active');
    await insertIdentityRedirect(
      'identity-conflict-active',
      'identity-conflict-canonical',
      'conflict'
    );
    await expect(
      identityProvider().resolveIdentityFamily({
        subjectId: 'identity-conflict-canonical',
        correlationId: 'identity-conflict-correlation'
      })
    ).resolves.toEqual({
      ok: false,
      error: {
        code: 'topology-conflict',
        retryable: true,
        correlationId: 'identity-conflict-correlation'
      }
    });
  });

  it.each(['active', 'restricted', 'anonymized'] as const)(
    'rejects a %s requested party that has an outgoing redirect',
    async (state) => {
      const suffix = `term-${state}`;
      const requestedId = `${suffix}-req`;
      const targetId = `${suffix}-target`;
      await insertIdentityParty(requestedId, state);
      await insertIdentityParty(targetId, 'active');
      await insertIdentityRedirect(requestedId, targetId, suffix);
      await expect(
        identityProvider().resolveIdentityFamily({
          subjectId: requestedId,
          correlationId: `${suffix}-correlation`
        })
      ).resolves.toEqual({
        ok: false,
        error: {
          code: 'topology-conflict',
          retryable: true,
          correlationId: `${suffix}-correlation`
        }
      });
    }
  );

  it('returns a bounded limit result when reverse discovery has more members than requested', async () => {
    await insertIdentityParty('identity-limit-canonical', 'active');
    await insertIdentityParty('identity-limit-a', 'merged');
    await insertIdentityParty('identity-limit-b', 'merged');
    await insertIdentityRedirect(
      'identity-limit-a',
      'identity-limit-canonical',
      'limit-a'
    );
    await insertIdentityRedirect(
      'identity-limit-b',
      'identity-limit-canonical',
      'limit-b'
    );
    await expect(
      identityProvider().resolveIdentityFamily({
        subjectId: 'identity-limit-canonical',
        correlationId: 'identity-limit-correlation',
        maxFamilyMembers: 2
      })
    ).resolves.toEqual({
      ok: false,
      error: {
        code: 'limit-exceeded',
        retryable: false,
        correlationId: 'identity-limit-correlation'
      }
    });
  });

  it('coordinates the real resolver and merge service without returning a partial pre-merge family', async () => {
    const canonicalId = 'identity-real-canonical';
    const ancestorId = 'identity-real-ancestor';
    // Keep both new merge keys after the existing ancestor redirect in their
    // respective unique indexes. This lets the merge's idempotency probe pass
    // the resolver's locked redirect record and reach its party-row lock.
    const loserId = 'identity-z-loser';
    await insertIdentityParty(canonicalId, 'active', 1);
    await insertIdentityParty(ancestorId, 'merged', 1);
    await insertIdentityParty(loserId, 'active', 1);
    await insertIdentityRedirect(ancestorId, canonicalId, 'real-anc');
    // MariaDB's OR-based merge idempotency probe is a table scan on a tiny
    // redirect table. Populate unrelated, valid redirect families so the
    // production-sized index cardinality makes that probe use its two unique
    // indexes; otherwise the redirect blocker would stop the merge before it
    // reaches the party lock that this interleaving is intended to exercise.
    for (let index = 0; index < 64; index += 1) {
      const suffix = index.toString().padStart(2, '0');
      const decoyTarget = `identity-race-decoy-target-${suffix}`;
      const decoyLoser = `identity-race-decoy-loser-${suffix}`;
      await insertIdentityParty(decoyTarget, 'active', 1);
      await insertIdentityParty(decoyLoser, 'merged', 1);
      await insertIdentityRedirect(
        decoyLoser,
        decoyTarget,
        `race-decoy-${suffix}`
      );
    }
    await requirePool().query('ANALYZE TABLE crm_party_merge_redirects');

    const actor = {
      userId: 'staff-identity-real-race',
      ipAddress: '198.51.100.91',
      surface: 'admin' as const
    };
    const service = adminService({
      idPrefix: 'identity-real-merge-admin',
      auditPrefix: 'identity-real-merge-audit'
    });
    const prepared = await service.prepareMerge(
      {
        survivorPartyId: canonicalId,
        loserPartyId: loserId,
        requestId: 'identity-z-merge-prepare'
      },
      actor
    );
    if (!prepared.ok)
      throw new Error(
        `Expected identity race merge prepare, got ${prepared.status}.`
      );
    const applyInput = {
      survivorPartyId: canonicalId,
      loserPartyId: loserId,
      survivorExpectedVersion: prepared.data.survivor.expectedVersion,
      loserExpectedVersion: prepared.data.loser.expectedVersion,
      planHash: prepared.data.planHash,
      reviewToken: prepared.data.reviewToken,
      requestId: 'identity-z-merge-apply'
    };
    const blocker = await requirePool().getConnection();
    let blockerCommitted = false;
    let resolverSettled = false;
    let mergeSettled = false;
    let before:
      | Awaited<
          ReturnType<DataSubjectIdentityResolver['resolveIdentityFamily']>
        >
      | undefined;
    try {
      await blocker.beginTransaction();
      await blocker.query(
        'SELECT id FROM crm_party_merge_redirects WHERE loser_party_id = ? FOR UPDATE',
        [ancestorId]
      );
      const resolverPromise = identityProvider()
        .resolveIdentityFamily({
          subjectId: canonicalId,
          correlationId: 'identity-real-before-correlation'
        })
        .finally(() => {
          resolverSettled = true;
        });
      // This wait proves that the resolver completed its non-locking snapshot
      // and acquired the family party rows before it reached the held redirect.
      await waitForInnoDbLockWait(
        'crm_party_merge_redirects',
        'order by `crm_party_merge_redirects`.`loser_party_id` asc for update'
      );
      expect(resolverSettled).toBe(false);

      const mergePromise = service.applyMerge(applyInput, actor).finally(() => {
        mergeSettled = true;
      });
      // The merge must now be in a real row-lock wait on the resolver-held
      // canonical party, not merely have started its transaction.
      await waitForInnoDbLockWait('crm_parties', 'from `crm_parties` where');
      expect(resolverSettled).toBe(false);
      expect(mergeSettled).toBe(false);

      await blocker.commit();
      blockerCommitted = true;
      before = await resolverPromise;
      expect(before).toMatchObject({
        ok: true,
        value: {
          requestedSubjectId: canonicalId,
          canonicalSubjectId: canonicalId,
          memberSubjectIds: [ancestorId, canonicalId]
        }
      });
      await expect(mergePromise).resolves.toMatchObject({
        ok: true,
        data: { outcome: 'merged', survivorPartyId: canonicalId }
      });
    } finally {
      if (!blockerCommitted) {
        try {
          await blocker.rollback();
        } catch {
          // The transaction may already have been rolled back by the driver.
        }
      }
      blocker.release();
    }

    const after = await identityProvider().resolveIdentityFamily({
      subjectId: ancestorId,
      correlationId: 'identity-real-after-correlation'
    });
    expect(after).toMatchObject({
      ok: true,
      value: {
        requestedSubjectId: ancestorId,
        canonicalSubjectId: canonicalId,
        memberSubjectIds: [ancestorId, canonicalId, loserId]
      }
    });
    // The merge changes both the member set and canonical lock version; the
    // commitment therefore cannot remain the pre-merge value.
    const beforeCommitment = computeCrmIdentityFamilyCommitment({
      canonicalSubjectId: canonicalId,
      canonicalState: 'active',
      canonicalVersion: 1,
      memberSubjectIds: [ancestorId, canonicalId]
    });
    if (!before || !before.ok || !after.ok)
      throw new Error('Expected commitment-bearing identity results.');
    expect(after.value.familyCommitment).not.toBe(beforeCommitment);
  });

  it('returns topology-conflict when a merge commits after the initial read but before resolver locks', async () => {
    const canonicalId = 'identity-commit-race-canonical';
    const loserId = 'identity-commit-race-loser';
    await insertIdentityParty(canonicalId, 'active', 1);
    const blocker = await requirePool().getConnection();
    let committed = false;
    try {
      await blocker.beginTransaction();
      await blocker.query(
        'SELECT id FROM crm_parties WHERE id = ? FOR UPDATE',
        [canonicalId]
      );
      const resolverPromise = identityProvider().resolveIdentityFamily({
        subjectId: canonicalId,
        correlationId: 'identity-commit-race-correlation'
      });
      // The party wait is the barrier: the initial consistent read has
      // happened, while the resolver cannot yet acquire its first party lock.
      await waitForInnoDbLockWait(
        'crm_parties',
        'from `crm_parties` where `crm_parties`.`id` in'
      );
      await blocker.query(
        "INSERT INTO crm_parties (id, kind, state, lock_version) VALUES (?, 'person', 'merged', 1)",
        [loserId]
      );
      await insertIdentityRedirectOnConnection(
        blocker,
        loserId,
        canonicalId,
        'commit-race'
      );
      await blocker.commit();
      committed = true;
      await expect(resolverPromise).resolves.toEqual({
        ok: false,
        error: {
          code: 'topology-conflict',
          retryable: true,
          correlationId: 'identity-commit-race-correlation'
        }
      });
    } finally {
      if (!committed) {
        try {
          await blocker.rollback();
        } catch {
          // The transaction may already have been rolled back by the driver.
        }
      }
      blocker.release();
    }
  });
});
