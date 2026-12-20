---
'@carlinacms/module-news': minor
'@carlinacms/module-consent': minor
'@carlinacms/module-booking': patch
'@carlinacms/sveltekit': patch
---

News reads its enabled flag and address from its own `news_configuration`
row. `@carlinacms/module-news:0003` re-syncs that row from the legacy
`site_configuration.news_enabled` and `news_slug` columns first, so a write
that reached the columns alone while 0.11.0 served is kept. Saves still write
both, so a code rollback to 0.11.0 keeps working. The News REST and MCP
contract is unchanged.

Consent gains a German interface-message catalogue for its preference
surface, complete like the English and Polish ones. Its public preference and
legal-document pages answer 503 when the site configuration fails instead of
escaping as a 500, as Booking's pages already did. Booking's public page,
payment page, payment return page and redirect, and abuse challenge now log a
configuration failure once per request at error level, without configuration
values, before answering 503. A configuration failure rethrown
by the composition is a fresh `Error` for each caller with the cached failure
as its `cause`, so later callers no longer see the first caller's stack.

Migration: take a fresh, verified database backup first. `@carlinacms/module-news:0003`
requires the table from `0002`, is safe to repeat, and also creates the News
row on a site that has none. Its preflight refuses a site that holds only one
legacy column and a site whose legacy and News columns use different
collations. Its postflight checks that every `site_configuration` row has a
matching News row. Its rollback restores nothing: the legacy columns stay
authoritative for any release that ships with them. A code rollback to a
release before 0.11.0, which writes only the legacy columns, also rolls back
`0003`, so the next upgrade re-syncs the row.

Site work: an executor-applied installation bumps the News schema version from
3 to 4 in its `carlinacms.schema.json` and in `package.json`
(`carlinacms.schema.owners`), then runs the reviewed plan; no Drizzle
regeneration is needed. A site-history installation re-syncs its News row in
its own migration and adopts `@carlinacms/module-news:0003` under the
`@carlinacms/module-news` owner in `adoptedMigrations`. A seed or script that
writes `legacyModuleEnabled` or `legacyModuleSlug` directly must move to the
News configuration service.
