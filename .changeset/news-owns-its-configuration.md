---
'@carlinacms/module-news': minor
---

News keeps its enabled flag and address in its own `news_configuration` row.
`@carlinacms/module-news:0002` creates the table and copies the existing values
from `site_configuration.news_enabled` and `site_configuration.news_slug`. The
News REST and MCP contract is unchanged: the adapter reads the new row and
still saves the settings together with the core settings under the site
configuration's `lockVersion`, writing the News row and both legacy columns in
one transaction so a code rollback to the previous release reads current
values. The legacy columns stay in `site_configuration` for one release and
the engine drops them in a later train, after the observation period.

`legacyModuleEnabled` and `legacyModuleSlug` remain exported from the engine's
`siteConfiguration` table as compatibility columns for this release, and
`newsConfiguration` is added to
`@carlinacms/module-news/server/db-schema`.

Migration: take a fresh, verified database backup first. The migration's
preflight refuses, before it creates anything, when `site_configuration.id` or
`site_configuration.news_slug` uses a collation other than the database
default, and names both; align them before migrating. Its rollback copies the
values back while the legacy columns exist, and refuses to drop the table when
they are gone and the row holds anything but the defaults.

An executor-applied installation bumps the News schema version from 2 to 3 in
its `carlinacms.schema.json` and in `package.json`
(`carlinacms.schema.owners`), then runs the reviewed plan. The executor applies
`@carlinacms/module-news:0002`; no Drizzle regeneration is needed.

A site-history installation creates and fills `news_configuration` in its own
migration, using the database default collation, and adopts
`@carlinacms/module-news:0002` under the `@carlinacms/module-news` owner in
`adoptedMigrations`.

A seed or script that wrote `legacyModuleEnabled` or `legacyModuleSlug` writes
the News configuration through the News service instead, because
`news_configuration` is what the module reads.
