---
'@carlinacms/module-news': minor
---

News keeps its enabled flag and address in its own `news_configuration` row,
and `@carlinacms/module-news:0002` creates it and copies the values from
`site_configuration.news_enabled` and `site_configuration.news_slug`.

This release still reads the legacy columns, because the previous release
writes only them: a 0.10.0 write after the migration's copy (the deploy window
between migrating and switching code, a supported code rollback, or a seed
writing `legacyModuleEnabled`) would otherwise be invisible, and the next save
would write the stale News row back over it. Every save through the News
service writes the legacy columns and the News row in one transaction under the
site configuration's `lockVersion`, so the row stays in step for the next
train to re-sync and switch reads to it. The News REST and MCP contract is
unchanged.

`legacyModuleEnabled` and `legacyModuleSlug` remain exported from the engine's
`siteConfiguration` table as compatibility columns for this release, and
`newsConfiguration` is added to
`@carlinacms/module-news/server/db-schema`.

Migration: take a fresh, verified database backup first. The migration creates
`news_configuration` in InnoDB. Its preflight refuses, before it creates
anything, when `site_configuration.id` or `site_configuration.news_slug` uses a
collation other than the database default, naming both collations and the
`ALTER TABLE`/`ALTER DATABASE` remedy to align them, and when only one of the
two legacy columns exists. Its postflight verifies the table's column types,
lengths, nullability and the `enabled`/`slug` defaults, so a site-created table
is accepted only when it can hold every valid setting. Its rollback drops the
table when both legacy columns are present, without copying anything back:
every release that ships with the columns writes them, so they are never older
than the row. When they are gone it refuses, keeping the table and its rows,
unless every row holds the defaults; the probe and the conditional drop run
under a table lock.

An executor-applied installation bumps the News schema version from 2 to 3 in
its `carlinacms.schema.json` and in `package.json`
(`carlinacms.schema.owners`), then runs the reviewed plan. The executor applies
`@carlinacms/module-news:0002`; no Drizzle regeneration is needed.

A site-history installation creates and fills `news_configuration` in its own
migration, using the database default collation and the module's column types
and defaults, and adopts `@carlinacms/module-news:0002` under the
`@carlinacms/module-news` owner in `adoptedMigrations`.

A seed or script that writes `legacyModuleEnabled` or `legacyModuleSlug`
directly keeps working in this release, because those columns are what it
reads; move it to the News service before the release that drops the columns
(the contract train), after which only `news_configuration` is read.
