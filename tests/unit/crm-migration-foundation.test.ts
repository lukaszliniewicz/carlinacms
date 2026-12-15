import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compactCode } from '../helpers/source-contracts';

const crmRoot = path.resolve('packages/modules/crm');

async function readCrm(relativePath: string) {
  return readFile(path.join(crmRoot, relativePath), 'utf8');
}

describe('CRM migration foundation', () => {
  it('publishes immutable schema-v6 migrations after the privacy foundation', async () => {
    const packageManifest = JSON.parse(await readCrm('package.json'));
    const migrationManifest = JSON.parse(
      await readCrm('migrations/manifest.json')
    );
    const first = migrationManifest.migrations[0];
    const second = migrationManifest.migrations[1];
    const third = migrationManifest.migrations[2];
    const fourth = migrationManifest.migrations[3];
    const fifth = migrationManifest.migrations[4];
    const sixth = migrationManifest.migrations[5];

    expect(packageManifest.carlinacms.schemaVersion).toBe(6);
    expect(migrationManifest.schemaVersion).toBe(6);
    expect(first.id).toBe('@carlinacms/module-crm:0001');
    expect(first.checksum).toBe(
      'bf9a8da19817a421033f1bf22c08a37fa98992df5ab1e98879f01e7823897de7'
    );
    expect(second).toMatchObject({
      id: '@carlinacms/module-crm:0002',
      dependsOn: ['@carlinacms/module-crm:0001'],
      file: 'migrations/0002-interaction-request-id.sql'
    });
    expect(third).toMatchObject({
      id: '@carlinacms/module-crm:0003',
      dependsOn: ['@carlinacms/module-crm:0002'],
      file: 'migrations/0003-party-merge-redirects.sql'
    });
    expect(fourth).toMatchObject({
      id: '@carlinacms/module-crm:0004',
      introducedIn: '0.6.0',
      dependsOn: ['@carlinacms/module-crm:0003'],
      file: 'migrations/0004-privacy-lifecycle-foundation.sql'
    });
    expect(fifth).toMatchObject({
      id: '@carlinacms/module-crm:0005',
      introducedIn: '0.6.0',
      dependsOn: ['@carlinacms/module-crm:0004'],
      file: 'migrations/0005-privacy-family-commitment.sql'
    });
    expect(sixth).toMatchObject({
      id: '@carlinacms/module-crm:0006',
      introducedIn: '0.6.0',
      dependsOn: ['@carlinacms/module-crm:0005'],
      file: 'migrations/0006-privacy-operation-reviews.sql'
    });
    expect(sixth.adoption).toMatchObject({
      coversPostflightOf: [
        '@carlinacms/module-crm:0001',
        '@carlinacms/module-crm:0002',
        '@carlinacms/module-crm:0003',
        '@carlinacms/module-crm:0004',
        '@carlinacms/module-crm:0005',
        '@carlinacms/module-crm:0006'
      ],
      postflight: {
        file: 'migrations/0006-privacy-operation-reviews.adoption-postflight.sql',
        checksum:
          '9527e4828d03fb220c85c8cf389e5d1f35e466672029666ec5162ea04a068d80'
      }
    });

    for (const artifact of [
      { file: second.file, checksum: second.checksum },
      second.safety.preflight,
      second.safety.postflight,
      second.safety.rollback,
      second.safety.postRollback,
      { file: third.file, checksum: third.checksum },
      third.safety.preflight,
      third.safety.postflight,
      third.safety.rollback,
      third.safety.postRollback,
      { file: fourth.file, checksum: fourth.checksum },
      fourth.safety.preflight,
      fourth.safety.postflight,
      fourth.safety.rollback,
      fourth.safety.postRollback,
      { file: fifth.file, checksum: fifth.checksum },
      fifth.safety.preflight,
      fifth.safety.postflight,
      fifth.safety.rollback,
      fifth.safety.postRollback,
      { file: sixth.file, checksum: sixth.checksum },
      sixth.safety.preflight,
      sixth.safety.postflight,
      sixth.safety.rollback,
      sixth.safety.postRollback,
      {
        file: sixth.adoption.postflight.file,
        checksum: sixth.adoption.postflight.checksum
      }
    ]) {
      const contents = await readCrm(artifact.file);
      expect(createHash('sha256').update(contents).digest('hex')).toBe(
        artifact.checksum
      );
    }
  });

  it('keeps request ids nullable, opaque, binary-collated, and globally unique', async () => {
    const apply = await readCrm('migrations/0002-interaction-request-id.sql');
    const schema = await readCrm('src/server/db-schema.ts');
    const database = await readCrm('src/server/database.ts');

    expect(apply).toContain(
      'ADD COLUMN request_id VARCHAR(128)\n    CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL'
    );
    expect(apply).toContain(
      'ADD UNIQUE KEY crm_interactions_request_id_unique (request_id)'
    );
    expect(schema).toContain(
      "requestId: opaqueIdentifier('request_id', { length: 128 })"
    );
    expect(schema).toContain(
      "uniqueIndex('crm_interactions_request_id_unique').on(table.requestId)"
    );
    expect(database).toContain(
      'readonly crmInteractions: typeof crmInteractions;'
    );
  });

  it('models merged parties, origin provenance, and bounded review evidence', async () => {
    const schema = await readCrm('src/server/db-schema.ts');
    const database = await readCrm('src/server/database.ts');
    const types = await readCrm('src/types.ts');
    const apply = await readCrm('migrations/0003-party-merge-redirects.sql');
    const rollback = await readCrm(
      'migrations/0003-party-merge-redirects.rollback.sql'
    );
    const postRollback = await readCrm(
      'migrations/0003-party-merge-redirects.post-rollback.sql'
    );

    expect(compactCode(types)).toContain(compactCode("| 'merged';"));
    expect(schema).toContain(
      "sql`${table.state} IN ('active', 'restricted', 'anonymized', 'merged')`"
    );
    expect(schema).toContain(
      "originPartyId: varchar('origin_party_id', { length: 36 })"
    );
    expect(schema).toContain('export const crmPartyMergeRedirects');
    expect(schema).toContain('export const crmPartyMergeReviews');
    expect(database).toContain(
      'readonly crmPartyMergeRedirects: typeof crmPartyMergeRedirects;'
    );
    expect(database).toContain(
      'readonly crmPartyMergeReviews: typeof crmPartyMergeReviews;'
    );
    expect(apply).toContain('UNIQUE (request_id)');
    expect(apply).toContain(
      'INDEX crm_party_merge_redirects_merged_idx (merged_at, id)'
    );
    expect(apply).toContain('UNIQUE (token_hash)');
    expect(apply).toContain('UNIQUE (request_id)');
    expect(apply).toContain('ON DELETE RESTRICT ON UPDATE RESTRICT');
    expect(apply).toContain('CHECK (loser_party_id <> survivor_party_id)');
    expect(rollback).toContain(
      'CREATE TEMPORARY TABLE crm_0003_rollback_guard'
    );
    expect(rollback).not.toContain(
      'ADD CONSTRAINT crm_party_merge_redirects_rollback_empty_ck'
    );
    expect(postRollback).toContain("CHAR(92), ''");
    expect(postRollback).toContain("'_latin1', ''");
    expect(postRollback).toContain(
      "LEFT(compact_clause, 1) = '(' AND RIGHT(compact_clause, 1) = ')'"
    );
    expect(postRollback).toContain('normalized_checks');
    expect(postRollback).toContain("tc.table_name = 'crm_parties'");
    expect(postRollback).toContain(
      "normalized_clause = 'statein(''active'',''restricted'',''anonymized'')'"
    );
  });

  it('models privacy evidence without storing raw export payloads or tokens', async () => {
    const schema = await readCrm('src/server/db-schema.ts');
    const database = await readCrm('src/server/database.ts');
    const mergePreflight = await readCrm(
      'migrations/0003-party-merge-redirects.preflight.sql'
    );
    const privacyPreflight = await readCrm(
      'migrations/0004-privacy-lifecycle-foundation.preflight.sql'
    );
    const apply = await readCrm(
      'migrations/0004-privacy-lifecycle-foundation.sql'
    );
    const rollback = await readCrm(
      'migrations/0004-privacy-lifecycle-foundation.rollback.sql'
    );
    const postRollback = await readCrm(
      'migrations/0004-privacy-lifecycle-foundation.post-rollback.sql'
    );
    const postflight = await readCrm(
      'migrations/0004-privacy-lifecycle-foundation.postflight.sql'
    );
    const v2Schema = await readCrm('src/server/db-schema.ts');
    const v2Apply = await readCrm(
      'migrations/0005-privacy-family-commitment.sql'
    );
    const v2Preflight = await readCrm(
      'migrations/0005-privacy-family-commitment.preflight.sql'
    );
    const v2Postflight = await readCrm(
      'migrations/0005-privacy-family-commitment.postflight.sql'
    );
    const v2Rollback = await readCrm(
      'migrations/0005-privacy-family-commitment.rollback.sql'
    );
    const v3Apply = await readCrm(
      'migrations/0006-privacy-operation-reviews.sql'
    );
    const v3Preflight = await readCrm(
      'migrations/0006-privacy-operation-reviews.preflight.sql'
    );
    const v3Postflight = await readCrm(
      'migrations/0006-privacy-operation-reviews.postflight.sql'
    );
    const v3Rollback = await readCrm(
      'migrations/0006-privacy-operation-reviews.rollback.sql'
    );
    const v3PostRollback = await readCrm(
      'migrations/0006-privacy-operation-reviews.post-rollback.sql'
    );
    const v3Adoption = await readCrm(
      'migrations/0006-privacy-operation-reviews.adoption-postflight.sql'
    );

    expect(schema).toContain('export const crmPartyPrivacyActions');
    expect(schema).toContain('export const crmPartyPrivacyActionBlockers');
    expect(schema).toContain('export const crmPartyPrivacyActionFields');
    expect(schema).toContain('export const crmPartyLegalHoldState');
    expect(schema).toContain('export const crmPartyPrivacyOperationReviews');
    expect(schema).toContain("canonicalEvidenceCode('code', { length: 128 })");
    expect(schema).toContain(
      "canonicalEvidenceCode('field_code', { length: 128 })"
    );
    expect(database).toContain(
      'readonly crmPartyPrivacyActions: typeof crmPartyPrivacyActions;'
    );
    expect(database).toContain(
      'readonly crmPartyPrivacyActionBlockers: typeof crmPartyPrivacyActionBlockers;'
    );
    expect(database).toContain(
      'readonly crmPartyPrivacyActionFields: typeof crmPartyPrivacyActionFields;'
    );
    expect(database).toContain(
      'readonly crmPartyLegalHoldState: typeof crmPartyLegalHoldState;'
    );
    expect(database).toContain(
      'readonly crmPartyPrivacyOperationReviews: typeof crmPartyPrivacyOperationReviews;'
    );
    expect(apply).toContain('CREATE TABLE crm_party_privacy_actions');
    expect(apply).toContain('CREATE TABLE crm_party_privacy_action_blockers');
    expect(apply).toContain('CREATE TABLE crm_party_privacy_action_fields');
    expect(apply).toContain('CREATE TABLE crm_party_legal_hold_state');
    expect(apply).toContain('CREATE TABLE crm_party_privacy_export_reviews');
    expect(apply).toContain("request_hash REGEXP '^[0-9a-f]{64}$'");
    expect(apply).toContain('crm_privacy_actions_request_id_nonblank_ck');
    expect(apply).toContain(
      'crm_privacy_export_reviews_request_id_nonblank_ck'
    );
    expect(apply).toContain("code REGEXP '^[a-z][a-z0-9-]{0,127}$'");
    expect(apply).toContain(
      "field_code REGEXP '^[A-Za-z][A-Za-z0-9._-]{0,127}$'"
    );
    expect(apply).toContain(
      'code VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL'
    );
    expect(apply).toContain(
      'field_code VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL'
    );
    expect(apply).not.toContain('blocker_codes');
    expect(apply).not.toContain('field_codes');
    expect(apply).toContain('released_at >= placed_at');
    expect(apply).toContain('expires_at > created_at');
    expect(apply).toContain(
      'consumed_at >= created_at AND consumed_at <= expires_at'
    );
    expect(apply).not.toContain('raw_token');
    expect(apply).not.toContain('export_payload');
    expect(postflight).toContain('foreign_key_contract');
    expect(postflight).toContain('owned_table_count = 5');
    expect(postflight).toContain('actions_indexes');
    expect(postflight).toContain('binary_identifier_contract = 9');
    expect(postflight).toContain('check_count = 27');
    expect(rollback).toContain(
      'CREATE TEMPORARY TABLE crm_0004_rollback_guard'
    );
    expect(rollback).not.toContain('ADD CONSTRAINT crm_party_privacy');
    expect(postRollback).toContain("'crm_party_privacy_action_blockers'");
    expect(postRollback).toContain("'crm_party_privacy_action_fields'");
    for (const preflight of [
      mergePreflight,
      privacyPreflight,
      v2Preflight,
      v3Preflight
    ]) {
      expect(preflight).toContain("CHAR(92), ''");
      expect(preflight).toContain("'_utf8mb4', ''");
      expect(preflight).toContain("'_latin1', ''");
      expect(preflight).toContain("'_ascii', ''");
      expect(preflight).toContain("CHAR(9), ''");
      expect(preflight).toContain('LEFT(compact_clause, 1)');
      expect(preflight).not.toContain('ENFORCED');
    }
    expect(privacyPreflight).toContain(
      "CASE WHEN LOWER(data_type) = 'int' THEN 'int' ELSE LOWER(column_type) END"
    );
    expect(privacyPreflight).not.toContain('int(11)');
    expect(v2Preflight).toContain(
      "regexp_like(request_hash,''^[0-9a-f]{64}$'')"
    );
    expect(v2Preflight).toContain("request_hashregexp''^[0-9a-f]{64}$''");
    expect(v3Preflight).toContain(
      "regexp_like(family_hash,''^[0-9a-f]{64}$'')"
    );
    expect(v3Preflight).toContain("regexp_like(token_hash,''^[0-9a-f]{64}$'')");
    expect(v3Preflight).toContain(
      'consumed_atisnullorconsumed_at>=created_atandconsumed_at<=expires_at'
    );
    expect(compactCode(v2Schema)).toContain(
      compactCode(
        "familyCommitment: canonicalEvidenceCode('family_commitment', { length: 64 })"
      )
    );
    expect(v2Apply).toContain('ADD COLUMN family_commitment VARCHAR(64)');
    expect(v2Apply).toContain('CHARACTER SET ascii COLLATE ascii_bin NOT NULL');
    expect(v2Apply).toContain("family_commitment REGEXP '^[0-9a-f]{64}$'");
    expect(v2Preflight).toContain('existing action rows');
    expect(v2Preflight).toContain('actions_column_contract = 10');
    expect(v2Preflight).toContain('binary_identifier_contract = 3');
    expect(v2Preflight).toContain('foreign_key_contract =');
    expect(v2Preflight).toContain('check_count = 8');
    expect(v2Preflight).toContain('family_commitment_columns = 0');
    expect(v2Postflight).toContain('ascii_identifier_contract = 1');
    expect(v2Postflight).toContain('index_contract');
    expect(v2Rollback).toContain(
      'CREATE TEMPORARY TABLE crm_0005_rollback_guard'
    );
    expect(v3Apply).toContain(
      'CREATE TABLE crm_party_privacy_operation_reviews'
    );
    expect(v3Apply).toContain("CHECK (operation IN ('export', 'anonymize'))");
    expect(v3Apply).toContain(
      'crm_privacy_operation_reviews_party_operation_created_idx'
    );
    expect(v3Apply).toContain('crm_privacy_operation_reviews_id_nonblank_ck');
    expect(v3Apply).toContain('RENAME TABLE');
    expect(v3Apply).toContain('crm_party_privacy_export_reviews__0006_retired');
    expect(v3Apply).not.toContain('family_hash');
    expect(v3Preflight).toContain('crm_party_privacy_export_reviews');
    expect(v3Preflight).toContain(
      'crm_party_privacy_export_reviews__0006_retired'
    );
    expect(v3Preflight).toContain('@crm_0006_legacy_rows = 0');
    expect(v3Preflight).toContain('replacement_table_contract = 0');
    expect(v3Postflight).toContain('replacement_check_count = 11');
    expect(v3Postflight).toContain('replacement_ascii_identifier_contract = 4');
    expect(v3Postflight).toContain(
      'replacement_utf8mb4_identifier_contract = 3'
    );
    expect(v3Postflight).toContain(
      'crm_party_privacy_export_reviews__0006_retired'
    );
    expect(v3Postflight).toContain(
      'crm_party_privacy_operation_reviews__0006_rollback_retired'
    );
    expect(v3Rollback).toContain(
      'CREATE TEMPORARY TABLE crm_0006_rollback_guard'
    );
    expect(v3Rollback).toContain('@crm_0006_new_rows > 0');
    expect(v3Rollback).toContain('@crm_0006_retired_exists');
    expect(v3Rollback).toContain('@crm_0006_new_retired_exists');
    expect(v3Rollback).toContain('@crm_0006_new_contract');
    expect(v3Rollback).toContain('@crm_0006_restore_new_on_failure');
    expect(v3Rollback).toContain(
      'crm_party_privacy_operation_reviews__0006_rollback_retired'
    );
    expect(v3Rollback).toContain(
      'crm_party_privacy_export_reviews__0006_retired TO crm_party_privacy_export_reviews'
    );
    expect(v3Rollback).toContain(
      'CREATE TABLE crm_party_privacy_export_reviews'
    );
    expect(v3Rollback).toContain("CHAR(92), ''");
    expect(v3Rollback).toContain("'_latin1', ''");
    expect(v3Rollback).toContain(
      "LEFT(compact_clause, 1) = '(' AND RIGHT(compact_clause, 1) = ')'"
    );
    expect(v3Rollback).toContain("regexp_like(family_hash,''^[0-9a-f]{64}$'')");
    expect(v3Rollback).toContain(
      "regexp_like(family_commitment,''^[0-9a-f]{64}$'')"
    );
    expect(v3Rollback).toContain(
      "regexp_like(request_hash,''^[0-9a-f]{64}$'')"
    );
    expect(v3Rollback).toContain("regexp_like(token_hash,''^[0-9a-f]{64}$'')");
    expect(v3Rollback).toContain(
      'consumed_atisnullorconsumed_at>=created_atandconsumed_at<=expires_at'
    );
    expect(v3Rollback).toContain('tc.table_name = @crm_0006_legacy_name');
    expect(v3Rollback).toContain('tc.table_name = @crm_0006_new_name');
    expect(v3Rollback).toContain('ORDER BY BINARY constraint_name SEPARATOR');
    expect(v3PostRollback).toContain(
      'crm_party_privacy_operation_reviews__0006_rollback_retired'
    );
    expect(v3PostRollback).toContain("CHAR(92), ''");
    expect(v3PostRollback).toContain("'_latin1', ''");
    expect(v3PostRollback).toContain(
      "LEFT(compact_clause, 1) = '(' AND RIGHT(compact_clause, 1) = ')'"
    );
    expect(v3PostRollback).toContain(
      "regexp_like(family_hash,''^[0-9a-f]{64}$'')"
    );
    expect(v3PostRollback).toContain(
      "regexp_like(token_hash,''^[0-9a-f]{64}$'')"
    );
    expect(v3PostRollback).toContain(
      'consumed_atisnullorconsumed_at>=created_atandconsumed_at<=expires_at'
    );
    expect(v3PostRollback).toContain(
      "tc.table_name = 'crm_party_privacy_export_reviews'"
    );
    expect(v3PostRollback).toContain(
      'ORDER BY BINARY constraint_name SEPARATOR'
    );
    expect(v3Adoption).toContain('Full CRM site-history adoption oracle');
    expect(v3Adoption).toContain('owned_table_count = 17');
    expect(v3Adoption).toContain('owned_table_engine_count = 17');
    expect(v3Adoption).toContain('check_count = 52');
    expect(v3Adoption).toContain('base_check_count = 20');
    expect(v3Adoption).toContain('merge_check_count = 3');
    expect(v3Adoption).toContain('privacy_check_count = 18');
    expect(v3Adoption).toContain('review_check_count = 11');
    expect(v3Adoption).toContain(
      'crm_party_privacy_export_reviews__0006_retired'
    );
    expect(v3Adoption).toContain(
      'crm_party_privacy_operation_reviews__0006_rollback_retired'
    );
    expect(v3Adoption).toContain('crm_party_merge_reviews_survivor_fk');
    expect(v3Adoption).toContain('crm_party_privacy_operation_reviews_columns');
    expect(v3Adoption).toContain(
      'crm_party_privacy_action_blockers_binary_identifiers'
    );
    expect(v3Adoption).toContain('code=ascii:ascii_bin');
    expect(v3Adoption).toContain('field_code=ascii:ascii_bin');
    expect(v3Adoption).toContain('sub_part');
    expect(v3Adoption).toContain('cross_schema_foreign_key_count = 0');
    expect(v3Adoption).toContain('same_schema_foreign_key_count = 23');
    expect(v3Adoption).toContain('referenced_table_schema');
    expect(v3Adoption).toContain('GROUP_CONCAT');
    expect(v3Adoption).toContain('TABLE_CONSTRAINTS');
    expect(v3Adoption).toContain('check_enforced_metadata_capable');
    expect(v3Adoption).toContain('check_enforced_metadata_mariadb');
    expect(v3Adoption).toContain('enforced_check_count = 52');
    expect(v3Adoption).toContain('unenforced_check_count = 0');
    expect(v3Adoption).toContain('crm_privacy_actions_family_commitment_ck');
    expect(v3Adoption).toContain('crm_party_privacy_operation_reviews');
  });
});
