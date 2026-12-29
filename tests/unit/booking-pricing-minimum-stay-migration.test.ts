import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = 'packages/modules/booking/';
const read = (file: string) => readFileSync(root + file, 'utf8');
const manifest = JSON.parse(read('migrations/manifest.json'));
const migration = manifest.migrations.find(
  (entry: { id: string }) => entry.id === '@carlinacms/module-booking:0023'
);

describe('Booking minimum-stay date matching migration', () => {
  it('appends schema 23 with immutable artifacts and complete cumulative adoption', () => {
    expect(manifest.schemaVersion).toBe(24);
    expect(migration).toMatchObject({
      id: '@carlinacms/module-booking:0023',
      introducedIn: '0.7.7',
      dependsOn: ['@carlinacms/module-booking:0022']
    });
    for (const artifact of [
      migration,
      migration.safety.preflight,
      migration.safety.postflight,
      migration.safety.rollback,
      migration.safety.postRollback,
      migration.adoption.postflight
    ] as { file: string; checksum: string }[]) {
      expect(
        createHash('sha256').update(read(artifact.file)).digest('hex')
      ).toBe(artifact.checksum);
    }
    expect(migration.adoption.coversPostflightOf).toEqual(
      manifest.migrations.slice(0, 23).map((entry: { id: string }) => entry.id)
    );
    expect(read(migration.safety.postflight.file)).toBe(
      read(migration.adoption.postflight.file)
    );
  });
  it('adds one separate exact ASCII nullable column and check without rewriting history', () => {
    const sql = read(migration.file);
    expect(sql).toContain(
      'ADD COLUMN date_match VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL'
    );
    expect(sql).toContain(
      "CHECK (date_match IS NULL OR (kind = 'minimum-stay' AND date_match IN ('arrival', 'any-night')))"
    );
    expect(sql).not.toMatch(/\b(UPDATE|DELETE|DROP)\b/u);
    const receipt = read(migration.safety.postflight.file);
    expect(receipt).toContain(
      "column_name = 'date_match' AND ordinal_position = 21"
    );
    expect(receipt).toContain('@booking_0023_enforced = 12');
    expect(receipt).toContain('matched_table_contract_count = 1');
  });
  it('checks all rule and quote field presence before rollback DDL and fails closed', () => {
    const sql = read(migration.safety.rollback.file);
    expect(sql).toContain(
      'LOCK TABLES booking_pricing_rules WRITE, booking_quotes READ'
    );
    expect(sql).toContain('WHERE date_match IS NOT NULL');
    expect(sql).toContain(
      "JSON_CONTAINS_PATH(snapshot, 'one', '$.pricingPlan.rules[*].dateMatch') = 1"
    );
    expect(sql).toContain('IF(@booking_0023_rollback_safe, CONCAT(');
    expect(sql).toContain('SELECT IF(@booking_0023_rollback_safe, 0, 1)');
    expect(sql.indexOf('SET @booking_0023_rollback_safe')).toBeLessThan(
      sql.indexOf('EXECUTE booking_0023_rollback_stmt')
    );
    expect(sql).not.toMatch(/\b(UPDATE|DELETE)\b/u);
  });
});
