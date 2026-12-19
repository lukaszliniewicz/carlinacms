import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { createPool, type Pool, type RowDataPacket } from 'mysql2/promise';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi
} from 'vitest';

// `runIdempotentOperation` serialises equal requests with a named lock that is
// held until its transaction has committed or rolled back, and stores the
// answer in that same transaction as the operation's writes. A repeat that
// waits for the lock therefore reads the committed answer, and first-time
// requests with different keys must not deadlock one another.

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
const migrationsFolder = path.join(
  repositoryRoot,
  'apps/reference-site/drizzle'
);

function disposableDatabaseUrl(value: string | undefined): string {
  const refusal = new Error(
    'idempotent-operation.test requires MIGRATION_TEST_DATABASE_URL: a loopback mysql:// or mariadb:// URL with a username, naming a disposable test/verify database.'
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

// The engine's database singleton reads DATABASE_URL when it is first
// imported, so every engine import below is dynamic. Admission allows half
// the pool and the different-key test needs two envelopes at once, so pin
// four before `pool-size.ts` is first imported by `loadEngine`.
process.env.DATABASE_URL = testDatabaseUrl;
process.env.DB_POOL_SIZE = '4';

let pool: Pool;

async function loadEngine() {
  // Configures the application context that names the lock.
  await import('$lib/site/application');
  const [database, auth, ambient] = await Promise.all([
    import('@carlinacms/sveltekit/server/db'),
    import('@carlinacms/sveltekit/server/api/auth'),
    import('@carlinacms/sveltekit/server/db/ambient-transaction')
  ]);
  if (!database.db) throw new Error('The test database is not configured.');
  return {
    db: database.db,
    pool: database.pool,
    runIdempotentOperation: auth.runIdempotentOperation,
    ambientTransaction: ambient.ambientTransaction
  };
}

type Engine = Awaited<ReturnType<typeof loadEngine>>;
type Credential = Parameters<Engine['runIdempotentOperation']>[0];

const credential = { id: 'idempotency-test-credential' } as Credential;

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const sleep = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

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

async function receiptRows(idempotencyKey: string): Promise<number> {
  const [rows] = await pool.query<RowDataPacket[]>(
    'SELECT COUNT(*) AS total FROM api_idempotency_keys WHERE idempotency_key = ?',
    [idempotencyKey]
  );
  return Number(rows[0]?.total ?? 0);
}

/** Stores the answer a concurrent request with this key would have written. */
async function storeReceipt(input: {
  idempotencyKey: string;
  requestHash: string;
  statusCode: number;
  body: Record<string, unknown>;
}) {
  await pool.query(
    `INSERT INTO api_idempotency_keys
       (id, api_key_id, idempotency_key, request_hash, status_code, response, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 DAY))`,
    [
      randomUUID(),
      credential.id,
      input.idempotencyKey,
      input.requestHash,
      input.statusCode,
      JSON.stringify(input.body)
    ]
  );
}

describe('runIdempotentOperation', () => {
  let engine: Engine;

  beforeAll(async () => {
    pool = createPool({
      uri: testDatabaseUrl,
      connectionLimit: 2,
      timezone: 'Z'
    });
    const [tables] = await pool.query<RowDataPacket[]>(
      'SELECT COUNT(*) AS total FROM information_schema.tables WHERE table_schema = DATABASE()'
    );
    if (Number(tables[0]?.total ?? 0) !== 0) {
      throw new Error(
        'Refusing to migrate a schema that already has tables. Use a fresh, empty test/verify schema.'
      );
    }
    await migrate(drizzle({ client: pool }), { migrationsFolder });
    engine = await loadEngine();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await pool.query('TRUNCATE TABLE api_idempotency_keys');
  });

  afterAll(async () => {
    await pool.end();
    await engine.pool?.end();
  });

  it('performs one request once and replays its answer to a concurrent repeat', async () => {
    let performed = 0;
    const perform = async () => {
      performed += 1;
      await sleep(25);
      return { status: 201, body: { performed } };
    };
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        engine.runIdempotentOperation(
          credential,
          'repeat-after-commit',
          'POST\n/x\n{}',
          perform
        )
      )
    );
    expect(performed).toBe(1);
    for (const result of results) {
      expect(result).toMatchObject({
        ok: true,
        status: 201,
        body: { performed: 1 }
      });
    }
    expect(
      results.filter((result) => result.ok && result.replayed)
    ).toHaveLength(7);
  });

  it('holds a repeat back until the first request has committed', async () => {
    // The first request stalls inside perform, before its transaction can
    // commit. It still holds the lock, so the repeat can neither read nor
    // perform anything.
    const gate = deferred();
    const started = deferred();
    let performed = 0;
    const perform = async () => {
      performed += 1;
      started.resolve();
      await gate.promise;
      return { status: 200, body: { performed } };
    };
    const first = engine.runIdempotentOperation(
      credential,
      'repeat-before-commit',
      'POST\n/y\n{}',
      perform
    );
    await started.promise;
    const repeat = engine.runIdempotentOperation(
      credential,
      'repeat-before-commit',
      'POST\n/y\n{}',
      perform
    );
    const settled = vi.fn();
    void repeat.then(settled);
    try {
      // Long enough for the repeat to have settled if nothing held it back.
      await sleep(400);
      expect(settled).not.toHaveBeenCalled();
    } finally {
      // Let the first operation finish even when the assertion failed, so its
      // transaction cannot block the cleanup after this test.
      gate.resolve();
    }

    const [firstResult, repeatResult] = await Promise.all([first, repeat]);
    expect(performed).toBe(1);
    expect(firstResult).toMatchObject({ ok: true, replayed: false });
    expect(repeatResult).toMatchObject({
      ok: true,
      replayed: true,
      body: { performed: 1 }
    });
  });

  it('lets first-time requests with different keys overlap without deadlocking', async () => {
    // Both transactions read a missing row and then insert. A locking read
    // under repeatable read leaves each holding a gap lock that blocks the
    // other's insert, which deadlocks.
    const started = [deferred(), deferred()];
    const release = deferred();
    const run = (index: number) =>
      engine.runIdempotentOperation(
        credential,
        `different-key-${index}`,
        `POST\n/z\n${index}`,
        async () => {
          started[index].resolve();
          await release.promise;
          return { status: 201, body: { index } };
        }
      );
    const results = Promise.all([run(0), run(1)]);
    await Promise.all(started.map((gate) => gate.promise));
    await sleep(100);
    release.resolve();
    expect(await results).toMatchObject([
      { ok: true, status: 201, replayed: false },
      { ok: true, status: 201, replayed: false }
    ]);
  });

  // During a rolling deploy an old release takes the envelope's lock under
  // its raw name and this one under a database-scoped name, so two requests
  // with one key can both read no receipt and both run. The loser's receipt
  // insert then meets the winner's committed row as a duplicate key. The
  // envelope must roll its transaction back and answer from the stored
  // receipt, as the normal path would, rather than fail with a 500.
  async function loseTheReceiptInsert(input: {
    key: string;
    fingerprint: string;
    storedRequestHash: string;
  }) {
    const entered = deferred();
    const stored = deferred();
    let markerInserted = false;
    const perform = async () => {
      const transaction = engine.ambientTransaction();
      if (!transaction)
        throw new Error('The envelope opened no ambient transaction.');
      await transaction.execute(sql`
        INSERT INTO api_idempotency_keys
          (id, api_key_id, idempotency_key, request_hash, status_code, response, expires_at)
        VALUES (${randomUUID()}, ${credential.id}, ${`loser-marker-${input.key}`}, ${'0'.repeat(64)}, 200, ${JSON.stringify({ marker: true })}, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 DAY))
      `);
      markerInserted = true;
      entered.resolve();
      await stored.promise;
      return { status: 200, body: { performed: 2 } };
    };
    const pending = engine.runIdempotentOperation(
      credential,
      input.key,
      input.fingerprint,
      perform
    );
    await entered.promise;
    try {
      await storeReceipt({
        idempotencyKey: input.key,
        requestHash: input.storedRequestHash,
        statusCode: 201,
        body: { performed: 1 }
      });
    } finally {
      stored.resolve();
    }
    const result = await pending;
    expect(markerInserted).toBe(true);
    // The loser's write in the envelope's transaction is gone.
    await waitFor(
      async () => (await receiptRows(`loser-marker-${input.key}`)) === 0
    );
    return result;
  }

  it('replays a receipt another connection stored during the operation', async () => {
    const fingerprint = 'POST\n/duplicate\n{}';
    const result = await loseTheReceiptInsert({
      key: 'receipt-during-perform',
      fingerprint,
      storedRequestHash: createHash('sha256').update(fingerprint).digest('hex')
    });
    expect(result).toMatchObject({
      ok: true,
      status: 201,
      body: { performed: 1 },
      replayed: true
    });
    expect(await receiptRows('receipt-during-perform')).toBe(1);
  });

  it('answers the key-reuse conflict when the stored receipt has another request', async () => {
    const result = await loseTheReceiptInsert({
      key: 'receipt-during-perform-conflict',
      fingerprint: 'POST\n/duplicate\n{}',
      storedRequestHash: createHash('sha256')
        .update('POST\n/something-else\n{}')
        .digest('hex')
    });
    expect(result).toMatchObject({
      ok: false,
      status: 409,
      code: 'idempotency_conflict'
    });
    expect(await receiptRows('receipt-during-perform-conflict')).toBe(1);
  });
});
