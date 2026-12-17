import { createHash, randomUUID } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { db } from '@carlinacms/sveltekit/server/db';
import { withAmbientTransaction } from '@carlinacms/sveltekit/server/db/ambient-transaction';
import { fromJsonColumn } from '@carlinacms/sveltekit/server/db/json';
import {
  oauthClient,
  oauthConsent,
  user
} from '@carlinacms/sveltekit/server/db/auth-schema.generated';
import {
  apiIdempotencyKeys,
  apiKeys
} from '@carlinacms/sveltekit/server/db/schema/core';
import { protectedResourceMetadataUrl } from './mcp-config';
import { filterApiScopesForRole, isApiScope, type ApiScope } from './scopes';
import { verifyMcpAccessToken } from './oauth-resource';
import { getConfiguredSiteDefinition } from '@carlinacms/core/application-context';

export { API_SCOPES, type ApiScope } from './scopes';

export type ApiCredential = {
  id: string;
  kind: 'app-password' | 'oauth';
  userId: string;
  clientId: string;
  name: string;
  roles: string[];
  isAdmin: boolean;
  canPublish: boolean;
  scopes: ApiScope[];
  ipAddress: string;
  token: string;
  expiresAt?: number;
};

type IdempotentExecution<T> = { status: number; body: T };
type IdempotentResult<T> =
  | { ok: true; status: number; body: T; replayed: boolean }
  | { ok: false; status: number; code: string; message: string };

export const hashApiToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');
const jsonError = (
  status: number,
  code: string,
  message: string,
  headers?: HeadersInit
) => Response.json({ error: { code, message } }, { status, headers });

function effectiveUserAccess(
  role: string | null,
  banned: boolean | null,
  banExpires: Date | null,
  now: Date
) {
  const roles = String(role ?? 'editor')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const isAdmin = roles.includes('admin');
  const canPublish = isAdmin || roles.includes('publisher');
  const isEditor =
    isAdmin || roles.includes('publisher') || roles.includes('editor');
  const activelyBanned = Boolean(banned && (!banExpires || banExpires > now));
  return { roles, isAdmin, canPublish, allowed: isEditor && !activelyBanned };
}

function bearerChallenge(
  request: Request,
  error?: 'invalid_token' | 'insufficient_scope',
  scopes: ApiScope[] = []
) {
  const params = [`resource_metadata="${protectedResourceMetadataUrl()}"`];
  if (error) params.push(`error="${error}"`);
  if (scopes.length) params.push(`scope="${scopes.join(' ')}"`);
  return `Bearer ${params.join(', ')}`;
}

function authError(
  request: Request,
  status: 401 | 403,
  code: string,
  message: string,
  scopes: ApiScope[] = []
) {
  const error = status === 403 ? 'insufficient_scope' : 'invalid_token';
  return jsonError(status, code, message, {
    'WWW-Authenticate': bearerChallenge(request, error, scopes)
  });
}

export function parseJsonObject(
  raw: string
):
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; response: Response } {
  try {
    const value = JSON.parse(raw || '{}');
    return value && typeof value === 'object' && !Array.isArray(value)
      ? { ok: true, value }
      : {
          ok: false,
          response: jsonError(
            400,
            'invalid_json',
            'The JSON body must be an object.'
          )
        };
  } catch {
    return {
      ok: false,
      response: jsonError(
        400,
        'invalid_json',
        'The request body is not valid JSON.'
      )
    };
  }
}

async function authenticateAppPassword(
  token: string,
  ipAddress: string
): Promise<ApiCredential | null | Response> {
  if (!db)
    return jsonError(
      503,
      'database_unavailable',
      'The database is not configured.'
    );
  return db.transaction(async (tx) => {
    const [key] = await tx
      .select()
      .from(apiKeys)
      .where(
        and(
          eq(apiKeys.tokenHash, hashApiToken(token)),
          isNull(apiKeys.revokedAt)
        )
      )
      .limit(1)
      .for('update');
    if (!key || (key.expiresAt && key.expiresAt <= new Date())) return null;
    const now = new Date();
    const [owner] = await tx
      .select({
        id: user.id,
        role: user.role,
        banned: user.banned,
        banExpires: user.banExpires
      })
      .from(user)
      .where(eq(user.id, key.createdBy))
      .limit(1);
    if (!owner) return null;
    const access = effectiveUserAccess(
      owner.role,
      owner.banned,
      owner.banExpires,
      now
    );
    if (!access.allowed) return null;
    const scopes = filterApiScopesForRole(
      fromJsonColumn<ApiScope[]>(key.scopes).filter(isApiScope),
      access
    );
    const windowExpired =
      !key.rateWindowStartedAt ||
      now.getTime() - key.rateWindowStartedAt.getTime() >= 60_000;
    const count = windowExpired ? 1 : key.rateWindowCount + 1;
    if (!windowExpired && count > key.rateLimitPerMinute) {
      return new Response(
        JSON.stringify({
          error: {
            code: 'rate_limited',
            message: 'App-password rate limit exceeded.'
          }
        }),
        {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'Retry-After': '60' }
        }
      );
    }
    await tx
      .update(apiKeys)
      .set({
        lastUsedAt: now,
        lastUsedIp: ipAddress,
        rateWindowStartedAt: windowExpired ? now : key.rateWindowStartedAt,
        rateWindowCount: count,
        updatedAt: now
      })
      .where(eq(apiKeys.id, key.id));
    return {
      id: key.id,
      kind: 'app-password' as const,
      userId: key.createdBy,
      clientId: key.id,
      name: key.name,
      roles: access.roles,
      isAdmin: access.isAdmin,
      canPublish: access.canPublish,
      scopes,
      ipAddress,
      token
    };
  });
}

/** The scopes an OAuth consent row records, stored as a JSON array. */
function consentScopeList(value: unknown): string[] {
  const parsed: unknown =
    typeof value === 'string' && value.trim().startsWith('[')
      ? fromJsonColumn<unknown>(value)
      : value;
  if (Array.isArray(parsed))
    return parsed.filter((scope): scope is string => typeof scope === 'string');
  return typeof parsed === 'string' ? parsed.split(/\s+/).filter(Boolean) : [];
}

async function authenticateOAuth(
  token: string,
  ipAddress: string
): Promise<ApiCredential | null> {
  if (!db) return null;
  try {
    const payload = await verifyMcpAccessToken(token);
    const userId = typeof payload.sub === 'string' ? payload.sub : '';
    if (!userId) return null;
    const [oauthUser] = await db
      .select({
        id: user.id,
        name: user.name,
        role: user.role,
        banned: user.banned,
        banExpires: user.banExpires
      })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    if (!oauthUser) return null;
    const access = effectiveUserAccess(
      oauthUser.role,
      oauthUser.banned,
      oauthUser.banExpires,
      new Date()
    );
    if (!access.allowed) return null;
    const tokenScopes = filterApiScopesForRole(
      String(payload.scope ?? '')
        .split(/\s+/)
        .filter(isApiScope),
      access
    );
    const clientId =
      typeof payload.azp === 'string'
        ? payload.azp
        : typeof payload.client_id === 'string'
          ? payload.client_id
          : 'oauth-client';
    // Access tokens are self-contained JWTs, so revoking a grant must be
    // checked here: a token is honoured only while its client is enabled and
    // the person's consent stands, or the client is trusted to skip consent.
    const [grant] = await db
      .select({
        disabled: oauthClient.disabled,
        skipConsent: oauthClient.skipConsent,
        consentId: oauthConsent.id,
        consentScopes: oauthConsent.scopes,
        consentCreatedAt: oauthConsent.createdAt
      })
      .from(oauthClient)
      .leftJoin(
        oauthConsent,
        and(
          eq(oauthConsent.clientId, oauthClient.clientId),
          eq(oauthConsent.userId, userId)
        )
      )
      .where(eq(oauthClient.clientId, clientId))
      .limit(1);
    if (!grant || grant.disabled) return null;
    let scopes = tokenScopes;
    if (!grant.skipConsent) {
      if (!grant.consentId) return null;
      // Revoking deletes the consent, and authorising again creates a new
      // one. A token issued before the consent it relies on belongs to the
      // revoked grant, and a token is never worth more than the consent now
      // grants.
      const issuedAt = typeof payload.iat === 'number' ? payload.iat : null;
      if (issuedAt === null) return null;
      if (
        grant.consentCreatedAt &&
        issuedAt < Math.floor(new Date(grant.consentCreatedAt).getTime() / 1000)
      )
        return null;
      const consented = new Set(consentScopeList(grant.consentScopes));
      scopes = tokenScopes.filter((scope) => consented.has(scope));
    }
    const id = `oauth:${hashApiToken(`${clientId}:${userId}`).slice(0, 30)}`;
    return {
      id,
      kind: 'oauth',
      userId,
      clientId,
      name: oauthUser.name || clientId,
      roles: access.roles,
      isAdmin: access.isAdmin,
      canPublish: access.canPublish,
      scopes,
      ipAddress,
      token,
      expiresAt: typeof payload.exp === 'number' ? payload.exp : undefined
    };
  } catch {
    return null;
  }
}

export async function authenticateApiRequest(
  request: Request,
  ipAddress: string,
  requiredScopes: ApiScope[] = [],
  challengeScopes: ApiScope[] = requiredScopes
): Promise<
  { ok: false; response: Response } | { ok: true; credential: ApiCredential }
> {
  const authorization = request.headers.get('authorization') ?? '';
  const bearerToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  const headerToken =
    request.headers.get(
      getConfiguredSiteDefinition().agent.appPasswordHeader
    ) ?? undefined;
  const token = bearerToken ?? headerToken;
  if (!token)
    return {
      ok: false,
      response: authError(
        request,
        401,
        'missing_token',
        'Authenticate with OAuth or a scoped app password.',
        challengeScopes
      )
    };
  if (!db)
    return {
      ok: false,
      response: jsonError(
        503,
        'database_unavailable',
        'The database is not configured.'
      )
    };

  const appPassword = await authenticateAppPassword(token, ipAddress);
  if (appPassword instanceof Response)
    return { ok: false, response: appPassword };
  const credential =
    appPassword ??
    (bearerToken ? await authenticateOAuth(token, ipAddress) : null);
  if (!credential)
    return {
      ok: false,
      response: authError(
        request,
        401,
        'invalid_token',
        'The credential is invalid, expired, revoked, or intended for another resource.',
        challengeScopes
      )
    };
  const missing = requiredScopes.filter(
    (scope) => !credential.scopes.includes(scope)
  );
  if (missing.length)
    return {
      ok: false,
      response: authError(
        request,
        403,
        'insufficient_scope',
        `Missing scope: ${missing.join(', ')}.`,
        missing
      )
    };
  return { ok: true, credential };
}

export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export async function runIdempotentOperation<T>(
  credential: ApiCredential,
  idempotencyKey: string | undefined,
  fingerprint: string,
  perform: () => Promise<IdempotentExecution<T>>
): Promise<IdempotentResult<T>> {
  if (!idempotencyKey) {
    const result = await perform();
    return { ok: true, ...result, replayed: false };
  }
  if (!/^[A-Za-z0-9._:-]{8,120}$/.test(idempotencyKey))
    return {
      ok: false,
      status: 400,
      code: 'invalid_idempotency_key',
      message: 'Idempotency key must contain 8–120 safe characters.'
    };
  if (!db)
    return {
      ok: false,
      status: 503,
      code: 'database_unavailable',
      message: 'The database is not configured.'
    };
  const requestHash = hashApiToken(fingerprint);
  const lockName = `${getConfiguredSiteDefinition().id}:idempotency:${hashApiToken(`${credential.id}:${idempotencyKey}`).slice(0, 32)}`;

  const afterCommit: (() => void)[] = [];
  const outcome = await db.transaction(async (tx) => {
    const lockResult = await tx.execute(
      sql`SELECT GET_LOCK(${lockName}, 30) AS acquired`
    );
    const lockRows = (
      lockResult as unknown as [Array<{ acquired: number }>, unknown]
    )[0];
    if (Number(lockRows?.[0]?.acquired) !== 1)
      return {
        ok: false as const,
        status: 503,
        code: 'idempotency_busy',
        message: 'The operation is already in progress. Retry shortly.'
      };
    try {
      const [stored] = await tx
        .select()
        .from(apiIdempotencyKeys)
        .where(
          and(
            eq(apiIdempotencyKeys.apiKeyId, credential.id),
            eq(apiIdempotencyKeys.idempotencyKey, idempotencyKey)
          )
        )
        .limit(1);
      const now = new Date();
      if (stored && stored.expiresAt <= now) {
        await tx
          .delete(apiIdempotencyKeys)
          .where(eq(apiIdempotencyKeys.id, stored.id));
      } else if (stored) {
        if (stored.requestHash !== requestHash)
          return {
            ok: false as const,
            status: 409,
            code: 'idempotency_conflict',
            message:
              'This idempotency key was already used for a different request.'
          };
        return {
          ok: true as const,
          status: stored.statusCode,
          body: fromJsonColumn<T>(stored.response),
          replayed: true
        };
      }
      // A service that reads ambientTransaction() joins this transaction, so
      // its writes commit or roll back with the stored result.
      const result = await withAmbientTransaction(tx, perform, afterCommit);
      await tx.insert(apiIdempotencyKeys).values({
        id: randomUUID(),
        apiKeyId: credential.id,
        idempotencyKey,
        requestHash,
        statusCode: result.status,
        response: result.body,
        expiresAt: new Date(now.getTime() + 24 * 60 * 60_000)
      });
      return { ok: true as const, ...result, replayed: false };
    } finally {
      await tx.execute(sql`SELECT RELEASE_LOCK(${lockName})`);
    }
  });
  // Committed: now caches may drop what the operation replaced.
  for (const callback of afterCommit) callback();
  return outcome;
}

export async function idempotentJson(
  request: Request,
  credential: ApiCredential,
  rawBody: string,
  perform: () => Promise<Response>
) {
  const key = request.headers.get('idempotency-key') ?? undefined;
  if (!key)
    return jsonError(
      400,
      'missing_idempotency_key',
      'Send an Idempotency-Key header for every mutation.'
    );
  const result = await runIdempotentOperation(
    credential,
    key,
    `${request.method}\n${new URL(request.url).pathname}\n${rawBody}`,
    async () => {
      const response = await perform();
      const body = await response
        .clone()
        .json()
        .catch(() => ({
          error: {
            code: 'invalid_response',
            message: 'Operation returned a non-JSON response.'
          }
        }));
      return { status: response.status, body };
    }
  );
  if (!result.ok) return jsonError(result.status, result.code, result.message);
  return Response.json(result.body, {
    status: result.status,
    headers: result.replayed ? { 'Idempotency-Replayed': 'true' } : undefined
  });
}
