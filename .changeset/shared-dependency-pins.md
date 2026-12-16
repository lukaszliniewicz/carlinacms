---
'@carlinacms/sveltekit': patch
'@carlinacms/media': patch
'@carlinacms/integration-altcha': patch
'@carlinacms/integration-stripe-checkout': patch
'@carlinacms/module-booking': patch
'@carlinacms/module-calendar': patch
'@carlinacms/module-consent': patch
'@carlinacms/module-contact': patch
'@carlinacms/module-crm': patch
'@carlinacms/module-documentation': patch
'@carlinacms/module-news': patch
'@carlinacms/module-payments': patch
'@carlinacms/module-people': patch
---

The packages now depend on drizzle-orm 0.45.4 (from 0.45.2), and
`@carlinacms/sveltekit` on better-auth and `@better-auth/oauth-provider`
1.6.35 (from 1.6.25). `@carlinacms/module-crm` moves libphonenumber-js to
1.13.18 (from 1.13.7). The better-auth update keeps the 1.6 database schema;
the OAuth provider tables that 1.7 adds are not part of this release.

Site work: these are exact dependencies, so a site that pins its own
drizzle-orm, better-auth or `@better-auth/oauth-provider` should move those
pins to the same versions. Otherwise the site resolves two copies of each,
and Drizzle table and column types from the packages no longer match the
site's own. The packages were tested with svelte 5.60.2, but their svelte
peer range (`^5.56.5`) is unchanged.

Migration: None.
