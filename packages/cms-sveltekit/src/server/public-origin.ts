/**
 * The site's canonical origin on the server: the caller's value if given,
 * else the deployment's `PUBLIC_SITE_URL`, else its `ORIGIN` (runtime
 * configuration accepts either), else the development origin.
 */
export function publicSiteOrigin(siteUrl?: string): string {
  return (
    siteUrl ??
    process.env.PUBLIC_SITE_URL ??
    process.env.ORIGIN ??
    'http://127.0.0.1:5173'
  );
}
