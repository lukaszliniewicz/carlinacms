import { beforeEach, describe, expect, it, vi } from 'vitest';

const mysql = vi.hoisted(() => ({
  createConnection: vi.fn()
}));

vi.mock('mysql2/promise', () => ({
  default: mysql
}));

import { createMysqlMigrationAdapter } from '../../packages/cms-cli/src/mysql-migration-adapter.mjs';

describe('MySQL package-migration adapter', () => {
  beforeEach(() => {
    mysql.createConnection.mockReset();
  });

  it('enables trusted multi-statement migration artifacts', async () => {
    const end = vi.fn();
    mysql.createConnection.mockResolvedValue({ end });
    const databaseUrl =
      'mysql://site:secret@127.0.0.1:3306/site?ssl=Amazon%20RDS';

    const adapter = await createMysqlMigrationAdapter(databaseUrl);

    expect(mysql.createConnection).toHaveBeenCalledWith({
      uri: databaseUrl,
      multipleStatements: true
    });
    await adapter.close();
    expect(end).toHaveBeenCalledOnce();
  });

  it('accepts one ordinary SELECT validation result', async () => {
    const query = vi.fn().mockResolvedValue([[{ ok: 1, message: 'ready' }]]);
    mysql.createConnection.mockResolvedValue({ query, end: vi.fn() });
    const adapter = await createMysqlMigrationAdapter('mysql://fixture');

    await expect(
      adapter.validate('SELECT 1', {
        migrationId: '@carlinacms/core:0001',
        stage: 'postflight'
      })
    ).resolves.toEqual({ ok: true });
  });

  it('finds exactly one contract row among mixed mysql2 packet results', async () => {
    const query = vi
      .fn()
      .mockResolvedValue([
        [
          { affectedRows: 0, warningStatus: 0 },
          { affectedRows: 0, warningStatus: 0 },
          [{ ok: '1', message: 'ready' }],
          { affectedRows: 0, warningStatus: 0 }
        ]
      ]);
    mysql.createConnection.mockResolvedValue({ query, end: vi.fn() });
    const adapter = await createMysqlMigrationAdapter('mysql://fixture');

    await expect(
      adapter.validate('SET @x = 1; PREPARE x FROM @x;', {
        migrationId: '@carlinacms/module-crm:0006',
        stage: 'preflight'
      })
    ).resolves.toEqual({ ok: true });
  });

  it('returns the contract failure message for one well-formed failed row', async () => {
    const query = vi
      .fn()
      .mockResolvedValue([
        [{ ok: 0, message: 'current schema is not eligible' }]
      ]);
    mysql.createConnection.mockResolvedValue({ query, end: vi.fn() });
    const adapter = await createMysqlMigrationAdapter('mysql://fixture');

    await expect(
      adapter.validate('SELECT 0', {
        migrationId: '@carlinacms/core:0001',
        stage: 'preflight'
      })
    ).resolves.toEqual({
      ok: false,
      message: 'current schema is not eligible'
    });
  });

  it('accepts bounded scalar diagnostic columns without exposing them', async () => {
    const query = vi.fn().mockResolvedValue([
      [
        [
          {
            ok: 0,
            message: 'schema contract differs',
            owned_table_count: 10,
            matched_table_contract_count: 9,
            engine: 'InnoDB',
            optional_detail: null
          }
        ]
      ]
    ]);
    mysql.createConnection.mockResolvedValue({ query, end: vi.fn() });
    const adapter = await createMysqlMigrationAdapter('mysql://fixture');

    await expect(
      adapter.validate('SELECT diagnostics', {
        migrationId: '@carlinacms/module-consent:0002',
        stage: 'adoption-aggregate-validation'
      })
    ).resolves.toEqual({
      ok: false,
      message: 'schema contract differs'
    });
  });

  it('fails closed for missing or ambiguous contract rows without echoing SQL', async () => {
    const query = vi.fn();
    mysql.createConnection.mockResolvedValue({ query, end: vi.fn() });
    const adapter = await createMysqlMigrationAdapter('mysql://fixture');
    const context = {
      migrationId: '@carlinacms/module-crm:0006',
      stage: 'postflight'
    };
    const sql = 'SELECT secret_payload FROM sensitive_table';

    query.mockResolvedValueOnce([[{ affectedRows: 0, warningStatus: 0 }, []]]);
    await expect(adapter.validate(sql, context)).resolves.toEqual({
      ok: false,
      message:
        '@carlinacms/module-crm:0006 postflight did not return an "ok" result.'
    });

    query.mockResolvedValueOnce([
      [[{ ok: 1, message: 'ready' }], [{ ok: 1, message: 'also ready' }]]
    ]);
    const ambiguous = await adapter.validate(sql, context);
    expect(ambiguous).toEqual({
      ok: false,
      message:
        '@carlinacms/module-crm:0006 postflight returned an ambiguous "ok" result.'
    });
    expect(ambiguous.message).not.toContain('sensitive_table');
  });

  it('fails closed for malformed ok or message values', async () => {
    const query = vi.fn();
    mysql.createConnection.mockResolvedValue({ query, end: vi.fn() });
    const adapter = await createMysqlMigrationAdapter('mysql://fixture');
    const context = {
      migrationId: '@carlinacms/module-crm:0006',
      stage: 'preflight'
    };

    for (const row of [
      { ok: 'yes', message: 'ready' },
      { ok: 1, message: 42 },
      { ok: false, message: '   ' },
      { ok: 1, message: 'ready', unexpected: { nested: true } }
    ]) {
      query.mockResolvedValueOnce([[[row]]]);
      await expect(adapter.validate('SELECT 1', context)).resolves.toEqual({
        ok: false,
        message:
          '@carlinacms/module-crm:0006 preflight returned a malformed "ok" result.'
      });
    }
  });
});
