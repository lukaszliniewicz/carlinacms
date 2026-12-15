import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const base = 'packages/modules/booking/';
const read = (file: string) => readFileSync(base + file, 'utf8');
const manifest = JSON.parse(read('migrations/manifest.json'));
const migration = manifest.migrations.find(
  (entry: { id: string }) => entry.id === '@carlinacms/module-booking:0022'
);
const historical = read(
  'migrations/0021-reservation-policy-retained-deposit.postflight.sql'
);
const apply = read(migration.file);
const rollback = read(migration.safety.rollback.file);

describe('Booking stay discount migration contract', () => {
  it('appends the synchronized 0.7.4 schema-22 migration with exact checksums', () => {
    expect(manifest.schemaVersion).toBe(23);
    expect(migration).toMatchObject({
      id: '@carlinacms/module-booking:0022',
      introducedIn: '0.7.4',
      dependsOn: ['@carlinacms/module-booking:0021']
    });
    const artifacts = [
      migration,
      migration.safety.preflight,
      migration.safety.postflight,
      migration.safety.rollback,
      migration.safety.postRollback,
      migration.adoption.postflight
    ];
    for (const artifact of artifacts)
      expect(
        createHash('sha256').update(read(artifact.file)).digest('hex')
      ).toBe(artifact.checksum);
    expect(migration.adoption.coversPostflightOf).toEqual(
      manifest.migrations.slice(0, 22).map((entry: { id: string }) => entry.id)
    );
    expect(migration.safety.backup).toEqual({
      required: true,
      maxAgeHours: 24,
      restoreVerificationRequired: true
    });
  });

  it('retains cumulative history and validates every original pricing-table surface', () => {
    for (const artifact of [
      migration.safety.preflight,
      migration.safety.postflight,
      migration.safety.postRollback,
      migration.adoption.postflight
    ]) {
      const sql = read(artifact.file);
      expect(
        sql.startsWith(
          historical.replace(
            "AS ok, 'booking-0021-postflight'",
            "AS v21_aggregate_ready, 'booking-0021-postflight'"
          )
        )
      ).toBe(true);
      expect(sql.match(/\bAS ok,/gu)).toHaveLength(1);
      expect(sql).toContain(
        "'booking_pricing_rules' AS table_name, 20 AS column_count"
      );
      expect(sql).toContain('11 AS check_count');
      expect(sql).toContain(
        'matched_table_contract_count = 1 AND @booking_0022_enforced_checks = 11'
      );
      expect(sql).toContain(
        'booking_0022_pricing_guard_ck CHECK (violation = 0)'
      );
      expect(sql).toContain('actual_indexes AS');
      expect(sql).toContain('actual_foreign_keys AS');
      expect(sql).toContain('@@check_constraint_checks = 1');
    }
    expect(read(migration.safety.postflight.file)).toBe(
      read(migration.adoption.postflight.file)
    );
    expect(read(migration.safety.preflight.file)).toContain(
      '98bdfb8d3c8c8c61c079bf0b0df40e19cdba819e842f16e220690443fbd6db0d'
    );
    expect(read(migration.safety.preflight.file)).toContain(
      '46944afdb1441d6567d81694fa1b24a9fa633ce5a0ae1d9920ae4a889c9d3983'
    );
  });

  it('extends only two checks and keeps every original kind-shape alternative verbatim', () => {
    const original = read('migrations/0002-booking-pricing-foundation.sql');
    const clause = original.match(
      /CONSTRAINT booking_pricing_rules_kind_shape_ck CHECK \((.*)\),/u
    )![1];
    // Dynamic DDL doubles SQL string quotes; the prior expression is retained intact.
    expect(apply).toContain(clause.replaceAll("'", "''") + ' OR ');
    expect(apply).toContain("'DROP CONSTRAINT', 'DROP CHECK'");
    expect(apply).toContain("kind = ''length-of-stay-discount''");
    expect(apply).toContain(
      'minimum_nights IS NOT NULL AND minimum_nights BETWEEN 1 AND 3660'
    );
    expect(apply).toContain(
      'basis_points IS NOT NULL AND basis_points BETWEEN 1 AND 10000'
    );
    expect(apply).toContain("kind = ''stay-discount-exclusion''");
    expect(apply).not.toMatch(
      /ADD COLUMN|DROP COLUMN|DELETE FROM|UPDATE booking_|CREATE TABLE booking_/u
    );
  });

  it('refuses rollback before DDL if new kinds remain in rules or immutable quote history', () => {
    expect(rollback).toContain(
      'LOCK TABLES booking_pricing_rules WRITE, booking_quotes READ'
    );
    expect(rollback).toContain(
      "kind IN ('length-of-stay-discount', 'stay-discount-exclusion')"
    );
    expect(rollback).toContain(
      "JSON_SEARCH(snapshot, 'one', 'length-of-stay-discount', NULL, '$.pricingPlan.rules[*].kind')"
    );
    expect(rollback).toContain(
      "JSON_SEARCH(snapshot, 'one', 'stay-discount-exclusion', NULL, '$.pricingPlan.rules[*].kind')"
    );
    expect(rollback).toContain('IF(@booking_0022_rollback_safe, CONCAT(');
    expect(rollback).toContain("'DO 0'");
    expect(rollback).toContain('SELECT IF(@booking_0022_rollback_safe, 0, 1)');
    expect(rollback.indexOf('SET @booking_0022_rollback_safe')).toBeLessThan(
      rollback.indexOf('EXECUTE booking_0022_rollback_stmt')
    );
    expect(rollback).not.toMatch(
      /DELETE FROM|UPDATE booking_|DROP TABLE booking_|DROP COLUMN/u
    );
  });
});
