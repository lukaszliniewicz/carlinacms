import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { profileManifest } from '../helpers/profile-recipes';
import { describe, expect, it } from 'vitest';
import { normalizePolicyTableDefinitionForComparison } from '../../scripts/booking-policy-ddl-comparator.mjs';

const packageRoot = path.resolve('packages/modules/booking');
const migrationName = '0020-reservation-policy-security-deposit';

async function readBooking(relativePath: string): Promise<string> {
  return readFile(path.join(packageRoot, relativePath), 'utf8');
}

function normalize(source: string): string {
  return source.replace(/\s+/gu, '');
}

describe('Booking reservation-policy security-deposit migration v20', () => {
  it('normalizes only ASCII string introducers outside the removed version CHECK', () => {
    const definition = (lifecycle: string, column = 'VARCHAR(32)') =>
      `CREATE TABLE booking_reservation_policies (\n  label ${column} NOT NULL,\n  CONSTRAINT booking_reservation_policies_lifecycle_ck CHECK (state IN (${lifecycle})),\n  CONSTRAINT booking_reservation_policies_snapshot_version_ck CHECK (snapshot_version = 'booking-reservation-policy-v1')\n) ENGINE=InnoDB`;
    const compare = (source: string) =>
      normalizePolicyTableDefinitionForComparison(source);

    expect(compare(definition("_utf8mb4'draft'"))).toBe(
      compare(definition("_ascii'draft'"))
    );
    expect(compare(definition("_utf8mb4'draft'"))).toContain(
      "state IN (_ascii'draft')"
    );
    expect(compare(definition("_utf8mb4'draft'"))).not.toBe(
      compare(definition("_ascii'active'"))
    );
    expect(compare(definition("_utf8mb4'é'"))).not.toBe(
      compare(definition("_ascii'é'"))
    );
    expect(compare(definition("_utf8mb4'draft'", 'VARCHAR(32)'))).not.toBe(
      compare(definition("_ascii'draft'", 'VARCHAR(33)'))
    );
    expect(compare(definition("_utf8mb4'draft''state'"))).toBe(
      compare(definition("_ascii'draft''state'"))
    );
    expect(compare(definition(String.raw`_utf8mb4'draft\'state'`))).toBe(
      compare(definition(String.raw`_ascii'draft\'state'`))
    );
    expect(compare(definition("_utf8mb4'draft' /* _utf8mb4'draft' */"))).toBe(
      compare(definition("_ascii'draft' /* _utf8mb4'draft' */"))
    );
    expect(
      compare(definition("_utf8mb4'draft' /* _utf8mb4'draft' */"))
    ).toContain("/* _utf8mb4'draft' */");
  });

  it('publishes the immutable v20 migration and checksums all six artifacts', async () => {
    const [packageJson, manifest] = await Promise.all([
      readBooking('package.json').then(JSON.parse),
      readBooking('migrations/manifest.json').then(JSON.parse)
    ]);
    expect(packageJson.carlinacms.schemaVersion).toBe(23);
    expect(manifest.schemaVersion).toBe(23);
    expect(manifest.migrations.map((item: { id: string }) => item.id)).toEqual(
      Array.from(
        { length: 23 },
        (_, index) =>
          `@carlinacms/module-booking:${String(index + 1).padStart(4, '0')}`
      )
    );

    const migration = manifest.migrations.find(
      (item: { id: string }) => item.id === '@carlinacms/module-booking:0020'
    );
    expect(migration).toMatchObject({
      id: '@carlinacms/module-booking:0020',
      introducedIn: '0.6.0',
      file: `migrations/${migrationName}.sql`,
      dependsOn: ['@carlinacms/module-booking:0019'],
      adoption: {
        coversPostflightOf: Array.from(
          { length: 20 },
          (_, index) =>
            `@carlinacms/module-booking:${String(index + 1).padStart(4, '0')}`
        )
      }
    });
    expect(migration.description).toContain('security deposits');

    const artifacts = [
      { file: migration.file, checksum: migration.checksum },
      migration.safety.preflight,
      migration.safety.postflight,
      migration.safety.rollback,
      migration.safety.postRollback,
      migration.adoption.postflight
    ];
    for (const artifact of artifacts) {
      const contents = await readBooking(artifact.file);
      expect(createHash('sha256').update(contents).digest('hex')).toBe(
        artifact.checksum
      );
    }
    expect(
      await readBooking(
        'migrations/0020-reservation-policy-security-deposit.postflight.sql'
      )
    ).toBe(
      await readBooking(
        'migrations/0020-reservation-policy-security-deposit.adoption-postflight.sql'
      )
    );
  });

  it('changes only the named policy version CHECK and proves exact v1 or v1/v2 catalog shape', async () => {
    const [apply, preflight, postflight, postRollback, adoption] =
      await Promise.all([
        readBooking(`migrations/${migrationName}.sql`),
        readBooking(`migrations/${migrationName}.preflight.sql`),
        readBooking(`migrations/${migrationName}.postflight.sql`),
        readBooking(`migrations/${migrationName}.post-rollback.sql`),
        readBooking(`migrations/${migrationName}.adoption-postflight.sql`)
      ]);
    expect(apply.match(/ALTER TABLE/gu)).toHaveLength(1);
    expect(apply).toContain('booking_reservation_policies_snapshot_version_ck');
    expect(apply).toContain('DROP CHECK');
    expect(apply).toContain('DROP CONSTRAINT');
    expect(apply).toContain(
      "CHECK (snapshot_version IN (''booking-reservation-policy-v1'', ''booking-reservation-policy-v2''))"
    );
    expect(apply).not.toMatch(
      /\b(?:CREATE TABLE|DROP TABLE|ADD COLUMN|INSERT INTO|UPDATE|DELETE FROM)\b/iu
    );

    expect(preflight).toContain(
      "snapshot_version=''booking-reservation-policy-v1''' COLLATE ascii_bin"
    );
    expect(preflight).toContain('booking-0020-preflight');
    expect(postRollback).toContain(
      "snapshot_version=''booking-reservation-policy-v1''' COLLATE ascii_bin"
    );
    expect(postRollback).toContain('booking-0020-post-rollback');
    const explicitPolicyCheckNames = [
      'booking_reservation_policies_label_nonblank_ck',
      'booking_reservation_policies_lifecycle_ck',
      'booking_reservation_policies_lock_ck',
      'booking_reservation_policies_policy_version_ck',
      'booking_reservation_policies_snapshot_hash_ck',
      'booking_reservation_policies_snapshot_json_ck',
      'booking_reservation_policies_snapshot_size_ck',
      'booking_reservation_policies_snapshot_version_ck',
      'booking_reservation_policies_state_ck',
      'booking_reservation_policies_timestamp_domain_ck',
      'booking_reservation_policies_timestamp_order_ck'
    ];
    const policyOracles = [preflight, postflight, adoption, postRollback];
    for (const oracle of policyOracles) {
      const names = oracle.match(
        /AND @booking_0020_policy_check_names = CONCAT\(\s*'([^']+)'/u
      )?.[1];
      expect(names?.split('|')).toEqual(explicitPolicyCheckNames);
      expect(normalize(oracle)).toContain('IF(@booking_0020_is_mariadb,12,11)');
      expect(oracle).toContain(
        "actual.table_name USING ascii) COLLATE ascii_bin = _ascii''booking_reservation_policies''"
      );
      expect(oracle).toContain(
        "actual.constraint_name USING ascii) COLLATE ascii_bin = _ascii''snapshot''"
      );
      expect(oracle).toContain(
        "_ascii''json_valid(snapshot)'' COLLATE ascii_bin"
      );
      expect(oracle).toContain('COUNT(*) = 0');
      expect(oracle).toContain(
        'booking_reservation_policies_snapshot_version_ck'
      );
    }

    for (const oracle of [postflight, adoption]) {
      expect(normalize(oracle)).toContain(
        "snapshot_versionin''booking-reservation-policy-v1'',''booking-reservation-policy-v2''"
      );
      expect(oracle).toContain('COUNT(*) FROM information_schema.columns');
      expect(oracle).toContain(
        'booking_reservation_policies_resource_evidence_unique'
      );
      expect(oracle).toContain(
        'booking_reservation_policies_active_resource_fk'
      );
    }
  });

  it('keeps rollback under both history-root locks and fails closed without rewriting history', async () => {
    const rollback = await readBooking(
      `migrations/${migrationName}.rollback.sql`
    );
    expect(rollback).toContain(
      'LOCK TABLES booking_reservation_policies WRITE, booking_quotes READ'
    );
    expect(rollback).toContain(
      "snapshot_version <> 'booking-reservation-policy-v1'"
    );
    expect(rollback).toContain(
      "JSON_EXTRACT(snapshot, '$.reservationPolicy.snapshotVersion')"
    );
    expect(rollback).toContain("'booking-reservation-policy-v2'");
    expect(rollback).toContain("'DO 0'");
    expect(rollback).toContain('booking_0020_rollback_guard_ck');
    expect(rollback).toContain('UNLOCK TABLES');
    expect(rollback).not.toMatch(
      /\b(?:UPDATE|DELETE FROM|DROP TABLE|ADD COLUMN)\b/iu
    );
    expect(rollback.match(/\bINSERT INTO [A-Za-z0-9_]+/giu)).toEqual([
      'INSERT INTO booking_0020_rollback_guard'
    ]);
    expect(
      rollback.indexOf('LOCK TABLES') <
        rollback.indexOf('SET @booking_0020_rollback_safe') &&
        rollback.indexOf('SET @booking_0020_rollback_safe') <
          rollback.indexOf('PREPARE booking_0020_rollback_stmt') &&
        rollback.indexOf('PREPARE booking_0020_rollback_stmt') <
          rollback.indexOf('UNLOCK TABLES')
    ).toBe(true);
  });

  it('adopts the full v20 chain in every directly declared Booking creation profile', async () => {
    for (const profile of [
      'crm-booking',
      'crm-consent-booking',
      'crm-consent-booking-payments',
      'crm-consent-booking-payments-stripe-checkout'
    ]) {
      const feature = await profileManifest(profile);
      const booking = feature.schema.owners['@carlinacms/module-booking'];
      expect(booking.schemaVersion).toBe(23);
      expect(booking.adoptedMigrations).toHaveLength(23);
      expect(booking.adoptedMigrations.at(-1)).toBe(
        '@carlinacms/module-booking:0023'
      );
    }
  });
});
