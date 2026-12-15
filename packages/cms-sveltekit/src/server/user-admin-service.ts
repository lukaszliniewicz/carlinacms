import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { and, asc, eq, isNull } from 'drizzle-orm';
import {
  account,
  oauthAccessToken,
  oauthRefreshToken,
  session,
  user
} from '@carlinacms/sveltekit/server/db/auth-schema.generated';
import { db } from '@carlinacms/sveltekit/server/db';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import {
  apiKeys,
  auditEvents,
  invitations,
  userProvisioning
} from '@carlinacms/sveltekit/server/db/schema/core';
import type { SiteActor } from '@carlinacms/sveltekit/server/actor';
import {
  isUserProvisioningMethod,
  type UserProvisioningMethod
} from '@carlinacms/sveltekit/auth/user-provisioning';
import { getConfiguredCmsAuth } from '@carlinacms/sveltekit/server/auth-context';

type UserResult<T> =
  | {
      ok: true;
      status: 200;
      data: T;
      code?: string;
      params?: Readonly<Record<string, string | number>>;
    }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409 | 503;
      message: string;
      code?: string;
      params?: Readonly<Record<string, string | number>>;
      details?: Record<string, unknown>;
    };

export type UserManagementActor =
  | SiteActor
  | {
      userId: string | null;
      isAdmin: true;
      ipAddress: '127.0.0.1';
      surface: 'maintenance-cli';
      apiKeyId?: never;
    };

export type ManagedUser = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  role: string;
  banned: boolean;
  banReason: string | null;
  banExpires: Date | null;
  twoFactorEnabled: boolean;
  createdAt: Date;
  updatedAt: Date;
  provisioning: typeof userProvisioning.$inferSelect | null;
  activeAppPasswords: number;
};

export type UserInvitationInput = {
  name: string;
  email: string;
  role: 'editor' | 'publisher' | 'admin';
  provisioningMethod: UserProvisioningMethod;
};

function managedRole(value: unknown): 'editor' | 'publisher' | 'admin' {
  return value === 'admin' || value === 'publisher' ? value : 'editor';
}

function hasRole(value: unknown, role: string): boolean {
  return String(value ?? '')
    .split(',')
    .map((candidate) => candidate.trim())
    .includes(role);
}

export async function inviteUser(
  input: UserInvitationInput,
  actor: UserManagementActor
): Promise<UserResult<Record<string, unknown>>> {
  if (!db) {
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      code: 'users.database_not_configured'
    };
  }
  if (!actor.isAdmin) {
    return {
      ok: false,
      status: 403,
      message: 'Administrator access is required to manage users.',
      code: 'users.admin_required'
    };
  }
  const name = String(input.name ?? '')
    .normalize('NFC')
    .trim();
  const email = String(input.email ?? '')
    .normalize('NFC')
    .trim()
    .toLowerCase();
  const role = managedRole(input.role);
  const provisioningMethod = input.provisioningMethod;
  if (
    !name ||
    name.length > 255 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    email.length > 255 ||
    !isUserProvisioningMethod(provisioningMethod)
  ) {
    return {
      ok: false,
      status: 400,
      message:
        'A valid name, email, role, and provisioning method are required.',
      code: 'users.invalid_invitation'
    };
  }
  const [existing] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, email))
    .limit(1);
  if (existing) {
    return {
      ok: false,
      status: 409,
      message: 'A user with this email address already exists.',
      code: 'users.email_already_exists',
      params: { email }
    };
  }
  const temporaryPassword = randomBytes(
    provisioningMethod === 'temporary_password' ? 18 : 32
  ).toString('base64url');
  const password = await hashPassword(temporaryPassword);
  const userId = randomUUID();
  const invitationId =
    provisioningMethod === 'email_link' ? randomUUID() : undefined;
  const sponsorId = actor.userId;
  if (invitationId && !sponsorId) {
    return {
      ok: false,
      status: 400,
      message:
        'Email-link invitations require an active administrator sponsor.',
      code: 'users.sponsor_required'
    };
  }
  const now = new Date();
  try {
    await db.transaction(async (tx) => {
      await tx.insert(user).values({
        id: userId,
        name,
        email,
        emailVerified: false,
        role,
        banned: false,
        twoFactorEnabled: false,
        createdAt: now,
        updatedAt: now
      });
      await tx.insert(account).values({
        id: randomUUID(),
        accountId: userId,
        providerId: 'credential',
        userId,
        password,
        createdAt: now,
        updatedAt: now
      });
      await tx.insert(userProvisioning).values({
        userId,
        method: provisioningMethod,
        mustChangePassword: provisioningMethod === 'temporary_password',
        provisionedBy: actor.userId
      });
      if (invitationId) {
        await tx.insert(invitations).values({
          id: invitationId,
          email,
          role,
          tokenHash: createHash('sha256').update(randomBytes(32)).digest('hex'),
          expiresAt: new Date(now.getTime() + 72 * 60 * 60 * 1000),
          invitedBy: sponsorId as string
        });
      }
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'user.invite',
        entityType: 'user',
        entityId: userId,
        payload: {
          email,
          role,
          provisioningMethod,
          surface: actor.surface,
          apiKeyId: actor.apiKeyId
        },
        ipAddress: actor.ipAddress
      });
    });
    if (provisioningMethod === 'email_link') {
      await getConfiguredCmsAuth().api.requestPasswordReset({
        body: {
          email,
          redirectTo: '/admin/reset-password'
        }
      });
    }
  } catch {
    await db
      .delete(user)
      .where(eq(user.id, userId))
      .catch(() => undefined);
    if (invitationId) {
      await db
        .delete(invitations)
        .where(eq(invitations.id, invitationId))
        .catch(() => undefined);
    }
    return {
      ok: false,
      status: 503,
      message:
        'Could not create the account. Try again or contact the administrator.',
      code: 'users.create_failed'
    };
  }
  return {
    ok: true,
    status: 200,
    code:
      provisioningMethod === 'email_link'
        ? 'users.invitation_sent'
        : 'users.account_created',
    params: { email },
    data: {
      id: userId,
      name,
      email,
      role,
      provisioningMethod,
      ...(provisioningMethod === 'temporary_password'
        ? { temporaryPassword }
        : {}),
      message:
        provisioningMethod === 'email_link'
          ? `Account created and setup link sent to ${email}.`
          : `Account created for ${email}. Copy the temporary password now; it will not be shown again.`
    }
  };
}

export async function listUsers(): Promise<UserResult<ManagedUser[]>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      code: 'users.database_not_configured'
    };
  const [users, provisioning, keys] = await Promise.all([
    db.select().from(user).orderBy(asc(user.name), asc(user.email)),
    db.select().from(userProvisioning),
    db
      .select({
        id: apiKeys.id,
        createdBy: apiKeys.createdBy,
        revokedAt: apiKeys.revokedAt
      })
      .from(apiKeys)
  ]);
  const provisioningByUser = new Map(
    provisioning.map((item) => [item.userId, item])
  );
  return {
    ok: true,
    status: 200,
    data: users.map((item): ManagedUser => ({
      id: item.id,
      name: item.name,
      email: item.email,
      emailVerified: item.emailVerified,
      role: item.role ?? 'editor',
      banned: item.banned ?? false,
      banReason: item.banReason,
      banExpires: item.banExpires,
      twoFactorEnabled: item.twoFactorEnabled ?? false,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      provisioning: provisioningByUser.get(item.id) ?? null,
      activeAppPasswords: keys.filter(
        (key) => key.createdBy === item.id && !key.revokedAt
      ).length
    }))
  };
}

export async function updateUserAccess(
  id: string,
  input: Record<string, unknown>,
  actor: UserManagementActor
): Promise<UserResult<Record<string, unknown>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      code: 'users.database_not_configured'
    };
  if (!actor.isAdmin)
    return {
      ok: false,
      status: 403,
      message: 'Administrator access is required to manage users.',
      code: 'users.admin_required'
    };
  const expectedUpdatedAt = new Date(String(input.updatedAt ?? ''));
  if (Number.isNaN(expectedUpdatedAt.getTime()))
    return {
      ok: false,
      status: 400,
      message:
        'Read the user list first and send the current updatedAt timestamp.',
      code: 'users.read_first'
    };
  return db.transaction(
    async (tx): Promise<UserResult<Record<string, unknown>>> => {
      const [current] = await tx
        .select()
        .from(user)
        .where(eq(user.id, id))
        .limit(1)
        .for('update');
      if (!current)
        return {
          ok: false,
          status: 404,
          message: 'User not found.',
          code: 'users.not_found'
        };
      if (current.updatedAt.getTime() !== expectedUpdatedAt.getTime())
        return {
          ok: false,
          status: 409,
          message: 'This user changed elsewhere. Read the user list again.',
          code: 'users.changed_elsewhere',
          details: { currentUpdatedAt: current.updatedAt.toISOString() }
        };
      const role =
        input.role === undefined
          ? String(current.role ?? 'editor')
          : managedRole(input.role);
      const banned =
        input.banned === undefined
          ? Boolean(current.banned)
          : input.banned === true;
      if (id === actor.userId && (!hasRole(role, 'admin') || banned))
        return {
          ok: false,
          status: 400,
          message:
            'You cannot remove your own administrator access or ban your own account.',
          code: 'users.cannot_remove_own_admin'
        };
      if (
        hasRole(current.role, 'admin') &&
        !current.banned &&
        (!hasRole(role, 'admin') || banned)
      ) {
        const accessRows = await tx
          .select({
            id: user.id,
            role: user.role,
            banned: user.banned
          })
          .from(user)
          .for('update');
        const activeAdministratorCount = accessRows.filter(
          (candidate) => !candidate.banned && hasRole(candidate.role, 'admin')
        ).length;
        if (activeAdministratorCount <= 1) {
          return {
            ok: false,
            status: 400,
            message:
              'The last active administrator cannot be demoted or suspended.',
            code: 'users.last_admin'
          };
        }
      }
      const banReason = banned
        ? String(input.banReason ?? current.banReason ?? '')
            .normalize('NFC')
            .trim()
            .slice(0, 500) || null
        : null;
      const requestedExpiry = input.banExpires
        ? new Date(String(input.banExpires))
        : null;
      if (requestedExpiry && Number.isNaN(requestedExpiry.getTime()))
        return {
          ok: false,
          status: 400,
          message: 'banExpires must be an RFC 3339 date-time.',
          code: 'users.invalid_ban_expiry'
        };
      const now = new Date();
      const values = {
        role,
        banned,
        banReason,
        banExpires: banned ? requestedExpiry : null,
        updatedAt: now
      };
      const saved = await tx
        .update(user)
        .set(values)
        .where(and(eq(user.id, id), eq(user.updatedAt, current.updatedAt)));
      if (affectedRowCount(saved) !== 1)
        return {
          ok: false,
          status: 409,
          message: 'This user changed elsewhere. Read the user list again.',
          code: 'users.changed_elsewhere'
        };
      if (banned || role !== String(current.role ?? 'editor')) {
        await tx
          .delete(oauthAccessToken)
          .where(eq(oauthAccessToken.userId, id));
        await tx
          .delete(oauthRefreshToken)
          .where(eq(oauthRefreshToken.userId, id));
        await tx.delete(session).where(eq(session.userId, id));
      }
      if (banned)
        await tx
          .update(apiKeys)
          .set({ revokedAt: now, updatedAt: now })
          .where(and(eq(apiKeys.createdBy, id), isNull(apiKeys.revokedAt)));
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'user.access.update',
        entityType: 'user',
        entityId: id,
        payload: {
          role,
          banned,
          banExpires: values.banExpires?.toISOString(),
          surface: actor.surface,
          apiKeyId: actor.apiKeyId
        },
        ipAddress: actor.ipAddress
      });
      return {
        ok: true,
        status: 200,
        data: { id, name: current.name, email: current.email, ...values }
      };
    }
  );
}

export async function resetUserPassword(
  id: string,
  input: { password: string },
  actor: UserManagementActor
): Promise<UserResult<Record<string, unknown>>> {
  if (!db) {
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      code: 'users.database_not_configured'
    };
  }
  if (!actor.isAdmin) {
    return {
      ok: false,
      status: 403,
      message: 'Administrator access is required to manage users.',
      code: 'users.admin_required'
    };
  }
  const password = String(input.password ?? '');
  if (password.length < 12 || password.length > 128) {
    return {
      ok: false,
      status: 400,
      message:
        'The temporary password must contain between 12 and 128 characters.',
      code: 'users.temporary_password_length',
      params: { minimum: 12, maximum: 128 }
    };
  }
  const passwordHash = await hashPassword(password);
  return db.transaction(
    async (tx): Promise<UserResult<Record<string, unknown>>> => {
      const [current] = await tx
        .select()
        .from(user)
        .where(eq(user.id, id))
        .limit(1)
        .for('update');
      if (!current) {
        return {
          ok: false,
          status: 404,
          message: 'User not found.',
          code: 'users.not_found'
        };
      }
      const now = new Date();
      const credentials = await tx
        .select({ id: account.id })
        .from(account)
        .where(
          and(eq(account.userId, id), eq(account.providerId, 'credential'))
        )
        .for('update');
      if (credentials.length > 1) {
        return {
          ok: false,
          status: 409,
          message:
            'The user has multiple credential accounts. Repair the authentication data before resetting the password.',
          code: 'users.multiple_credentials'
        };
      }
      const [credential] = credentials;
      if (credential) {
        const saved = await tx
          .update(account)
          .set({ password: passwordHash, updatedAt: now })
          .where(eq(account.id, credential.id));
        if (affectedRowCount(saved) !== 1) {
          return {
            ok: false,
            status: 409,
            message: 'The credential changed elsewhere. Run the reset again.',
            code: 'users.credential_changed'
          };
        }
      } else {
        await tx.insert(account).values({
          id: randomUUID(),
          accountId: id,
          providerId: 'credential',
          userId: id,
          password: passwordHash,
          createdAt: now,
          updatedAt: now
        });
      }
      await tx
        .insert(userProvisioning)
        .values({
          userId: id,
          method: 'temporary_password',
          mustChangePassword: true,
          provisionedBy: actor.userId
        })
        .onDuplicateKeyUpdate({
          set: {
            method: 'temporary_password',
            mustChangePassword: true,
            passwordChangedAt: null,
            updatedAt: now
          }
        });
      await tx.delete(oauthAccessToken).where(eq(oauthAccessToken.userId, id));
      await tx
        .delete(oauthRefreshToken)
        .where(eq(oauthRefreshToken.userId, id));
      await tx.delete(session).where(eq(session.userId, id));
      await tx.update(user).set({ updatedAt: now }).where(eq(user.id, id));
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'user.password.reset',
        entityType: 'user',
        entityId: id,
        payload: {
          temporaryPassword: true,
          sessionsRevoked: true,
          oauthTokensRevoked: true,
          surface: actor.surface,
          apiKeyId: actor.apiKeyId
        },
        ipAddress: actor.ipAddress
      });
      return {
        ok: true,
        status: 200,
        data: {
          id,
          name: current.name,
          email: current.email,
          role: current.role ?? 'editor',
          mustChangePassword: true,
          sessionsRevoked: true,
          oauthTokensRevoked: true,
          updatedAt: now
        }
      };
    }
  );
}
