import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const packageRoot = path.resolve('packages/modules/booking');
const migrationRoot = path.join(packageRoot, 'migrations');
const schemaAwareMigrationNames = [
  '0001-booking-resource-foundation',
  '0002-booking-pricing-foundation',
  '0003-booking-immutable-quotes',
  '0004-booking-holds-and-reservations',
  '0006-trusted-reservation-intake',
  '0007-booking-privacy-retention',
  '0008-public-reservation-completion',
  '0009-communication-dispatch-schema',
  '0010-public-reservation-resume-flows'
] as const;
type PriorArtifact = 'preflight' | 'postRollback';
const schemaAwarePriorArtifacts: ReadonlyArray<{
  migrationName: string;
  fileSuffix: 'preflight' | 'post-rollback';
  manifestKey: PriorArtifact;
}> = [
  {
    migrationName: '0003-booking-immutable-quotes',
    fileSuffix: 'post-rollback',
    manifestKey: 'postRollback'
  },
  {
    migrationName: '0004-booking-holds-and-reservations',
    fileSuffix: 'post-rollback',
    manifestKey: 'postRollback'
  },
  {
    migrationName: '0007-booking-privacy-retention',
    fileSuffix: 'preflight',
    manifestKey: 'preflight'
  },
  {
    migrationName: '0007-booking-privacy-retention',
    fileSuffix: 'post-rollback',
    manifestKey: 'postRollback'
  },
  {
    migrationName: '0008-public-reservation-completion',
    fileSuffix: 'preflight',
    manifestKey: 'preflight'
  },
  {
    migrationName: '0008-public-reservation-completion',
    fileSuffix: 'post-rollback',
    manifestKey: 'postRollback'
  },
  {
    migrationName: '0009-communication-dispatch-schema',
    fileSuffix: 'preflight',
    manifestKey: 'preflight'
  },
  {
    migrationName: '0009-communication-dispatch-schema',
    fileSuffix: 'post-rollback',
    manifestKey: 'postRollback'
  },
  {
    migrationName: '0010-public-reservation-resume-flows',
    fileSuffix: 'preflight',
    manifestKey: 'preflight'
  },
  {
    migrationName: '0010-public-reservation-resume-flows',
    fileSuffix: 'post-rollback',
    manifestKey: 'postRollback'
  }
];

type JsonSnapshotArtifact = {
  migrationName: string;
  fileSuffix:
    'postflight' | 'adoption-postflight' | 'preflight' | 'post-rollback';
  jsonColumns: readonly string[];
};
const quoteSnapshotColumns = ['booking_quotes.snapshot'] as const;
const v6SnapshotColumns = [
  'booking_quotes.snapshot',
  'booking_reservation_policies.snapshot',
  'booking_reservation_intakes.snapshot',
  'booking_reservation_guest_snapshots.snapshot',
  'booking_reservation_legal_receipt_snapshots.snapshot'
] as const;
const v12CollationOracleArtifacts = [
  ['0012-public-payment-resume-flows', 'preflight'],
  ['0012-public-payment-resume-flows', 'postflight'],
  ['0012-public-payment-resume-flows', 'adoption-postflight'],
  ['0012-public-payment-resume-flows', 'post-rollback']
] as const;
const jsonSnapshotArtifacts: ReadonlyArray<JsonSnapshotArtifact> = [
  ...(
    [
      ['0003-booking-immutable-quotes', 'postflight'],
      ['0003-booking-immutable-quotes', 'adoption-postflight'],
      ['0004-booking-holds-and-reservations', 'postflight'],
      ['0004-booking-holds-and-reservations', 'adoption-postflight'],
      ['0004-booking-holds-and-reservations', 'post-rollback']
    ] as ReadonlyArray<readonly [string, JsonSnapshotArtifact['fileSuffix']]>
  ).map(([migrationName, fileSuffix]) => ({
    migrationName,
    fileSuffix,
    jsonColumns: quoteSnapshotColumns
  })),
  ...(
    [
      ['0006-trusted-reservation-intake', 'postflight'],
      ['0006-trusted-reservation-intake', 'adoption-postflight'],
      ['0007-booking-privacy-retention', 'postflight'],
      ['0007-booking-privacy-retention', 'adoption-postflight'],
      ['0007-booking-privacy-retention', 'preflight'],
      ['0007-booking-privacy-retention', 'post-rollback'],
      ['0008-public-reservation-completion', 'postflight'],
      ['0008-public-reservation-completion', 'adoption-postflight'],
      ['0008-public-reservation-completion', 'preflight'],
      ['0008-public-reservation-completion', 'post-rollback'],
      ['0009-communication-dispatch-schema', 'postflight'],
      ['0009-communication-dispatch-schema', 'adoption-postflight'],
      ['0009-communication-dispatch-schema', 'preflight'],
      ['0009-communication-dispatch-schema', 'post-rollback'],
      ['0010-public-reservation-resume-flows', 'postflight'],
      ['0010-public-reservation-resume-flows', 'adoption-postflight'],
      ['0010-public-reservation-resume-flows', 'preflight'],
      ['0010-public-reservation-resume-flows', 'post-rollback']
    ] as ReadonlyArray<readonly [string, JsonSnapshotArtifact['fileSuffix']]>
  ).map(([migrationName, fileSuffix]) => ({
    migrationName,
    fileSuffix,
    jsonColumns: v6SnapshotColumns
  }))
];

function expectSchemaDefaultAwareColumnFingerprint(sql: string) {
  expect(sql).toContain(
    'SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE()'
  );
  expect(sql).toContain(
    "WHEN LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin'"
  );
  expect(sql).toContain("WHEN LOWER(character_set_name) = 'utf8mb4'");
  expect(sql).toContain("AND LOWER(collation_name) = 'utf8mb4_bin'");
  expect(sql).toContain('LOWER(collation_name) = LOWER((SELECT');
  expect(sql).not.toContain("WHEN RIGHT(LOWER(collation_name), 4) = '_bin'");
}

function expectMariaDbJsonSnapshotAllowlist(
  sql: string,
  jsonColumns: readonly string[]
) {
  const explicitBranch = sql.match(
    /WHEN LOWER\(character_set_name\) = 'utf8mb4'[\s\S]*?THEN 'utf8mb4:utf8mb4_bin'/
  );
  expect(explicitBranch).not.toBeNull();
  for (const jsonColumn of jsonColumns) {
    const separator = jsonColumn.indexOf('.');
    const tableName = jsonColumn.slice(0, separator);
    const columnName = jsonColumn.slice(separator + 1);
    expect(explicitBranch?.[0]).toContain(`('${tableName}', '${columnName}')`);
  }
}

function expectV12SchemaDefaultAwareOracle(sql: string) {
  expect(sql).toContain(
    'SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE()'
  );
  expect(sql).not.toContain(
    'RIGHT(CONVERT(LOWER(COALESCE(CONVERT(c.collation_name USING ascii)'
  );
  expect(sql).toContain(
    "WHEN c.collation_name IS NULL THEN _ascii'<DEFAULT>' COLLATE ascii_bin"
  );
  expect(sql).toContain(
    "CONVERT(LOWER(c.character_set_name) USING ascii) COLLATE ascii_bin = _ascii'utf8mb4' COLLATE ascii_bin"
  );
  expect(sql).toContain("THEN _ascii'ascii:ascii_bin' COLLATE ascii_bin");
  expect(sql).toContain(
    "CONVERT(LOWER(c.data_type) USING ascii) COLLATE ascii_bin = _ascii'json' COLLATE ascii_bin"
  );
  expect(sql).toContain(
    "CONVERT(LOWER(c.data_type) USING ascii) COLLATE ascii_bin = _ascii'longtext' COLLATE ascii_bin"
  );
  expect(sql).toContain(
    "CONVERT(c.table_name USING ascii) COLLATE ascii_bin = _ascii'booking_payment_schedules' COLLATE ascii_bin"
  );
  expect(sql).toContain(
    "CONVERT(c.column_name USING ascii) COLLATE ascii_bin = _ascii'snapshot' COLLATE ascii_bin"
  );
  expect(sql).toContain(
    "AND @booking_0011_is_mariadb = 1 THEN _ascii'<DEFAULT>' COLLATE ascii_bin"
  );
}

describe('Booking migration collation oracles', () => {
  it('normalizes inherited schema-default binary collations while retaining explicit binary contracts', async () => {
    for (const migrationName of schemaAwareMigrationNames) {
      const postflight = await readFile(
        path.join(migrationRoot, `${migrationName}.postflight.sql`),
        'utf8'
      );
      expectSchemaDefaultAwareColumnFingerprint(postflight);
    }

    for (const { migrationName, fileSuffix } of schemaAwarePriorArtifacts) {
      const priorArtifact = await readFile(
        path.join(migrationRoot, `${migrationName}.${fileSuffix}.sql`),
        'utf8'
      );
      expectSchemaDefaultAwareColumnFingerprint(priorArtifact);
    }

    for (const {
      migrationName,
      fileSuffix,
      jsonColumns
    } of jsonSnapshotArtifacts) {
      const artifact = await readFile(
        path.join(migrationRoot, `${migrationName}.${fileSuffix}.sql`),
        'utf8'
      );
      expectMariaDbJsonSnapshotAllowlist(artifact, jsonColumns);
    }

    for (const [, fileSuffix] of v12CollationOracleArtifacts) {
      const artifact = await readFile(
        path.join(
          migrationRoot,
          `0012-public-payment-resume-flows.${fileSuffix}.sql`
        ),
        'utf8'
      );
      expectV12SchemaDefaultAwareOracle(artifact);
    }
  });

  it('keeps each adoption oracle byte-identical and checksummed in the immutable manifest', async () => {
    const manifest = JSON.parse(
      await readFile(path.join(migrationRoot, 'manifest.json'), 'utf8')
    ) as {
      migrations: Array<{
        id: string;
        safety?: {
          preflight?: { file: string; checksum: string };
          postflight?: { file: string; checksum: string };
          postRollback?: { file: string; checksum: string };
        };
        adoption?: { postflight?: { file: string; checksum: string } };
      }>;
    };

    for (const migrationName of schemaAwareMigrationNames) {
      const migrationId = `@carlinacms/module-booking:${migrationName.slice(0, 4)}`;
      const migration = manifest.migrations.find(
        (item) => item.id === migrationId
      );
      expect(migration, migrationId).toBeDefined();
      if (!migration?.safety?.postflight || !migration.adoption?.postflight) {
        throw new Error(`Incomplete postflight metadata for ${migrationId}`);
      }

      const postflight = await readFile(
        path.join(packageRoot, migration.safety.postflight.file),
        'utf8'
      );
      const adoption = await readFile(
        path.join(packageRoot, migration.adoption.postflight.file),
        'utf8'
      );
      expect(adoption).toBe(postflight);
      expect(createHash('sha256').update(postflight).digest('hex')).toBe(
        migration.safety.postflight.checksum
      );
      expect(createHash('sha256').update(adoption).digest('hex')).toBe(
        migration.adoption.postflight.checksum
      );
    }

    for (const { migrationName, manifestKey } of schemaAwarePriorArtifacts) {
      const migrationId = `@carlinacms/module-booking:${migrationName.slice(0, 4)}`;
      const migration = manifest.migrations.find(
        (item) => item.id === migrationId
      );
      expect(migration, migrationId).toBeDefined();
      const artifact = migration?.safety?.[manifestKey];
      expect(artifact, `${migrationId} ${manifestKey}`).toBeDefined();
      if (!artifact) {
        throw new Error(`Missing ${manifestKey} metadata for ${migrationId}`);
      }

      const sql = await readFile(path.join(packageRoot, artifact.file), 'utf8');
      expect(createHash('sha256').update(sql).digest('hex')).toBe(
        artifact.checksum
      );
    }

    const v12Migration = manifest.migrations.find(
      (item) => item.id === '@carlinacms/module-booking:0012'
    );
    expect(v12Migration, '@carlinacms/module-booking:0012').toBeDefined();
    if (
      !v12Migration?.safety?.preflight ||
      !v12Migration.safety.postflight ||
      !v12Migration.safety.postRollback ||
      !v12Migration.adoption?.postflight
    ) {
      throw new Error('Incomplete v12 collation-oracle metadata');
    }

    const v12Preflight = await readFile(
      path.join(packageRoot, v12Migration.safety.preflight.file),
      'utf8'
    );
    const v12Postflight = await readFile(
      path.join(packageRoot, v12Migration.safety.postflight.file),
      'utf8'
    );
    const v12Adoption = await readFile(
      path.join(packageRoot, v12Migration.adoption.postflight.file),
      'utf8'
    );
    const v12PostRollback = await readFile(
      path.join(packageRoot, v12Migration.safety.postRollback.file),
      'utf8'
    );
    expect(v12Adoption).toBe(v12Postflight);
    expect(createHash('sha256').update(v12Preflight).digest('hex')).toBe(
      v12Migration.safety.preflight.checksum
    );
    expect(createHash('sha256').update(v12Postflight).digest('hex')).toBe(
      v12Migration.safety.postflight.checksum
    );
    expect(createHash('sha256').update(v12Adoption).digest('hex')).toBe(
      v12Migration.adoption.postflight.checksum
    );
    expect(createHash('sha256').update(v12PostRollback).digest('hex')).toBe(
      v12Migration.safety.postRollback.checksum
    );
  });
});
