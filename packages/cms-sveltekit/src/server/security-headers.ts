/**
 * The security headers every public response carries. The request hook
 * (`createSiteHandle`) sends them, and a static site's build writes the same
 * values into the `_headers` file its host reads, so the two tiers cannot
 * drift apart.
 */

/** Characters a CSP source can never contain, whatever a URL parser accepts. */
const cspSourceForbidden = /[\s'";]/u;

/**
 * One CSP directive's extra sources. Each value is an exact `https` origin:
 * the parsed origin must equal the value, so a path, query, fragment,
 * credentials, trailing slash, wildcard or different case is refused.
 * `option` names the setting in the error message.
 */
export function contentSecurityPolicySources(
  option: string,
  values: readonly string[] | undefined
): string {
  if (!values?.length) return '';
  const seen = new Set<string>();
  let sources = '';
  for (const value of values) {
    let origin: URL | undefined;
    try {
      origin = new URL(value);
    } catch {
      origin = undefined;
    }
    if (
      !origin ||
      origin.protocol !== 'https:' ||
      origin.origin !== value ||
      cspSourceForbidden.test(value)
    ) {
      throw new Error(
        `${option} must list exact https origins without a path, query, fragment, credentials, trailing slash or wildcard; received "${value}".`
      );
    }
    if (seen.has(value)) {
      throw new Error(`${option} lists "${value}" more than once.`);
    }
    seen.add(value);
    sources += ` ${value}`;
  }
  return sources;
}

export const sitePermissionsPolicy = 'camera=(), microphone=(), geolocation=()';

/**
 * The public Content-Security-Policy. `imageSources` and `connectSources` are
 * the output of `contentSecurityPolicySources` (empty or space-led).
 */
export function siteContentSecurityPolicy(options: {
  readonly imageSources?: string;
  readonly connectSources?: string;
  readonly formAction: string;
}): string {
  return `default-src 'self'; img-src 'self' data:${options.imageSources ?? ''}; font-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; worker-src 'self' blob:; connect-src 'self'${options.connectSources ?? ''}; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action ${options.formAction}; frame-ancestors 'self'`;
}

export interface StaticHostHeaderOptions {
  /** Exact https origins images may also load from. */
  readonly imageSources?: readonly string[];
  /** Exact https origins scripts may also connect to. */
  readonly connectSources?: readonly string[];
  /** `STAGING_NOINDEX=true`: every response asks not to be indexed. */
  readonly stagingNoindex?: boolean;
}

/**
 * The `_headers` file Cloudflare Pages and Netlify both read: the public
 * security headers on every path, plus a year's immutable caching for
 * SvelteKit's hashed assets. Header names in the two blocks do not overlap,
 * so the hosts' different merge rules give the same result. Strict
 * Transport Security is the host's, as a reverse proxy's is on the full
 * tier.
 */
export function staticHostHeaders(
  options: StaticHostHeaderOptions = {}
): string {
  const policy = siteContentSecurityPolicy({
    imageSources: contentSecurityPolicySources(
      'imageSources',
      options.imageSources
    ),
    connectSources: contentSecurityPolicySources(
      'connectSources',
      options.connectSources
    ),
    // A static site has no form handlers of its own.
    formAction: "'self'"
  });
  const headers: Array<[string, string]> = [
    ['Content-Security-Policy', policy],
    ['X-Content-Type-Options', 'nosniff'],
    ['Referrer-Policy', 'strict-origin-when-cross-origin'],
    ['Permissions-Policy', sitePermissionsPolicy],
    ['Cross-Origin-Opener-Policy', 'same-origin'],
    ...(options.stagingNoindex
      ? ([['X-Robots-Tag', 'noindex, nofollow']] as Array<[string, string]>)
      : [])
  ];
  return [
    '/*',
    ...headers.map(([name, value]) => `  ${name}: ${value}`),
    '',
    '/_app/immutable/*',
    '  Cache-Control: public, max-age=31536000, immutable',
    ''
  ].join('\n');
}

/** The `_redirects` file both hosts read, one `from to status` line each. */
export function staticHostRedirects(
  redirects: readonly { from: string; to: string; status: 301 | 302 }[]
): string {
  return redirects
    .map((redirect) => `${redirect.from} ${redirect.to} ${redirect.status}\n`)
    .join('');
}
