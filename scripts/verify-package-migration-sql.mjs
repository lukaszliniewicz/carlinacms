import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConnection } from 'mysql2/promise';
import { parseDisposableDatabaseUrl } from './verification/disposable-database.mjs';

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);
const migrationRoot = path.join(
  repositoryRoot,
  'packages',
  'cms-sveltekit',
  'migrations'
);
const newsMigrationRoot = path.join(
  repositoryRoot,
  'packages',
  'modules',
  'news',
  'migrations'
);
const documentationMigrationRoot = path.join(
  repositoryRoot,
  'packages',
  'modules',
  'documentation',
  'migrations'
);
const crmMigrationRoot = path.join(
  repositoryRoot,
  'packages',
  'modules',
  'crm',
  'migrations'
);
const consentMigrationRoot = path.join(
  repositoryRoot,
  'packages',
  'modules',
  'consent',
  'migrations'
);
const peopleMigrationRoot = path.join(
  repositoryRoot,
  'packages',
  'modules',
  'people',
  'migrations'
);
const referenceMigrationRoot = path.join(
  repositoryRoot,
  'apps',
  'reference-site',
  'drizzle'
);
const target = parseDisposableDatabaseUrl(
  process.env.MIGRATION_TEST_DATABASE_URL,
  'MIGRATION_TEST_DATABASE_URL'
);
const database = target.databaseName;

const migration = async (file) =>
  readFile(path.join(migrationRoot, file), 'utf8');
const newsMigration = async (file) =>
  readFile(path.join(newsMigrationRoot, file), 'utf8');
const documentationMigration = async (file) =>
  readFile(path.join(documentationMigrationRoot, file), 'utf8');
const crmMigration = async (file) =>
  readFile(path.join(crmMigrationRoot, file), 'utf8');
const consentMigration = async (file) =>
  readFile(path.join(consentMigrationRoot, file), 'utf8');

const peopleMigration = async (file) =>
  readFile(path.join(peopleMigrationRoot, file), 'utf8');

const referenceCollectionsMigration = async () => {
  const candidates = (await readdir(referenceMigrationRoot)).filter((file) =>
    /^0009_[^/]+\.sql$/u.test(file)
  );
  if (candidates.length !== 1) {
    throw new Error(
      `Expected exactly one generated reference-site collections migration, found ${candidates.length}.`
    );
  }
  return (
    await readFile(path.join(referenceMigrationRoot, candidates[0]), 'utf8')
  ).replaceAll('--> statement-breakpoint', '');
};

const referenceScheduleMigration = async () => {
  const candidates = (await readdir(referenceMigrationRoot)).filter((file) =>
    /^0010_[^/]+\.sql$/u.test(file)
  );
  if (candidates.length !== 1) {
    throw new Error(
      `Expected exactly one generated reference-site schedule and heartbeat migration, found ${candidates.length}.`
    );
  }
  return (
    await readFile(path.join(referenceMigrationRoot, candidates[0]), 'utf8')
  ).replaceAll('--> statement-breakpoint', '');
};

const referenceNewsDropMigration = async () => {
  const candidates = (await readdir(referenceMigrationRoot)).filter((file) =>
    /^0012_[^/]+\.sql$/u.test(file)
  );
  if (candidates.length !== 1) {
    throw new Error(
      `Expected exactly one generated reference-site legacy News column migration, found ${candidates.length}.`
    );
  }
  return (
    await readFile(path.join(referenceMigrationRoot, candidates[0]), 'utf8')
  ).replaceAll('--> statement-breakpoint', '');
};

const files = {
  newsConfiguration: {
    preflight: await newsMigration('0002-news-configuration.preflight.sql'),
    apply: await newsMigration('0002-news-configuration.sql'),
    postflight: await newsMigration('0002-news-configuration.postflight.sql'),
    rollback: await newsMigration('0002-news-configuration.rollback.sql'),
    postRollback: await newsMigration(
      '0002-news-configuration.post-rollback.sql'
    )
  },
  newsConfigurationResync: {
    preflight: await newsMigration(
      '0003-news-configuration-resync.preflight.sql'
    ),
    apply: await newsMigration('0003-news-configuration-resync.sql'),
    postflight: await newsMigration(
      '0003-news-configuration-resync.postflight.sql'
    ),
    rollback: await newsMigration(
      '0003-news-configuration-resync.rollback.sql'
    ),
    postRollback: await newsMigration(
      '0003-news-configuration-resync.post-rollback.sql'
    )
  },
  people: {
    preflight: await peopleMigration(
      '0001-team-locale-order-index.preflight.sql'
    ),
    apply: await peopleMigration('0001-team-locale-order-index.sql'),
    postflight: await peopleMigration(
      '0001-team-locale-order-index.postflight.sql'
    ),
    rollback: await peopleMigration(
      '0001-team-locale-order-index.rollback.sql'
    ),
    postRollback: await peopleMigration(
      '0001-team-locale-order-index.post-rollback.sql'
    )
  },
  structured: {
    preflight: await migration('0001-structured-content.preflight.sql'),
    apply: await migration('0001-structured-content.sql'),
    postflight: await migration('0001-structured-content.postflight.sql'),
    rollback: await migration('0001-structured-content.rollback.sql'),
    postRollback: await migration('0001-structured-content.post-rollback.sql')
  },
  presentation: {
    preflight: await migration('0002-site-presentation.preflight.sql'),
    apply: await migration('0002-site-presentation.sql'),
    postflight: await migration('0002-site-presentation.postflight.sql'),
    rollback: await migration('0002-site-presentation.rollback.sql'),
    postRollback: await migration('0002-site-presentation.post-rollback.sql')
  },
  newsAuthors: {
    preflight: await newsMigration('0001-author-profiles.preflight.sql'),
    apply: await newsMigration('0001-author-profiles.sql'),
    postflight: await newsMigration('0001-author-profiles.postflight.sql'),
    rollback: await newsMigration('0001-author-profiles.rollback.sql'),
    postRollback: await newsMigration('0001-author-profiles.post-rollback.sql')
  },
  documentation: {
    preflight: await documentationMigration(
      '0001-documentation-foundation.preflight.sql'
    ),
    apply: await documentationMigration('0001-documentation-foundation.sql'),
    postflight: await documentationMigration(
      '0001-documentation-foundation.postflight.sql'
    ),
    rollback: await documentationMigration(
      '0001-documentation-foundation.rollback.sql'
    ),
    postRollback: await documentationMigration(
      '0001-documentation-foundation.post-rollback.sql'
    )
  },
  crm: {
    preflight: await crmMigration(
      '0001-private-directory-foundation.preflight.sql'
    ),
    apply: await crmMigration('0001-private-directory-foundation.sql'),
    postflight: await crmMigration(
      '0001-private-directory-foundation.postflight.sql'
    ),
    rollback: await crmMigration(
      '0001-private-directory-foundation.rollback.sql'
    ),
    postRollback: await crmMigration(
      '0001-private-directory-foundation.post-rollback.sql'
    )
  },
  crmTimeline: {
    preflight: await crmMigration('0002-interaction-request-id.preflight.sql'),
    apply: await crmMigration('0002-interaction-request-id.sql'),
    postflight: await crmMigration(
      '0002-interaction-request-id.postflight.sql'
    ),
    rollback: await crmMigration('0002-interaction-request-id.rollback.sql'),
    postRollback: await crmMigration(
      '0002-interaction-request-id.post-rollback.sql'
    )
  },
  crmMerge: {
    preflight: await crmMigration('0003-party-merge-redirects.preflight.sql'),
    apply: await crmMigration('0003-party-merge-redirects.sql'),
    postflight: await crmMigration('0003-party-merge-redirects.postflight.sql'),
    rollback: await crmMigration('0003-party-merge-redirects.rollback.sql'),
    postRollback: await crmMigration(
      '0003-party-merge-redirects.post-rollback.sql'
    )
  },
  crmPrivacy: {
    preflight: await crmMigration(
      '0004-privacy-lifecycle-foundation.preflight.sql'
    ),
    apply: await crmMigration('0004-privacy-lifecycle-foundation.sql'),
    postflight: await crmMigration(
      '0004-privacy-lifecycle-foundation.postflight.sql'
    ),
    rollback: await crmMigration(
      '0004-privacy-lifecycle-foundation.rollback.sql'
    ),
    postRollback: await crmMigration(
      '0004-privacy-lifecycle-foundation.post-rollback.sql'
    )
  },
  crmPrivacyV2: {
    preflight: await crmMigration(
      '0005-privacy-family-commitment.preflight.sql'
    ),
    apply: await crmMigration('0005-privacy-family-commitment.sql'),
    postflight: await crmMigration(
      '0005-privacy-family-commitment.postflight.sql'
    ),
    rollback: await crmMigration('0005-privacy-family-commitment.rollback.sql'),
    postRollback: await crmMigration(
      '0005-privacy-family-commitment.post-rollback.sql'
    )
  },
  crmPrivacyReviews: {
    preflight: await crmMigration(
      '0006-privacy-operation-reviews.preflight.sql'
    ),
    apply: await crmMigration('0006-privacy-operation-reviews.sql'),
    postflight: await crmMigration(
      '0006-privacy-operation-reviews.postflight.sql'
    ),
    rollback: await crmMigration('0006-privacy-operation-reviews.rollback.sql'),
    postRollback: await crmMigration(
      '0006-privacy-operation-reviews.post-rollback.sql'
    )
  },
  crmPrivacyAdoption: {
    postflight: await crmMigration(
      '0006-privacy-operation-reviews.adoption-postflight.sql'
    )
  },
  consent: {
    preflight: await consentMigration(
      '0001-consent-evidence-foundation.preflight.sql'
    ),
    apply: await consentMigration('0001-consent-evidence-foundation.sql'),
    postflight: await consentMigration(
      '0001-consent-evidence-foundation.postflight.sql'
    ),
    adoptionPostflight: await consentMigration(
      '0001-consent-evidence-foundation.adoption-postflight.sql'
    ),
    rollback: await consentMigration(
      '0001-consent-evidence-foundation.rollback.sql'
    ),
    postRollback: await consentMigration(
      '0001-consent-evidence-foundation.post-rollback.sql'
    )
  },
  durable: {
    preflight: await migration('0004-durable-integration-work.preflight.sql'),
    apply: await migration('0004-durable-integration-work.sql'),
    postflight: await migration('0004-durable-integration-work.postflight.sql'),
    rollback: await migration('0004-durable-integration-work.rollback.sql'),
    postRollback: await migration(
      '0004-durable-integration-work.post-rollback.sql'
    )
  },
  collections: {
    preflight: await migration('0008-collections.preflight.sql'),
    apply: await migration('0008-collections.sql'),
    postflight: await migration('0008-collections.postflight.sql'),
    rollback: await migration('0008-collections.rollback.sql'),
    postRollback: await migration('0008-collections.post-rollback.sql'),
    referenceSite: await referenceCollectionsMigration()
  },
  schedule: {
    preflight: await migration(
      '0009-schedule-version-and-worker-heartbeats.preflight.sql'
    ),
    apply: await migration('0009-schedule-version-and-worker-heartbeats.sql'),
    postflight: await migration(
      '0009-schedule-version-and-worker-heartbeats.postflight.sql'
    ),
    rollback: await migration(
      '0009-schedule-version-and-worker-heartbeats.rollback.sql'
    ),
    postRollback: await migration(
      '0009-schedule-version-and-worker-heartbeats.post-rollback.sql'
    ),
    referenceSite: await referenceScheduleMigration()
  },
  legacyNewsColumns: {
    preflight: await migration('0010-drop-legacy-news-columns.preflight.sql'),
    apply: await migration('0010-drop-legacy-news-columns.sql'),
    postflight: await migration('0010-drop-legacy-news-columns.postflight.sql'),
    rollback: await migration('0010-drop-legacy-news-columns.rollback.sql'),
    postRollback: await migration(
      '0010-drop-legacy-news-columns.post-rollback.sql'
    ),
    referenceSite: await referenceNewsDropMigration()
  }
};

const connection = await createConnection({
  host: target.host,
  port: target.port,
  user: target.username,
  password: target.password,
  database,
  multipleStatements: true
});

async function check(sql, expected, label) {
  const [rows] = await connection.query(sql);
  // Guarded migration preflights may use SET/PREPARE/EXECUTE statements to
  // probe an optional table without dereferencing a missing object. mysql2
  // returns one result per statement, so select the final row carrying the
  // contract's `ok` field while retaining the single-SELECT behavior used by
  // the older artifacts.
  const rowSets = Array.isArray(rows)
    ? rows.flatMap((candidate) =>
        Array.isArray(candidate) ? candidate : [candidate]
      )
    : rows;
  const row = Array.isArray(rowSets)
    ? [...rowSets]
        .reverse()
        .find(
          (candidate) =>
            candidate && typeof candidate === 'object' && 'ok' in candidate
        )
    : undefined;
  if (!row || Number(row.ok) !== expected) {
    throw new Error(
      `${label} returned ${JSON.stringify(row)}; expected ok=${expected}.`
    );
  }
  return String(row.message ?? '');
}

async function clearFixture() {
  await connection.query(`
    SET FOREIGN_KEY_CHECKS = 0;
    DROP TABLE IF EXISTS site_collection_links;
    DROP TABLE IF EXISTS team_members;
    DROP TABLE IF EXISTS consent_shadow;
    DROP TABLE IF EXISTS consent_legal_hold_states;
    DROP TABLE IF EXISTS consent_privacy_action_blockers;
    DROP TABLE IF EXISTS consent_purpose_events;
    DROP TABLE IF EXISTS consent_document_receipts;
    DROP TABLE IF EXISTS consent_privacy_actions;
    DROP TABLE IF EXISTS consent_subjects;
    DROP TABLE IF EXISTS consent_purposes;
    DROP TABLE IF EXISTS consent_document_localizations;
    DROP TABLE IF EXISTS consent_document_versions;
    DROP TABLE IF EXISTS consent_documents;
    DROP TABLE IF EXISTS crm_party_privacy_operation_reviews;
    DROP TABLE IF EXISTS crm_party_privacy_operation_reviews__0006_rollback_retired;
    DROP TABLE IF EXISTS crm_party_privacy_export_reviews__0006_retired;
    DROP TABLE IF EXISTS crm_party_privacy_export_reviews;
    DROP TABLE IF EXISTS crm_party_legal_hold_state;
    DROP TABLE IF EXISTS crm_party_privacy_action_fields;
    DROP TABLE IF EXISTS crm_party_privacy_action_blockers;
    DROP TABLE IF EXISTS crm_party_privacy_actions;
    DROP TABLE IF EXISTS site_seo_settings;
    DROP TABLE IF EXISTS site_theme_settings;
    DROP TABLE IF EXISTS site_brand_profiles;
    DROP TABLE IF EXISTS documentation_entries;
    DROP TABLE IF EXISTS documentation_configuration;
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
    DROP TABLE IF EXISTS news_configuration;
    DROP TABLE IF EXISTS site_configuration;
    DROP TABLE IF EXISTS news_author_localizations;
    DROP TABLE IF EXISTS news_authors;
    DROP TABLE IF EXISTS content_entries;
    DROP TABLE IF EXISTS collection_publications;
    DROP TABLE IF EXISTS collection_records;
    DROP TABLE IF EXISTS worker_heartbeats;
    DROP TABLE IF EXISTS page_publication_schedules;
    DROP TABLE IF EXISTS site_locales;
    DROP TABLE IF EXISTS media_usages;
    DROP TABLE IF EXISTS media_assets;
    DROP TABLE IF EXISTS durable_outbox_jobs;
    DROP TABLE IF EXISTS durable_inbox_receipts;
    DROP TABLE IF EXISTS user;
    DROP TABLE IF EXISTS pages;
    DROP TABLE IF EXISTS page_groups;
    SET FOREIGN_KEY_CHECKS = 1;
  `);
}

async function createSchedulePrerequisites() {
  await connection.query(`
    CREATE TABLE page_publication_schedules (
      id VARCHAR(36) NOT NULL PRIMARY KEY,
      page_id VARCHAR(36) NULL,
      page_group_id VARCHAR(36) NULL,
      snapshot JSON NULL,
      publish_at DATETIME NULL,
      scheduled_by VARCHAR(36) NULL,
      claimed_at DATETIME NULL,
      claimed_by VARCHAR(80) NULL,
      completed_at DATETIME NULL,
      cancelled_at DATETIME NULL,
      error TEXT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB
  `);
}

async function createCollectionsPrerequisites() {
  await connection.query(`
    CREATE TABLE site_locales (
      code VARCHAR(35) NOT NULL PRIMARY KEY
    ) ENGINE=InnoDB;
    INSERT INTO site_locales (code) VALUES ('en');
    CREATE TABLE media_usages (
      id VARCHAR(36) NOT NULL PRIMARY KEY,
      media_id VARCHAR(36) NOT NULL,
      owner_type VARCHAR(40) NOT NULL,
      owner_id VARCHAR(36) NOT NULL,
      field VARCHAR(80) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB;
  `);
}

async function expectCollectionsRollbackRefused(label) {
  try {
    await connection.query(files.collections.rollback);
  } catch (error) {
    const message = String(error?.message ?? error);
    if (!/sveltekit_0008_rollback_guard/iu.test(message)) {
      throw new Error(
        `${label} failed without the guarded rollback check: ${message}`,
        { cause: error }
      );
    }
    await connection.query(
      'DROP TEMPORARY TABLE IF EXISTS sveltekit_0008_rollback_guard'
    );
    return;
  }
  throw new Error(`${label} unexpectedly succeeded.`);
}

async function expectNewsRollbackRefused(label) {
  try {
    await connection.query(files.newsConfiguration.rollback);
  } catch (error) {
    const message = String(error?.message ?? error);
    if (!/news_0002_rollback_would_lose_news_settings/iu.test(message)) {
      throw new Error(
        `${label} failed without the guarded rollback check: ${message}`,
        { cause: error }
      );
    }
    await connection.query(
      'DROP TEMPORARY TABLE IF EXISTS news_0002_rollback_guard'
    );
    return;
  }
  throw new Error(`${label} unexpectedly succeeded.`);
}

async function assertCollectionsTablesPresent(label, expected) {
  const [tables] = await connection.query(`
    SELECT table_name
      FROM information_schema.tables
     WHERE table_schema = DATABASE()
       AND table_name IN ('collection_records', 'collection_publications')
  `);
  if (!Array.isArray(tables) || tables.length !== 2) {
    throw new Error(`${label} did not leave both collection tables present.`);
  }
  for (const [tableName, expectedCount] of expected) {
    const [rows] = await connection.query(
      `SELECT COUNT(*) AS count FROM ${tableName}`
    );
    if (!Array.isArray(rows) || Number(rows[0]?.count) !== expectedCount) {
      throw new Error(
        `${label} changed ${tableName}: expected ${expectedCount} rows, found ${JSON.stringify(rows)}.`
      );
    }
  }
}

const adoptedPresentationShape = `
  CREATE TABLE site_brand_profiles (
    id VARCHAR(32) NOT NULL PRIMARY KEY,
    payload JSON NOT NULL,
    lock_version INT NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE site_theme_settings (
    id VARCHAR(32) NOT NULL PRIMARY KEY,
    payload JSON NOT NULL,
    lock_version INT NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE site_seo_settings (
    id VARCHAR(32) NOT NULL PRIMARY KEY,
    payload JSON NOT NULL,
    lock_version INT NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`;

const newsVersionOneShape = `
  CREATE TABLE user (
    id VARCHAR(36) NOT NULL PRIMARY KEY,
    name VARCHAR(255) NOT NULL
  );
  CREATE TABLE media_assets (
    id VARCHAR(36) NOT NULL PRIMARY KEY,
    mime_type VARCHAR(120) NOT NULL
  );
  CREATE TABLE site_locales (
    code VARCHAR(35) NOT NULL PRIMARY KEY
  );
  CREATE TABLE content_entries (
    page_group_id VARCHAR(36) NOT NULL PRIMARY KEY,
    author_name VARCHAR(180) NULL
  );
`;

// The site-owned configuration row as the deployments created it: the legacy
// News columns sit beside the core settings.
const legacySiteConfigurationShape = `
  CREATE TABLE site_configuration (
    id VARCHAR(32) NOT NULL PRIMARY KEY,
    primary_locale VARCHAR(35) NOT NULL DEFAULT 'en',
    news_enabled TINYINT(1) NOT NULL DEFAULT 1,
    news_slug VARCHAR(180) NOT NULL DEFAULT 'news',
    translation_review_policy VARCHAR(16) NOT NULL DEFAULT 'advisory',
    lock_version INT NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`;

// A site history that never had the legacy News columns, or a later train
// after they were dropped.
const droppedLegacySiteConfigurationShape = `
  CREATE TABLE site_configuration (
    id VARCHAR(32) NOT NULL PRIMARY KEY,
    primary_locale VARCHAR(35) NOT NULL DEFAULT 'en'
  );
`;

const adoptedDurableShape = `
  CREATE TABLE durable_inbox_receipts (
    id VARCHAR(36) NOT NULL PRIMARY KEY,
    source VARCHAR(120) NOT NULL,
    external_event_id VARCHAR(191) NOT NULL,
    event_type VARCHAR(160) NOT NULL,
    payload JSON NULL,
    payload_classification VARCHAR(48) NOT NULL,
    payload_hash VARCHAR(64) NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'accepted',
    accepted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    processed_at DATETIME NULL,
    rejected_at DATETIME NULL,
    retention_expires_at DATETIME NOT NULL,
    payload_redacted_at DATETIME NULL,
    last_error_code VARCHAR(80) NULL,
    last_error_diagnostic VARCHAR(500) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY durable_inbox_source_event_unique (source, external_event_id),
    KEY durable_inbox_status_retention_idx (status, retention_expires_at),
    KEY durable_inbox_retention_idx (retention_expires_at, payload_redacted_at),
    KEY durable_inbox_health_idx (status, accepted_at)
  ) ENGINE=InnoDB;
  CREATE TABLE durable_outbox_jobs (
    id VARCHAR(36) NOT NULL PRIMARY KEY,
    owner VARCHAR(120) NOT NULL,
    topic VARCHAR(160) NOT NULL,
    payload JSON NULL,
    payload_classification VARCHAR(48) NOT NULL,
    payload_hash VARCHAR(64) NOT NULL,
    deduplication_key VARCHAR(191) NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'queued',
    attempts INT NOT NULL DEFAULT 0,
    max_attempts INT NOT NULL DEFAULT 8,
    available_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    retention_expires_at DATETIME NOT NULL,
    payload_redacted_at DATETIME NULL,
    lease_owner VARCHAR(120) NULL,
    lease_token VARCHAR(36) NULL,
    lease_expires_at DATETIME NULL,
    completed_at DATETIME NULL,
    dead_lettered_at DATETIME NULL,
    last_error_code VARCHAR(80) NULL,
    last_error_diagnostic VARCHAR(500) NULL,
    correlation_id VARCHAR(120) NULL,
    inbox_receipt_id VARCHAR(36) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY durable_outbox_owner_dedupe_unique (owner, deduplication_key),
    KEY durable_outbox_claim_idx (status, available_at, created_at, id),
    KEY durable_outbox_recovery_idx (status, lease_expires_at, attempts),
    KEY durable_outbox_retention_idx (retention_expires_at, payload_redacted_at),
    KEY durable_outbox_health_idx (status, created_at),
    KEY durable_outbox_inbox_idx (inbox_receipt_id)
  ) ENGINE=InnoDB;
`;

// Deliberately independent, site-history shape. Keep this separately authored
// from package SQL: adoption must prove compatibility rather than replay the
// package migration that the installation may never have recorded.
const adoptedCrmDirectoryShape = `
  CREATE TABLE crm_parties (
    id VARCHAR(36) NOT NULL, kind VARCHAR(16) NOT NULL,
    state VARCHAR(16) NOT NULL DEFAULT 'active', preferred_locale VARCHAR(35) NULL,
    lock_version INT NOT NULL DEFAULT 1, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id), INDEX crm_parties_kind_state_idx (kind, state),
    INDEX crm_parties_locale_idx (preferred_locale),
    CONSTRAINT crm_parties_kind_ck CHECK (kind IN ('person', 'organization')),
    CONSTRAINT crm_parties_state_ck CHECK (state IN ('active', 'restricted', 'anonymized')),
    CONSTRAINT crm_parties_locale_fk FOREIGN KEY (preferred_locale) REFERENCES site_locales(code) ON DELETE SET NULL ON UPDATE RESTRICT
  ) ENGINE=InnoDB;
  CREATE TABLE crm_party_names (
    id VARCHAR(36) NOT NULL, party_id VARCHAR(36) NOT NULL, purpose VARCHAR(16) NOT NULL,
    given_name VARCHAR(120) NULL, family_name VARCHAR(120) NULL, organization_name VARCHAR(180) NULL,
    display_name VARCHAR(240) NULL, locale VARCHAR(35) NULL, preferred BOOLEAN NOT NULL DEFAULT FALSE,
    sort_order INT NOT NULL DEFAULT 0, lock_version INT NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id), INDEX crm_party_names_party_order_idx (party_id, preferred, sort_order, id), INDEX crm_party_names_locale_idx (locale),
    CONSTRAINT crm_party_names_purpose_ck CHECK (purpose IN ('display', 'legal', 'alias')),
    CONSTRAINT crm_party_names_nonblank_ck CHECK (COALESCE(NULLIF(TRIM(given_name), ''), NULLIF(TRIM(family_name), ''), NULLIF(TRIM(organization_name), ''), NULLIF(TRIM(display_name), '')) IS NOT NULL),
    CONSTRAINT crm_party_names_party_fk FOREIGN KEY (party_id) REFERENCES crm_parties(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT crm_party_names_locale_fk FOREIGN KEY (locale) REFERENCES site_locales(code) ON DELETE SET NULL ON UPDATE RESTRICT
  ) ENGINE=InnoDB;
  CREATE TABLE crm_contact_points (
    id VARCHAR(36) NOT NULL, party_id VARCHAR(36) NOT NULL, kind VARCHAR(16) NOT NULL,
    value VARCHAR(500) NOT NULL, label VARCHAR(120) NULL,
    lookup_key VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    preferred BOOLEAN NOT NULL DEFAULT FALSE, verified_at DATETIME NULL, lock_version INT NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id), UNIQUE KEY crm_contact_party_kind_lookup_unique (party_id, kind, lookup_key),
    KEY crm_contact_kind_lookup_idx (kind, lookup_key), KEY crm_contact_party_preferred_idx (party_id, preferred),
    CONSTRAINT crm_contact_points_kind_ck CHECK (kind IN ('email', 'phone')),
    CONSTRAINT crm_contact_value_nonblank_ck CHECK (CHAR_LENGTH(TRIM(value)) > 0),
    CONSTRAINT crm_contact_lookup_nonblank_ck CHECK (CHAR_LENGTH(TRIM(lookup_key)) > 0),
    CONSTRAINT crm_contact_points_party_fk FOREIGN KEY (party_id) REFERENCES crm_parties(id) ON DELETE CASCADE ON UPDATE RESTRICT
  ) ENGINE=InnoDB;
  CREATE TABLE crm_addresses (
    id VARCHAR(36) NOT NULL, line1 VARCHAR(255) NOT NULL, line2 VARCHAR(255) NULL,
    locality VARCHAR(120) NULL, region VARCHAR(120) NULL, postal_code VARCHAR(32) NULL,
    country_code VARCHAR(2) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, lookup_key VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
    lock_version INT NOT NULL DEFAULT 1, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (id),
    KEY crm_addresses_country_postal_idx (country_code, postal_code), KEY crm_addresses_lookup_idx (lookup_key),
    CONSTRAINT crm_addresses_line1_nonblank_ck CHECK (CHAR_LENGTH(TRIM(line1)) > 0),
    CONSTRAINT crm_addresses_country_code_ck CHECK (country_code REGEXP '^[A-Z]{2}$')
  ) ENGINE=InnoDB;
  CREATE TABLE crm_party_addresses (
    id VARCHAR(36) NOT NULL, party_id VARCHAR(36) NOT NULL, address_id VARCHAR(36) NOT NULL,
    role VARCHAR(16) NOT NULL, label VARCHAR(120) NULL, preferred BOOLEAN NOT NULL DEFAULT FALSE,
    sort_order INT NOT NULL DEFAULT 0, lock_version INT NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id), UNIQUE KEY crm_party_address_role_unique (party_id, address_id, role),
    KEY crm_party_addresses_party_order_idx (party_id, preferred, sort_order, id), KEY crm_party_addresses_address_idx (address_id),
    CONSTRAINT crm_party_addresses_role_ck CHECK (role IN ('home', 'billing', 'business', 'other')),
    CONSTRAINT crm_party_addresses_party_fk FOREIGN KEY (party_id) REFERENCES crm_parties(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT crm_party_addresses_address_fk FOREIGN KEY (address_id) REFERENCES crm_addresses(id) ON DELETE CASCADE ON UPDATE RESTRICT
  ) ENGINE=InnoDB;
  CREATE TABLE crm_party_relationships (
    id VARCHAR(36) NOT NULL, source_party_id VARCHAR(36) NOT NULL, target_party_id VARCHAR(36) NOT NULL,
    relation_type VARCHAR(64) NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE, lock_version INT NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id), UNIQUE KEY crm_relationship_source_target_type_unique (source_party_id, target_party_id, relation_type),
    KEY crm_relationship_target_source_idx (target_party_id, source_party_id),
    CONSTRAINT crm_relationship_distinct_parties_ck CHECK (source_party_id <> target_party_id),
    CONSTRAINT crm_relationship_type_nonblank_ck CHECK (CHAR_LENGTH(TRIM(relation_type)) > 0),
    CONSTRAINT crm_relationship_source_fk FOREIGN KEY (source_party_id) REFERENCES crm_parties(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT crm_relationship_target_fk FOREIGN KEY (target_party_id) REFERENCES crm_parties(id) ON DELETE CASCADE ON UPDATE RESTRICT
  ) ENGINE=InnoDB;
  CREATE TABLE crm_tags (
    id VARCHAR(36) NOT NULL, normalized_key VARCHAR(120) NOT NULL, label VARCHAR(120) NOT NULL,
    color VARCHAR(16) NULL, lock_version INT NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id), UNIQUE KEY crm_tags_normalized_key_unique (normalized_key),
    CONSTRAINT crm_tags_key_nonblank_ck CHECK (CHAR_LENGTH(TRIM(normalized_key)) > 0),
    CONSTRAINT crm_tags_label_nonblank_ck CHECK (CHAR_LENGTH(TRIM(label)) > 0)
  ) ENGINE=InnoDB;
  CREATE TABLE crm_party_tags (
    party_id VARCHAR(36) NOT NULL, tag_id VARCHAR(36) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (party_id, tag_id), KEY crm_party_tags_tag_party_idx (tag_id, party_id),
    CONSTRAINT crm_party_tags_party_fk FOREIGN KEY (party_id) REFERENCES crm_parties(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT crm_party_tags_tag_fk FOREIGN KEY (tag_id) REFERENCES crm_tags(id) ON DELETE CASCADE ON UPDATE RESTRICT
  ) ENGINE=InnoDB;
  CREATE TABLE crm_interactions (
    id VARCHAR(36) NOT NULL, party_id VARCHAR(36) NOT NULL, kind VARCHAR(16) NOT NULL,
    occurred_at DATETIME NOT NULL, title VARCHAR(255) NOT NULL, body TEXT NOT NULL, locale VARCHAR(35) NULL,
    sensitivity VARCHAR(16) NOT NULL DEFAULT 'personal', actor_id VARCHAR(120) NULL,
    correlation_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
    lock_version INT NOT NULL DEFAULT 1, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (id),
    KEY crm_interactions_party_timeline_idx (party_id, occurred_at, id), KEY crm_interactions_correlation_idx (correlation_id),
    CONSTRAINT crm_interactions_kind_ck CHECK (kind IN ('note', 'email', 'phone', 'meeting', 'system')),
    CONSTRAINT crm_interactions_sensitivity_ck CHECK (sensitivity IN ('personal', 'restricted')),
    CONSTRAINT crm_interactions_title_nonblank_ck CHECK (CHAR_LENGTH(TRIM(title)) > 0),
    CONSTRAINT crm_interactions_body_nonblank_ck CHECK (CHAR_LENGTH(TRIM(body)) > 0),
    CONSTRAINT crm_interactions_party_fk FOREIGN KEY (party_id) REFERENCES crm_parties(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT crm_interactions_locale_fk FOREIGN KEY (locale) REFERENCES site_locales(code) ON DELETE SET NULL ON UPDATE RESTRICT
  ) ENGINE=InnoDB;
  CREATE TABLE crm_party_sources (
    id VARCHAR(36) NOT NULL, party_id VARCHAR(36) NOT NULL,
    source VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    source_key VARCHAR(256) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    correlation_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
    first_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    lock_version INT NOT NULL DEFAULT 1, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (id),
    UNIQUE KEY crm_party_sources_source_key_unique (source, source_key),
    KEY crm_party_sources_party_idx (party_id), KEY crm_party_sources_correlation_idx (correlation_id),
    CONSTRAINT crm_party_sources_source_nonblank_ck CHECK (CHAR_LENGTH(TRIM(source)) > 0),
    CONSTRAINT crm_party_sources_key_nonblank_ck CHECK (CHAR_LENGTH(TRIM(source_key)) > 0),
    CONSTRAINT crm_party_sources_party_fk FOREIGN KEY (party_id) REFERENCES crm_parties(id) ON DELETE CASCADE ON UPDATE RESTRICT
  ) ENGINE=InnoDB;
`;

// Independently authored CRM:0003 adoption shape. Keep this separate from
// the package SQL so postflight validates compatibility rather than replay.
const adoptedCrmMergeShape = `
  ALTER TABLE crm_parties
    DROP CONSTRAINT crm_parties_state_ck,
    ADD CONSTRAINT crm_parties_state_ck
      CHECK (state IN ('active', 'restricted', 'anonymized', 'merged'));
  ALTER TABLE crm_interactions
    ADD COLUMN origin_party_id VARCHAR(36) NULL AFTER party_id,
    ADD INDEX crm_interactions_origin_party_idx (origin_party_id),
    ADD CONSTRAINT crm_interactions_origin_party_fk
      FOREIGN KEY (origin_party_id) REFERENCES crm_parties(id)
        ON DELETE RESTRICT ON UPDATE RESTRICT;
  CREATE TABLE crm_party_merge_redirects (
    id VARCHAR(36) NOT NULL,
    loser_party_id VARCHAR(36) NOT NULL,
    survivor_party_id VARCHAR(36) NOT NULL,
    request_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    loser_commitment_version INT NOT NULL,
    survivor_commitment_version INT NOT NULL,
    plan_hash VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    actor_id VARCHAR(120) NOT NULL,
    audit_correlation_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    merged_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY crm_party_merge_redirects_loser_unique (loser_party_id),
    UNIQUE KEY crm_party_merge_redirects_request_id_unique (request_id),
    KEY crm_party_merge_redirects_survivor_idx (survivor_party_id),
    KEY crm_party_merge_redirects_merged_idx (merged_at, id),
    CONSTRAINT crm_party_merge_redirects_loser_fk FOREIGN KEY (loser_party_id) REFERENCES crm_parties(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT crm_party_merge_redirects_survivor_fk FOREIGN KEY (survivor_party_id) REFERENCES crm_parties(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT crm_party_merge_redirects_distinct_parties_ck CHECK (loser_party_id <> survivor_party_id)
  ) ENGINE=InnoDB;
  CREATE TABLE crm_party_merge_reviews (
    id VARCHAR(36) NOT NULL,
    token_hash VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    request_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    loser_party_id VARCHAR(36) NOT NULL,
    survivor_party_id VARCHAR(36) NOT NULL,
    loser_commitment_version INT NOT NULL,
    survivor_commitment_version INT NOT NULL,
    plan_hash VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    actor_id VARCHAR(120) NOT NULL,
    expires_at DATETIME NOT NULL,
    consumed_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY crm_party_merge_reviews_token_hash_unique (token_hash),
    UNIQUE KEY crm_party_merge_reviews_request_id_unique (request_id),
    KEY crm_party_merge_reviews_expiry_idx (expires_at, consumed_at),
    KEY crm_party_merge_reviews_created_idx (created_at, id),
    KEY crm_party_merge_reviews_loser_idx (loser_party_id),
    KEY crm_party_merge_reviews_survivor_idx (survivor_party_id),
    CONSTRAINT crm_party_merge_reviews_loser_fk FOREIGN KEY (loser_party_id) REFERENCES crm_parties(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT crm_party_merge_reviews_survivor_fk FOREIGN KEY (survivor_party_id) REFERENCES crm_parties(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT crm_party_merge_reviews_distinct_parties_ck CHECK (loser_party_id <> survivor_party_id)
  ) ENGINE=InnoDB;
`;

// Independently authored CRM:0004 adoption shape. This intentionally does
// not read or interpolate the package migration so adoption proves the
// contract rather than replaying the artifact.
const adoptedCrmPrivacyShape = `
  CREATE TABLE crm_party_privacy_actions (
    id VARCHAR(36) NOT NULL,
    party_id VARCHAR(36) NOT NULL,
    operation VARCHAR(32) NOT NULL,
    request_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    request_hash VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    subject_version INT NOT NULL,
    outcome VARCHAR(16) NOT NULL,
    actor_id VARCHAR(120) NOT NULL,
    audit_correlation_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY crm_privacy_actions_request_id_unique (request_id),
    KEY crm_privacy_actions_operation_created_idx (operation, created_at, id),
    KEY crm_privacy_actions_party_created_idx (party_id, created_at, id),
    CONSTRAINT crm_party_privacy_actions_party_fk FOREIGN KEY (party_id) REFERENCES crm_parties(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT crm_privacy_actions_id_nonblank_ck CHECK (CHAR_LENGTH(TRIM(id)) > 0),
    CONSTRAINT crm_privacy_actions_operation_ck CHECK (operation IN ('export', 'restrict', 'rectify', 'anonymize', 'place-legal-hold', 'release-legal-hold')),
    CONSTRAINT crm_privacy_actions_request_id_nonblank_ck CHECK (CHAR_LENGTH(TRIM(request_id)) > 0),
    CONSTRAINT crm_privacy_actions_request_hash_ck CHECK (request_hash REGEXP '^[0-9a-f]{64}$'),
    CONSTRAINT crm_privacy_actions_subject_version_ck CHECK (subject_version > 0),
    CONSTRAINT crm_privacy_actions_outcome_ck CHECK (outcome IN ('completed', 'pending', 'blocked', 'unavailable', 'not-found')),
    CONSTRAINT crm_privacy_actions_actor_nonblank_ck CHECK (CHAR_LENGTH(TRIM(actor_id)) > 0),
    CONSTRAINT crm_privacy_actions_audit_nonblank_ck CHECK (CHAR_LENGTH(TRIM(audit_correlation_id)) > 0)
  ) ENGINE=InnoDB;
  CREATE TABLE crm_party_privacy_action_blockers (
    action_id VARCHAR(36) NOT NULL,
    position INT NOT NULL,
    code VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    PRIMARY KEY (action_id, position),
    UNIQUE KEY crm_privacy_action_blockers_action_code_unique (action_id, code),
    CONSTRAINT crm_party_privacy_action_blockers_action_fk FOREIGN KEY (action_id) REFERENCES crm_party_privacy_actions(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT crm_privacy_action_blockers_position_ck CHECK (position BETWEEN 0 AND 15),
    CONSTRAINT crm_privacy_action_blockers_code_ck CHECK (code REGEXP '^[a-z][a-z0-9-]{0,127}$')
  ) ENGINE=InnoDB;
  CREATE TABLE crm_party_privacy_action_fields (
    action_id VARCHAR(36) NOT NULL,
    position INT NOT NULL,
    field_code VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    PRIMARY KEY (action_id, position),
    UNIQUE KEY crm_privacy_action_fields_action_code_unique (action_id, field_code),
    CONSTRAINT crm_party_privacy_action_fields_action_fk FOREIGN KEY (action_id) REFERENCES crm_party_privacy_actions(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT crm_privacy_action_fields_position_ck CHECK (position BETWEEN 0 AND 127),
    CONSTRAINT crm_privacy_action_fields_code_ck CHECK (field_code REGEXP '^[A-Za-z][A-Za-z0-9._-]{0,127}$')
  ) ENGINE=InnoDB;
  CREATE TABLE crm_party_legal_hold_state (
    party_id VARCHAR(36) NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    lock_version INT NOT NULL DEFAULT 1,
    placed_at DATETIME NOT NULL,
    placed_by VARCHAR(120) NOT NULL,
    placed_audit_correlation_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    released_at DATETIME NULL,
    released_by VARCHAR(120) NULL,
    released_audit_correlation_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (party_id),
    KEY crm_legal_hold_active_party_idx (active, party_id),
    CONSTRAINT crm_legal_hold_party_fk FOREIGN KEY (party_id) REFERENCES crm_parties(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT crm_legal_hold_lock_version_ck CHECK (lock_version > 0),
    CONSTRAINT crm_legal_hold_placed_by_nonblank_ck CHECK (CHAR_LENGTH(TRIM(placed_by)) > 0),
    CONSTRAINT crm_legal_hold_placed_audit_nonblank_ck CHECK (CHAR_LENGTH(TRIM(placed_audit_correlation_id)) > 0),
    CONSTRAINT crm_legal_hold_released_by_nonblank_ck CHECK (released_by IS NULL OR CHAR_LENGTH(TRIM(released_by)) > 0),
    CONSTRAINT crm_legal_hold_released_audit_nonblank_ck CHECK (released_audit_correlation_id IS NULL OR CHAR_LENGTH(TRIM(released_audit_correlation_id)) > 0),
    CONSTRAINT crm_legal_hold_release_consistency_ck CHECK ((active = TRUE AND released_at IS NULL AND released_by IS NULL AND released_audit_correlation_id IS NULL) OR (active = FALSE AND released_at IS NOT NULL AND released_at >= placed_at AND released_by IS NOT NULL AND released_audit_correlation_id IS NOT NULL))
  ) ENGINE=InnoDB;
  CREATE TABLE crm_party_privacy_export_reviews (
    id VARCHAR(36) NOT NULL,
    token_hash VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    request_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    party_id VARCHAR(36) NOT NULL,
    subject_version INT NOT NULL,
    family_hash VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    actor_id VARCHAR(120) NOT NULL,
    audit_correlation_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    expires_at DATETIME NOT NULL,
    consumed_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY crm_privacy_export_reviews_request_id_unique (request_id),
    UNIQUE KEY crm_privacy_export_reviews_token_hash_unique (token_hash),
    KEY crm_privacy_export_reviews_expiry_idx (expires_at, consumed_at),
    KEY crm_privacy_export_reviews_party_created_idx (party_id, created_at, id),
    CONSTRAINT crm_party_privacy_export_reviews_party_fk FOREIGN KEY (party_id) REFERENCES crm_parties(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT crm_privacy_export_reviews_token_hash_ck CHECK (token_hash REGEXP '^[0-9a-f]{64}$'),
    CONSTRAINT crm_privacy_export_reviews_request_id_nonblank_ck CHECK (CHAR_LENGTH(TRIM(request_id)) > 0),
    CONSTRAINT crm_privacy_export_reviews_subject_version_ck CHECK (subject_version > 0),
    CONSTRAINT crm_privacy_export_reviews_family_hash_ck CHECK (family_hash REGEXP '^[0-9a-f]{64}$'),
    CONSTRAINT crm_privacy_export_reviews_id_nonblank_ck CHECK (CHAR_LENGTH(TRIM(id)) > 0),
    CONSTRAINT crm_privacy_export_reviews_actor_nonblank_ck CHECK (CHAR_LENGTH(TRIM(actor_id)) > 0),
    CONSTRAINT crm_privacy_export_reviews_audit_nonblank_ck CHECK (CHAR_LENGTH(TRIM(audit_correlation_id)) > 0),
    CONSTRAINT crm_privacy_export_reviews_expiry_ck CHECK (expires_at > created_at),
    CONSTRAINT crm_privacy_export_reviews_consumed_ck CHECK (consumed_at IS NULL OR (consumed_at >= created_at AND consumed_at <= expires_at))
  ) ENGINE=InnoDB;
`;

// Independently authored CRM:0005 adoption. The v2 column and check are
// authored here rather than interpolated from the package migration.
const adoptedCrmPrivacyFamilyCommitmentShape = `
  ALTER TABLE crm_party_privacy_actions
    ADD COLUMN family_commitment VARCHAR(64)
      CHARACTER SET ascii COLLATE ascii_bin NOT NULL AFTER request_hash,
    ADD CONSTRAINT crm_privacy_actions_family_commitment_ck
      CHECK (family_commitment REGEXP '^[0-9a-f]{64}$');
`;

// Independently authored CRM:0006 adoption. This must remain literal rather
// than interpolating package SQL so postflight proves compatibility.
const adoptedCrmPrivacyOperationReviewsShape = `
  CREATE TABLE crm_party_privacy_operation_reviews (
    id VARCHAR(36) NOT NULL,
    operation VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    token_hash VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    request_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    request_hash VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    party_id VARCHAR(36) NOT NULL,
    subject_version INT NOT NULL,
    family_commitment VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    actor_id VARCHAR(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    audit_correlation_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    expires_at DATETIME NOT NULL,
    consumed_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY crm_privacy_operation_reviews_token_hash_unique (token_hash),
    UNIQUE KEY crm_privacy_operation_reviews_request_id_unique (request_id),
    KEY crm_privacy_operation_reviews_expiry_idx (expires_at, consumed_at),
    KEY crm_privacy_operation_reviews_party_operation_created_idx (party_id, operation, created_at, id),
    CONSTRAINT crm_party_privacy_operation_reviews_party_fk FOREIGN KEY (party_id) REFERENCES crm_parties(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT crm_privacy_operation_reviews_operation_ck CHECK (operation IN ('export', 'anonymize')),
    CONSTRAINT crm_privacy_operation_reviews_token_hash_ck CHECK (token_hash REGEXP '^[0-9a-f]{64}$'),
    CONSTRAINT crm_privacy_operation_reviews_request_id_nonblank_ck CHECK (CHAR_LENGTH(TRIM(request_id)) > 0),
    CONSTRAINT crm_privacy_operation_reviews_request_hash_ck CHECK (request_hash REGEXP '^[0-9a-f]{64}$'),
    CONSTRAINT crm_privacy_operation_reviews_subject_version_ck CHECK (subject_version > 0),
    CONSTRAINT crm_privacy_operation_reviews_family_commitment_ck CHECK (family_commitment REGEXP '^[0-9a-f]{64}$'),
    CONSTRAINT crm_privacy_operation_reviews_id_nonblank_ck CHECK (CHAR_LENGTH(TRIM(id)) > 0),
    CONSTRAINT crm_privacy_operation_reviews_actor_nonblank_ck CHECK (CHAR_LENGTH(TRIM(actor_id)) > 0),
    CONSTRAINT crm_privacy_operation_reviews_audit_nonblank_ck CHECK (CHAR_LENGTH(TRIM(audit_correlation_id)) > 0),
    CONSTRAINT crm_privacy_operation_reviews_expiry_ck CHECK (expires_at > created_at),
    CONSTRAINT crm_privacy_operation_reviews_consumed_ck CHECK (consumed_at IS NULL OR (consumed_at >= created_at AND consumed_at <= expires_at))
  ) ENGINE=InnoDB;
`;

const durableIndexContracts = [
  [
    'durable_inbox_source_event_unique',
    'durable_inbox_receipts',
    'UNIQUE',
    'source, external_event_id'
  ],
  [
    'durable_inbox_status_retention_idx',
    'durable_inbox_receipts',
    '',
    'status, retention_expires_at'
  ],
  [
    'durable_inbox_retention_idx',
    'durable_inbox_receipts',
    '',
    'retention_expires_at, payload_redacted_at'
  ],
  [
    'durable_inbox_health_idx',
    'durable_inbox_receipts',
    '',
    'status, accepted_at'
  ],
  [
    'durable_outbox_owner_dedupe_unique',
    'durable_outbox_jobs',
    'UNIQUE',
    'owner, deduplication_key'
  ],
  [
    'durable_outbox_claim_idx',
    'durable_outbox_jobs',
    '',
    'status, available_at, created_at, id'
  ],
  [
    'durable_outbox_recovery_idx',
    'durable_outbox_jobs',
    '',
    'status, lease_expires_at, attempts'
  ],
  [
    'durable_outbox_retention_idx',
    'durable_outbox_jobs',
    '',
    'retention_expires_at, payload_redacted_at'
  ],
  [
    'durable_outbox_health_idx',
    'durable_outbox_jobs',
    '',
    'status, created_at'
  ],
  ['durable_outbox_inbox_idx', 'durable_outbox_jobs', '', 'inbox_receipt_id']
];

let completed = false;
let ownsFixture = false;
try {
  const [existingTables] = await connection.query(
    `SELECT table_name
       FROM information_schema.tables
      WHERE table_schema = DATABASE()`
  );
  if (!Array.isArray(existingTables) || existingTables.length > 0) {
    throw new Error(
      `Refusing to use non-empty migration-test database "${database}".`
    );
  }
  ownsFixture = true;

  // Fresh schema-version-1 installation: apply both migrations, verify the
  // resulting shape and defaults, then prove the reverse-order rollback.
  await connection.query(`
    CREATE TABLE pages (
      id VARCHAR(36) NOT NULL PRIMARY KEY,
      body_html LONGTEXT NOT NULL
    )
  `);
  await check(
    files.structured.preflight,
    1,
    'Structured-content fresh preflight'
  );
  await connection.query(files.structured.apply);
  await check(
    files.structured.postflight,
    1,
    'Structured-content fresh postflight'
  );
  await check(files.presentation.preflight, 1, 'Presentation fresh preflight');
  await connection.query(files.presentation.apply);
  await check(
    files.presentation.postflight,
    1,
    'Presentation fresh postflight'
  );
  await connection.query(`
    INSERT INTO site_brand_profiles (id, payload)
    VALUES ('default', JSON_OBJECT())
  `);
  const [defaults] = await connection.query(
    `SELECT lock_version
       FROM site_brand_profiles
      WHERE id = 'default'`
  );
  if (!Array.isArray(defaults) || Number(defaults[0]?.lock_version) !== 1) {
    throw new Error(
      'The presentation-table lock-version default is not usable.'
    );
  }

  await connection.query(files.presentation.rollback);
  await check(files.presentation.postRollback, 1, 'Presentation rollback');
  await connection.query(files.structured.rollback);
  await check(files.structured.postRollback, 1, 'Structured-content rollback');
  await clearFixture();

  // Durable integration substrate: verify fresh apply, every index contract,
  // a deliberately omitted index negative case, and clean rollback.
  await check(
    files.durable.preflight,
    1,
    'Durable integration fresh preflight'
  );
  await connection.query(files.durable.apply);
  await check(
    files.durable.postflight,
    1,
    'Durable integration fresh postflight'
  );
  for (const [indexName, tableName, unique, columns] of durableIndexContracts) {
    await connection.query(`DROP INDEX ${indexName} ON ${tableName}`);
    await check(
      files.durable.postflight,
      0,
      `Durable integration omitted ${indexName} postflight`
    );
    await connection.query(
      `CREATE ${unique} INDEX ${indexName} ON ${tableName} (${columns})`
    );
    await check(
      files.durable.postflight,
      1,
      `Durable integration restored ${indexName} postflight`
    );
  }
  await connection.query(files.durable.rollback);
  await check(files.durable.postRollback, 1, 'Durable integration rollback');
  await clearFixture();

  // Site-history adoption must pass postflight without replaying package SQL.
  await connection.query(adoptedDurableShape);
  await check(
    files.durable.preflight,
    0,
    'Durable integration adoption preflight'
  );
  await check(
    files.durable.postflight,
    1,
    'Durable integration adoption postflight'
  );
  await clearFixture();

  // The postflight must reject malformed independently-owned schemas, not
  // merely tables with matching names and indexes.
  const malformedDurableAdoptions = [
    {
      label: 'wrong nullability',
      shape: adoptedDurableShape.replace(
        'payload JSON NULL,',
        'payload JSON NOT NULL,'
      )
    },
    {
      label: 'unvalidated JSON payload type',
      shape: adoptedDurableShape.replace(
        'payload JSON NULL,',
        'payload LONGTEXT NULL,'
      )
    },
    {
      label: 'wrong default',
      shape: adoptedDurableShape.replace(
        "status VARCHAR(16) NOT NULL DEFAULT 'accepted'",
        "status VARCHAR(16) NOT NULL DEFAULT 'processed'"
      )
    },
    {
      label: 'wrong type or length',
      shape: adoptedDurableShape.replace(
        'owner VARCHAR(120) NOT NULL,',
        'owner VARCHAR(121) NOT NULL,'
      )
    },
    {
      label: 'missing primary key',
      shape: adoptedDurableShape.replace(
        'id VARCHAR(36) NOT NULL PRIMARY KEY,',
        'id VARCHAR(36) NOT NULL,'
      )
    },
    ...(target.sourceUrl.protocol === 'mariadb:'
      ? [
          {
            // MySQL's MyISAM key-size limit rejects this deliberately malformed
            // fixture before the oracle can inspect it. MariaDB accepts the shape
            // and therefore remains the useful negative engine lane.
            label: 'non-transactional storage engine',
            shape: adoptedDurableShape.replaceAll(
              ') ENGINE=InnoDB;',
              ') ENGINE=MyISAM;'
            )
          }
        ]
      : [])
  ];
  for (const malformed of malformedDurableAdoptions) {
    await connection.query(malformed.shape);
    await check(
      files.durable.postflight,
      0,
      `Durable integration adoption ${malformed.label}`
    );
    await clearFixture();
  }

  // Consent evidence foundation: prove fresh apply and the independently
  // retained adoption oracle, then exercise malformed default, index, FK,
  // namespace, and legal-hold-state cases on both supported engine lanes.
  await connection.query(`
    CREATE TABLE site_locales (
      code VARCHAR(35) NOT NULL PRIMARY KEY
    ) ENGINE=InnoDB
  `);
  await check(files.consent.preflight, 1, 'Consent evidence fresh preflight');
  await connection.query(files.consent.apply);
  await check(files.consent.postflight, 1, 'Consent evidence fresh postflight');
  await check(
    files.consent.adoptionPostflight,
    1,
    'Consent evidence adoption postflight'
  );

  await connection.query(`
    ALTER TABLE consent_documents
      ALTER COLUMN enabled SET DEFAULT 0
  `);
  await check(
    files.consent.postflight,
    0,
    'Consent evidence wrong default postflight'
  );
  await connection.query(`
    ALTER TABLE consent_documents
      ALTER COLUMN enabled SET DEFAULT 1
  `);

  await connection.query(`
    ALTER TABLE consent_documents
      DROP INDEX consent_documents_kind_enabled_idx,
      ADD INDEX consent_documents_kind_enabled_idx (enabled, kind)
  `);
  await check(
    files.consent.postflight,
    0,
    'Consent evidence wrong index order postflight'
  );
  await connection.query(`
    ALTER TABLE consent_documents
      DROP INDEX consent_documents_kind_enabled_idx,
      ADD INDEX consent_documents_kind_enabled_idx (kind, enabled)
  `);

  await connection.query(`
    ALTER TABLE consent_document_receipts
      DROP FOREIGN KEY consent_document_receipts_subject_fk
  `);
  await connection.query(`
    ALTER TABLE consent_document_receipts
      ADD CONSTRAINT consent_document_receipts_subject_fk
        FOREIGN KEY (subject_id) REFERENCES consent_subjects(id)
        ON DELETE CASCADE ON UPDATE RESTRICT
  `);
  await check(
    files.consent.postflight,
    0,
    'Consent evidence wrong FK rule postflight'
  );
  await connection.query(`
    ALTER TABLE consent_document_receipts
      DROP FOREIGN KEY consent_document_receipts_subject_fk
  `);
  await connection.query(`
    ALTER TABLE consent_document_receipts
      ADD CONSTRAINT consent_document_receipts_subject_fk
        FOREIGN KEY (subject_id) REFERENCES consent_subjects(id)
        ON DELETE RESTRICT ON UPDATE RESTRICT
  `);

  await connection.query(`
    CREATE TABLE consent_shadow (
      id VARCHAR(36) NOT NULL PRIMARY KEY
    ) ENGINE=InnoDB
  `);
  await check(
    files.consent.adoptionPostflight,
    0,
    'Consent evidence unexpected namespace object adoption'
  );
  await connection.query('DROP TABLE consent_shadow');

  await connection.query(`
    INSERT INTO consent_privacy_actions (
      id, request_id, operation, outcome, family_commitment,
      canonical_version, actor_id, audit_correlation_id, completed_at
    ) VALUES (
      'hold-action', 'hold-request', 'place-legal-hold', 'completed',
      REPEAT('a', 64), 1, 'migration-verifier', 'hold-audit', CURRENT_TIMESTAMP
    );
    INSERT INTO consent_legal_hold_states (
      party_id, active, reason_code, placed_action_id, placed_at
    ) VALUES (
      'opaque-party', TRUE, 'legal-dispute', 'hold-action', CURRENT_TIMESTAMP
    )
  `);
  let rejectedImpossibleLegalHold = false;
  try {
    await connection.query(`
      UPDATE consent_legal_hold_states
         SET active = FALSE
       WHERE party_id = 'opaque-party'
    `);
  } catch (error) {
    rejectedImpossibleLegalHold = /check|constraint/iu.test(
      String(error?.message ?? error)
    );
  }
  if (!rejectedImpossibleLegalHold) {
    throw new Error(
      'Consent legal-hold state accepted an inactive row without release evidence.'
    );
  }

  await check(
    files.consent.postflight,
    1,
    'Consent evidence restored exact postflight'
  );
  await connection.query(`
    DELETE FROM consent_legal_hold_states;
    DELETE FROM consent_privacy_actions
  `);
  await connection.query(files.consent.rollback);
  await check(files.consent.postRollback, 1, 'Consent evidence rollback');
  await clearFixture();

  // Documentation schema version 1: enforce the shared hierarchy against
  // core page groups, verify defaults, and prove a clean rollback.
  await connection.query(`
    CREATE TABLE page_groups (
      id VARCHAR(36) NOT NULL PRIMARY KEY
    )
  `);
  await check(
    files.documentation.preflight,
    1,
    'Documentation fresh preflight'
  );
  await connection.query(files.documentation.apply);
  await check(
    files.documentation.postflight,
    1,
    'Documentation fresh postflight'
  );
  await connection.query(`
    INSERT INTO page_groups (id) VALUES ('guide'), ('guide-child');
    INSERT INTO documentation_entries (
      page_group_id,
      parent_page_group_id,
      sort_order
    ) VALUES ('guide', NULL, 10), ('guide-child', 'guide', 20)
  `);
  const [documentationDefaults] = await connection.query(`
    SELECT enabled, slug, lock_version
      FROM documentation_configuration
     WHERE id = 'documentation'
  `);
  if (
    !Array.isArray(documentationDefaults) ||
    Number(documentationDefaults[0]?.enabled) !== 1 ||
    documentationDefaults[0]?.slug !== 'docs' ||
    Number(documentationDefaults[0]?.lock_version) !== 1
  ) {
    throw new Error('The Documentation configuration defaults are not usable.');
  }
  await connection.query(files.documentation.rollback);
  await check(files.documentation.postRollback, 1, 'Documentation rollback');
  await clearFixture();

  // Site-history adoption: a site-owned migration with the current shape
  // must reject replay while satisfying the package postflight contract.
  await connection.query(`
    CREATE TABLE page_groups (
      id VARCHAR(36) NOT NULL PRIMARY KEY
    )
  `);
  await connection.query(files.documentation.apply);
  await check(
    files.documentation.preflight,
    0,
    'Documentation adoption preflight'
  );
  await check(
    files.documentation.postflight,
    1,
    'Documentation adoption postflight'
  );

  await clearFixture();

  // Site-history adoption: independently create the already-owned shape,
  // prove that apply preflights reject replay, and verify both postflights.
  await connection.query(`
    CREATE TABLE pages (
      id VARCHAR(36) NOT NULL PRIMARY KEY,
      body_html LONGTEXT NOT NULL,
      structured_content JSON NULL
    );
    ${adoptedPresentationShape}
  `);
  await check(
    files.structured.preflight,
    0,
    'Structured-content adoption preflight'
  );
  await check(
    files.structured.postflight,
    1,
    'Structured-content adoption postflight'
  );
  await check(
    files.presentation.preflight,
    0,
    'Presentation adoption preflight'
  );
  await check(
    files.presentation.postflight,
    1,
    'Presentation adoption postflight'
  );

  await clearFixture();

  // News schema version 1: preserve legacy bylines, prove profile references,
  // then retain a name-only fallback through rollback.
  await connection.query(newsVersionOneShape);
  await connection.query(`
    INSERT INTO user (id, name) VALUES ('user-1', 'Editor');
    INSERT INTO media_assets (id, mime_type)
      VALUES ('media-1', 'image/jpeg');
    INSERT INTO site_locales (code) VALUES ('pl');
    INSERT INTO content_entries (page_group_id, author_name)
      VALUES ('article-byline', 'Existing Author'),
             ('article-anonymous', NULL);
  `);
  await check(files.newsAuthors.preflight, 1, 'News author fresh preflight');
  await connection.query(files.newsAuthors.apply);
  await check(files.newsAuthors.postflight, 1, 'News author fresh postflight');
  const [attributionRows] = await connection.query(`
    SELECT page_group_id, attribution_mode
      FROM content_entries
     ORDER BY page_group_id
  `);
  if (
    !Array.isArray(attributionRows) ||
    attributionRows[0]?.attribution_mode !== 'none' ||
    attributionRows[1]?.attribution_mode !== 'byline'
  ) {
    throw new Error(
      `Legacy News attribution was not preserved: ${JSON.stringify(attributionRows)}.`
    );
  }
  await connection.query(`
    INSERT INTO news_authors (
      id,
      user_id,
      portrait_media_id
    ) VALUES ('author-1', 'user-1', 'media-1');
    INSERT INTO news_author_localizations (
      id,
      author_id,
      locale,
      display_name,
      biography_html,
      portrait_alt
    ) VALUES (
      'author-locale-1',
      'author-1',
      'pl',
      'Łukasz',
      '<p>Biografia</p>',
      'Portret autora'
    );
    UPDATE content_entries
       SET attribution_mode = 'profile',
           author_profile_id = 'author-1',
           author_name = NULL
     WHERE page_group_id = 'article-anonymous';
  `);
  await connection.query(files.newsAuthors.rollback);
  await check(files.newsAuthors.postRollback, 1, 'News author rollback');
  const [fallbackRows] = await connection.query(`
    SELECT author_name
      FROM content_entries
     WHERE page_group_id = 'article-anonymous'
  `);
  if (
    !Array.isArray(fallbackRows) ||
    fallbackRows[0]?.author_name !== 'Łukasz'
  ) {
    throw new Error(
      'News author rollback did not retain a name-only attribution fallback.'
    );
  }

  await clearFixture();

  // Site-history adoption: an installation whose own migration already
  // created the current shape must reject replay but pass postflight.
  await connection.query(newsVersionOneShape);
  await connection.query(files.newsAuthors.apply);
  await check(files.newsAuthors.preflight, 0, 'News author adoption preflight');
  await check(
    files.newsAuthors.postflight,
    1,
    'News author adoption postflight'
  );

  await clearFixture();

  // CRM schema version 1: start from the engine locale prerequisite, prove
  // every owned table is transactional, reject a self-relationship at the
  // database boundary, and roll all tables back in dependency order.
  await connection.query(`
    CREATE TABLE site_locales (
      code VARCHAR(35) NOT NULL PRIMARY KEY
    ) ENGINE=InnoDB;
    INSERT INTO site_locales (code) VALUES ('pl');
  `);
  await check(files.crm.preflight, 1, 'CRM directory fresh preflight');
  await connection.query(files.crm.apply);
  await check(files.crm.postflight, 1, 'CRM directory fresh postflight');
  // The timeline extension is applied only after the immutable CRM:0001
  // contract has passed. A pre-existing interaction must remain valid because
  // request_id is intentionally nullable.
  await connection.query(`
    INSERT INTO crm_parties (id, kind)
      VALUES ('party-before-request-id', 'person');
    INSERT INTO crm_interactions (
      id, party_id, kind, occurred_at, title, body, sensitivity
    ) VALUES (
      'interaction-existing', 'party-before-request-id', 'note',
      CURRENT_TIMESTAMP, 'Existing interaction', 'Existing body', 'personal'
    )
  `);
  await check(
    files.crmTimeline.preflight,
    1,
    'CRM interaction request-id fresh preflight'
  );
  await connection.query(files.crmTimeline.apply);
  await check(
    files.crmTimeline.postflight,
    1,
    'CRM interaction request-id fresh postflight'
  );
  const [existingInteractionRows] = await connection.query(`
    SELECT request_id
      FROM crm_interactions
     WHERE id = 'interaction-existing'
  `);
  if (
    !Array.isArray(existingInteractionRows) ||
    existingInteractionRows[0]?.request_id !== null
  ) {
    throw new Error(
      'CRM interaction request_id is not nullable for existing rows.'
    );
  }
  await check(files.crmMerge.preflight, 1, 'CRM party merge fresh preflight');
  await connection.query(files.crmMerge.apply);
  await check(files.crmMerge.postflight, 1, 'CRM party merge fresh postflight');
  await check(
    files.crmPrivacy.preflight,
    1,
    'CRM privacy lifecycle fresh preflight'
  );
  await connection.query(files.crmPrivacy.apply);
  await check(
    files.crmPrivacy.postflight,
    1,
    'CRM privacy lifecycle fresh postflight'
  );
  // A historical v1 action has no safe source for a v2 family commitment;
  // preflight must refuse rather than inventing a backfill.
  await connection.query(`
    INSERT INTO crm_party_privacy_actions (
      id, party_id, operation, request_id, request_hash, subject_version,
      outcome, actor_id, audit_correlation_id
    ) VALUES (
      'privacy-action-v1-only', 'party-before-request-id', 'export',
      'privacy-v1-only-request',
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 1,
      'completed', 'staff-privacy-1', 'privacy-v1-only-audit'
    )
  `);
  await check(
    files.crmPrivacyV2.preflight,
    0,
    'CRM privacy family commitment nonempty adoption refusal'
  );
  await connection.query('DELETE FROM crm_party_privacy_actions');

  // An empty v1 table still must be the complete immutable 0004 contract
  // before 0005 can add a non-null commitment.  In particular, a missing
  // request-hash check must not be mistaken for a safe adoption surface, and
  // the preflight must not mutate the table while rejecting it.
  const malformedEmptyCrmPrivacyV1Adoptions = [
    {
      label: 'missing request-hash check',
      alter:
        'ALTER TABLE crm_party_privacy_actions DROP CONSTRAINT crm_privacy_actions_request_hash_ck',
      restore:
        "ALTER TABLE crm_party_privacy_actions ADD CONSTRAINT crm_privacy_actions_request_hash_ck CHECK (request_hash REGEXP '^[0-9a-f]{64}$')"
    },
    {
      label: 'missing party foreign key',
      alter:
        'ALTER TABLE crm_party_privacy_actions DROP FOREIGN KEY crm_party_privacy_actions_party_fk',
      restore:
        'ALTER TABLE crm_party_privacy_actions ADD CONSTRAINT crm_party_privacy_actions_party_fk FOREIGN KEY (party_id) REFERENCES crm_parties(id) ON DELETE RESTRICT ON UPDATE RESTRICT'
    },
    {
      label: 'missing party-created index',
      alter:
        'ALTER TABLE crm_party_privacy_actions DROP FOREIGN KEY crm_party_privacy_actions_party_fk; DROP INDEX crm_privacy_actions_party_created_idx ON crm_party_privacy_actions',
      restore:
        'ALTER TABLE crm_party_privacy_actions ADD INDEX crm_privacy_actions_party_created_idx (party_id, created_at, id); ALTER TABLE crm_party_privacy_actions ADD CONSTRAINT crm_party_privacy_actions_party_fk FOREIGN KEY (party_id) REFERENCES crm_parties(id) ON DELETE RESTRICT ON UPDATE RESTRICT'
    }
  ];
  for (const malformed of malformedEmptyCrmPrivacyV1Adoptions) {
    await connection.query(malformed.alter);
    await check(
      files.crmPrivacyV2.preflight,
      0,
      `CRM privacy family commitment empty v1 ${malformed.label}`
    );
    const [familyCommitmentColumns] = await connection.query(`
      SELECT column_name
        FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'crm_party_privacy_actions'
         AND column_name = 'family_commitment'
    `);
    if (
      Array.isArray(familyCommitmentColumns) &&
      familyCommitmentColumns.length !== 0
    ) {
      throw new Error(
        `CRM privacy family commitment preflight mutated the table for ${malformed.label}.`
      );
    }
    await connection.query(malformed.restore);
  }

  await check(
    files.crmPrivacyV2.preflight,
    1,
    'CRM privacy family commitment fresh preflight'
  );
  await connection.query(files.crmPrivacyV2.apply);
  await check(
    files.crmPrivacyV2.postflight,
    1,
    'CRM privacy family commitment fresh postflight'
  );
  await check(
    files.crmPrivacyReviews.preflight,
    1,
    'CRM privacy operation reviews fresh preflight'
  );
  await connection.query(files.crmPrivacyReviews.apply);
  await check(
    files.crmPrivacyReviews.postflight,
    1,
    'CRM privacy operation reviews fresh postflight'
  );
  await connection.query(`
    INSERT INTO crm_interactions (
      id, party_id, kind, occurred_at, title, body, sensitivity, request_id
    ) VALUES (
      'interaction-request-one', 'party-before-request-id', 'system',
      CURRENT_TIMESTAMP, 'Request id', 'Request body', 'personal',
      'request-id-one'
    )
  `);
  try {
    await connection.query(`
      INSERT INTO crm_interactions (
        id, party_id, kind, occurred_at, title, body, sensitivity, request_id
      ) VALUES (
        'interaction-request-two', 'party-before-request-id', 'system',
        CURRENT_TIMESTAMP, 'Duplicate request id', 'Request body',
        'personal', 'request-id-one'
      )
    `);
    throw new Error('CRM interaction request-id uniqueness was not enforced.');
  } catch (error) {
    if (error instanceof Error && error.message.includes('not enforced')) {
      throw error;
    }
  }
  await connection.query(`
    INSERT INTO crm_parties (id, kind, preferred_locale)
    VALUES ('party-1', 'person', 'pl'), ('party-2', 'organization', 'pl');
    INSERT INTO crm_party_names (
      id, party_id, purpose, display_name, preferred, sort_order
    ) VALUES ('name-1', 'party-1', 'display', 'Ada Lovelace', TRUE, 0);
    INSERT INTO crm_contact_points (
      id, party_id, kind, value, lookup_key
    ) VALUES (
      'contact-1', 'party-1', 'email', 'ada@example.test',
      'opaque-contact-key'
    );
    INSERT INTO crm_addresses (id, line1, country_code)
      VALUES ('address-1', '1 Analytical Engine Way', 'PL');
    INSERT INTO crm_party_addresses (id, party_id, address_id, role)
      VALUES ('party-address-1', 'party-1', 'address-1', 'home');
    INSERT INTO crm_tags (id, normalized_key, label)
      VALUES ('tag-1', 'guest', 'Guest');
    INSERT INTO crm_party_tags (party_id, tag_id) VALUES ('party-1', 'tag-1');
    INSERT INTO crm_interactions (
      id, party_id, origin_party_id, kind, occurred_at, title, body, sensitivity
    ) VALUES (
      'interaction-1', 'party-1', 'party-2', 'note', CURRENT_TIMESTAMP,
      'Welcome note', 'Private note', 'personal'
    );
    INSERT INTO crm_party_sources (id, party_id, source, source_key)
      VALUES ('source-1', 'party-1', 'import', 'source-key-1');
    INSERT INTO crm_party_sources (id, party_id, source, source_key)
      VALUES ('source-2', 'party-1', 'import', 'Source-Key-1'),
             ('source-3', 'party-1', 'Import', 'source-key-1');
  `);
  const [binarySourceRows] = await connection.query(`
    SELECT COUNT(*) AS count
      FROM crm_party_sources
     WHERE party_id = 'party-1'
  `);
  if (
    !Array.isArray(binarySourceRows) ||
    Number(binarySourceRows[0]?.count) !== 3
  ) {
    throw new Error(
      'CRM opaque source and source-key identifiers are not byte/case exact.'
    );
  }
  await connection.query(`
    INSERT INTO crm_party_merge_redirects (
      id, loser_party_id, survivor_party_id, request_id,
      loser_commitment_version, survivor_commitment_version,
      plan_hash, actor_id, audit_correlation_id
    ) VALUES (
      'merge-redirect-1', 'party-1', 'party-2', 'merge-request-1',
      1, 1, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      'staff-1', 'merge-audit-1'
    );
    INSERT INTO crm_party_merge_reviews (
      id, token_hash, request_id, loser_party_id, survivor_party_id,
      loser_commitment_version, survivor_commitment_version,
      plan_hash, actor_id, expires_at
    ) VALUES (
      'merge-review-1', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'merge-prepare-request-1',
      'party-1', 'party-2', 1, 1,
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      'staff-1', DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 1 HOUR)
    );
    UPDATE crm_parties SET state = 'merged' WHERE id = 'party-1';
  `);
  try {
    await connection.query(`
      INSERT INTO crm_party_merge_reviews (
        id, token_hash, request_id, loser_party_id, survivor_party_id,
        loser_commitment_version, survivor_commitment_version,
        plan_hash, actor_id, expires_at
      ) VALUES (
        'merge-review-duplicate-request',
        'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
        'merge-prepare-request-1', 'party-1', 'party-2', 1, 1,
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'staff-1', DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 1 HOUR)
      )
    `);
    throw new Error(
      'CRM merge prepare request-id uniqueness was not enforced.'
    );
  } catch (error) {
    if (error instanceof Error && error.message.includes('not enforced')) {
      throw error;
    }
  }
  const [mergedPartyRows] = await connection.query(`
    SELECT state FROM crm_parties WHERE id = 'party-1'
  `);
  if (
    !Array.isArray(mergedPartyRows) ||
    mergedPartyRows[0]?.state !== 'merged'
  ) {
    throw new Error(
      'CRM merged party state was not accepted by migration 0003.'
    );
  }
  await connection.query(`
    INSERT INTO crm_party_privacy_actions (
      id, party_id, operation, request_id, request_hash, subject_version,
      family_commitment, outcome, actor_id, audit_correlation_id
    ) VALUES (
      'privacy-action-1', 'party-1', 'export', 'privacy-request-1',
      'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      1,
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      'completed', 'staff-privacy-1', 'privacy-audit-1'
    );
    INSERT INTO crm_party_privacy_action_blockers (action_id, position, code)
      VALUES ('privacy-action-1', 0, 'provider-timeout');
    INSERT INTO crm_party_privacy_action_fields (action_id, position, field_code)
      VALUES ('privacy-action-1', 0, 'contact.email');
    INSERT INTO crm_party_legal_hold_state (
      party_id, active, lock_version, placed_at, placed_by,
      placed_audit_correlation_id
    ) VALUES (
      'party-1', TRUE, 1, CURRENT_TIMESTAMP, 'staff-privacy-1', 'privacy-audit-2'
    );
    INSERT INTO crm_party_privacy_operation_reviews (
      id, operation, token_hash, request_id, request_hash, party_id,
      subject_version, family_commitment, actor_id, audit_correlation_id, expires_at
    ) VALUES (
      'privacy-review-1',
      'export',
      'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      'privacy-export-request-1',
      'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',
      'party-1', 1,
      'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
      'staff-privacy-1', 'privacy-audit-3', DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 1 HOUR)
    )
  `);
  try {
    await connection.query(`
      INSERT INTO crm_party_privacy_operation_reviews (
        id, operation, token_hash, request_id, request_hash, party_id,
        subject_version, family_commitment, actor_id, audit_correlation_id, expires_at
      ) VALUES (
        '', 'export',
        'abababababababababababababababababababababababababababababababab',
        'privacy-empty-review-id-request',
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'party-1', 1,
        'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'staff-privacy-1', 'privacy-empty-review-id-audit', DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 1 HOUR)
      )
    `);
    throw new Error(
      'CRM privacy operation-review empty-id check was not enforced.'
    );
  } catch (error) {
    if (error instanceof Error && error.message.includes('was not enforced'))
      throw error;
  }
  try {
    await connection.query(`
      INSERT INTO crm_party_privacy_actions (
        id, party_id, operation, request_id, request_hash, family_commitment,
        subject_version, outcome, actor_id, audit_correlation_id
      ) VALUES (
        'privacy-action-duplicate-request', 'party-1', 'restrict',
        'privacy-request-1',
        'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
        'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',
        1, 'completed', 'staff-privacy-1', 'privacy-audit-duplicate'
      )
    `);
    throw new Error(
      'CRM privacy action request-id global uniqueness was not enforced.'
    );
  } catch (error) {
    if (error instanceof Error && error.message.includes('not enforced'))
      throw error;
  }
  try {
    await connection.query(`
      INSERT INTO crm_party_privacy_actions (
        id, party_id, operation, request_id, request_hash, family_commitment,
        subject_version, outcome, actor_id, audit_correlation_id
      ) VALUES (
        'privacy-action-upper-family', 'party-1', 'export', 'privacy-request-upper-family',
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        1, 'completed', 'staff-privacy-1', 'privacy-audit-upper-family'
      )
    `);
    throw new Error(
      'CRM privacy family commitment lowercase check was not enforced.'
    );
  } catch (error) {
    if (error instanceof Error && error.message.includes('not enforced'))
      throw error;
  }
  try {
    await connection.query(`
      INSERT INTO crm_party_privacy_operation_reviews (
        id, operation, token_hash, request_id, request_hash, party_id,
        subject_version, family_commitment, actor_id, audit_correlation_id, expires_at, consumed_at
      ) VALUES (
        'privacy-review-after-expiry',
        'export',
        'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',
        'privacy-export-after-expiry',
        'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
        'party-1', 1,
        'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
        'staff-privacy-1', 'privacy-audit-after-expiry',
        DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 1 HOUR),
        DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 2 HOUR)
      )
    `);
    throw new Error(
      'CRM export review consumed-at expiry bound was not enforced.'
    );
  } catch (error) {
    if (error instanceof Error && error.message.includes('not enforced'))
      throw error;
  }
  try {
    await connection.query(`
      INSERT INTO crm_party_privacy_action_blockers (action_id, position, code)
      VALUES ('privacy-action-1', 16, 'too-many-blockers')
    `);
    throw new Error('CRM privacy blocker bounds were not enforced.');
  } catch (error) {
    if (error instanceof Error && error.message.includes('not enforced'))
      throw error;
  }
  try {
    await connection.query(`
      INSERT INTO crm_party_privacy_action_blockers (action_id, position, code)
      VALUES ('privacy-action-1', 1, 'Provider-Timeout')
    `);
    throw new Error('CRM privacy blocker lowercase grammar was not enforced.');
  } catch (error) {
    if (error instanceof Error && error.message.includes('not enforced'))
      throw error;
  }
  try {
    await connection.query(`
      INSERT INTO crm_party_privacy_action_fields (action_id, position, field_code)
      VALUES ('privacy-action-1', 0, 'field with whitespace')
    `);
    throw new Error('CRM privacy field-code grammar was not enforced.');
  } catch (error) {
    if (error instanceof Error && error.message.includes('not enforced'))
      throw error;
  }
  try {
    await connection.query(`
      INSERT INTO crm_party_privacy_actions (
        id, party_id, operation, request_id, request_hash, subject_version,
        family_commitment, outcome, actor_id, audit_correlation_id
      ) VALUES (
        'privacy-action-upper-hash', 'party-1', 'export', 'privacy-request-upper',
        'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 1,
        'completed', 'staff-privacy-1', 'privacy-audit-upper'
      )
    `);
    throw new Error('CRM privacy hash lowercase check was not enforced.');
  } catch (error) {
    if (error instanceof Error && error.message.includes('not enforced'))
      throw error;
  }
  try {
    await connection.query(`
      INSERT INTO crm_party_legal_hold_state (
        party_id, active, lock_version, placed_at, placed_by,
        placed_audit_correlation_id, released_at, released_by,
        released_audit_correlation_id
      ) VALUES (
        'party-2', FALSE, 1, CURRENT_TIMESTAMP, 'staff-privacy-1',
        'privacy-audit-invalid', DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 1 HOUR), 'staff-privacy-1', 'privacy-audit-invalid-release'
      )
    `);
    throw new Error(
      'CRM legal-hold release consistency check was not enforced.'
    );
  } catch (error) {
    if (error instanceof Error && error.message.includes('not enforced'))
      throw error;
  }
  try {
    await connection.query(files.crmMerge.rollback);
    throw new Error(
      'CRM merge rollback did not refuse non-empty or used merge evidence.'
    );
  } catch (error) {
    if (error instanceof Error && error.message.includes('did not refuse')) {
      throw error;
    }
  }
  const [rollbackGuardRows] = await connection.query(`
    SELECT COUNT(*) AS count
      FROM information_schema.check_constraints
     WHERE constraint_schema = DATABASE()
       AND constraint_name LIKE '%rollback%empty%'
  `);
  if (
    !Array.isArray(rollbackGuardRows) ||
    Number(rollbackGuardRows[0]?.count) !== 0
  ) {
    throw new Error(
      'CRM merge rollback refusal left a persistent guard constraint behind.'
    );
  }
  await check(
    files.crmMerge.postflight,
    1,
    'CRM party merge post-use rollback refusal preserved contract'
  );
  try {
    await connection.query(files.crmPrivacy.rollback);
    throw new Error('CRM privacy rollback did not refuse non-empty evidence.');
  } catch (error) {
    if (error instanceof Error && error.message.includes('did not refuse'))
      throw error;
  }
  try {
    await connection.query(files.crmPrivacyV2.rollback);
    throw new Error(
      'CRM privacy family commitment rollback did not refuse used evidence.'
    );
  } catch (error) {
    if (error instanceof Error && error.message.includes('did not refuse'))
      throw error;
  }
  try {
    await connection.query(files.crmPrivacyReviews.rollback);
    throw new Error(
      'CRM privacy operation-review rollback did not refuse used evidence.'
    );
  } catch (error) {
    if (error instanceof Error && error.message.includes('did not refuse'))
      throw error;
  }
  await check(
    files.crmPrivacyReviews.postflight,
    1,
    'CRM privacy operation-review rollback refusal preserved contract'
  );
  await connection.query('DELETE FROM crm_party_privacy_operation_reviews');
  await connection.query(files.crmPrivacyReviews.rollback);
  await check(
    files.crmPrivacyReviews.postRollback,
    1,
    'CRM privacy operation-review rollback restored legacy table before preservation test'
  );
  await connection.query(`
    INSERT INTO crm_party_privacy_export_reviews (
      id, token_hash, request_id, party_id, subject_version, family_hash,
      actor_id, audit_correlation_id, expires_at
    ) VALUES (
      'legacy-preserved-row',
      'abababababababababababababababababababababababababababababababab',
      'legacy-preserved-request', 'party-1', 1,
      'cdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcd',
      'legacy-actor', 'legacy-audit', DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 1 HOUR)
    );
  `);
  await connection.query(adoptedCrmPrivacyOperationReviewsShape);
  await connection.query(files.crmPrivacyReviews.rollback);
  await check(
    files.crmPrivacyReviews.postRollback,
    1,
    'CRM privacy operation-review rollback preserves old evidence'
  );
  const [preservedLegacyRows] = await connection.query(
    `SELECT COUNT(*) AS count FROM crm_party_privacy_export_reviews WHERE id = 'legacy-preserved-row'`
  );
  if (
    !Array.isArray(preservedLegacyRows) ||
    Number(preservedLegacyRows[0]?.count) !== 1
  ) {
    throw new Error(
      'CRM privacy operation-review rollback erased exact legacy evidence.'
    );
  }
  await connection.query(
    'RENAME TABLE crm_party_privacy_export_reviews TO crm_party_privacy_export_reviews__0006_retired'
  );
  await connection.query(adoptedCrmPrivacyOperationReviewsShape);
  await connection.query(files.crmPrivacyReviews.rollback);
  await check(
    files.crmPrivacyReviews.postRollback,
    1,
    'CRM privacy operation-review rollback restores retired evidence'
  );
  const [preservedRetiredRows] = await connection.query(
    `SELECT COUNT(*) AS count FROM crm_party_privacy_export_reviews WHERE id = 'legacy-preserved-row'`
  );
  if (
    !Array.isArray(preservedRetiredRows) ||
    Number(preservedRetiredRows[0]?.count) !== 1
  ) {
    throw new Error(
      'CRM privacy operation-review rollback erased retired evidence.'
    );
  }
  await check(
    files.crmPrivacyV2.postflight,
    1,
    'CRM privacy family commitment rollback refusal preserved contract'
  );
  try {
    await connection.query(`
      INSERT INTO crm_addresses (id, line1, country_code)
      VALUES ('address-lowercase-country', '2 Analytical Engine Way', 'pl')
    `);
    throw new Error('CRM country-code uppercase check was not enforced.');
  } catch (error) {
    if (error instanceof Error && error.message.includes('not enforced')) {
      throw error;
    }
  }
  try {
    await connection.query(`
      INSERT INTO crm_party_relationships (
        id, source_party_id, target_party_id, relation_type
      ) VALUES ('relationship-self', 'party-1', 'party-1', 'self')
    `);
    throw new Error('CRM relationship self-reference check was not enforced.');
  } catch (error) {
    if (error instanceof Error && error.message.includes('not enforced')) {
      throw error;
    }
  }
  await connection.query(`
    DELETE FROM crm_party_legal_hold_state;
    DELETE FROM crm_party_privacy_action_fields;
    DELETE FROM crm_party_privacy_action_blockers;
    DELETE FROM crm_party_privacy_actions;
    DELETE FROM crm_party_merge_reviews;
    DELETE FROM crm_party_merge_redirects;
    UPDATE crm_interactions SET origin_party_id = NULL WHERE origin_party_id IS NOT NULL;
    UPDATE crm_parties SET state = 'active' WHERE state = 'merged';
    SET FOREIGN_KEY_CHECKS = 0;
    DROP TABLE IF EXISTS crm_party_privacy_operation_reviews;
    DROP TABLE IF EXISTS crm_party_privacy_operation_reviews__0006_rollback_retired;
    DROP TABLE IF EXISTS crm_party_privacy_export_reviews__0006_retired;
    DROP TABLE IF EXISTS crm_party_privacy_export_reviews;
    DROP TABLE IF EXISTS crm_party_legal_hold_state;
    DROP TABLE IF EXISTS crm_party_privacy_action_fields;
    DROP TABLE IF EXISTS crm_party_privacy_action_blockers;
    DROP TABLE IF EXISTS crm_party_privacy_actions;
    SET FOREIGN_KEY_CHECKS = 1;
  `);
  await connection.query(files.crmPrivacyReviews.rollback);
  await check(
    files.crmPrivacyReviews.postRollback,
    1,
    'CRM privacy operation-review empty rollback'
  );
  await connection.query(files.crmPrivacyV2.rollback);
  await check(
    files.crmPrivacyV2.postRollback,
    1,
    'CRM privacy family commitment empty rollback'
  );
  await connection.query(`
    DROP TABLE IF EXISTS crm_party_privacy_export_reviews;
    DROP TABLE IF EXISTS crm_party_privacy_export_reviews__0006_retired;
    DROP TABLE IF EXISTS crm_party_privacy_operation_reviews__0006_rollback_retired;
  `);
  await connection.query(adoptedCrmPrivacyOperationReviewsShape);
  await connection.query(files.crmPrivacyReviews.rollback);
  await check(
    files.crmPrivacyReviews.postRollback,
    1,
    'CRM privacy operation-review empty partial recovery'
  );
  await connection.query(`
    DROP TABLE IF EXISTS crm_party_privacy_operation_reviews;
    DROP TABLE IF EXISTS crm_party_privacy_operation_reviews__0006_rollback_retired;
    DROP TABLE IF EXISTS crm_party_privacy_export_reviews__0006_retired;
    DROP TABLE IF EXISTS crm_party_privacy_export_reviews;
  `);
  await connection.query(adoptedCrmPrivacyOperationReviewsShape);
  await connection.query(
    'RENAME TABLE crm_party_privacy_operation_reviews TO crm_party_privacy_operation_reviews__0006_rollback_retired'
  );
  await connection.query(files.crmPrivacyReviews.rollback);
  await check(
    files.crmPrivacyReviews.postRollback,
    1,
    'CRM privacy operation-review empty rollback-retired partial recovery'
  );
  await connection.query(`
    CREATE TABLE crm_party_privacy_actions (
      id VARCHAR(36) NOT NULL PRIMARY KEY,
      family_commitment VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL
    ) ENGINE=InnoDB
  `);
  await connection.query(files.crmPrivacyV2.rollback);
  await check(
    files.crmPrivacyV2.postRollback,
    1,
    'CRM privacy family commitment empty partial recovery'
  );
  await connection.query('DROP TABLE IF EXISTS crm_party_privacy_actions');
  await connection.query(`
    CREATE TABLE crm_party_privacy_actions (
      id VARCHAR(36) NOT NULL PRIMARY KEY
    ) ENGINE=InnoDB
  `);
  await connection.query(files.crmPrivacy.rollback);
  await check(
    files.crmPrivacy.postRollback,
    1,
    'CRM privacy rollback empty first-table partial recovery'
  );
  await connection.query(`
    CREATE TABLE crm_party_privacy_actions (
      id VARCHAR(36) NOT NULL PRIMARY KEY
    ) ENGINE=InnoDB;
    CREATE TABLE crm_party_privacy_action_blockers (
      action_id VARCHAR(36) NOT NULL,
      position INT NOT NULL,
      code VARCHAR(128) NOT NULL,
      PRIMARY KEY (action_id, position)
    ) ENGINE=InnoDB
  `);
  await connection.query(files.crmPrivacy.rollback);
  await check(
    files.crmPrivacy.postRollback,
    1,
    'CRM privacy rollback empty child-prefix partial recovery'
  );
  await connection.query(`
    CREATE TABLE crm_party_privacy_actions (
      id VARCHAR(36) NOT NULL PRIMARY KEY
    ) ENGINE=InnoDB;
    INSERT INTO crm_party_privacy_actions (id) VALUES ('partial-nonempty')
  `);
  try {
    await connection.query(files.crmPrivacy.rollback);
    throw new Error(
      'CRM privacy rollback did not refuse non-empty partial evidence.'
    );
  } catch (error) {
    if (error instanceof Error && error.message.includes('did not refuse'))
      throw error;
  }
  await connection.query(`
    SET FOREIGN_KEY_CHECKS = 0;
    DROP TABLE IF EXISTS crm_party_privacy_action_fields;
    DROP TABLE IF EXISTS crm_party_privacy_action_blockers;
    DROP TABLE IF EXISTS crm_party_privacy_operation_reviews__0006_rollback_retired;
    DROP TABLE IF EXISTS crm_party_privacy_export_reviews__0006_retired;
    DROP TABLE IF EXISTS crm_party_privacy_export_reviews;
    DROP TABLE IF EXISTS crm_party_legal_hold_state;
    DROP TABLE IF EXISTS crm_party_privacy_actions;
    SET FOREIGN_KEY_CHECKS = 1
  `);
  await connection.query(files.crmPrivacy.rollback);
  await check(
    files.crmPrivacy.postRollback,
    1,
    'CRM privacy lifecycle empty rollback'
  );
  await connection.query(files.crmMerge.rollback);
  await check(files.crmMerge.postRollback, 1, 'CRM party merge empty rollback');
  await connection.query(files.crmTimeline.rollback);
  await check(
    files.crmTimeline.postRollback,
    1,
    'CRM interaction request-id rollback'
  );
  await connection.query(files.crm.rollback);
  await check(files.crm.postRollback, 1, 'CRM directory rollback');
  await clearFixture();

  // Site-history adoption: a site migration can already own an identical
  // private directory. The package must reject replay but accept the exact
  // checked shape without using a package-ledger side effect.
  await connection.query(`
    CREATE TABLE site_locales (
      code VARCHAR(35) NOT NULL PRIMARY KEY
    ) ENGINE=InnoDB;
  `);
  await connection.query(adoptedCrmDirectoryShape);
  await check(files.crm.preflight, 0, 'CRM directory adoption preflight');
  await check(files.crm.postflight, 1, 'CRM directory adoption postflight');
  await clearFixture();

  // CRM:0002 adoption: an independently-authored installation may already
  // have the request-id column and contract. It must pass validation without
  // replaying the package ALTER TABLE artifact.
  await connection.query(`
    CREATE TABLE site_locales (
      code VARCHAR(35) NOT NULL PRIMARY KEY
    ) ENGINE=InnoDB;
  `);
  await connection.query(adoptedCrmDirectoryShape);
  await connection.query(`
    ALTER TABLE crm_interactions
      ADD COLUMN request_id VARCHAR(128)
        CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL AFTER correlation_id,
      ADD UNIQUE KEY crm_interactions_request_id_unique (request_id)
  `);
  await check(
    files.crmTimeline.preflight,
    0,
    'CRM interaction request-id adoption preflight'
  );
  await check(
    files.crmTimeline.postflight,
    1,
    'CRM interaction request-id adoption postflight'
  );
  await clearFixture();

  // CRM:0003 adoption: an independently-authored installation may already
  // own the exact merge redirect/review and origin-party shape.
  await connection.query(`
    CREATE TABLE site_locales (
      code VARCHAR(35) NOT NULL PRIMARY KEY
    ) ENGINE=InnoDB;
  `);
  await connection.query(adoptedCrmDirectoryShape);
  await connection.query(`
    ALTER TABLE crm_interactions
      ADD COLUMN request_id VARCHAR(128)
        CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL AFTER correlation_id,
      ADD UNIQUE KEY crm_interactions_request_id_unique (request_id)
  `);
  await connection.query(adoptedCrmMergeShape);
  await check(
    files.crmMerge.preflight,
    0,
    'CRM party merge adoption preflight'
  );
  await check(
    files.crmMerge.postflight,
    1,
    'CRM party merge adoption postflight'
  );
  await connection.query(adoptedCrmPrivacyShape);
  await check(
    files.crmPrivacy.preflight,
    0,
    'CRM privacy lifecycle adoption preflight'
  );
  await check(
    files.crmPrivacy.postflight,
    1,
    'CRM privacy lifecycle adoption postflight'
  );
  await connection.query(adoptedCrmPrivacyFamilyCommitmentShape);
  await check(
    files.crmPrivacyV2.preflight,
    0,
    'CRM privacy family commitment adoption preflight'
  );
  await check(
    files.crmPrivacyV2.postflight,
    1,
    'CRM privacy family commitment adoption postflight'
  );
  await connection.query('DROP TABLE crm_party_privacy_export_reviews');
  await connection.query(adoptedCrmPrivacyOperationReviewsShape);
  await check(
    files.crmPrivacyReviews.preflight,
    0,
    'CRM privacy operation-review adoption preflight'
  );
  await check(
    files.crmPrivacyReviews.postflight,
    1,
    'CRM privacy operation-review adoption postflight'
  );
  await check(
    files.crmPrivacyAdoption.postflight,
    1,
    'CRM combined privacy adoption postflight'
  );
  await connection.query(
    'ALTER TABLE crm_party_privacy_actions DROP CONSTRAINT crm_privacy_actions_family_commitment_ck'
  );
  await check(
    files.crmPrivacyAdoption.postflight,
    0,
    'CRM combined privacy adoption malformed retained 0004/0005 surface'
  );
  await connection.query(
    "ALTER TABLE crm_party_privacy_actions ADD CONSTRAINT crm_privacy_actions_family_commitment_ck CHECK (family_commitment REGEXP '^[0-9a-f]{64}$')"
  );
  await connection.query(
    'CREATE TABLE crm_party_privacy_export_reviews__0006_retired (id VARCHAR(36) NOT NULL PRIMARY KEY) ENGINE=InnoDB'
  );
  await check(
    files.crmPrivacyAdoption.postflight,
    0,
    'CRM combined privacy adoption retired-table refusal'
  );
  await connection.query(
    'DROP TABLE crm_party_privacy_export_reviews__0006_retired'
  );
  await connection.query(
    'CREATE TABLE crm_party_privacy_operation_reviews__0006_rollback_retired (id VARCHAR(36) NOT NULL PRIMARY KEY) ENGINE=InnoDB'
  );
  await check(
    files.crmPrivacyAdoption.postflight,
    0,
    'CRM combined privacy adoption rollback-retired-table refusal'
  );
  await clearFixture();

  // CRM:0003 must reject near-miss site history rather than trusting table
  // names alone: malformed binary fields, keys, checks, foreign keys, and
  // transactional engines all fail the exact postflight contract.
  const malformedCrmMergeAdoptions = [
    {
      label: 'wrong plan-hash collation',
      alter: `ALTER TABLE crm_party_merge_redirects MODIFY plan_hash VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL`
    },
    {
      label: 'missing review expiry index',
      alter:
        'DROP INDEX crm_party_merge_reviews_expiry_idx ON crm_party_merge_reviews'
    },
    {
      label: 'wrong review token index',
      alter:
        'DROP INDEX crm_party_merge_reviews_token_hash_unique ON crm_party_merge_reviews; CREATE INDEX crm_party_merge_reviews_token_hash_unique ON crm_party_merge_reviews (token_hash)'
    },
    {
      label: 'wrong origin foreign-key delete rule',
      alter:
        'ALTER TABLE crm_interactions DROP FOREIGN KEY crm_interactions_origin_party_fk; ALTER TABLE crm_interactions ADD CONSTRAINT crm_interactions_origin_party_fk FOREIGN KEY (origin_party_id) REFERENCES crm_parties(id) ON DELETE CASCADE ON UPDATE RESTRICT'
    },
    {
      label: 'wrong merge distinct-party check',
      alter:
        'ALTER TABLE crm_party_merge_reviews DROP CONSTRAINT crm_party_merge_reviews_distinct_parties_ck; ALTER TABLE crm_party_merge_reviews ADD CONSTRAINT crm_party_merge_reviews_distinct_parties_ck CHECK (1 = 1)'
    },
    {
      label: 'non-transactional redirect engine',
      alter:
        'ALTER TABLE crm_party_merge_redirects DROP FOREIGN KEY crm_party_merge_redirects_loser_fk; ALTER TABLE crm_party_merge_redirects DROP FOREIGN KEY crm_party_merge_redirects_survivor_fk; ALTER TABLE crm_party_merge_redirects ENGINE=MyISAM'
    }
  ];
  for (const malformed of malformedCrmMergeAdoptions) {
    await connection.query(`
      CREATE TABLE site_locales (
        code VARCHAR(35) NOT NULL PRIMARY KEY
      ) ENGINE=InnoDB;
    `);
    await connection.query(adoptedCrmDirectoryShape);
    await connection.query(`
      ALTER TABLE crm_interactions
        ADD COLUMN request_id VARCHAR(128)
          CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
        ADD UNIQUE KEY crm_interactions_request_id_unique (request_id)
    `);
    await connection.query(adoptedCrmMergeShape);
    await connection.query(malformed.alter);
    await check(
      files.crmMerge.postflight,
      0,
      `CRM party merge adoption ${malformed.label}`
    );
    await clearFixture();
  }

  // CRM:0004 must reject near-miss adoption rather than trusting table names:
  // malformed hash collations, extra restrictive constraints/indexes/FKs,
  // missing ordered indexes, weakened legal-hold checks, and non-transactional
  // owned tables all fail exact postflight.
  const malformedCrmPrivacyAdoptions = [
    {
      label: 'wrong action hash collation',
      alter: `ALTER TABLE crm_party_privacy_actions MODIFY request_hash VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL`
    },
    {
      label: 'wrong blocker code collation',
      alter: `ALTER TABLE crm_party_privacy_action_blockers MODIFY code VARCHAR(128) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL`
    },
    {
      label: 'missing action party index',
      alter:
        'ALTER TABLE crm_party_privacy_actions DROP FOREIGN KEY crm_party_privacy_actions_party_fk; DROP INDEX crm_privacy_actions_party_created_idx ON crm_party_privacy_actions; ALTER TABLE crm_party_privacy_actions ADD CONSTRAINT crm_party_privacy_actions_party_fk FOREIGN KEY (party_id) REFERENCES crm_parties(id) ON DELETE RESTRICT ON UPDATE RESTRICT'
    },
    {
      label: 'extra restrictive action check',
      alter:
        "ALTER TABLE crm_party_privacy_actions ADD CONSTRAINT unrelated_legacy_actor_ck CHECK (actor_id <> 'legacy-user')"
    },
    {
      label: 'extra action index',
      alter:
        'CREATE INDEX crm_privacy_actions_legacy_actor_idx ON crm_party_privacy_actions (actor_id)'
    },
    {
      label: 'extra action foreign key',
      alter:
        'ALTER TABLE crm_party_privacy_actions ADD CONSTRAINT crm_privacy_actions_legacy_party_fk FOREIGN KEY (party_id) REFERENCES crm_parties(id) ON DELETE RESTRICT ON UPDATE RESTRICT'
    },
    {
      label: 'wrong legal-hold consistency check',
      alter:
        'ALTER TABLE crm_party_legal_hold_state DROP CONSTRAINT crm_legal_hold_release_consistency_ck; ALTER TABLE crm_party_legal_hold_state ADD CONSTRAINT crm_legal_hold_release_consistency_ck CHECK (1 = 1)'
    },
    {
      label: 'missing export expiry index',
      alter:
        'DROP INDEX crm_privacy_export_reviews_expiry_idx ON crm_party_privacy_export_reviews'
    },
    {
      label: 'non-transactional export-review engine',
      alter:
        'ALTER TABLE crm_party_privacy_export_reviews DROP FOREIGN KEY crm_party_privacy_export_reviews_party_fk; ALTER TABLE crm_party_privacy_export_reviews ENGINE=MyISAM'
    }
  ];
  for (const malformed of malformedCrmPrivacyAdoptions) {
    await connection.query(`
      CREATE TABLE site_locales (
        code VARCHAR(35) NOT NULL PRIMARY KEY
      ) ENGINE=InnoDB;
    `);
    await connection.query(adoptedCrmDirectoryShape);
    await connection.query(`
      ALTER TABLE crm_interactions
        ADD COLUMN request_id VARCHAR(128)
          CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
        ADD UNIQUE KEY crm_interactions_request_id_unique (request_id)
    `);
    await connection.query(adoptedCrmMergeShape);
    await connection.query(adoptedCrmPrivacyShape);
    await connection.query(malformed.alter);
    await check(
      files.crmPrivacy.postflight,
      0,
      `CRM privacy lifecycle adoption ${malformed.label}`
    );
    await clearFixture();
  }

  const malformedCrmPrivacyFamilyAdoptions = [
    {
      label: 'wrong family commitment collation',
      alter: `ALTER TABLE crm_party_privacy_actions MODIFY family_commitment VARCHAR(64) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL`
    },
    {
      label: 'missing family commitment check',
      alter:
        'ALTER TABLE crm_party_privacy_actions DROP CONSTRAINT crm_privacy_actions_family_commitment_ck'
    },
    {
      label: 'extra family commitment check',
      alter:
        "ALTER TABLE crm_party_privacy_actions ADD CONSTRAINT crm_privacy_actions_legacy_family_ck CHECK (family_commitment <> 'legacy-family')"
    },
    {
      label: 'extra family commitment index',
      alter:
        'CREATE INDEX crm_privacy_actions_family_commitment_idx ON crm_party_privacy_actions (family_commitment)'
    },
    {
      label: 'extra family commitment foreign key',
      alter:
        'ALTER TABLE crm_party_privacy_actions ADD CONSTRAINT crm_privacy_actions_family_party_fk FOREIGN KEY (party_id) REFERENCES crm_parties(id) ON DELETE RESTRICT ON UPDATE RESTRICT'
    },
    {
      label: 'non-transactional privacy action engine',
      alter:
        'ALTER TABLE crm_party_privacy_action_blockers DROP FOREIGN KEY crm_party_privacy_action_blockers_action_fk; ALTER TABLE crm_party_privacy_action_fields DROP FOREIGN KEY crm_party_privacy_action_fields_action_fk; ALTER TABLE crm_party_privacy_actions DROP FOREIGN KEY crm_party_privacy_actions_party_fk; ALTER TABLE crm_party_privacy_actions ENGINE=MyISAM'
    }
  ];
  for (const malformed of malformedCrmPrivacyFamilyAdoptions) {
    await connection.query(`
      CREATE TABLE site_locales (
        code VARCHAR(35) NOT NULL PRIMARY KEY
      ) ENGINE=InnoDB;
    `);
    await connection.query(adoptedCrmDirectoryShape);
    await connection.query(`
      ALTER TABLE crm_interactions
        ADD COLUMN request_id VARCHAR(128)
          CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
        ADD UNIQUE KEY crm_interactions_request_id_unique (request_id)
    `);
    await connection.query(adoptedCrmMergeShape);
    await connection.query(adoptedCrmPrivacyShape);
    await connection.query(adoptedCrmPrivacyFamilyCommitmentShape);
    await connection.query(malformed.alter);
    await check(
      files.crmPrivacyV2.postflight,
      0,
      `CRM privacy family commitment adoption ${malformed.label}`
    );
    await clearFixture();
  }

  // CRM:0006 preflight must reject any legacy review evidence or near-miss
  // legacy contract before it can drop the old table.
  const malformedCrmPrivacyReviewPreflights = [
    {
      label: 'preexisting retired handoff table',
      alter:
        'RENAME TABLE crm_party_privacy_export_reviews TO crm_party_privacy_export_reviews__0006_retired'
    },
    {
      label: 'preexisting rollback-retired handoff table',
      alter:
        'CREATE TABLE crm_party_privacy_operation_reviews__0006_rollback_retired (id VARCHAR(36) NOT NULL PRIMARY KEY) ENGINE=InnoDB'
    },
    {
      label: 'non-empty legacy review table',
      alter: `INSERT INTO crm_party_privacy_export_reviews (
        id, token_hash, request_id, party_id, subject_version, family_hash,
        actor_id, audit_correlation_id, expires_at
      ) VALUES (
        'legacy-review-row',
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'legacy-review-request', 'party-1', 1,
        'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'legacy-actor', 'legacy-audit', DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 1 HOUR)
      )`
    },
    {
      label: 'wrong legacy token collation',
      alter:
        'ALTER TABLE crm_party_privacy_export_reviews MODIFY token_hash VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL'
    },
    {
      label: 'missing legacy expiry index',
      alter:
        'DROP INDEX crm_privacy_export_reviews_expiry_idx ON crm_party_privacy_export_reviews'
    },
    {
      label: 'wrong legacy foreign-key rule',
      alter:
        'ALTER TABLE crm_party_privacy_export_reviews DROP FOREIGN KEY crm_party_privacy_export_reviews_party_fk; ALTER TABLE crm_party_privacy_export_reviews ADD CONSTRAINT crm_party_privacy_export_reviews_party_fk FOREIGN KEY (party_id) REFERENCES crm_parties(id) ON DELETE CASCADE ON UPDATE RESTRICT'
    },
    {
      label: 'extra legacy check',
      alter:
        "ALTER TABLE crm_party_privacy_export_reviews ADD CONSTRAINT crm_privacy_export_reviews_legacy_check CHECK (actor_id <> 'legacy-actor')"
    },
    {
      label: 'non-transactional legacy engine',
      alter:
        'ALTER TABLE crm_party_privacy_export_reviews DROP FOREIGN KEY crm_party_privacy_export_reviews_party_fk; ALTER TABLE crm_party_privacy_export_reviews ENGINE=MyISAM'
    }
  ];
  for (const malformed of malformedCrmPrivacyReviewPreflights) {
    await connection.query(`
      CREATE TABLE site_locales (
        code VARCHAR(35) NOT NULL PRIMARY KEY
      ) ENGINE=InnoDB;
    `);
    await connection.query(adoptedCrmDirectoryShape);
    await connection.query(`
      INSERT INTO crm_parties (id, kind)
      VALUES ('party-1', 'person');
    `);
    await connection.query(`
      ALTER TABLE crm_interactions
        ADD COLUMN request_id VARCHAR(128)
          CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
        ADD UNIQUE KEY crm_interactions_request_id_unique (request_id)
    `);
    await connection.query(adoptedCrmMergeShape);
    await connection.query(adoptedCrmPrivacyShape);
    await connection.query(adoptedCrmPrivacyFamilyCommitmentShape);
    await connection.query(malformed.alter);
    await check(
      files.crmPrivacyReviews.preflight,
      0,
      `CRM privacy operation-review preflight ${malformed.label}`
    );
    const [replacementTables] = await connection.query(`
      SELECT table_name
        FROM information_schema.tables
       WHERE table_schema = DATABASE()
         AND table_name = 'crm_party_privacy_operation_reviews'
    `);
    if (Array.isArray(replacementTables) && replacementTables.length !== 0) {
      throw new Error(
        `CRM privacy operation-review preflight mutated the database for ${malformed.label}.`
      );
    }
    await clearFixture();
  }

  // CRM:0006 postflight must reject near-miss replacement ledgers rather than
  // trusting the new table name alone.
  const malformedCrmPrivacyReviewAdoptions = [
    {
      label: 'wrong operation collation',
      alter:
        'ALTER TABLE crm_party_privacy_operation_reviews MODIFY operation VARCHAR(16) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL'
    },
    {
      label: 'wrong request-hash collation',
      alter:
        'ALTER TABLE crm_party_privacy_operation_reviews MODIFY request_hash VARCHAR(64) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL'
    },
    {
      label: 'weakened operation check',
      alter:
        "ALTER TABLE crm_party_privacy_operation_reviews DROP CONSTRAINT crm_privacy_operation_reviews_operation_ck; ALTER TABLE crm_party_privacy_operation_reviews ADD CONSTRAINT crm_privacy_operation_reviews_operation_ck CHECK (operation IN ('export'))"
    },
    {
      label: 'missing request-id unique index',
      alter:
        'DROP INDEX crm_privacy_operation_reviews_request_id_unique ON crm_party_privacy_operation_reviews'
    },
    {
      label: 'wrong party-operation-created index',
      alter:
        'ALTER TABLE crm_party_privacy_operation_reviews DROP FOREIGN KEY crm_party_privacy_operation_reviews_party_fk; DROP INDEX crm_privacy_operation_reviews_party_operation_created_idx ON crm_party_privacy_operation_reviews; CREATE INDEX crm_privacy_operation_reviews_party_operation_created_idx ON crm_party_privacy_operation_reviews (party_id, operation, created_at); ALTER TABLE crm_party_privacy_operation_reviews ADD CONSTRAINT crm_party_privacy_operation_reviews_party_fk FOREIGN KEY (party_id) REFERENCES crm_parties(id) ON DELETE RESTRICT ON UPDATE RESTRICT'
    },
    {
      label: 'wrong party foreign-key rule',
      alter:
        'ALTER TABLE crm_party_privacy_operation_reviews DROP FOREIGN KEY crm_party_privacy_operation_reviews_party_fk; ALTER TABLE crm_party_privacy_operation_reviews ADD CONSTRAINT crm_party_privacy_operation_reviews_party_fk FOREIGN KEY (party_id) REFERENCES crm_parties(id) ON DELETE CASCADE ON UPDATE RESTRICT'
    },
    {
      label: 'extra replacement check',
      alter:
        "ALTER TABLE crm_party_privacy_operation_reviews ADD CONSTRAINT crm_privacy_operation_reviews_extra_ck CHECK (actor_id <> 'legacy-actor')"
    },
    {
      label: 'extra replacement index',
      alter:
        'CREATE INDEX crm_privacy_operation_reviews_actor_idx ON crm_party_privacy_operation_reviews (actor_id)'
    },
    {
      label: 'non-transactional replacement engine',
      alter:
        'ALTER TABLE crm_party_privacy_operation_reviews DROP FOREIGN KEY crm_party_privacy_operation_reviews_party_fk; ALTER TABLE crm_party_privacy_operation_reviews ENGINE=MyISAM'
    }
  ];
  for (const malformed of malformedCrmPrivacyReviewAdoptions) {
    await connection.query(`
      CREATE TABLE site_locales (
        code VARCHAR(35) NOT NULL PRIMARY KEY
      ) ENGINE=InnoDB;
    `);
    await connection.query(adoptedCrmDirectoryShape);
    await connection.query(`
      ALTER TABLE crm_interactions
        ADD COLUMN request_id VARCHAR(128)
          CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
        ADD UNIQUE KEY crm_interactions_request_id_unique (request_id)
    `);
    await connection.query(adoptedCrmMergeShape);
    await connection.query(adoptedCrmPrivacyShape);
    await connection.query(adoptedCrmPrivacyFamilyCommitmentShape);
    await connection.query(adoptedCrmPrivacyOperationReviewsShape);
    await connection.query('DROP TABLE crm_party_privacy_export_reviews');
    await connection.query(malformed.alter);
    await check(
      files.crmPrivacyReviews.postflight,
      0,
      `CRM privacy operation-review adoption ${malformed.label}`
    );
    await clearFixture();
  }

  // The timeline extension must reject independently-authored near misses:
  // no column, wrong type/length, wrong collation, missing/non-unique/wrong
  // request-id index, and a non-transactional interaction table.
  const malformedCrmTimelineAdoptions = [
    {
      label: 'missing request-id column',
      alter: ''
    },
    {
      label: 'wrong request-id length',
      alter: `
        ALTER TABLE crm_interactions
          ADD COLUMN request_id VARCHAR(127)
            CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
          ADD UNIQUE KEY crm_interactions_request_id_unique (request_id)
      `
    },
    {
      label: 'wrong request-id collation',
      alter: `
        ALTER TABLE crm_interactions
          ADD COLUMN request_id VARCHAR(128)
            CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NULL,
          ADD UNIQUE KEY crm_interactions_request_id_unique (request_id)
      `
    },
    {
      label: 'missing request-id unique index',
      alter: `
        ALTER TABLE crm_interactions
          ADD COLUMN request_id VARCHAR(128)
            CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL
      `
    },
    {
      label: 'non-unique request-id index',
      alter: `
        ALTER TABLE crm_interactions
          ADD COLUMN request_id VARCHAR(128)
            CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
          ADD INDEX crm_interactions_request_id_unique (request_id)
      `
    },
    {
      label: 'wrong request-id unique index column',
      alter: `
        ALTER TABLE crm_interactions
          ADD COLUMN request_id VARCHAR(128)
            CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
          ADD UNIQUE KEY crm_interactions_request_id_unique (id)
      `
    },
    {
      label: 'non-transactional interaction table',
      alter: `
        ALTER TABLE crm_interactions
          DROP FOREIGN KEY crm_interactions_party_fk,
          DROP FOREIGN KEY crm_interactions_locale_fk;
        ALTER TABLE crm_interactions ENGINE=MyISAM
      `
    }
  ];
  for (const malformed of malformedCrmTimelineAdoptions) {
    await connection.query(`
      CREATE TABLE site_locales (
        code VARCHAR(35) NOT NULL PRIMARY KEY
      ) ENGINE=InnoDB;
    `);
    await connection.query(adoptedCrmDirectoryShape);
    if (malformed.alter) {
      await connection.query(malformed.alter);
    }
    await check(
      files.crmTimeline.postflight,
      0,
      `CRM interaction request-id adoption ${malformed.label}`
    );
    await clearFixture();
  }

  // Malformed site-history adoption must not pass merely because the table
  // names exist. These variants derive from the independently-authored site
  // shape, never from the package migration artifact.
  const malformedCrmAdoptions = [
    {
      label: 'missing source lookup index',
      alter:
        'DROP INDEX crm_party_sources_source_key_unique ON crm_party_sources'
    },
    {
      label: 'wrong ordered timeline index',
      alter:
        'ALTER TABLE crm_interactions DROP FOREIGN KEY crm_interactions_party_fk; DROP INDEX crm_interactions_party_timeline_idx ON crm_interactions; CREATE INDEX crm_interactions_party_timeline_idx ON crm_interactions (party_id, id, occurred_at); ALTER TABLE crm_interactions ADD CONSTRAINT crm_interactions_party_fk FOREIGN KEY (party_id) REFERENCES crm_parties(id) ON DELETE CASCADE ON UPDATE RESTRICT'
    },
    {
      label: 'wrong party state default',
      alter: "ALTER TABLE crm_parties ALTER state SET DEFAULT 'restricted'"
    },
    {
      label: 'non-transactional relationship engine',
      alter:
        'ALTER TABLE crm_party_relationships DROP FOREIGN KEY crm_relationship_source_fk; ALTER TABLE crm_party_relationships DROP FOREIGN KEY crm_relationship_target_fk; ALTER TABLE crm_party_relationships ENGINE=MyISAM'
    },
    {
      label: 'wrong foreign key delete rule',
      alter:
        'ALTER TABLE crm_party_names DROP FOREIGN KEY crm_party_names_party_fk; ALTER TABLE crm_party_names ADD CONSTRAINT crm_party_names_party_fk FOREIGN KEY (party_id) REFERENCES crm_parties(id) ON DELETE RESTRICT ON UPDATE RESTRICT'
    },
    {
      label: 'wrong foreign key target',
      alter:
        'ALTER TABLE crm_party_names DROP FOREIGN KEY crm_party_names_party_fk; ALTER TABLE crm_party_names ADD CONSTRAINT crm_party_names_party_fk FOREIGN KEY (party_id) REFERENCES crm_addresses(id) ON DELETE CASCADE ON UPDATE RESTRICT'
    },
    {
      label: 'wrong self-relationship check clause',
      alter:
        'ALTER TABLE crm_party_relationships DROP CONSTRAINT crm_relationship_distinct_parties_ck; ALTER TABLE crm_party_relationships ADD CONSTRAINT crm_relationship_distinct_parties_ck CHECK (1 = 1)'
    },
    {
      label: 'weakened self-relationship check clause',
      alter:
        'ALTER TABLE crm_party_relationships DROP CONSTRAINT crm_relationship_distinct_parties_ck; ALTER TABLE crm_party_relationships ADD CONSTRAINT crm_relationship_distinct_parties_ck CHECK (1 OR source_party_id <> target_party_id)'
    }
  ];
  for (const malformed of malformedCrmAdoptions) {
    await connection.query(`
      CREATE TABLE site_locales (
        code VARCHAR(35) NOT NULL PRIMARY KEY
      ) ENGINE=InnoDB;
    `);
    await connection.query(adoptedCrmDirectoryShape);
    await connection.query(malformed.alter);
    await check(
      files.crm.postflight,
      0,
      `CRM directory adoption ${malformed.label}`
    );
    await clearFixture();
  }

  // CRM preflight refuses an incompatible locale prerequisite before applying
  // any owned table. It protects the locale FKs from a later partial failure.
  await connection.query(`
    CREATE TABLE site_locales (
      code VARCHAR(36) NOT NULL PRIMARY KEY
    ) ENGINE=MyISAM;
  `);
  await check(
    files.crm.preflight,
    0,
    'CRM directory incompatible locale prerequisite'
  );
  await clearFixture();

  // People 0001 only adds an index to a table the site baseline creates. A
  // fresh apply must work, and a site whose generated baseline already
  // declares the index must be refused by apply (never replayed) yet pass the
  // ordinary postflight, which is the proof site-history adoption runs.
  const peopleBaseline = (index) => `
    CREATE TABLE team_members (
      id VARCHAR(36) NOT NULL PRIMARY KEY,
      locale VARCHAR(35) NOT NULL,
      sort_order INT NOT NULL DEFAULT 0
      ${index ? `, ${index}` : ''}
    ) ENGINE=InnoDB;
  `;
  await connection.query(peopleBaseline(''));
  await check(files.people.preflight, 1, 'People fresh preflight');
  await check(files.people.postflight, 0, 'People pre-apply postflight');
  await connection.query(files.people.apply);
  await check(files.people.postflight, 1, 'People fresh postflight');
  await connection.query(files.people.rollback);
  await check(files.people.postRollback, 1, 'People rollback');
  await clearFixture();

  await connection.query(
    peopleBaseline('KEY team_locale_order_idx (locale, sort_order)')
  );
  await check(files.people.preflight, 0, 'People adoption preflight refusal');
  await check(files.people.postflight, 1, 'People adoption postflight');
  await clearFixture();

  for (const malformed of [
    {
      label: 'reversed column order',
      index: 'KEY team_locale_order_idx (sort_order, locale)'
    },
    {
      label: 'extra column',
      index: 'KEY team_locale_order_idx (locale, sort_order, id)'
    },
    { label: 'locale only', index: 'KEY team_locale_order_idx (locale)' }
  ]) {
    await connection.query(peopleBaseline(malformed.index));
    await check(
      files.people.postflight,
      0,
      `People adoption ${malformed.label}`
    );
    await clearFixture();
  }

  // Collections schema version 9: fresh apply, clean rollback, and guarded
  // rollback refusal while collection records, publications, or protected
  // media-usage evidence remain. Each refusal must preserve both tables and
  // their rows.
  await clearFixture();
  await createCollectionsPrerequisites();
  await check(files.collections.preflight, 1, 'Collections fresh preflight');
  await connection.query(files.collections.apply);
  await check(files.collections.postflight, 1, 'Collections fresh postflight');
  await connection.query(files.collections.rollback);
  await check(files.collections.postRollback, 1, 'Collections empty rollback');
  await check(
    files.collections.postflight,
    0,
    'Collections rolled-back postflight'
  );

  await clearFixture();
  await createCollectionsPrerequisites();
  await check(files.collections.preflight, 1, 'Collections re-apply preflight');
  await connection.query(files.collections.apply);
  await check(
    files.collections.postflight,
    1,
    'Collections re-apply postflight'
  );
  await connection.query(`
    INSERT INTO collection_records (
      id, collection_id, locale, translation_group_id, title, tags, payload
    ) VALUES (
      'collection-record-1', 'posts', 'en', 'collection-group-1',
      'Collection record', JSON_ARRAY(), JSON_OBJECT()
    )
  `);
  await expectCollectionsRollbackRefused(
    'Collections rollback with a collection record'
  );
  await assertCollectionsTablesPresent('Collections refused record rollback', [
    ['collection_records', 1],
    ['collection_publications', 0]
  ]);
  await check(
    files.collections.postflight,
    1,
    'Collections postflight after refused record rollback'
  );

  await clearFixture();
  await createCollectionsPrerequisites();
  await connection.query(files.collections.apply);
  await connection.query(`
    INSERT INTO collection_records (
      id, collection_id, locale, translation_group_id, title, tags, payload
    ) VALUES (
      'collection-record-1', 'posts', 'en', 'collection-group-1',
      'Collection record', JSON_ARRAY(), JSON_OBJECT()
    );
    INSERT INTO collection_publications (
      id, record_id, collection_id, locale, title, tags, snapshot
    ) VALUES (
      'collection-publication-1', 'collection-record-1', 'posts', 'en',
      'Collection publication', JSON_ARRAY(), JSON_OBJECT()
    )
  `);
  await expectCollectionsRollbackRefused(
    'Collections rollback with a collection publication'
  );
  await assertCollectionsTablesPresent(
    'Collections refused publication rollback',
    [
      ['collection_records', 1],
      ['collection_publications', 1]
    ]
  );
  await check(
    files.collections.postflight,
    1,
    'Collections postflight after refused publication rollback'
  );

  await clearFixture();
  await createCollectionsPrerequisites();
  await connection.query(files.collections.apply);
  await connection.query(`
    INSERT INTO media_usages (id, media_id, owner_type, owner_id, field)
    VALUES (
      'collection-media-usage-1', 'media-1', 'collection_record',
      'collection-record-1', 'payload.cover'
    )
  `);
  await expectCollectionsRollbackRefused(
    'Collections rollback with collection media usage'
  );
  await assertCollectionsTablesPresent(
    'Collections refused media-usage rollback',
    [
      ['collection_records', 0],
      ['collection_publications', 0]
    ]
  );
  const [collectionMediaUsageRows] = await connection.query(`
    SELECT COUNT(*) AS count
      FROM media_usages
     WHERE owner_type = 'collection_record'
  `);
  if (
    !Array.isArray(collectionMediaUsageRows) ||
    Number(collectionMediaUsageRows[0]?.count) !== 1
  ) {
    throw new Error(
      'Collections refused media-usage rollback did not preserve its media usage row.'
    );
  }
  await check(
    files.collections.postflight,
    1,
    'Collections postflight after refused media-usage rollback'
  );

  // A site table referencing the collection tables refuses the rollback
  // before either table is dropped.
  await clearFixture();
  await createCollectionsPrerequisites();
  await connection.query(files.collections.apply);
  await connection.query(`
    CREATE TABLE site_collection_links (
      id VARCHAR(36) NOT NULL PRIMARY KEY,
      record_id VARCHAR(36) NOT NULL,
      CONSTRAINT site_collection_links_record_fk
        FOREIGN KEY (record_id) REFERENCES collection_records (id)
    ) ENGINE=InnoDB
  `);
  await expectCollectionsRollbackRefused(
    'Collections rollback with a referencing site table'
  );
  await assertCollectionsTablesPresent(
    'Collections refused referenced rollback',
    [
      ['collection_records', 0],
      ['collection_publications', 0]
    ]
  );
  await connection.query('DROP TABLE site_collection_links');

  // A prefix index cannot stand in for a unique slug index.
  await clearFixture();
  await createCollectionsPrerequisites();
  await connection.query(files.collections.apply);
  await connection.query(`
    ALTER TABLE collection_records
      DROP INDEX collection_records_slug_unique,
      ADD CONSTRAINT collection_records_slug_unique
        UNIQUE (collection_id, locale, slug(1))
  `);
  await check(
    files.collections.postflight,
    0,
    'Collections postflight with a prefix slug index'
  );

  // Site-history adoption: the reference site's generated drizzle migration
  // creates the same collection tables and passes the package postflight
  // without replaying the package SQL.
  await clearFixture();
  await createCollectionsPrerequisites();
  await connection.query(files.collections.referenceSite);
  await check(
    files.collections.preflight,
    0,
    'Collections reference-site adoption preflight'
  );
  await check(
    files.collections.postflight,
    1,
    'Collections reference-site adoption postflight'
  );
  await clearFixture();

  // Schedule and worker-heartbeat schema version 10: fresh apply, exact
  // defaults, clean rollback without a preservation guard, malformed-shape
  // refusal, and site-history adoption from the generated migration.
  await clearFixture();
  await createSchedulePrerequisites();
  await check(files.schedule.preflight, 1, 'Schedule fresh preflight');
  // A schedule from before the upgrade passed translation review when it was
  // scheduled, so it reads as acknowledged.
  await connection.query(`
    INSERT INTO page_publication_schedules (id) VALUES ('schedule-1')
  `);
  await connection.query(files.schedule.apply);
  await check(files.schedule.postflight, 1, 'Schedule fresh postflight');
  const [scheduleDefaults] = await connection.query(`
    SELECT version, review_acknowledged
      FROM page_publication_schedules
     WHERE id = 'schedule-1'
  `);
  if (
    !Array.isArray(scheduleDefaults) ||
    Number(scheduleDefaults[0]?.version) !== 0 ||
    Number(scheduleDefaults[0]?.review_acknowledged) !== 1
  ) {
    throw new Error(
      'An existing schedule did not take version 0 and an acknowledged review.'
    );
  }
  await connection.query(`
    INSERT INTO worker_heartbeats (queue, worker_id, runtime, seen_at)
    VALUES ('publication', 'worker-1', 'process', CURRENT_TIMESTAMP)
  `);
  await connection.query(files.schedule.rollback);
  await check(files.schedule.postRollback, 1, 'Schedule rollback');
  await check(files.schedule.postflight, 0, 'Schedule rolled-back postflight');

  await clearFixture();
  await createSchedulePrerequisites();
  await check(files.schedule.preflight, 1, 'Schedule re-apply preflight');
  await connection.query(files.schedule.apply);
  await check(files.schedule.postflight, 1, 'Schedule re-apply postflight');
  await connection.query(`
    ALTER TABLE page_publication_schedules
      MODIFY COLUMN version INT NOT NULL DEFAULT 5
  `);
  await check(
    files.schedule.postflight,
    0,
    'Schedule postflight with wrong version default'
  );
  await clearFixture();

  await clearFixture();
  await createSchedulePrerequisites();
  await connection.query(files.schedule.referenceSite);
  await check(
    files.schedule.preflight,
    0,
    'Schedule reference-site adoption preflight'
  );
  await check(
    files.schedule.postflight,
    1,
    'Schedule reference-site adoption postflight'
  );
  await clearFixture();

  // News configuration: the values are copied out of site_configuration while
  // the legacy columns stay for one release, but they remain the source of
  // truth: every release that ships with them writes them. The rollback with
  // them present only drops the table, and refuses to drop the only copy of
  // custom values when they are gone.
  const readNews = async (sql) => {
    const [rows] = await connection.query(sql);
    return JSON.stringify(rows);
  };
  const expectRows = async (sql, expected, label) => {
    const actual = await readNews(sql);
    if (actual !== JSON.stringify(expected)) {
      throw new Error(
        `${label} returned ${actual}; expected ${JSON.stringify(expected)}.`
      );
    }
  };
  const newsRow =
    'SELECT id, enabled, slug FROM news_configuration ORDER BY id';
  const legacyRow =
    'SELECT id, news_enabled, news_slug FROM site_configuration ORDER BY id';
  const newsTableCount =
    "SELECT COUNT(*) AS total FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'news_configuration'";

  // Columns present: copy, verify, then roll back after a write the previous
  // release makes to the legacy columns alone.
  await connection.query(legacySiteConfigurationShape);
  await connection.query(
    "INSERT INTO site_configuration (id, news_enabled, news_slug) VALUES ('site', 1, 'bulletin')"
  );
  await check(
    files.newsConfiguration.preflight,
    1,
    'News configuration preflight'
  );
  await connection.query(files.newsConfiguration.apply);
  await check(
    files.newsConfiguration.postflight,
    1,
    'News configuration postflight'
  );
  await expectRows(
    newsRow,
    [{ id: 'site', enabled: 1, slug: 'bulletin' }],
    'News configuration copy'
  );
  await check(
    files.newsConfiguration.preflight,
    0,
    'News configuration preflight on a repeat'
  );
  await connection.query(
    "UPDATE site_configuration SET news_slug = 'drifted' WHERE id = 'site'"
  );
  await check(
    files.newsConfiguration.postflight,
    0,
    'News configuration postflight with a value it does not hold'
  );
  await connection.query(
    "UPDATE site_configuration SET news_slug = 'bulletin' WHERE id = 'site'"
  );
  await check(
    files.newsConfiguration.postflight,
    1,
    'News configuration postflight after restoring the value'
  );
  // The released 0.10.0 writes only the legacy columns; a write after this
  // release copied them must survive the rollback. Copying the stale News row
  // back would revert it.
  await connection.query(
    "UPDATE site_configuration SET news_enabled = 0, news_slug = 'journal', lock_version = lock_version + 1 WHERE id = 'site'"
  );
  await check(
    files.newsConfiguration.postflight,
    0,
    'News configuration postflight with a legacy-only write it does not hold'
  );
  await connection.query(files.newsConfiguration.rollback);
  await check(
    files.newsConfiguration.postRollback,
    1,
    'News configuration rollback'
  );
  await expectRows(
    legacyRow,
    [{ id: 'site', news_enabled: 0, news_slug: 'journal' }],
    'Legacy columns after a legacy-only write and the rollback'
  );
  await expectRows(
    newsTableCount,
    [{ total: 0 }],
    'News table dropped with the legacy columns present'
  );

  await clearFixture();

  // The upsert relies on a primary key on id.
  await connection.query(legacySiteConfigurationShape);
  await connection.query(files.newsConfiguration.apply);
  await connection.query('ALTER TABLE news_configuration DROP PRIMARY KEY');
  await check(
    files.newsConfiguration.postflight,
    0,
    'News postflight without the primary key'
  );

  await clearFixture();

  // Columns absent with default values: the rollback drops the table.
  await connection.query(droppedLegacySiteConfigurationShape);
  await connection.query(files.newsConfiguration.apply);
  await connection.query(
    "INSERT INTO news_configuration (id, enabled, slug) VALUES ('site', 1, 'news')"
  );
  await connection.query(files.newsConfiguration.rollback);
  await check(
    files.newsConfiguration.postRollback,
    1,
    'News rollback with default values'
  );
  await expectRows(
    newsTableCount,
    [{ total: 0 }],
    'News table dropped over default values'
  );

  await clearFixture();

  // Columns absent with custom values: the rollback refuses and keeps them.
  await connection.query(droppedLegacySiteConfigurationShape);
  await connection.query(files.newsConfiguration.apply);
  await connection.query(
    "INSERT INTO news_configuration (id, enabled, slug) VALUES ('site', 0, 'journal')"
  );
  await expectNewsRollbackRefused(
    'News rollback without the legacy columns and custom values'
  );
  await expectRows(
    newsRow,
    [{ id: 'site', enabled: 0, slug: 'journal' }],
    'News configuration kept by the refused rollback'
  );

  await clearFixture();

  // A site_configuration collation other than the database default would make
  // every comparison fail with ER_CANT_AGGREGATE_2COLLATIONS; refuse before
  // creating anything and name both collations.
  const [databaseCollationRows] = await connection.query(
    'SELECT default_collation_name AS name FROM information_schema.schemata WHERE schema_name = DATABASE()'
  );
  const databaseCollation = String(databaseCollationRows[0].name);
  const mismatchCollation =
    databaseCollation === 'latin1_swedish_ci'
      ? 'utf8mb4_general_ci'
      : 'latin1_swedish_ci';
  const mismatchCharset = mismatchCollation.startsWith('latin1')
    ? 'latin1'
    : 'utf8mb4';
  await connection.query(`
    CREATE TABLE site_configuration (
      id VARCHAR(32) CHARACTER SET ${mismatchCharset} COLLATE ${mismatchCollation} NOT NULL PRIMARY KEY,
      primary_locale VARCHAR(35) NOT NULL DEFAULT 'en',
      news_enabled TINYINT(1) NOT NULL DEFAULT 1,
      news_slug VARCHAR(180) NOT NULL DEFAULT 'news'
    ) ENGINE=InnoDB
  `);
  const collationMessage = await check(
    files.newsConfiguration.preflight,
    0,
    'News preflight with a different site collation'
  );
  for (const expected of [mismatchCollation, databaseCollation]) {
    if (!collationMessage.includes(expected)) {
      throw new Error(
        `News preflight did not name ${expected} in its refusal: ${collationMessage}`
      );
    }
  }
  await expectRows(
    newsTableCount,
    [{ total: 0 }],
    'News table not created by the refused preflight'
  );

  await clearFixture();

  // Exactly one legacy News column is a half-migrated site: this release reads
  // both as the source of truth, so the preflight refuses it before anything
  // is created and names the column that remains.
  const halfLegacyShapes = [
    {
      column: 'news_enabled',
      definition: 'TINYINT(1) NOT NULL DEFAULT 1'
    },
    {
      column: 'news_slug',
      definition: "VARCHAR(180) NOT NULL DEFAULT 'news'"
    }
  ];
  for (const shape of halfLegacyShapes) {
    await connection.query(`
      CREATE TABLE site_configuration (
        id VARCHAR(32) NOT NULL PRIMARY KEY,
        primary_locale VARCHAR(35) NOT NULL DEFAULT 'en',
        ${shape.column} ${shape.definition}
      ) ENGINE=InnoDB
    `);
    const halfMessage = await check(
      files.newsConfiguration.preflight,
      0,
      `News preflight with only ${shape.column}`
    );
    if (!halfMessage.includes(shape.column)) {
      throw new Error(
        `News preflight did not name the remaining legacy column ${shape.column}: ${halfMessage}`
      );
    }
    await expectRows(
      newsTableCount,
      [{ total: 0 }],
      `News table not created by the half-column preflight (${shape.column})`
    );
    await clearFixture();
  }

  // A site-history installation creates the table itself; the postflight
  // accepts it only when it can hold every valid setting, not merely when the
  // five column names are there.
  await connection.query(droppedLegacySiteConfigurationShape);
  await connection.query(`
    CREATE TABLE news_configuration (
      id VARCHAR(32) NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      slug VARCHAR(4) NOT NULL DEFAULT 'news',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT news_configuration_pk PRIMARY KEY (id)
    ) ENGINE=InnoDB
  `);
  await connection.query("INSERT INTO news_configuration (id) VALUES ('site')");
  await check(
    files.newsConfiguration.postflight,
    0,
    'News postflight with a site-created slug column too short for a slug'
  );

  await clearFixture();

  await connection.query(droppedLegacySiteConfigurationShape);
  await connection.query(`
    CREATE TABLE news_configuration (
      id VARCHAR(32) NOT NULL,
      enabled BOOLEAN NULL DEFAULT TRUE,
      slug VARCHAR(180) NOT NULL DEFAULT 'news',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT news_configuration_pk PRIMARY KEY (id)
    ) ENGINE=InnoDB
  `);
  await check(
    files.newsConfiguration.postflight,
    0,
    'News postflight with a nullable site-created enabled column'
  );

  await clearFixture();

  for (const column of ['created_at', 'updated_at']) {
    await connection.query(droppedLegacySiteConfigurationShape);
    await connection.query(`
      CREATE TABLE news_configuration (
        id VARCHAR(32) NOT NULL,
        enabled BOOLEAN NOT NULL DEFAULT TRUE,
        slug VARCHAR(180) NOT NULL DEFAULT 'news',
        created_at DATETIME NOT NULL${column === 'created_at' ? '' : ' DEFAULT CURRENT_TIMESTAMP'},
        updated_at DATETIME NOT NULL${column === 'updated_at' ? '' : ' DEFAULT CURRENT_TIMESTAMP'},
        CONSTRAINT news_configuration_pk PRIMARY KEY (id)
      ) ENGINE=InnoDB
    `);
    await check(
      files.newsConfiguration.postflight,
      0,
      `News postflight with a site-created ${column} column without its default`
    );
    await clearFixture();
  }

  // Default values copy as they are: no special handling is needed.
  await connection.query(legacySiteConfigurationShape);
  await connection.query("INSERT INTO site_configuration (id) VALUES ('site')");
  await check(
    files.newsConfiguration.preflight,
    1,
    'Default legacy columns preflight'
  );
  await connection.query(files.newsConfiguration.apply);
  await check(
    files.newsConfiguration.postflight,
    1,
    'Default legacy columns postflight'
  );
  await expectRows(
    newsRow,
    [{ id: 'site', enabled: 1, slug: 'news' }],
    'News configuration for default values'
  );

  await clearFixture();

  // A configuration table with no row has nothing to copy.
  await connection.query(legacySiteConfigurationShape);
  await connection.query(files.newsConfiguration.apply);
  await check(
    files.newsConfiguration.postflight,
    1,
    'News postflight with no site row'
  );
  await expectRows(newsRow, [], 'News configuration with no site row');

  await clearFixture();

  // Site-history adoption: an installation whose own migration already
  // created the table without the legacy columns passes the postflight and
  // rejects a replay.
  await connection.query(droppedLegacySiteConfigurationShape);
  await connection.query(files.newsConfiguration.apply);
  await check(
    files.newsConfiguration.preflight,
    0,
    'News configuration adoption preflight'
  );
  await check(
    files.newsConfiguration.postflight,
    1,
    'News configuration adoption postflight'
  );

  await clearFixture();

  // News configuration re-sync (0003): a write that reached the legacy
  // columns alone while the previous release served must reach the News row,
  // now that this release reads it.
  await connection.query(legacySiteConfigurationShape);
  await connection.query(
    "INSERT INTO site_configuration (id, news_enabled, news_slug) VALUES ('site', 1, 'bulletin')"
  );
  await connection.query(files.newsConfiguration.apply);
  await connection.query(
    "UPDATE site_configuration SET news_enabled = 0, news_slug = 'journal' WHERE id = 'site'"
  );
  await check(
    files.newsConfigurationResync.preflight,
    1,
    'News re-sync preflight'
  );
  const [[slugColumn]] = await connection.query(
    "SELECT CHARACTER_SET_NAME AS charset, COLLATION_NAME AS collation FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'news_configuration' AND column_name = 'slug'"
  );
  const newsSlugCharset = slugColumn.charset;
  const newsSlugCollation = slugColumn.collation;
  const [[idColumn]] = await connection.query(
    "SELECT CHARACTER_SET_NAME AS charset, COLLATION_NAME AS collation FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'news_configuration' AND column_name = 'id'"
  );
  const newsIdCharset = idColumn.charset;
  const newsIdCollation = idColumn.collation;
  // A collation neither News column uses, whatever the database default is.
  const otherCollation = (collation) =>
    collation === 'utf8mb4_bin' ? 'utf8mb4_general_ci' : 'utf8mb4_bin';
  await connection.query(files.newsConfigurationResync.apply);
  await check(
    files.newsConfigurationResync.postflight,
    1,
    'News re-sync postflight'
  );
  await expectRows(
    newsRow,
    [{ id: 'site', enabled: 0, slug: 'journal' }],
    'News re-sync copied a column-only write over the row'
  );
  await connection.query(files.newsConfigurationResync.apply);
  await check(
    files.newsConfigurationResync.postflight,
    1,
    'News re-sync postflight on a repeat'
  );
  await expectRows(
    newsRow,
    [{ id: 'site', enabled: 0, slug: 'journal' }],
    'News re-sync repeat'
  );
  await connection.query(
    "UPDATE news_configuration SET slug = 'drifted' WHERE id = 'site'"
  );
  await check(
    files.newsConfigurationResync.postflight,
    0,
    'News re-sync postflight with a value the row does not hold'
  );
  await connection.query(files.newsConfigurationResync.apply);
  await check(
    files.newsConfigurationResync.postflight,
    1,
    'News re-sync after the row drifted'
  );
  await connection.query('DELETE FROM news_configuration');
  await connection.query(files.newsConfigurationResync.apply);
  await check(
    files.newsConfigurationResync.postflight,
    1,
    'News re-sync with no News row yet'
  );
  await expectRows(
    newsRow,
    [{ id: 'site', enabled: 0, slug: 'journal' }],
    'News re-sync created the missing row'
  );
  // A slug column whose collation differs from the News row's is refused,
  // and the message names the column to align.
  await connection.query(
    `ALTER TABLE site_configuration MODIFY news_slug VARCHAR(180) CHARACTER SET utf8mb4 COLLATE ${otherCollation(newsSlugCollation)} NOT NULL DEFAULT 'news'`
  );
  const resyncCollationMessage = await check(
    files.newsConfigurationResync.preflight,
    0,
    'News re-sync preflight with a mismatched slug collation'
  );
  if (!resyncCollationMessage.includes('site_configuration.news_slug uses')) {
    throw new Error(
      `News re-sync preflight named the wrong problem: ${resyncCollationMessage}`
    );
  }
  await connection.query(
    `ALTER TABLE site_configuration MODIFY news_slug VARCHAR(180) CHARACTER SET ${
      newsSlugCharset
    } COLLATE ${newsSlugCollation} NOT NULL DEFAULT 'news'`
  );
  await check(
    files.newsConfigurationResync.preflight,
    1,
    'News re-sync preflight after the slug collation is aligned'
  );
  // The same for the id the two tables join on.
  await connection.query(
    `ALTER TABLE site_configuration MODIFY id VARCHAR(32) CHARACTER SET utf8mb4 COLLATE ${otherCollation(newsIdCollation)} NOT NULL`
  );
  const resyncIdMessage = await check(
    files.newsConfigurationResync.preflight,
    0,
    'News re-sync preflight with a mismatched id collation'
  );
  if (!resyncIdMessage.includes('site_configuration.id uses')) {
    throw new Error(
      `News re-sync preflight named the wrong problem: ${resyncIdMessage}`
    );
  }
  await connection.query(
    `ALTER TABLE site_configuration MODIFY id VARCHAR(32) CHARACTER SET ${newsIdCharset} COLLATE ${newsIdCollation} NOT NULL`
  );
  await check(
    files.newsConfigurationResync.preflight,
    1,
    'News re-sync preflight after the id collation is aligned'
  );
  await connection.query(files.newsConfigurationResync.rollback);
  await check(
    files.newsConfigurationResync.postRollback,
    1,
    'News re-sync rollback'
  );
  await connection.query(files.newsConfigurationResync.apply);
  await check(
    files.newsConfigurationResync.postflight,
    1,
    'News re-sync re-apply'
  );

  await clearFixture();

  // A later train without the legacy columns has nothing to re-sync.
  await connection.query(droppedLegacySiteConfigurationShape);
  await connection.query(files.newsConfiguration.apply);
  await connection.query(
    "INSERT INTO news_configuration (id, enabled, slug) VALUES ('site', 0, 'journal')"
  );
  await check(
    files.newsConfigurationResync.preflight,
    1,
    'News re-sync preflight without the legacy columns'
  );
  await connection.query(files.newsConfigurationResync.apply);
  await check(
    files.newsConfigurationResync.postflight,
    1,
    'News re-sync postflight without the legacy columns'
  );
  await expectRows(
    newsRow,
    [{ id: 'site', enabled: 0, slug: 'journal' }],
    'News row kept without the legacy columns'
  );

  // Dropping the legacy News columns: the News row already holds every site's
  // settings, and the columns may differ from it because 0.13.0 stopped
  // writing them. The preflight checks rows, not values; the rollback copies
  // the News row back into the restored columns.
  await clearFixture();
  await connection.query(legacySiteConfigurationShape);
  await connection.query(
    "INSERT INTO site_configuration (id, news_enabled, news_slug) VALUES ('site', 1, 'bulletin')"
  );
  await connection.query(files.newsConfiguration.apply);
  await connection.query(
    "UPDATE news_configuration SET enabled = 0, slug = 'journal' WHERE id = 'site'"
  );
  await expectRows(
    legacyRow,
    [{ id: 'site', news_enabled: 1, news_slug: 'bulletin' }],
    'Legacy columns before the drop keep a value the News row no longer holds'
  );
  await check(
    files.legacyNewsColumns.preflight,
    1,
    'Legacy News column preflight with a drifted legacy value'
  );
  await connection.query(files.legacyNewsColumns.apply);
  await check(
    files.legacyNewsColumns.postflight,
    1,
    'Legacy News column postflight'
  );
  await expectRows(
    "SELECT COUNT(*) AS total FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'site_configuration' AND column_name IN ('news_enabled', 'news_slug')",
    [{ total: 0 }],
    'Legacy News columns after the drop'
  );
  await connection.query(files.legacyNewsColumns.rollback);
  await check(
    files.legacyNewsColumns.postRollback,
    1,
    'Legacy News column rollback'
  );
  await expectRows(
    legacyRow,
    [{ id: 'site', news_enabled: 0, news_slug: 'journal' }],
    'Legacy columns restored from the News row'
  );
  await check(
    files.legacyNewsColumns.preflight,
    1,
    'Legacy News column re-apply preflight'
  );
  await connection.query(files.legacyNewsColumns.apply);
  await check(
    files.legacyNewsColumns.postflight,
    1,
    'Legacy News column re-apply postflight'
  );

  await clearFixture();

  // A site without the News module keeps no News settings in the columns, so
  // they are dropped without a row check, and a rollback restores their
  // defaults.
  await connection.query(legacySiteConfigurationShape);
  await connection.query(
    "INSERT INTO site_configuration (id, news_enabled, news_slug) VALUES ('site', 0, 'journal')"
  );
  await check(
    files.legacyNewsColumns.preflight,
    1,
    'Legacy News column preflight without the News table'
  );
  await connection.query(files.legacyNewsColumns.apply);
  await check(
    files.legacyNewsColumns.postflight,
    1,
    'Legacy News column postflight without the News table'
  );
  await connection.query(files.legacyNewsColumns.rollback);
  await check(
    files.legacyNewsColumns.postRollback,
    1,
    'Legacy News column rollback without the News table'
  );
  await expectRows(
    legacyRow,
    [{ id: 'site', news_enabled: 1, news_slug: 'news' }],
    'Legacy columns restored with their defaults without the News table'
  );

  await clearFixture();

  // A site_configuration row added after the News migrations (the seed's site
  // row) has no News row and reads as the defaults, so it does not block the
  // drop.
  await connection.query(legacySiteConfigurationShape);
  await connection.query(
    "INSERT INTO site_configuration (id, news_enabled, news_slug) VALUES ('site', 1, 'bulletin'), ('other', 1, 'news')"
  );
  await connection.query(files.newsConfiguration.apply);
  await connection.query("DELETE FROM news_configuration WHERE id = 'other'");
  await check(
    files.legacyNewsColumns.preflight,
    1,
    'Legacy News column preflight with a default-valued row that has no News row'
  );
  await connection.query(files.legacyNewsColumns.apply);
  await check(
    files.legacyNewsColumns.postflight,
    1,
    'Legacy News column postflight with a default-valued row that has no News row'
  );
  await expectRows(
    "SELECT COUNT(*) AS total FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'site_configuration' AND column_name IN ('news_enabled', 'news_slug')",
    [{ total: 0 }],
    'Legacy News columns dropped beside a default-valued row that has no News row'
  );

  await clearFixture();

  // A row without a News row that holds non-default values keeps settings the
  // News module never received. Refuse before dropping and name both ways out.
  await connection.query(legacySiteConfigurationShape);
  await connection.query(
    "INSERT INTO site_configuration (id, news_enabled, news_slug) VALUES ('site', 1, 'bulletin'), ('other', 0, 'updates')"
  );
  await connection.query(files.newsConfiguration.apply);
  await connection.query("DELETE FROM news_configuration WHERE id = 'other'");
  const unrecordedMessage = await check(
    files.legacyNewsColumns.preflight,
    0,
    'Legacy News column preflight with non-default values that have no News row'
  );
  for (const expected of [
    'never reached news_configuration',
    '@carlinacms/module-news:0003',
    "copy the row's news_enabled and news_slug into news_configuration"
  ]) {
    if (!unrecordedMessage.includes(expected)) {
      throw new Error(
        `Legacy News column preflight did not name "${expected}": ${unrecordedMessage}`
      );
    }
  }
  await expectRows(
    "SELECT COUNT(*) AS total FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'site_configuration' AND column_name IN ('news_enabled', 'news_slug')",
    [{ total: 2 }],
    'Legacy News columns kept by the refused preflight'
  );
  await expectRows(
    "SELECT COUNT(*) AS total FROM news_configuration WHERE id = 'site'",
    [{ total: 1 }],
    'News row kept by the refused preflight'
  );

  await clearFixture();

  // A site-history installation generated the drop in its own journal, so the
  // columns are already gone: the package migration is adopted, and its
  // postflight proves the shape.
  await connection.query(legacySiteConfigurationShape);
  await connection.query(files.legacyNewsColumns.referenceSite);
  await check(
    files.legacyNewsColumns.preflight,
    0,
    'Legacy News column adoption preflight'
  );
  await check(
    files.legacyNewsColumns.postflight,
    1,
    'Legacy News column adoption postflight'
  );

  completed = true;
  console.log(
    `Verified fresh apply, rollback, and site-history adoption in disposable database "${database}".`
  );
} finally {
  try {
    if (ownsFixture) {
      await clearFixture();
    }
  } finally {
    await connection.end();
  }
  if (!completed) {
    console.error(
      `Migration SQL verification failed in disposable database "${database}".`
    );
  }
}
