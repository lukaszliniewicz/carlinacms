---
'@carlinacms/sveltekit': minor
'@carlinacms/cli': minor
'@carlinacms/module-booking': minor
'@carlinacms/module-calendar': minor
'@carlinacms/module-consent': minor
'@carlinacms/module-contact': minor
'@carlinacms/module-crm': minor
'@carlinacms/module-documentation': minor
'@carlinacms/module-news': minor
---

The package source now compiles under SvelteKit 2 and 3, so a site can move to
SvelteKit 3 without a package upgrade changing the packages' behaviour.
`@carlinacms/sveltekit/kit-compat` exports `cmsPath`, which resolves an internal
path as `resolve` does, and every package component uses it for its internal
links. `@carlinacms/sveltekit/server/kit-compat` exports `redirectExternal` for
redirects to another origin, used by the hosted checkout hand-off.

The SEO helpers no longer import `$env/dynamic/public`. `absoluteUrl`,
`resolveSeo`, `structuredData` and `resolveSeoPresentation` require the site's
canonical origin, and `SeoHead` takes it as `siteUrl` or uses the request's
origin. Server code reads `PUBLIC_SITE_URL`, or the development origin when it
is unset, so robots and sitemap output keep today's URLs.

Site work: robots, sitemap and `SeoHead` keep working on a server that has
`PUBLIC_SITE_URL` or `ORIGIN` in its process environment, where adapter-node
reads them in production; `SeoHead` otherwise uses the request origin. A
static-tier site,
or a build that keeps `PUBLIC_SITE_URL` only in a `.env` file, passes it to
`handleRobotsTxt` and `handleSitemapXml`, as the template does. A site whose
`PUBLIC_SITE_URL` differs from the address it answers on passes `siteUrl` to
`SeoHead`, so canonical URLs match the sitemap. A site that calls
`absoluteUrl`, `resolveSeo`, `structuredData` or `resolveSeoPresentation`
directly passes its origin, which its type check will point out. A Booking
`handoffTarget` must return a site path starting with a single `/`.

Migration: None.
