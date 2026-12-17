import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  planPackageMigrations,
  type PackageMigrationManifest
} from '@carlinacms/core/migrations';

const packageRoot = path.resolve('packages/cms-sveltekit');

async function readPackage(relativePath: string) {
  return readFile(path.join(packageRoot, relativePath), 'utf8');
}

const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');

describe('SvelteKit 0008 collections migration', () => {
  it('keeps manifest checksums aligned with the immutable artifacts', async () => {
    const packageJson = JSON.parse(await readPackage('package.json'));
    const manifest = JSON.parse(
      await readPackage('migrations/manifest.json')
    ) as PackageMigrationManifest;
    const migration = manifest.migrations.find(
      (item) => item.id === '@carlinacms/sveltekit:0008'
    );

    expect(manifest.schemaVersion).toBeGreaterThanOrEqual(9);
    expect(packageJson.carlinacms.schemaVersion).toBe(manifest.schemaVersion);
    expect(migration).toMatchObject({
      id: '@carlinacms/sveltekit:0008',
      introducedIn: '0.8.2',
      file: 'migrations/0008-collections.sql',
      dependsOn: ['@carlinacms/sveltekit:0007'],
      safety: {
        backup: {
          required: true,
          maxAgeHours: 24,
          restoreVerificationRequired: true
        },
        preflight: {
          file: 'migrations/0008-collections.preflight.sql'
        },
        postflight: {
          file: 'migrations/0008-collections.postflight.sql'
        },
        rollback: {
          file: 'migrations/0008-collections.rollback.sql'
        },
        postRollback: {
          file: 'migrations/0008-collections.post-rollback.sql'
        }
      }
    });
    if (!migration) throw new Error('SvelteKit 0008 is missing.');

    expect(migration.description).toMatch(/collection/iu);
    // 0007's aggregate covers SvelteKit 0001-0007; the planner leaves 0008 as
    // an ordinary postflight during whole-history site adoption.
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

  it('plans 0008 after the retained SvelteKit history', async () => {
    const manifest = JSON.parse(
      await readPackage('migrations/manifest.json')
    ) as PackageMigrationManifest;
    const applied = manifest.migrations.slice(0, 7).map((migration) => ({
      id: migration.id,
      owner: manifest.owner,
      packageVersion: migration.introducedIn,
      checksum: migration.checksum
    }));

    expect(
      planPackageMigrations([manifest], applied)
        .map((item) => item.id)
        .slice(0, 1)
    ).toEqual(['@carlinacms/sveltekit:0008']);
  });

  it('wires the schema-version bump into the reference and starter sites', async () => {
    for (const file of [
      'apps/reference-site/carlinacms.schema.json',
      'packages/cms-cli/template/site/carlinacms.schema.json'
    ]) {
      const schema = JSON.parse(await readFile(file, 'utf8'));
      const owner = schema.owners['@carlinacms/sveltekit'];
      expect(owner.schemaVersion, file).toBeGreaterThanOrEqual(9);
      expect(owner.adoptedMigrations, file).toEqual(
        expect.arrayContaining(
          Array.from(
            { length: 8 },
            (_, index) =>
              `@carlinacms/sveltekit:${String(index + 1).padStart(4, '0')}`
          )
        )
      );
      expect(owner.adoptedMigrations, file).toContain(
        '@carlinacms/sveltekit:0008'
      );
    }
  });
});
