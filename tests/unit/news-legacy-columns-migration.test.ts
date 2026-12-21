import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  planPackageMigrations,
  type PackageMigrationManifest
} from '@carlinacms/core/migrations';

const packageRoot = path.resolve('packages/cms-sveltekit');
const migrationId = '@carlinacms/sveltekit:0010';
const migrationPrefix = '0010-drop-legacy-news-columns';

async function readPackage(relativePath: string) {
  return readFile(path.join(packageRoot, relativePath), 'utf8');
}

const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');

describe('SvelteKit 0010 legacy News column migration', () => {
  it('keeps manifest checksums aligned with the immutable artifacts', async () => {
    const manifest = JSON.parse(
      await readPackage('migrations/manifest.json')
    ) as PackageMigrationManifest;
    const migration = manifest.migrations.find(
      (item) => item.id === migrationId
    );
    if (!migration) throw new Error('SvelteKit 0010 is missing.');

    expect(manifest.schemaVersion).toBeGreaterThanOrEqual(11);
    expect(migration).toMatchObject({
      id: migrationId,
      file: `migrations/${migrationPrefix}.sql`,
      dependsOn: ['@carlinacms/sveltekit:0009'],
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
    expect(migration.description).toMatch(/news/iu);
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

  it('plans 0010 after the retained SvelteKit history including 0009', async () => {
    const manifest = JSON.parse(
      await readPackage('migrations/manifest.json')
    ) as PackageMigrationManifest;
    const applied = manifest.migrations.slice(0, 9).map((migration) => ({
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

  it('drops both columns, blocks only unrecorded non-default values, and restores them', async () => {
    const forward = await readPackage(`migrations/${migrationPrefix}.sql`);
    expect(forward).toMatch(/ALTER TABLE site_configuration/u);
    expect(forward).toMatch(/DROP COLUMN news_enabled/u);
    expect(forward).toMatch(/DROP COLUMN news_slug/u);

    const preflight = await readPackage(
      `migrations/${migrationPrefix}.preflight.sql`
    );
    expect(preflight).toMatch(/news\.id = site\.id/u);
    expect(preflight).toMatch(/@carlinacms\/module-news:0003/u);
    // A row added after the News migrations, such as the seed's site row,
    // has no News row and reads as the defaults, so only non-default values
    // block the drop.
    expect(preflight).toMatch(
      /NOT \(site\.news_enabled = 1 AND site\.news_slug = ''news''\)/u
    );
    expect(preflight).toMatch(/never reached news_configuration/u);
    expect(preflight).toMatch(
      /copy the row''s news_enabled and news_slug into news_configuration/u
    );
    // The legacy columns may legitimately differ from the row that readers
    // use because 0.13.0 stopped writing them, so the preflight must not
    // compare values with the News row.
    expect(preflight).not.toMatch(/news\.enabled = site\.news_enabled/u);
    expect(preflight).not.toMatch(/news\.slug = site\.news_slug/u);

    const postflight = await readPackage(
      `migrations/${migrationPrefix}.postflight.sql`
    );
    expect(postflight).toMatch(
      /column_name IN \('news_enabled', 'news_slug'\)/u
    );

    const rollback = await readPackage(
      `migrations/${migrationPrefix}.rollback.sql`
    );
    expect(rollback).toMatch(
      /ADD COLUMN news_enabled BOOLEAN NOT NULL DEFAULT TRUE/u
    );
    expect(rollback).toMatch(
      /ADD COLUMN news_slug VARCHAR\(180\) NOT NULL DEFAULT 'news'/u
    );
    expect(rollback).toMatch(/JOIN news_configuration AS news/u);
    expect(rollback).toMatch(/site\.news_enabled = news\.enabled/u);
    expect(rollback).toMatch(/site\.news_slug = news\.slug/u);

    const postRollback = await readPackage(
      `migrations/${migrationPrefix}.post-rollback.sql`
    );
    expect(postRollback).toMatch(/column_type = 'tinyint\(1\)'/u);
    expect(postRollback).toMatch(/column_type = 'varchar\(180\)'/u);
  });

  it('wires the schema-version bump into the reference and starter sites', async () => {
    for (const file of [
      'apps/reference-site/carlinacms.schema.json',
      'packages/cms-cli/template/site/carlinacms.schema.json'
    ]) {
      const schema = JSON.parse(await readFile(file, 'utf8'));
      const owner = schema.owners['@carlinacms/sveltekit'];
      expect(owner.schemaVersion, file).toBeGreaterThanOrEqual(11);
      expect(owner.adoptedMigrations, file).toContain(migrationId);
    }
    for (const file of [
      'apps/reference-site/package.json',
      'packages/cms-cli/template/site/package.json'
    ]) {
      const packageJson = JSON.parse(await readFile(file, 'utf8'));
      expect(
        packageJson.carlinacms.schema.owners['@carlinacms/sveltekit'],
        file
      ).toBeGreaterThanOrEqual(11);
    }
  });
});
