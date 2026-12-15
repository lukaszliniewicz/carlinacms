import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const calendarRoot = path.resolve('packages/modules/calendar');
const tables = [
  'calendar_connections',
  'calendar_sync_states',
  'calendar_events',
  'calendar_publications',
  'calendar_command_receipts',
  'calendar_transition_audits'
] as const;

async function readCalendar(relativePath: string) {
  return readFile(path.join(calendarRoot, relativePath), 'utf8');
}

describe('Calendar migration foundation', () => {
  it('preserves the immutable, byte-aligned schema-v1 migration', async () => {
    const packageManifest = JSON.parse(await readCalendar('package.json')) as {
      carlinacms: { schemaVersion: number; migrationManifest: string };
    };
    const migrationManifest = JSON.parse(
      await readCalendar('migrations/manifest.json')
    ) as {
      owner: string;
      schemaVersion: number;
      migrations: Array<Record<string, any>>;
    };
    expect(packageManifest.carlinacms).toMatchObject({
      schemaVersion: 2,
      migrationManifest: 'migrations/manifest.json'
    });
    expect(migrationManifest).toMatchObject({
      owner: '@carlinacms/module-calendar',
      schemaVersion: 2
    });
    expect(migrationManifest.migrations).toHaveLength(2);
    const migration = migrationManifest.migrations[0];
    expect(migration).toMatchObject({
      id: '@carlinacms/module-calendar:0001',
      introducedIn: '0.6.0',
      checksum:
        '1e333e91d9088978069912106ce571e743eaadf15988d2573f6ad81ca96ed5bb',
      file: 'migrations/0001-calendar-sync-foundation.sql',
      dependsOn: ['@carlinacms/sveltekit:0001'],
      adoption: {
        coversPostflightOf: ['@carlinacms/module-calendar:0001'],
        postflight: {
          file: 'migrations/0001-calendar-sync-foundation.adoption-postflight.sql'
        }
      }
    });
    for (const artifact of [
      { file: migration?.file, checksum: migration?.checksum },
      migration?.safety?.preflight,
      migration?.safety?.postflight,
      migration?.safety?.rollback,
      migration?.safety?.postRollback,
      migration?.adoption?.postflight
    ]) {
      const contents = await readCalendar(artifact.file);
      expect(createHash('sha256').update(contents).digest('hex')).toBe(
        artifact.checksum
      );
    }
    expect(await readCalendar(migration.adoption.postflight.file)).toBe(
      await readCalendar(migration.safety.postflight.file)
    );
  });

  it('keeps the Drizzle and SQL ownership surfaces aligned and private', async () => {
    const [apply, schema] = await Promise.all([
      readCalendar('migrations/0001-calendar-sync-foundation.sql'),
      readCalendar('src/server/db-schema.ts')
    ]);
    for (const table of tables) {
      expect(apply).toContain(`CREATE TABLE ${table}`);
      expect(schema).toMatch(new RegExp(`mysqlTable\\(\\s*'${table}'`));
    }
    expect(apply.match(/\bCREATE TABLE calendar_/g)).toHaveLength(6);
    expect(
      apply.match(/\bCONSTRAINT calendar_[a-z0-9_]+_ck CHECK/g)
    ).toHaveLength(47);
    expect(apply).toContain(
      'calendar_publications_times_ck CHECK (last_observed_at >= last_published_at)'
    );
    expect(apply).toContain('calendar_events_connection_fk FOREIGN KEY');
    expect(apply).toContain('calendar_publications_connection_fk FOREIGN KEY');
    expect(apply).toContain('calendar_sync_states_connection_fk FOREIGN KEY');
    expect(apply).not.toMatch(
      /\b(refresh_token|access_token|client_secret|guest_name|guest_email|raw_provider_id)\b/iu
    );
  });

  it('uses an exact dual-engine oracle and a locked no-op refusal rollback', async () => {
    const [preflight, postflight, rollback, postRollback] = await Promise.all([
      readCalendar('migrations/0001-calendar-sync-foundation.preflight.sql'),
      readCalendar('migrations/0001-calendar-sync-foundation.postflight.sql'),
      readCalendar('migrations/0001-calendar-sync-foundation.rollback.sql'),
      readCalendar('migrations/0001-calendar-sync-foundation.post-rollback.sql')
    ]);
    expect(preflight.match(/\bAS ok\b/g)).toHaveLength(1);
    expect(postflight.match(/\bAS ok\b/g)).toHaveLength(1);
    expect(postRollback.match(/\bAS ok\b/g)).toHaveLength(1);
    expect(postflight).toContain("@@version LIKE '11.8.%'");
    expect(postflight).toContain("@@version LIKE '8.4.%'");
    expect(postflight).toContain('@calendar_0001_namespace_table_count = 6');
    expect(postflight).toContain('@calendar_0001_column_count = 94');
    expect(postflight).toContain('@calendar_0001_index_row_count = 44');
    expect(postflight).toContain('@calendar_0001_foreign_key_count = 3');
    expect(postflight).toContain('@calendar_0001_check_count = 47');
    expect(postflight).toContain('@calendar_0001_enforced_check_count = 47');
    expect(postflight).toContain('SELECT default_collation_name');
    expect(postflight).toContain(
      "('calendar_events', 'provider_event_ciphertext')"
    );
    expect(postflight).toContain("THEN 'utf8mb4:utf8mb4_bin'");
    expect(postflight).toContain("THEN '<DEFAULT>'");
    expect(postflight).toContain('calendar_0001_postflight_guard_ck');
    expect(postflight).not.toContain('REGEXP_REPLACE');
    expect(postflight).not.toContain('normalized_clause LIKE');
    expect(rollback).toContain('LOCK TABLES');
    for (const table of tables) expect(rollback).toContain(`${table} WRITE`);
    expect(rollback.match(/'DO 0'/g)).toHaveLength(1);
    expect(rollback).toContain('PREPARE calendar_0001_rollback_drop_stmt');
    expect(rollback).toContain('UNLOCK TABLES;');
    expect(rollback.indexOf('calendar_0001_rollback_guard_ck')).toBeGreaterThan(
      rollback.indexOf('UNLOCK TABLES;')
    );
  });
});
