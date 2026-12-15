import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve('packages/modules/booking');
const base = '0016-reservation-cancellation-requests';

describe('Booking cancellation initiation migration', () => {
  it('publishes the exact sequential v16 artifact set', async () => {
    const [manifest, packageJson] = await Promise.all([
      readFile(path.join(root, 'migrations/manifest.json'), 'utf8').then(
        JSON.parse
      ),
      readFile(path.join(root, 'package.json'), 'utf8').then(JSON.parse)
    ]);
    expect(manifest.schemaVersion).toBe(23);
    expect(packageJson.carlinacms.schemaVersion).toBe(23);
    const migration = manifest.migrations.find(
      (entry: { id: string }) => entry.id === '@carlinacms/module-booking:0016'
    );
    expect(migration).toMatchObject({
      id: '@carlinacms/module-booking:0016',
      introducedIn: '0.6.0',
      file: `migrations/${base}.sql`,
      dependsOn: ['@carlinacms/module-booking:0015'],
      adoption: {
        coversPostflightOf: Array.from(
          { length: 16 },
          (_, index) =>
            `@carlinacms/module-booking:${String(index + 1).padStart(4, '0')}`
        )
      }
    });
    for (const artifact of [
      { file: migration.file, checksum: migration.checksum },
      migration.safety.preflight,
      migration.safety.postflight,
      migration.safety.rollback,
      migration.safety.postRollback,
      migration.adoption.postflight
    ]) {
      const contents = await readFile(path.join(root, artifact.file));
      expect(createHash('sha256').update(contents).digest('hex')).toBe(
        artifact.checksum
      );
    }
    expect(
      await readFile(
        path.join(root, `migrations/${base}.postflight.sql`),
        'utf8'
      )
    ).toBe(
      await readFile(
        path.join(root, `migrations/${base}.adoption-postflight.sql`),
        'utf8'
      )
    );
  });

  it('fences creation, adoption, and destructive rollback around the complete predecessor', async () => {
    const files = await Promise.all(
      ['preflight', '', 'postflight', 'rollback', 'post-rollback'].map(
        (suffix) =>
          readFile(
            path.join(
              root,
              `migrations/${base}${suffix ? `.${suffix}` : ''}.sql`
            ),
            'utf8'
          )
      )
    );
    const [preflight, apply, postflight, rollback, postRollback] = files;
    expect(preflight).toContain('carlinacms_0015_reservation_contract');
    expect(preflight).toContain("LEFT(table_name, 8) = 'booking_') = 25");
    expect(preflight).toContain('booking_0016_preflight_guard_ck');
    expect(preflight).toContain(
      "table_name = 'booking_cancellation_requests') = 0"
    );
    expect(postRollback).toBe(preflight);
    expect(apply).toContain('CREATE TABLE booking_cancellation_requests');
    expect(apply).toContain('ENGINE=InnoDB');
    expect(apply).not.toMatch(/\b(?:ALTER|DROP) TABLE booking_reservations\b/u);
    expect(postflight).toContain('carlinacms_0015_reservation_contract');
    expect(postflight).toContain("LEFT(table_name, 8) = 'booking_') = 26");
    expect(postflight).toContain(
      'booking_availability_blocks|booking_cancellation_requests|booking_command_receipts|'
    );
    expect(postflight).toContain('carlinacms_0016_checks');
    expect(postflight).toContain('information_schema.columns');
    expect(postflight).toContain('information_schema.statistics');
    expect(postflight).toContain('information_schema.referential_constraints');
    expect(postflight).toContain('booking_0016_postflight_guard_ck');
    expect(rollback).toContain(
      'LOCK TABLES booking_cancellation_requests WRITE;'
    );
    expect(rollback).toContain(
      'SELECT COUNT(*) FROM booking_cancellation_requests'
    );
    expect(rollback).toContain(
      "'DROP TABLE booking_cancellation_requests', 'DO 0'"
    );
    expect(rollback.indexOf('UNLOCK TABLES;')).toBeGreaterThan(
      rollback.indexOf('EXECUTE booking_0016_rollback_stmt;')
    );
    expect(rollback).toContain('booking_0016_rollback_guard_ck');
  });
});
