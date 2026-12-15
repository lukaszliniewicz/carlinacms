import { randomUUID } from 'node:crypto';
import { and, eq, ne } from 'drizzle-orm';
import {
  account,
  session,
  user
} from '@carlinacms/sveltekit/server/db/auth-schema.generated';
import { db } from '@carlinacms/sveltekit/server/db';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import {
  auditEvents,
  userProvisioning
} from '@carlinacms/sveltekit/server/db/schema/core';
import { getConfiguredCmsAuth } from '@carlinacms/sveltekit/server/auth-context';

export class TemporaryPasswordChangeError extends Error {
  readonly code?: string;
  readonly params?: Readonly<Record<string, string | number>>;

  constructor(
    message: string,
    code?: string,
    params?: Readonly<Record<string, string | number>>
  ) {
    super(message);
    this.name = 'TemporaryPasswordChangeError';
    this.code = code;
    this.params = params;
  }
}

export type TemporaryPasswordChangeInput = {
  userId: string;
  sessionId: string;
  newPassword: string;
  ipAddress: string;
};

export async function mustChangeTemporaryPassword(userId: string) {
  if (!db) return false;
  const [state] = await db
    .select({ mustChangePassword: userProvisioning.mustChangePassword })
    .from(userProvisioning)
    .where(eq(userProvisioning.userId, userId))
    .limit(1);
  return state?.mustChangePassword === true;
}

/**
 * Replace a temporary credential after the user has authenticated with it.
 *
 * The active session is the proof of possession: password resets revoke every
 * older session and the request hook confines a provisioned user to the
 * password-change route. The temporary plaintext is therefore neither asked
 * for twice nor retained outside Better Auth's original sign-in request.
 */
export async function completeTemporaryPasswordChange(
  input: TemporaryPasswordChangeInput
) {
  if (!db)
    throw new TemporaryPasswordChangeError(
      'Database unavailable.',
      'auth.database_not_configured'
    );

  const newPassword = String(input.newPassword ?? '');
  if (newPassword.length < 12 || newPassword.length > 128) {
    throw new TemporaryPasswordChangeError(
      'Use between 12 and 128 characters.',
      'auth.password_length',
      { minimum: 12, maximum: 128 }
    );
  }

  const authContext = await getConfiguredCmsAuth().$context;

  return db.transaction(async (tx) => {
    const [currentUser] = await tx
      .select({ id: user.id })
      .from(user)
      .where(eq(user.id, input.userId))
      .limit(1)
      .for('update');
    if (!currentUser) {
      throw new TemporaryPasswordChangeError(
        'The signed-in account no longer exists.',
        'auth.account_no_longer_exists'
      );
    }

    const credentials = await tx
      .select({
        id: account.id,
        password: account.password
      })
      .from(account)
      .where(
        and(
          eq(account.userId, input.userId),
          eq(account.providerId, 'credential')
        )
      )
      .for('update');
    const credential = credentials[0];
    if (credentials.length !== 1 || !credential?.password) {
      throw new TemporaryPasswordChangeError(
        'The account credential needs administrator repair before its password can be changed.',
        'auth.credential_needs_repair'
      );
    }

    const [provisioning] = await tx
      .select({
        mustChangePassword: userProvisioning.mustChangePassword
      })
      .from(userProvisioning)
      .where(eq(userProvisioning.userId, input.userId))
      .limit(1)
      .for('update');
    if (!provisioning?.mustChangePassword) {
      throw new TemporaryPasswordChangeError(
        'This temporary-password setup has already been completed.',
        'auth.setup_already_completed'
      );
    }

    const [activeSession] = await tx
      .select({
        id: session.id,
        expiresAt: session.expiresAt
      })
      .from(session)
      .where(
        and(eq(session.id, input.sessionId), eq(session.userId, input.userId))
      )
      .limit(1)
      .for('update');
    const now = new Date();
    if (!activeSession || activeSession.expiresAt.getTime() <= now.getTime()) {
      throw new TemporaryPasswordChangeError(
        'Your sign-in session expired. Sign in with the temporary password again.',
        'auth.session_expired'
      );
    }

    if (
      await authContext.password.verify({
        hash: credential.password,
        password: newPassword
      })
    ) {
      throw new TemporaryPasswordChangeError(
        'Choose a password different from the temporary password.',
        'auth.password_same_as_temporary'
      );
    }
    const passwordHash = await authContext.password.hash(newPassword);

    const savedCredential = await tx
      .update(account)
      .set({ password: passwordHash, updatedAt: now })
      .where(eq(account.id, credential.id));
    if (affectedRowCount(savedCredential) !== 1) {
      throw new TemporaryPasswordChangeError(
        'The credential changed elsewhere. Sign in again and retry.',
        'auth.credential_changed'
      );
    }

    const completed = await tx
      .update(userProvisioning)
      .set({
        mustChangePassword: false,
        passwordChangedAt: now,
        updatedAt: now
      })
      .where(
        and(
          eq(userProvisioning.userId, input.userId),
          eq(userProvisioning.mustChangePassword, true)
        )
      );
    if (affectedRowCount(completed) !== 1) {
      throw new TemporaryPasswordChangeError(
        'This temporary-password setup changed elsewhere. Sign in again and retry.',
        'auth.setup_changed'
      );
    }

    const revoked = await tx
      .delete(session)
      .where(
        and(eq(session.userId, input.userId), ne(session.id, input.sessionId))
      );
    const sessionsRevoked = affectedRowCount(revoked);

    await tx
      .update(user)
      .set({ updatedAt: now })
      .where(eq(user.id, input.userId));
    await tx.insert(auditEvents).values({
      id: randomUUID(),
      actorId: input.userId,
      action: 'user.password.temporary.complete',
      entityType: 'user',
      entityId: input.userId,
      payload: {
        currentSessionPreserved: true,
        sessionsRevoked
      },
      ipAddress: String(input.ipAddress ?? '').slice(0, 64) || null
    });

    return { sessionsRevoked };
  });
}
