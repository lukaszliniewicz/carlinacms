import { describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown>;

// One in-memory database with real commit and rollback: a transaction works
// on a copy of the committed tables and replaces them only when it succeeds.
const store = vi.hoisted(() => {
  let committed = new Map<unknown, Row[]>();
  let failNextReceipt = false;
  let receiptsTable: unknown;

  const copy = (tables: Map<unknown, Row[]>) =>
    new Map(
      [...tables].map(([table, rows]) => [
        table,
        rows.map((row) => ({ ...row }))
      ])
    );

  const handle = (tables: Map<unknown, Row[]>): Record<string, unknown> => {
    const rowsOf = (table: unknown) => {
      if (!tables.has(table)) tables.set(table, []);
      return tables.get(table)!;
    };
    const tx: Record<string, unknown> = {
      // Conditions are ignored: each test touches one record per table.
      select: () => {
        let table: unknown;
        const query = {
          from(value: unknown) {
            table = value;
            return query;
          },
          where: () => query,
          limit: () => query,
          for: () => query,
          then(
            resolve: (rows: Row[]) => unknown,
            reject?: (error: unknown) => unknown
          ) {
            return Promise.resolve(
              rowsOf(table).map((row) => ({ ...row }))
            ).then(resolve, reject);
          }
        };
        return query;
      },
      insert: (table: unknown) => ({
        async values(value: Row) {
          if (table === receiptsTable && failNextReceipt) {
            failNextReceipt = false;
            throw new Error('result storage failed');
          }
          rowsOf(table).push({ ...value });
        }
      }),
      delete: () => ({ where: async () => undefined }),
      execute: async () => [[{ acquired: 1 }]],
      // A nested transaction is a savepoint in the same tables.
      transaction: async (work: (inner: unknown) => Promise<unknown>) =>
        work(tx)
    };
    return tx;
  };

  return {
    database: {
      async transaction(work: (tx: unknown) => Promise<unknown>) {
        const staging = copy(committed);
        const result = await work(handle(staging));
        committed = staging;
        return result;
      }
    },
    rows(table: unknown): Row[] {
      return committed.get(table) ?? [];
    },
    reset() {
      committed = new Map();
    },
    failNextReceipt(table: unknown) {
      receiptsTable = table;
      failNextReceipt = true;
    }
  };
});

vi.mock('@carlinacms/sveltekit/server/db', () => ({ db: store.database }));
vi.mock('@carlinacms/core/application-context', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@carlinacms/core/application-context')
  >()),
  getConfiguredSiteDefinition: () => ({ id: 'idempotency-test' })
}));

import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import { runIdempotentOperation } from '@carlinacms/sveltekit/server/api/auth';
import {
  afterAmbientCommit,
  withAmbientTransaction
} from '@carlinacms/sveltekit/server/db/ambient-transaction';
import { apiIdempotencyKeys } from '@carlinacms/sveltekit/server/db/schema/core';
import type { ConsentDatabase } from '@carlinacms/module-consent/server/database';
import { consentDocuments } from '@carlinacms/module-consent/server/db-schema';
import { createConsentCatalogueRepository } from '@carlinacms/module-consent/server/catalogue-repository';
import type { ConsentCatalogueDocumentInput } from '@carlinacms/module-consent/server/contracts';

// Codes and kinds are branded once validated; these literals are valid.
const documentInput = (id: string, code: string) =>
  ({
    id,
    code,
    kind: code,
    enabled: true
  }) as unknown as ConsentCatalogueDocumentInput;

const credential = { id: 'credential-1' } as ApiCredential;
const actor = {
  userId: 'admin-user-1',
  ipAddress: '203.0.113.9',
  surface: 'mcp',
  credentialId: 'credential-1'
} as const;

describe('a module write inside the API idempotency envelope', () => {
  it('rolls back with the stored result, so a retry runs it again instead of conflicting', async () => {
    const repository = createConsentCatalogueRepository({
      database: store.database as unknown as ConsentDatabase
    });
    const perform = async () => {
      const written = await repository.writeDocument(
        documentInput('00000000-0000-4000-8000-000000000011', 'privacy-notice'),
        actor
      );
      return {
        status: written ? 200 : 409,
        body: { written: Boolean(written) }
      };
    };

    store.failNextReceipt(apiIdempotencyKeys);
    await expect(
      runIdempotentOperation(credential, 'consent-key-0001', 'create', perform)
    ).rejects.toThrow('result storage failed');
    // The document was written, then rolled back with the failed result.
    expect(store.rows(consentDocuments)).toHaveLength(0);
    expect(store.rows(apiIdempotencyKeys)).toHaveLength(0);

    const retried = await runIdempotentOperation(
      credential,
      'consent-key-0001',
      'create',
      perform
    );
    expect(retried).toMatchObject({ ok: true, status: 200, replayed: false });
    expect(store.rows(consentDocuments)).toHaveLength(1);
    expect(store.rows(apiIdempotencyKeys)).toHaveLength(1);

    const replayed = await runIdempotentOperation(
      credential,
      'consent-key-0001',
      'create',
      perform
    );
    expect(replayed).toMatchObject({ ok: true, status: 200, replayed: true });
    expect(store.rows(consentDocuments)).toHaveLength(1);
  });

  it('leaves a deadlock to the envelope instead of retrying inside it', async () => {
    const deadlock = Object.assign(new Error('Deadlock found'), {
      code: 'ER_LOCK_DEADLOCK',
      errno: 1213
    });
    const ambient = {
      transaction: vi.fn(async () => {
        throw deadlock;
      })
    };
    const root = { transaction: vi.fn() };
    const repository = createConsentCatalogueRepository({
      database: root as unknown as ConsentDatabase
    });

    await expect(
      withAmbientTransaction(ambient as never, () =>
        repository.writeDocument(
          documentInput('00000000-0000-4000-8000-000000000012', 'terms'),
          actor
        )
      )
    ).rejects.toBe(deadlock);
    // A deadlock aborts the whole envelope transaction, so the repository
    // neither retries the savepoint nor opens a transaction of its own.
    expect(ambient.transaction).toHaveBeenCalledTimes(1);
    expect(root.transaction).not.toHaveBeenCalled();
  });

  it('drops caches only after the envelope commits, and not on rollback', async () => {
    // The fake ignores conditions, so start from empty tables.
    store.reset();
    const invalidated: string[] = [];
    const perform = (label: string) => async () => {
      afterAmbientCommit(() => invalidated.push(label));
      // Nothing is invalidated while the write is still uncommitted.
      expect(invalidated).toEqual([]);
      return { status: 200, body: { ok: true } };
    };
    store.failNextReceipt(apiIdempotencyKeys);
    await expect(
      runIdempotentOperation(
        credential,
        'cache-key-0001',
        'save',
        perform('rolled back')
      )
    ).rejects.toThrow('result storage failed');
    expect(invalidated).toEqual([]);
    await runIdempotentOperation(
      credential,
      'cache-key-0002',
      'save',
      perform('committed')
    );
    expect(invalidated).toEqual(['committed']);

    // Outside an envelope the callback runs at once.
    afterAmbientCommit(() => invalidated.push('direct'));
    expect(invalidated).toEqual(['committed', 'direct']);
  });
});
