import { API_SCOPES } from '@carlinacms/sveltekit/server/api/scopes';
import {
  agentResource,
  configuredOrigin,
  oauthIssuer
} from '@carlinacms/sveltekit/server/oauth-resource-config';
import type { SiteAgentDefinition } from '@carlinacms/core/site-definition';

/** The address of the agent protocol endpoint, for client configuration. */
export function mcpResource(origin = configuredOrigin()) {
  return agentResource(origin);
}

export function protectedResourceMetadata(
  agent: SiteAgentDefinition,
  origin = configuredOrigin()
) {
  return {
    resource: agentResource(origin),
    resource_name: agent.serverName,
    authorization_servers: [oauthIssuer(origin)],
    scopes_supported: [...API_SCOPES],
    bearer_methods_supported: ['header']
  };
}

export function allowedMcpOrigins() {
  const configured = (process.env.MCP_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  return new Set([configuredOrigin(), ...configured]);
}
