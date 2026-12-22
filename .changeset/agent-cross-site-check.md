---
'@carlinacms/sveltekit': patch
'@carlinacms/cli': patch
---

An agent can finish an OAuth sign-in. SvelteKit refuses a form request without
the site's `Origin` before any hook runs, which stopped every OAuth token and
revocation request and every multipart upload with a Bearer credential.
`createSiteHandle` now applies the same check itself and lets those through;
`carlinaCmsCsrf`, from `@carlinacms/sveltekit/vite`, switches SvelteKit's own
check off. Origins that may submit forms go in the new `trustedOrigins` option
of `createSiteHandle`. `carlinacms doctor` reports an error when SvelteKit's
check is off and `createSiteHandle` does not replace it, and warns when it
cannot tell, or when SvelteKit's check is still on.

Site work: add `csrf: carlinaCmsCsrf` to the SvelteKit options, as "Cross-site
requests and agent sign-in (0.14.1)" in `docs/guides/upgrade-site.md`
describes. A site that does not keeps SvelteKit's check, and agents still
cannot sign in.

Migration: None.
