---
'@carlinacms/sveltekit': minor
---

`site_configuration` holds only the core settings. News keeps its enabled
flag and address in its own `news_configuration` row, which
`@carlinacms/module-news:0002` created and `0003` filled from the legacy
columns. A site row added after `0003`, such as the seed's site row on a
fresh schema, has no News row and reads as the defaults until the News
settings are saved. Since 0.13.0 nothing writes the legacy columns.

`@carlinacms/sveltekit:0010` drops `site_configuration.news_enabled` and
`site_configuration.news_slug`. Where `news_configuration` exists, its
preflight accepts a row without a News row when it still holds the defaults
(enabled, `news`), because a missing News row reads as those defaults. It
refuses only non-default values that never reached `news_configuration`, and
the message names `@carlinacms/module-news:0003` when that is pending and
otherwise says to enter the row's `news_enabled` and `news_slug` in the News
settings and save them, then retry, since the admin shows the defaults for a
missing News row. It
does not compare the legacy values with the News row, which may be newer. Its
postflight requires both columns to be absent. Its rollback restores them with
their original types and defaults and copies `enabled` and `slug` back from
the News row.

Admin site-configuration and language responses no longer carry
`legacyModuleEnabled` and `legacyModuleSlug`: `set_primary_locale` over MCP
returned the whole `site_configuration` row, so its success payload loses both
compatibility fields.

Site work: raise the SvelteKit schema version from 10 to 11 in
`carlinacms.schema.json` and in `package.json`. An installation whose package
migrations run through `carlinacms migrate` applies `0010` with it, from a
restore-checked backup. A site-history installation applies or adopts
`@carlinacms/module-news:0003` before it generates the same two drops in its
own Drizzle journal, applies them, and adds
`@carlinacms/sveltekit:0010` to `adoptedMigrations`. The code that starts
after the migration is 0.14 or later: 0.14 works with the columns present or
absent, so switching the code first is also safe, and 0.13 must never run
against the dropped columns. Returning to 0.13.0 code needs the migration
rolled back through the guarded CLI, or the backup taken before it, because
0.13.0 declares both columns and selects the whole `site_configuration` row.

Migration: `@carlinacms/sveltekit:0010` drops
`site_configuration.news_enabled` and `site_configuration.news_slug`. Apply
`@carlinacms/module-news:0003` first on a site that has the News module and has
not recorded it. Its rollback restores both columns and their values from
`news_configuration`.
