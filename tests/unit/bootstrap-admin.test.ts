import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => {
  const state = {
    provisioningValues: [] as Array<Record<string, unknown>>,
    provisioningUpdates: [] as Array<{ set: Record<string, unknown> }>
  };
  const builder = { values: vi.fn(), onDuplicateKeyUpdate: vi.fn() };
  builder.values.mockImplementation((values: Record<string, unknown>) => {
    state.provisioningValues.push(values);
    return builder;
  });
  builder.onDuplicateKeyUpdate.mockImplementation(
    async (update: { set: Record<string, unknown> }) => {
      state.provisioningUpdates.push(update);
    }
  );

  return {
    auth: {
      api: {
        createUser: vi.fn(
          async (_input: { body: Record<string, unknown> }) => ({
            user: { id: 'admin-user-id', email: 'admin@example.test' }
          })
        )
      }
    },
    db: { insert: vi.fn(() => builder) },
    pool: { end: vi.fn(async () => undefined) },
    userProvisioning: {},
    state,
    builder
  };
});

vi.mock('dotenv/config', () => ({}));
vi.mock('@carlinacms/sveltekit/server/db', () => ({
  db: fixture.db,
  pool: fixture.pool
}));
vi.mock('@carlinacms/sveltekit/server/db/schema/core', () => ({
  userProvisioning: fixture.userProvisioning
}));
vi.mock('../../apps/reference-site/src/lib/site/application', () => ({}));
vi.mock('../../apps/reference-site/src/lib/site/server/auth', () => ({
  auth: fixture.auth
}));
vi.mock(
  '../../packages/cms-cli/template/site/src/lib/site/application',
  () => ({})
);
vi.mock(
  '../../packages/cms-cli/template/site/src/lib/site/server/auth',
  () => ({ auth: fixture.auth })
);

const originalEnvironment = {
  databaseUrl: process.env.DATABASE_URL,
  email: process.env.BOOTSTRAP_ADMIN_EMAIL,
  name: process.env.BOOTSTRAP_ADMIN_NAME,
  password: process.env.BOOTSTRAP_ADMIN_PASSWORD
};

const scripts = [
  {
    name: 'reference site',
    run: async () =>
      await import('../../apps/reference-site/scripts/bootstrap-admin.ts')
  },
  {
    name: 'generated starter',
    run: async () =>
      await import('../../packages/cms-cli/template/site/scripts/bootstrap-admin.ts')
  }
] as const;

function restoreEnvironmentValue(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

beforeEach(() => {
  vi.resetModules();
  fixture.auth.api.createUser.mockReset();
  fixture.auth.api.createUser.mockResolvedValue({
    user: { id: 'admin-user-id', email: 'admin@example.test' }
  });
  fixture.db.insert.mockClear();
  fixture.pool.end.mockClear();
  fixture.builder.values.mockClear();
  fixture.builder.onDuplicateKeyUpdate.mockClear();
  fixture.state.provisioningValues.length = 0;
  fixture.state.provisioningUpdates.length = 0;
  process.env.DATABASE_URL = 'mysql://bootstrap-test.invalid/test';
  process.env.BOOTSTRAP_ADMIN_EMAIL = 'admin@example.test';
  process.env.BOOTSTRAP_ADMIN_NAME = 'Bootstrap Admin';
  delete process.env.BOOTSTRAP_ADMIN_PASSWORD;
});

afterEach(() => {
  vi.restoreAllMocks();
  restoreEnvironmentValue('DATABASE_URL', originalEnvironment.databaseUrl);
  restoreEnvironmentValue('BOOTSTRAP_ADMIN_EMAIL', originalEnvironment.email);
  restoreEnvironmentValue('BOOTSTRAP_ADMIN_NAME', originalEnvironment.name);
  restoreEnvironmentValue(
    'BOOTSTRAP_ADMIN_PASSWORD',
    originalEnvironment.password
  );
});

describe.each(scripts)('$name bootstrap-admin', ({ run }) => {
  it.each([undefined, '', ' \t '])(
    'generates and prints a temporary password when configured as %s',
    async (password) => {
      if (password === undefined) delete process.env.BOOTSTRAP_ADMIN_PASSWORD;
      else process.env.BOOTSTRAP_ADMIN_PASSWORD = password;
      const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

      await run();

      const input = fixture.auth.api.createUser.mock.calls[0]?.[0];
      expect(input?.body.password).toEqual(expect.any(String));
      const generatedPassword = input?.body.password as string;
      expect(generatedPassword).toMatch(/^[A-Za-z0-9_-]{32}$/);
      expect(input?.body).toMatchObject({
        email: 'admin@example.test',
        name: 'Bootstrap Admin',
        role: 'admin'
      });
      expect(log.mock.calls.flat().join('\n')).toContain(
        `One-time generated password: ${generatedPassword}`
      );
      expect(fixture.state.provisioningValues).toEqual([
        {
          userId: 'admin-user-id',
          method: 'temporary_password',
          mustChangePassword: true
        }
      ]);
      expect(fixture.state.provisioningUpdates[0]?.set).toMatchObject({
        method: 'temporary_password',
        mustChangePassword: true,
        passwordChangedAt: null
      });
      expect(fixture.pool.end).toHaveBeenCalledOnce();
    }
  );

  it('preserves and never prints a supplied nonblank password', async () => {
    const password = '  supplied password  ';
    process.env.BOOTSTRAP_ADMIN_PASSWORD = password;
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await run();

    expect(fixture.auth.api.createUser.mock.calls[0]?.[0]?.body.password).toBe(
      password
    );
    expect(log.mock.calls.flat().join('\n')).not.toContain(password);
    expect(log).toHaveBeenCalledTimes(1);
    expect(fixture.state.provisioningValues[0]).toMatchObject({
      method: 'temporary_password',
      mustChangePassword: true
    });
  });
});
