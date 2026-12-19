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
    lockBusy: false,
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
const admission = vi.hoisted(() => ({ busy: false }));
vi.mock(
  '@carlinacms/sveltekit/server/db/write-admission',
  async (importOriginal) => {
    const original =
      await importOriginal<
        typeof import('@carlinacms/sveltekit/server/db/write-admission')
      >();
    // The real admission control, except that a test can run its wait out at
    // once and receive the error a real timeout raises.
    const real = original.createWriteAdmission({ limit: 2 });
    return {
      ...original,
      createWriteAdmission: () => ({
        limit: real.limit,
        withSlot: (work: () => Promise<unknown>, signal?: AbortSignal) =>
          admission.busy
            ? Promise.reject(
                new original.WriteAdmissionTimeoutError(
                  original.API_WRITE_ADMISSION_WAIT_MS
                )
              )
            : real.withSlot(work, signal)
      })
    };
  }
);
vi.mock(
  '@carlinacms/sveltekit/server/db/named-lock',
  async (importOriginal) => {
    const original =
      await importOriginal<
        typeof import('@carlinacms/sveltekit/server/db/named-lock')
      >();
    return {
      ...original,
      // A named lock needs a pooled connection, which the in-memory database
      // does not have. Run the guarded work in its transaction instead, or fail
      // as a busy lock does when a test asks for it.
      withNamedLockTransaction: async (
        name: string,
        work: (tx: unknown) => Promise<unknown>
      ) => {
        if (store.lockBusy) throw new original.NamedLockTimeoutError(name);
        return store.database.transaction(work);
      }
    };
  }
);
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
import { NamedLockTimeoutError } from '@carlinacms/sveltekit/server/db/named-lock';
import { WriteAdmissionReentryError } from '@carlinacms/sveltekit/server/db/write-admission';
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

  it('answers idempotency_busy when the named lock stays busy', async () => {
    store.lockBusy = true;
    try {
      const perform = vi.fn(async () => ({
        status: 201,
        body: { performed: 1 }
      }));
      const result = await runIdempotentOperation(
        credential,
        'busy-key-0001',
        'create',
        perform
      );
      expect(perform).not.toHaveBeenCalled();
      expect(result).toMatchObject({
        ok: false,
        status: 503,
        code: 'idempotency_busy',
        message: 'The operation is already in progress. Retry shortly.'
      });
    } finally {
      store.lockBusy = false;
    }
  });

  it('answers busy, not idempotency_busy, when a lock inside the operation times out', async () => {
    // The in-memory database ignores conditions, so start without stored answers.
    store.reset();
    const perform = vi.fn(async () => {
      throw new NamedLockTimeoutError('carlinacms:redirects:guard');
    });
    const result = await runIdempotentOperation(
      credential,
      'nested-busy-key-0001',
      'create',
      perform
    );
    expect(result).toMatchObject({
      ok: false,
      status: 503,
      code: 'busy',
      message:
        'Another change holds a lock this operation needs. Nothing was saved. Retry shortly with the same idempotency key.'
    });
    expect(store.rows(apiIdempotencyKeys)).toHaveLength(0);
    // The admission slot went back with the rolled-back envelope: the next
    // request runs instead of waiting out its own admission.
    const next = await runIdempotentOperation(
      credential,
      'nested-busy-key-0002',
      'create',
      async () => ({ status: 201, body: { performed: 1 } })
    );
    expect(next).toMatchObject({ ok: true, status: 201, replayed: false });
  });

  it('answers busy when the admission wait runs out, and stores nothing', async () => {
    store.reset();
    admission.busy = true;
    try {
      const perform = vi.fn(async () => ({
        status: 201,
        body: { performed: 1 }
      }));
      const result = await runIdempotentOperation(
        credential,
        'admission-busy-0001',
        'create',
        perform
      );
      expect(perform).not.toHaveBeenCalled();
      expect(result).toMatchObject({
        ok: false,
        status: 503,
        code: 'busy',
        message:
          'The site is handling other changes. Nothing was saved. Retry shortly with the same idempotency key.'
      });
      expect(store.rows(apiIdempotencyKeys)).toHaveLength(0);
    } finally {
      admission.busy = false;
    }
  });

  it.each([
    ['an AbortError', new DOMException('The client went away.', 'AbortError')],
    ['null', null],
    ['NaN', Number.NaN]
  ])(
    'answers busy without running a request aborted before its slot with %s',
    async (_label, reason) => {
      store.reset();
      const controller = new AbortController();
      // A caller may pass any reason, and Node keeps it as `signal.reason`.
      // The envelope must recognise its own admission error, not the reason.
      controller.abort(reason);
      const perform = vi.fn(async () => ({
        status: 201,
        body: { performed: 1 }
      }));
      const result = await runIdempotentOperation(
        credential,
        'abandoned-0001',
        'create',
        perform,
        controller.signal
      );
      expect(perform).not.toHaveBeenCalled();
      expect(result).toMatchObject({ ok: false, status: 503, code: 'busy' });
      expect(store.rows(apiIdempotencyKeys)).toHaveLength(0);
    }
  );

  it.each([
    ['ER_CHECKREAD', 1020, 'Query failed'],
    ['ER_LOCK_WAIT_TIMEOUT', 1205, 'Query failed'],
    ['ER_LOCK_DEADLOCK', 1213, 'Query failed'],
    // A joining service's savepoint is lost when the server rolls the whole
    // transaction back, and drizzle's ROLLBACK TO SAVEPOINT then fails with
    // this in place of the deadlock or changed-record error.
    ['ER_SP_DOES_NOT_EXIST', 1305, 'Failed query: rollback to savepoint sp1']
  ])(
    'answers busy when a %s failure aborts the envelope, and stores nothing',
    async (code, errno, message) => {
      store.reset();
      const driverFailure = Object.assign(new Error(code), { code, errno });
      // Drizzle wraps the driver's error; the cause chain is classified.
      const wrapped = new Error(message, { cause: driverFailure });
      const result = await runIdempotentOperation(
        credential,
        `aborted-${errno}`,
        'create',
        async () => {
          throw wrapped;
        }
      );
      expect(result).toMatchObject({
        ok: false,
        status: 503,
        code: 'busy',
        message:
          'A concurrent change interrupted this operation. Retry shortly with the same idempotency key.'
      });
      expect(store.rows(apiIdempotencyKeys)).toHaveLength(0);
      // The slot went back with the failed envelope.
      const next = await runIdempotentOperation(
        credential,
        `after-aborted-${errno}`,
        'create',
        async () => ({ status: 201, body: { performed: 1 } })
      );
      expect(next).toMatchObject({ ok: true, status: 201 });
    }
  );

  it('refuses an envelope entered inside another one, and stores nothing', async () => {
    store.reset();
    const failure = await runIdempotentOperation(
      credential,
      'outer-envelope-0001',
      'create',
      async () => {
        const inner = await runIdempotentOperation(
          credential,
          'inner-envelope-0001',
          'create',
          async () => ({ status: 201, body: { performed: 1 } })
        );
        return { status: 200, body: inner };
      }
    ).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(WriteAdmissionReentryError);
    expect(store.rows(apiIdempotencyKeys)).toHaveLength(0);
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
