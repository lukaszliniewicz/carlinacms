import { randomBytes, randomUUID } from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { getConfiguredSiteDefinition } from '@carlinacms/core/application-context';
import {
  API_SCOPES,
  filterApiScopesForRole,
  isApiScope,
  SHORT_LIVED_API_SCOPE_EXPIRATIONS,
  type ApiScope
} from '@carlinacms/sveltekit/server/api/scopes';
import { hashApiToken } from '@carlinacms/sveltekit/server/api/auth';
import { storedScopeList } from '@carlinacms/sveltekit/server/api/oauth-grants';
import { db } from '@carlinacms/sveltekit/server/db';
import { ambientTransaction } from '@carlinacms/sveltekit/server/db/ambient-transaction';
import { fromJsonColumn } from '@carlinacms/sveltekit/server/db/json';
import {
  apiKeys,
  auditEvents
} from '@carlinacms/sveltekit/server/db/schema/core';
import {
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
  user
} from '@carlinacms/sveltekit/server/db/auth-schema.generated';
import { operationActorSurface, type OperationContext } from './context';
import type { OperationRegistration } from './registry';

/**
 * The actor a credential operation runs as. An API caller also carries its
 * credential id and granted scopes, which the minting rules need; a staff
 * caller carries neither. The credential belongs to this actor's user.
 */
export type CredentialActor = {
  readonly userId: string;
  readonly isAdmin: boolean;
  readonly canPublish: boolean;
  readonly ipAddress: string;
  readonly surface: 'admin' | 'rest' | 'mcp';
  readonly credentialId?: string;
  readonly scopes?: readonly ApiScope[];
  /** The call passed the MCP operator-attestation check. */
  readonly operatorAttested?: true;
};

export type CredentialResult<T> =
  | {
      readonly ok: true;
      readonly status: number;
      readonly data: T;
      readonly code?: string;
    }
  | {
      readonly ok: false;
      readonly status: 400 | 403 | 404 | 503;
      readonly message: string;
      readonly code?: string;
    };

export type CreateAppPasswordInput = {
  readonly name: string;
  readonly scopes: readonly string[];
  readonly expiresInDays: number;
  readonly rateLimitPerMinute: number;
};

export type ListedApiKey = {
  readonly id: string;
  readonly name: string;
  readonly tokenPrefix: string;
  readonly scopes: ApiScope[];
  readonly expiresAt: Date | null;
  readonly revokedAt: Date | null;
  readonly lastUsedAt: Date | null;
  readonly lastUsedIp: string | null;
  readonly rateLimitPerMinute: number;
  readonly createdAt: Date;
};

export type ListedOAuthConsent = {
  readonly id: string;
  readonly clientId: string;
  readonly userId: string | null;
  readonly scopes: string[];
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
  readonly clientName: string | null;
  readonly clientUri: string | null;
  readonly userName: string | null;
  readonly userEmail: string | null;
};

export type CreatedAppPassword = {
  readonly id: string;
  readonly name: string;
  readonly scopes: ApiScope[];
  readonly expiresAt: Date;
  readonly rateLimitPerMinute: number;
  /** The plaintext token, returned by this operation and never stored or listed. */
  readonly appPassword: string;
};

export type RevokedAppPassword = {
  readonly id: string;
  readonly name: string;
  readonly revokedAt: Date;
  /** True when the caller revoked the very credential it authenticated with. */
  readonly revokedCurrentCredential: boolean;
};

export type RevokedOAuthGrant = {
  readonly id: string;
  readonly clientId: string;
  readonly userId: string;
};

export type UpdateOAuthGrantInput = {
  readonly id: string;
  /** Every permission the app keeps or gains; anything left out is removed. */
  readonly scopes: readonly string[];
};

export type UpdatedOAuthGrant = RevokedOAuthGrant & {
  readonly scopes: readonly string[];
};

export interface CredentialOperationContract {
  'credential.list': {
    input: Record<string, never>;
    result: CredentialResult<{
      readonly keys: ListedApiKey[];
      readonly oauthConsents: ListedOAuthConsent[];
    }>;
  };
  'credential.create': {
    input: CreateAppPasswordInput;
    result: CredentialResult<CreatedAppPassword>;
  };
  'credential.revoke': {
    input: { readonly id: string };
    result: CredentialResult<RevokedAppPassword>;
  };
  'credential.oauth-grant.update': {
    input: UpdateOAuthGrantInput;
    result: CredentialResult<UpdatedOAuthGrant>;
  };
  'credential.oauth-grant.revoke': {
    input: { readonly id: string };
    result: CredentialResult<RevokedOAuthGrant>;
  };
}

const databaseNotConfigured = (): CredentialResult<never> => ({
  ok: false,
  status: 503,
  message: 'The database is not configured.',
  code: 'agent.database_not_configured'
});

const adminRequired = (): CredentialResult<never> => ({
  ok: false,
  status: 403,
  message: 'Administrator access is required to manage agent credentials.',
  code: 'agent.admin_required'
});

function credentialActor(context: OperationContext): CredentialActor {
  const principal = context.principal;
  if (
    !(
      (context.surface === 'admin' && principal.kind === 'staff') ||
      ((context.surface === 'mcp' || context.surface === 'rest') &&
        principal.kind === 'api')
    ) ||
    !principal.isAdmin
  ) {
    throw new Error(
      'Agent credential administration requires an authenticated administrator.'
    );
  }
  const surface = operationActorSurface(context);
  return {
    userId: principal.userId,
    isAdmin: principal.isAdmin,
    canPublish: principal.canPublish ?? principal.isAdmin,
    ipAddress: principal.ipAddress,
    surface: surface === 'frontend' ? 'admin' : surface,
    ...(principal.kind === 'api'
      ? { credentialId: principal.credentialId, scopes: principal.scopes }
      : {}),
    ...('operatorAttested' in context && context.operatorAttested
      ? { operatorAttested: true as const }
      : {})
  };
}

export async function listAgentCredentials(): Promise<
  CredentialOperationContract['credential.list']['result']
> {
  if (!db) return databaseNotConfigured();
  const [rows, consentRows] = await Promise.all([
    db
      .select({
        id: apiKeys.id,
        name: apiKeys.name,
        tokenPrefix: apiKeys.tokenPrefix,
        scopes: apiKeys.scopes,
        expiresAt: apiKeys.expiresAt,
        revokedAt: apiKeys.revokedAt,
        lastUsedAt: apiKeys.lastUsedAt,
        lastUsedIp: apiKeys.lastUsedIp,
        rateLimitPerMinute: apiKeys.rateLimitPerMinute,
        createdAt: apiKeys.createdAt
      })
      .from(apiKeys)
      .orderBy(desc(apiKeys.createdAt)),
    db
      .select({
        id: oauthConsent.id,
        clientId: oauthConsent.clientId,
        userId: oauthConsent.userId,
        scopes: oauthConsent.scopes,
        createdAt: oauthConsent.createdAt,
        updatedAt: oauthConsent.updatedAt,
        clientName: oauthClient.name,
        clientUri: oauthClient.uri,
        userName: user.name,
        userEmail: user.email
      })
      .from(oauthConsent)
      .leftJoin(oauthClient, eq(oauthConsent.clientId, oauthClient.clientId))
      .leftJoin(user, eq(oauthConsent.userId, user.id))
      .orderBy(desc(oauthConsent.updatedAt))
  ]);
  const grants = consentRows.map((consent) => ({
    ...consent,
    scopes: storedScopeList(consent.scopes)
  }));
  // Should one person have two rows for an app, only what both grant counts,
  // as when the grant is changed.
  const heldScopes = (consent: (typeof grants)[number]) =>
    consent.scopes.filter((scope) =>
      grants.every(
        (other) =>
          other.clientId !== consent.clientId ||
          other.userId !== consent.userId ||
          other.scopes.includes(scope)
      )
    );
  return {
    ok: true,
    status: 200,
    data: {
      keys: rows.map((key) => ({
        id: key.id,
        name: key.name,
        tokenPrefix: key.tokenPrefix,
        scopes: fromJsonColumn<ApiScope[]>(key.scopes),
        expiresAt: key.expiresAt,
        revokedAt: key.revokedAt,
        lastUsedAt: key.lastUsedAt,
        lastUsedIp: key.lastUsedIp,
        rateLimitPerMinute: key.rateLimitPerMinute,
        createdAt: key.createdAt
      })),
      oauthConsents: grants.map((consent) => ({
        id: consent.id,
        clientId: consent.clientId,
        userId: consent.userId,
        scopes: heldScopes(consent),
        createdAt: consent.createdAt,
        updatedAt: consent.updatedAt,
        clientName: consent.clientName,
        clientUri: consent.clientUri,
        userName: consent.userName,
        userEmail: consent.userEmail
      }))
    }
  };
}

export async function createAppPassword(
  input: CreateAppPasswordInput,
  actor: CredentialActor,
  toolPrefix: string
): Promise<CredentialOperationContract['credential.create']['result']> {
  if (!actor.isAdmin) return adminRequired();
  // Through the API this is the idempotency envelope's transaction, so the
  // credential and its stored result commit together.
  const database = ambientTransaction() ?? db;
  if (!database) return databaseNotConfigured();
  const name = String(input.name ?? '')
    .normalize('NFC')
    .trim()
    .slice(0, 120);
  const scopes = [
    ...new Set(
      (input.scopes ?? []).filter((scope): scope is ApiScope =>
        isApiScope(String(scope))
      )
    )
  ];
  if (!name || !scopes.length) {
    return {
      ok: false,
      status: 400,
      message: 'Give the app password a name and at least one scope.',
      code: 'agent.name_and_scope_required'
    };
  }
  const days = input.expiresInDays;
  const rateLimit = input.rateLimitPerMinute;
  if (
    !Number.isInteger(days) ||
    days < 1 ||
    days > 365 ||
    !Number.isInteger(rateLimit) ||
    rateLimit < 10 ||
    rateLimit > 300
  ) {
    return {
      ok: false,
      status: 400,
      message: 'Choose a valid expiry and request limit.',
      code: 'agent.invalid_expiry_or_limit'
    };
  }
  if (scopes.includes('content:publish') && !scopes.includes('content:write')) {
    scopes.push('content:write');
  }
  if (actor.credentialId !== undefined) {
    // A credential cannot mint one that mints credentials, even when the
    // caller itself holds credentials:manage.
    if (scopes.includes('credentials:manage')) {
      return {
        ok: false,
        status: 403,
        message:
          'A credential created through MCP cannot hold the credentials:manage scope.',
        code: 'agent.credentials_manage_not_mintable'
      };
    }
    const callerScopes = actor.scopes ?? [];
    const missing = scopes.filter((scope) => !callerScopes.includes(scope));
    if (missing.length) {
      return {
        ok: false,
        status: 403,
        message: `The calling credential does not hold these scopes: ${missing.join(', ')}.`,
        code: 'agent.scopes_exceed_caller'
      };
    }
    // Scopes the platform keeps short-lived (publishing, deletion, personal
    // or financial data, access management) never go into a long-lived app
    // password minted by another credential; an administrator grants them in
    // the admin interface.
    const shortLived = scopes.filter((scope) =>
      Object.hasOwn(SHORT_LIVED_API_SCOPE_EXPIRATIONS, scope)
    );
    if (shortLived.length) {
      return {
        ok: false,
        status: 403,
        message: `A credential cannot mint an app password holding these short-lived scopes: ${shortLived.join(', ')}.`,
        code: 'agent.short_lived_scope_not_mintable'
      };
    }
    // An app password cannot mint one that outlives it or exceeds its rate.
    const [parent] = await database
      .select({
        expiresAt: apiKeys.expiresAt,
        rateLimitPerMinute: apiKeys.rateLimitPerMinute
      })
      .from(apiKeys)
      .where(eq(apiKeys.id, actor.credentialId))
      .limit(1);
    if (
      parent &&
      // A key without an expiry imposes no lifetime cap of its own.
      ((parent.expiresAt !== null &&
        Date.now() + days * 86_400_000 >
          new Date(parent.expiresAt).getTime()) ||
        rateLimit > parent.rateLimitPerMinute)
    ) {
      return {
        ok: false,
        status: 403,
        message:
          'An app password cannot mint one that expires later or allows more requests than itself.',
        code: 'agent.exceeds_calling_credential'
      };
    }
  }
  // The credential belongs to the caller, so its scopes must survive the
  // role filter applied to that user's access at authentication time.
  const allowed = filterApiScopesForRole(scopes, {
    isAdmin: actor.isAdmin,
    canPublish: actor.canPublish
  });
  if (
    allowed.length !== scopes.length ||
    allowed.some((scope, index) => scope !== scopes[index])
  ) {
    return {
      ok: false,
      status: 403,
      message:
        'The app password scopes exceed what the owning user role may hold.',
      code: 'agent.scopes_not_allowed_for_role'
    };
  }
  const token = `${toolPrefix}_live_` + randomBytes(32).toString('base64url');
  const id = randomUUID();
  const expiresAt = new Date(Date.now() + days * 86_400_000);
  await database.transaction(async (tx) => {
    await tx.insert(apiKeys).values({
      id,
      name,
      tokenPrefix: token.slice(0, 17),
      tokenHash: hashApiToken(token),
      scopes,
      createdBy: actor.userId,
      expiresAt,
      rateLimitPerMinute: rateLimit
    });
    await tx.insert(auditEvents).values({
      id: randomUUID(),
      actorId: actor.userId,
      action: 'api-key.create',
      entityType: 'api_key',
      entityId: id,
      payload: {
        name,
        scopes,
        expiresInDays: days,
        rateLimit,
        surface: actor.surface,
        ...(actor.credentialId === undefined
          ? {}
          : { createdByCredentialId: actor.credentialId }),
        ...(actor.operatorAttested ? { operatorAttested: true } : {})
      },
      ipAddress: actor.ipAddress
    });
  });
  return {
    ok: true,
    status: 201,
    code: 'agent.created',
    data: {
      id,
      name,
      scopes,
      expiresAt,
      rateLimitPerMinute: rateLimit,
      appPassword: token
    }
  };
}

export async function revokeAppPassword(
  id: string,
  actor: CredentialActor
): Promise<CredentialOperationContract['credential.revoke']['result']> {
  if (!actor.isAdmin) return adminRequired();
  const database = ambientTransaction() ?? db;
  if (!database) return databaseNotConfigured();
  const [key] = await database
    .select()
    .from(apiKeys)
    .where(eq(apiKeys.id, id))
    .limit(1);
  if (!key) {
    return {
      ok: false,
      status: 404,
      message: 'App password not found.',
      code: 'agent.not_found'
    };
  }
  const revokedAt = new Date();
  await database.transaction(async (tx) => {
    await tx
      .update(apiKeys)
      .set({ revokedAt, updatedAt: revokedAt })
      .where(eq(apiKeys.id, key.id));
    await tx.insert(auditEvents).values({
      id: randomUUID(),
      actorId: actor.userId,
      action: 'api-key.revoke',
      entityType: 'api_key',
      entityId: key.id,
      payload: {
        name: key.name,
        surface: actor.surface,
        ...(actor.credentialId === undefined
          ? {}
          : { revokedByCredentialId: actor.credentialId })
      },
      ipAddress: actor.ipAddress
    });
  });
  return {
    ok: true,
    status: 200,
    code: 'agent.revoked',
    data: {
      id: key.id,
      name: key.name,
      revokedAt,
      revokedCurrentCredential: actor.credentialId === key.id
    }
  };
}

/**
 * Changes what a connected app may do, without connecting it again. Only a
 * person can: an agent that could widen a grant could widen its own.
 */
export async function updateOAuthGrant(
  input: UpdateOAuthGrantInput,
  actor: CredentialActor
): Promise<
  CredentialOperationContract['credential.oauth-grant.update']['result']
> {
  if (!actor.isAdmin || actor.credentialId !== undefined)
    return adminRequired();
  const chosen = API_SCOPES.filter((scope) => input.scopes.includes(scope));
  if (chosen.length === 0) {
    return {
      ok: false,
      status: 400,
      message: 'Choose at least one permission, or revoke the app instead.',
      code: 'agent.permission_required'
    };
  }
  const database = ambientTransaction() ?? db;
  if (!database) return databaseNotConfigured();
  return database.transaction(async (tx) => {
    const [consent] = await tx
      .select()
      .from(oauthConsent)
      .where(eq(oauthConsent.id, input.id))
      .limit(1);
    // Two approvals at the same moment can leave two rows for one person, and
    // approving again later changes only one of them.
    const rows = consent?.userId
      ? await tx
          .select({ scopes: oauthConsent.scopes })
          .from(oauthConsent)
          .where(
            and(
              eq(oauthConsent.clientId, consent.clientId),
              eq(oauthConsent.userId, consent.userId)
            )
          )
          .for('update')
      : [];
    if (!consent?.userId || rows.length === 0) {
      return {
        ok: false,
        status: 404,
        message: 'OAuth consent not found.',
        code: 'agent.consent_not_found'
      };
    }
    const [client] = await tx
      .select({
        scopes: oauthClient.scopes,
        skipConsent: oauthClient.skipConsent
      })
      .from(oauthClient)
      .where(eq(oauthClient.clientId, consent.clientId))
      .limit(1)
      .for('update');
    // Its access does not rest on this consent, and what one person added
    // would reach everyone who uses it.
    if (client?.skipConsent) {
      return {
        ok: false,
        status: 400,
        message:
          'This app is trusted to connect without consent, so its permissions cannot be changed here.',
        code: 'agent.trusted_app_fixed'
      };
    }
    const grants = rows.map((row) => storedScopeList(row.scopes));
    const ever = [...new Set(grants.flat())];
    // Only what every row grants counts as held, so changing a grant never
    // brings back what the person has dropped.
    const held = ever.filter((scope) =>
      grants.every((grant) => grant.includes(scope))
    );
    const added = chosen.filter((scope) => !held.includes(scope));
    const removed = ever.filter(
      (scope) => isApiScope(scope) && !chosen.includes(scope)
    );
    // The app acts in the name of the person who connected it, so nobody else
    // lends it more of that person's rights.
    if (added.length > 0 && consent.userId !== actor.userId) {
      return {
        ok: false,
        status: 403,
        message:
          'Only the person who connected this app can add permissions to it.',
        code: 'agent.only_owner_adds_permissions'
      };
    }
    // Staying signed in is the client's own arrangement and stays as it is.
    const scopes = [...chosen, ...held.filter((scope) => !isApiScope(scope))];
    const updated = {
      ok: true,
      status: 200,
      code: 'agent.consent_updated',
      data: {
        id: consent.id,
        clientId: consent.clientId,
        userId: consent.userId,
        scopes
      }
    } as const;
    if (added.length === 0 && removed.length === 0) return updated;

    const now = new Date();
    await tx
      .update(oauthConsent)
      .set({ scopes, updatedAt: now })
      .where(
        and(
          eq(oauthConsent.clientId, consent.clientId),
          eq(oauthConsent.userId, consent.userId)
        )
      );
    // A renewed access token takes its scopes, and with them its lifetime,
    // from the refresh token, and the provider checks them against the client.
    await tx
      .update(oauthRefreshToken)
      .set({ scopes })
      .where(
        and(
          eq(oauthRefreshToken.clientId, consent.clientId),
          eq(oauthRefreshToken.userId, consent.userId),
          isNull(oauthRefreshToken.revoked)
        )
      );
    const registered = storedScopeList(client?.scopes);
    const unregistered = scopes.filter((scope) => !registered.includes(scope));
    if (registered.length > 0 && unregistered.length > 0) {
      await tx
        .update(oauthClient)
        .set({ scopes: [...registered, ...unregistered], updatedAt: now })
        .where(eq(oauthClient.clientId, consent.clientId));
    }
    await tx.insert(auditEvents).values({
      id: randomUUID(),
      actorId: actor.userId,
      action: 'oauth-consent.update',
      entityType: 'oauth_client',
      entityId: consent.clientId,
      payload: {
        consentUserId: consent.userId,
        surface: actor.surface,
        added,
        removed
      },
      ipAddress: actor.ipAddress
    });
    return updated;
  });
}

export async function revokeOAuthGrant(
  id: string,
  actor: CredentialActor
): Promise<
  CredentialOperationContract['credential.oauth-grant.revoke']['result']
> {
  if (!actor.isAdmin) return adminRequired();
  const database = ambientTransaction() ?? db;
  if (!database) return databaseNotConfigured();
  const [consent] = await database
    .select()
    .from(oauthConsent)
    .where(eq(oauthConsent.id, id))
    .limit(1);
  if (!consent || !consent.userId) {
    return {
      ok: false,
      status: 404,
      message: 'OAuth consent not found.',
      code: 'agent.consent_not_found'
    };
  }
  const consentUserId = consent.userId;
  await database.transaction(async (tx) => {
    await tx
      .delete(oauthAccessToken)
      .where(
        and(
          eq(oauthAccessToken.clientId, consent.clientId),
          eq(oauthAccessToken.userId, consentUserId)
        )
      );
    await tx
      .delete(oauthRefreshToken)
      .where(
        and(
          eq(oauthRefreshToken.clientId, consent.clientId),
          eq(oauthRefreshToken.userId, consentUserId)
        )
      );
    // Every row this person has for the client, should there be more than one.
    await tx
      .delete(oauthConsent)
      .where(
        and(
          eq(oauthConsent.clientId, consent.clientId),
          eq(oauthConsent.userId, consentUserId)
        )
      );
    await tx.insert(auditEvents).values({
      id: randomUUID(),
      actorId: actor.userId,
      action: 'oauth-consent.revoke',
      entityType: 'oauth_client',
      entityId: consent.clientId,
      payload: {
        consentUserId,
        surface: actor.surface,
        ...(actor.credentialId === undefined
          ? {}
          : { revokedByCredentialId: actor.credentialId })
      },
      ipAddress: actor.ipAddress
    });
  });
  return {
    ok: true,
    status: 200,
    code: 'agent.consent_revoked',
    data: {
      id: consent.id,
      clientId: consent.clientId,
      userId: consentUserId
    }
  };
}

export function createCredentialOperationRegistrations(
  options: { readonly toolPrefix?: string } = {}
): readonly OperationRegistration[] {
  const resolveToolPrefix = () =>
    options.toolPrefix ?? getConfiguredSiteDefinition().agent.toolPrefix;
  return [
    {
      id: 'credential.list',
      handler: async (
        _input: Record<string, never>,
        context: OperationContext
      ) => {
        credentialActor(context);
        return listAgentCredentials();
      }
    },
    {
      id: 'credential.create',
      handler: (input: CreateAppPasswordInput, context: OperationContext) =>
        createAppPassword(input, credentialActor(context), resolveToolPrefix())
    },
    {
      id: 'credential.revoke',
      handler: (input: { readonly id: string }, context: OperationContext) =>
        revokeAppPassword(input.id, credentialActor(context))
    },
    {
      id: 'credential.oauth-grant.update',
      handler: (input: UpdateOAuthGrantInput, context: OperationContext) =>
        updateOAuthGrant(input, credentialActor(context))
    },
    {
      id: 'credential.oauth-grant.revoke',
      handler: (input: { readonly id: string }, context: OperationContext) =>
        revokeOAuthGrant(input.id, credentialActor(context))
    }
  ] as const satisfies readonly OperationRegistration[];
}
