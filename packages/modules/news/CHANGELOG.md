# @carlinacms/module-news

## 0.10.0

### Minor Changes

- [#34](https://github.com/lukaszliniewicz/carlinacms/pull/34) [`2749a58`](https://github.com/lukaszliniewicz/carlinacms/commit/2749a58f84093a63008be803635633703ddee3f5) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Mark only conflicts that can clear as retryable, and close page address and
  scheduling gaps left by the page model work.

  MCP errors now say `retryable: true` for a conflict (409) only when the target
  changed after it was read, that is when the code ends in `changed` or
  `changed_elsewhere`; reading again and resending can then succeed. Refusals
  such as `redirects.source_live_page`, `redirects.source_exists`,
  `page.slug_taken`, `idempotency_conflict` or a module's bare `conflict` are
  no longer marked retryable, so an agent that follows the hint stops instead
  of repeating the call. Booking, Calendar, Consent and Payments still answer a
  stale version and a refused state alike with a bare `conflict`, and CRM's
  directory with `crm.record_conflict`; neither is retryable now, and the agent instructions say to read the target again and resend
  only if its version moved. Rate limits and server failures stay retryable,
  and `idempotency_busy` is resent with the same idempotency key, so it returns
  the first call's stored answer instead of running the operation twice (a
  server failure is not stored, so a resend after one runs the operation
  again); a
  disabled workflow and a coded `…database_not_configured` answer do not. Every MCP tool now passes
  the service's code on, whether the result carries it at the top or in its
  details, and services that answered a stale write without a code now give
  one (`page.changed_elsewhere`, `media.changed_elsewhere`,
  `site.configuration_changed_elsewhere`, the `record.*` codes of the
  collection store, `documentation.*`, `crm.*` and News codes). The agent
  instructions and `docs/agent-access.md` describe the hint.

  Publishing or scheduling a page whose address an active redirect leaves from
  is refused with `page.slug_redirected` among the publication issues, and a
  schedule that comes due after such a redirect was added waits with the
  reason instead of publishing a page nobody could reach. Publication, by hand
  or on schedule, locks the redirect table as the redirect writers do, after
  its page rows, so a redirect added at the same moment is either found or
  waits for the publication and is then refused. Redirect sources are
  read as routing reads them: a trailing slash or a percent-encoded spelling of
  a live page's address is refused as a redirect source, and finds the redirect
  when a page is created, translated, moved or published. A page address equal
  to a collection's route segment is refused on creation, translation and
  address change with `page.slug_collection_route`, translated in every
  interface language.

  A single-page save of a translation now recomputes its `outdated` status from
  its units, as a paired save does, so it clears once the outdated units are
  brought up to date instead of waiting for a change to structured content.
  A source change that touches no translatable unit (only shared values) no
  longer holds a translation outdated once it is saved again.

  News article scheduling and cancellation take the expected `scheduleVersion`,
  as pages do, and refuse a stale one with `page.schedule_changed_elsewhere`;
  cancelling when nothing is pending is refused with `page.not_scheduled`, as
  for pages. `news.article.list` and the News screen report the version. Sites and agents that
  schedule articles through REST or MCP must send it. A site that mounts its
  own cancellation route must parse the body with
  `cancelArticleScheduleBodySchema` from
  `@carlinacms/module-news/server/contracts` and pass `scheduleVersion` on: a
  route that passes only `lockVersion` has every cancellation refused as
  `page.schedule_changed_elsewhere`.

  Durable work handlers receive the worker's abort signal, so a long handler can
  stop when the process shuts down. A job abandoned because of it returns to the
  queue without counting the attempt, even if its lease ran out meanwhile,
  unless another worker has claimed it or dead-lettered it since; a handler's
  permanent failure still dead-letters the job while its lease holds. The context's `signal` is optional in
  the type, so code that calls a handler directly need not pass one.

  Migration: None.

### Patch Changes

- Updated dependencies [[`2749a58`](https://github.com/lukaszliniewicz/carlinacms/commit/2749a58f84093a63008be803635633703ddee3f5), [`abfc56e`](https://github.com/lukaszliniewicz/carlinacms/commit/abfc56e459d3cec02d94ffe9c03f5cf195feab30), [`f951eae`](https://github.com/lukaszliniewicz/carlinacms/commit/f951eaecbf4644851dd64f651f66f24556dcd203)]:
  - @carlinacms/sveltekit@0.10.0
  - @carlinacms/agent@0.10.0
  - @carlinacms/core@0.10.0

## 0.9.0

### Minor Changes

- [#22](https://github.com/lukaszliniewicz/carlinacms/pull/22) [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The News, People and Documentation modules now export REST route factories
  from their `server/rest` entry points: `createNewsApiRoutes`,
  `createPeopleApiRoutes` and `createDocumentationApiRoutes`. Each declares the
  routes and operation ids for the module's REST operations, invoking the same
  registered operations as the editor and the MCP tools, with the schemas the
  modules already use for MCP, optimistic locking in the body, and idempotency
  on mutations. `news.article.unpublish` gained the REST adapter
  `POST /api/v1/pages/{id}/unpublish-article` (`unpublishArticle`).

  `createEngineApiRoutes` accepts the new `moduleRoutes` option, a list of
  these bundles. The engine mounts their routes, checks every declared
  operation id against the registry and the routes given for it (no repeated
  id, no two ids on one method and path, no route that no declared id mounts,
  and no id the engine profile already mounts), and adds the ids to the OpenAPI
  manifest. A site selects a bundle only when it selects the module, so the
  default profile and the reference site are unchanged. The capabilities
  endpoint map stays limited to mounted routes: a site passes the same
  bundles as `moduleRoutes` in the MCP application, and the advertised module
  ids are derived from those bundles.

  No operation policy, scope or stored data changes.

  Migration: None.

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

### Patch Changes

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

- [#24](https://github.com/lukaszliniewicz/carlinacms/pull/24) [`587efa5`](https://github.com/lukaszliniewicz/carlinacms/commit/587efa51d1aff62040e74c1a0881d8399352afc8) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The packages now depend on drizzle-orm 0.45.4 (from 0.45.2), and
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

- Updated dependencies [[`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`fecd03d`](https://github.com/lukaszliniewicz/carlinacms/commit/fecd03d4c3914ae98ecc3f0ef4d17c079431a6dd), [`d474a36`](https://github.com/lukaszliniewicz/carlinacms/commit/d474a36f3861df6a60ff4a54f6fd4b051d555265), [`7c4b670`](https://github.com/lukaszliniewicz/carlinacms/commit/7c4b6705203756f5bd62fae904c430ac06e74552), [`587efa5`](https://github.com/lukaszliniewicz/carlinacms/commit/587efa51d1aff62040e74c1a0881d8399352afc8), [`0719ea4`](https://github.com/lukaszliniewicz/carlinacms/commit/0719ea4709a8cba0d1c1db601d63cf78f3da1e94), [`535adcf`](https://github.com/lukaszliniewicz/carlinacms/commit/535adcfae206d2db48126f816b41aa72928d322e), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`587efa5`](https://github.com/lukaszliniewicz/carlinacms/commit/587efa51d1aff62040e74c1a0881d8399352afc8), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`deeaf21`](https://github.com/lukaszliniewicz/carlinacms/commit/deeaf211018d859803a399ff8936174a69926574), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`78f7e9b`](https://github.com/lukaszliniewicz/carlinacms/commit/78f7e9b98b4dcd262c5655d39afae204355cfca3), [`f122e31`](https://github.com/lukaszliniewicz/carlinacms/commit/f122e318fa47e88e04579823e3e6d5e0e83aade6), [`587efa5`](https://github.com/lukaszliniewicz/carlinacms/commit/587efa51d1aff62040e74c1a0881d8399352afc8)]:
  - @carlinacms/core@0.9.0
  - @carlinacms/sveltekit@0.9.0
  - @carlinacms/agent@0.9.0

Versions before 0.8.2 were released privately.

## 0.8.2

### Patch Changes

- The modules' editor screens and frontend editing controls follow the
  interface language (English, Polish or German): reservations, calendar
  channels, consent documents, contact settings, the CRM, news, documentation
  and people. Their navigation entries are translated too. Public pages and the
  messages visitors see are unchanged and keep the site's content languages.

  Internal values are no longer shown to editors: lock and version counters in
  consent and the CRM, raw configuration words in CRM recovery messages, and
  "normalized" calendar events.

  Removed public API, with no known consumer outside the modules themselves:

  - Booking: the page that `./server/admin-reservations` loads,
    `BookingAdminReservationPage`, no longer has `locale` and `messages`.
  - Calendar: the `calendar.ui` message namespace and its exports
    (`calendarLocaleMessageKeys`, `CalendarLocaleMessageKey`,
    `CalendarLocaleMessages`, `defaultCalendarLocaleMessages`);
    `loadAdminCalendar` no longer takes `locale` or `messages`.
  - Payments: `paymentsMessages`.

  Contact's `editorNotice` gains `code: 'contact.settingsNotice'`
  (`contactEditorNoticeCode`), which the editor translates. The English fields
  stay for existing readers.

  The News and Documentation loaders accept `interfaceLanguage`. Pass
  `locals.interfaceLanguage` for a signed-in editor so that the editing links on
  public pages match the editor's language. Without it they stay English.

  Environment: None.

  Migration: None.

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

- Updated dependencies:
  - @carlinacms/core@0.8.2
  - @carlinacms/sveltekit@0.8.2
  - @carlinacms/agent@0.8.2
