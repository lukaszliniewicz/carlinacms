# People module

People is the proving managed-collection module for the CMS extraction. It
owns localized person records, immutable publication snapshots, portraits,
ordering, translation readiness, and the managed directory block. An
application selects it explicitly and can present it as “Team”; another
application can omit it or give it different site-owned placement and styling.

## Ownership

The module lives in `packages/modules/people` and is consumed as
`@carlinacms/module-people`. It owns:

- the generic `people` module identity and `person` content type;
- person records, translation groups, publication snapshots, ordering, and
  optimistic-locking workflows;
- the managed directory block and its public and editor components;
- public query, admin handlers and screen, REST contracts, operation
  registrations, and MCP bindings;
- People messages, locale-readiness coverage, and portrait media usage.

Core owns only neutral extension contracts:

- registered managed-block definitions;
- module page-data resolution;
- media-usage providers;
- locale-readiness and locale-content providers;
- public-record queries and operation registration.

The files under `src/lib/site` are an application's composition root. They install
People, retain the visible Team vocabulary, and connect People records to the
custom homepage layout.

## Selecting People in an application

Selection currently has five explicit parts:

1. Add `peopleCmsModule` to the application's `CmsRegistry` in
   `src/lib/site/registry.ts`.
2. Add `createPeopleApplicationRuntime(...)` to
   `createApplicationRuntime(...)` in
   `src/lib/site/server/application-runtime.ts`. This enables managed-block
   data, messages, admin navigation, media usage, and locale readiness.
3. Add `peopleOperationRegistrations` to the application operation registry in
   `src/lib/site/server/operations.ts`.
4. Register `registerPeopleMcpOperations` in the application MCP composition
   in `src/lib/site/server/mcp.ts`.
5. Mount the People REST routes in the application's API route by passing
   `createPeopleApiRoutes({ registry })` from
   `@carlinacms/module-people/server/rest` as a `moduleRoutes` entry to
   `createEngineApiRoutes`, and pass the bundle's `operationIds` as
   `restOperationIds` in the MCP application so the capabilities endpoint
   map advertises them.

The application message catalog composes `peopleLocaleMessageKeys` and module
fallbacks in `src/lib/site/messages.ts`. A site that exposes the provided Team
compatibility API or admin UI also keeps thin SvelteKit route wrappers. Those
wrappers delegate to module contracts, operations, handlers, and components.
The administration screen and directory editor's own chrome follows the
editor's interface language from the module's `people.text` catalogue; the
public directory keeps the keyed messages above, in English and German only.

## Public composition contract

`PublicPeopleQuery` exposes an ordered, locale-aware `list(...)` method with an
optional draft view. `createPublicPeopleQuery(...)` supplies database-backed
published snapshots and accepts a site-owned fallback for installations
without a database.

An installation can create a site-owned query adapter in
`src/lib/site/server/people.ts`, built on `createPublicPeopleQuery(...)` with a
seed fallback. That adapter is the only place that translates generic person
records into a legacy homepage appearance and selection model. The homepage
consumes the adapter's list function; the People module neither imports nor
knows about the homepage layout.

## Managed block

The module registers the stable internal block ID `people.directory`. Existing
stored page HTML continues to use the `team` block kind, so deployed content
does not require a migration. Generic rendering and editing code discovers the
block through the active registry and receives its data through the
application runtime rather than branching on Team.

## Omitting People

A People-free application:

- leaves `peopleCmsModule` out of its registry;
- creates an application runtime without a People runtime;
- omits People operation, REST route and MCP registration;
- omits People messages and thin Team compatibility routes;
- has no People directory block, media usage, or locale-readiness contribution.

`tests/fixtures/no-people/application.ts` is the executable reference. It
composes Core and News while proving that the registry, runtime, operation
registry, and MCP application remain valid without People.

## Storage and API compatibility

The module continues to use the historical `team_members` and
`team_member_publications` tables through the People-owned schema. Its draft,
publication, revision, translation-review, media-usage, ordering, removal and
audit lifecycle runs on `createLocalizedRecordStore` from
`@carlinacms/sveltekit/server/records`: People supplies its tables, column map,
row mapping, publication snapshot, validation, translation hooks, media fields
and messages, and the engine supplies the rest. `people/src/server/service.ts`
is that definition plus thin wrappers; it no longer carries its own lock,
revision, publication or review logic.

Three definition hooks keep People's existing output: `present` adds portrait
dimensions and credit to every returned record in one batched query, and
responsive sources to lists only, as before; the write and snapshot hooks also
receive the raw row so a
stored `appearance_override` is copied and snapshotted exactly as it stands,
and `media.fields` names the draft and published portrait usage fields so a
cleared portrait leaves no stale row. Result copy and the removal label come
from the module, and the store refuses to remove a record that still has
translations.

No People table, migration or stored value changed, so existing installations
need no data work.

Existing `/api/v1/team` and `/api/admin/team` paths, `/admin/team`, Team
labels, audit entities, REST operation IDs, and site-prefixed team MCP tool names
remain intact. These names are deployment contracts, not engine concepts. The
operation definitions come from `localizedRecordOperations`, so policy,
adapters and audit names stay one declaration.

## Adding People to a site whose baseline already has its index

`@carlinacms/module-people:0001` adds `team_locale_order_idx (locale,
sort_order)` to `team_members`. People's Drizzle schema declares that index, so
a site that generates its baseline from the current schema already has it, and
`carlinacms migrate` with the `apply` direction refuses the migration: its
preflight never replays over an existing index. That is the intended guard, not
a missing contract.

Such a site declares the identity under its own owner entry in
`carlinacms.schema.json`, with `"mode": "site-history"` and
`"adoptedMigrations": ["@carlinacms/module-people:0001"]`. Planning then
selects `adopt`: the migration's ordinary postflight verifies the index
(`locale` then `sort_order`, exactly those two columns) and the ledger row is
written without running the migration SQL. No adoption aggregate is needed,
because the aggregate exists to prove a multi-migration shape in one check and
People has a single migration. `pnpm migrations:verify` covers fresh apply,
rollback, the refusal and the adoption proof, including a malformed index.

## Boundary rules

- Engine code must not import `@carlinacms/module-people`.
- People must not import an installation's homepage, site composition, or seed code.
- Generic page rendering and editing must not branch on the persisted `team`
  block kind.
- Media and locale services consume application-runtime contributions rather
  than People tables.
- Site composition may depend on People and adapt its public query. People may
  depend only on engine and shared persistence contracts.

The boundary tests are in `tests/unit/package-boundaries.test.ts`; module,
query, compatibility, and People-free composition tests are in
`tests/unit/people-module.test.ts`.
