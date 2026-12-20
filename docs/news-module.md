# News module

News is the proving vertical module for the CMS extraction. It owns the
`article` content type and the behavior that makes an article different from a
core page. An application selects the module explicitly; a different
application can omit it without adding stubs to the engine.

## Ownership

The module lives in `packages/modules/news` and is consumed as
`@carlinacms/module-news`. It owns:

- its definition, content type, messages, configuration contract, and paths;
- article metadata, archive state, repository queries, and write workflows;
- localized author profiles, portrait media usages, and explicit article
  attribution modes;
- publication scheduling lifecycle hooks and the publication worker;
- public index, article, Atom, and JSON Feed handlers and components;
- admin handlers and screens;
- REST and MCP operation bindings and schemas;
- article SEO, structured data, breadcrumbs, sitemap entries, public-path
  declarations, and scheduling health.

Core owns only neutral extension contracts:

- `CmsModule`, contributions, operations, and content type metadata;
- the application runtime aggregator;
- generic page workflows and content-type lifecycle dispatch;
- protocol runtimes that accept an application-owned registry.

The files under `src/lib/site` are an application's composition root. They decide
that News is installed and connect it to the shared engine.

## Selecting News in an application

Selection currently has five explicit parts:

1. Add `newsCmsModule` to the application's `CmsRegistry` in
   `src/lib/site/registry.ts`.
2. Add `newsApplicationRuntime` to `createApplicationRuntime(...)` in
   `src/lib/site/server/application-runtime.ts`. This enables public-layout
   decoration, module index resolution, page SEO decoration, admin navigation,
   sitemaps, health, and maintenance paths.
3. Add `newsOperationRegistrations` and `newsContentTypeLifecycle` to the
   application operation registry in `src/lib/site/server/operations.ts`.
4. Register `registerNewsMcpOperations` in the application MCP composition in
   `src/lib/site/server/mcp.ts`.
5. Mount the News REST routes in the application's API route by passing
   `createNewsApiRoutes({ registry })` from
   `@carlinacms/module-news/server/rest` as a `moduleRoutes` entry to
   `createEngineApiRoutes`, and pass the same bundle as `moduleRoutes` in
   the MCP application so the capabilities endpoint map advertises them.

The application message catalog composes `newsLocaleMessageKeys` and the
module fallbacks in `src/lib/site/messages.ts`. A site that renders the
provided public routes also keeps thin SvelteKit route wrappers for the index,
article, feeds, admin screen, and REST compatibility paths. Those wrappers
delegate immediately to module handlers. Installation routes pass
`interfaceLanguage: event.locals.interfaceLanguage` to `loadNewsIndexRoute` and
`loadNewsArticleRoute` (or as `interfaceLanguage` on the `resolvePublicIndex`
context) so a signed-in editor's frontend edit view uses their interface
language; anonymous loads omit it.

The application schema composition must export
`@carlinacms/module-news/server/db-schema`. New sites generate the complete
current schema into their site-owned Drizzle history and record the News
schema adoption. Existing News installations run the reviewed package
migration plan.

Scheduled articles are published by `runNewsPublicationWorker` from
`@carlinacms/module-news/server/publication-worker`, run as a supervised
process beside the site's `pnpm publication:worker`, which publishes core
pages. It is the core publication worker scoped to the `article` kind, with
News audit naming, lifecycle hooks and its own `news-publication` heartbeat,
so both claim, re-check translation review and refresh media usages the same
way. Each claims only its own kinds, and both lock the page before its
schedule, as manual publishing does, so publishing or unpublishing an article
by hand cancels its pending schedule.
A site with inline workers adds the News worker to the queues in
`src/lib/site/server/workers.ts` instead, with `closePool: false`.

## Authorship

Articles choose one of three shared attribution modes:

- `none` publishes no author;
- `byline` publishes the compatible `authorName` string;
- `profile` resolves a News-owned author profile and falls back to the byline
  if the profile is unavailable.

Author profiles attach to an auth user without exposing that user ID publicly.
Names, biographies, and portrait alternative text are localized. The portrait
is shared media selected or uploaded through the normal media library.
Editors may maintain their own profile; administrators may maintain another
profile. Saving a profile changes the supporting public attribution
immediately, while publishing an article remains a separate guarded workflow.

Public pages, listings, feeds, Open Graph, and `NewsArticle` JSON-LD all use
the same resolved `NewsAuthorAttribution` projection.

## Optional People connection

News never imports the People package. A site selecting both modules may pass
a structural `NewsPersonProvider` to `createNewsApplicationRuntime`, public
route/feed loaders, and `loadNewsAdminData`. For example:

```ts
import type {
  NewsPersonProvider
} from '@carlinacms/module-news';
import {
  publicPeopleQuery
} from '@carlinacms/module-people/server/public';

export const newsPeopleProvider: NewsPersonProvider = {
  async resolve(reference, locale) {
    const people = await publicPeopleQuery.list(locale);
    const person = people.find((item) =>
      (item.translationGroupId ?? item.id) === reference);
    return person ? {
      reference,
      locale,
      displayName: person.name,
      biographyHtml: person.biographyHtml,
      image: person.image,
      imageWidth: person.imageWidth,
      imageHeight: person.imageHeight,
      alt: person.alt,
      credit: person.credit
    } : undefined;
  },
  async list(locale) {
    return (await publicPeopleQuery.list(locale)).map((person) => ({
      reference: person.translationGroupId ?? person.id,
      locale,
      displayName: person.name,
      biographyHtml: person.biographyHtml,
      image: person.image,
      imageWidth: person.imageWidth,
      imageHeight: person.imageHeight,
      alt: person.alt,
      credit: person.credit
    }));
  }
};
```

If the provider or linked localized record is absent, News uses its own
localized profile. A site without People supplies nothing.

## Omitting News

A News-free application:

- leaves `newsCmsModule` out of its registry;
- creates an application runtime without `newsApplicationRuntime`;
- creates its operation registry with core page registrations only;
- does not register the News MCP adapter or News message catalog;
- does not include the thin News routes or run its publication worker.

`tests/fixtures/no-news/application.ts` is the executable reference. It proves
that registry validation, page operations, application runtime, and MCP
composition work with only the core module selected.

## Configuration storage

News keeps its enabled flag and address in its own `news_configuration` row
(`@carlinacms/module-news:0002`). The row is keyed like the site configuration
it belongs to, and a missing row reads as the defaults (enabled, `/news`).

Reads use the News row. Saves still write the legacy
`site_configuration.news_enabled` and `site_configuration.news_slug` columns
as well, in the same transaction under the site configuration's `lockVersion`,
because the previous release reads only them: a code rollback keeps serving the
same settings. `@carlinacms/module-news:0003` re-syncs the row from the columns
once, so a write that reached the columns alone while the previous release
served is not lost when reads switch to the row. It is safe to repeat and it
also creates the row on a site that has none. The columns stay until the later
contract train drops them.

`@carlinacms/module-news:0002` creates the table in InnoDB and copies the values
that exist when it runs. Its preflight refuses a site whose
`site_configuration.id` or `news_slug` uses a collation other than the database
default, naming both collations and the `ALTER TABLE`/`ALTER DATABASE` remedy
to align them, and a site that holds only one of the two legacy columns. Its
postflight verifies the table's column types, lengths, nullability and the
`enabled`/`slug` defaults, so a site-created table is accepted only when it can
hold every valid setting. Its rollback drops the table when the legacy columns
are present, without copying values back, and when they are gone it refuses to
drop the only copy of non-default settings.

`@carlinacms/module-news:0003` requires the table from 0002. Its preflight also
refuses a site that holds only one legacy column, and names both collations
when the legacy columns and the News columns disagree. Its postflight checks
that every `site_configuration` row has a matching News row and that the
primary key is the single `id` column. Its rollback restores nothing: the row
is derived data and the legacy columns stay authoritative for any release that
ships with them, so it only checks that the table is still there.

Reading the row is safe only while every release that serves after `0003` also
writes the row. The previous release (0.11.0) does; 0.10.0 writes only the
columns. So a code rollback to a release before 0.11.0 also rolls back
`@carlinacms/module-news:0003`. That rollback changes no data, but it removes
the ledger entry, so the next upgrade re-syncs the row from whatever the older
release wrote.

An executor-applied installation bumps the News schema version from 3 to 4 in
its `carlinacms.schema.json` and in `package.json`
(`carlinacms.schema.owners`), then runs the reviewed plan; the executor applies
the migrations and no Drizzle regeneration is needed. A site-history
installation creates and fills the table in its own migration, using the
database default collation, and adopts `@carlinacms/module-news:0002` (and,
after re-syncing the row there, `0003`) under the `@carlinacms/module-news`
owner in `adoptedMigrations`.

A seed or script that writes `legacyModuleEnabled` or `legacyModuleSlug`
directly no longer changes what News reads; move it to the News service.

## Boundary rules

- Engine and generic layout code must not import `@carlinacms/module-news`.
- Generic page writers must not access News metadata or scheduling tables.
- Thin site routes may import module handlers; the handlers contain the
  behavior.
- Site composition may depend on modules, and modules may depend on engine
  contracts. The reverse direction is forbidden.
- Existing `/[locale]/news` URLs, configured News slugs, REST paths, and MCP
  tool names remain compatibility contracts for that deployment.

The boundary tests are in `tests/unit/package-boundaries.test.ts`; the
isolated module and News-free application tests are in
`tests/unit/news-module.test.ts`.
