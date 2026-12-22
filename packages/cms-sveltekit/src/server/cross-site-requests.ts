/**
 * SvelteKit's cross-site request check, applied by the site handle instead.
 *
 * SvelteKit refuses a form request whose `Origin` is not the site's own before
 * any hook runs, and offers no exception for one path or kind of request. An
 * OAuth client sends its token request as a form without an `Origin`, so an
 * agent could never finish signing in. A site therefore turns SvelteKit's
 * check off with `carlinaCmsCsrf` (see `@carlinacms/sveltekit/vite`) and the
 * site handle applies the same rule with the two exceptions below.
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
 * the browser that sends it. They stay open to a request with cookies, since
 * an OAuth client may repeat one that a proxy in front of the site set. Client
 * registration is not among them: it links the new client to the signed-in
 * user.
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
 * And only without cookies, so a request whose session cookie could authorise
 * it is always checked, also behind a proxy that adds a token of its own.
 */
function reliesOnBearerToken(headers: Headers): boolean {
  return (
    /^Bearer\s+\S/iu.test(headers.get('authorization') ?? '') &&
    !headers.has('cookie')
  );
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
  if (reliesOnBearerToken(request.headers)) return undefined;
  if (request.method === 'POST' && cookielessOAuthPaths.has(url.pathname)) {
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
