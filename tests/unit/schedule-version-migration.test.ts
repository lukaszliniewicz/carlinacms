import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  planPackageMigrations,
  type PackageMigrationManifest
} from '@carlinacms/core/migrations';

const packageRoot = path.resolve('packages/cms-sveltekit');
const migrationId = '@carlinacms/sveltekit:0009';
const migrationPrefix = '0009-schedule-version-and-worker-heartbeats';

async function readPackage(relativePath: string) {
  return readFile(path.join(packageRoot, relativePath), 'utf8');
}

const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');

describe('SvelteKit 0009 schedule version and worker heartbeats migration', () => {
  it('keeps manifest checksums aligned with the immutable artifacts', async () => {
    const packageJson = JSON.parse(await readPackage('package.json'));
    const manifest = JSON.parse(
      await readPackage('migrations/manifest.json')
    ) as PackageMigrationManifest;
    const migration = manifest.migrations.find(
      (item) => item.id === migrationId
    );

    expect(manifest.schemaVersion).toBe(packageJson.carlinacms.schemaVersion);
    expect(migration).toMatchObject({
      id: migrationId,
      introducedIn: '0.9.0',
      file: `migrations/${migrationPrefix}.sql`,
      dependsOn: ['@carlinacms/sveltekit:0008'],
      safety: {
        backup: {
          required: true,
          maxAgeHours: 24,
          restoreVerificationRequired: true
        },
        preflight: {
          file: `migrations/${migrationPrefix}.preflight.sql`
        },
        postflight: {
          file: `migrations/${migrationPrefix}.postflight.sql`
        },
        rollback: {
          file: `migrations/${migrationPrefix}.rollback.sql`
        },
        postRollback: {
          file: `migrations/${migrationPrefix}.post-rollback.sql`
        }
      }
    });
    if (!migration) throw new Error('SvelteKit 0009 is missing.');

    expect(migration.description).toMatch(/schedule/iu);
    expect(migration.description).toMatch(/heartbeat/iu);
    expect(migration.adoption).toBeUndefined();

    for (const artifact of [
      { file: migration.file, checksum: migration.checksum },
      migration.safety.preflight,
      migration.safety.postflight,
      migration.safety.rollback,
      migration.safety.postRollback
    ]) {
      expect(sha256(await readPackage(artifact.file)), artifact.file).toBe(
        artifact.checksum
      );
    }
  });

  it('plans 0009 after the retained SvelteKit history including 0008', async () => {
    const manifest = JSON.parse(
      await readPackage('migrations/manifest.json')
    ) as PackageMigrationManifest;
    const applied = manifest.migrations.slice(0, 8).map((migration) => ({
      id: migration.id,
      owner: manifest.owner,
      packageVersion: migration.introducedIn,
      checksum: migration.checksum
    }));

    expect(
      planPackageMigrations([manifest], applied)
        .map((item) => item.id)
        .slice(0, 1)
    ).toEqual([migrationId]);
  });

  it('contains the exact forward, backfill-free DDL and unguarded rollback', async () => {
    const forward = await readPackage(`migrations/${migrationPrefix}.sql`);
    expect(forward).toMatch(/ALTER TABLE page_publication_schedules/u);
    expect(forward).toMatch(/ADD COLUMN version INT NOT NULL DEFAULT 0/u);
    expect(forward).toMatch(
      /ADD COLUMN review_acknowledged BOOLEAN NOT NULL DEFAULT TRUE/u
    );
    expect(forward).toMatch(/CREATE TABLE worker_heartbeats/u);
    expect(forward).toMatch(/queue varchar\(40\) NOT NULL/u);
    expect(forward).toMatch(/worker_id varchar\(80\) NOT NULL/u);
    expect(forward).toMatch(/runtime varchar\(16\) NOT NULL/u);
    expect(forward).toMatch(/seen_at datetime NOT NULL/u);
    expect(forward).toMatch(/PRIMARY KEY \(queue\)/u);
    expect(forward).toMatch(/ENGINE=InnoDB/u);

    const rollback = await readPackage(
      `migrations/${migrationPrefix}.rollback.sql`
    );
    expect(rollback).toMatch(/DROP TABLE IF EXISTS worker_heartbeats/u);
    expect(rollback).toMatch(/DROP COLUMN version/u);
    expect(rollback).toMatch(/DROP COLUMN review_acknowledged/u);
    expect(rollback).toMatch(
      /no data-preservation guard|without a data-preservation guard/iu
    );
  });

  it('wires the schema-version bump into the reference and starter sites', async () => {
    for (const file of [
      'apps/reference-site/carlinacms.schema.json',
      'packages/cms-cli/template/site/carlinacms.schema.json'
    ]) {
      const schema = JSON.parse(await readFile(file, 'utf8'));
      const owner = schema.owners['@carlinacms/sveltekit'];
      expect(owner.schemaVersion, file).toBeGreaterThanOrEqual(10);
      expect(owner.adoptedMigrations, file).toEqual(
        expect.arrayContaining(
          Array.from(
            { length: 9 },
            (_, index) =>
              `@carlinacms/sveltekit:${String(index + 1).padStart(4, '0')}`
          )
        )
      );
    }
    for (const file of [
      'apps/reference-site/package.json',
      'packages/cms-cli/template/site/package.json'
    ]) {
      const packageJson = JSON.parse(await readFile(file, 'utf8'));
      expect(
        packageJson.carlinacms.schema.owners['@carlinacms/sveltekit'],
        file
      ).toBeGreaterThanOrEqual(10);
    }
  });
});
