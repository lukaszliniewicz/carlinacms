import { beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => {
  const limit = vi.fn(async () => []);
  const values = vi.fn(async () => undefined);
  const remove = vi.fn(async () => undefined);
  const tx = { insert: vi.fn(() => ({ values })) };
  return {
    database: {
      select: vi.fn(() => ({ from: () => ({ where: () => ({ limit }) }) })),
      transaction: vi.fn(async (run: (value: typeof tx) => Promise<void>) =>
        run(tx)
      ),
      delete: vi.fn(() => ({ where: remove }))
    },
    reset: vi.fn(async () => undefined),
    remove,
    values
  };
});

vi.mock('@carlinacms/sveltekit/server/db', () => ({ db: fixture.database }));
vi.mock('better-auth/crypto', () => ({
  hashPassword: vi.fn(async () => 'test-hash')
}));
vi.mock('@carlinacms/sveltekit/server/auth-context', () => ({
  getConfiguredCmsAuth: () => ({ api: { requestPasswordReset: fixture.reset } })
}));

import { inviteUser } from '@carlinacms/sveltekit/server/user-admin-service';

const actor = {
  userId: 'admin-1',
  isAdmin: true as const,
  ipAddress: '127.0.0.1' as const,
  surface: 'maintenance-cli' as const
};

describe('invitation operational failures', () => {
  beforeEach(() => vi.clearAllMocks());

  it('redacts database exceptions and attempts account cleanup', async () => {
    fixture.database.transaction.mockRejectedValueOnce(
      new Error('private-database-marker')
    );
    const result = await inviteUser(
      {
        name: 'Editor',
        email: 'editor@example.test',
        role: 'editor',
        provisioningMethod: 'temporary_password'
      },
      actor
    );
    expect(result).toMatchObject({ ok: false, status: 503 });
    expect(JSON.stringify(result)).not.toContain('private-database-marker');
    expect(fixture.remove).toHaveBeenCalledOnce();
    expect(fixture.reset).not.toHaveBeenCalled();
  });

  it('redacts delivery exceptions and attempts both account and invitation cleanup', async () => {
    fixture.reset.mockRejectedValueOnce(
      new Error('private-mail-provider-marker')
    );
    const result = await inviteUser(
      {
        name: 'Editor',
        email: 'editor@example.test',
        role: 'editor',
        provisioningMethod: 'email_link'
      },
      actor
    );
    expect(result).toMatchObject({ ok: false, status: 503 });
    expect(JSON.stringify(result)).not.toContain(
      'private-mail-provider-marker'
    );
    expect(fixture.remove).toHaveBeenCalledTimes(2);
  });

  it('keeps successful one-time password provisioning intact', async () => {
    const result = await inviteUser(
      {
        name: 'Editor',
        email: 'editor@example.test',
        role: 'editor',
        provisioningMethod: 'temporary_password'
      },
      actor
    );
    expect(result).toMatchObject({
      ok: true,
      status: 200,
      data: {
        provisioningMethod: 'temporary_password',
        temporaryPassword: expect.any(String)
      }
    });
    expect(fixture.remove).not.toHaveBeenCalled();
  });
});
