import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve('packages/modules/booking');
const base = '0018-communication-delivery-safety';

async function migrationSql(suffix: string): Promise<string> {
  return readFile(
    path.join(root, `migrations/${base}${suffix ? `.${suffix}` : ''}.sql`),
    'utf8'
  );
}

describe('Booking communication delivery safety migration', () => {
  it('publishes the complete sequential v18 packet with immutable checksums', async () => {
    const [manifest, packageJson] = await Promise.all([
      readFile(path.join(root, 'migrations/manifest.json'), 'utf8').then(
        JSON.parse
      ),
      readFile(path.join(root, 'package.json'), 'utf8').then(JSON.parse)
    ]);
    expect(manifest.schemaVersion).toBe(23);
    expect(packageJson.carlinacms.schemaVersion).toBe(23);
    const migration = manifest.migrations.find(
      (item: { id: string }) => item.id === '@carlinacms/module-booking:0018'
    );
    expect(migration).toMatchObject({
      id: '@carlinacms/module-booking:0018',
      dependsOn: ['@carlinacms/module-booking:0017'],
      file: `migrations/${base}.sql`,
      adoption: {
        coversPostflightOf: Array.from(
          { length: 18 },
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

  it('requires durable intent and refuses rollback when it would discard delivery evidence', async () => {
    const [apply, preflight, postflight, rollback] = await Promise.all([
      migrationSql(''),
      migrationSql('preflight'),
      migrationSql('postflight'),
      migrationSql('rollback')
    ]);
    expect(preflight).toContain('booking_0018_preflight_guard_ck');
    expect(apply).toContain('ADD COLUMN send_started_at DATETIME(6) NULL');
    expect(apply).toContain(
      'ADD COLUMN send_attempt_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL'
    );
    expect(apply).toContain(
      'booking_communication_dispatches_send_lifecycle_ck'
    );
    expect(apply).toContain(
      'booking_communication_dispatches_topic_recipient_kind_ck'
    );
    expect(postflight).toContain('information_schema.columns');
    expect(postflight).toContain('information_schema.statistics');
    expect(postflight).toContain('information_schema.referential_constraints');
    expect(postflight).toContain('booking_0018_postflight_guard_ck');
    expect(rollback).toContain(
      'LOCK TABLES booking_communication_dispatches WRITE'
    );
    expect(rollback).toContain(
      'send_started_at IS NOT NULL OR send_attempt_id IS NOT NULL OR failure_code IS NOT NULL'
    );
    expect(rollback).toContain(
      "topic NOT IN ('reservation-confirmation', 'reservation-internal-notification')"
    );
    expect(rollback.indexOf('UNLOCK TABLES;')).toBeGreaterThan(
      rollback.indexOf('EXECUTE booking_0018_rollback_stmt;')
    );
  });
});
