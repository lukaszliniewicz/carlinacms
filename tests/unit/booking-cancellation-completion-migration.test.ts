import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve('packages/modules/booking');
const base = '0017-reservation-cancellation-completion';

async function migrationSql(suffix: string): Promise<string> {
  return readFile(
    path.join(root, `migrations/${base}${suffix ? `.${suffix}` : ''}.sql`),
    'utf8'
  );
}

describe('Booking cancellation completion migration', () => {
  it('publishes a sequential, immutable v17 packet', async () => {
    const [manifest, packageJson] = await Promise.all([
      readFile(path.join(root, 'migrations/manifest.json'), 'utf8').then(
        JSON.parse
      ),
      readFile(path.join(root, 'package.json'), 'utf8').then(JSON.parse)
    ]);
    expect(manifest.schemaVersion).toBe(23);
    expect(packageJson.carlinacms.schemaVersion).toBe(23);
    const migration = manifest.migrations.find(
      (item: { id: string }) => item.id === '@carlinacms/module-booking:0017'
    );
    expect(migration).toMatchObject({
      id: '@carlinacms/module-booking:0017',
      introducedIn: '0.6.0',
      file: `migrations/${base}.sql`,
      dependsOn: ['@carlinacms/module-booking:0016'],
      adoption: {
        coversPostflightOf: Array.from(
          { length: 17 },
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
      expect(
        createHash('sha256')
          .update(await readFile(path.join(root, artifact.file)))
          .digest('hex')
      ).toBe(artifact.checksum);
    }
    expect(await migrationSql('postflight')).toBe(
      await migrationSql('adoption-postflight')
    );
    expect(await migrationSql('preflight')).toBe(
      await migrationSql('post-rollback')
    );
  });

  it('fences completion data and guarded rollback across both tables', async () => {
    const [apply, preflight, postflight, rollback] = await Promise.all([
      migrationSql(''),
      migrationSql('preflight'),
      migrationSql('postflight'),
      migrationSql('rollback')
    ]);
    expect(preflight).toContain('carlinacms_0016_contract');
    expect(preflight).toContain('booking_0016_postflight_guard_ck');
    expect(apply).toContain('ADD COLUMN cancelled_at DATETIME(6) NULL');
    expect(apply).toContain('ADD COLUMN completed_at DATETIME(6) NULL');
    expect(apply).toContain('ADD COLUMN financial_proof JSON NULL');
    expect(apply).toContain('booking_reservations_cancelled_domain_ck');
    expect(apply).toContain('booking_cancellation_requests_financial_proof_ck');
    expect(postflight).toContain('carlinacms_0015_reservation_contract');
    expect(postflight).toContain('carlinacms_0017_contract');
    expect(postflight).toContain('information_schema.columns');
    expect(postflight).toContain('information_schema.statistics');
    expect(postflight).toContain('information_schema.referential_constraints');
    expect(postflight).toContain('booking_0017_postflight_guard_ck');
    expect(rollback).toContain(
      'LOCK TABLES booking_cancellation_requests WRITE, booking_reservations WRITE;'
    );
    expect(rollback).toContain(
      "state = 'cancelled' OR cancelled_at IS NOT NULL"
    );
    expect(rollback).toContain(
      "state = 'completed' OR completed_at IS NOT NULL OR financial_proof IS NOT NULL OR financial_proof_hash IS NOT NULL"
    );
    expect(rollback).toContain('booking_0017_rollback_guard_ck');
    expect(rollback.indexOf('UNLOCK TABLES;')).toBeGreaterThan(
      rollback.lastIndexOf('EXECUTE booking_0017_rollback_stmt;')
    );
  });
});
