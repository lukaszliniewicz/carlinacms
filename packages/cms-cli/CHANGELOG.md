# @carlinacms/cli

## 0.9.0

### Minor Changes

- [#23](https://github.com/lukaszliniewicz/carlinacms/pull/23) [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Agent credentials are now registry operations with MCP tools. Listing app
  passwords and OAuth grants, creating an app password, revoking an app password
  and revoking an OAuth grant with its tokens are the `credential.list`,
  `credential.create`, `credential.revoke` and `credential.oauth-grant.revoke`
  operations, behind the administrator-only `credentials:manage` scope and
  registered with the other core operation tools as `list_agent_credentials`,
  `create_app_password`, `revoke_app_password` and `revoke_oauth_grant`. They
  declare no REST adapter; the administration screen and MCP are the surfaces.
  Creating a credential is human-confirmed with an operator attestation, its
  token is returned once and never stored or logged (a replayed request says the
  token cannot be shown again, since not even the idempotency record keeps it),
  a credential created
  through MCP can never hold `credentials:manage`, and its scopes must be a
  subset of the calling credential's scopes and pass the role filter for the
  user it belongs to. Revoking the calling credential works and the result says
  so. Through MCP, a credential and its audit event commit in the same
  transaction as the idempotency record, so an interrupted call cannot leave a
  credential minted without a record that stops a retry minting another, and a
  revocation records the credential that made it. The agent-access
  administration screen now invokes these operations
  through the registry it is handed instead of writing the database itself.

  Site work: pass the operation registry as the second argument when mounting
  the screen, as the generated starter and reference site now do:
  `createAgentAccessAdminScreens(siteDefinition, getOperationRegistry())`.

  The `list_media` tool and REST media list now accept the media picker's
  filters: `query` searches original filenames and `mimeTypes` restricts the
  list to those MIME types (repeated `mime` or `mimeTypes` parameters and `q`
  on the REST list).

  Migration: None.

- [#30](https://github.com/lukaszliniewicz/carlinacms/pull/30) [`0719ea4`](https://github.com/lukaszliniewicz/carlinacms/commit/0719ea4709a8cba0d1c1db601d63cf78f3da1e94) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - A site served by one instance can run its queues inside the web process.

  A site lists its queues (media derivatives, scheduled page publication,
  durable work, and any a module adds, such as News's article worker) in
  `src/lib/site/server/workers.ts` with `configureSiteWorkers` from
  `@carlinacms/sveltekit/server/site-workers`, and sets `mode: 'inline'` or
  `mode: 'separate'`. In inline mode `createSiteHandle` starts every queue in
  the web process, restarts one that fails with a growing delay, and on
  `sveltekit:shutdown` stops claiming, waits for the jobs in hand (naming any
  still running after `shutdownTimeoutMs`, 25 seconds) and then closes the
  database pool. While inline workers run, the publication workers leave the
  pool open even without `closePool: false`. Worker
  scripts that import the site's application never start them.
  `CARLINACMS_WORKERS=inline|separate` overrides the declared mode at deploy
  time. `carlinacms create --preset card` writes inline mode; every other
  creation writes separate mode, so the worker processes run as before. The
  generated `docs/workers.md` states the limits: one instance, shutdown and
  leases, always-on hosts, derivative memory and CPU, and restarts.

  The media worker now hands a job back to the queue when it is stopped
  between two derivatives, without counting the attempt, instead of leaving it
  leased for 15 minutes. `runNewsPublicationWorker` accepts `closePool: false`.

  Existing sites keep separate mode and need no change. To switch a
  single-instance site to inline mode, copy `src/lib/site/server/workers.ts`
  from the starter (add the News queue if News is selected), import it from
  `src/lib/site/application.ts`, set `mode: 'inline'` or
  `CARLINACMS_WORKERS=inline`, deploy, and then stop and disable the worker
  units. To switch back, set `separate`, start the worker units and deploy.

  Migration: None.

- [#25](https://github.com/lukaszliniewicz/carlinacms/pull/25) [`535adcf`](https://github.com/lukaszliniewicz/carlinacms/commit/535adcfae206d2db48126f816b41aa72928d322e) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Booking's four operator-attested commands (requesting a cancellation,
  publishing a reservation policy, check-in and completion) now need a scope of
  their own, `booking:attest`, instead of `booking:write`. It is
  administrator-only, in no preset, labelled on the OAuth consent screen, and
  its access tokens last 15 minutes. A credential holding `booking:write` keeps
  every other Booking command but no longer sees those four tools.

  Module tools now reach a generated site. A contribution can declare its MCP
  tools through a new `mcpOperations` hook, and `SiteComposition` gains
  `registerMcpOperations`, which registers every contribution's tools. CRM,
  Consent, Booking, Payments and Calendar declare theirs, and the starter's MCP
  application calls it in the `domain` phase, so every action on those modules'
  admin screens is available to an administrator credential holding the
  module's scopes. Each of those contributions takes an `mcp` option, its
  module's MCP options, so an installation's `beforeInvoke` constraint applies
  to the tools the composition registers. No credential gains a scope, but an
  existing administrator credential that already holds module scopes reaches
  the module's tools once its site mounts them, so review those credentials
  first.

  `boundedArray(element, max, { min })` from
  `@carlinacms/sveltekit/server/api/bounded-array` refuses an over-long array
  with one issue before it parses any element, where zod's own `max` reports one
  issue per invalid element first. Its JSON Schema is the plain array's,
  `maxItems` and a required key included. Every limited array in the MCP input
  schemas now uses it.

  The CRM admin screen passes its `limit` and `interactionLimit` page sizes as
  numbers, so choosing 50 per page no longer fails with "Choose a supported page
  size".

  Site work: a credential that runs the four attested Booking commands needs
  `booking:attest` added. A site created from an earlier starter mounts module
  tools by adding a `registerModuleOperations` hook to
  `src/lib/site/server/mcp.ts` that calls
  `siteComposition.registerMcpOperations(server, credential, definition, registry)`
  when `phase === 'domain'`; a site that already calls a module's
  `register…McpOperations` by hand removes that call when it adds the hook, since
  the two would register each tool twice, and moves any `beforeInvoke` it passed
  there to the contribution's `mcp` option.

  Migration: None.

- [#28](https://github.com/lukaszliniewicz/carlinacms/pull/28) [`deeaf21`](https://github.com/lukaszliniewicz/carlinacms/commit/deeaf211018d859803a399ff8936174a69926574) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Pages gain the editorial controls they lacked.

  An editor creating a page now chooses its kind: the standard page, or a kind
  a page-editor profile for the `page` content type names for that choice with
  `creation: { label, description }`; `initialStructuredContent` there gives a
  new page of the kind its starting structured content, such as fixed
  collection items editors cannot add. Kinds offered this way must be
  hyphenated identifiers of at most 32 characters, as the creation API takes
  them. Existing profiles offer nothing new until they add `creation`. `page.create` (`create_source_page`,
  `POST /api/v1/page-groups`) accepts the chosen `kind`, and the site overview
  lists the choices as `creatablePageKinds`. A custom draft of an offered kind
  can be deleted, not only a standard page.

  A publisher can move a page to a new address in its language with
  `page.change-slug` (`change_page_slug`, `PUT /api/v1/pages/{id}/slug`, the
  "Page address" panel of the page editor). A live page's publication moves
  with it and a permanent redirect leads from the old address; redirects that
  led to the old address are pointed at the new one and menu links follow, so
  old links take one hop. Undoing a move removes the reverse redirect rather
  than creating a loop. An address held by another page, or by an active
  redirect, is refused with `page.slug_taken` or `page.slug_redirected`;
  creating a page or a translation at a redirected address is refused the same
  way, since the redirect would hide it. Other languages keep their addresses,
  and the home page's cannot change. Database redirects are now sent with
  `Cache-Control: no-store`, so no browser or cache keeps a redirect that a
  page moved back to an earlier address would turn into a loop.

  A publisher can schedule the saved draft of a page for publication with
  `page.schedule` (`schedule_page_publication`,
  `PUT /api/v1/pages/{id}/publication-schedule`) and cancel it with
  `page.cancel-schedule` (`cancel_page_publication_schedule`, `DELETE` on the
  same path), or from the "Scheduled publication" panel of the page editor. The
  draft is validated when it is scheduled and published as it was then. The
  time must carry an explicit offset; the editor sends the publisher's own.
  Publishing or unpublishing by hand cancels a pending schedule, and media the
  scheduled version shows stays protected from deletion until it is published
  or cancelled. Generated sites gain `scripts/publication-worker.ts` and
  `pnpm publication:worker`, which runs `runPagePublicationWorker` from
  `@carlinacms/sveltekit/server/page-publication-worker`; run it as a
  supervised process. It publishes at the page's current address. Kinds of a
  content type that a module routes itself (News articles) are left to the
  module; a module kind served at the page address, such as a contact page, is
  scheduled and moved like any page.

  The News publication worker now claims only article schedules and locks the
  article before its schedule, as every page writer does, and the News
  lifecycle cancels only a pending schedule, keeping completed ones as history.
  Deploy the web process and both workers from the same release: an older News
  worker would claim core page schedules it cannot publish.

  Administrators manage website languages on a new Languages screen
  (`/admin/languages`, the `languages` admin capability): add a language as a
  draft, follow its checklist, edit its interface messages beside the primary
  language's, make it live or return it to draft, and edit its names. The
  locale administration service now returns a `locales.…` code with each
  refusal.

  Migration: None.

### Patch Changes

- [#27](https://github.com/lukaszliniewicz/carlinacms/pull/27) [`d474a36`](https://github.com/lukaszliniewicz/carlinacms/commit/d474a36f3861df6a60ff4a54f6fd4b051d555265) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Collections: record types a site or module declares with `defineCollection`
  from `@carlinacms/core/collections` and lists in a module's `collections`.
  Records live in two new engine tables on the localized record store, with
  per-locale slugs that are unique among drafts and among publications, a
  fixed set of filter and sort columns and optional tags. The core operations
  `collection.catalogue`, `collection.list`, `collection.read`,
  `collection.create`, `collection.translate`, `collection.update`,
  `collection.reorder`, `collection.publish`, `collection.unpublish` and
  `collection.remove` take the collection id, follow the localized record
  policy (editors draft, publishers publish and unpublish, administrators
  remove with operator attestation), are mounted under `/api/v1/collections`
  and listed in OpenAPI, and have MCP tools on sites that declare a collection.
  `@carlinacms/sveltekit/server/collections` exports the public list and detail
  loaders and `createCollectionsRuntime()`, which adds routed records to the
  sitemap. See `docs/collections.md`.

  The localized record store gains optional, generic support used by
  collections: a scope that restricts a store to part of shared tables, slug
  uniqueness across drafts and publications, a publication projection,
  `unpublish`, the acting user's id on creation, and the write intent, actor
  and translation source in the input-validation context. Modules that do not
  use them are unchanged. Every localized record store now writes inside the
  API idempotency envelope's transaction when called through REST or MCP, so a
  record and its stored replay commit or roll back together.

  Migration: apply `@carlinacms/sveltekit:0008` to move the SvelteKit schema
  from version 8 to 9; it creates `collection_records` and
  `collection_publications`. A site-history installation generates the same
  tables from its Drizzle schema (`drizzle-kit generate`), applies its own
  migration, and adds `@carlinacms/sveltekit:0008` to `adoptedMigrations` in
  `carlinacms.schema.json` with schema version 9 there and in `package.json`.
  Rollback is refused while any collection record, publication or collection
  media usage remains.

- [#21](https://github.com/lukaszliniewicz/carlinacms/pull/21) [`bf7ac6f`](https://github.com/lukaszliniewicz/carlinacms/commit/bf7ac6f1f2c83a79c7a1a24ca9bf87b2fb32425a) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - A new site's quality gate no longer fails once its baselines pass their review
  date. An empty baseline accepts no finding, so its review date never expires;
  a baseline that still lists findings expires as before. The starter's four
  unused-dependency entries (`@better-auth/oauth-provider`, `prosemirror-model`,
  `prosemirror-state` and `sharp`) are declarations the site needs but never
  imports, so they move from the baseline to the site's Knip configuration and
  every starter baseline is empty. Sites created from 0.8.2 should make the
  same change by hand before 22 December 2026, copying no file: apply the
  expiry rule in `quality/baseline.mjs`, add the names the site still declares
  to `ignoreDependencies` in its `knip.json`, and remove only the matching
  entries from `quality/baselines/unused.json`. Copying the template's files
  would drop entries the site added itself.

- [#32](https://github.com/lukaszliniewicz/carlinacms/pull/32) [`f122e31`](https://github.com/lukaszliniewicz/carlinacms/commit/f122e318fa47e88e04579823e3e6d5e0e83aade6) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - A page schedule now carries a version, so two publishers cannot undo each
  other's schedule. Scheduling, rescheduling, cancelling, publishing by hand and
  a completed scheduled publication each raise it. `page.schedule`
  (`schedule_page_publication`, `PUT /api/v1/pages/{id}/publication-schedule`)
  and `page.cancel-schedule` (`cancel_page_publication_schedule`, `DELETE` on the
  same path) require the `scheduleVersion` the caller read from the page read
  tool or the page editor, and
  refuse a stale one with 409 `page.schedule_changed_elsewhere`, whose details
  carry `currentScheduleVersion`. A page that was never scheduled has version 0.
  Scheduling stays publisher work.

  The publication worker checks translation review again when a translation's
  schedule falls due, under the site's policy at that moment and the
  acknowledgement the publisher gave when scheduling. Units reviewed when the
  page was scheduled count as outdated if their source has changed since. A
  translation the policy now blocks is not published: the schedule records the
  reason and the worker retries it after its lease, so a publisher can resolve
  the review or cancel. A published translation records the source revision it
  was checked against. Schedules made before this release read as acknowledged,
  since they passed review when they were scheduled.

  Publication workers record a heartbeat in `worker_heartbeats` on every poll,
  naming their queue, worker and whether they run inline or as a process. The
  maintenance status (`get_maintenance_status`, the admin dashboard) reports
  `workers.publication.running` and every queue's last heartbeat, and raises an
  issue when schedules are pending and no publication worker has polled for two
  minutes. Inline sites can pass `runtime: 'inline'` in
  `src/lib/site/server/workers.ts`, as newly generated sites do.

  The News worker is now the core publication worker scoped to articles, with
  News audit naming and lifecycle hooks. It shares the core claim, so a
  rescheduled article is never published at its old time, and it refreshes
  media usages when it publishes. Archiving an article locks its pages before
  its schedules, as the worker does, and cancels only pending schedules. `runNewsPublicationWorker` and
  `runNewsPublicationCycle` keep their names; the options are the core
  worker's without its scope.

  Migration: apply `@carlinacms/sveltekit:0009` to move the SvelteKit schema
  from version 9 to 10; it adds `version` and `review_acknowledged` to
  `page_publication_schedules` and creates `worker_heartbeats`. A site-history
  installation generates the same columns and table from its Drizzle schema
  (`drizzle-kit generate`), applies its own migration, and adds
  `@carlinacms/sveltekit:0009` to `adoptedMigrations` in
  `carlinacms.schema.json` with schema version 10 there and in `package.json`.
  Rollback drops the counters and heartbeats, which earlier packages do not
  read. Deploy the web process and every worker from the same release: a process
  from an earlier release that is still running changes schedules without
  raising their version, so the check cannot see its changes. API and MCP clients that schedule or cancel pages must send
  `scheduleVersion`. Scheduling transactions run at `READ COMMITTED`, so a database
  server with binary logging must not force `binlog_format=STATEMENT`.

- [#24](https://github.com/lukaszliniewicz/carlinacms/pull/24) [`587efa5`](https://github.com/lukaszliniewicz/carlinacms/commit/587efa51d1aff62040e74c1a0881d8399352afc8) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - A site created with `carlinacms create` now starts on TypeScript 6.0.3,
  knip 6.55.0, svelte 5.60.2, drizzle-orm 0.45.4 and better-auth with
  `@better-auth/oauth-provider` 1.6.35, and its types and unused-code
  baselines record the new TypeScript and knip versions. Existing sites are
  unaffected. A site that moves to these versions updates the version recorded
  in `quality/baselines/types.json` and `quality/baselines/unused.json` with
  the pins and re-runs its quality gate, since each baseline accepts findings
  only from the exact tool version that recorded it.

  Migration: None.

Versions before 0.8.2 were released privately.

## 0.8.2

### Patch Changes

- `carlinacms doctor` accepts an existing site that records a legacy
  `carlinacms.features` creation profile. The profile counts as all the
  recipes it stood for, not only its last one, and a schema adoption list may
  be the start of the recipe's list: a site whose journal predates the later
  package migrations applies them through `carlinacms migrate` rather than
  adopting them. A gap, a reordering or an unknown id still fails. Before
  this, doctor failed such a site, and `carlinacms migrate plan`, which needs
  a healthy doctor, refused to run.

  Environment: None.

  Migration: None.

- A new site goes from `create` to a signed-in editor in four commands. The
  starter gains `pnpm run setup` (`scripts/setup.mjs`), which writes `.env`, starts
  the database in the starter's new `compose.yaml`, generates and applies the
  initial migration, creates the site baseline and seed content, and creates the
  first administrator. It refuses a database that is not on this machine and
  can be repeated. `create` prints the same sequence.

  Environment: None for existing sites. A new site needs Docker for the local
  database, or its own local `DATABASE_URL`.

  Migration: None. An existing site may copy `scripts/setup.mjs`,
  `compose.yaml` and the `setup` script entry; nothing requires it.

- The editing interface now has a language of its own, separate from the
  site's content languages: English, Polish or German, chosen per person.
  `createSiteHandle` resolves it from a saved choice, then the browser's
  languages, then English, and sets `locals.interfaceLanguage`; admin pages
  take it as their document language. The admin header offers the choice,
  which `POST /api/interface-language` saves in a cookie. The route is mounted
  with the engine's API routes and needs no sign-in.

  `loadAdminProfileLayout` returns `interfaceLanguage`. A site's public page
  loader passes it to the frontend editor for signed-in people only, and the
  anonymous projector removes it. The starter's
  `src/lib/site/server/load-public-page.ts` gains that line and `app.d.ts`
  types it. A site without the line gets the editor in English.

  The frontend editor, its toolbar, page panels, history, link dialog and the
  admin frame and menu are translated. Labels a site declares for its own
  fields and sections are not; the interface places them after a colon, as in
  "Edit: Call to action". The editor launcher on public pages follows the
  interface language unless the site passes its own `editLabel` or
  `adminLabel`.

  Marking words in rich text as another language opens a dialog instead of a
  browser prompt. It offers common languages by name, accepts any language
  code in its standard form, and edits or removes an existing mark.

  `HistoryDialog` no longer takes a `locale` prop: its dates follow the
  interface language. `MediaChoice` takes its four messages as a `text` prop
  instead of building them from `label`.

  Some English wording changed: "Translation language" for "Target language",
  "Add block" for "Add element", and "still published" for "still live".

  Environment: None.

  Migration: None. Installations built from the starter should add the
  `interfaceLanguage` line to their public page loader to translate the
  frontend editor.

- A third role, publisher, sits between editor and administrator. A publisher
  may do everything an editor may, and publish and unpublish pages and page
  pairs, News articles (including scheduling and archiving) and People. Users,
  design, brand, menus, site settings, deleting drafts, restoring old
  versions, removing People and the Consent and Booking configuration stay
  with administrators, and so do administrator-only fields and SVG uploads.

  The users screen can invite a publisher and change a role to publisher.
  Publishing controls in the page editor, the page list, the frontend
  editing toolbar, News and People appear for publishers; they take a new
  `canPublish` prop or load field, which falls back to `isAdmin`, so
  installations that pass only `isAdmin` behave as before. `AdminShell` takes
  `canPublish` for navigation items with the `publisher` role.

  `requireEditor` admits publishers and returns `canPublish`; the new
  `requirePublisher` refuses everyone else. The operation registry and MCP
  compare roles by rank, and `OperationRole` gains `'publisher'`. API keys and
  OAuth grants of a publisher keep `content:publish` and no other
  administrator scope. The agent credential preset formerly called
  `publisher`, which also granted user management, is now `full-content` and
  is labelled "Full access".

  Environment: None.

  Migration: None. Roles are stored as text.

- Each private-domain module is now one recipe, and `carlinacms add <recipe>`
  applies it to an existing site. A recipe carries the module's dependency,
  registry entry, schema export, migration adoption, environment example and
  routes. `create --with` keeps its profile names and also accepts recipe names,
  `create --preset card|content` is added (both sets are empty for now), and
  `doctor` verifies the recorded recipes. The command writes files only; it never
  installs packages or migrates a database. The overlay chain is removed.

  Environment: None.

  Migration: None. A site records its recipes under `carlinacms.recipes` in
  `package.json`; the earlier `carlinacms.features` record is still read and is
  converted the first time `add` runs on that site. A site created before this
  release has files that differ from the recorded recipes, so `add` on it needs
  `--force` after you have reviewed the diff.

- The full page editor no longer fails with HTTP 500 ("Schema is missing its
  top node type") in a production build whose server bundle held two copies of
  `prosemirror-model`. Vite inlines a dependency the site cannot resolve and
  leaves one it can resolve external, so a site that declares only some
  ProseMirror packages got both, and adapter-node then bundled a second copy.
  `@carlinacms/sveltekit/vite` now exports `carlinaCmsSsrNoExternal`, which
  keeps the whole ProseMirror runtime in Vite's server build. The starter uses
  it. Existing sites should add
  `ssr: { noExternal: [...carlinaCmsSsrNoExternal] }` to `vite.config.ts`,
  beside `carlinaCmsCodeSplitting()`; a site whose full page editor already
  works in production is not broken, but the setting makes its build
  independent of which ProseMirror packages it declares.

  Environment: None.

  Migration: None.
