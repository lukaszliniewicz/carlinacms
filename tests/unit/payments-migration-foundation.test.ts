import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const paymentsRoot = path.resolve('packages/modules/payments');

async function readPayments(relativePath: string) {
  return readFile(path.join(paymentsRoot, relativePath), 'utf8');
}

const canonicalCheckFingerprints: Record<string, string> = {
  payments_obligations:
    '31bd0889210b68946ea8b988fa4a59cdd871f45a40fc681cb0a959716e1ea39b',
  payments_collection_attempts:
    '291f8b1639cc74d43f984f1256242c8a48a11603c0c23d781567e32ec91cf5d6',
  payments_provider_events:
    '2818878c2a13965999e5bb8cce77fd5eaa33cea565c4daf0ddd7575dc87daf72',
  payments_settlements:
    'a4ee1ee1fa734da11a6bb1f64776e8c401379f2971bef78ec8a213994350b778',
  payments_refunds:
    '91c9db3a7e9b2170c734bb4350fa6c64dbba6ffe7a2faf5d2293ba92f2e6dc94',
  payments_disputes:
    '86e4ef1b8e4d39b16b7f29de42fb46786c30acb2d0e16c8c9c1c6a9f28e05c16',
  payments_transition_audits:
    '67ee80bd217343dd1a10633848adfc38a6b0f57256f556c0cab06df4a333a29b'
};

const mysqlObservedCheckVariants = [
  {
    tableName: 'payments_collection_attempts',
    constraintName: 'payments_attempts_amount_ck',
    variant: '((amount_minor>0)and(amount_minor<=9007199254740991))'
  },
  {
    tableName: 'payments_collection_attempts',
    constraintName: 'payments_attempts_currency_ck',
    variant: "regexp_like(currency,'^[a-z]{3}$')"
  },
  {
    tableName: 'payments_collection_attempts',
    constraintName: 'payments_attempts_lock_ck',
    variant: '(lock_version>=1)'
  },
  {
    tableName: 'payments_collection_attempts',
    constraintName: 'payments_attempts_provider_nonblank_ck',
    variant:
      '((char_length(trim(provider_key))>0)and(char_length(trim(idempotency_key))>0))'
  },
  {
    tableName: 'payments_collection_attempts',
    constraintName: 'payments_attempts_state_ck',
    variant:
      "(statein('created','processing','authorized','settled','failed','cancelled'))"
  },
  {
    tableName: 'payments_collection_attempts',
    constraintName: 'payments_attempts_timestamp_ck',
    variant: '(created_at<=updated_at)'
  },
  {
    tableName: 'payments_disputes',
    constraintName: 'payments_disputes_amount_ck',
    variant: '((amount_minor>0)and(amount_minor<=9007199254740991))'
  },
  {
    tableName: 'payments_disputes',
    constraintName: 'payments_disputes_currency_ck',
    variant: "regexp_like(currency,'^[a-z]{3}$')"
  },
  {
    tableName: 'payments_disputes',
    constraintName: 'payments_disputes_lifecycle_ck',
    variant:
      "(((state='open')and(resolved_atisnull))or((statein('won','lost','withdrawn'))and(resolved_atisnotnull)and(resolved_at>=opened_at)))"
  },
  {
    tableName: 'payments_disputes',
    constraintName: 'payments_disputes_lock_ck',
    variant: '(lock_version>=1)'
  },
  {
    tableName: 'payments_disputes',
    constraintName: 'payments_disputes_provider_nonblank_ck',
    variant:
      '((char_length(trim(provider_key))>0)and(char_length(trim(provider_dispute_reference))>0))'
  },
  {
    tableName: 'payments_disputes',
    constraintName: 'payments_disputes_state_ck',
    variant: "(statein('open','won','lost','withdrawn'))"
  },
  {
    tableName: 'payments_obligations',
    constraintName: 'payments_obligations_amount_ck',
    variant:
      '((amount_minor>0)and(amount_minor<=9007199254740991)and(settled_minor<=amount_minor)and(refunded_minor<=settled_minor))'
  },
  {
    tableName: 'payments_obligations',
    constraintName: 'payments_obligations_currency_ck',
    variant: "regexp_like(currency,'^[a-z]{3}$')"
  },
  {
    tableName: 'payments_obligations',
    constraintName: 'payments_obligations_kind_ck',
    variant: "(kindin('deposit','balance','custom'))"
  },
  {
    tableName: 'payments_obligations',
    constraintName: 'payments_obligations_lock_ck',
    variant: '(lock_version>=1)'
  },
  {
    tableName: 'payments_obligations',
    constraintName: 'payments_obligations_owner_nonblank_ck',
    variant: '(char_length(trim(owner_reference))>0)'
  },
  {
    tableName: 'payments_obligations',
    constraintName: 'payments_obligations_state_amount_ck',
    variant:
      "(((state='open')and(settled_minor=0))or((state='partially-settled')and(settled_minor>0)and(settled_minor<amount_minor))or((state='settled')and(settled_minor=amount_minor))or((statein('cancelled','expired'))and(settled_minor<amount_minor)))"
  },
  {
    tableName: 'payments_obligations',
    constraintName: 'payments_obligations_state_ck',
    variant:
      "(statein('open','partially-settled','settled','cancelled','expired'))"
  },
  {
    tableName: 'payments_obligations',
    constraintName: 'payments_obligations_timestamp_ck',
    variant:
      '((created_at<=updated_at)and((due_atisnull)or(expires_atisnull)or(due_at<=expires_at)))'
  },
  {
    tableName: 'payments_provider_events',
    constraintName: 'payments_provider_events_hash_ck',
    variant: "regexp_like(payload_hash,'^[0-9a-f]{64}$')"
  },
  {
    tableName: 'payments_provider_events',
    constraintName: 'payments_provider_events_lifecycle_ck',
    variant:
      "(((state='received')and(reconciled_atisnull)and(rejection_codeisnull))or((state='reconciled')and(reconciled_atisnotnull)and(rejection_codeisnull))or((state='rejected')and(reconciled_atisnotnull)and(rejection_codeisnotnull)))"
  },
  {
    tableName: 'payments_provider_events',
    constraintName: 'payments_provider_events_lock_ck',
    variant: '(lock_version>=1)'
  },
  {
    tableName: 'payments_provider_events',
    constraintName: 'payments_provider_events_nonblank_ck',
    variant:
      '((char_length(trim(provider_key))>0)and(char_length(trim(provider_event_reference))>0)and(char_length(trim(event_kind))>0))'
  },
  {
    tableName: 'payments_provider_events',
    constraintName: 'payments_provider_events_state_ck',
    variant: "(statein('received','reconciled','rejected'))"
  },
  {
    tableName: 'payments_provider_events',
    constraintName: 'payments_provider_events_timestamp_ck',
    variant: '(received_at<=updated_at)'
  },
  {
    tableName: 'payments_refunds',
    constraintName: 'payments_refunds_amount_ck',
    variant: '((amount_minor>0)and(amount_minor<=9007199254740991))'
  },
  {
    tableName: 'payments_refunds',
    constraintName: 'payments_refunds_currency_ck',
    variant: "regexp_like(currency,'^[a-z]{3}$')"
  },
  {
    tableName: 'payments_refunds',
    constraintName: 'payments_refunds_provider_nonblank_ck',
    variant:
      '((char_length(trim(provider_key))>0)and((provider_refund_referenceisnull)or(char_length(trim(provider_refund_reference))>0)))'
  },
  {
    tableName: 'payments_refunds',
    constraintName: 'payments_refunds_state_ck',
    variant:
      "(statein('requested','processing','succeeded','failed','cancelled'))"
  },
  {
    tableName: 'payments_refunds',
    constraintName: 'payments_refunds_timestamp_ck',
    variant: '(requested_at<=updated_at)'
  },
  {
    tableName: 'payments_settlements',
    constraintName: 'payments_settlements_amount_ck',
    variant: '((amount_minor>0)and(amount_minor<=9007199254740991))'
  },
  {
    tableName: 'payments_settlements',
    constraintName: 'payments_settlements_currency_ck',
    variant: "regexp_like(currency,'^[a-z]{3}$')"
  },
  {
    tableName: 'payments_settlements',
    constraintName: 'payments_settlements_lifecycle_ck',
    variant:
      "(((state='settled')and(reversed_atisnull))or((state='reversed')and(reversed_atisnotnull)and(reversed_at>=settled_at)))"
  },
  {
    tableName: 'payments_settlements',
    constraintName: 'payments_settlements_provider_nonblank_ck',
    variant:
      '((char_length(trim(provider_key))>0)and(char_length(trim(provider_settlement_reference))>0))'
  },
  {
    tableName: 'payments_settlements',
    constraintName: 'payments_settlements_state_ck',
    variant: "(statein('settled','reversed'))"
  },
  {
    tableName: 'payments_transition_audits',
    constraintName: 'payments_audits_actor_kind_ck',
    variant: "(actor_kindin('system','admin'))"
  },
  {
    tableName: 'payments_transition_audits',
    constraintName: 'payments_audits_hash_ck',
    variant: "regexp_like(request_hash,'^[0-9a-f]{64}$')"
  },
  {
    tableName: 'payments_transition_audits',
    constraintName: 'payments_audits_nonblank_ck',
    variant:
      '((char_length(trim(action))>0)and(char_length(trim(entity_type))>0)and(char_length(trim(entity_id))>0)and(char_length(trim(correlation_id))>0))'
  }
] as const;

function parseCanonicalChecks(sql: string) {
  const block = sql.match(
    /\), expected_checks \(table_name, constraint_name, normalized_clause\) AS \(([\s\S]*?)\n\), actual_columns/
  )?.[1];
  if (!block) throw new Error('Payments expected_checks CTE is missing.');
  const rows = [
    ...block.matchAll(
      /(?:^|\n)\s*(?:SELECT|UNION ALL SELECT) '([^']+)', '([^']+)', '((?:''|[^'])*)'/g
    )
  ].map((match) => ({
    tableName: match[1],
    constraintName: match[2],
    clause: match[3].replaceAll("''", "'")
  }));
  return rows;
}

function parseCheckVariants(sql: string) {
  const start = sql.indexOf(
    'INSERT INTO carlinacms_0001_payments_check_variants'
  );
  const end = sql.indexOf('UPDATE carlinacms_0001_payments_check_rows');
  if (start < 0 || end < 0 || end <= start) {
    throw new Error('Payments CHECK variant staging is missing.');
  }
  return [
    ...sql
      .slice(start, end)
      .matchAll(/\('([^']+)', '([^']+)', '((?:''|[^'])*)', '((?:''|[^'])*)'\)/g)
  ].map((match) => ({
    tableName: match[1],
    constraintName: match[2],
    variant: match[3].replaceAll("''", "'"),
    canonical: match[4].replaceAll("''", "'")
  }));
}

function parseExpectedContract(sql: string) {
  const contractBlock = sql.match(
    /WITH expected_contract[\s\S]*?\n\), expected_checks/
  )?.[0];
  if (!contractBlock)
    throw new Error('Payments expected_contract CTE is missing.');
  const rows: Record<string, { checkCount: number; checkFingerprint: string }> =
    {};
  for (const tableName of Object.keys(canonicalCheckFingerprints)) {
    const start = contractBlock.indexOf(`SELECT '${tableName}',`);
    if (start < 0)
      throw new Error(
        `Payments expected_contract row is missing for ${tableName}.`
      );
    const next = contractBlock.indexOf('\n  UNION ALL SELECT', start);
    const end =
      next < 0 ? contractBlock.indexOf('\n), expected_checks', start) : next;
    const row = contractBlock.slice(
      start,
      end < 0 ? contractBlock.length : end
    );
    const match = row.match(/,\s*(\d+),\s*\n\s*'([0-9a-f]{64})'\s*$/);
    if (!match)
      throw new Error(
        `Payments expected_contract CHECK fields are missing for ${tableName}.`
      );
    rows[tableName] = {
      checkCount: Number(match[1]),
      checkFingerprint: match[2]
    };
  }
  return rows;
}

function fingerprintCanonicalChecks(
  rows: Array<{
    tableName: string;
    constraintName: string;
    clause: string;
  }>
) {
  const fingerprints: Record<string, string> = {};
  for (const tableName of Object.keys(canonicalCheckFingerprints)) {
    const tableRows = rows
      .filter((row) => row.tableName === tableName)
      .sort((left, right) =>
        left.constraintName.localeCompare(right.constraintName)
      );
    const serialized = tableRows
      .map(
        (row) =>
          `${row.constraintName}=${createHash('sha256').update(row.clause).digest('hex')}`
      )
      .join('|');
    fingerprints[tableName] = createHash('sha256')
      .update(serialized)
      .digest('hex');
  }
  return fingerprints;
}

describe('Payments migration foundation', () => {
  it('publishes schema-v3 with immutable, byte-aligned migration artifacts', async () => {
    const packageManifest = JSON.parse(await readPayments('package.json')) as {
      carlinacms: { schemaVersion: number };
    };
    const migrationManifest = JSON.parse(
      await readPayments('migrations/manifest.json')
    ) as {
      schemaVersion: number;
      migrations: Array<Record<string, any>>;
    };
    const migration = migrationManifest.migrations[0];

    expect(packageManifest.carlinacms.schemaVersion).toBe(3);
    expect(migrationManifest.schemaVersion).toBe(3);
    expect(migration).toMatchObject({
      id: '@carlinacms/module-payments:0001',
      introducedIn: '0.6.0',
      file: 'migrations/0001-payments-foundation.sql',
      dependsOn: ['@carlinacms/sveltekit:0001'],
      adoption: {
        coversPostflightOf: ['@carlinacms/module-payments:0001'],
        postflight: {
          file: 'migrations/0001-payments-foundation.adoption-postflight.sql'
        }
      }
    });

    const artifacts = [
      { file: migration?.file, checksum: migration?.checksum },
      migration?.safety?.preflight,
      migration?.safety?.postflight,
      migration?.safety?.rollback,
      migration?.safety?.postRollback,
      migration?.adoption?.postflight
    ];
    for (const artifact of artifacts) {
      const contents = await readPayments(artifact.file);
      expect(createHash('sha256').update(contents).digest('hex')).toBe(
        artifact.checksum
      );
    }

    for (const [file, checksum] of Object.entries({
      'migrations/0001-payments-foundation.sql':
        'c7c032d093873e69bbd78880384f73f7d95ad1ad02b4706393d8a6874d171fd3',
      'migrations/0001-payments-foundation.preflight.sql':
        '7122a54bfa7fe8728e48ae4a04e83171f83715a00cb70bb7e86905fc7276474d',
      'migrations/0001-payments-foundation.postflight.sql':
        '210e275ec9c5d235d68d237bcd894d9963d7d3b57118d67c5c0aca7b75ee9805',
      'migrations/0001-payments-foundation.adoption-postflight.sql':
        '210e275ec9c5d235d68d237bcd894d9963d7d3b57118d67c5c0aca7b75ee9805',
      'migrations/0001-payments-foundation.rollback.sql':
        '10c978380598eec0dabbe013b0fdc0a91478060886da4e46954c607c0e861034',
      'migrations/0001-payments-foundation.post-rollback.sql':
        'cb66ddb9184907f02b8d04e540a3cbdbbce12f87eff917838617dcd3abdff789'
    })) {
      expect(
        createHash('sha256')
          .update(await readPayments(file))
          .digest('hex')
      ).toBe(checksum);
    }

    const postflight = await readPayments(migration?.safety?.postflight?.file);
    const adoptionPostflight = await readPayments(
      migration?.adoption?.postflight?.file
    );
    expect(adoptionPostflight).toBe(postflight);

    const migrationV2 = migrationManifest.migrations[1];
    expect(migrationV2).toMatchObject({
      id: '@carlinacms/module-payments:0002',
      introducedIn: '0.6.0',
      file: 'migrations/0002-provider-attempt-reference.sql',
      dependsOn: ['@carlinacms/module-payments:0001'],
      adoption: {
        coversPostflightOf: [
          '@carlinacms/module-payments:0001',
          '@carlinacms/module-payments:0002'
        ],
        postflight: {
          file: 'migrations/0002-provider-attempt-reference.adoption-postflight.sql'
        }
      }
    });
    const v2Artifacts = [
      { file: migrationV2?.file, checksum: migrationV2?.checksum },
      migrationV2?.safety?.preflight,
      migrationV2?.safety?.postflight,
      migrationV2?.safety?.rollback,
      migrationV2?.safety?.postRollback,
      migrationV2?.adoption?.postflight
    ];
    for (const artifact of v2Artifacts) {
      const contents = await readPayments(artifact.file);
      expect(createHash('sha256').update(contents).digest('hex')).toBe(
        artifact.checksum
      );
    }
    const v2Postflight = await readPayments(
      migrationV2?.safety?.postflight?.file
    );
    const v2AdoptionPostflight = await readPayments(
      migrationV2?.adoption?.postflight?.file
    );
    expect(v2AdoptionPostflight).toBe(v2Postflight);

    const migrationV3 = migrationManifest.migrations[2];
    expect(migrationV3).toMatchObject({
      id: '@carlinacms/module-payments:0003',
      introducedIn: '0.6.0',
      file: 'migrations/0003-reconciliation-fingerprint.sql',
      dependsOn: ['@carlinacms/module-payments:0002'],
      adoption: {
        coversPostflightOf: [
          '@carlinacms/module-payments:0001',
          '@carlinacms/module-payments:0002',
          '@carlinacms/module-payments:0003'
        ],
        postflight: {
          file: 'migrations/0003-reconciliation-fingerprint.adoption-postflight.sql'
        }
      }
    });
    const v3Artifacts = [
      { file: migrationV3?.file, checksum: migrationV3?.checksum },
      migrationV3?.safety?.preflight,
      migrationV3?.safety?.postflight,
      migrationV3?.safety?.rollback,
      migrationV3?.safety?.postRollback,
      migrationV3?.adoption?.postflight
    ];
    for (const artifact of v3Artifacts) {
      const contents = await readPayments(artifact.file);
      expect(createHash('sha256').update(contents).digest('hex')).toBe(
        artifact.checksum
      );
    }
    const v3Postflight = await readPayments(
      migrationV3?.safety?.postflight?.file
    );
    const v3AdoptionPostflight = await readPayments(
      migrationV3?.adoption?.postflight?.file
    );
    expect(v3AdoptionPostflight).toBe(v3Postflight);
    for (const oracle of [postflight, v2Postflight, v3Postflight]) {
      expect(oracle).toContain(
        'SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE()'
      );
      expect(oracle).toContain(
        "WHEN LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin'"
      );
      expect(oracle).not.toContain(
        "WHEN RIGHT(LOWER(COALESCE(collation_name, '')), 4) = '_bin'"
      );
    }
  });

  it('adds a legacy-safe reconciliation commitment with a full exact latest oracle', async () => {
    const apply = await readPayments(
      'migrations/0003-reconciliation-fingerprint.sql'
    );
    const preflight = await readPayments(
      'migrations/0003-reconciliation-fingerprint.preflight.sql'
    );
    const postflight = await readPayments(
      'migrations/0003-reconciliation-fingerprint.postflight.sql'
    );
    const rollback = await readPayments(
      'migrations/0003-reconciliation-fingerprint.rollback.sql'
    );
    const postRollback = await readPayments(
      'migrations/0003-reconciliation-fingerprint.post-rollback.sql'
    );
    expect(apply).toContain('reconciliation_fingerprint CHAR(64)');
    expect(apply).toContain('CHARACTER SET ascii COLLATE ascii_bin NULL');
    expect(apply).toContain(
      'payments_provider_events_reconciliation_fingerprint_ck'
    );
    expect(apply).toContain(
      "reconciliation_fingerprint REGEXP '^[0-9a-f]{64}$'"
    );
    expect(postflight).toContain('WITH expected_contract');
    expect(postflight).toContain("'payments_provider_events', 13,");
    expect(postflight).toContain(
      '2514217265344b4fe7521b027bdb3aed37d5507cbbd8be669075192bd20aac66'
    );
    expect(postflight).toContain(
      'expected_check_contract.expected_check_count = 40'
    );
    expect(postflight).toContain('@payments_0003_check_count = 40');
    expect(postflight).toContain(
      '79304904918c1410dd1e50ea03a2cf988d70b0b091bcdeb3a793fa49bcb2de9c'
    );
    expect(postflight).toContain(
      "('payments_provider_events', 'payments_provider_events_reconciliation_fingerprint_ck', '((reconciliation_fingerprintisnull)orregexp_like(reconciliation_fingerprint,''^[0-9a-f]{64}$''))', 'reconciliation_fingerprintisnullorreconciliation_fingerprintregexp''^[0-9a-f]{64}$''')"
    );
    expect(rollback).toContain(
      "'((reconciliation_fingerprintisnull)orregexp_like(reconciliation_fingerprint,''^[0-9a-f]{64}$''))'"
    );
    expect(preflight).toContain("'payments_provider_events', 12,");
    expect(preflight).not.toContain('reconciliation_fingerprint');
    expect(postRollback).toContain("'payments_provider_events', 12,");
    expect(postRollback).not.toContain('reconciliation_fingerprint');
    expect(rollback).toContain(
      'payments_provider_events_reconciliation_fingerprint_ck'
    );
    expect(rollback).toContain('ordinal_position = 8');
    expect(rollback).toContain("tc.table_name = 'payments_provider_events'");
    expect(rollback).not.toContain('cc.table_name');
    expect(rollback).toContain(
      '@payments_0003_rollback_is_mariadb = 0 AND column_default IS NULL'
    );
    expect(rollback).toContain(
      "@payments_0003_rollback_is_mariadb = 1 AND column_default = 'NULL'"
    );
    expect(rollback).not.toContain("column_default = '0'");
    expect(rollback).toContain('reconciliation_fingerprint IS NOT NULL');
    expect(rollback).toContain('DROP COLUMN reconciliation_fingerprint');
    expect(postflight).toBe(
      await readPayments(
        'migrations/0003-reconciliation-fingerprint.adoption-postflight.sql'
      )
    );
  });

  it('defines the provider-attempt reference migration as a guarded additive index', async () => {
    const preflight = await readPayments(
      'migrations/0002-provider-attempt-reference.preflight.sql'
    );
    const apply = await readPayments(
      'migrations/0002-provider-attempt-reference.sql'
    );
    const postflight = await readPayments(
      'migrations/0002-provider-attempt-reference.postflight.sql'
    );
    const rollback = await readPayments(
      'migrations/0002-provider-attempt-reference.rollback.sql'
    );
    const postRollback = await readPayments(
      'migrations/0002-provider-attempt-reference.post-rollback.sql'
    );

    expect(preflight).toContain("LEFT(table_name, 9) = 'payments_'");
    expect(preflight).toContain('WITH expected_contract');
    expect(preflight).toContain('actual_columns');
    expect(preflight).toContain('actual_indexes');
    expect(preflight).toContain('actual_foreign_keys');
    expect(preflight).toContain('expected_check_contract');
    expect(preflight).toContain('39');
    expect(preflight).toContain(
      '@payments_0002_duplicate_provider_reference_present'
    );
    expect(preflight).toContain('provider_attempt_reference IS NOT NULL');
    expect(preflight).toContain(
      'GROUP BY provider_key, provider_attempt_reference'
    );
    expect(preflight).toContain('HAVING COUNT(*) > 1');
    expect(preflight).toContain(
      'Payments 0002 preflight rejected duplicate non-null provider attempt references.'
    );
    expect(preflight).toContain('AS duplicate_provider_reference_present');
    expect(preflight).toContain(
      '3233c975a69842b5ad14a0371b05ef7f40ac7383b67630f8e7d0fa70a359aaf7'
    );
    expect(preflight).not.toContain(
      'a301fae4a3dc8b69f82594653399721bd3a617405b76cea4679fa3bda55733dd'
    );
    expect(preflight).not.toContain(
      'payments_attempts_provider_reference_unique'
    );
    expect(apply).toBe(
      '/* Namespace provider attempt identities without changing any Payments 0001\n * bytes or existing rows. Nullable references remain valid for attempts that\n * have not reached a provider yet. */\nALTER TABLE payments_collection_attempts\n  ADD UNIQUE KEY payments_attempts_provider_reference_unique\n    (provider_key, provider_attempt_reference);\n'
    );
    expect(postflight).toContain('actual_columns');
    expect(postflight).toContain('actual_indexes');
    expect(postflight).toContain(
      "4, 9,\n    'a301fae4a3dc8b69f82594653399721bd3a617405b76cea4679fa3bda55733dd'"
    );
    expect(rollback).toContain("index_type = 'BTREE'");
    expect(rollback).toContain('sub_part IS NULL');
    expect(rollback).toContain("collation = 'A'");
    expect(rollback).toContain(
      'CREATE TEMPORARY TABLE payments_0002_rollback_guard'
    );
    expect(rollback).toContain(
      'DROP INDEX payments_attempts_provider_reference_unique'
    );
    expect(postRollback).toContain('WITH expected_contract');
    expect(postRollback).toContain(
      '3233c975a69842b5ad14a0371b05ef7f40ac7383b67630f8e7d0fa70a359aaf7'
    );
    expect(postRollback).not.toContain(
      'a301fae4a3dc8b69f82594653399721bd3a617405b76cea4679fa3bda55733dd'
    );
    expect(postRollback).not.toContain(
      'payments_attempts_provider_reference_unique'
    );
  });

  it('keeps the v2 oracle exact for the v1 namespace plus one named index', async () => {
    const v1Postflight = await readPayments(
      'migrations/0001-payments-foundation.postflight.sql'
    );
    const v2Postflight = await readPayments(
      'migrations/0002-provider-attempt-reference.postflight.sql'
    );
    const oracleMarkers = [
      'WITH expected_contract',
      'expected_checks',
      'actual_columns',
      'actual_indexes',
      'actual_foreign_keys',
      'expected_check_contract',
      'namespace_contract',
      'namespace.table_count = 7',
      'namespace.innodb_count = 7',
      'AND @payments_0002_check_count = 39',
      'carlinacms_0002_payments_check_variants',
      'carlinacms_0002_payments_check_summary',
      'carlinacms_0002_payments_check_matches'
    ];
    for (const marker of oracleMarkers) expect(v2Postflight).toContain(marker);

    expect(parseCanonicalChecks(v2Postflight)).toEqual(
      parseCanonicalChecks(v1Postflight)
    );
    expect(v2Postflight).toContain("'payments_collection_attempts', 11,");
    expect(v2Postflight).toContain(
      "4, 9,\n    'a301fae4a3dc8b69f82594653399721bd3a617405b76cea4679fa3bda55733dd'"
    );
    expect(v2Postflight).not.toContain(
      "3, 7,\n    '3233c975a69842b5ad14a0371b05ef7f40ac7383b67630f8e7d0fa70a359aaf7'"
    );

    const postRollback = await readPayments(
      'migrations/0002-provider-attempt-reference.post-rollback.sql'
    );
    expect(parseCanonicalChecks(postRollback)).toEqual(
      parseCanonicalChecks(v1Postflight)
    );
    expect(postRollback).toContain("'payments_collection_attempts', 11,");
    expect(postRollback).toContain(
      "3, 7,\n    '3233c975a69842b5ad14a0371b05ef7f40ac7383b67630f8e7d0fa70a359aaf7'"
    );
    expect(postRollback).not.toContain(
      'a301fae4a3dc8b69f82594653399721bd3a617405b76cea4679fa3bda55733dd'
    );
  });

  it('keeps the apply contract provider-neutral and cross-engine safe', async () => {
    const apply = await readPayments('migrations/0001-payments-foundation.sql');
    const preflight = await readPayments(
      'migrations/0001-payments-foundation.preflight.sql'
    );

    for (const table of [
      'payments_obligations',
      'payments_collection_attempts',
      'payments_provider_events',
      'payments_settlements',
      'payments_refunds',
      'payments_disputes',
      'payments_transition_audits'
    ]) {
      expect(apply).toContain('CREATE TABLE ' + table);
    }
    expect(apply).toContain('ENGINE=InnoDB');
    expect(apply).toContain(
      'provider_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, provider_dispute_reference'
    );
    expect(apply).toContain('UNIQUE (provider_key,provider_dispute_reference)');
    expect(apply).toContain(
      'provider_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, amount_minor'
    );
    expect(apply).not.toContain(
      'settlement_id VARCHAR(36) NOT NULL, amount_minor'
    );
    expect(apply).toContain('UNIQUE (provider_key,provider_refund_reference)');
    expect(apply).toContain(
      'payments_refunds_provider_nonblank_ck CHECK (CHAR_LENGTH(TRIM(provider_key)) > 0 AND (provider_refund_reference IS NULL OR CHAR_LENGTH(TRIM(provider_refund_reference)) > 0))'
    );
    expect(apply).toContain(
      'INDEX payments_disputes_settlement_idx (settlement_id)'
    );
    expect(apply).toContain(
      'payments_disputes_provider_nonblank_ck CHECK (CHAR_LENGTH(TRIM(provider_key)) > 0 AND CHAR_LENGTH(TRIM(provider_dispute_reference)) > 0)'
    );
    expect(apply).toContain(
      'payments_obligations_timestamp_ck CHECK (created_at <= updated_at AND (due_at IS NULL OR expires_at IS NULL OR due_at <= expires_at))'
    );
    expect(apply).toContain(
      'payments_provider_events_timestamp_ck CHECK (received_at <= updated_at)'
    );
    expect(apply).not.toContain(
      'occurred_at <= updated_at AND received_at <= updated_at'
    );
    expect(apply).not.toContain('due_at >= created_at');
    expect(preflight).toContain("LEFT(table_name, 9) = 'payments_'");
    expect(preflight).toContain('COUNT(*) = 0');
  });

  it('uses exact per-table schema, index, FK, and CHECK sensitivity oracles', async () => {
    const postflight = await readPayments(
      'migrations/0001-payments-foundation.postflight.sql'
    );

    expect(postflight).toContain('WITH expected_contract');
    expect(postflight).toContain('actual_columns');
    expect(postflight).toContain('actual_indexes');
    expect(postflight).toContain('actual_foreign_keys');
    expect(postflight).toContain('expected_check_contract');
    expect(postflight).toContain('SUM(CASE');
    expect(postflight).toContain('carlinacms_0001_payments_check_variants');
    expect(postflight).toContain('carlinacms_0001_payments_check_summary');
    expect(postflight).toContain('carlinacms_0001_payments_check_matches');
    expect(postflight).toContain('variant.table_name = actual.table_name');
    expect(postflight).toContain(
      'variant.constraint_name = actual.constraint_name'
    );
    expect(postflight).toContain(
      'variant.variant_clause = actual.normalized_clause'
    );
    expect(postflight).toContain('canonical_clause');
    expect(postflight).toContain(`regexp_like(currency,''^[a-z]{3}$'')`);
    expect(postflight).toContain(
      `state=''open''andsettled_minor=0orstate=''partially-settled''andsettled_minor>0andsettled_minor<amount_minororstate=''settled''andsettled_minor=amount_minororstatein(''cancelled'',''expired'')andsettled_minor<amount_minor`
    );
    expect(postflight).not.toContain('LEFT(normalized_clause');
    expect(postflight).not.toContain("LOCATE(')or('");
    expect(postflight).not.toContain('actual_checks AS');
    expect(postflight).not.toMatch(/,\s*check_matches\s+AS\s*\(/);
    const finalWithStart = postflight.indexOf('WITH expected_contract');
    const finalWithEnd = postflight.indexOf(
      '\nSELECT contract_ok AS ok',
      finalWithStart
    );
    const finalWith = postflight.slice(finalWithStart, finalWithEnd);
    expect(finalWith).toContain(
      'CROSS JOIN carlinacms_0001_payments_check_matches AS matches'
    );
    expect(finalWith).toContain(
      'LEFT JOIN carlinacms_0001_payments_check_summary AS checks'
    );
    expect(
      finalWith.match(/carlinacms_0001_payments_check_matches/g)
    ).toHaveLength(1);
    expect(
      finalWith.match(/carlinacms_0001_payments_check_summary/g)
    ).toHaveLength(1);
    for (const tableName of [
      'carlinacms_0001_payments_check_rows',
      'carlinacms_0001_payments_check_variants',
      'carlinacms_0001_payments_check_summary',
      'carlinacms_0001_payments_check_matches'
    ]) {
      expect(postflight).toContain(`DROP TEMPORARY TABLE ${tableName}`);
    }

    const canonicalChecks = parseCanonicalChecks(postflight);
    expect(canonicalChecks).toHaveLength(39);
    expect(
      new Set(
        canonicalChecks.map((row) => `${row.tableName}:${row.constraintName}`)
      ).size
    ).toBe(39);
    const checksByTable = canonicalChecks.reduce<
      Record<string, typeof canonicalChecks>
    >((groups, row) => {
      (groups[row.tableName] ??= []).push(row);
      return groups;
    }, {});
    expect(checksByTable.payments_refunds).toHaveLength(5);
    expect(
      Object.values(checksByTable).reduce((sum, rows) => sum + rows.length, 0)
    ).toBe(39);

    const expectedClauseByConstraint = new Map(
      canonicalChecks.map((row) => [
        `${row.tableName}:${row.constraintName}`,
        row.clause
      ])
    );
    const variants = parseCheckVariants(postflight);
    expect(mysqlObservedCheckVariants).toHaveLength(39);
    for (const observed of mysqlObservedCheckVariants) {
      const key = `${observed.tableName}:${observed.constraintName}`;
      const match = variants.find(
        (variant) =>
          variant.tableName === observed.tableName &&
          variant.constraintName === observed.constraintName &&
          variant.variant === observed.variant
      );
      expect(match?.canonical).toBe(expectedClauseByConstraint.get(key));
    }
    expect(variants.length).toBeGreaterThanOrEqual(canonicalChecks.length);
    for (const variant of variants) {
      const key = `${variant.tableName}:${variant.constraintName}`;
      expect(variant.canonical).toBe(expectedClauseByConstraint.get(key));
    }
    for (const check of canonicalChecks) {
      expect(variants).toContainEqual({
        tableName: check.tableName,
        constraintName: check.constraintName,
        variant: check.clause,
        canonical: check.clause
      });
    }

    const contract = parseExpectedContract(postflight);
    const fingerprints = fingerprintCanonicalChecks(canonicalChecks);
    expect(Object.keys(contract).sort()).toEqual(
      Object.keys(canonicalCheckFingerprints).sort()
    );
    for (const tableName of Object.keys(canonicalCheckFingerprints)) {
      expect(contract[tableName].checkCount).toBe(
        checksByTable[tableName].length
      );
      expect(contract[tableName].checkFingerprint).toBe(
        fingerprints[tableName]
      );
      expect(contract[tableName].checkFingerprint).toBe(
        canonicalCheckFingerprints[tableName]
      );
    }
    expect(postflight).toContain('payments_disputes_provider_nonblank_ck');
    expect(postflight).toContain('payments_refunds_provider_nonblank_ck');
    expect(postflight).toContain(
      '7d25278411dc8a8964402dc1dcd2acbc3b171f021d1c7dd7218ed3f2d74aae3a'
    );
    expect(postflight).toContain(
      '0c01596a6ad3e50f37e85523537ef06e5f1483012506bb5d4cba29162297ee2c'
    );
    expect(postflight).toContain(
      '91c9db3a7e9b2170c734bb4350fa6c64dbba6ffe7a2faf5d2293ba92f2e6dc94'
    );
    expect(postflight).not.toContain(
      '5d5d4661a649faee1514fcc19923652d6fc9cae7965ca0a69b336e600e2adb20'
    );
    expect(postflight).not.toContain(
      '6548f6346d5f6234fe2e1cfa1631fadf4f5531f7915fcb9183f213ac15ed2382'
    );
    expect(postflight).toContain(
      '86e4ef1b8e4d39b16b7f29de42fb46786c30acb2d0e16c8c9c1c6a9f28e05c16'
    );
    expect(postflight).not.toContain(
      '3d41e896a4a70a301ed753688d298cb66f6660eb4cbbdadacb2f4720cac7bc02'
    );
    expect(postflight).not.toContain(
      '26fd959f1aaf7d0e97bb5fca4d523e293bc6359fd511b25239375519326871c9'
    );
    expect(postflight).not.toContain(
      'payments_collection_attempts_obligation_fk'
    );
    expect(postflight).toContain('actual_foreign_keys');
    expect(postflight).toContain(
      'df2ae006059821e44ddb70fb2b13e18a507e238801616baa057d1579c3d00cd9'
    );
    expect(postflight).toContain(
      '697108d5e8a4d0b145d026d567f654f02a8094d332e208c8f2eeeb2cef78ee01'
    );
    for (const fingerprint of [
      'd6c4d03d0ee7c0c015687f40f686006d6895a4da85adcaefc5b9b56da4c34d15',
      '3233c975a69842b5ad14a0371b05ef7f40ac7383b67630f8e7d0fa70a359aaf7',
      '9cd727143e5792dc309c761829b94e32dc8c894440e6d64038e3429368643cda',
      'ff5804588338b5e77d7d72c952de7c2d3ca58b29309c4f554110fec464b83737',
      '80344f36bcb6fe9b000a1e508de1bd85be2a5c03ff232dc33e858f016927c43b',
      'f0d80543f7d4cf2dbe5776769c1321b7a2b33bd10ea56f1417ad7307671ec979',
      'b7d10b7824a2077c0a4cdbca1f03ea827ab0f354b13311cf733781758aef1068',
      'dd493b0a52c40f012bf18b8d6469bea8681bbc4a1aae6c5d50e1b7c37754c1a6',
      'ac1466f15fbff9d0f53443165cdf6ef535c29b0159b26b3a9870167aa058e21b',
      'f92a1284943bcfdc6b83fa51f69d97a302ea7b890d459a6243aebb8b9182a10c'
    ]) {
      expect(postflight).toContain(fingerprint);
    }
    expect(postflight).toContain(
      '80344f36bcb6fe9b000a1e508de1bd85be2a5c03ff232dc33e858f016927c43b'
    );
    expect(postflight).toContain(
      'payments_collection_attempts,payments_disputes,payments_obligations,payments_provider_events,payments_refunds,payments_settlements,payments_transition_audits'
    );
    expect(postflight).toContain("CHAR(92), ''");
    expect(postflight).toContain('CHECK_CONSTRAINTS');
    expect(postflight).toContain('TABLE_CONSTRAINTS');
    expect(postflight).toContain('ENFORCED');
    expect(postflight).not.toContain(
      'table_count = 7 AND @payments_0001_columns'
    );
  });

  it('guards rollback and proves complete namespace absence afterwards', async () => {
    const rollback = await readPayments(
      'migrations/0001-payments-foundation.rollback.sql'
    );
    const postRollback = await readPayments(
      'migrations/0001-payments-foundation.post-rollback.sql'
    );

    expect(rollback).toContain(
      'CREATE TEMPORARY TABLE payments_0001_rollback_guard'
    );
    expect(rollback).toContain(
      'INSERT INTO payments_0001_rollback_guard (violation) VALUES (IF(@payments_0001_rows = 0, 0, 1))'
    );
    expect(rollback).toContain(
      'DROP TABLE payments_transition_audits, payments_disputes, payments_refunds, payments_settlements, payments_provider_events, payments_collection_attempts, payments_obligations'
    );
    expect(postRollback).toContain("LEFT(table_name, 9) = 'payments_'");
    expect(postRollback).toContain('COUNT(*) = 0');
  });
});
