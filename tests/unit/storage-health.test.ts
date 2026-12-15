import type { SQL } from 'drizzle-orm';
import { MySqlDialect, mysqlTable, varchar } from 'drizzle-orm/mysql-core';
import { describe, expect, it, vi } from 'vitest';
import {
  createStorageHealthRuntime,
  type StorageHealthRuntimeOptions
} from '@carlinacms/sveltekit/server/storage-health';

const firstTable = mysqlTable('probe_first', {
  id: varchar('id', { length: 36 }).primaryKey()
});
const secondTable = mysqlTable('probe_second', {
  id: varchar('id', { length: 36 }).primaryKey()
});
const probeTables = Object.freeze([firstTable, secondTable]);

const expectedProbes = [
  'select 1 from `probe_first` limit 1',
  'select 1 from `probe_second` limit 1'
];

function stubExecute(
  implementation: (query: SQL) => Promise<unknown> = async () => undefined
) {
  return vi.fn<(query: SQL) => Promise<unknown>>(implementation);
}

function probeSql(query: SQL): string {
  return new MySqlDialect().sqlToQuery(query).sql;
}

function probesOf(execute: ReturnType<typeof stubExecute>): string[] {
  return execute.mock.calls.map(([query]) => probeSql(query));
}

function options(
  overrides: Partial<StorageHealthRuntimeOptions> = {}
): StorageHealthRuntimeOptions {
  return {
    moduleId: 'probe-storage',
    id: 'probe.health.storage',
    label: 'Probe',
    database: () => ({ execute: stubExecute() }),
    tables: probeTables,
    ...overrides
  };
}

type StorageHealthRuntime = ReturnType<typeof createStorageHealthRuntime>;

async function readHealth(runtime: StorageHealthRuntime) {
  const health = runtime.health;
  if (!health) throw new Error('the runtime has no health contribution');
  return health();
}

describe('storage health runtime creation', () => {
  const emptyText: readonly (readonly [
    string,
    Partial<StorageHealthRuntimeOptions>
  ])[] = [
    ['moduleId', { moduleId: '' }],
    ['id', { id: '' }],
    ['label', { label: '' }]
  ];

  it.each(emptyText)('rejects an empty %s', (field, override) => {
    expect(() => createStorageHealthRuntime(options(override))).toThrow(
      new TypeError(
        `Storage health runtime ${field} must be a non-empty string.`
      )
    );
  });

  it('rejects a non-string module id', () => {
    // A JavaScript caller can pass anything; the runtime refuses it at creation.
    const moduleId: string = 7 as unknown as string;
    expect(() => createStorageHealthRuntime(options({ moduleId }))).toThrow(
      new TypeError(
        'Storage health runtime moduleId must be a non-empty string.'
      )
    );
  });

  it('rejects an empty or missing table list', () => {
    expect(() =>
      createStorageHealthRuntime(options({ tables: Object.freeze([]) }))
    ).toThrow(
      new TypeError('Storage health runtime tables must be a non-empty array.')
    );
    // A JavaScript caller can omit the list entirely.
    const tables: readonly [] = undefined as unknown as readonly [];
    expect(() => createStorageHealthRuntime(options({ tables }))).toThrow(
      new TypeError('Storage health runtime tables must be a non-empty array.')
    );
  });

  it('keeps the module id and the contribution id it reports', async () => {
    const runtime = createStorageHealthRuntime(options());
    expect(runtime.moduleId).toBe('probe-storage');
    expect(Object.isFrozen(runtime)).toBe(true);
    const contributions = await readHealth(runtime);
    expect(contributions.map((contribution) => contribution.id)).toEqual([
      'probe.health.storage'
    ]);
  });
});

describe('storage health probes', () => {
  it('probes every table once, in order, and reports ok', async () => {
    const execute = stubExecute();
    const runtime = createStorageHealthRuntime(
      options({ database: () => ({ execute }) })
    );

    await expect(readHealth(runtime)).resolves.toEqual([
      {
        id: 'probe.health.storage',
        status: 'ok',
        summary: 'Probe storage is available.'
      }
    ]);
    expect(probesOf(execute)).toEqual(expectedProbes);
  });

  it('copies the table list, so a later push changes nothing', async () => {
    const execute = stubExecute();
    const tables = [firstTable, secondTable];
    const runtime = createStorageHealthRuntime(
      options({ database: () => ({ execute }), tables })
    );
    tables.push(firstTable);

    await readHealth(runtime);
    expect(probesOf(execute)).toEqual(expectedProbes);
  });

  it('reports error without details or error text when the database factory throws', async () => {
    const runtime = createStorageHealthRuntime(
      options({
        database: () => {
          throw new Error('connection refused by the probe host');
        }
      })
    );

    const contributions = await readHealth(runtime);
    expect(contributions).toEqual([
      {
        id: 'probe.health.storage',
        status: 'error',
        summary: 'Probe storage is unavailable.'
      }
    ]);
    expect(contributions[0]).not.toHaveProperty('details');
    expect(JSON.stringify(contributions)).not.toContain('connection refused');
  });

  it('stops at the first rejected probe', async () => {
    const execute = stubExecute(async () => {
      throw new Error('table probe failed');
    });
    const runtime = createStorageHealthRuntime(
      options({ database: () => ({ execute }) })
    );

    const contributions = await readHealth(runtime);
    expect(contributions).toEqual([
      {
        id: 'probe.health.storage',
        status: 'error',
        summary: 'Probe storage is unavailable.'
      }
    ]);
    expect(contributions[0]).not.toHaveProperty('details');
    expect(probesOf(execute)).toEqual(expectedProbes.slice(0, 1));
    expect(JSON.stringify(contributions)).not.toContain('table probe failed');
  });

  it('stops at a rejected middle probe and never reaches the last table', async () => {
    const execute = stubExecute(async (query) => {
      if (probeSql(query) === expectedProbes[0]) return undefined;
      throw new Error('second table is missing');
    });
    const runtime = createStorageHealthRuntime(
      options({ database: () => ({ execute }) })
    );

    const contributions = await readHealth(runtime);
    expect(contributions[0]?.status).toBe('error');
    expect(probesOf(execute)).toEqual(expectedProbes.slice(0, 2));
    expect(JSON.stringify(contributions)).not.toContain('second table');
  });

  it('freezes the array and every contribution it returns', async () => {
    const runtime = createStorageHealthRuntime(
      options({ database: () => ({ execute: stubExecute() }) })
    );

    const contributions = await readHealth(runtime);
    expect(Object.isFrozen(contributions)).toBe(true);
    expect(Object.isFrozen(contributions[0])).toBe(true);
  });
});
