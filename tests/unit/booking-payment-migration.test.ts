import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const paymentTables = [
  'booking_payment_holds',
  'booking_payment_schedules',
  'booking_payment_schedule_items',
  'booking_payment_settlement_receipts',
  'booking_payment_reconciliation_cases'
] as const;

function expectSourceContains(source: string, fragment: string) {
  expect(source.replace(/\s+/gu, '')).toContain(fragment.replace(/\s+/gu, ''));
}

describe('Booking payment-domain migration v11', () => {
  it('keeps current schema v22 and every immutable v11 artifact aligned', async () => {
    const bookingRoot = path.resolve('packages/modules/booking');
    const packageJson = JSON.parse(
      await readFile(path.join(bookingRoot, 'package.json'), 'utf8')
    ) as {
      carlinacms: { schemaVersion: number };
    };
    const manifest = JSON.parse(
      await readFile(path.join(bookingRoot, 'migrations/manifest.json'), 'utf8')
    ) as {
      schemaVersion: number;
      migrations: Array<Record<string, any>>;
    };
    expect(packageJson.carlinacms.schemaVersion).toBe(23);
    expect(manifest.schemaVersion).toBe(23);
    const migration = manifest.migrations.find(
      (item) => item.id === '@carlinacms/module-booking:0011'
    );
    expect(migration).toMatchObject({
      id: '@carlinacms/module-booking:0011',
      introducedIn: '0.6.0',
      file: 'migrations/0011-booking-payment-domain.sql',
      dependsOn: ['@carlinacms/module-booking:0010'],
      adoption: {
        coversPostflightOf: Array.from(
          { length: 11 },
          (_, index) =>
            `@carlinacms/module-booking:${String(index + 1).padStart(4, '0')}`
        )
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
      const contents = await readFile(
        path.join(bookingRoot, artifact.file),
        'utf8'
      );
      expect(createHash('sha256').update(contents).digest('hex')).toBe(
        artifact.checksum
      );
    }
  });

  it('keeps adoption byte-identical and payment DDL aligned with the Booking schema ownership', async () => {
    const bookingRoot = path.resolve('packages/modules/booking');
    const [apply, postflight, adoption, source, preflight, rollback] =
      await Promise.all([
        readFile(
          path.join(bookingRoot, 'migrations/0011-booking-payment-domain.sql'),
          'utf8'
        ),
        readFile(
          path.join(
            bookingRoot,
            'migrations/0011-booking-payment-domain.postflight.sql'
          ),
          'utf8'
        ),
        readFile(
          path.join(
            bookingRoot,
            'migrations/0011-booking-payment-domain.adoption-postflight.sql'
          ),
          'utf8'
        ),
        readFile(path.join(bookingRoot, 'src/server/db-schema.ts'), 'utf8'),
        readFile(
          path.join(
            bookingRoot,
            'migrations/0011-booking-payment-domain.preflight.sql'
          ),
          'utf8'
        ),
        readFile(
          path.join(
            bookingRoot,
            'migrations/0011-booking-payment-domain.rollback.sql'
          ),
          'utf8'
        )
      ]);
    expect(adoption).toBe(postflight);
    for (const table of paymentTables) {
      expect(apply).toContain(`CREATE TABLE ${table}`);
      expectSourceContains(source, `mysqlTable('${table}'`);
      expect(postflight).toContain(table);
      expect(preflight).toContain(table);
      expect(rollback).toContain(`DROP TABLE ${table}`);
    }
    for (const column of [
      'booking_reservation_intakes\n  ADD COLUMN payment_hold_id',
      'booking_reservations\n  ADD COLUMN payment_hold_id'
    ]) {
      expect(apply).toContain(column);
    }
    expect(apply).toContain(
      'booking_reservation_intakes_payment_hold_fk_idx (resource_id, payment_hold_id, quote_id, quote_snapshot_hash, arrival, departure)'
    );
    expect(apply).toContain(
      'booking_reservation_intakes_payment_hold_identity_unique UNIQUE (resource_id, id, quote_id, quote_snapshot_hash, arrival, departure)'
    );
    expect(apply).toContain(
      'booking_reservations_payment_hold_fk_idx (resource_id, payment_hold_id, quote_id, quote_snapshot_hash, arrival, departure)'
    );
    expect(apply).toContain(
      "state VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'pending-binding'"
    );
    expect(apply).toContain(
      'provisioning_started_at DATETIME(6) NULL,\n  bound_at DATETIME(6) NULL'
    );
    expect(apply).toContain(
      "CONSTRAINT booking_payment_schedule_items_state_ck CHECK (state IN ('pending-binding', 'provisioning', 'bound', 'bound-expired', 'expired-unprovisioned', 'partial', 'settled'))"
    );
    expect(apply).toContain(
      "CONSTRAINT booking_payment_schedule_items_binding_ck CHECK ((state = 'pending-binding' AND obligation_id IS NULL AND provisioning_started_at IS NULL AND bound_at IS NULL AND settled_amount_minor = 0 AND settled_at IS NULL) OR (state = 'provisioning' AND obligation_id IS NULL AND provisioning_started_at IS NOT NULL AND bound_at IS NULL AND settled_amount_minor = 0 AND settled_at IS NULL) OR (state = 'expired-unprovisioned' AND obligation_id IS NULL AND bound_at IS NULL AND settled_amount_minor = 0 AND settled_at IS NULL) OR (state IN ('bound', 'bound-expired', 'partial', 'settled') AND obligation_id IS NOT NULL AND provisioning_started_at IS NOT NULL AND bound_at IS NOT NULL))"
    );
    expect(apply).toContain(
      "CONSTRAINT booking_payment_schedule_items_settlement_ck CHECK ((state IN ('pending-binding', 'provisioning', 'bound-expired', 'expired-unprovisioned') AND settled_amount_minor = 0 AND settled_at IS NULL) OR (state = 'bound' AND settled_amount_minor = 0 AND settled_at IS NULL) OR (state = 'partial' AND settled_amount_minor > 0 AND settled_amount_minor < amount_minor AND settled_at IS NULL) OR (state = 'settled' AND settled_amount_minor = amount_minor AND settled_at IS NOT NULL))"
    );
    expect(apply).toContain(
      'CONSTRAINT booking_payment_schedule_items_timestamp_order_ck CHECK ((provisioning_started_at IS NULL OR provisioning_started_at >= created_at) AND (bound_at IS NULL OR (provisioning_started_at IS NOT NULL AND bound_at >= provisioning_started_at)) AND (settled_at IS NULL OR (bound_at IS NOT NULL AND settled_at >= bound_at)))'
    );
    expectSourceContains(
      source,
      "state: exactAscii('state', { length: 32 }).notNull().default('pending-binding')"
    );
    expectSourceContains(
      source,
      "provisioningStartedAt: datetime('provisioning_started_at', { mode: 'date', fsp: 6 })"
    );
    expectSourceContains(
      source,
      "uniqueIndex('booking_reservation_intakes_payment_hold_identity_unique').on(table.resourceId, table.id, table.quoteId, table.quoteSnapshotHash, table.arrival, table.departure)"
    );
    expectSourceContains(
      source,
      "check('booking_payment_reconciliation_cases_code_ck', sql`${table.caseCode} IN ('late-settlement', 'excess-settlement', 'inactive-hold', 'availability-conflict', 'confirmation-unavailable')`)"
    );
    expect(apply).toContain(
      "CONSTRAINT booking_payment_reconciliation_cases_code_ck CHECK (case_code IN ('late-settlement', 'excess-settlement', 'inactive-hold', 'availability-conflict', 'confirmation-unavailable'))"
    );
    expect(apply).not.toMatch(
      /\b(provider_payload|provider_secret|card_number|payment_url)\b/i
    );
    expect(postflight).toContain('carlinacms_0011_booking_expected_checks');
    expect(postflight).toContain('carlinacms_0011_booking_check_variants');
    expect(postflight).toContain('carlinacms_0011_booking_check_summary');
    expect(postflight).toContain('carlinacms_0011_booking_check_matches');
    expect(postflight).toContain('carlinacms_0011_booking_checks');
    expect(postflight).toContain('carlinacms_0011_booking_indexes');
    expect(postflight).toContain('carlinacms_0011_booking_column_oracle');
    expect(postflight).toContain('carlinacms_0011_booking_check_oracle');
    expect(postflight).toContain('carlinacms_0011_booking_server');
    expect(postflight).toContain('booking_0011_postflight_guard_ck');
    expect(postflight).toContain('carlinacms_0011_postflight_guard');
    expect(rollback).toContain('booking_0011_rollback_guard_ck');
    expect(preflight).toContain('carlinacms_0011_preflight_guard');
    expect(preflight).not.toContain(
      'CREATE TEMPORARY TABLE booking_0011_preflight_guard'
    );
    expect(preflight).toContain(
      'booking_reservation_intakes_payment_hold_identity_unique'
    );
    expect(postflight).toContain(
      'booking_reservation_intakes_payment_hold_identity_unique'
    );
    expect(postflight).toContain(') = 27');
  });

  it('keeps rollback refusal and every destructive v11 DDL on one locked snapshot', async () => {
    const rollback = await readFile(
      'packages/modules/booking/migrations/0011-booking-payment-domain.rollback.sql',
      'utf8'
    );
    expect(rollback).toContain('booking_reservation_intakes WRITE');
    expect(rollback).toContain('booking_reservations WRITE');
    expect(rollback).toContain('carlinacms_0011_rollback_guard');
    expect(rollback).toContain('booking_0011_rollback_guard_ck');
    expect(rollback).not.toMatch(
      /^\s*(?:ALTER TABLE|DROP TABLE booking_payment_)/m
    );
    const statements = [
      'reconciliation_cases',
      'settlement_receipts',
      'schedule_items',
      'schedules',
      'intakes_links',
      'reservations_links',
      'intakes_column',
      'reservations_column',
      'holds'
    ];
    for (const statement of statements) {
      expect(rollback).toMatch(
        new RegExp(
          `SET @booking_0011_rollback_${statement} = IF\\([\\s\\S]{0,80}@booking_0011_rollback_safe`
        )
      );
      expect(rollback).toContain(
        `PREPARE booking_0011_rollback_${statement}_stmt FROM @booking_0011_rollback_${statement};`
      );
      expect(rollback).toContain(
        `EXECUTE booking_0011_rollback_${statement}_stmt;`
      );
      expect(rollback).toContain(
        `DEALLOCATE PREPARE booking_0011_rollback_${statement}_stmt;`
      );
    }
    expect(rollback.match(/'DO 0'/g)).toHaveLength(statements.length);
    expect(
      rollback.match(/^EXECUTE booking_0011_rollback_[a-z_]+_stmt;$/gm)
    ).toHaveLength(statements.length);
    const unlockAt = rollback.indexOf('UNLOCK TABLES;');
    expect(unlockAt).toBeGreaterThan(
      rollback.lastIndexOf('EXECUTE booking_0011_rollback_holds_stmt;')
    );
    expect(
      rollback.indexOf('CREATE TEMPORARY TABLE carlinacms_0011_rollback_guard')
    ).toBeGreaterThan(unlockAt);
  });

  it('has an exact per-named-CHECK contract rather than a permissive presence oracle', async () => {
    const bookingRoot = path.resolve('packages/modules/booking');
    const [apply, postflight, verifier] = await Promise.all([
      readFile(
        path.join(bookingRoot, 'migrations/0011-booking-payment-domain.sql'),
        'utf8'
      ),
      readFile(
        path.join(
          bookingRoot,
          'migrations/0011-booking-payment-domain.postflight.sql'
        ),
        'utf8'
      ),
      readFile(path.resolve('scripts/verify-booking-migration-sql.mjs'), 'utf8')
    ]);
    const checkNames = [
      ...apply.matchAll(/CONSTRAINT\s+(booking_[a-z0-9_]+_ck)\s+CHECK\s*\(/g)
    ].map((match) => match[1]);
    expect(checkNames).toHaveLength(36);
    expect(postflight).toContain("LEFT(table_name, 8) = 'booking_') = 25");
    expect(postflight).toContain(
      '(SELECT COUNT(*) FROM carlinacms_0011_booking_expected_checks) = 36'
    );
    expect(postflight).toContain(
      '(SELECT COUNT(*) FROM carlinacms_0011_booking_checks) = 36'
    );
    expect(postflight).toContain(
      '(SELECT matched_check_count FROM carlinacms_0011_booking_check_matches) = 36'
    );
    expect(postflight).toContain(
      '(SELECT COUNT(*) FROM carlinacms_0011_booking_foreign_keys WHERE'
    );
    expect(postflight).toContain(
      'booking_reservation_intakes_payment_hold_fk_idx'
    );
    expect(postflight).toContain('booking_reservations_payment_hold_fk_idx');
    expect(postflight).toContain('booking_payment_schedule_items_due_shape_ck');
    expect(postflight).toContain(
      'booking_payment_schedule_items_timestamp_order_ck'
    );
    expect(postflight).toContain(
      "statein(''pending-binding'',''provisioning'',''bound'',''bound-expired'',''expired-unprovisioned'',''partial'',''settled'')"
    );
    expect(postflight).toContain(
      '(provisioning_started_atisnullorprovisioning_started_at>=created_at)and(bound_atisnullorprovisioning_started_atisnotnullandbound_at>=provisioning_started_at)and(settled_atisnullorbound_atisnotnullandsettled_at>=bound_at)'
    );
    expect(postflight).toContain(
      'provisioning_started_at=22:datetime(6):YES:<NULL>:<DEFAULT>|bound_at=23:datetime(6):YES:<NULL>:<DEFAULT>|settled_at=24:datetime(6):YES:<NULL>:<DEFAULT>'
    );
    expect(postflight).toContain(
      '98ab30c2cd53a1f147b240fe732da0c41568b18c20c73381ce2d34e0db95a28e'
    );
    expect(postflight).toContain(
      'booking_payment_reconciliation_cases_code_ck'
    );
    expect(postflight).toContain(
      "case_codein(''late-settlement'',''excess-settlement'',''inactive-hold'',''availability-conflict'',''confirmation-unavailable'')"
    );
    for (const constraintName of checkNames) {
      expect(postflight).toContain(`'${constraintName}'`);
    }
    expect(postflight).not.toContain('normalized_clause LIKE');
    expect(postflight).not.toContain('REGEXP_REPLACE');
    expect(postflight).not.toContain('cc.table_name');
    expect(postflight).toContain(
      'CONVERT(tc.table_name USING ascii) COLLATE ascii_bin IN ('
    );
    expect(postflight).toContain(
      'CONVERT(tc.constraint_name USING ascii) COLLATE ascii_bin = CONVERT(cc.constraint_name USING ascii) COLLATE ascii_bin'
    );
    expect(postflight).toContain(
      'CONVERT(cc.check_clause USING ascii) COLLATE ascii_bin'
    );
    expect(postflight).toContain(
      'CONVERT(SHA2(actual.normalized_clause, 256) USING ascii) COLLATE ascii_bin'
    );
    expect(postflight).toContain(
      'CONVERT(c.column_name USING ascii) COLLATE ascii_bin'
    );
    expect(postflight).toContain(
      "_ascii'booking_payment_schedules' COLLATE ascii_bin AND CONVERT(c.column_name USING ascii) COLLATE ascii_bin = _ascii'total_minor' COLLATE ascii_bin"
    );
    expect(postflight).toContain(
      "_ascii'booking_payment_schedule_items' COLLATE ascii_bin AND CONVERT(c.column_name USING ascii) COLLATE ascii_bin IN (_ascii'amount_minor' COLLATE ascii_bin, _ascii'settled_amount_minor' COLLATE ascii_bin)"
    );
    expect(postflight).toContain(
      "_ascii'booking_payment_settlement_receipts' COLLATE ascii_bin AND CONVERT(c.column_name USING ascii) COLLATE ascii_bin = _ascii'amount_minor' COLLATE ascii_bin"
    );
    expect(postflight).toContain(
      "THEN _ascii'bigint unsigned' COLLATE ascii_bin"
    );
    expect(postflight).toContain(
      "_ascii'booking_payment_schedules' COLLATE ascii_bin\n       AND CONVERT(c.column_name USING ascii) COLLATE ascii_bin = _ascii'snapshot' COLLATE ascii_bin"
    );
    expect(postflight).toContain("_ascii'longtext' COLLATE ascii_bin");
    expect(postflight).toContain(
      "_ascii'utf8mb4_bin' COLLATE ascii_bin\n       AND @booking_0011_is_mariadb = 1 THEN _ascii'<DEFAULT>' COLLATE ascii_bin"
    );
    expect(postflight).toContain(
      "COALESCE(CONVERT(c.character_set_name USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin)"
    );
    expect(postflight).toContain(
      'SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE()'
    );
    expect(postflight).toContain(
      "= _ascii'ascii_bin' COLLATE ascii_bin\n        THEN _ascii'ascii:ascii_bin' COLLATE ascii_bin"
    );
    expect(postflight).not.toContain(
      'WHEN RIGHT(CONVERT(LOWER(COALESCE(CONVERT(c.collation_name'
    );
    expect(postflight).toContain("LOCATE(_ascii'mariadb' COLLATE ascii_bin");
    expect(postflight).toContain(
      'SELECT is_mariadb INTO @booking_0011_is_mariadb'
    );
    expect(postflight).toContain(
      'DROP TEMPORARY TABLE carlinacms_0011_booking_server;'
    );
    expect(postflight).not.toContain(
      '(SELECT is_mariadb FROM carlinacms_0011_booking_server)'
    );
    expect(postflight).toContain(
      "_ascii'booking_payment_schedule_items' COLLATE ascii_bin\n       AND CONVERT(c.column_name USING ascii) COLLATE ascii_bin = _ascii'due_utc_offset_seconds' COLLATE ascii_bin"
    );
    expect(postflight).toContain("= 0 THEN _ascii'int' COLLATE ascii_bin");
    expect(postflight).toContain("_ascii'=' COLLATE ascii_bin");
    expect(postflight).not.toContain("SEPARATOR _ascii'|'");
    expect(postflight).toContain(
      "ORDER BY BINARY constraint_name SEPARATOR '|'"
    );
    expect(postflight).toContain(
      "_ascii'booking_payment_schedule_items' COLLATE ascii_bin"
    );
    expect(postflight).toContain(
      'same_name.constraint_name USING ascii) COLLATE ascii_bin = CONVERT(tc.constraint_name USING ascii) COLLATE ascii_bin'
    );
    expect(postflight).toContain('carlinacms_0011_booking_mysql_check_hashes');
    expect(postflight).toContain(
      'ba38cc2bc62062cbc43bcfb7efaeb399f0b2552ad6498b74b0d7002bee68ed37'
    );
    expect(postflight).toContain(
      'json_valid(snapshot)andoctet_length(cast(snapshotascharcharsetutf8mb4))between1and131072'
    );
    expect(postflight).not.toMatch(
      /information_schema\.tables[^;]*LIKE '%payment%'/i
    );
    const guardStatement = postflight.slice(
      postflight.indexOf('INSERT INTO carlinacms_0011_postflight_guard'),
      postflight.indexOf('SELECT 1 AS ok')
    );
    expect(guardStatement).not.toContain('carlinacms_0011_booking_columns');
    expect(
      guardStatement.match(/carlinacms_0011_booking_column_oracle/g)
    ).toHaveLength(1);
    expect(guardStatement).not.toContain(
      'carlinacms_0011_booking_check_summary'
    );
    expect(
      guardStatement.match(/carlinacms_0011_booking_check_oracle/g)
    ).toHaveLength(1);

    const v11Verifier = verifier.slice(
      verifier.indexOf(
        '// Booking 0011 is deliberately a separate private domain'
      ),
      verifier.indexOf('// The new table is intentionally hash-only')
    );
    expectSourceContains(
      verifier,
      'const isMariaDb = /mariadb/iu.test(serverIdentity);'
    );
    expect(v11Verifier).toContain('if (!isMariaDb) {');
    for (const mutation of [
      'booking_payment_holds_state_ck',
      'booking_payment_schedule_items_amount_ck',
      'schedule-item state-width drift',
      'nonnullable provisioning fence',
      'provisioning-fence precision drift',
      'provisioning-fence ordinal drift',
      'weakened schedule-item lifecycle check',
      'weakened schedule-item timestamp-order check',
      'missing provisioning fence',
      'missing intake payment-hold identity unique index',
      'MySQL adoption rejects LONGTEXT snapshot drift',
      'guarded payment-history rollback',
      "'booking_0011_rollback_guard_ck'",
      'booking_payment_settlement_receipts_hash_ck',
      'booking_payment_reconciliation_cases_code_ck'
    ]) {
      expect(v11Verifier).toContain(mutation);
    }
    expect(
      v11Verifier.match(/expectOracleOrNamedGuard\(\s*v11\.adoption/g)
    ).toHaveLength(14);
    expectSourceContains(
      verifier,
      'isNamedCheckConstraintViolation(error, constraintName)'
    );
    expectSourceContains(verifier, 'expectRejectNamedCheck(v11.rollback');
  });
});
