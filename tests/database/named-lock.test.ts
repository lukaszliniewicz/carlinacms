import {
  createPool,
  type PoolConnection,
  type Pool,
  type RowDataPacket
} from 'mysql2/promise';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// A MariaDB/MySQL named lock belongs to a connection, not to a transaction.
// These tests hold withNamedLockTransaction to that: the lock is taken and
// released on the connection the transaction runs on, released only once the
// transaction has committed or rolled back, and never left on a pooled
// connection for its next user. A lock is never nested: another lock taken
// inside one runs on its own connection, and taking the same lock again on the
// same call chain is refused instead of waiting on itself.

function disposableDatabaseUrl(value: string | undefined): string {
  const refusal = new Error(
    'content:verify:database requires MIGRATION_TEST_DATABASE_URL: a loopback mysql:// or mariadb:// URL with a username, naming a disposable test/verify database.'
  );
  const configured = value?.trim();
  if (!configured) throw refusal;
  try {
    const target = new URL(configured);
    const host = target.hostname.replace(/^\[|\]$/gu, '');
    const databaseName = decodeURIComponent(
      target.pathname.replace(/^\/+/u, '')
    );
    if (
      ['mysql:', 'mariadb:'].includes(target.protocol) &&
      ['127.0.0.1', 'localhost', '::1'].includes(host) &&
      target.username !== '' &&
      /^[A-Za-z0-9_]+$/u.test(databaseName) &&
      /(^|[_-])(test|verify)([_-]|$)/iu.test(databaseName)
    )
      return configured;
  } catch {
    // Refuse an unparsable URL without echoing it: it carries the password.
  }
  throw refusal;
}

const testDatabaseUrl = disposableDatabaseUrl(
  process.env.MIGRATION_TEST_DATABASE_URL
);
// The engine's database singleton reads these when it is first imported.
process.env.DATABASE_URL = testDatabaseUrl;
process.env.DB_POOL_SIZE = '3';

type Lock = typeof import('@carlinacms/sveltekit/server/db/named-lock');

const name = 'carlinacms:test:named-lock';
let fixture: Pool;
let lock: Lock;
let admission: typeof import('@carlinacms/sveltekit/server/db/write-admission');
let enginePool: Pool | null;

async function rows<T>(query: string, values: unknown[] = []): Promise<T[]> {
  const [result] = await fixture.query<RowDataPacket[]>(query, values);
  return result as T[];
}

/** The holder of the lock: a connection id, or null when it is free. */
async function holder(lockName = name): Promise<number | null> {
  const [row] = await rows<{ holder: number | null }>(
    'SELECT IS_USED_LOCK(SHA2(CONCAT(DATABASE(), CHAR(0), ?), 256)) AS holder',
    [lockName]
  );
  return row!.holder === null ? null : Number(row!.holder);
}

/** Whether the lock is free, asked on a connection of its own. */
async function isFree(lockName: string): Promise<number> {
  const [row] = await rows<{ free: number }>(
    'SELECT IS_FREE_LOCK(SHA2(CONCAT(DATABASE(), CHAR(0), ?), 256)) AS free',
    [lockName]
  );
  return Number(row!.free);
}

async function connectionId(transaction: unknown): Promise<number> {
  const [[row]] = (await (
    transaction as { execute: (query: unknown) => Promise<unknown> }
  ).execute(sql`SELECT CONNECTION_ID() AS id`)) as [Array<{ id: number }>];
  return Number(row!.id);
}

const sleep = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function waitFor(
  check: () => Promise<boolean>,
  milliseconds = 5_000
): Promise<void> {
  const deadline = Date.now() + milliseconds;
  while (Date.now() < deadline) {
    if (await check()) return;
    await sleep(50);
  }
  throw new Error('The condition did not come true in time.');
}

let probeTableCreated = false;

beforeAll(async () => {
  fixture = createPool({ uri: testDatabaseUrl, connectionLimit: 2 });
  await fixture.query(
    'CREATE TABLE named_lock_probe (id INT AUTO_INCREMENT PRIMARY KEY, note VARCHAR(40) NOT NULL)'
  );
  probeTableCreated = true;
  lock = await import('@carlinacms/sveltekit/server/db/named-lock');
  admission = await import('@carlinacms/sveltekit/server/db/write-admission');
  const database = await import('@carlinacms/sveltekit/server/db');
  enginePool = database.pool;
});

afterAll(async () => {
  // Only a table this run created: vitest runs afterAll after a failed
  // beforeAll too.
  if (probeTableCreated) await fixture.query('DROP TABLE named_lock_probe');
  await Promise.all([fixture.end(), enginePool?.end()]);
});

describe('withNamedLockTransaction', () => {
  it('holds the lock on the connection the transaction runs on', async () => {
    let transactionConnection: number | undefined;
    let holderInside: number | null | undefined;
    await lock.withNamedLockTransaction(name, async (tx) => {
      transactionConnection = await connectionId(tx);
      holderInside = await holder();
    });
    expect(transactionConnection).toBeDefined();
    expect(holderInside).toBe(transactionConnection);
  });

  it('releases it after a commit and after a rollback', async () => {
    // The probe table is shared; start from empty whatever ran before.
    await fixture.query('DELETE FROM named_lock_probe');
    await lock.withNamedLockTransaction(name, async (tx) => {
      await tx.execute(
        sql`INSERT INTO named_lock_probe (note) VALUES ('kept')`
      );
    });
    expect(await holder()).toBeNull();

    await expect(
      lock.withNamedLockTransaction(name, async (tx) => {
        await tx.execute(
          sql`INSERT INTO named_lock_probe (note) VALUES ('discarded')`
        );
        throw new Error('The work failed.');
      })
    ).rejects.toThrow('The work failed.');
    // A failed transaction destroys its connection, so the lock goes when the
    // server sees the socket close, a moment later.
    await waitFor(async () => (await holder()) === null);
    const notes = await rows<{ note: string }>(
      'SELECT note FROM named_lock_probe ORDER BY id'
    );
    expect(notes.map((row) => row.note)).toEqual(['kept']);
  });

  it('lets the next holder in only after the first has committed', async () => {
    await fixture.query('DELETE FROM named_lock_probe');
    // The first holder signals from inside its transaction, so the second
    // starts only once the lock is certainly taken.
    const entered = deferred();
    let secondSaw: number | undefined;
    const first = lock.withNamedLockTransaction(name, async (tx) => {
      await tx.execute(
        sql`INSERT INTO named_lock_probe (note) VALUES ('first')`
      );
      entered.resolve();
      // Long enough for the second to be waiting for the lock.
      await sleep(600);
    });
    await entered.promise;
    const second = lock.withNamedLockTransaction(
      name,
      async (tx) => {
        const [[count]] = (await tx.execute(
          sql`SELECT COUNT(*) AS total FROM named_lock_probe`
        )) as unknown as [Array<{ total: number }>];
        secondSaw = Number(count!.total);
      },
      // A snapshot taken before the first commit would miss its row, so a
      // lock released early shows here.
      { config: { isolationLevel: 'repeatable read' } }
    );
    await Promise.all([first, second]);
    expect(secondSaw).toBe(1);
  });

  it('gives up after its timeout without leaking a connection or the lock', async () => {
    const entered = deferred();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const holding = lock.withNamedLockTransaction(name, () => {
      entered.resolve();
      return held;
    });
    await entered.promise;
    try {
      await expect(
        lock.withNamedLockTransaction(name, async () => undefined, {
          timeoutSeconds: 1
        })
      ).rejects.toBeInstanceOf(lock.NamedLockTimeoutError);
    } finally {
      // Release the first holder even when the assertion failed, so the test
      // cannot leave a lock behind.
      release();
      await holding;
    }
    expect(await holder()).toBeNull();
  });

  it('runs a different lock taken inside one on its own connection, inside an admitted write', async () => {
    const innerName = `${name}:inner`;
    let outerConnection: number | null | undefined;
    let innerConnection: number | undefined;
    let innerHolder: number | null | undefined;
    let innerFreeAfterReturn: number | undefined;
    let outerHolderAfterInner: number | null | undefined;
    // Only an admitted API envelope may hold one connection and ask for
    // another; the admission limit keeps one free for it.
    await admission.createWriteAdmission({ limit: 1 }).withSlot(() =>
      lock.withNamedLockTransaction(name, async () => {
        outerConnection = await holder();
        await lock.withNamedLockTransaction(innerName, async (tx) => {
          innerConnection = await connectionId(tx);
          innerHolder = await holder(innerName);
        });
        // Two independent calls: the inner lock is gone when its work returns.
        innerFreeAfterReturn = await isFree(innerName);
        outerHolderAfterInner = await holder();
      })
    );
    expect(innerConnection).toBeDefined();
    expect(innerConnection).not.toBe(outerConnection);
    expect(innerHolder).toBe(innerConnection);
    expect(innerFreeAfterReturn).toBe(1);
    expect(outerHolderAfterInner).toBe(outerConnection);
    expect(await isFree(innerName)).toBe(1);
  });

  it('allows one nested checkout at a time, and reuses it after each returns', async () => {
    const first = `${name}:inner-first`;
    const second = `${name}:inner-second`;
    await admission.createWriteAdmission({ limit: 1 }).withSlot(() =>
      lock.withNamedLockTransaction(name, async () => {
        await lock.withNamedLockTransaction(first, async () => undefined);
        await lock.withNamedLockTransaction(second, async () => undefined);
      })
    );
    expect(await isFree(first)).toBe(1);
    expect(await isFree(second)).toBe(1);
    expect(await holder()).toBeNull();
  });

  it('refuses concurrent sibling nested checkouts before the pool', async () => {
    const held = deferred();
    const sibling = `${name}:sibling`;
    let failure: unknown;
    await admission.createWriteAdmission({ limit: 1 }).withSlot(() =>
      lock.withNamedLockTransaction(name, async () => {
        const holding = lock.withNamedLockTransaction(
          `${name}:parallel-holder`,
          () => held.promise
        );
        // The first checkout claimed the allowance synchronously, before its
        // pool request, so the sibling is refused with no connection asked for.
        failure = await lock
          .withNamedLockTransaction(sibling, async () => undefined)
          .catch((error: unknown) => error);
        held.resolve();
        await holding;
      })
    );
    expect(failure).toBeInstanceOf(lock.NamedLockNestingError);
    expect(String(failure)).toContain(sibling);
    expect(await isFree(sibling)).toBe(1);
    expect(await holder()).toBeNull();
  });

  it('refuses a third nested lock while the second checkout is outstanding', async () => {
    const third = `${name}:third`;
    let failure: unknown;
    let afterSecond: number | undefined;
    await admission.createWriteAdmission({ limit: 1 }).withSlot(() =>
      lock.withNamedLockTransaction(name, async () => {
        await lock.withNamedLockTransaction(`${name}:second`, async () => {
          failure = await lock
            .withNamedLockTransaction(third, async () => undefined)
            .catch((error: unknown) => error);
        });
        afterSecond = await isFree(third);
      })
    );
    expect(failure).toBeInstanceOf(lock.NamedLockNestingError);
    expect(String(failure)).toContain(third);
    // The allowance came back with the second lock, so the name was free all
    // along and nothing waited on the pool.
    expect(afterSecond).toBe(1);
  });

  it('returns the nested checkout after an inner failure', async () => {
    const failing = `${name}:inner-failing`;
    const recovered = `${name}:inner-recovered`;
    let recoveredOk = false;
    await admission.createWriteAdmission({ limit: 1 }).withSlot(() =>
      lock.withNamedLockTransaction(name, async () => {
        await expect(
          lock.withNamedLockTransaction(failing, async () => {
            throw new Error('The inner work failed.');
          })
        ).rejects.toThrow('The inner work failed.');
        await lock.withNamedLockTransaction(recovered, async () => {
          recoveredOk = true;
        });
      })
    );
    expect(recoveredOk).toBe(true);
    expect(await isFree(recovered)).toBe(1);
    expect(await holder()).toBeNull();
  });

  it('refuses a different lock inside one outside an admitted write, without asking the pool', async () => {
    const innerName = `${name}:outside`;
    let failure: unknown;
    await lock.withNamedLockTransaction(name, async (tx) => {
      failure = await lock
        .withNamedLockTransaction(innerName, async () => undefined)
        .catch((error: unknown) => error);
      await tx.execute(sql`SELECT 1`);
    });
    expect(failure).toBeInstanceOf(lock.NamedLockNestingError);
    expect(String(failure)).toContain(innerName);
    expect(await isFree(innerName)).toBe(1);
    expect(await holder()).toBeNull();
  });

  it('refuses a lock its own call chain already holds, without waiting', async () => {
    const started = Date.now();
    let failure: unknown;
    await lock.withNamedLockTransaction(name, async (tx) => {
      failure = await lock
        .withNamedLockTransaction(name, async () => undefined)
        .catch((error: unknown) => error);
      // The refusal did not spoil the transaction that holds the lock.
      await tx.execute(sql`SELECT 1`);
    });
    expect(failure).toBeInstanceOf(lock.NamedLockReentryError);
    expect(String(failure)).toContain(name);
    // A wait would have ended in NamedLockTimeoutError half a minute later.
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(await holder()).toBeNull();
  });

  it('destroys the connection when its transaction fails', async () => {
    const failedName = `${name}:failed`;
    let failedConnection: number | undefined;
    await expect(
      lock.withNamedLockTransaction(failedName, async (tx) => {
        failedConnection = await connectionId(tx);
        await tx.execute(
          sql`INSERT INTO named_lock_probe (note) VALUES ('rolled back')`
        );
        throw new Error('The work failed.');
      })
    ).rejects.toThrow('The work failed.');
    expect(failedConnection).toBeDefined();
    // The lock goes when the destroyed session's socket closes.
    await waitFor(async () => (await isFree(failedName)) === 1);
    const notes = await rows<{ note: string }>(
      'SELECT note FROM named_lock_probe ORDER BY id'
    );
    expect(notes.map((row) => row.note)).not.toContain('rolled back');
    // The next transaction runs on another session: the failed one was
    // destroyed rather than returned to the pool.
    let nextConnection: number | undefined;
    await lock.withNamedLockTransaction(name, async (tx) => {
      nextConnection = await connectionId(tx);
    });
    expect(nextConnection).not.toBe(failedConnection);
    await waitFor(async () => {
      const [row] = await rows<{ total: number }>(
        'SELECT COUNT(*) AS total FROM information_schema.processlist WHERE id = ?',
        [failedConnection]
      );
      return Number(row!.total) === 0;
    });
  });

  it('treats a NULL lock answer as an error, not a timeout', async () => {
    const real = await enginePool!.getConnection();
    let destroyed = false;
    // GET_LOCK answers NULL when it errors (a killed session, say). The
    // driver's shape is stubbed; the connection underneath is real.
    const stub = {
      query: (statement: string | { sql: string }, values?: unknown[]) => {
        const text = typeof statement === 'string' ? statement : statement.sql;
        return text.includes('GET_LOCK')
          ? Promise.resolve([[{ acquired: null }], []])
          : real.query(statement as never, values);
      },
      release: () => real.release(),
      destroy: () => {
        destroyed = true;
        real.destroy();
      }
    } as unknown as PoolConnection;
    const spy = vi
      .spyOn(enginePool!, 'getConnection')
      .mockResolvedValueOnce(stub);
    let failure: unknown;
    try {
      failure = await lock
        .withNamedLockTransaction(`${name}:null`, async () => undefined)
        .catch((error: unknown) => error);
    } finally {
      spy.mockRestore();
    }
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(lock.NamedLockTimeoutError);
    expect(String(failure)).toContain(`${name}:null`);
    expect(destroyed).toBe(true);
  });

  it('reads the lock answers on a pool configured with rowsAsArray', async () => {
    // The default pool returns named columns; a pool configured with
    // `rowsAsArray` would answer `[1]` to both queries, and the helper would
    // misread the acquisition as an error and the release as no answer.
    const arrayPool = createPool({
      uri: testDatabaseUrl,
      connectionLimit: 1,
      rowsAsArray: true
    });
    const spy = vi
      .spyOn(enginePool!, 'getConnection')
      .mockImplementation(() => arrayPool.getConnection());
    const arrayName = `${name}:array-rows`;
    try {
      await expect(
        lock.withNamedLockTransaction(arrayName, async () => undefined)
      ).resolves.toBeUndefined();
      // Released, not left on the pooled connection by an unread answer.
      expect(await isFree(arrayName)).toBe(1);
    } finally {
      spy.mockRestore();
      await arrayPool.end();
    }
  });

  it('keeps a lock name from another database apart', async () => {
    // The old key hashed CONCAT(DATABASE(), name), so this database with
    // "ab" and the neighbouring database with "b" shared one server lock.
    const peerUrl = new URL(testDatabaseUrl);
    const base = decodeURIComponent(peerUrl.pathname.replace(/^\/+/u, ''));
    const peer = `${base}a`;
    // Never drop a database this test did not create: CREATE fails if the
    // name is taken, before anything is changed.
    await fixture.query(`CREATE DATABASE \`${peer}\``);
    const previousUrl = process.env.DATABASE_URL;
    // Set the pathname rather than replacing the first matching substring: a
    // credential containing "/test" must not be rewritten, and every query
    // option must survive.
    peerUrl.pathname = `/${peer}`;
    process.env.DATABASE_URL = peerUrl.href;
    try {
      vi.resetModules();
      const peerLock =
        await import('@carlinacms/sveltekit/server/db/named-lock');
      const peerDatabase = await import('@carlinacms/sveltekit/server/db');
      const peerPool = peerDatabase.pool;
      if (!peerPool) throw new Error('The peer database is not configured.');
      // Both pools would otherwise use the original schema, and the lock
      // checks would compare two names within one database.
      const peerConnection = await peerPool.getConnection();
      try {
        const [peerRows] = await peerConnection.query<RowDataPacket[]>(
          'SELECT DATABASE() AS name'
        );
        expect(peerRows[0]?.name).toBe(peer);
      } finally {
        peerConnection.release();
      }
      const entered = deferred();
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const holding = peerLock.withNamedLockTransaction('b', () => {
        entered.resolve();
        return held;
      });
      try {
        await entered.promise;
        // Under the old key this would collide with the peer's "b" and time
        // out; the pair is encoded unambiguously, so it is free.
        await expect(
          lock.withNamedLockTransaction('ab', async () => undefined, {
            timeoutSeconds: 2
          })
        ).resolves.toBeUndefined();
      } finally {
        release();
        await holding;
        await peerDatabase.pool?.end();
      }
    } finally {
      process.env.DATABASE_URL = previousUrl;
      vi.resetModules();
      await fixture.query(`DROP DATABASE \`${peer}\``);
    }
  });

  it('leaves no lock on any pooled connection after many uses', async () => {
    // More calls than connections: each reuses a pooled connection.
    for (let call = 0; call < 8; call += 1)
      await lock.withNamedLockTransaction(name, async () => undefined);
    expect(await holder()).toBeNull();
    // Every pooled connection can take the lock at once-free, so none carries it.
    const taken = await Promise.all(
      [0, 1, 2].map(() =>
        lock.withNamedLockTransaction(name, async () => 'ok', {
          timeoutSeconds: 5
        })
      )
    );
    expect(taken).toEqual(['ok', 'ok', 'ok']);
  });
});
