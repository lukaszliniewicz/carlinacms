import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve('packages/modules/calendar');

async function read(relative: string) {
  return readFile(path.join(root, relative), 'utf8');
}

describe('Calendar publication range migration', () => {
  it('checksums every v2 artifact and retains the exact v1 identity', async () => {
    const manifest = JSON.parse(await read('migrations/manifest.json')) as {
      schemaVersion: number;
      migrations: Array<Record<string, any>>;
    };
    expect(manifest.schemaVersion).toBe(2);
    expect(manifest.migrations.map((item) => item.id)).toEqual([
      '@carlinacms/module-calendar:0001',
      '@carlinacms/module-calendar:0002'
    ]);
    expect(manifest.migrations[0].checksum).toBe(
      '1e333e91d9088978069912106ce571e743eaadf15988d2573f6ad81ca96ed5bb'
    );
    const migration = manifest.migrations[1];
    expect(migration).toMatchObject({
      introducedIn: '0.6.0',
      dependsOn: ['@carlinacms/module-calendar:0001'],
      adoption: {
        coversPostflightOf: [
          '@carlinacms/module-calendar:0001',
          '@carlinacms/module-calendar:0002'
        ]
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
      const contents = await read(artifact.file);
      expect(createHash('sha256').update(contents).digest('hex')).toBe(
        artifact.checksum
      );
    }
    expect(await read(migration.adoption.postflight.file)).toBe(
      await read(migration.safety.postflight.file)
    );
  });

  it('uses full successor and predecessor namespace oracles with one aggregate result', async () => {
    const [preflight, postflight, adoption, rollback, postRollback, apply] =
      await Promise.all([
        read('migrations/0002-publication-range-evidence.preflight.sql'),
        read('migrations/0002-publication-range-evidence.postflight.sql'),
        read(
          'migrations/0002-publication-range-evidence.adoption-postflight.sql'
        ),
        read('migrations/0002-publication-range-evidence.rollback.sql'),
        read('migrations/0002-publication-range-evidence.post-rollback.sql'),
        read('migrations/0002-publication-range-evidence.sql')
      ]);
    expect(preflight.match(/\bAS ok\b/g)).toHaveLength(1);
    expect(postflight.match(/\bAS ok\b/g)).toHaveLength(1);
    expect(postRollback.match(/\bAS ok\b/g)).toHaveLength(1);
    expect(preflight).toContain('@calendar_0002_column_count = 94');
    expect(preflight).toContain('@calendar_0002_check_count = 47');
    expect(postflight).toContain('@calendar_0002_column_count = 96');
    expect(postflight).toContain('@calendar_0002_check_count = 48');
    expect(postflight).toContain('@calendar_0002_enforced_check_count = 48');
    expect(postflight).toContain("('calendar_publications', 19,");
    expect(postflight).toContain(
      'ac3c9095c939e5f627098388069ceea71fcfb2dea590009d79ac1ef962108638'
    );
    expect(postflight).toContain(
      '8804585b75fced7bd55889f01bb8b2d46e25ad75ce2b01c4dc273af957892eb4'
    );
    expect(postflight).toContain(
      'c35c5604066f9f6cc73cb294430a80f0d45745b0d62b0d83ada04e586e583bbc'
    );
    expect(postflight).toContain('@calendar_0002_match_count = 6');
    expect(adoption).toBe(postflight);
    expect(postRollback).toContain('@calendar_0002_column_count = 94');
    expect(postRollback).toContain('@calendar_0002_check_count = 47');
    expect(apply).toContain('ADD COLUMN start_date DATE NULL');
    expect(apply).toContain('ADD COLUMN end_date DATE NULL');
    expect(apply).toContain('calendar_publications_dates_ck CHECK');
    expect(rollback).toContain('LOCK TABLES calendar_publications WRITE;');
    expect(rollback).toContain(
      'WHERE start_date IS NOT NULL OR end_date IS NOT NULL'
    );
    expect(rollback).toContain("'DO 0'");
    expect(rollback.indexOf('UNLOCK TABLES;')).toBeLessThan(
      rollback.indexOf('calendar_0002_rollback_guard_ck')
    );
  });
});
