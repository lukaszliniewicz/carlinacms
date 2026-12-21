---
'@carlinacms/sveltekit': minor
---

`site_configuration` holds only the core settings. News keeps its enabled
flag and address in its own `news_configuration` row, which
`@carlinacms/module-news:0002` created and `0003` filled from the legacy
columns, and since 0.13.0 nothing writes those columns.

`@carlinacms/sveltekit:0010` drops `site_configuration.news_enabled` and
`site_configuration.news_slug`. Where `news_configuration` exists, its
preflight refuses a site whose `site_configuration` row has no matching News
row, naming `@carlinacms/module-news:0003`, and it does not compare the legacy
values with the News row, which may be newer. Its postflight requires both
columns to be absent. Its rollback restores them with their original types and
defaults and copies `enabled` and `slug` back from the News row.

Site work: raise the SvelteKit schema version from 10 to 11 in
`carlinacms.schema.json` and in `package.json`. An installation whose package
migrations run through `carlinacms migrate` applies `0010` with it, from a
restore-checked backup. A site-history installation
generates the same two drops in its own Drizzle journal, applies them, and
adds `@carlinacms/sveltekit:0010` to `adoptedMigrations`. Returning to 0.13.0
code needs the migration rolled back through the guarded CLI, or the backup
taken before it, because 0.13.0 declares both columns and selects the whole
`site_configuration` row.

Migration: `@carlinacms/sveltekit:0010` drops
`site_configuration.news_enabled` and `site_configuration.news_slug`. Apply
`@carlinacms/module-news:0003` first on a site that has the News module. Its
rollback restores both columns and their values from `news_configuration`.
