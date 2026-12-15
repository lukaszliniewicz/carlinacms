import { API_SCOPES } from './scopes';
import type { SiteAgentDefinition } from '@carlinacms/core/site-definition';

const fallbackOrigin = 'http://127.0.0.1:5173';

export function configuredOrigin() {
  return new URL(
    process.env.ORIGIN ?? process.env.PUBLIC_SITE_URL ?? fallbackOrigin
  ).origin;
}

export function mcpResource(origin = configuredOrigin()) {
  return new URL('/api/mcp', origin).href;
}

/**
 * Better Auth 1.6 must use one OAuth resource audience. Its resource indicator
 * is allow-listed but is not bound to the original grant until Better Auth 1.7.
 */
export function mcpValidAudiences(origin = configuredOrigin()) {
  return [mcpResource(origin)];
}

export function oauthIssuer(origin = configuredOrigin()) {
  return new URL('/api/auth', origin).href.replace(/\/$/, '');
}

export function protectedResourceMetadata(
  agent: SiteAgentDefinition,
  origin = configuredOrigin()
) {
  return {
    resource: mcpResource(origin),
    resource_name: agent.serverName,
    authorization_servers: [oauthIssuer(origin)],
    scopes_supported: [...API_SCOPES],
    bearer_methods_supported: ['header']
  };
}

export function protectedResourceMetadataUrl(origin = configuredOrigin()) {
  return new URL('/.well-known/oauth-protected-resource/api/mcp', origin).href;
}

export function allowedMcpOrigins() {
  const configured = (process.env.MCP_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  return new Set([configuredOrigin(), ...configured]);
}
