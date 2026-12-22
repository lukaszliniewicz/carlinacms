/**
 * SvelteKit's cross-site request check, applied by the site handle instead.
 *
 * SvelteKit refuses a form request whose `Origin` is not the site's own before
 * any hook runs, and offers no exception for one path or kind of request. An
 * OAuth client sends its token request as a form without an `Origin`, so an
 * agent could never finish signing in. A site therefore turns SvelteKit's
 * check off with `carlinaCmsCsrf` (see `@carlinacms/sveltekit/vite`) and the
 * site handle applies the same rule with two exceptions: the OAuth endpoints
 * and the Bearer credentials below. Both need a request without cookies, so
 * whatever a session cookie could authorise is always checked.
 *
 * The rule is SvelteKit 3's, on both supported majors: it also covers a
 * request without a content type, which SvelteKit 2 lets through.
 */

const mutatingMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * The content types a browser sends across sites without asking first, and
 * SvelteKit's own form encoding. Any other type needs a CORS preflight, which
 * the site answers only for its MCP endpoint and the origins allowed there.
 */
const formContentTypes = new Set([
  'application/x-www-form-urlencoded',
  'multipart/form-data',
  'text/plain',
  'text/ping',
  'application/x-sveltekit-formdata'
]);

/**
 * OAuth endpoints that authenticate the client from the request itself and
 * never read the session cookie, so a cross-site request gains nothing from
 * the browser that sends it. Client registration is not among them: it links
 * the new client to the signed-in user.
 */
const cookielessOAuthPaths = new Set([
  '/api/auth/oauth2/token',
  '/api/auth/oauth2/revoke'
]);

function canSkipPreflight(headers: Headers): boolean {
  const contentType = headers.get('content-type');
  if (!contentType) return true;
  return formContentTypes.has(
    contentType.split(';', 1)[0].trim().toLowerCase()
  );
}

/**
 * Only the Bearer scheme: a browser repeats cached Basic credentials by
 * itself, also on a form sent from another site, but never a Bearer token.
 */
function carriesBearerToken(headers: Headers): boolean {
  return /^Bearer\s+\S/iu.test(headers.get('authorization') ?? '');
}

/** Validates the `trustedOrigins` option of `createSiteHandle`. */
export function trustedOriginSet(
  values: readonly string[] | undefined
): ReadonlySet<string> {
  for (const value of values ?? []) {
    if (!URL.canParse(value) || new URL(value).origin !== value) {
      throw new Error(
        `createSiteHandle option "trustedOrigins" must list exact origins such as "https://example.com", without a path, trailing slash or wildcard; received "${value}".`
      );
    }
  }
  return new Set(values);
}

/** The refusal for a cross-site form request, or `undefined` to continue. */
export function refuseCrossSiteRequest(
  request: Request,
  url: URL,
  trustedOrigins: ReadonlySet<string>
): Response | undefined {
  if (!mutatingMethods.has(request.method)) return undefined;
  if (!canSkipPreflight(request.headers)) return undefined;
  const origin = request.headers.get('origin');
  if (origin === url.origin) return undefined;
  if (origin && trustedOrigins.has(origin)) return undefined;
  if (
    !request.headers.has('cookie') &&
    (carriesBearerToken(request.headers) ||
      (request.method === 'POST' && cookielessOAuthPaths.has(url.pathname)))
  ) {
    return undefined;
  }
  const message = `Cross-site ${request.method} form submissions are forbidden`;
  return request.headers.get('accept') === 'application/json'
    ? Response.json({ message }, { status: 403 })
    : new Response(message, {
        status: 403,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
}
