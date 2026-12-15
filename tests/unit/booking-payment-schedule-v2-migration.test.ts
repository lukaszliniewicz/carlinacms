import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { profileManifest } from '../helpers/profile-recipes';
import { describe, expect, it } from 'vitest';

const bookingRoot = path.resolve('packages/modules/booking');
const migrationRoot = path.join(bookingRoot, 'migrations');
const migrationName = '0014-payment-schedule-snapshot-v2';

function expectSourceContains(source: string, fragment: string) {
  expect(source.replace(/\s+/gu, '')).toContain(fragment.replace(/\s+/gu, ''));
}

describe('Booking payment-schedule snapshot v2 migration', () => {
  it('keeps every explicit Booking creation profile aligned with the package migration chain', async () => {
    const manifest = JSON.parse(
      await readFile(path.join(migrationRoot, 'manifest.json'), 'utf8')
    ) as {
      schemaVersion: number;
      migrations: Array<{ id: string }>;
    };
    for (const profile of [
      'crm-booking',
      'crm-consent-booking',
      'crm-consent-booking-payments',
      'crm-consent-booking-payments-stripe-checkout'
    ]) {
      const feature = await profileManifest(profile);
      const owner = feature.schema.owners['@carlinacms/module-booking'];
      expect(owner.schemaVersion, profile).toBe(manifest.schemaVersion);
      expect(owner.adoptedMigrations, profile).toEqual(
        manifest.migrations.map(({ id }) => id)
      );
    }
  });

  it('publishes one immutable, byte-aligned schema-v14 migration', async () => {
    const packageJson = JSON.parse(
      await readFile(path.join(bookingRoot, 'package.json'), 'utf8')
    ) as {
      carlinacms: { schemaVersion: number };
    };
    const manifest = JSON.parse(
      await readFile(path.join(migrationRoot, 'manifest.json'), 'utf8')
    ) as {
      schemaVersion: number;
      migrations: Array<Record<string, any>>;
    };

    expect(packageJson.carlinacms.schemaVersion).toBe(23);
    expect(manifest.schemaVersion).toBe(23);
    const migration = manifest.migrations.find(
      (item) => item.id === '@carlinacms/module-booking:0014'
    );
    expect(migration).toMatchObject({
      id: '@carlinacms/module-booking:0014',
      file: `migrations/${migrationName}.sql`,
      dependsOn: ['@carlinacms/module-booking:0013'],
      adoption: {
        coversPostflightOf: Array.from(
          { length: 14 },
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

    const [postflight, adoption] = await Promise.all([
      readFile(
        path.join(migrationRoot, `${migrationName}.postflight.sql`),
        'utf8'
      ),
      readFile(
        path.join(migrationRoot, `${migrationName}.adoption-postflight.sql`),
        'utf8'
      )
    ]);
    expect(adoption).toBe(postflight);
  });

  it('changes only the named CHECK and carries the complete v13 oracle forward', async () => {
    const [apply, preflight, postflight, rollback, postRollback, verifier] =
      await Promise.all([
        readFile(path.join(migrationRoot, `${migrationName}.sql`), 'utf8'),
        readFile(
          path.join(migrationRoot, `${migrationName}.preflight.sql`),
          'utf8'
        ),
        readFile(
          path.join(migrationRoot, `${migrationName}.postflight.sql`),
          'utf8'
        ),
        readFile(
          path.join(migrationRoot, `${migrationName}.rollback.sql`),
          'utf8'
        ),
        readFile(
          path.join(migrationRoot, `${migrationName}.post-rollback.sql`),
          'utf8'
        ),
        readFile(
          path.resolve('scripts/verify-booking-migration-sql.mjs'),
          'utf8'
        )
      ]);

    expect(apply).toContain('booking_payment_schedules_snapshot_version_ck');
    expect(apply).toContain(
      "CHECK (snapshot_version IN ('booking-payment-schedule-v1', 'booking-payment-schedule-v2'))"
    );
    expect(apply).toContain(
      'DROP CONSTRAINT booking_payment_schedules_snapshot_version_ck'
    );
    expect(apply).toContain(
      'DROP CHECK booking_payment_schedules_snapshot_version_ck'
    );
    expect(apply).not.toMatch(/\b(?:CREATE|DROP) TABLE\b/iu);
    expect(apply).not.toMatch(
      /\b(?:ADD|DROP) (?:COLUMN|INDEX|FOREIGN KEY)\b/iu
    );

    expect(preflight).toContain(
      "snapshot_version=''booking-payment-schedule-v1''"
    );
    expect(preflight).toContain('booking_0014_preflight_guard_ck');
    expect(preflight).toContain('carlinacms_0011_booking_column_oracle');
    expect(preflight).toContain('carlinacms_0013_contract_oracle');
    expect(preflight).toContain(
      "column_name = 'source_key' AND ordinal_position = 5 AND column_type = 'varchar(256)'"
    );
    expect(preflight).toContain(
      "column_name = 'source_revision' AND ordinal_position = 6"
    );
    expect(preflight).toContain('@booking_0013_check_count = 9');
    expect(preflight).not.toContain("column_type = 'varchar(191)'");
    expect(preflight).not.toContain('booking_0013_preflight_guard_ck');
    expect(preflight.match(/\bAS ok\b/g)).toHaveLength(1);

    expect(postflight).toContain(
      "snapshot_versionin(''booking-payment-schedule-v1'',''booking-payment-schedule-v2'')"
    );
    expect(postflight).toContain(
      'a194703fc8220cdb0b95f975d5be36e0949377be3f40edc9a45a3dfd4565a027'
    );
    expect(postflight).toContain('booking_0014_postflight_guard_ck');
    expect(postflight).toContain('carlinacms_0011_booking_column_oracle');
    expect(postflight).toContain('carlinacms_0013_contract_oracle');
    expect(postflight).toContain(
      'SELECT default_collation_name FROM information_schema.schemata'
    );
    expect(postflight).not.toContain('REGEXP_REPLACE');
    expect(postflight.match(/\bAS ok\b/g)).toHaveLength(1);

    expect(rollback).toContain('LOCK TABLES booking_payment_schedules WRITE;');
    expect(rollback).toContain(
      "snapshot_version = ''booking-payment-schedule-v2''"
    );
    expect(rollback).toContain('booking_0014_rollback_guard_ck');
    expect(rollback).toContain('PREPARE booking_0014_rollback_alter_stmt');
    expect(rollback).toContain("'DO 0'");
    expect(rollback.indexOf('UNLOCK TABLES;')).toBeLessThan(
      rollback.indexOf('booking_0014_rollback_guard_ck')
    );

    expect(postRollback).toContain(
      "snapshot_version=''booking-payment-schedule-v1''"
    );
    expect(postRollback).toContain('booking_0014_post_rollback_guard_ck');
    expect(postRollback).toContain('carlinacms_0013_contract_oracle');
    expect(postRollback.match(/\bAS ok\b/g)).toHaveLength(1);

    expectSourceContains(
      verifier,
      "const v14 = await migrationFiles('0014-payment-schedule-snapshot-v2');"
    );
    expectSourceContains(verifier, 'Booking 0014 exact v14 postflight');
    expectSourceContains(
      verifier,
      'Booking 0014 exact v14 adoption postflight'
    );
    expectSourceContains(verifier, 'Booking 0014 accepts a v2 schedule row');
    expectSourceContains(
      verifier,
      'Booking 0014 rejects an unsupported schedule snapshot version'
    );
    expectSourceContains(
      verifier,
      'Booking 0014 adoption rejects an extra snapshot version'
    );
    expectSourceContains(verifier, 'Booking 0014 guarded v2 rollback');
    expectSourceContains(verifier, 'capturePaymentScheduleState');
    expectSourceContains(verifier, 'Booking 0014 exact v13 post rollback');
    expectSourceContains(
      verifier,
      "'Booking 0014 adoption rejects a v1-only snapshot CHECK', 'booking_0011_postflight_guard_ck'"
    );
    expectSourceContains(
      verifier,
      "'Booking 0014 adoption rejects carried v13 source-key drift', 'booking_0013_postflight_guard_ck'"
    );
  });
});
