import { spawnSync } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  createVerifierEnvironment,
  createVerifierSchemaName,
  DATABASE_ENGINES,
  databaseEngineForVersion,
  DOMAIN_VERIFIERS,
  DOMAIN_VERIFIER_GROUPS,
  listVerifierRuns,
  parseDomainTestDatabaseUrl,
  selectDomainVerifiers
} from '../../scripts/verify-domain-matrix.mjs';

describe('database domain matrix safety', () => {
  it('partitions every fixed verifier into exactly one domain group', () => {
    const groupedCommands = Object.values(DOMAIN_VERIFIER_GROUPS).flat();
    const verifierCommands = DOMAIN_VERIFIERS.map(
      (verifier: { command: string }) => verifier.command
    );

    expect(new Set(groupedCommands).size).toBe(groupedCommands.length);
    expect([...groupedCommands].sort()).toEqual([...verifierCommands].sort());
  });

  it('selects only the fixed verifiers assigned to each group', () => {
    expect(
      selectDomainVerifiers('migrations').map(
        (verifier: { command: string }) => verifier.command
      )
    ).toContain('calendar:verify:database');
    for (const [group, commands] of Object.entries(DOMAIN_VERIFIER_GROUPS)) {
      expect(
        selectDomainVerifiers(group).map(
          (verifier: { command: string }) => verifier.command
        )
      ).toEqual(commands);
    }
    expect(selectDomainVerifiers(undefined)).toEqual(DOMAIN_VERIFIERS);
  });

  it('runs the MariaDB-only integration suites only on MariaDB', () => {
    const commands = (group: string, engine: string) =>
      selectDomainVerifiers(group, engine).map(
        (verifier: { command: string }) => verifier.command
      );

    expect(commands('privacy', 'mariadb')).toContain('crm:verify:mariadb');
    expect(commands('privacy', 'mysql')).not.toContain('crm:verify:mariadb');
    expect(commands('privacy', 'mysql')).toContain(
      'crm-booking:verify:runtime'
    );
    expect(commands('content', 'mariadb')).toContain('people:verify:mariadb');
    expect(commands('content', 'mysql')).toContain('people:verify:mariadb');
    expect(commands('content', 'mysql')).toContain('content:verify:database');
  });

  it('lists only known engines and rejects an unknown one', () => {
    for (const verifier of DOMAIN_VERIFIERS) {
      if (!verifier.engines) continue;
      expect(verifier.engines.length).toBeGreaterThan(0);
      for (const engine of verifier.engines)
        expect(DATABASE_ENGINES).toContain(engine);
    }
    expect(() => selectDomainVerifiers('privacy', 'sqlite')).toThrow(
      'The database engine must be one of'
    );
  });

  it('recognises the reported server version', () => {
    expect(databaseEngineForVersion('11.8.10-MariaDB-ubu2404')).toBe('mariadb');
    expect(databaseEngineForVersion('8.4.13')).toBe('mysql');
    expect(() => databaseEngineForVersion('')).toThrow('did not report');
  });

  it('gives every content database test file a schema of its own', async () => {
    // Each file refuses a schema that already has tables, so two files
    // sharing one run would fail the second (CI, 2026-12-10 to 2026-12-15).
    const content = DOMAIN_VERIFIERS.find(
      (candidate) => candidate.command === 'content:verify:database'
    );
    const files = (await readdir('tests/database', { recursive: true }))
      .filter((entry) => entry.endsWith('.test.ts'))
      .map((entry) => `tests/database/${entry}`);
    const runs = await listVerifierRuns(content);

    expect(files.length).toBeGreaterThan(1);
    expect(runs.every((args: string[]) => args.length === 1)).toBe(true);
    expect(runs.flat().sort()).toEqual(files.sort());

    const single = DOMAIN_VERIFIERS.find(
      (candidate) => candidate.command === 'booking:verify:runtime'
    );
    expect(await listVerifierRuns(single)).toEqual([[]]);
  });

  it('rejects an invalid group before parsing the database URL or connecting', () => {
    const result = spawnSync(
      process.execPath,
      [resolve(process.cwd(), 'scripts/verify-domain-matrix.mjs')],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          DOMAIN_TEST_DATABASE_URL: 'not-a-database-url',
          DOMAIN_TEST_GROUP: 'unlisted'
        }
      }
    );

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('DOMAIN_TEST_GROUP must be one of');
    expect(result.stderr).not.toContain('DOMAIN_TEST_DATABASE_URL must be');
  });

  it('accepts a loopback MySQL URL on a forwarded TCP port', () => {
    const target = parseDomainTestDatabaseUrl(
      'mysql://root:secret@127.0.0.1:33371/test'
    );

    expect(target.host).toBe('127.0.0.1');
    expect(target.port).toBe(33371);
    expect(target.databaseName).toBe('test');
    expect(target.username).toBe('root');
  });

  it.each([
    'mysql://root:secret@db.example:3306/test',
    'mysql://root:secret@127.0.0.1:0/test',
    'mariadb://root:secret@127.0.0.1:3306/test',
    'mysql://127.0.0.1:3306/test',
    'mysql://root:secret@127.0.0.1:3306/production',
    'mysql://root:secret@127.0.0.1:3306/test/extra',
    'mysql://root:secret@127.0.0.1:3306/test?ssl-mode=REQUIRED',
    'mysql://root:secret@127.0.0.1:3306/test/../test',
    'mysql://root:secret@127.0.0.1:3306/%74est',
    'mysql://root:secret@[::1]:3306/production'
  ])('rejects unsafe or unsupported database URL %s', (databaseUrl) => {
    expect(() => parseDomainTestDatabaseUrl(databaseUrl)).toThrow(
      'DOMAIN_TEST_DATABASE_URL must be'
    );
  });

  it('generates bounded schema names only for listed verifiers', () => {
    const first = createVerifierSchemaName(
      'crm_starter_test',
      'booking-payments:verify:runtime',
      '0123456789abcdef'
    );
    const second = createVerifierSchemaName(
      'crm_starter_test',
      'booking-payments:verify:runtime',
      'fedcba9876543210'
    );

    expect(first).toMatch(
      /^test_booking_payments_verify_runtime_[a-f0-9]{16}$/u
    );
    expect(first.length).toBeLessThanOrEqual(64);
    expect(first).not.toBe(second);
    expect(() =>
      createVerifierSchemaName('test', 'custom:command', '0123456789abcdef')
    ).toThrow('unlisted verifier');
  });

  it('clears inherited database URLs before assigning the isolated schema', () => {
    const verifier = DOMAIN_VERIFIERS.find(
      (candidate) => candidate.command === 'booking:verify:runtime'
    );
    const environment = createVerifierEnvironment(
      verifier,
      'mysql://root:secret@127.0.0.1:33371/test_booking_verify_runtime_0123456789abcdef',
      {
        DATABASE_URL: 'mysql://old:old@external.example/prod',
        CRM_STARTER_TEST_DATABASE_URL: 'mysql://old:old@external.example/prod',
        OTHER_DATABASE_URL: 'mysql://old:old@external.example/prod',
        PRESERVED_SETTING: 'kept'
      }
    );

    expect(environment.DATABASE_URL).toContain('test_booking_verify_runtime_');
    expect(environment.MIGRATION_TEST_DATABASE_URL).toBe(
      environment.DATABASE_URL
    );
    expect(environment.BOOKING_TEST_DATABASE_URL).toBe(
      environment.DATABASE_URL
    );
    expect(environment.CRM_STARTER_TEST_DATABASE_URL).toBeUndefined();
    expect(environment.OTHER_DATABASE_URL).toBeUndefined();
    expect(environment.PRESERVED_SETTING).toBe('kept');
  });
});
