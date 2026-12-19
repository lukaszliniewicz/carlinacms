const fallbackOrigin = 'http://127.0.0.1:5173';

/** The path of the protected resource that agent protocols are served at. */
const agentResourcePath = '/api/mcp';

/**
 * The OAuth provider is an engine concern, and it must know which resource
 * its tokens are for. The agent package serves that resource; this module
 * holds only the addresses both sides agree on.
 */
export function configuredOrigin() {
  return new URL(
    process.env.ORIGIN ?? process.env.PUBLIC_SITE_URL ?? fallbackOrigin
  ).origin;
}

export function agentResource(origin = configuredOrigin()) {
  return new URL(agentResourcePath, origin).href;
}

/**
 * Better Auth 1.6 must use one OAuth resource audience. Its resource indicator
 * is allow-listed but is not bound to the original grant until Better Auth 1.7.
 */
export function agentResourceAudiences(origin = configuredOrigin()) {
  return [agentResource(origin)];
}

export function oauthIssuer(origin = configuredOrigin()) {
  return new URL('/api/auth', origin).href.replace(/\/$/, '');
}

export function protectedResourceMetadataUrl(origin = configuredOrigin()) {
  return new URL(
    `/.well-known/oauth-protected-resource${agentResourcePath}`,
    origin
  ).href;
}
