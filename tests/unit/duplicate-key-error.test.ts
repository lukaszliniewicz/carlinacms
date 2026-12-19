import { DrizzleQueryError } from 'drizzle-orm/errors';
import { describe, expect, it, vi } from 'vitest';
import { isDuplicateKeyError } from '@carlinacms/sveltekit/server/db/errors';

// The mysql2 error that a duplicate unique key raises, in the shape the driver
// gives it: an Error carrying `code`, `errno`, `sqlState` and `sqlMessage`.
function mysqlDuplicateEntry(): Error {
  return Object.assign(
    new Error("Duplicate entry 'x' for key 'redirects.from_path'"),
    {
      code: 'ER_DUP_ENTRY',
      errno: 1062,
      sqlState: '23000',
      sqlMessage: "Duplicate entry 'x' for key 'redirects.from_path'"
    }
  );
}

function mysqlDeadlock(): Error {
  return Object.assign(new Error('Deadlock found'), {
    code: 'ER_LOCK_DEADLOCK',
    errno: 1213,
    sqlState: '40001'
  });
}

describe('isDuplicateKeyError', () => {
  it('recognises a mysql2 duplicate entry wrapped by Drizzle 0.45', () => {
    const wrapped = new DrizzleQueryError(
      'insert into `redirects` (`id`) values (?)',
      ['id'],
      mysqlDuplicateEntry()
    );
    // Documents the bug this helper exists for: Drizzle hides the driver
    // fields on `.cause`, so a top-level check never matches.
    expect((wrapped as { code?: unknown }).code).toBeUndefined();
    expect((wrapped as { errno?: unknown }).errno).toBeUndefined();
    expect(isDuplicateKeyError(wrapped)).toBe(true);
  });

  it('recognises the driver error itself by code or by errno', () => {
    expect(isDuplicateKeyError(mysqlDuplicateEntry())).toBe(true);
    expect(isDuplicateKeyError({ code: 'ER_DUP_ENTRY' })).toBe(true);
    expect(isDuplicateKeyError({ errno: 1062 })).toBe(true);
  });

  it('follows a nested cause chain', () => {
    const nested = new Error('outer', {
      cause: new DrizzleQueryError('insert', [], mysqlDuplicateEntry())
    });
    expect(isDuplicateKeyError(nested)).toBe(true);
  });

  it('does not match other database failures', () => {
    expect(
      isDuplicateKeyError(new DrizzleQueryError('insert', [], mysqlDeadlock()))
    ).toBe(false);
    expect(
      isDuplicateKeyError(
        new DrizzleQueryError(
          'insert',
          [],
          Object.assign(new Error('Cannot add or update a child row'), {
            code: 'ER_NO_REFERENCED_ROW_2',
            errno: 1452,
            sqlState: '23000'
          })
        )
      )
    ).toBe(false);
    // SQLSTATE 23000 and the message text alone are not evidence.
    expect(isDuplicateKeyError({ sqlState: '23000' })).toBe(false);
    expect(isDuplicateKeyError(new Error('Duplicate entry'))).toBe(false);
  });

  it('is false for values that are not error objects', () => {
    for (const value of [undefined, null, 1062, 'ER_DUP_ENTRY', true])
      expect(isDuplicateKeyError(value)).toBe(false);
  });

  it('terminates on a cyclic cause chain', () => {
    const first: { cause?: unknown } = {};
    const second: { cause?: unknown } = { cause: first };
    first.cause = second;
    expect(isDuplicateKeyError(first)).toBe(false);
    const selfReferencing: { cause?: unknown } = {};
    selfReferencing.cause = selfReferencing;
    expect(isDuplicateKeyError(selfReferencing)).toBe(false);
  });

  it('does not look past a bounded depth', () => {
    let chain: unknown = mysqlDuplicateEntry();
    for (let depth = 0; depth < 3; depth += 1)
      chain = new Error('layer', { cause: chain });
    expect(isDuplicateKeyError(chain)).toBe(true);
    for (let depth = 0; depth < 20; depth += 1)
      chain = new Error('layer', { cause: chain });
    expect(isDuplicateKeyError(chain)).toBe(false);
  });
});

describe('service conflict mapping', () => {
  it('maps a wrapped duplicate on redirect create to 409 and rethrows anything else', async () => {
    const transaction = vi.fn();
    vi.doMock('@carlinacms/sveltekit/server/db', () => ({
      db: { transaction },
      pool: null,
      databaseConfigured: true
    }));
    // The named lock needs a real connection (tests/database covers it); here
    // the guarded transaction runs as the plain one.
    vi.doMock('@carlinacms/sveltekit/server/content/redirect-lock', () => ({
      redirectGuardedTransaction: (
        _guarded: boolean,
        work: Parameters<typeof transaction>[0],
        config?: unknown
      ) => transaction(work, config)
    }));
    vi.resetModules();
    const { createRedirect } =
      await import('@carlinacms/sveltekit/server/redirect-service');
    const actor = {
      userId: 'admin',
      isAdmin: true,
      surface: 'admin'
    } as Parameters<typeof createRedirect>[1];
    const input = { fromPath: '/old', toPath: '/new' };

    transaction.mockRejectedValueOnce(
      new DrizzleQueryError('insert', [], mysqlDuplicateEntry())
    );
    await expect(createRedirect(input, actor)).resolves.toMatchObject({
      ok: false,
      status: 409
    });

    const deadlock = new DrizzleQueryError('insert', [], mysqlDeadlock());
    transaction.mockRejectedValueOnce(deadlock);
    await expect(createRedirect(input, actor)).rejects.toBe(deadlock);
    vi.doUnmock('@carlinacms/sveltekit/server/db');
    vi.doUnmock('@carlinacms/sveltekit/server/content/redirect-lock');
  });
});
