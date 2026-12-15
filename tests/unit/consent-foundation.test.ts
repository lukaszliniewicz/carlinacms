import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { getTableName } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/mysql-core';
import { describe, expect, it } from 'vitest';
import type { PackageMigrationManifest } from '@carlinacms/core/migrations';
import {
  consentDocumentLocalizations,
  consentDocumentReceipts,
  consentDocumentVersions,
  consentDocuments,
  consentLegalHoldStates,
  consentPrivacyActionBlockers,
  consentPrivacyActions,
  consentPurposeEvents,
  consentPurposes,
  consentSchemaTables,
  consentSubjects
} from '../../packages/modules/consent/src/server/db-schema';
import {
  canonicalizeConsentLocalizedSnapshot,
  computeConsentContentHash
} from '../../packages/modules/consent/src/server/contracts';

const packageRoot = path.resolve('packages/modules/consent');

async function readConsent(relativePath: string): Promise<string> {
  return readFile(path.join(packageRoot, relativePath), 'utf8');
}

const expectedTables = [
  'consent_documents',
  'consent_document_versions',
  'consent_document_localizations',
  'consent_purposes',
  'consent_subjects',
  'consent_document_receipts',
  'consent_purpose_events',
  'consent_preference_actions',
  'consent_privacy_actions',
  'consent_privacy_action_blockers',
  'consent_legal_hold_states'
] as const;

describe('Consent foundation package', () => {
  it('keeps the browser boundary inert and server-only exports explicit', async () => {
    const packageJson = JSON.parse(await readConsent('package.json')) as {
      name: string;
      version: string;
      dependencies: Record<string, string>;
      exports: Record<string, unknown>;
      carlinacms: { schemaVersion: number; migrationManifest: string };
    };
    const index = await readConsent('src/index.ts');
    const definition = await readConsent('src/definition.ts');

    expect(packageJson.name).toBe('@carlinacms/module-consent');
    const { version } = JSON.parse(
      await readFile('packages/cms-core/package.json', 'utf8')
    );
    expect(packageJson.version).toBe(version);
    expect(packageJson.carlinacms).toMatchObject({
      schemaVersion: 8,
      migrationManifest: 'migrations/manifest.json'
    });
    expect(packageJson.dependencies).toMatchObject({
      '@carlinacms/core': `workspace:${version}`,
      '@carlinacms/sveltekit': `workspace:${version}`,
      'drizzle-orm': '0.45.2'
    });
    expect(packageJson.exports['./server/*']).toBe('./src/server/*.ts');
    expect(index).toContain("export * from './definition';");
    expect(index).toContain("export * from './types';");
    expect(index).toContain("export * from './public';");
    expect(index).not.toContain('./server');
    expect(definition).toContain("id: 'consent'");
    expect(definition).toContain("id: 'consent.admin.navigation'");
    expect(definition).toContain("id: 'consent.admin.screen'");
    expect(definition).toContain("id: 'consent.preference.replace'");
    expect(definition).toContain('consentPreferenceReplaceOperation,');
  });

  it('declares exactly eleven tables with named keys, FKs, uniques, indexes, and checks', () => {
    expect(consentSchemaTables).toHaveLength(11);
    expect(consentSchemaTables.map(getTableName)).toEqual(expectedTables);

    const foreignKeys = Object.fromEntries(
      consentSchemaTables.flatMap((table) =>
        getTableConfig(table).foreignKeys.map((foreignKey) => {
          const reference = foreignKey.reference();
          return [
            foreignKey.getName(),
            [
              getTableName(table),
              ...reference.columns.map((column) => column.name),
              getTableName(reference.foreignTable),
              ...reference.foreignColumns.map((column) => column.name),
              foreignKey.onDelete,
              foreignKey.onUpdate
            ]
          ] as const;
        })
      )
    );

    expect(Object.keys(foreignKeys).sort()).toEqual([
      'consent_document_localizations_locale_fk',
      'consent_document_localizations_version_fk',
      'consent_document_receipts_localization_fk',
      'consent_document_receipts_subject_fk',
      'consent_document_versions_document_fk',
      'consent_legal_hold_states_placed_action_fk',
      'consent_legal_hold_states_released_action_fk',
      'consent_preference_actions_subject_fk',
      'consent_privacy_action_blockers_action_fk',
      'consent_purpose_events_localization_fk',
      'consent_purpose_events_purpose_fk',
      'consent_purpose_events_subject_fk'
    ]);
    expect(
      Object.values(foreignKeys).every(
        (value) => value.at(-2) === 'restrict' || value.at(-2) === 'cascade'
      )
    ).toBe(true);
    expect(
      Object.values(foreignKeys).some((value) =>
        String(value[3]).startsWith('crm_')
      )
    ).toBe(false);

    const indexes = consentSchemaTables.flatMap((table) => [
      ...getTableConfig(table).indexes.map((item) => item.config.name),
      ...getTableConfig(table).uniqueConstraints.map((item) => item.name)
    ]);
    expect(new Set(indexes).size).toBe(indexes.length);
    expect(indexes).toEqual(
      expect.arrayContaining([
        'consent_documents_code_unique',
        'consent_document_versions_document_version_unique',
        'consent_document_localizations_version_locale_unique',
        'consent_purposes_code_unique',
        'consent_subjects_token_hash_unique',
        'consent_document_receipts_request_id_unique',
        'consent_purpose_events_request_id_unique',
        'consent_purpose_events_subject_sequence_unique',
        'consent_privacy_actions_request_id_unique',
        'consent_preference_actions_handoff_proof_unique',
        'consent_preference_actions_request_id_unique',
        'consent_preference_actions_protocol_correlation_unique'
      ])
    );

    const checks = consentSchemaTables.flatMap((table) =>
      getTableConfig(table).checks.map((item) => item.name)
    );
    expect(checks).toContain('consent_subjects_token_pair_ck');
    expect(checks).toContain('consent_purpose_events_grant_notice_ck');
    expect(checks).toContain('consent_purpose_events_subject_sequence_ck');
    expect(checks).toContain('consent_privacy_action_blockers_code_ck');
    expect(checks).toContain('consent_legal_hold_states_chronology_ck');
    expect(checks).toContain('consent_privacy_actions_request_hash_ck');
    expect(checks).toContain('consent_preference_actions_request_hash_ck');
    expect(checks).toContain('consent_preference_actions_handoff_proof_ck');
    expect(checks).toContain(
      'consent_document_receipts_correlation_nonblank_ck'
    );
    expect(checks).toContain('consent_document_receipts_timestamp_order_ck');
    expect(checks).toHaveLength(56);

    const purposeEventIndexes = getTableConfig(
      consentPurposeEvents
    ).indexes.map((item) => item.config.name);
    expect(purposeEventIndexes).not.toContain(
      'consent_purpose_events_request_idx'
    );
  });

  it('keeps append-only evidence append-only and never imports CRM or raw request data', async () => {
    const schema = await readConsent('src/server/db-schema.ts');
    const contracts = await readConsent('src/server/contracts.ts');
    const sql = await readConsent(
      'migrations/0001-consent-evidence-foundation.sql'
    );

    for (const table of [
      consentDocumentReceipts,
      consentPurposeEvents,
      consentPrivacyActions,
      consentPrivacyActionBlockers
    ]) {
      const columns = Object.keys(getTableConfig(table).columns);
      expect(columns).not.toContain('updatedAt');
      expect(columns).not.toContain('lockVersion');
    }
    expect(schema).not.toMatch(/from ['"]@carlinacms\/module-crm/);
    expect(contracts).not.toMatch(/from ['"]@carlinacms\/module-crm/);
    expect(sql).not.toMatch(/crm_part(?:y|ies)|crm_/i);
    expect(sql).not.toMatch(
      /raw_token|user_agent|device_fingerprint|ip_address|full_payload|export_payload/i
    );
    expect(schema).not.toMatch(
      /rawToken|userAgent|deviceFingerprint|ipAddress|fullPayload|exportPayload/
    );
    expect(contracts).toContain(
      'raw-token persistence is not a supported fallback'
    );
    expect(contracts).toContain('documentCode');
    expect(contracts).toContain('contentHash');
  });

  it('uses one domain-separated canonical snapshot hash contract', () => {
    const snapshot = {
      documentCode: 'terms' as never,
      versionLabel: '2026-08-24',
      locale: 'pl',
      title: 'Regulamin',
      bodyHtml: '<p>Treść</p>'
    };

    expect(canonicalizeConsentLocalizedSnapshot(snapshot)).toBe(
      'carlinacms:consent-localized-snapshot:v1\n' +
        '["terms","2026-08-24","pl","Regulamin","<p>Treść</p>"]'
    );
    expect(computeConsentContentHash(snapshot)).toMatch(/^[0-9a-f]{64}$/);
    expect(
      computeConsentContentHash({ ...snapshot, bodyHtml: '<p>Treść </p>' })
    ).not.toBe(computeConsentContentHash(snapshot));
  });

  it('proves migration identity, artifact checksums, adoption, and rollback safeguards', async () => {
    const manifest = JSON.parse(
      await readConsent('migrations/manifest.json')
    ) as PackageMigrationManifest;
    const migration = manifest.migrations[0];
    const fingerprintMigration = manifest.migrations[1];
    expect(manifest).toMatchObject({
      owner: '@carlinacms/module-consent',
      schemaVersion: 8
    });
    expect(migration).toMatchObject({
      id: '@carlinacms/module-consent:0001',
      introducedIn: '0.6.0',
      file: 'migrations/0001-consent-evidence-foundation.sql',
      dependsOn: ['@carlinacms/sveltekit:0004']
    });
    expect(migration?.adoption).toMatchObject({
      coversPostflightOf: ['@carlinacms/module-consent:0001']
    });
    expect(fingerprintMigration).toMatchObject({
      id: '@carlinacms/module-consent:0002',
      introducedIn: '0.6.0',
      file: 'migrations/0002-privacy-request-fingerprint.sql',
      dependsOn: ['@carlinacms/module-consent:0001']
    });
    expect(fingerprintMigration?.adoption).toMatchObject({
      coversPostflightOf: [
        '@carlinacms/module-consent:0001',
        '@carlinacms/module-consent:0002'
      ]
    });
    expect(manifest.migrations[2]).toMatchObject({
      id: '@carlinacms/module-consent:0003',
      file: 'migrations/0003-preference-action-ledger.sql',
      dependsOn: ['@carlinacms/module-consent:0002']
    });
    expect(manifest.migrations[3]).toMatchObject({
      id: '@carlinacms/module-consent:0004',
      file: 'migrations/0004-purpose-event-subject-sequence.sql',
      dependsOn: ['@carlinacms/module-consent:0003'],
      adoption: {
        coversPostflightOf: [
          '@carlinacms/module-consent:0001',
          '@carlinacms/module-consent:0002',
          '@carlinacms/module-consent:0003',
          '@carlinacms/module-consent:0004'
        ]
      }
    });
    expect(manifest.migrations[4]).toMatchObject({
      id: '@carlinacms/module-consent:0005',
      file: 'migrations/0005-private-preference-identities.sql',
      dependsOn: ['@carlinacms/module-consent:0004'],
      adoption: {
        coversPostflightOf: [
          '@carlinacms/module-consent:0001',
          '@carlinacms/module-consent:0002',
          '@carlinacms/module-consent:0003',
          '@carlinacms/module-consent:0004',
          '@carlinacms/module-consent:0005'
        ]
      }
    });
    expect(manifest.migrations[5]).toMatchObject({
      id: '@carlinacms/module-consent:0006',
      file: 'migrations/0006-legal-receipt-correlation.sql',
      dependsOn: ['@carlinacms/module-consent:0005'],
      adoption: {
        coversPostflightOf: [
          '@carlinacms/module-consent:0001',
          '@carlinacms/module-consent:0002',
          '@carlinacms/module-consent:0003',
          '@carlinacms/module-consent:0004',
          '@carlinacms/module-consent:0005',
          '@carlinacms/module-consent:0006'
        ]
      }
    });

    const artifacts = manifest.migrations
      .flatMap((item) => {
        expect(item.safety).toBeDefined();
        return [
          item,
          {
            file: item.safety.preflight.file,
            checksum: item.safety.preflight.checksum
          },
          {
            file: item.safety.postflight.file,
            checksum: item.safety.postflight.checksum
          },
          {
            file: item.safety.rollback.file,
            checksum: item.safety.rollback.checksum
          },
          {
            file: item.safety.postRollback.file,
            checksum: item.safety.postRollback.checksum
          },
          item.adoption?.postflight && {
            file: item.adoption.postflight.file,
            checksum: item.adoption.postflight.checksum
          }
        ];
      })
      .filter(Boolean) as Array<{ file: string; checksum: string }>;
    for (const artifact of artifacts) {
      const contents = await readConsent(artifact.file);
      expect(createHash('sha256').update(contents).digest('hex')).toBe(
        artifact.checksum
      );
    }

    const preflight = await readConsent(
      'migrations/0001-consent-evidence-foundation.preflight.sql'
    );
    const apply = await readConsent(
      'migrations/0001-consent-evidence-foundation.sql'
    );
    const postflight = await readConsent(
      'migrations/0001-consent-evidence-foundation.postflight.sql'
    );
    const adoption = await readConsent(
      'migrations/0001-consent-evidence-foundation.adoption-postflight.sql'
    );
    const rollback = await readConsent(
      'migrations/0001-consent-evidence-foundation.rollback.sql'
    );
    const postRollback = await readConsent(
      'migrations/0001-consent-evidence-foundation.post-rollback.sql'
    );

    expect(preflight).toContain("table_name LIKE 'consent");
    expect(preflight).not.toMatch(
      /CREATE TABLE|ALTER TABLE|DROP TABLE|INSERT INTO/i
    );
    expect(postflight).toContain('namespace.owned_table_count = 10');
    expect(postflight).toContain('totals.owned_column_count = 93');
    expect(postflight).toContain('totals.owned_index_count = 37');
    expect(postflight).toContain('totals.foreign_key_count = 11');
    expect(postflight).toContain('column_fingerprint');
    expect(postflight).toContain('index_fingerprint');
    expect(postflight).toContain('foreign_key_fingerprint');
    expect(postflight).toContain('mariadb_check_fingerprint');
    expect(postflight).toContain('mysql_check_fingerprint');
    expect(postflight).toContain('check_enforcement_metadata_capable');
    expect(postflight).toContain('check_enforcement_metadata_mariadb');
    expect(postflight).toContain('unenforced_check_count');
    expect(postflight).toContain('cross_schema_foreign_key_count');
    expect(postflight).toContain('crm_foreign_key_count');
    expect(adoption).toContain('totals.owned_column_count = 93');
    expect(adoption).toContain('totals.owned_index_count = 37');
    expect(adoption).toContain('totals.foreign_key_count = 11');
    expect(adoption).toContain('matched.matched_table_contract_count = 10');
    expect(adoption).toContain('totals.crm_foreign_key_count = 0');
    expect(apply).toContain('active = FALSE');
    expect(apply).toContain('reason_code IS NULL AND placed_action_id IS NULL');
    expect(apply).not.toContain('consent_purpose_events_request_idx');
    expect(
      rollback.indexOf('DROP TABLE consent_legal_hold_states')
    ).toBeLessThan(rollback.indexOf('DROP TABLE consent_documents'));
    expect(postRollback).toContain("'consent_legal_hold_states'");

    const requestFingerprint = await readConsent(
      'migrations/0002-privacy-request-fingerprint.sql'
    );
    const requestFingerprintPostflight = await readConsent(
      'migrations/0002-privacy-request-fingerprint.postflight.sql'
    );
    const requestFingerprintAdoption = await readConsent(
      'migrations/0002-privacy-request-fingerprint.adoption-postflight.sql'
    );
    const requestFingerprintRollback = await readConsent(
      'migrations/0002-privacy-request-fingerprint.rollback.sql'
    );
    expect(requestFingerprint).toContain('ADD COLUMN request_hash');
    expect(requestFingerprintPostflight).toContain(
      'totals.owned_column_count = 94'
    );
    expect(requestFingerprintPostflight).toContain(
      '@consent_0002_check_count = 46'
    );
    expect(requestFingerprintAdoption).toContain(
      'matched.matched_table_contract_count = 10'
    );
    expect(requestFingerprintRollback).toContain('consent_0002_rollback_guard');

    const subjectSequence = await readConsent(
      'migrations/0004-purpose-event-subject-sequence.sql'
    );
    const subjectSequencePreflight = await readConsent(
      'migrations/0004-purpose-event-subject-sequence.preflight.sql'
    );
    await readConsent(
      'migrations/0004-purpose-event-subject-sequence.postflight.sql'
    );
    const subjectSequenceAdoption = await readConsent(
      'migrations/0004-purpose-event-subject-sequence.adoption-postflight.sql'
    );
    const subjectSequenceRollback = await readConsent(
      'migrations/0004-purpose-event-subject-sequence.rollback.sql'
    );
    const subjectSequencePostRollback = await readConsent(
      'migrations/0004-purpose-event-subject-sequence.post-rollback.sql'
    );
    expect(subjectSequencePreflight).not.toMatch(
      /CREATE TABLE|ALTER TABLE|DROP TABLE|INSERT INTO/i
    );
    expect(subjectSequence).toContain('ROW_NUMBER() OVER');
    expect(subjectSequence).toContain('ORDER BY occurred_at, BINARY id');
    expect(subjectSequence).toContain('BIGINT UNSIGNED');
    expect(subjectSequence).toContain('CHECK (subject_sequence >= 1)');
    expect(subjectSequenceAdoption).toContain('subject ordering contract');
    expect(subjectSequenceRollback).toContain('consent_0004_rollback_guard');
    expect(subjectSequenceRollback).toContain(
      'DROP TEMPORARY TABLE consent_0004_rollback_guard'
    );
    expect(subjectSequencePostRollback).toContain('subject_sequence');

    const privateIdentities = await readConsent(
      'migrations/0005-private-preference-identities.sql'
    );
    const privatePreflight = await readConsent(
      'migrations/0005-private-preference-identities.preflight.sql'
    );
    const privatePostflight = await readConsent(
      'migrations/0005-private-preference-identities.postflight.sql'
    );
    const privateAdoption = await readConsent(
      'migrations/0005-private-preference-identities.adoption-postflight.sql'
    );
    const privateRollback = await readConsent(
      'migrations/0005-private-preference-identities.rollback.sql'
    );
    expect(privatePreflight).not.toMatch(
      /CREATE TABLE|ALTER TABLE|DROP TABLE|INSERT INTO/i
    );
    expect(privateIdentities).toContain('protocol_correlation_unique');
    expect(privateIdentities).toContain('historical evidence identities');
    expect(privatePreflight).toContain(
      'COUNT(*) FROM consent_preference_actions) = 0'
    );
    expect(privatePreflight).toContain(
      'COUNT(*) FROM consent_purpose_events) = 0'
    );
    expect(privateIdentities).not.toContain('UPDATE consent_');
    expect(privateIdentities).not.toContain('DROP TABLE');
    expect(privatePostflight).toContain('varchar(36)');
    expect(privateAdoption).toContain('matched_table_contract_count = 11');
    expect(privateAdoption).toContain('owned_index_count = 43');
    expect(privateRollback).toContain('consent_0005_rollback_guard');

    const legalReceipt = await readConsent(
      'migrations/0006-legal-receipt-correlation.sql'
    );
    const legalReceiptPreflight = await readConsent(
      'migrations/0006-legal-receipt-correlation.preflight.sql'
    );
    const legalReceiptPostflight = await readConsent(
      'migrations/0006-legal-receipt-correlation.postflight.sql'
    );
    const legalReceiptAdoption = await readConsent(
      'migrations/0006-legal-receipt-correlation.adoption-postflight.sql'
    );
    const legalReceiptRollback = await readConsent(
      'migrations/0006-legal-receipt-correlation.rollback.sql'
    );
    const legalReceiptPostRollback = await readConsent(
      'migrations/0006-legal-receipt-correlation.post-rollback.sql'
    );
    expect(legalReceiptPreflight).not.toMatch(
      /CREATE TABLE|ALTER TABLE|DROP TABLE|INSERT INTO/i
    );
    expect(legalReceiptPreflight).toContain('receipt_count = 0');
    expect(legalReceiptPreflight).toContain('correlation_column_count = 0');
    expect(legalReceipt).toContain('ADD COLUMN correlation_id');
    expect(legalReceipt).toContain(
      'consent_document_receipts_correlation_nonblank_ck'
    );
    expect(legalReceiptPostflight).toContain('column_count = 13');
    expect(legalReceiptPostflight).toContain('check_count = 5');
    expect(legalReceiptAdoption).toContain('owned_column_count = 108');
    expect(legalReceiptAdoption).toContain('matched_table_contract_count = 11');
    expect(legalReceiptAdoption).toMatch(
      /^\/\* Exact aggregate adoption oracle for Consent 0001-0006\. \*\/\n\/\* Keep this oracle independent of any preceding package's session settings\. \*\/\nSET SESSION group_concat_max_len = 1048576;/
    );
    expect(
      legalReceiptAdoption.indexOf(
        'SET SESSION group_concat_max_len = 1048576;'
      )
    ).toBeLessThan(legalReceiptAdoption.indexOf('WITH expected_contract AS'));
    expect(legalReceiptAdoption).toContain(
      "'9175eadd016c409a2029d6d4b69231d0cdac130d50f49409f5d753caac321d48', '4c765ae6c73d1edb29a1d9aea962bee32f9d9a6a3bb57b91916b6a09001df3e7'"
    );
    expect(legalReceiptAdoption).not.toContain(
      '9e587929383bc61641ec6da36567f29fe87842d67d52e69f00d3f12521610f44'
    );
    expect(legalReceiptRollback).toContain('consent_0006_rollback_guard');
    expect(legalReceiptPostRollback).toContain('correlation_id');

    const timestampPrecision = manifest.migrations[6];
    expect(timestampPrecision).toMatchObject({
      id: '@carlinacms/module-consent:0007',
      file: 'migrations/0007-legal-receipt-timestamp-precision.sql',
      dependsOn: ['@carlinacms/module-consent:0006'],
      adoption: {
        coversPostflightOf: [
          '@carlinacms/module-consent:0001',
          '@carlinacms/module-consent:0002',
          '@carlinacms/module-consent:0003',
          '@carlinacms/module-consent:0004',
          '@carlinacms/module-consent:0005',
          '@carlinacms/module-consent:0006',
          '@carlinacms/module-consent:0007'
        ]
      }
    });

    const timestampApply = await readConsent(
      'migrations/0007-legal-receipt-timestamp-precision.sql'
    );
    const timestampPreflight = await readConsent(
      'migrations/0007-legal-receipt-timestamp-precision.preflight.sql'
    );
    const timestampPostflight = await readConsent(
      'migrations/0007-legal-receipt-timestamp-precision.postflight.sql'
    );
    const timestampAdoption = await readConsent(
      'migrations/0007-legal-receipt-timestamp-precision.adoption-postflight.sql'
    );
    const timestampRollback = await readConsent(
      'migrations/0007-legal-receipt-timestamp-precision.rollback.sql'
    );
    const timestampPostRollback = await readConsent(
      'migrations/0007-legal-receipt-timestamp-precision.post-rollback.sql'
    );
    expect(timestampApply).toContain(
      'MODIFY created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)'
    );
    expect(
      timestampApply.indexOf('UPDATE consent_document_receipts')
    ).toBeGreaterThan(timestampApply.indexOf('MODIFY created_at DATETIME(6)'));
    expect(timestampApply).toContain('WHERE created_at < occurred_at');
    expect(timestampApply).toContain(
      'occurred_at < DATE_ADD(created_at, INTERVAL 1 SECOND)'
    );
    expect(
      timestampApply.indexOf(
        'ADD CONSTRAINT consent_document_receipts_timestamp_order_ck'
      )
    ).toBeGreaterThan(
      timestampApply.indexOf('UPDATE consent_document_receipts')
    );
    expect(timestampPreflight).not.toMatch(
      /CREATE TABLE|ALTER TABLE|DROP TABLE|INSERT INTO/i
    );
    expect(timestampPreflight).toContain('check_fingerprint IN');
    expect(timestampPreflight).toContain('chronology_check_count = 0');
    expect(timestampPreflight).toContain('unrepairable_chronology_count = 0');
    expect(timestampAdoption).toContain('owned_column_count = 108');
    expect(timestampAdoption).toContain('@consent_0007_check_count = 56');
    expect(timestampAdoption).toContain(
      'matched.matched_table_contract_count = 11'
    );
    expect(timestampAdoption).toContain(
      "'476cd6ec3b3427f5cde59b4ff41471a644abfa2703e06d88974afa185f8d1d29', '6ef42f29107ebf5bc7ca5e9be5c0624d64f9e51daa3fa18cab1034ce5c6493b2'"
    );
    expect(timestampPostflight).toContain(
      "column_fingerprint = '975d787b8b5f93ca7c81c962a4cb519f7ac2653962032403e214d7365819cd68'"
    );
    expect(timestampPostflight).toContain('check_count = 6');
    expect(timestampPostflight).toContain('chronology_violation_count = 0');
    expect(timestampRollback).toContain('consent_0007_rollback_guard');
    expect(timestampRollback).toContain('MICROSECOND(created_at) <> 0');
    expect(timestampRollback).toContain(
      'consent_document_receipts_timestamp_order_ck'
    );
    expect(timestampPostRollback).toContain('check_count = 5');
    expect(timestampPostRollback).toContain('chronology_check_count = 0');
    for (const oracle of [
      postflight,
      adoption,
      requestFingerprintPostflight,
      requestFingerprintAdoption,
      privateAdoption,
      legalReceiptPostflight,
      legalReceiptAdoption,
      timestampPostflight,
      timestampAdoption
    ]) {
      expect(oracle).toContain(
        'SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE()'
      );
      expect(oracle).toContain("('consent_document_receipts','request_id')");
      expect(oracle).not.toContain("WHEN RIGHT(collation_name, 4) = '_bin'");
    }
  });

  it('preserves millisecond document publication precision and guards v8 rollback', async () => {
    for (const column of [
      consentDocumentVersions.effectiveAt,
      consentDocumentVersions.publishedAt
    ]) {
      expect(column.getSQLType()).toBe('datetime(3)');
      expect(column.dataType).toBe('date');
      expect(column.notNull).toBe(false);
      expect(column.hasDefault).toBe(false);
    }

    const manifest = JSON.parse(
      await readConsent('migrations/manifest.json')
    ) as PackageMigrationManifest;
    expect(manifest.schemaVersion).toBe(8);
    expect(manifest.migrations).toHaveLength(8);
    const migration = manifest.migrations[7];
    expect(migration).toMatchObject({
      id: '@carlinacms/module-consent:0008',
      introducedIn: '0.7.13',
      dependsOn: ['@carlinacms/module-consent:0007'],
      safety: {
        backup: {
          required: true,
          maxAgeHours: 24,
          restoreVerificationRequired: true
        }
      },
      adoption: {
        coversPostflightOf: Array.from(
          { length: 8 },
          (_, index) =>
            `@carlinacms/module-consent:${String(index + 1).padStart(4, '0')}`
        )
      }
    });

    const stem = 'migrations/0008-document-publication-precision';
    const [apply, preflight, postflight, adoption, rollback, postRollback] =
      await Promise.all(
        [
          `${stem}.sql`,
          `${stem}.preflight.sql`,
          `${stem}.postflight.sql`,
          `${stem}.adoption-postflight.sql`,
          `${stem}.rollback.sql`,
          `${stem}.post-rollback.sql`
        ].map(readConsent)
      );
    const statements = apply.replace(/\/\*[\s\S]*?\*\//g, '').trim();
    expect(statements).toBe(
      'ALTER TABLE consent_document_versions\n' +
        '  MODIFY effective_at DATETIME(3) NULL,\n' +
        '  MODIFY published_at DATETIME(3) NULL;'
    );
    const oldFingerprint =
      'a107cc45f5fda94429a6bb02d954592a5bbdf06e1175c660cf1b820bd4036847';
    const newFingerprint =
      '7917855f34addf828af8250aff3b31653227a5d00fab86c7d710a9b4db401fab';
    for (const oracle of [preflight, postflight, adoption, postRollback]) {
      expect(oracle).toContain('namespace.owned_table_count = 11');
      expect(oracle).toContain('namespace.owned_table_engine_count = 11');
      expect(oracle).toContain('totals.owned_column_count = 108');
      expect(oracle).toContain('totals.owned_index_count = 43');
      expect(oracle).toContain('totals.owned_index_part_count = 67');
      expect(oracle).toContain('totals.foreign_key_count = 12');
      expect(oracle).toContain('@consent_0008_check_count = 56');
      expect(oracle).toContain('@consent_0008_unenforced_check_count = 0');
      expect(oracle).toContain('matched.matched_table_contract_count = 11');
      expect(oracle).toContain('totals.cross_schema_foreign_key_count = 0');
      expect(oracle).toContain('totals.crm_foreign_key_count = 0');
      for (const table of expectedTables) {
        expect(oracle).toContain(`'${table}'`);
      }
      expect(oracle).not.toMatch(
        /CREATE TABLE|ALTER TABLE|DROP TABLE|INSERT INTO|UPDATE consent_|DELETE FROM/i
      );
    }
    for (const oracle of [preflight, postRollback]) {
      expect(oracle.split(oldFingerprint)).toHaveLength(3);
      expect(oracle).not.toContain(newFingerprint);
    }
    for (const oracle of [postflight, adoption]) {
      expect(oracle.split(newFingerprint)).toHaveLength(3);
      expect(oracle).not.toContain(oldFingerprint);
    }

    expect(rollback).toContain('MICROSECOND(effective_at) <> 0');
    expect(rollback).toContain('MICROSECOND(published_at) <> 0');
    expect(rollback).toContain('SELECT COUNT(*) = 0');
    expect(rollback).toContain(
      "IF(@consent_0008_rollback_safe,\n  'ALTER TABLE consent_document_versions"
    );
    expect(rollback).toContain(
      'MODIFY effective_at DATETIME NULL, MODIFY published_at DATETIME NULL'
    );
    expect(rollback).toContain("'DO 0'");
    expect(rollback).toContain('CHECK (violation = 0)');
    expect(rollback).toContain('SELECT IF(@consent_0008_rollback_safe, 0, 1)');
    const lock = rollback.indexOf(
      'LOCK TABLES consent_document_versions WRITE;'
    );
    const safetyCount = rollback.indexOf('SELECT COUNT(*) = 0');
    const execute = rollback.indexOf('EXECUTE consent_0008_rollback_stmt;');
    const guard = rollback.indexOf('INSERT INTO consent_0008_rollback_guard');
    const unlock = rollback.indexOf('UNLOCK TABLES;');
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(safetyCount).toBeGreaterThan(lock);
    expect(execute).toBeGreaterThan(safetyCount);
    expect(guard).toBeGreaterThan(execute);
    expect(unlock).toBeGreaterThan(guard);
    expect(rollback.slice(lock, guard)).not.toContain('UNLOCK TABLES');
    expect(rollback).not.toMatch(
      /UPDATE consent_|DELETE FROM|DROP TABLE consent_/i
    );
  });

  it('keeps the schema table exports stable and does not expose private rows at the root', () => {
    expect(consentDocuments).toBeDefined();
    expect(consentDocumentVersions).toBeDefined();
    expect(consentDocumentLocalizations).toBeDefined();
    expect(consentPurposes).toBeDefined();
    expect(consentSubjects).toBeDefined();
    expect(consentDocumentReceipts).toBeDefined();
    expect(consentPurposeEvents).toBeDefined();
    expect(consentPrivacyActions).toBeDefined();
    expect(consentPrivacyActionBlockers).toBeDefined();
    expect(consentLegalHoldStates).toBeDefined();
  });
});
