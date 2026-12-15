import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  closeDisposableDatabase,
  parseDisposableDatabaseUrl
} from '../../scripts/verification/disposable-database.mjs';

describe('disposable database URL safety', () => {
  it.each([
    ['mysql://user:secret@localhost/test', 'localhost', 3306, 'test'],
    [
      'mariadb://user:p%40ss@127.0.0.1:33371/booking_verify',
      '127.0.0.1',
      33371,
      'booking_verify'
    ],
    ['mysql://user:secret@[::1]:3307/test_booking', '::1', 3307, 'test_booking']
  ])('accepts a disposable %s URL', (url, host, port, databaseName) => {
    const target = parseDisposableDatabaseUrl(url);
    expect(Object.isFrozen(target)).toBe(true);
    expect(target.host).toBe(host);
    expect(target.port).toBe(port);
    expect(target.databaseName).toBe(databaseName);
  });

  it.each([
    'mysql://user:secret@db.example/test',
    'mysql://user:secret@localhost/production',
    'mysql://user:secret@localhost/TEST',
    'mysql://user:secret@localhost/test-extra',
    'mysql://user:secret@localhost/test/extra',
    'mysql://user:secret@localhost/test/../test',
    'mysql://user:secret@localhost/%74est',
    'mysql://user:secret@localhost/test%2Fextra',
    'mysql://user:secret@localhost/test?ssl=true',
    'mysql://user:secret@localhost/test?',
    'mysql://user:secret@localhost/test#',
    'mysql://user:secret@localhost:0/test',
    'mysql://user:secret@localhost:65536/test',
    'mysql://localhost/test',
    'mysql://%zz:secret@localhost/test',
    'mysql://user:secret@local\nhost/test',
    'postgres://user:secret@localhost/test'
  ])('rejects unsafe %s without leaking the input', (url) => {
    expect(() =>
      parseDisposableDatabaseUrl(url, 'MIGRATION_TEST_DATABASE_URL')
    ).toThrow('MIGRATION_TEST_DATABASE_URL must be');
    try {
      parseDisposableDatabaseUrl(url, 'MIGRATION_TEST_DATABASE_URL');
    } catch (error) {
      expect(String(error)).not.toContain(url);
      expect(String(error)).not.toContain('secret');
    }
  });

  it.each([
    'mysql://user:secret@db.example/test',
    'mysql://user:secret@localhost/production'
  ])('refuses a migration verifier target before database access', (url) => {
    const result = spawnSync(
      process.execPath,
      [resolve(process.cwd(), 'scripts/verify-package-migration-sql.mjs')],
      {
        encoding: 'utf8',
        env: { ...process.env, MIGRATION_TEST_DATABASE_URL: url }
      }
    );
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('MIGRATION_TEST_DATABASE_URL must be');
    expect(result.stderr).not.toContain(url);
    expect(result.stderr).not.toContain('secret');
    expect(result.stderr).not.toMatch(/ECONN|connect ETIMEDOUT|ENOTFOUND/u);
  });

  it.each([
    'mysql://user:secret@db.example/starter_test',
    'mysql://user:secret@localhost/production',
    'mysql://user:secret@localhost/test?unsafe=true'
  ])(
    'refuses a packed-starter target before packing or database access',
    (url) => {
      const result = spawnSync(
        process.execPath,
        [resolve(process.cwd(), 'scripts/verify-starter.mjs')],
        {
          encoding: 'utf8',
          env: { ...process.env, STARTER_DATABASE_URL: url }
        }
      );
      expect(result.status).not.toBe(0);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain('STARTER_DATABASE_URL must be');
      expect(result.stderr).not.toContain(url);
      expect(result.stderr).not.toContain('secret');
      expect(result.stderr).not.toMatch(/ECONN|connect ETIMEDOUT|ENOTFOUND/u);
    }
  );
});

describe('disposable database closure', () => {
  it('closes after cleanup failure and reports that failure', async () => {
    const order: string[] = [];
    const cleanupError = new Error('cleanup failed');
    await expect(
      closeDisposableDatabase({
        cleanup: async () => {
          order.push('cleanup');
          throw cleanupError;
        },
        close: async () => {
          order.push('close');
        }
      })
    ).rejects.toBe(cleanupError);
    expect(order).toEqual(['cleanup', 'close']);
  });

  it('preserves the primary failure when cleanup and close also fail', async () => {
    const order: string[] = [];
    const primaryError = new Error('verification failed');
    await expect(
      closeDisposableDatabase(
        {
          cleanup: async () => {
            order.push('cleanup');
            throw new Error('cleanup failed');
          },
          close: async () => {
            order.push('close');
            throw new Error('close failed');
          }
        },
        { failed: true, error: primaryError }
      )
    ).rejects.toBe(primaryError);
    expect(order).toEqual(['cleanup', 'close']);
  });

  it('reports close failure when cleanup succeeds', async () => {
    const closeError = new Error('close failed');
    await expect(
      closeDisposableDatabase({
        cleanup: async () => {},
        close: async () => {
          throw closeError;
        }
      })
    ).rejects.toBe(closeError);
  });

  it.each([undefined, false])(
    'preserves a primary failure value of %s',
    async (error) => {
      let closed = false;
      try {
        await closeDisposableDatabase(
          {
            cleanup: async () => {
              throw new Error('cleanup failed');
            },
            close: async () => {
              closed = true;
            }
          },
          { failed: true, error }
        );
        expect.unreachable('expected the primary failure to be rethrown');
      } catch (caught) {
        expect(caught).toBe(error);
      }
      expect(closed).toBe(true);
    }
  );
});
