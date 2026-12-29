import { fail } from '@sveltejs/kit';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import { engineAdminScreenIds } from '@carlinacms/sveltekit/admin/screen-ids';
import type { AdminScreen } from '@carlinacms/sveltekit/server/admin/router';
import {
  API_SCOPES,
  isApiScope,
  type ApiScope
} from '@carlinacms/sveltekit/server/api/scopes';
import { AGENT_SCOPE_PROFILES } from '@carlinacms/sveltekit/server/api/scopes';
import {
  agentResource,
  protectedResourceMetadataUrl
} from '@carlinacms/sveltekit/server/oauth-resource-config';
import {
  operationContextFromEditor,
  type CredentialOperationContract,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';
import { requireAdmin } from '@carlinacms/sveltekit/server/permissions';
import { parseBoundedInteger } from '@carlinacms/sveltekit/server/numeric-input';

export function agentConnectionGuide(site: SiteDefinition) {
  const endpoint = agentResource();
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
  event: { locals: App.Locals; getClientAddress(): string },
  site: SiteDefinition,
  registry: ServerOperationRegistry
) {
  const access = requireAdmin(event.locals);
  const shared = {
    scopes: API_SCOPES,
    profiles: AGENT_SCOPE_PROFILES,
    connection: agentConnectionGuide(site)
  };
  const result = await registry.invoke<
    CredentialOperationContract['credential.list']['result']
  >(
    'credential.list',
    {},
    operationContextFromEditor(access, event.getClientAddress(), 'admin')
  );
  if (!result.ok) return { keys: [], oauthConsents: [], ...shared };
  return {
    keys: result.data.keys,
    // Only the person who connected an app can add to what it may do; any
    // administrator can take permissions away.
    oauthConsents: result.data.oauthConsents.map((consent) => ({
      ...consent,
      choosableScopes:
        consent.userId === access.user.id
          ? API_SCOPES
          : consent.scopes.filter(isApiScope),
      canAdd: consent.userId === access.user.id
    })),
    ...shared
  };
}

export function createAgentAccessActions(registry: ServerOperationRegistry) {
  const context = (event: { locals: App.Locals; getClientAddress(): string }) =>
    operationContextFromEditor(
      requireAdmin(event.locals),
      event.getClientAddress(),
      'admin'
    );
  return {
    create: async (event: {
      request: Request;
      locals: App.Locals;
      getClientAddress(): string;
    }) => {
      const data = await event.request.formData();
      const scopes = data
        .getAll('scopes')
        .map(String)
        .filter((scope): scope is ApiScope =>
          API_SCOPES.includes(scope as ApiScope)
        );
      const result = await registry.invoke<
        CredentialOperationContract['credential.create']['result']
      >(
        'credential.create',
        {
          name: String(data.get('name') ?? ''),
          scopes,
          expiresInDays:
            parseBoundedInteger(data.get('expiresInDays'), 1, 365) ??
            Number.NaN,
          rateLimitPerMinute:
            parseBoundedInteger(data.get('rateLimit'), 10, 300) ?? Number.NaN
        },
        context(event)
      );
      if (!result.ok) {
        return fail(result.status, {
          success: false,
          message: result.message,
          code: result.code
        });
      }
      return {
        success: true,
        message:
          'App password created. Copy it now; it will not be shown again.',
        code: 'agent.created',
        appPassword: result.data.appPassword
      };
    },
    revoke: async (event: {
      request: Request;
      locals: App.Locals;
      getClientAddress(): string;
    }) => {
      const id = String((await event.request.formData()).get('id') ?? '');
      const result = await registry.invoke<
        CredentialOperationContract['credential.revoke']['result']
      >('credential.revoke', { id }, context(event));
      if (!result.ok) {
        return fail(result.status, {
          success: false,
          message: result.message,
          code: result.code
        });
      }
      return {
        success: true,
        message: 'App password revoked.',
        code: 'agent.revoked'
      };
    },
    updateOAuth: async (event: {
      request: Request;
      locals: App.Locals;
      getClientAddress(): string;
    }) => {
      const data = await event.request.formData();
      const result = await registry.invoke<
        CredentialOperationContract['credential.oauth-grant.update']['result']
      >(
        'credential.oauth-grant.update',
        {
          id: String(data.get('id') ?? ''),
          scopes: data.getAll('scopes').map(String)
        },
        context(event)
      );
      if (!result.ok) {
        return fail(result.status, {
          success: false,
          message: result.message,
          code: result.code
        });
      }
      return {
        success: true,
        message:
          'Permissions changed. The app uses them from its next request; some apps show new tools only after a restart.',
        code: 'agent.consent_updated'
      };
    },
    revokeOAuth: async (event: {
      request: Request;
      locals: App.Locals;
      getClientAddress(): string;
    }) => {
      const id = String((await event.request.formData()).get('id') ?? '');
      const result = await registry.invoke<
        CredentialOperationContract['credential.oauth-grant.revoke']['result']
      >('credential.oauth-grant.revoke', { id }, context(event));
      if (!result.ok) {
        return fail(result.status, {
          success: false,
          message: result.message,
          code: result.code
        });
      }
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
  site: SiteDefinition,
  registry: ServerOperationRegistry
): AdminScreen[] {
  return [
    {
      id: engineAdminScreenIds.agentAccess,
      path: 'api-keys',
      load: (event) => loadAgentAccess(event, site, registry),
      actions: createAgentAccessActions(registry) as AdminScreen['actions']
    }
  ];
}
