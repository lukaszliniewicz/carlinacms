/**
 * The site's canonical origin on the server: the caller's value if given,
 * else the deployment's `PUBLIC_SITE_URL`, else the development origin. This
 * is the value `$env/dynamic/public` held before the SEO helpers took the
 * origin as an argument.
 */
export function publicSiteOrigin(siteUrl?: string): string {
  return siteUrl ?? process.env.PUBLIC_SITE_URL ?? 'http://127.0.0.1:5173';
}
