import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { getTableConfig, MySqlDialect } from 'drizzle-orm/mysql-core';
import { profileManifest } from '../helpers/profile-recipes';
import { describe, expect, it } from 'vitest';
import {
  bookingCancellationRequests,
  bookingReservationPolicies
} from '../../packages/modules/booking/src/server/db-schema';

const packageRoot = path.resolve('packages/modules/booking');
const migrationName = '0021-reservation-policy-retained-deposit';
const owner = '@carlinacms/module-booking';
const profiles = [
  'crm-booking',
  'crm-consent-booking',
  'crm-consent-booking-payments',
  'crm-consent-booking-payments-stripe-checkout'
];

const immutableHistoricalChecksums: Record<string, string> = {
  '@carlinacms/module-booking:0001':
    'de7ae6394a515736a0467dd08838eea2d04bdabeb2f0fa7f6ec24f8214ce5835',
  '@carlinacms/module-booking:0002':
    '1ce716caca424af6e48ba19ddb8a79da5bd47ec03135b807d65d7c3258f32bcf',
  '@carlinacms/module-booking:0003':
    'd1503d9da37a806cab73d95a6f7622cbf5157eb801422738cda0fdbbef743afd',
  '@carlinacms/module-booking:0004':
    'c5e61a9efd9df42985dfbf4b115473e5e5cb93c41f61a1113c355f01ee59309d',
  '@carlinacms/module-booking:0005':
    'dcd0852dd1c63296f1a369ce923bc0192156bad00d914c57ef13919d25001669',
  '@carlinacms/module-booking:0006':
    '5987ba34c64d2b345febd80781608858181e9fb689c61a9e9a7b2edb90dbbd77',
  '@carlinacms/module-booking:0007':
    'cbcd21b03c5000931d63b275b650261ae3a7f3ae9a189168305b478df1de252e',
  '@carlinacms/module-booking:0008':
    '065b6a071e00d6cf139367953a7c91a7878f9dd97305736c4a40af915376ac4e',
  '@carlinacms/module-booking:0009':
    'bcdfddb58929785209835e02c267990a84302b3b79be5313c93a63e356583723',
  '@carlinacms/module-booking:0010':
    '42867a8fbf0f5ab7134f312854816bd68851ecfa53a2ea8881b258a84f42baea',
  '@carlinacms/module-booking:0011':
    '8e26bf1a461161717c506ef1fa82c91311e4bd918a5da6d3023a1acdc81e3c8c',
  '@carlinacms/module-booking:0012':
    '64e7fa22c8d068d4296d8dbf0cd4a1d42106ae4480d3118cad198ac5b3a42c39',
  '@carlinacms/module-booking:0013':
    'f37823e4211d79a7f63c28aa23c52abadf62737def8b4f647c3bb8c0ecf91383',
  '@carlinacms/module-booking:0014':
    '7e21b3645c056a6a0c45746b7b23c53eff53077154eaf620c0dedb6deb8a00e3',
  '@carlinacms/module-booking:0015':
    '2a931544039f4b2f56a1f21ad71f4d6ee6f11746edc916a58e09d8d07ac0cf12',
  '@carlinacms/module-booking:0016':
    'de302e2a2721b4bbe9a9142dacbd24ce6443b85c0bfa6780494814db140ad09a',
  '@carlinacms/module-booking:0017':
    '6b04c0aeac59e2d14662dc981cee0e66dbbc8a7fec730d365c1fabaaa2717733',
  '@carlinacms/module-booking:0018':
    '0606e12b17c33b6307c3988199982b6dfad0424be170768ecbefd3f2a1bed16f',
  '@carlinacms/module-booking:0019':
    'b6c6fce73bf092008a60b9bc91ab9a1dcb0e207a43b623483a19e80965b8625f',
  '@carlinacms/module-booking:0020':
    'd5b14b56e976971dcbaf3fb435351542ae8fb9dd8063f6d02a723ab2d4755663'
};

async function readBooking(relativePath: string): Promise<string> {
  return readFile(path.join(packageRoot, relativePath), 'utf8');
}

function normalize(source: string): string {
  return source.replace(/\s+/gu, '').replaceAll('`', '');
}

describe('Booking retained-deposit and resolution migration v21', () => {
  it('registers one sequential migration without changing historical SQL or schema ownership', async () => {
    const [packageJson, corePackageJson, manifest] = await Promise.all([
      readBooking('package.json').then(JSON.parse),
      readFile(path.resolve('packages/cms-core/package.json'), 'utf8').then(
        JSON.parse
      ),
      readBooking('migrations/manifest.json').then(JSON.parse)
    ]);

    expect(packageJson.version).toBe(corePackageJson.version);
    expect(packageJson.carlinacms.schemaVersion).toBe(24);
    expect(manifest.owner).toBe(owner);
    expect(manifest.schemaVersion).toBe(24);
    expect(manifest.migrations.map((item: { id: string }) => item.id)).toEqual(
      Array.from(
        { length: 24 },
        (_, index) => `${owner}:${String(index + 1).padStart(4, '0')}`
      )
    );

    for (const migration of manifest.migrations.slice(0, 20)) {
      expect(migration.checksum).toBe(
        immutableHistoricalChecksums[migration.id]
      );
      const contents = await readBooking(migration.file);
      expect(createHash('sha256').update(contents).digest('hex')).toBe(
        immutableHistoricalChecksums[migration.id]
      );
    }

    const migration = manifest.migrations.find(
      (item: { id: string }) => item.id === `${owner}:0021`
    );
    expect(migration).toMatchObject({
      id: `${owner}:0021`,
      introducedIn: '0.7.0',
      file: `migrations/${migrationName}.sql`,
      dependsOn: [`${owner}:0020`],
      adoption: {
        coversPostflightOf: manifest.migrations
          .slice(0, 21)
          .map(({ id }: { id: string }) => id)
      }
    });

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
      await readBooking(`migrations/${migrationName}.postflight.sql`)
    ).toBe(
      await readBooking(`migrations/${migrationName}.adoption-postflight.sql`)
    );
  });

  it('keeps all declared Booking creation profiles on the full package chain', async () => {
    const manifest = JSON.parse(await readBooking('migrations/manifest.json'));
    const migrationIds = manifest.migrations.map(
      ({ id }: { id: string }) => id
    );
    for (const profile of profiles) {
      const feature = await profileManifest(profile);
      const booking = feature.schema.owners[owner];
      expect(booking.schemaVersion, profile).toBe(24);
      expect(booking.adoptedMigrations, profile).toEqual(migrationIds);
    }
  });

  it('keeps migration SQL and Drizzle declarations aligned on only the named additions', async () => {
    const [apply, preflight, postflight, rollback, postRollback] =
      await Promise.all(
        [
          `migrations/${migrationName}.sql`,
          `migrations/${migrationName}.preflight.sql`,
          `migrations/${migrationName}.postflight.sql`,
          `migrations/${migrationName}.rollback.sql`,
          `migrations/${migrationName}.post-rollback.sql`
        ].map(readBooking)
      );
    const [combinedRuntime, starterVerifier] = await Promise.all([
      readFile(
        path.resolve('scripts/verify-crm-booking-retention-runtime.ts'),
        'utf8'
      ),
      readFile(path.resolve('scripts/verify-crm-starter.mjs'), 'utf8')
    ]);
    const alters = [...apply.matchAll(/ALTER TABLE\s+([a-z_]+)/giu)].map(
      ([, table]) => table
    );
    expect(alters).toEqual([
      'booking_cancellation_requests',
      'booking_reservation_policies'
    ]);
    expect(normalize(apply)).toContain(
      normalize(
        'ADD COLUMN resolution JSON NULL AFTER financial_proof_hash, ADD CONSTRAINT booking_cancellation_requests_resolution_ck CHECK (resolution IS NULL OR (JSON_VALID(resolution) AND OCTET_LENGTH(CAST(resolution AS CHAR CHARACTER SET utf8mb4)) BETWEEN 1 AND 1024))'
      )
    );
    expect(normalize(apply)).toContain(
      normalize(
        "CHECK (snapshot_version IN (''booking-reservation-policy-v1'', ''booking-reservation-policy-v2'', ''booking-reservation-policy-v3''))"
      )
    );
    expect(apply).toContain('DROP CHECK');
    expect(apply).toContain('DROP CONSTRAINT');
    expect(apply).not.toMatch(/\b(?:INSERT INTO|UPDATE|DELETE FROM)\b/iu);

    expect(preflight).toContain('complete v20 Booking schema before');
    expect(preflight).toContain('booking-0021-preflight');
    expect(preflight).not.toContain(
      'booking_cancellation_requests_resolution_ck'
    );
    expect(postRollback).toContain(
      'complete v20 Booking schema after rollback'
    );
    expect(postRollback).toContain('booking-0021-post-rollback');
    expect(postRollback).not.toContain(
      'booking_cancellation_requests_resolution_ck'
    );
    const preflightBody = preflight
      .slice(
        '/* Verify the complete v20 Booking schema before applying 0021. */\n'
          .length
      )
      .replaceAll('0021_preflight', '0021_post_rollback')
      .replaceAll('0021-preflight', '0021-post-rollback');
    const postRollbackBody = postRollback.slice(
      '/* Verify the complete v20 Booking schema after rollback of 0021. */\n'
        .length
    );
    expect(preflightBody).toBe(postRollbackBody);

    expect(postflight).toContain(
      'complete v20 Booking schema after applying 0021'
    );
    expect(postflight).toContain(
      "column_name = 'resolution' AND ordinal_position = 21"
    );
    expect(postflight).toContain('booking_cancellation_requests_resolution_ck');
    expect(postflight).toContain('booking-reservation-policy-v3');
    expect(postflight).toContain('IF(@booking_0021_is_mariadb, 12, 11)');
    expect(postflight).toContain(
      "IF(@booking_0015_engine = 'mariadb-11.8', 12, 9)"
    );
    expect(postflight).toContain("('resolution', 'json_valid(resolution)')");

    // The combined runtime applies the whole Booking manifest, so it cannot
    // stop at an older schema the way a copied migration list did.
    expect(combinedRuntime).toMatch(
      /applyModuleMigrations\(\s*'packages\/modules\/booking',\s*'@carlinacms\/module-booking'\s*\)/u
    );
    expect(combinedRuntime).not.toContain(
      "'0021-reservation-policy-retained-deposit.sql'"
    );
    // A pinned file would miss what later migrations add.
    expect(starterVerifier).toContain(
      'migrations.at(-1).adoption.postflight.file'
    );

    expect(rollback).toContain(
      'LOCK TABLES booking_reservation_policies WRITE, booking_quotes READ, booking_cancellation_requests WRITE'
    );
    expect(rollback).toContain(
      "snapshot_version NOT IN ('booking-reservation-policy-v1', 'booking-reservation-policy-v2')"
    );
    expect(rollback).toContain(
      "JSON_EXTRACT(snapshot, '$.reservationPolicy.snapshotVersion')"
    );
    expect(rollback).toContain('WHERE resolution IS NOT NULL');
    expect(rollback).toContain("'DO 0'");
    expect(rollback).toContain('DROP COLUMN resolution');
    expect(rollback).toContain('booking_0021_rollback_guard_ck');
    expect(rollback).not.toMatch(/\b(?:UPDATE|DELETE FROM)\b/iu);
    expect(rollback.match(/\bINSERT INTO [A-Za-z0-9_]+/giu)).toEqual([
      'INSERT INTO booking_0021_rollback_guard'
    ]);
    expect(rollback.indexOf('LOCK TABLES')).toBeLessThan(
      rollback.indexOf('SET @booking_0021_rollback_safe')
    );
    expect(rollback.indexOf('SET @booking_0021_rollback_safe')).toBeLessThan(
      rollback.indexOf('UNLOCK TABLES')
    );

    const policy = getTableConfig(bookingReservationPolicies);
    const cancellation = getTableConfig(bookingCancellationRequests);
    const dialect = new MySqlDialect();
    const policyVersionCheck = policy.checks.find(
      ({ name }) => name === 'booking_reservation_policies_snapshot_version_ck'
    );
    const resolutionCheck = cancellation.checks.find(
      ({ name }) => name === 'booking_cancellation_requests_resolution_ck'
    );
    const resolutionColumn = cancellation.columns.find(
      ({ name }) => name === 'resolution'
    );
    expect(policyVersionCheck).toBeDefined();
    expect(
      normalize(dialect.sqlToQuery(policyVersionCheck!.value).sql).replaceAll(
        'booking_reservation_policies.',
        ''
      )
    ).toBe(
      normalize(
        "snapshot_version IN ('booking-reservation-policy-v1', 'booking-reservation-policy-v2', 'booking-reservation-policy-v3')"
      )
    );
    expect(resolutionColumn).toMatchObject({
      name: 'resolution',
      columnType: 'MySqlJson',
      notNull: false
    });
    expect(resolutionCheck).toBeDefined();
    expect(
      normalize(dialect.sqlToQuery(resolutionCheck!.value).sql).replaceAll(
        'booking_cancellation_requests.',
        ''
      )
    ).toBe(
      normalize(
        'resolution IS NULL OR (JSON_VALID(resolution) AND OCTET_LENGTH(CAST(resolution AS CHAR CHARACTER SET utf8mb4)) BETWEEN 1 AND 1024)'
      )
    );
  });
});
