import { randomBytes, randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { fail } from '@sveltejs/kit';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import { engineAdminScreenIds } from '@carlinacms/sveltekit/admin/screen-ids';
import type { AdminScreen } from '@carlinacms/sveltekit/server/admin/router';
import {
  API_SCOPES,
  hashApiToken,
  type ApiScope
} from '@carlinacms/agent/auth';
import { AGENT_SCOPE_PROFILES } from '@carlinacms/agent/scopes';
import {
  mcpResource,
  protectedResourceMetadataUrl
} from '@carlinacms/agent/mcp-config';
import { db } from '@carlinacms/sveltekit/server/db';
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
import { requireAdmin } from '@carlinacms/sveltekit/server/permissions';
import { parseBoundedInteger } from '@carlinacms/sveltekit/server/numeric-input';

export function agentConnectionGuide(site: SiteDefinition) {
  const endpoint = mcpResource();
  const agentKey = site.agent.toolPrefix;
  return {
    endpoint,
    protectedResourceMetadata: protectedResourceMetadataUrl(),
    openCodeDiscovery: new URL('/.well-known/opencode', endpoint).href,
    siteName: site.name,
    appPasswordHeader: site.agent.appPasswordHeader,
    clients: {
      codex: {
        name: 'Codex',
        filename: '~/.codex/config.toml',
        config:
          `[mcp_servers.${agentKey}]\n` +
          `enabled = true\n` +
          `url = "${endpoint}"`,
        nextStep: `Run codex mcp login ${agentKey} once, then refresh the MCP connection.`
      },
      opencode: {
        name: 'OpenCode',
        filename: 'opencode.json',
        config: JSON.stringify(
          {
            $schema: 'https://opencode.ai/config.json',
            mcp: {
              [agentKey]: {
                type: 'remote',
                url: endpoint,
                enabled: true
              }
            }
          },
          null,
          2
        ),
        nextStep: `Run opencode mcp auth ${agentKey}, or let OAuth start automatically on first use.`
      },
      antigravity: {
        name: 'Antigravity',
        filename: '~/.gemini/config/mcp_config.json',
        config: JSON.stringify(
          {
            mcpServers: {
              [agentKey]: { serverUrl: endpoint }
            }
          },
          null,
          2
        ),
        nextStep: `Open MCP Servers, refresh ${site.name}, and follow the authorization prompt.`
      }
    }
  };
}

export async function loadAgentAccess(
  event: { locals: App.Locals },
  site: SiteDefinition
) {
  requireAdmin(event.locals);
  const shared = {
    scopes: API_SCOPES,
    profiles: AGENT_SCOPE_PROFILES,
    connection: agentConnectionGuide(site)
  };
  if (!db) return { keys: [], oauthConsents: [], ...shared };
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
  return {
    keys: rows.map((key) => ({
      ...key,
      scopes: fromJsonColumn<ApiScope[]>(key.scopes)
    })),
    oauthConsents: consentRows.map((consent) => ({
      ...consent,
      scopes: fromJsonColumn<string[]>(consent.scopes)
    })),
    ...shared
  };
}

export function createAgentAccessActions(site: SiteDefinition) {
  return {
    create: async (event: {
      request: Request;
      locals: App.Locals;
      getClientAddress(): string;
    }) => {
      const access = requireAdmin(event.locals);
      if (!db) {
        return fail(503, {
          success: false,
          message: 'The database is not configured.',
          code: 'agent.database_not_configured'
        });
      }
      const data = await event.request.formData();
      const name = String(data.get('name') ?? '')
        .normalize('NFC')
        .trim()
        .slice(0, 120);
      const scopes = data
        .getAll('scopes')
        .map(String)
        .filter((scope): scope is ApiScope =>
          API_SCOPES.includes(scope as ApiScope)
        );
      const days = parseBoundedInteger(data.get('expiresInDays'), 1, 365);
      const rateLimit = parseBoundedInteger(data.get('rateLimit'), 10, 300);
      if (!name || !scopes.length) {
        return fail(400, {
          success: false,
          message: 'Give the app password a name and at least one scope.',
          code: 'agent.name_and_scope_required'
        });
      }
      if (days === undefined || rateLimit === undefined) {
        return fail(400, {
          success: false,
          message: 'Choose a valid expiry and request limit.',
          code: 'agent.invalid_expiry_or_limit'
        });
      }
      if (
        scopes.includes('content:publish') &&
        !scopes.includes('content:write')
      ) {
        scopes.push('content:write');
      }
      const token =
        `${site.agent.toolPrefix}_live_` +
        randomBytes(32).toString('base64url');
      const id = randomUUID();
      await db.insert(apiKeys).values({
        id,
        name,
        tokenPrefix: token.slice(0, 17),
        tokenHash: hashApiToken(token),
        scopes,
        createdBy: access.user.id,
        expiresAt: new Date(Date.now() + days * 86_400_000),
        rateLimitPerMinute: rateLimit
      });
      await db.insert(auditEvents).values({
        id: randomUUID(),
        actorId: access.user.id,
        action: 'api-key.create',
        entityType: 'api_key',
        entityId: id,
        payload: {
          name,
          scopes,
          expiresInDays: days,
          rateLimit,
          surface: 'admin'
        },
        ipAddress: event.getClientAddress()
      });
      return {
        success: true,
        message:
          'App password created. Copy it now; it will not be shown again.',
        code: 'agent.created',
        appPassword: token
      };
    },
    revoke: async (event: {
      request: Request;
      locals: App.Locals;
      getClientAddress(): string;
    }) => {
      const access = requireAdmin(event.locals);
      if (!db) {
        return fail(503, {
          success: false,
          message: 'The database is not configured.',
          code: 'agent.database_not_configured'
        });
      }
      const id = String((await event.request.formData()).get('id') ?? '');
      const [key] = await db
        .select()
        .from(apiKeys)
        .where(eq(apiKeys.id, id))
        .limit(1);
      if (!key) {
        return fail(404, {
          success: false,
          message: 'App password not found.',
          code: 'agent.not_found'
        });
      }
      await db
        .update(apiKeys)
        .set({ revokedAt: new Date(), updatedAt: new Date() })
        .where(eq(apiKeys.id, id));
      await db.insert(auditEvents).values({
        id: randomUUID(),
        actorId: access.user.id,
        action: 'api-key.revoke',
        entityType: 'api_key',
        entityId: id,
        payload: { name: key.name, surface: 'admin' },
        ipAddress: event.getClientAddress()
      });
      return {
        success: true,
        message: 'App password revoked.',
        code: 'agent.revoked'
      };
    },
    revokeOAuth: async (event: {
      request: Request;
      locals: App.Locals;
      getClientAddress(): string;
    }) => {
      const access = requireAdmin(event.locals);
      if (!db) {
        return fail(503, {
          success: false,
          message: 'The database is not configured.',
          code: 'agent.database_not_configured'
        });
      }
      const id = String((await event.request.formData()).get('id') ?? '');
      const [consent] = await db
        .select()
        .from(oauthConsent)
        .where(eq(oauthConsent.id, id))
        .limit(1);
      if (!consent || !consent.userId) {
        return fail(404, {
          success: false,
          message: 'OAuth consent not found.',
          code: 'agent.consent_not_found'
        });
      }
      await db.transaction(async (tx) => {
        await tx
          .delete(oauthAccessToken)
          .where(
            and(
              eq(oauthAccessToken.clientId, consent.clientId),
              eq(oauthAccessToken.userId, consent.userId!)
            )
          );
        await tx
          .delete(oauthRefreshToken)
          .where(
            and(
              eq(oauthRefreshToken.clientId, consent.clientId),
              eq(oauthRefreshToken.userId, consent.userId!)
            )
          );
        await tx.delete(oauthConsent).where(eq(oauthConsent.id, consent.id));
        await tx.insert(auditEvents).values({
          id: randomUUID(),
          actorId: access.user.id,
          action: 'oauth-consent.revoke',
          entityType: 'oauth_client',
          entityId: consent.clientId,
          payload: {
            consentUserId: consent.userId,
            surface: 'admin'
          },
          ipAddress: event.getClientAddress()
        });
      });
      return {
        success: true,
        message: 'OAuth consent and active tokens revoked.',
        code: 'agent.consent_revoked'
      };
    }
  };
}

/** The agent-access screen, mounted by the engine's administration router. */
export function createAgentAccessAdminScreens(
  site: SiteDefinition
): AdminScreen[] {
  return [
    {
      id: engineAdminScreenIds.agentAccess,
      path: 'api-keys',
      load: (event) => loadAgentAccess(event, site),
      actions: createAgentAccessActions(site) as AdminScreen['actions']
    }
  ];
}
