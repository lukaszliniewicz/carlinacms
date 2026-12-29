import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = 'packages/modules/booking/';
const read = (file: string) => readFileSync(root + file, 'utf8');
const manifest = JSON.parse(read('migrations/manifest.json'));
const migration = manifest.migrations.find(
  (entry: { id: string }) => entry.id === '@carlinacms/module-booking:0024'
);
const recipe = JSON.parse(
  readFileSync('packages/cms-cli/template/recipes/booking/recipe.json', 'utf8')
);

describe('Booking reservation price-adjustments migration', () => {
  it('appends schema 24 with immutable artifacts and complete cumulative adoption', () => {
    expect(manifest.schemaVersion).toBe(24);
    expect(migration).toMatchObject({
      id: '@carlinacms/module-booking:0024',
      introducedIn: '0.17.0',
      dependsOn: ['@carlinacms/module-booking:0023'],
      file: 'migrations/0024-reservation-price-adjustments.sql'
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
      manifest.migrations.map((entry: { id: string }) => entry.id)
    );
    expect(read(migration.safety.postflight.file)).toBe(
      read(migration.adoption.postflight.file)
    );
    expect(recipe.schemaOwners['@carlinacms/module-booking']).toMatchObject({
      schemaVersion: 24
    });
    expect(
      recipe.schemaOwners['@carlinacms/module-booking'].adoptedMigrations
    ).toEqual(manifest.migrations.map((entry: { id: string }) => entry.id));
  });

  it('adds the adjustment column and exact ordered adjustment table with RESTRICT guards', () => {
    const sql = read(migration.file);
    expect(sql).toContain(
      'ADD COLUMN adjusted_minor BIGINT NOT NULL DEFAULT 0'
    );
    expect(sql).toContain(
      'booking_payment_schedule_items_adjusted_ck CHECK (adjusted_minor BETWEEN -9007199254740991 AND 9007199254740991)'
    );
    expect(sql).toContain('CREATE TABLE booking_reservation_adjustments');
    expect(sql).toContain(
      'CONSTRAINT booking_reservation_adjustments_reservation_fk FOREIGN KEY (reservation_id) REFERENCES booking_reservations(id) ON DELETE RESTRICT ON UPDATE RESTRICT'
    );
    expect(sql).toContain(
      'CONSTRAINT booking_reservation_adjustments_item_fk FOREIGN KEY (schedule_item_id) REFERENCES booking_payment_schedule_items(id) ON DELETE RESTRICT ON UPDATE RESTRICT'
    );
    expect(sql).toContain(
      'CONSTRAINT booking_reservation_adjustments_intake_fk FOREIGN KEY (intake_id) REFERENCES booking_reservation_intakes(id) ON DELETE RESTRICT ON UPDATE RESTRICT'
    );
    expect(sql).toContain(
      'CONSTRAINT booking_reservation_adjustments_booking_ck CHECK (reservation_id IS NOT NULL OR intake_id IS NOT NULL)'
    );
    expect(sql).toContain(
      'UNIQUE KEY booking_reservation_adjustments_sequence_unique (reservation_id, sequence)'
    );
    expect(sql).toContain(
      'UNIQUE KEY booking_reservation_adjustments_intake_sequence_unique (intake_id, sequence)'
    );
    expect(sql).toContain(
      'UNIQUE KEY booking_reservation_adjustments_request_unique (request_id)'
    );
    expect(sql).not.toMatch(
      /\b(?:UPDATE\s+booking_|DELETE\s+FROM|DROP\s+(?:TABLE|COLUMN|CONSTRAINT))\b/iu
    );
    const columns = [...sql.matchAll(/^ {2}([a-z_]+) (?=[A-Z])/gmu)].map(
      ([, name]) => name
    );
    expect(columns).toEqual([
      'id',
      'reservation_id',
      'intake_id',
      'sequence',
      'kind',
      'basis_points',
      'delta_minor',
      'total_minor',
      'currency',
      'adults',
      'children',
      'pets',
      'reason',
      'state',
      'rejection_code',
      'schedule_item_id',
      'item_delta_minor',
      'item_released',
      'refund_minor',
      'refund_state',
      'refunded_minor',
      'request_id',
      'request_hash',
      'actor_reference',
      'correlation_id',
      'created_at',
      'applied_at',
      'updated_at'
    ]);
    const receipt = read(migration.safety.postflight.file);
    expect(receipt).toContain(
      "column_name = 'adjusted_minor' AND ordinal_position = 25"
    );
    expect(receipt).toContain('@booking_0024_schedule_item_enforced = 12');
    expect(receipt).toContain('@booking_0024_adjustment_enforced = 7');
    expect(receipt).toContain("table_name = 'booking_reservation_adjustments'");
    const preflight = read(migration.safety.preflight.file);
    expect(preflight).toContain("column_name = 'adjusted_minor') = 0");
    expect(preflight).toContain(
      "table_name = 'booking_reservation_adjustments') = 0"
    );
  });

  it('refuses rollback before DDL while adjustment rows or non-zero amounts exist', () => {
    const sql = read(migration.safety.rollback.file);
    expect(sql).toContain(
      'LOCK TABLES booking_reservation_adjustments WRITE, booking_payment_schedule_items WRITE'
    );
    expect(sql).toContain(
      'SELECT NOT EXISTS (SELECT 1 FROM booking_reservation_adjustments)'
    );
    expect(sql).toContain(
      'SELECT 1 FROM booking_payment_schedule_items WHERE adjusted_minor <> 0'
    );
    expect(sql).toContain('DROP TABLE booking_reservation_adjustments');
    expect(sql).toContain(
      "' booking_payment_schedule_items_adjusted_ck, DROP COLUMN adjusted_minor'"
    );
    expect(sql).toContain('SELECT IF(@booking_0024_rollback_safe, 0, 1)');
    expect(sql.indexOf('SET @booking_0024_rollback_safe')).toBeLessThan(
      sql.indexOf('PREPARE booking_0024_rollback_table_stmt')
    );
    expect(sql.indexOf('SET @booking_0024_rollback_safe')).toBeLessThan(
      sql.indexOf('PREPARE booking_0024_rollback_stmt')
    );
    expect(sql).not.toMatch(/\b(UPDATE|DELETE)\b/u);
  });
});
