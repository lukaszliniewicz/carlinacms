import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConnection } from 'mysql2/promise';

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);
const migrationRoot = path.join(
  repositoryRoot,
  'packages',
  'modules',
  'consent',
  'migrations'
);
const databaseUrl = process.env.MIGRATION_TEST_DATABASE_URL?.trim();

if (!databaseUrl) {
  throw new Error(
    'MIGRATION_TEST_DATABASE_URL must identify an empty, disposable MariaDB or MySQL database.'
  );
}

const parsedUrl = new URL(databaseUrl);
const database = decodeURIComponent(parsedUrl.pathname.replace(/^\/+/, ''));
if (
  !['mysql:', 'mariadb:'].includes(parsedUrl.protocol) ||
  !['127.0.0.1', 'localhost', '::1'].includes(parsedUrl.hostname) ||
  !parsedUrl.username ||
  !/^[A-Za-z0-9_]+$/.test(database) ||
  !/(^|[_-])(test|verify)([_-]|$)/iu.test(database)
) {
  throw new Error(
    'The consent migration verifier requires a loopback mysql:// or mariadb:// URL and a simple disposable database name containing test or verify.'
  );
}

const migration = (file) => readFile(path.join(migrationRoot, file), 'utf8');
const foundation = {
  preflight: await migration('0001-consent-evidence-foundation.preflight.sql'),
  apply: await migration('0001-consent-evidence-foundation.sql'),
  postflight: await migration(
    '0001-consent-evidence-foundation.postflight.sql'
  ),
  adoption: await migration(
    '0001-consent-evidence-foundation.adoption-postflight.sql'
  ),
  rollback: await migration('0001-consent-evidence-foundation.rollback.sql'),
  postRollback: await migration(
    '0001-consent-evidence-foundation.post-rollback.sql'
  )
};
const fingerprint = {
  preflight: await migration('0002-privacy-request-fingerprint.preflight.sql'),
  apply: await migration('0002-privacy-request-fingerprint.sql'),
  postflight: await migration(
    '0002-privacy-request-fingerprint.postflight.sql'
  ),
  adoption: await migration(
    '0002-privacy-request-fingerprint.adoption-postflight.sql'
  ),
  rollback: await migration('0002-privacy-request-fingerprint.rollback.sql'),
  postRollback: await migration(
    '0002-privacy-request-fingerprint.post-rollback.sql'
  )
};
const preferenceLedger = {
  preflight: await migration('0003-preference-action-ledger.preflight.sql'),
  apply: await migration('0003-preference-action-ledger.sql'),
  postflight: await migration('0003-preference-action-ledger.postflight.sql'),
  adoption: await migration(
    '0003-preference-action-ledger.adoption-postflight.sql'
  ),
  rollback: await migration('0003-preference-action-ledger.rollback.sql'),
  postRollback: await migration(
    '0003-preference-action-ledger.post-rollback.sql'
  )
};
const subjectSequence = {
  preflight: await migration(
    '0004-purpose-event-subject-sequence.preflight.sql'
  ),
  apply: await migration('0004-purpose-event-subject-sequence.sql'),
  postflight: await migration(
    '0004-purpose-event-subject-sequence.postflight.sql'
  ),
  adoption: await migration(
    '0004-purpose-event-subject-sequence.adoption-postflight.sql'
  ),
  rollback: await migration('0004-purpose-event-subject-sequence.rollback.sql'),
  postRollback: await migration(
    '0004-purpose-event-subject-sequence.post-rollback.sql'
  )
};
const privateIdentities = {
  preflight: await migration(
    '0005-private-preference-identities.preflight.sql'
  ),
  apply: await migration('0005-private-preference-identities.sql'),
  postflight: await migration(
    '0005-private-preference-identities.postflight.sql'
  ),
  adoption: await migration(
    '0005-private-preference-identities.adoption-postflight.sql'
  ),
  rollback: await migration('0005-private-preference-identities.rollback.sql'),
  postRollback: await migration(
    '0005-private-preference-identities.post-rollback.sql'
  )
};
const legalReceiptCorrelation = {
  preflight: await migration('0006-legal-receipt-correlation.preflight.sql'),
  apply: await migration('0006-legal-receipt-correlation.sql'),
  postflight: await migration('0006-legal-receipt-correlation.postflight.sql'),
  adoption: await migration(
    '0006-legal-receipt-correlation.adoption-postflight.sql'
  ),
  rollback: await migration('0006-legal-receipt-correlation.rollback.sql'),
  postRollback: await migration(
    '0006-legal-receipt-correlation.post-rollback.sql'
  )
};
const legalReceiptTimestampPrecision = {
  preflight: await migration(
    '0007-legal-receipt-timestamp-precision.preflight.sql'
  ),
  apply: await migration('0007-legal-receipt-timestamp-precision.sql'),
  postflight: await migration(
    '0007-legal-receipt-timestamp-precision.postflight.sql'
  ),
  adoption: await migration(
    '0007-legal-receipt-timestamp-precision.adoption-postflight.sql'
  ),
  rollback: await migration(
    '0007-legal-receipt-timestamp-precision.rollback.sql'
  ),
  postRollback: await migration(
    '0007-legal-receipt-timestamp-precision.post-rollback.sql'
  )
};
const documentPublicationPrecision = {
  preflight: await migration(
    '0008-document-publication-precision.preflight.sql'
  ),
  apply: await migration('0008-document-publication-precision.sql'),
  postflight: await migration(
    '0008-document-publication-precision.postflight.sql'
  ),
  adoption: await migration(
    '0008-document-publication-precision.adoption-postflight.sql'
  ),
  rollback: await migration('0008-document-publication-precision.rollback.sql'),
  postRollback: await migration(
    '0008-document-publication-precision.post-rollback.sql'
  )
};

const connection = await createConnection({
  host: parsedUrl.hostname,
  port: Number(parsedUrl.port || 3306),
  user: decodeURIComponent(parsedUrl.username),
  password: decodeURIComponent(parsedUrl.password),
  database,
  timezone: 'Z',
  multipleStatements: true
});

function resultRow(rows) {
  const candidates = Array.isArray(rows)
    ? rows.flatMap((candidate) =>
        Array.isArray(candidate) ? candidate : [candidate]
      )
    : [];
  return [...candidates]
    .reverse()
    .find(
      (candidate) =>
        candidate && typeof candidate === 'object' && 'ok' in candidate
    );
}

async function expectOracle(sql, expected, label) {
  const [rows] = await connection.query(sql);
  const row = resultRow(rows);
  if (!row || Number(row.ok) !== expected) {
    throw new Error(
      `${label} returned ${JSON.stringify(row)}; expected ok=${expected}.`
    );
  }
}

async function expectRejected(sql, label) {
  let rejected = false;
  try {
    await connection.query(sql);
  } catch (error) {
    rejected = /check|constraint|duplicate/iu.test(
      String(error?.message ?? error)
    );
  }
  if (!rejected) throw new Error(`${label} did not fail closed.`);
}

async function clearFixture() {
  await connection.query(`
    SET FOREIGN_KEY_CHECKS = 0;
    DROP TABLE IF EXISTS consent_shadow;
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
    DROP TABLE IF EXISTS site_locales;
    SET FOREIGN_KEY_CHECKS = 1
  `);
}

let ownsFixture = false;
let completed = false;
try {
  const [existingTables] = await connection.query(`
    SELECT table_name
      FROM information_schema.tables
     WHERE table_schema = DATABASE()
  `);
  if (!Array.isArray(existingTables) || existingTables.length > 0) {
    throw new Error(
      `Refusing to use non-empty consent migration database "${database}".`
    );
  }
  ownsFixture = true;

  await connection.query(`
    CREATE TABLE site_locales (
      code VARCHAR(35) NOT NULL PRIMARY KEY
    ) ENGINE=InnoDB
  `);
  await expectOracle(foundation.preflight, 1, 'Consent 0001 fresh preflight');
  await connection.query(foundation.apply);
  await expectOracle(foundation.postflight, 1, 'Consent 0001 fresh postflight');
  await expectOracle(
    foundation.adoption,
    1,
    'Consent 0001 adoption postflight'
  );
  await expectOracle(fingerprint.preflight, 1, 'Consent 0002 fresh preflight');
  await connection.query(fingerprint.apply);
  await expectOracle(
    fingerprint.postflight,
    1,
    'Consent 0002 fresh postflight'
  );
  await expectOracle(
    fingerprint.adoption,
    1,
    'Consent 0002 adoption postflight'
  );
  await expectOracle(
    preferenceLedger.preflight,
    1,
    'Consent 0003 fresh preflight'
  );
  await connection.query(preferenceLedger.apply);
  await expectOracle(
    preferenceLedger.postflight,
    1,
    'Consent 0003 fresh postflight'
  );
  await expectOracle(
    preferenceLedger.adoption,
    1,
    'Consent 0003 adoption postflight'
  );
  /*
   * Exercise the actual 0004 backfill rather than only applying it to an
   * empty table. The tied timestamps and inverse ids make the BINARY id
   * tie-breaker observable and protect against insertion-order accidents.
   */
  await connection.query(`
    INSERT INTO consent_purposes (
      id, code, category_code, policy_code, label_message_key
    ) VALUES (
      'backfill-purpose', 'backfill-purpose', 'test', 'test', 'consent.backfill'
    );
    INSERT INTO consent_subjects (id, token_hash, token_key_id)
      VALUES ('backfill-subject', REPEAT('f', 64), 'backfill-key');
    INSERT INTO consent_purpose_events (
      id, subject_id, purpose_id, action, channel_code, request_id, occurred_at
    ) VALUES
      ('backfill-z-event', 'backfill-subject', 'backfill-purpose', 'withdrawn',
       'migration-test', 'backfill-z-request', '2026-08-24 12:00:00.123456'),
      ('backfill-a-event', 'backfill-subject', 'backfill-purpose', 'withdrawn',
       'migration-test', 'backfill-a-request', '2026-08-24 12:00:00.123456')
  `);
  await expectOracle(
    subjectSequence.preflight,
    1,
    'Consent 0004 fresh preflight'
  );
  await connection.query(subjectSequence.apply);
  await expectOracle(
    subjectSequence.postflight,
    1,
    'Consent 0004 fresh postflight'
  );
  await expectOracle(
    subjectSequence.adoption,
    1,
    'Consent 0004 adoption postflight'
  );
  const [backfilled] = await connection.query(`
    SELECT id, subject_sequence
      FROM consent_purpose_events
     WHERE subject_id = 'backfill-subject'
     ORDER BY subject_sequence
  `);
  if (
    JSON.stringify(backfilled) !==
    JSON.stringify([
      { id: 'backfill-a-event', subject_sequence: 1 },
      { id: 'backfill-z-event', subject_sequence: 2 }
    ])
  ) {
    throw new Error(
      `Consent 0004 backfill order was not deterministic: ${JSON.stringify(backfilled)}`
    );
  }
  await expectRejected(
    `
    INSERT INTO consent_purpose_events (
      id, subject_id, purpose_id, action, channel_code, request_id,
      subject_sequence, occurred_at
    ) VALUES (
      'backfill-duplicate-event', 'backfill-subject', 'backfill-purpose',
      'withdrawn', 'migration-test', 'backfill-duplicate-request', 1,
      '2026-08-24 12:00:00.123456'
    )
  `,
    'Consent 0004 subject sequence uniqueness'
  );
  await connection.query(`
    DELETE FROM consent_purpose_events WHERE subject_id = 'backfill-subject';
    DELETE FROM consent_subjects WHERE id = 'backfill-subject';
    DELETE FROM consent_purposes WHERE id = 'backfill-purpose'
  `);

  await connection.query(`
    ALTER TABLE consent_documents
      ALTER COLUMN enabled SET DEFAULT 0
  `);
  await expectOracle(fingerprint.postflight, 0, 'Consent malformed default');
  await connection.query(`
    ALTER TABLE consent_documents
      ALTER COLUMN enabled SET DEFAULT 1
  `);

  await connection.query(`
    ALTER TABLE consent_documents
      DROP INDEX consent_documents_kind_enabled_idx,
      ADD INDEX consent_documents_kind_enabled_idx (enabled, kind)
  `);
  await expectOracle(fingerprint.postflight, 0, 'Consent malformed index');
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
  await expectOracle(fingerprint.postflight, 0, 'Consent malformed FK rule');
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
  await expectOracle(
    fingerprint.adoption,
    0,
    'Consent unexpected namespace object'
  );
  await connection.query('DROP TABLE consent_shadow');

  await connection.query(`
    INSERT INTO consent_privacy_actions (
      id, request_id, request_hash, operation, outcome, family_commitment,
      canonical_version, actor_id, audit_correlation_id, completed_at
    ) VALUES (
      'hold-action', 'hold-request', REPEAT('b', 64), 'place-legal-hold', 'completed',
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

  await expectOracle(
    preferenceLedger.postflight,
    1,
    'Consent restored 0003 postflight'
  );
  await connection.query(`
    ALTER TABLE consent_preference_actions
      DROP INDEX consent_preference_actions_handoff_proof_unique,
      ADD INDEX consent_preference_actions_handoff_proof_unique (handoff_proof_id)
  `);
  await expectOracle(
    preferenceLedger.postflight,
    0,
    'Consent malformed handoff proof uniqueness'
  );
  await connection.query(`
    ALTER TABLE consent_preference_actions
      DROP INDEX consent_preference_actions_handoff_proof_unique,
      ADD UNIQUE INDEX consent_preference_actions_handoff_proof_unique (handoff_proof_id)
  `);
  await connection.query(`
    ALTER TABLE consent_preference_actions
      DROP CONSTRAINT consent_preference_actions_request_nonblank_ck,
      ADD CONSTRAINT consent_preference_actions_request_nonblank_ck
        CHECK (request_id = request_id)
  `);
  await expectOracle(
    preferenceLedger.adoption,
    0,
    'Consent weakened 0003 CHECK clause'
  );
  await connection.query(`
    ALTER TABLE consent_preference_actions
      DROP CONSTRAINT consent_preference_actions_request_nonblank_ck,
      ADD CONSTRAINT consent_preference_actions_request_nonblank_ck
        CHECK (CHAR_LENGTH(TRIM(request_id)) > 0)
  `);
  await connection.query(`
    ALTER TABLE consent_purpose_events
      MODIFY occurred_at DATETIME NOT NULL
  `);
  await expectOracle(
    preferenceLedger.adoption,
    0,
    'Consent malformed preference event timestamp precision'
  );
  await connection.query(`
    ALTER TABLE consent_purpose_events
      MODIFY occurred_at DATETIME(6) NOT NULL
  `);
  await expectOracle(
    preferenceLedger.adoption,
    1,
    'Consent restored 0003 exact adoption'
  );

  await connection.query(`
    ALTER TABLE consent_purpose_events
      DROP INDEX consent_purpose_events_subject_sequence_unique,
      ADD INDEX consent_purpose_events_subject_sequence_unique (subject_id, subject_sequence)
  `);
  await expectOracle(
    subjectSequence.postflight,
    0,
    'Consent 0004 malformed sequence uniqueness'
  );
  await connection.query(`
    ALTER TABLE consent_purpose_events
      DROP INDEX consent_purpose_events_subject_sequence_unique,
      ADD UNIQUE INDEX consent_purpose_events_subject_sequence_unique (subject_id, subject_sequence)
  `);
  await connection.query(`
    ALTER TABLE consent_purpose_events
      DROP CONSTRAINT consent_purpose_events_subject_sequence_ck,
      ADD CONSTRAINT consent_purpose_events_subject_sequence_ck CHECK (subject_sequence >= 0)
  `);
  await expectOracle(
    subjectSequence.adoption,
    0,
    'Consent 0004 weakened sequence CHECK'
  );
  await connection.query(`
    ALTER TABLE consent_purpose_events
      DROP CONSTRAINT consent_purpose_events_subject_sequence_ck,
      ADD CONSTRAINT consent_purpose_events_subject_sequence_ck CHECK (subject_sequence >= 1)
  `);
  await expectOracle(
    subjectSequence.adoption,
    1,
    'Consent 0004 restored exact adoption'
  );

  /*
   * 0005 is intentionally an empty-ledger adoption gate. Prove that a
   * populated legacy ledger (including duplicate trusted-correlation values)
   * fails before any identity rewrite and leaves every evidence identity
   * byte-identical for installation-specific remediation.
   */
  await connection.query(`
    INSERT INTO consent_purposes (
      id, code, category_code, policy_code, label_message_key
    ) VALUES (
      'legacy-preference-purpose', 'legacy-preference-purpose', 'test', 'test', 'consent.legacy_preference'
    );
    INSERT INTO consent_subjects (id, token_hash, token_key_id)
      VALUES ('legacy-preference-subject', REPEAT('f', 64), 'legacy-preference-key');
    INSERT INTO consent_preference_actions (
      id, handoff_proof_id, request_id, request_hash, subject_id,
      protocol_id, correlation_id, policy_version, locale, channel_code, occurred_at
    ) VALUES
      ('legacy-preference-action-1', '55555555-5555-4555-8555-555555555551', 'legacy-request-1', REPEAT('1', 64),
       'legacy-preference-subject', 'consent.preference.replace', 'legacy-duplicate-correlation',
       '2026-08', 'pl', 'web', CURRENT_TIMESTAMP(6)),
      ('legacy-preference-action-2', '55555555-5555-4555-8555-555555555552', 'legacy-request-2', REPEAT('2', 64),
       'legacy-preference-subject', 'consent.preference.replace', 'legacy-duplicate-correlation',
       '2026-08', 'pl', 'web', CURRENT_TIMESTAMP(6));
    INSERT INTO consent_purpose_events (
      id, subject_id, purpose_id, action, channel_code, request_id,
      subject_sequence, occurred_at
    ) VALUES (
      'legacy-preference-event', 'legacy-preference-subject',
      'legacy-preference-purpose', 'withdrawn', 'web',
      'legacy-event-request', 1, CURRENT_TIMESTAMP(6)
    )
  `);
  const [legacyBefore] = await connection.query(`
    SELECT id, request_id FROM consent_preference_actions
     WHERE id IN ('legacy-preference-action-1', 'legacy-preference-action-2')
     ORDER BY id
  `);
  const [legacyEventBefore] = await connection.query(
    "SELECT id, request_id FROM consent_purpose_events WHERE id = 'legacy-preference-event'"
  );
  await expectOracle(
    privateIdentities.preflight,
    0,
    'Consent 0005 populated legacy preflight'
  );
  const [legacyAfter] = await connection.query(`
    SELECT id, request_id FROM consent_preference_actions
     WHERE id IN ('legacy-preference-action-1', 'legacy-preference-action-2')
     ORDER BY id
  `);
  const [legacyEventAfter] = await connection.query(
    "SELECT id, request_id FROM consent_purpose_events WHERE id = 'legacy-preference-event'"
  );
  if (
    JSON.stringify(legacyAfter) !== JSON.stringify(legacyBefore) ||
    JSON.stringify(legacyEventAfter) !== JSON.stringify(legacyEventBefore)
  ) {
    throw new Error(
      'Consent 0005 mutated legacy identities after a failed preflight.'
    );
  }
  await connection.query(`
    DELETE FROM consent_purpose_events WHERE id = 'legacy-preference-event';
    DELETE FROM consent_preference_actions WHERE id IN ('legacy-preference-action-1', 'legacy-preference-action-2');
    DELETE FROM consent_subjects WHERE id = 'legacy-preference-subject';
    DELETE FROM consent_purposes WHERE id = 'legacy-preference-purpose'
  `);
  await expectOracle(
    privateIdentities.preflight,
    1,
    'Consent 0005 empty preflight'
  );
  await connection.query(privateIdentities.apply);
  await expectOracle(
    privateIdentities.postflight,
    1,
    'Consent 0005 postflight'
  );
  await expectOracle(
    privateIdentities.adoption,
    1,
    'Consent 0005 adoption postflight'
  );

  /* 0006 refuses to fabricate correlation IDs for existing receipts. */
  await connection.query(`
    INSERT INTO site_locales (code) VALUES ('pl');
    INSERT INTO consent_documents (id, code, kind, enabled)
      VALUES ('legal-receipt-document', 'legal-receipt-document', 'terms', TRUE);
    INSERT INTO consent_document_versions (
      id, document_id, version_label, state, published_at, published_by
    ) VALUES (
      'legal-receipt-version', 'legal-receipt-document', '2026-08', 'published',
      CURRENT_TIMESTAMP, 'migration-verifier'
    );
    INSERT INTO consent_document_localizations (
      id, version_id, locale, title, body_html, content_hash
    ) VALUES (
      'legal-receipt-localization', 'legal-receipt-version', 'pl',
      'Terms', '<p>Terms</p>', REPEAT('a', 64)
    );
    INSERT INTO consent_subjects (id, token_hash, token_key_id)
      VALUES ('legal-receipt-subject', REPEAT('b', 64), 'legal-receipt-key');
    INSERT INTO consent_document_receipts (
      id, subject_id, document_localization_id, document_code, version_label,
      locale, content_hash, kind, channel_code, request_id, occurred_at
    ) VALUES (
      'legacy-legal-receipt', 'legal-receipt-subject', 'legal-receipt-localization',
      'legal-receipt-document', '2026-08', 'pl', REPEAT('a', 64), 'acknowledged',
      'migration-test', 'legacy-legal-receipt-request', CURRENT_TIMESTAMP
    )
  `);
  const [legacyReceiptBefore] = await connection.query(`
    SELECT id, request_id, content_hash FROM consent_document_receipts
     WHERE id = 'legacy-legal-receipt'
  `);
  await expectOracle(
    legalReceiptCorrelation.preflight,
    0,
    'Consent 0006 populated receipt preflight'
  );
  const [legacyReceiptAfter] = await connection.query(`
    SELECT id, request_id, content_hash FROM consent_document_receipts
     WHERE id = 'legacy-legal-receipt'
  `);
  if (
    JSON.stringify(legacyReceiptAfter) !== JSON.stringify(legacyReceiptBefore)
  ) {
    throw new Error(
      'Consent 0006 mutated legacy receipt data after a failed preflight.'
    );
  }
  await connection.query(`
    DELETE FROM consent_document_receipts WHERE id = 'legacy-legal-receipt';
    DELETE FROM consent_subjects WHERE id = 'legal-receipt-subject';
    DELETE FROM consent_document_localizations WHERE id = 'legal-receipt-localization';
    DELETE FROM consent_document_versions WHERE id = 'legal-receipt-version';
    DELETE FROM consent_documents WHERE id = 'legal-receipt-document';
    DELETE FROM site_locales WHERE code = 'pl'
  `);
  await expectOracle(
    legalReceiptCorrelation.preflight,
    1,
    'Consent 0006 empty v5 preflight'
  );
  await connection.query(legalReceiptCorrelation.apply);
  await expectOracle(
    legalReceiptCorrelation.postflight,
    1,
    'Consent 0006 postflight'
  );
  await expectOracle(
    legalReceiptCorrelation.adoption,
    1,
    'Consent 0006 adoption postflight'
  );

  /*
   * 0007 widens the legacy whole-second creation timestamp before repairing
   * only rows that would violate created_at >= occurred_at. Keep a real
   * microsecond receipt in the fixture so both repair and rollback safety are
   * observable rather than merely asserted by SQL text.
   */
  await connection.query(`
    INSERT INTO site_locales (code) VALUES ('pl');
    INSERT INTO consent_documents (id, code, kind, enabled)
      VALUES ('precision-document', 'precision-document', 'terms', TRUE);
    INSERT INTO consent_document_versions (
      id, document_id, version_label, state, published_at, published_by
    ) VALUES (
      'precision-version', 'precision-document', '2026-08', 'published',
      CURRENT_TIMESTAMP, 'migration-verifier'
    );
    INSERT INTO consent_document_localizations (
      id, version_id, locale, title, body_html, content_hash
    ) VALUES (
      'precision-localization', 'precision-version', 'pl',
      'Terms', '<p>Terms</p>', REPEAT('e', 64)
    );
    INSERT INTO consent_subjects (id, token_hash, token_key_id)
      VALUES ('precision-subject', REPEAT('f', 64), 'precision-key');
    INSERT INTO consent_document_receipts (
      id, subject_id, document_localization_id, document_code, version_label,
      locale, content_hash, kind, channel_code, request_id, correlation_id,
      occurred_at, created_at
    ) VALUES (
      'precision-receipt', 'precision-subject', 'precision-localization',
      'precision-document', '2026-08', 'pl', REPEAT('e', 64), 'acknowledged',
      'migration-test', 'precision-request', 'precision-correlation',
      '2026-08-24 12:00:00.123456', '2026-08-24 12:00:00'
    );
    INSERT INTO consent_document_receipts (
      id, subject_id, document_localization_id, document_code, version_label,
      locale, content_hash, kind, channel_code, request_id, correlation_id,
      occurred_at, created_at
    ) VALUES (
      'precision-unrepairable-receipt', 'precision-subject', 'precision-localization',
      'precision-document', '2026-08', 'pl', REPEAT('e', 64), 'acknowledged',
      'migration-test', 'precision-unrepairable-request', 'precision-unrepairable-correlation',
      '2026-08-24 12:00:01.000000', '2026-08-24 12:00:00'
    )
  `);
  await expectOracle(
    legalReceiptTimestampPrecision.preflight,
    0,
    'Consent 0007 unrepairable chronology preflight'
  );
  await connection.query(`
    DELETE FROM consent_document_receipts
     WHERE id = 'precision-unrepairable-receipt'
  `);
  await expectOracle(
    legalReceiptTimestampPrecision.preflight,
    1,
    'Consent 0007 fresh preflight'
  );
  await connection.query(legalReceiptTimestampPrecision.apply);
  await expectOracle(
    legalReceiptTimestampPrecision.postflight,
    1,
    'Consent 0007 fresh postflight'
  );
  await expectOracle(
    legalReceiptTimestampPrecision.adoption,
    1,
    'Consent 0007 adoption postflight'
  );
  const [repairedReceipt] = await connection.query(`
    SELECT DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s.%f') AS created_at,
           DATE_FORMAT(occurred_at, '%Y-%m-%d %H:%i:%s.%f') AS occurred_at
      FROM consent_document_receipts
     WHERE id = 'precision-receipt'
  `);
  if (
    JSON.stringify(repairedReceipt) !==
    JSON.stringify([
      {
        created_at: '2026-08-24 12:00:00.123456',
        occurred_at: '2026-08-24 12:00:00.123456'
      }
    ])
  ) {
    throw new Error(
      `Consent 0007 did not repair the legacy receipt chronology: ${JSON.stringify(repairedReceipt)}`
    );
  }
  await expectRejected(
    `
    INSERT INTO consent_document_receipts (
      id, subject_id, document_localization_id, document_code, version_label,
      locale, content_hash, kind, channel_code, request_id, correlation_id,
      occurred_at, created_at
    ) VALUES (
      'precision-invalid-receipt', 'precision-subject', 'precision-localization',
      'precision-document', '2026-08', 'pl', REPEAT('e', 64), 'acknowledged',
      'migration-test', 'precision-invalid-request', 'precision-invalid-correlation',
      '2026-08-24 12:00:00.123456', '2026-08-24 11:59:59.000000'
    )
  `,
    'Consent 0007 chronology check'
  );
  await connection.query(`
    ALTER TABLE consent_document_receipts
      DROP CONSTRAINT consent_document_receipts_timestamp_order_ck
  `);
  await expectOracle(
    legalReceiptTimestampPrecision.adoption,
    0,
    'Consent 0007 weakened timestamp-order check'
  );
  await connection.query(`
    ALTER TABLE consent_document_receipts
      ADD CONSTRAINT consent_document_receipts_timestamp_order_ck
        CHECK (created_at >= occurred_at)
  `);
  await expectOracle(
    legalReceiptTimestampPrecision.adoption,
    1,
    'Consent 0007 restored timestamp-order check'
  );

  /*
   * 0008 changes only publication/effective timestamp precision. Preserve
   * existing whole-second and nullable history across apply and rollback,
   * reject a weakened precision shape, and prove the fractional rollback
   * guard leaves both schema and evidence untouched.
   */
  await connection.query(`
    INSERT INTO consent_documents (id, code, kind, enabled)
      VALUES ('precision-v8-document', 'precision-v8', 'other', TRUE);
    INSERT INTO consent_document_versions (
      id, document_id, version_label, state, effective_at, published_at,
      published_by
    ) VALUES
      ('precision-v8-whole', 'precision-v8-document', 'whole-second',
       'published', '2026-08-24 12:00:01', '2026-08-24 12:00:00',
       'migration-verifier'),
      ('precision-v8-null', 'precision-v8-document', 'null-values',
       'draft', NULL, NULL, NULL)
  `);
  const [publicationRowsBefore] = await connection.query(`
    SELECT id,
           DATE_FORMAT(effective_at, '%Y-%m-%d %H:%i:%s.%f') AS effective_at,
           DATE_FORMAT(published_at, '%Y-%m-%d %H:%i:%s.%f') AS published_at
      FROM consent_document_versions
     WHERE id IN ('precision-v8-whole', 'precision-v8-null')
     ORDER BY id
  `);
  const expectedPublicationRows = [
    {
      id: 'precision-v8-null',
      effective_at: null,
      published_at: null
    },
    {
      id: 'precision-v8-whole',
      effective_at: '2026-08-24 12:00:01.000000',
      published_at: '2026-08-24 12:00:00.000000'
    }
  ];
  if (
    JSON.stringify(publicationRowsBefore) !==
    JSON.stringify(expectedPublicationRows)
  ) {
    throw new Error(
      `Consent 0008 history fixture was unexpected: ${JSON.stringify(publicationRowsBefore)}`
    );
  }
  await expectOracle(
    documentPublicationPrecision.preflight,
    1,
    'Consent 0008 fresh v7 preflight'
  );
  await connection.query(documentPublicationPrecision.apply);
  await expectOracle(
    documentPublicationPrecision.postflight,
    1,
    'Consent 0008 fresh postflight'
  );
  await expectOracle(
    documentPublicationPrecision.adoption,
    1,
    'Consent 0008 adoption postflight'
  );
  const [publicationRowsAfterApply] = await connection.query(`
    SELECT id,
           DATE_FORMAT(effective_at, '%Y-%m-%d %H:%i:%s.%f') AS effective_at,
           DATE_FORMAT(published_at, '%Y-%m-%d %H:%i:%s.%f') AS published_at
      FROM consent_document_versions
     WHERE id IN ('precision-v8-whole', 'precision-v8-null')
     ORDER BY id
  `);
  if (
    JSON.stringify(publicationRowsAfterApply) !==
    JSON.stringify(expectedPublicationRows)
  ) {
    throw new Error(
      `Consent 0008 changed whole-second or NULL history: ${JSON.stringify(publicationRowsAfterApply)}`
    );
  }

  await connection.query(`
    ALTER TABLE consent_document_versions
      MODIFY published_at DATETIME(2) NULL
  `);
  await expectOracle(
    documentPublicationPrecision.postflight,
    0,
    'Consent 0008 malformed publication precision postflight'
  );
  await expectOracle(
    documentPublicationPrecision.adoption,
    0,
    'Consent 0008 malformed publication precision adoption'
  );
  await connection.query(`
    ALTER TABLE consent_document_versions
      MODIFY published_at DATETIME(3) NULL
  `);
  await expectOracle(
    documentPublicationPrecision.adoption,
    1,
    'Consent 0008 restored exact adoption'
  );

  await connection.query(documentPublicationPrecision.rollback);
  await expectOracle(
    documentPublicationPrecision.postRollback,
    1,
    'Consent 0008 whole-second and NULL rollback'
  );
  await expectOracle(
    legalReceiptTimestampPrecision.postflight,
    1,
    'Consent 0007 after 0008 rollback'
  );
  const [publicationRowsAfterRollback] = await connection.query(`
    SELECT id,
           DATE_FORMAT(effective_at, '%Y-%m-%d %H:%i:%s.%f') AS effective_at,
           DATE_FORMAT(published_at, '%Y-%m-%d %H:%i:%s.%f') AS published_at
      FROM consent_document_versions
     WHERE id IN ('precision-v8-whole', 'precision-v8-null')
     ORDER BY id
  `);
  if (
    JSON.stringify(publicationRowsAfterRollback) !==
    JSON.stringify(expectedPublicationRows)
  ) {
    throw new Error(
      `Consent 0008 rollback changed whole-second or NULL history: ${JSON.stringify(publicationRowsAfterRollback)}`
    );
  }

  await expectOracle(
    documentPublicationPrecision.preflight,
    1,
    'Consent 0008 reapply v7 preflight'
  );
  await connection.query(documentPublicationPrecision.apply);
  await expectOracle(
    documentPublicationPrecision.postflight,
    1,
    'Consent 0008 reapply postflight'
  );
  await expectOracle(
    documentPublicationPrecision.adoption,
    1,
    'Consent 0008 reapply adoption postflight'
  );
  await connection.query(`
    INSERT INTO consent_document_versions (
      id, document_id, version_label, state, effective_at, published_at,
      published_by
    ) VALUES (
      'precision-v8-fractional', 'precision-v8-document', 'fractional',
      'published', '2026-08-24 12:00:02.250',
      '2026-08-24 12:00:01.500', 'migration-verifier'
    )
  `);
  const [publicationShapeBeforeUnsafeRollback] = await connection.query(`
    SELECT column_name, column_type, is_nullable, column_default
      FROM information_schema.columns
     WHERE table_schema = DATABASE()
       AND table_name = 'consent_document_versions'
       AND column_name IN ('effective_at', 'published_at')
     ORDER BY column_name
  `);
  const [publicationRowsBeforeUnsafeRollback] = await connection.query(`
    SELECT id,
           DATE_FORMAT(effective_at, '%Y-%m-%d %H:%i:%s.%f') AS effective_at,
           DATE_FORMAT(published_at, '%Y-%m-%d %H:%i:%s.%f') AS published_at
      FROM consent_document_versions
     WHERE id IN (
       'precision-v8-whole', 'precision-v8-null', 'precision-v8-fractional'
     )
     ORDER BY id
  `);
  try {
    await expectRejected(
      documentPublicationPrecision.rollback,
      'Consent 0008 fractional publication rollback'
    );
  } finally {
    await connection.query('UNLOCK TABLES');
    await connection.query(
      'DROP TEMPORARY TABLE IF EXISTS consent_0008_rollback_guard'
    );
  }
  const [publicationShapeAfterUnsafeRollback] = await connection.query(`
    SELECT column_name, column_type, is_nullable, column_default
      FROM information_schema.columns
     WHERE table_schema = DATABASE()
       AND table_name = 'consent_document_versions'
       AND column_name IN ('effective_at', 'published_at')
     ORDER BY column_name
  `);
  const [publicationRowsAfterUnsafeRollback] = await connection.query(`
    SELECT id,
           DATE_FORMAT(effective_at, '%Y-%m-%d %H:%i:%s.%f') AS effective_at,
           DATE_FORMAT(published_at, '%Y-%m-%d %H:%i:%s.%f') AS published_at
      FROM consent_document_versions
     WHERE id IN (
       'precision-v8-whole', 'precision-v8-null', 'precision-v8-fractional'
     )
     ORDER BY id
  `);
  if (
    JSON.stringify(publicationShapeAfterUnsafeRollback) !==
      JSON.stringify(publicationShapeBeforeUnsafeRollback) ||
    JSON.stringify(publicationRowsAfterUnsafeRollback) !==
      JSON.stringify(publicationRowsBeforeUnsafeRollback)
  ) {
    throw new Error(
      'Consent 0008 fractional rollback refusal changed timestamp shape or historical rows.'
    );
  }
  await expectOracle(
    documentPublicationPrecision.postflight,
    1,
    'Consent 0008 after fractional rollback refusal'
  );
  await connection.query(`
    DELETE FROM consent_document_versions
     WHERE id = 'precision-v8-fractional'
  `);
  await connection.query(documentPublicationPrecision.rollback);
  await expectOracle(
    documentPublicationPrecision.postRollback,
    1,
    'Consent 0008 final v7 rollback'
  );
  await expectOracle(
    legalReceiptTimestampPrecision.postflight,
    1,
    'Consent 0007 after final 0008 rollback'
  );
  await connection.query(`
    DELETE FROM consent_document_versions
     WHERE id IN ('precision-v8-whole', 'precision-v8-null');
    DELETE FROM consent_documents WHERE id = 'precision-v8-document'
  `);

  await expectRejected(
    legalReceiptTimestampPrecision.rollback,
    'Consent 0007 precision-preserving rollback'
  );
  await connection.query(`
    UPDATE consent_document_receipts
       SET created_at = '2026-08-24 12:00:01'
     WHERE id = 'precision-receipt';
  `);
  await connection.query(legalReceiptTimestampPrecision.rollback);
  await expectOracle(
    legalReceiptTimestampPrecision.postRollback,
    1,
    'Consent 0007 rollback'
  );
  await connection.query(`
    DELETE FROM consent_document_receipts WHERE id = 'precision-receipt';
    DELETE FROM consent_subjects WHERE id = 'precision-subject';
    DELETE FROM consent_document_localizations WHERE id = 'precision-localization';
    DELETE FROM consent_document_versions WHERE id = 'precision-version';
    DELETE FROM consent_documents WHERE id = 'precision-document';
    DELETE FROM site_locales WHERE code = 'pl'
  `);

  await connection.query(`
    INSERT INTO consent_purposes (
      id, code, category_code, policy_code, label_message_key
    ) VALUES (
      'rollback-sequence-purpose', 'rollback-sequence-purpose', 'test',
      'test', 'consent.rollback_sequence'
    );
    INSERT INTO consent_subjects (id, token_hash, token_key_id)
      VALUES ('rollback-sequence-subject', REPEAT('e', 64), 'rollback-sequence-key');
    INSERT INTO consent_purpose_events (
      id, subject_id, purpose_id, action, channel_code, request_id,
      subject_sequence, occurred_at
    ) VALUES (
      'rollback-sequence-event', 'rollback-sequence-subject',
      (SELECT id FROM consent_purposes ORDER BY id LIMIT 1), 'withdrawn', 'web',
      'rollback-sequence-request', 2, CURRENT_TIMESTAMP(6)
    )
  `);
  await expectRejected(
    subjectSequence.rollback,
    'Consent 0004 ordering-preserving rollback'
  );
  await expectOracle(
    subjectSequence.postflight,
    1,
    'Consent 0004 after rejected ordering rollback'
  );
  const [persistentHelpers] = await connection.query(`
    SELECT COUNT(*) AS count
      FROM information_schema.routines
     WHERE routine_schema = DATABASE()
       AND routine_name LIKE 'consent_0004_%'
  `);
  if (Number(persistentHelpers?.[0]?.count ?? -1) !== 0) {
    throw new Error(
      'Consent 0004 rollback left a persistent helper routine behind.'
    );
  }
  await connection.query(`
    DELETE FROM consent_purpose_events WHERE id = 'rollback-sequence-event';
    DELETE FROM consent_subjects WHERE id = 'rollback-sequence-subject';
    DELETE FROM consent_purposes WHERE id = 'rollback-sequence-purpose'
  `);

  await connection.query(`
    INSERT INTO site_locales (code) VALUES ('pl');
    INSERT INTO consent_documents (id, code, kind, enabled)
      VALUES ('rollback-legal-document', 'rollback-legal-document', 'terms', TRUE);
    INSERT INTO consent_document_versions (
      id, document_id, version_label, state, published_at, published_by
    ) VALUES (
      'rollback-legal-version', 'rollback-legal-document', '2026-08', 'published',
      CURRENT_TIMESTAMP, 'migration-verifier'
    );
    INSERT INTO consent_document_localizations (
      id, version_id, locale, title, body_html, content_hash
    ) VALUES (
      'rollback-legal-localization', 'rollback-legal-version', 'pl',
      'Terms', '<p>Terms</p>', REPEAT('c', 64)
    );
    INSERT INTO consent_subjects (id, token_hash, token_key_id)
      VALUES ('rollback-legal-subject', REPEAT('d', 64), 'rollback-legal-key');
    INSERT INTO consent_document_receipts (
      id, subject_id, document_localization_id, document_code, version_label,
      locale, content_hash, kind, channel_code, request_id, correlation_id, occurred_at
    ) VALUES (
      'rollback-legal-receipt', 'rollback-legal-subject', 'rollback-legal-localization',
      'rollback-legal-document', '2026-08', 'pl', REPEAT('c', 64), 'acknowledged',
      'migration-test', 'rollback-legal-request', 'rollback-legal-correlation', CURRENT_TIMESTAMP
    );
    INSERT INTO consent_subjects (id, token_hash, token_key_id)
      VALUES ('rollback-live-subject', REPEAT('c', 64), 'rollback-key');
    INSERT INTO consent_preference_actions (
      id, handoff_proof_id, request_id, request_hash, subject_id,
      protocol_id, correlation_id, policy_version, locale, channel_code, occurred_at
    ) VALUES (
      'rollback-live-action', '44444444-4444-4444-8444-444444444444',
      '44444444-4444-4444-8444-444444444445', REPEAT('d', 64), 'rollback-live-subject',
      'consent.preference.replace', 'rollback-live-correlation',
      '2026-08', 'pl', 'web', CURRENT_TIMESTAMP(6)
    )
  `);
  await expectRejected(
    legalReceiptCorrelation.rollback,
    'Consent 0006 live-receipt rollback'
  );
  await connection.query(`
    DELETE FROM consent_document_receipts WHERE id = 'rollback-legal-receipt';
    DELETE FROM consent_subjects WHERE id = 'rollback-legal-subject';
    DELETE FROM consent_document_localizations WHERE id = 'rollback-legal-localization';
    DELETE FROM consent_document_versions WHERE id = 'rollback-legal-version';
    DELETE FROM consent_documents WHERE id = 'rollback-legal-document';
    DELETE FROM site_locales WHERE code = 'pl'
  `);
  await expectRejected(
    privateIdentities.rollback,
    'Consent 0005 live-evidence rollback'
  );
  await expectRejected(
    preferenceLedger.rollback,
    'Consent 0003 live-evidence rollback'
  );
  await expectOracle(
    privateIdentities.postflight,
    1,
    'Consent 0005 after rejected live-evidence rollback'
  );
  await connection.query(`
    DELETE FROM consent_preference_actions WHERE id = 'rollback-live-action';
    DELETE FROM consent_subjects WHERE id = 'rollback-live-subject'
  `);
  await connection.query(`
    DELETE FROM consent_legal_hold_states;
    DELETE FROM consent_privacy_actions
  `);
  await expectOracle(
    privateIdentities.postflight,
    1,
    'Consent 0005 before rollback'
  );
  await connection.query(legalReceiptCorrelation.rollback);
  await expectOracle(
    legalReceiptCorrelation.postRollback,
    1,
    'Consent 0006 rollback'
  );
  await connection.query(privateIdentities.rollback);
  await expectOracle(
    privateIdentities.postRollback,
    1,
    'Consent 0005 rollback'
  );
  await connection.query(subjectSequence.rollback);
  await expectOracle(subjectSequence.postRollback, 1, 'Consent 0004 rollback');
  await connection.query(preferenceLedger.rollback);
  await expectOracle(preferenceLedger.postRollback, 1, 'Consent 0003 rollback');
  await connection.query(fingerprint.rollback);
  await expectOracle(fingerprint.postRollback, 1, 'Consent 0002 rollback');
  await expectOracle(
    foundation.postflight,
    1,
    'Consent restored 0001 postflight'
  );
  await connection.query(foundation.rollback);
  await expectOracle(foundation.postRollback, 1, 'Consent 0001 rollback');
  await clearFixture();
  completed = true;
  console.log(
    `Verified consent 0001/0002/0003/0004/0005/0006/0007/0008 fresh apply, exact adoption, malformed-shape rejection, legacy identity gate, correlation preflight, timestamp repair, publication precision and rollback safety, ordering-preserving rollback, and rollback in disposable database "${database}".`
  );
} finally {
  if (ownsFixture && !completed) {
    try {
      await clearFixture();
    } catch {
      // Preserve the original failure; the database is explicitly disposable.
    }
  }
  await connection.end();
}
