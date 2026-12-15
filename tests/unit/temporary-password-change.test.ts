import { beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => {
  const password = {
    hash: vi.fn(async () => 'hashed-new-password'),
    verify: vi.fn(async () => false)
  };
  const state = {
    selectRows: [] as unknown[][],
    updates: [] as Array<Record<string, unknown>>,
    deletes: 0,
    inserts: [] as Array<Record<string, unknown>>,
    affectedRows: [] as number[]
  };

  const tx = {
    select: vi.fn(() => {
      const rows = state.selectRows.shift() ?? [];
      const builder = {
        from: () => builder,
        where: () => builder,
        limit: () => builder,
        for: async () => rows
      };
      return builder;
    }),
    update: vi.fn(() => ({
      set: (values: Record<string, unknown>) => ({
        where: async () => {
          state.updates.push(values);
          return {
            affectedRows: state.affectedRows.shift() ?? 1
          };
        }
      })
    })),
    delete: vi.fn(() => ({
      where: async () => {
        state.deletes += 1;
        return {
          affectedRows: state.affectedRows.shift() ?? 0
        };
      }
    })),
    insert: vi.fn(() => ({
      values: async (values: Record<string, unknown>) => {
        state.inserts.push(values);
      }
    }))
  };
  const db = {
    transaction: vi.fn(
      async (callback: (transaction: typeof tx) => unknown) =>
        await callback(tx)
    )
  };

  return { db, password, state, tx };
});

vi.mock('@carlinacms/sveltekit/server/db', () => ({ db: fixture.db }));
vi.mock('@carlinacms/sveltekit/server/db/results', () => ({
  affectedRowCount: (result: { affectedRows?: number }) =>
    result.affectedRows ?? 0
}));
vi.mock('@carlinacms/sveltekit/server/auth-context', () => ({
  getConfiguredCmsAuth: () => ({
    $context: Promise.resolve({ password: fixture.password })
  })
}));

import {
  completeTemporaryPasswordChange,
  TemporaryPasswordChangeError
} from '@carlinacms/sveltekit/server/user-provisioning';

const input = {
  userId: 'user-1',
  sessionId: 'session-1',
  newPassword: 'a genuinely new password',
  ipAddress: '192.0.2.8'
};

function readyRows() {
  fixture.state.selectRows = [
    [{ id: 'user-1' }],
    [{ id: 'credential-1', password: 'hashed-temporary-password' }],
    [{ mustChangePassword: true }],
    [{ id: 'session-1', expiresAt: new Date(Date.now() + 60_000) }]
  ];
}

describe('temporary-password completion', () => {
  beforeEach(() => {
    fixture.state.selectRows = [];
    fixture.state.updates = [];
    fixture.state.deletes = 0;
    fixture.state.inserts = [];
    fixture.state.affectedRows = [];
    fixture.password.hash.mockClear();
    fixture.password.verify.mockClear();
    fixture.password.verify.mockResolvedValue(false);
    fixture.db.transaction.mockClear();
    fixture.tx.select.mockClear();
    fixture.tx.update.mockClear();
    fixture.tx.delete.mockClear();
    fixture.tx.insert.mockClear();
  });

  it('uses the authenticated session to replace the credential atomically', async () => {
    readyRows();
    fixture.state.affectedRows = [1, 1, 2, 1];

    await expect(completeTemporaryPasswordChange(input)).resolves.toEqual({
      sessionsRevoked: 2
    });

    expect(fixture.password.verify).toHaveBeenCalledWith({
      hash: 'hashed-temporary-password',
      password: input.newPassword
    });
    expect(fixture.password.hash).toHaveBeenCalledWith(input.newPassword);
    expect(fixture.state.updates[0]).toMatchObject({
      password: 'hashed-new-password'
    });
    expect(fixture.state.updates[1]).toMatchObject({
      mustChangePassword: false
    });
    expect(fixture.state.deletes).toBe(1);
    expect(fixture.state.inserts).toContainEqual(
      expect.objectContaining({
        actorId: 'user-1',
        action: 'user.password.temporary.complete',
        payload: {
          currentSessionPreserved: true,
          sessionsRevoked: 2
        },
        ipAddress: '192.0.2.8'
      })
    );
  });

  it('refuses to reuse the temporary credential', async () => {
    readyRows();
    fixture.password.verify.mockResolvedValue(true);

    await expect(
      completeTemporaryPasswordChange({
        ...input,
        newPassword: 'hashed-temporary-password'
      })
    ).rejects.toMatchObject({
      name: 'TemporaryPasswordChangeError',
      message: 'Choose a password different from the temporary password.'
    });
    expect(fixture.password.hash).not.toHaveBeenCalled();
    expect(fixture.tx.update).not.toHaveBeenCalled();
  });

  it('requires both the provisioning gate and the same live session', async () => {
    fixture.state.selectRows = [
      [{ id: 'user-1' }],
      [{ id: 'credential-1', password: 'hashed-temporary-password' }],
      [{ mustChangePassword: false }]
    ];
    await expect(completeTemporaryPasswordChange(input)).rejects.toBeInstanceOf(
      TemporaryPasswordChangeError
    );

    readyRows();
    fixture.state.selectRows[3] = [];
    await expect(completeTemporaryPasswordChange(input)).rejects.toMatchObject({
      message:
        'Your sign-in session expired. Sign in with the temporary password again.'
    });
  });

  it('rejects malformed passwords before touching persistence', async () => {
    await expect(
      completeTemporaryPasswordChange({
        ...input,
        newPassword: 'short'
      })
    ).rejects.toMatchObject({
      message: 'Use between 12 and 128 characters.'
    });
    expect(fixture.db.transaction).not.toHaveBeenCalled();
  });
});
