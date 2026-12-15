import { describe, expect, it, vi } from 'vitest';
import {
  runCmsUserMaintenanceCli,
  type UserMaintenanceDependencies
} from '@carlinacms/sveltekit/server/user-maintenance-cli';
import type { ManagedUser } from '@carlinacms/sveltekit/server/user-admin-service';

const updatedAt = new Date('2026-08-31T12:00:00.000Z');

function managedUser(overrides: Partial<ManagedUser> = {}): ManagedUser {
  return {
    id: 'user-1',
    name: 'Villa administrator',
    email: 'admin@example.test',
    emailVerified: true,
    role: 'admin',
    banned: false,
    banReason: null,
    banExpires: null,
    twoFactorEnabled: true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt,
    provisioning: null,
    activeAppPasswords: 1,
    ...overrides
  };
}

function dependencies(users = [managedUser()]) {
  const output: string[] = [];
  const values = {
    listUsers: vi.fn(async () => ({
      ok: true as const,
      status: 200 as const,
      data: users
    })),
    inviteUser: vi.fn(async () => ({
      ok: true as const,
      status: 200 as const,
      data: {
        id: 'user-2',
        email: 'editor@example.test',
        provisioningMethod: 'temporary_password',
        temporaryPassword: 'temporary-generated-password',
        message: 'Account created.'
      }
    })),
    resetUserPassword: vi.fn(async () => ({
      ok: true as const,
      status: 200 as const,
      data: {
        id: 'user-1',
        email: 'admin@example.test',
        sessionsRevoked: true
      }
    })),
    updateUserAccess: vi.fn(async () => ({
      ok: true as const,
      status: 200 as const,
      data: {
        id: 'user-1',
        email: 'admin@example.test'
      }
    })),
    randomPassword: vi.fn(() => 'generated-one-time-password'),
    readStdin: vi.fn(async () => 'stdin-temporary-password'),
    write: vi.fn((line: string) => output.push(line))
  };
  return {
    dependencies: values as unknown as UserMaintenanceDependencies,
    output,
    values
  };
}

describe('CarlinaCMS user maintenance CLI', () => {
  it('lists bounded account status without credential material', async () => {
    const fixture = dependencies();
    await runCmsUserMaintenanceCli(['list', '--json'], fixture.dependencies);
    expect(JSON.parse(fixture.output[0])).toEqual([
      expect.objectContaining({
        id: 'user-1',
        email: 'admin@example.test',
        role: 'admin',
        status: 'active',
        twoFactor: true,
        appPasswords: 1,
        updatedAt: updatedAt.toISOString()
      })
    ]);
    expect(fixture.output[0]).not.toContain('passwordHash');
  });

  it('generates a one-time password and uses an explicit maintenance actor', async () => {
    const fixture = dependencies();
    await runCmsUserMaintenanceCli(
      ['reset-password', 'ADMIN@example.test'],
      fixture.dependencies
    );
    expect(fixture.values.resetUserPassword).toHaveBeenCalledWith(
      'user-1',
      { password: 'generated-one-time-password' },
      {
        userId: null,
        isAdmin: true,
        ipAddress: '127.0.0.1',
        surface: 'maintenance-cli'
      }
    );
    expect(fixture.output[0]).toContain(
      'Temporary password (shown once): generated-one-time-password'
    );
  });

  it('reads a password from stdin and can attribute maintenance to an active admin', async () => {
    const fixture = dependencies();
    await runCmsUserMaintenanceCli(
      [
        'reset-password',
        'user-1',
        '--password-stdin',
        '--actor',
        'admin@example.test',
        '--json'
      ],
      fixture.dependencies
    );
    expect(fixture.values.readStdin).toHaveBeenCalledOnce();
    expect(fixture.values.resetUserPassword).toHaveBeenCalledWith(
      'user-1',
      { password: 'stdin-temporary-password' },
      expect.objectContaining({
        userId: 'user-1',
        surface: 'maintenance-cli'
      })
    );
    expect(JSON.parse(fixture.output[0])).toMatchObject({
      temporaryPassword: 'stdin-temporary-password',
      sessionsRevoked: true
    });
  });

  it('creates temporary-password accounts and requires a real sponsor for email links', async () => {
    const fixture = dependencies();
    await runCmsUserMaintenanceCli(
      ['invite', 'editor@example.test', '--name', 'Site editor'],
      fixture.dependencies
    );
    expect(fixture.values.inviteUser).toHaveBeenCalledWith(
      {
        email: 'editor@example.test',
        name: 'Site editor',
        role: 'editor',
        provisioningMethod: 'temporary_password'
      },
      expect.objectContaining({ userId: null, surface: 'maintenance-cli' })
    );
    expect(fixture.output[0]).toContain(
      'Temporary password (shown once): temporary-generated-password'
    );

    await runCmsUserMaintenanceCli(
      [
        'invite',
        'another@example.test',
        '--name',
        'Another editor',
        '--method',
        'email_link',
        '--actor',
        'admin@example.test'
      ],
      fixture.dependencies
    );
    expect(fixture.values.inviteUser).toHaveBeenLastCalledWith(
      expect.objectContaining({ provisioningMethod: 'email_link' }),
      expect.objectContaining({ userId: 'user-1', surface: 'maintenance-cli' })
    );
  });

  it('uses the current user timestamp for role and suspension changes', async () => {
    const fixture = dependencies();
    await runCmsUserMaintenanceCli(
      ['set-role', 'admin@example.test', 'editor'],
      fixture.dependencies
    );
    expect(fixture.values.updateUserAccess).toHaveBeenCalledWith(
      'user-1',
      { updatedAt: updatedAt.toISOString(), role: 'editor' },
      expect.objectContaining({ surface: 'maintenance-cli' })
    );

    await runCmsUserMaintenanceCli(
      [
        'suspend',
        'admin@example.test',
        '--reason',
        'maintenance review',
        '--until',
        '2026-09-01T12:00:00Z'
      ],
      fixture.dependencies
    );
    expect(fixture.values.updateUserAccess).toHaveBeenLastCalledWith(
      'user-1',
      {
        updatedAt: updatedAt.toISOString(),
        banned: true,
        banReason: 'maintenance review',
        banExpires: '2026-09-01T12:00:00Z'
      },
      expect.objectContaining({ surface: 'maintenance-cli' })
    );
  });

  it('accepts publisher for invite and set-role', async () => {
    const fixture = dependencies();
    await runCmsUserMaintenanceCli(
      [
        'invite',
        'publisher@example.test',
        '--name',
        'Site publisher',
        '--role',
        'publisher'
      ],
      fixture.dependencies
    );
    expect(fixture.values.inviteUser).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'publisher' }),
      expect.objectContaining({ surface: 'maintenance-cli' })
    );

    await runCmsUserMaintenanceCli(
      ['set-role', 'admin@example.test', 'publisher'],
      fixture.dependencies
    );
    expect(fixture.values.updateUserAccess).toHaveBeenLastCalledWith(
      'user-1',
      { updatedAt: updatedAt.toISOString(), role: 'publisher' },
      expect.objectContaining({ surface: 'maintenance-cli' })
    );

    await expect(
      runCmsUserMaintenanceCli(
        ['set-role', 'admin@example.test', 'owner'],
        fixture.dependencies
      )
    ).rejects.toThrow('Role must be editor, publisher or admin.');
    await expect(
      runCmsUserMaintenanceCli(
        [
          'invite',
          'owner@example.test',
          '--name',
          'Site owner',
          '--role',
          'owner'
        ],
        fixture.dependencies
      )
    ).rejects.toThrow('--role must be editor, publisher or admin.');
  });

  it('rejects password flags and command-specific flag drift', async () => {
    const fixture = dependencies();
    await expect(
      runCmsUserMaintenanceCli(
        ['reset-password', 'user-1', '--password', 'do-not-accept-this'],
        fixture.dependencies
      )
    ).rejects.toThrow('Unknown users flag --password');
    await expect(
      runCmsUserMaintenanceCli(
        ['list', '--password-stdin'],
        fixture.dependencies
      )
    ).rejects.toThrow('--password-stdin is not valid');
  });
});
