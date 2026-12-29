# @carlinacms/core

## 0.18.0

### Minor Changes

- [#121](https://github.com/lukaszliniewicz/carlinacms/pull/121) [`500503d`](https://github.com/lukaszliniewicz/carlinacms/commit/500503d973668656eadd4ea7823ee4fb688248aa) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - You decide what a connected app may do, whatever it asks for. The screen that
  authorises an app now lists every permission your account may grant, even when
  the app requests a fixed few, and marks the ones it asked for. Only everyday
  content work starts ticked. When an app you connected before asks for more, your
  earlier choice is ticked instead.
  
  Under Agent access, "Change permissions" adds or removes permissions of a
  connected app without a new sign-in. A removal counts from the app's next
  request. After an addition the app renews its access once, so permissions that
  publish, delete or touch payments still last 15 minutes at a time. Only the
  person who connected an app can add to it, and agents have no tool for this.
  
  The list of permissions for an app password now describes each one. Before,
  several that change or delete things were described as reading.
  
  Migration: None for connected apps, which keep their permissions. A site with
  its own consent screen can no longer grant administrator permissions, such as
  publishing, bookings or payments, through that screen: it might start with
  everything ticked, and since 0.17.0 many apps ask for everything. Use the
  platform's screen, or follow "Connecting a client with OAuth" in
  `docs/agent-access.md`.

- [#123](https://github.com/lukaszliniewicz/carlinacms/pull/123) [`b78cadd`](https://github.com/lukaszliniewicz/carlinacms/commit/b78cadd70545062509757e967193a4bffe08ecf5) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Saving a page now says which markup the clean-up removed, and "Revert to
  published" restores the published blocks.
  
  - A save, publish or pair save whose clean-up removes an element, a class or an
    attribute returns `removedMarkup`, one coded entry per block
    (`page.markup_removed` or `page.block_taken_apart`), and its result code says
    so (for example `page.draft_saved_markup_removed`). The editors, REST and MCP
    show it, and page validation reports it without saving.
  - A save that would take apart a block already on the page is refused with 422
    `page.markup_removal_unacknowledged`. Send `acknowledgeRemovedMarkup: true` to
    save anyway; the editors offer a button for it. An integration that rewrites
    such blocks needs to send it. New pages and new blocks are never refused for
    this.
  - A block that a save leaves unchanged keeps its layout, even when no registered
    block declares it. The visual editor writes blocks nobody touched back as they
    were loaded, and holds a block it has no editor for as a sealed block that can
    be moved and deleted. It used to flatten the one and drop classes from the
    other.
  - Reverting to the published page and restoring a version bring back the blocks
    as they were published. When a version holds markup a draft may not hold, such
    as a script, the answer is `page.version_restored_without_markup` and names the
    blocks.
  - The `markup` of blocks a site registers now counts in the clean-up. The
    registry refuses a declaration that names an element or attribute a page may
    not hold, such as `script` or `onclick`.
  - Code blocks keep `data-content-block="code"`, as the block's guidance asks.
  - New sites' `db:seed` prints seeded markup that an edit would remove. An
    existing site can add
    `reportSeededMarkup(pages, siteCmsRegistry)` from
    `@carlinacms/sveltekit/server/content/seed-markup` to its `scripts/seed.ts`.
  
  Migration: None.

## 0.17.0

No changes in this release.

## 0.16.0

### Minor Changes

- [#112](https://github.com/lukaszliniewicz/carlinacms/pull/112) [`4fa3876`](https://github.com/lukaszliniewicz/carlinacms/commit/4fa387619c5a2d25178b24426dfb084a8798b712) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The Theme screen sets a whole palette with one slider. It starts at the hue of
  the site's main colour, changes the editable base colours in light and dark, and
  puts the old ones back on request. Success, warning and danger colours stay as
  they are. The preview now shows the accent colour too.
  
  `@carlinacms/core/theme-palette` adds `huePaletteValues`, the palette for a
  theme's editable colours, and `colorHue`, the hue of a colour.
  
  In the administration, sliders no longer sit in a text field's box, colour
  swatches keep their size, and the language menu matches the buttons beside it.
  The starter's skip link uses the site's font on every page.
  
  Migration: None. A theme with a fixed brand palette can lock `color.primary`,
  which leaves the slider out.

- [#110](https://github.com/lukaszliniewicz/carlinacms/pull/110) [`d8a7b57`](https://github.com/lukaszliniewicz/carlinacms/commit/d8a7b5779cdd1452650b076f0f4a7978edacf682) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - New sites start from a lighter default design: a white page, headings in the
  margin beside their text, one colour for links and square corners, set in Source
  Sans 3. A page with a picture has its heading on it. The page keeps this layout
  while it is edited. The starter offers only
  theme settings its styles use, now including text size, line height, heading
  weight, type scale and border width. Its error page is styled, its footer shows
  the footer menu, and its header links to every active language by name.
  
  `createHuePalette` from `@carlinacms/core/theme-palette` makes a light and dark
  palette from one hue, with text that stays readable at every hue.
  `createBaseThemeDefinition` uses it, with blue, for colours a site does not set,
  and its default corners are smaller and headings lighter.
  
  Migration: None. A site that sets its own `defaults` keeps its look. One that
  relied on the old default colours, corner radii, heading weight or line height
  can write those values into its theme definition.

## 0.15.2

No changes in this release.

## 0.15.1

No changes in this release.

## 0.15.0

No changes in this release.

## 0.14.2

No changes in this release.

## 0.14.1

No changes in this release.

## 0.14.0

### Minor Changes

- [#89](https://github.com/lukaszliniewicz/carlinacms/pull/89) [`3395673`](https://github.com/lukaszliniewicz/carlinacms/commit/33956732085f17535ee9949c66edf8099c5b0b12) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The interface messages gain the public chrome labels a site needs in every
  language: `skipToContent`, `footerNavigation`, and `themeUseLight`,
  `themeUseDark` and `themeUseSystem` for the theme toggle, with English and
  German text. `themeToggleLabels(messages)` from
  `@carlinacms/sveltekit/i18n/messages` gives `ThemeToggle` its labels, and the
  engine's `SiteHeader` uses it. `ThemeToggle` titles its button with the label
  when no titles are given, so a translated label no longer carries an English
  suffix.
  
  `setContentRendererMessages(() => data.messages)` from
  `@carlinacms/sveltekit/content/content-renderer-labels` gives every
  `ContentRenderer` below it the media viewer, code block and diagram labels of
  the page's language, so a body rendered through `EditableRichText` now
  follows it too. A label passed to `ContentRenderer` replaces only its own
  field; the others keep the page's language.
  
  Sites created from the CLI template label their header, skip link and theme
  toggle from the page's messages, and their locale layout calls
  `setContentRendererMessages`.
  
  A stored message catalogue that lacks a key the engine added later takes the
  built-in text for that key instead of failing the page, as module messages
  already did. A key with no text anywhere still refuses.
  
  Site work: pass `messages` to the site's header and footer and use these keys
  for the landmarks, the skip link and the theme toggle; call
  `setContentRendererMessages` in the locale layout; run `pnpm db:seed` so the
  new labels appear among the language's messages in the admin. The upgrade
  guide shows each step.
  
  Migration: None.

## 0.13.1

No changes in this release.

## 0.13.0

### Minor Changes

- [#73](https://github.com/lukaszliniewicz/carlinacms/pull/73) [`d163a39`](https://github.com/lukaszliniewicz/carlinacms/commit/d163a39dabdefa08ed8b2528a1cb6c7997f5b33a) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Raise `engines` to `^24.15.0 || >=26.0.0` in every published package and move
  the runtime dependencies to their current minors: MCP SDK 2.6.0, nodemailer
  10, devalue 6, jsdom 31, `@lucide/svelte` 1.94, ProseMirror, mysql2, sharp,
  sanitize-html, altcha, google-auth-library and libphonenumber-js. nodemailer
  10 ships its own types, so `@types/nodemailer` leaves the dependency tree.
  
  The MCP SDK 2.x line is the stable release of the API the packages already
  use, with no import changes. A call to an unknown tool now fails with a
  JSON-RPC protocol error (Invalid params, -32602) instead of returning a tool
  result with `isError`; a client that inspects `isError` for that case handles
  the error instead.
  
  Site work: run Node 24.15 or later, or Node 26 or later, and reinstall. Node 22
  is no longer supported. Site tests move to Vitest 5 and jsdom 31 as the
  test-stack note describes. Svelte stays on 5.60.2 for this release: Svelte
  5.62 deprecates `use:` actions, `class:` directives and runes-mode `{@const}`,
  which the package sources still use, so its move waits for that migration.
  
  Migration: None.

### Patch Changes

- [#71](https://github.com/lukaszliniewicz/carlinacms/pull/71) [`538d06f`](https://github.com/lukaszliniewicz/carlinacms/commit/538d06f79bbb711eacfafda798638aac20e95769) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - A page-editor profile's creation label now takes translations. `creation.labels`
  accepts interface language codes beside `creation.label`, the same way a
  surface, field, enum option, collection or data block does, and the new-page
  chooser shows the label for the editor's interface language. The reference site
  declares German and Polish for its feature-overview choice.
  
  Site work: none required. A site that wants a translated choice adds `labels`
  to the profile's `creation` entry.
  
  Migration: None.

- [#71](https://github.com/lukaszliniewicz/carlinacms/pull/71) [`538d06f`](https://github.com/lukaszliniewicz/carlinacms/commit/538d06f79bbb711eacfafda798638aac20e95769) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - REST omission reasons now distinguish operations that need more than the
  module-wide explanation. A module keeps its single reason where it is true for
  every operation, and an operation that also requires an explicit operator
  attestation says so, since its MCP tool is the adapter that carries the
  attestation field. The app-password creation reason names its attestation too.
  The transport parity suite now requires a non-empty reason for every omitted
  transport and an attestation mention for every attested operation without REST.
  
  Site work: none required.
  
  Migration: None.

## 0.12.1

## 0.12.0

### Minor Changes

- [#58](https://github.com/lukaszliniewicz/carlinacms/pull/58) [`6f95202`](https://github.com/lukaszliniewicz/carlinacms/commit/6f95202e3071c75776bed8c5ec8d63e35bc2234a) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Editors see a site's own wording in their interface language. Editable
  surfaces, their fields, collection items and enum options accept translations
  beside their default wording (`labels`, `descriptions`, `itemLabels`, keyed by
  language code), and the page editor, the in-place editor, the collection
  editor and the structured field editor use them, including in the messages
  that name a field. Registration refuses a translation that is blank or not
  keyed by a language code. A surface's `agentGuidance` is no longer shown to
  editors; agents still read it.

  "Full editor" opens the page being edited. On a source page that has a
  translation it opened the translation; it now does so only from the paired
  translation view, where the page being edited is the translation.

  Editor wording is plainer in English, German and Polish: an upload reports
  "File uploaded." in the interface language, Openverse imports report their
  result in it too, "managed" sections and the palette category are
  "automatic", the block palette has no label above its title, and a data
  block's preview names a choice by its label rather than its stored value. The
  media picker's status line keeps the editor's colours instead of taking a
  site's `.form-status` colour, and an error shows in the error colour only when
  it is one.

  Choosing a different image no longer keeps the previous image's description:
  the new image brings its media-library description, or none, for the editor to
  write. A publication error summary no longer rearranges the in-place toolbar
  and takes less of the screen. History says when a published page has no
  recorded versions because it was published before they were kept. Text edited
  in place keeps the site's paragraph spacing, and every rich text editor sets
  the white-space handling ProseMirror needs.

  Site work: none required. To translate a site's editor wording, add `labels`
  and `descriptions` to its surfaces as `docs/implementation-authoring.md`
  shows.

  Migration: None.

- [#62](https://github.com/lukaszliniewicz/carlinacms/pull/62) [`5aa6a4b`](https://github.com/lukaszliniewicz/carlinacms/commit/5aa6a4b08fa80148c285a60a1ee3225e407ed834) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Navigation, languages, redirects and media now change through registry
  operations, so their screens, REST routes and MCP tools share one policy and
  one validation path. The operations are `navigation.read`,
  `navigation.item.add`, `navigation.item.update`, `navigation.item.move`,
  `navigation.item.remove`, `locale.list`, `locale.messages.read`,
  `locale.create`, `locale.update`, `locale.messages.update`, `redirect.list`,
  `redirect.create`, `redirect.update`, `redirect.remove`, `media.list`, `media.read`,
  `media.upload`, `media.update`, `media.delete`, `media.openverse.search` and
  `media.openverse.import`.

  Every media, navigation, language and redirect MCP tool keeps its name and
  input shape, apart from `delete_media`, which now requires
  `operatorAttested: true`, and now also has a REST route under `/api/v1/site`
  or `/api/v1/media`. Upload stays MCP-only and the administration route, because
  the v1 REST profile has no binary-body convention; its omission reason names
  that route. Navigation, language and redirect commands are administrator
  operations with `site:write`; their reads stay editor level, as the existing
  read tools were. Media reads are editor operations with `media:read`, and media
  writes editor operations with `media:write`; the Openverse search is a read
  and the import is a write.

  Deleting media is an administrator operation with the `content:delete` scope
  and an operator attestation. MCP and REST both refuse it without
  `operatorAttested: true`, and the audit record keeps that statement. An
  existing administrator credential made from the `editor` or `full-content`
  preset loses `delete_media` until `content:delete` is granted. The
  media screen's delete action checks the administrator at its outer guard, and
  the collection publish, unpublish and removal actions check publisher or
  administrator directly. The revisions screen now lets an editor read a page's
  history; restoring a revision remains administrator. The News archive,
  unpublish, schedule and cancel-schedule actions check publisher, and the
  Documentation configuration action checks administrator.

  An editor credential holding every scope is offered exactly the operations
  whose role is editor, and the control panel map now records operations rather
  than tool names. A new dependency rule keeps the administration screen and
  media route modules from importing the mutating services again, and the
  mapped UI action names are checked against the actions the router mounts.

  Site work: pass the operation registry to `createMediaAdminScreens` and
  `createMediaApiRoutes`; generated sites already call
  `createMediaAdminScreens(getOperationRegistry())` and
  `createMediaApiRoutes(getOperationRegistry())`, so a copied mount file needs
  the same change. A caller that deletes media must send
  `operatorAttested: true`, and a REST caller sends it in the
  `DELETE /api/v1/media/{id}` body.
  Credentials that should import Openverse need `media:write`; searching
  only needs `media:read`. `content:delete` stays out of every default
  preset and must be selected deliberately for an administrator credential.
  The new REST routes join the default OpenAPI manifest; a site that copies the
  manifest adds the operation ids it mounts. Code that invokes `redirect.save`
  through the operation registry invokes `redirect.create` for a new redirect
  and `redirect.update` for an existing one instead; the MCP tools
  `add_redirect` and `update_redirect` keep their names.

  Migration: None.

### Patch Changes

- [#63](https://github.com/lukaszliniewicz/carlinacms/pull/63) [`d5be0cb`](https://github.com/lukaszliniewicz/carlinacms/commit/d5be0cbf63267e472f89e83babe090d15ea48be0) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - A generated site's `/admin` now hydrates under `pnpm dev`.
  `@carlinacms/sveltekit/vite` exports `carlinaCms()`, a Vite plugin that
  excludes every `@carlinacms/*` dependency from dependency pre-bundling and
  keeps the ProseMirror runtime in the server build. Vite cannot pre-bundle a
  component whose imports are relative or whose state lives in a rune module,
  so without the plugin the dependency scan fails and the admin chunks answer 504. The starter's `vite.config.ts` already uses the plugin; `ssr.noExternal`
  is no longer written by hand. The other exports, `carlinaCmsCodeSplitting`
  and `carlinaCmsSsrNoExternal`, are unchanged.

  `carlinacms create --preset content` now writes a posts collection: a
  site-declared `defineCollection` with no module, migration or admin screen of
  its own, localized labels and copy, and public list and detail routes under
  `/[locale]/posts`. The admin collection screens and the REST and MCP
  operations come from the engine. The preset summary states this. The content
  preset runs its queues inside the web process, like the card preset, so a
  single-instance site stays one process.

  `carlinacms add <recipe> --force` reports each file it replaces, grouped by
  recipe, and warns to commit first before it writes. It also names files and
  dependencies the refreshed recipes no longer use, without deleting them, and
  says when no file differs. The site records the last recipe output in
  `package.json` (`carlinacms.recipeOutput`) so a later train can name what it
  retired.

  `carlinacms upgrade` lists recorded recipe files that differ from the CLI's
  recipe output and names the refresh command. Its applied plan is written to
  `node_modules/.cache/carlinacms/carlinacms-upgrade-plan.json` and the path is
  printed, so it no longer lands unformatted in the site root. The moved-import
  check now matches only `require` and `vi.mock` family positions instead of any
  string literal, so a package name in a test fixture no longer makes
  `upgrade --apply` exit 1.

  `carlinacms doctor` and `upgrade --apply` treat a missing migration journal
  as a warning naming `pnpm run setup` when the site has generated no migrations
  at all; SQL files without a journal remain an error.

  Every published package now ships its `CHANGELOG.md`. The starter has a
  `start` script, `node --env-file-if-exists=.env build`, so a production
  server loads `.env` and `/healthz` can answer; the generated run instructions
  and the starter README use `pnpm start`.

  ## Site work

  Add `carlinaCms()` to the plugins in `vite.config.ts` once:

  ```ts
  import { carlinaCms } from '@carlinacms/sveltekit/vite';

  export default defineConfig({
    plugins: [sveltekit(), carlinaCms()]
  });
  ```

  The plugin sets the CMS dependency exclusion and the ProseMirror server list
  itself, so the separate `ssr.noExternal: [...carlinaCmsSsrNoExternal]` line is
  no longer needed. After this change, further Vite settings of this kind ship
  with the package.

  Sites created before 0.11.0 that still carry copied Booking, Payments or
  Consent route files adopt the current package factories with
  `carlinacms add <recipe> --force` after committing their work; the command
  lists every file it replaces and the files and dependencies the refreshed
  recipes no longer use. The upgrade guide describes this.

  Migration: None.

## 0.11.0

### Minor Changes

- [#42](https://github.com/lukaszliniewicz/carlinacms/pull/42) [`d527bd1`](https://github.com/lukaszliniewicz/carlinacms/commit/d527bd13ed00cb64dc9cd7176ea6627d364b692e) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The CRM, Booking, Payments and Calendar capability contracts have left
  `@carlinacms/core`. Their source now lives in `@carlinacms/domain-contracts`,
  and core no longer exports them: the `@carlinacms/core/private-domain-capabilities`
  and `@carlinacms/core/calendar-channel-capabilities` entry points are gone, and
  the core root no longer re-exports their names. Core keeps the generic
  capability mechanism (`@carlinacms/core/capabilities`) and the data-subject
  retention contract (`@carlinacms/core/data-subject-retention`). No contract,
  value, identity or wire limit changes, and there is no re-export left in core.
  A boundary test keeps CRM, Booking, Payments and Calendar identifiers out of
  core's source.

  Site work, which `carlinacms upgrade` performs once the CLI of this release is
  installed (once the first `upgrade --to <version> --apply` has installed it, run `upgrade --to <version>` again to preview the rewrites, then again with `--apply`):

  - `@carlinacms/core/private-domain-capabilities`: data-subject retention names
    move to `@carlinacms/core/data-subject-retention`, every other name to
    `@carlinacms/domain-contracts`. A declaration that mixes both is split.
  - `@carlinacms/core/calendar-channel-capabilities` becomes
    `@carlinacms/domain-contracts/calendar-channel-capabilities`.
  - CRM, Booking, Payments and Calendar names imported from `@carlinacms/core`
    move to `@carlinacms/domain-contracts`.
  - `import('…').Name` type queries move by their member.
  - A site that now imports `@carlinacms/domain-contracts` gets it as an exact
    dependency.

  It reports, and leaves to the site, a namespace import whose members moved, a
  bare or destructured `import()` and a `vi.mock()` of a moved specifier, a
  default import and a declaration with comments inside its braces.

  Migration: None.

- [#40](https://github.com/lukaszliniewicz/carlinacms/pull/40) [`efcd07e`](https://github.com/lukaszliniewicz/carlinacms/commit/efcd07e6c7feb2766d1ac61c75129fdb5dcdd97a) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The data-subject retention contract has its own core entry point,
  `@carlinacms/core/data-subject-retention`, and is no longer exported from
  `@carlinacms/core/private-domain-capabilities`. The engine's retention
  coordinator, the privacy audit and review-token boundaries and every module
  participant import it from there. Its wire limits are exported as
  `dataSubjectRetentionBounds`; `privateDomainBounds` keeps the same keys and
  values.

  A new package, `@carlinacms/domain-contracts`, joins the release train. It is
  the home of the CRM, Booking, Payments and Calendar capability contracts that
  are leaving `@carlinacms/core`, depends only on core and is installed only with
  the modules and integrations that use it. Engine packages never import it.

  `carlinacms upgrade` now rewrites a site's imports of modules that moved
  between packages, for targets from the release that made each move. It changes
  static `import` and `export` declarations and `import('…').Name` type queries,
  splits a declaration that mixes moved and unmoved names, adds a newly needed
  package at the target version, and reports what it cannot rewrite safely with
  its file and line. Upgrading from an older CLI takes a second `upgrade` run
  once the new train is installed.

  Site work: import the data-subject retention names (the `DataSubject*` and
  `*Retention*` contracts, `dataSubjectRetentionCapability`,
  `dataSubjectIdentityCapability`, `dataSubjectRetentionParticipantCollection`
  and their helpers) from `@carlinacms/core/data-subject-retention`;
  `carlinacms upgrade` rewrites these imports.

  Migration: None.

- [#52](https://github.com/lukaszliniewicz/carlinacms/pull/52) [`9c95e25`](https://github.com/lukaszliniewicz/carlinacms/commit/9c95e25e0c125ae22a728f6bd232bed782b6e902) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Stale versions get their own error codes, a missing database one code, the
  first redirect no longer races a publication, and worker shutdown reaches
  provider calls.

  A stale version is no longer answered with the bare `conflict` that a refused
  state gets. Booking's administration answers `booking.changed_elsewhere`; its
  cancellation preview and request and its payment-hold path keep `conflict` on
  purpose, because money moves there. Calendar answers
  `calendar.changed_elsewhere`, Consent `consent.changed_elsewhere`, Payments
  `payments.changed_elsewhere` and CRM's administration `crm.record_changed`,
  all with status 409. They end in `changed_elsewhere` or `changed`, so an MCP
  agent is told `retryable: true` and can read the record again and resend. A
  refused state, a reused key or a kind change keeps `conflict` (CRM:
  `crm.record_conflict`), not retryable, and where the operation checks state
  before the version a state refusal that applies with a stale version is
  reported. The repositories answer with a new `changed` result (Booking,
  Calendar and Payments), a `changed` write outcome (Consent) or a `reason` on
  the directory failure (CRM, where `@carlinacms/domain-contracts` keeps its
  `conflict`). Payments' cancellation port still reports a stale lock as
  `conflict`, as before.

  Every service that answered "The database is not configured." without a code
  now carries `database_not_configured` (in `details.code` where its results
  have no code field), a 503 that is not retryable. This covers site
  configuration, maintenance, media usage repair, Openverse import, the records
  store, News and Documentation.

  Publishing a page, scheduled or not, changing a page's address and creating
  or changing a redirect now take one named lock (`GET_LOCK`) on their
  transaction's own connection, released after commit or rollback, so the first
  redirect of an installation can no longer be added while the page it hides
  goes live. A guarded service called inside another one does not nest: it takes
  its own connection and transaction, so it reads current rows, and the
  idempotency envelope admits only half the pool's connections at once (never
  all of them), so the work inside an envelope always has a connection to take.
  `withNamedLockTransaction` in
  `@carlinacms/sveltekit/server/db/named-lock` is available to any code that
  decides on rows which may not exist yet. News uses the engine's
  `staleScheduleVersion` instead of its own copy. A redirect from another
  spelling of a live address (a trailing slash, percent-encoded characters) is
  still refused on every site, including one that redirects those spellings
  itself; the refusal now says so in every interface language.

  Calendar and Booking pass the durable job's abort signal to their provider
  calls. `CalendarChannelExecutionContext`, the Google Calendar client's `sync`,
  `publish` and `cancelPublication`, the iCalendar feed client's `read` and the
  transactional mail port's `sendTransactional` take an optional `signal`; a
  shutdown cancels a slow request, and the job is handed back without counting
  the attempt. The SMTP adapter cannot take back a command in flight and only
  refuses to start a send once the signal has aborted.

  Site work: code that tests a Booking, Calendar, Consent or Payments result for
  `code === 'conflict'` to mean "changed or refused" also tests for the new code
  (booking pages, payment routes and MCP tools of a site that mapped `conflict`
  to a status or message). A custom Booking, Calendar or Payments repository
  may return the new `changed` result; a custom Consent catalogue repository the
  `{ outcome: 'changed' }` value in place of a record.

  Migration: None.

- [#48](https://github.com/lukaszliniewicz/carlinacms/pull/48) [`cb9e6ff`](https://github.com/lukaszliniewicz/carlinacms/commit/cb9e6ff3dbf166317a098652e08dafdf05ce0ba8) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The deprecated compatibility names are gone. `@carlinacms/core/content-types` no
  longer exports the `Locale` alias (use `LocaleCode`) or the
  `TranslationFieldKey` alias (use `TranslationFieldPath`);
  `@carlinacms/core/media-localization` no longer exports the
  `LegacyMediaAltFields` type, though the `altEn` and `altDe` columns it described
  keep being read and mirrored; `isLocalImageSource` is gone from
  `@carlinacms/sveltekit/server/content/sanitize` (use `isLocalMediaSource`); and
  `RegularPage` no longer accepts the `structuredEditor` snippet, nor does
  `@carlinacms/sveltekit/editor/structured-surfaces` export
  `StructuredEditorContext`. `RegularPage` always renders its own structured
  editor, and a site that built in-place editing through the snippet uses the edit
  primitives instead.

  Site work: rename `Locale` to `LocaleCode` and `TranslationFieldKey` to
  `TranslationFieldPath` in the site's source (`import { LocaleCode as Locale }`
  keeps a file unchanged), and move any `structuredEditor` snippet to the edit
  primitives. `carlinacms upgrade` does not rewrite these.

  Migration: None.

## 0.10.0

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

- [#29](https://github.com/lukaszliniewicz/carlinacms/pull/29) [`fecd03d`](https://github.com/lukaszliniewicz/carlinacms/commit/fecd03d4c3914ae98ecc3f0ef4d17c079431a6dd) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Collections get admin screens: a sidebar entry per collection, a list of one
  language's records with their state and manual ordering, and an editor that
  creates a record on its first save and then saves, publishes, translates,
  unpublishes and removes it through the collection operations. The editor's
  save covers both `collection.create` and `collection.update`.

  A new `reference` field kind names one page or collection record, declared
  with its `targets`. It works in collections, page surfaces and data blocks;
  every write path refuses a missing target with `reference_not_found`, and the
  editor offers a picker fed by `GET /api/admin/reference-targets`. Public
  reads resolve references in the reading language into
  `PublicCollectionRecord.references`, `PageContent.references` and a data
  block component's `references` prop, keyed by `referenceKey`; an unpublished
  target resolves to `null`. Data block components now always receive
  `references`; a site passes the page's references to `setDataBlockRendering`.

  `@carlinacms/sveltekit/server/collections/public` and
  `@carlinacms/sveltekit/server/collections/route` are narrow entry points for
  site code; `loadCollectionRoute` serves a routed collection's detail page with
  page-shaped SEO data. See `docs/collections.md`.

  Migration: None.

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

- [#26](https://github.com/lukaszliniewicz/carlinacms/pull/26) [`7c4b670`](https://github.com/lukaszliniewicz/carlinacms/commit/7c4b6705203756f5bd62fae904c430ac06e74552) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Editors can now place custom blocks that a site declares. A data block is a
  `BlockDefinition` with `fields` in the editable-surface field kinds, declared
  with `defineDataBlock` from `@carlinacms/core/data-blocks`. The page HTML
  stores it as one empty `section.data-content-block` carrying its kind, schema
  version and values as JSON (`serializeDataBlock`, `splitDataBlocks`).
  Editors place it from the palette and fill it in through a generated form;
  every page write path (admin, frontend editor, REST and MCP) validates its
  values against the schema, and `list_block_types` describes its fields. The
  site renders it by calling `setDataBlockRendering` from
  `@carlinacms/sveltekit/content/data-block-rendering` with a component for
  each renderer adapter; `ContentRenderer` and the editor preview both use it.
  Image values arrive resolved as `page.blockMedia`. A data block's values are
  published in the page HTML, so every field must be readable publicly and
  either writable by editors or code-owned; the registry refuses any other
  field at start.

  A page kind's `PageEditorProfileDefinition` may now list `allowedBlocks`
  (persisted block kinds, including `paragraph`). The palette, toolbar, paste,
  import and the server enforce it; the server answers a disallowed or invalid
  block with `page.blocks_invalid` and `blockIssues`. Blocks a page already
  holds stay accepted, so restricting a page kind never blocks saving an
  existing page. A rich-text surface field's existing `allowedBlocks` is now
  enforced the same way and must name registered blocks other than data
  blocks, which the registry checks at start; data blocks belong in the page
  body, and the server rejects one in a rich-text surface field with
  `data_block_not_supported`.

  Block ids and the managed section split now read tag attributes through a
  tokeniser (`readTagAttributes`, `setTagAttribute` in
  `@carlinacms/core/block-markup`), so text inside an attribute value is never
  taken for an attribute.

  Built-in blocks declare their `markup`, and the body sanitiser derives its
  allowlist from it; the allowlist is unchanged apart from the data block
  attributes. The page editor load returns `dataBlocks`, and `EditShellData`
  accepts it. `StructuredValueControl` is the structured field control without
  rich text.

  Site work: none required for existing pages. To offer a data block, declare it
  in a module's `blocks`, map its renderer adapter with `setDataBlockRendering`
  in a layout that wraps the page, and, for in-place editing, return
  `dataBlocks: registry.blocks.filter(isDataBlock)` from the public page load
  for signed-in users, as the starter's `load-public-page.ts` now does. An image
  field's value renders through `dataBlockImage` and `page.blockMedia`.

  An unset optional number now shows blank and stays unset, and removing an
  optional image clears the field instead of storing an empty reference; this
  applies to surface fields too.

  Downgrade: an earlier release renders a data block as an empty section and
  drops its attributes when it saves the page, so take a database backup before
  adopting data blocks and restore it rather than downgrading.

  Migration: None.

- [#22](https://github.com/lukaszliniewicz/carlinacms/pull/22) [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Every operation must now declare its `policy`: the type requires it and
  `createCmsRegistry` rejects an operation without one. Before, an operation
  without a policy was skipped by the server registry. Every first-party
  operation already declares one. Site work: an installation operation without
  a `policy` must gain one, or be removed if it is unused, before the upgrade;
  the registry refuses to start otherwise.

  An operation may now say why it leaves out REST or MCP with
  `adapters.omitted` (`omitted: { rest: '…' }`). The registry rejects an empty
  reason, a reason beside the adapter it explains, and a reason on a
  public-protocol or human-only operation, whose policy already rules both
  transports out. `findOperationTransportGaps` from
  `@carlinacms/core/cms-registry` lists each transport an operation neither
  declares nor explains. A declared adapter is not by itself a mounted
  REST route or a registered MCP tool.

  Migration: None.

- [#23](https://github.com/lukaszliniewicz/carlinacms/pull/23) [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - High-impact operations can now require an operator attestation through MCP.
  An operation declares `policy.attestation: 'operator'` (only on a
  human-confirmed command), and `registerMcpOperation` refuses its tool without
  `operatorAttested: true` before the tool's handler runs and says so in the
  tool description. The server cannot verify the attestation; the credential's
  scope remains the control.

  `registerModuleMcpOperations` from
  `@carlinacms/sveltekit/server/api/mcp/module-operations` registers a module's
  operations as MCP tools from one map of input schemas, through the registry,
  and strips the attestation and the idempotency key before the operation runs.
  Its `storeResults` option keeps each command's result under its
  idempotency key, for a module whose services keep no replay record; a
  module whose database shares the engine's connection pool can run its writes
  in that record's transaction through `ambientTransaction()` from
  `@carlinacms/sveltekit/server/db/ambient-transaction`, as Consent does, so the
  change and its result commit together. A failure keeps the status a module gives it in `{ error: { code, status } }`. Booking
  now uses it; its tools, schemas and results are unchanged, and its
  four attested commands (cancellation request, reservation policy publication,
  check-in and completion) declare the attestation in their policy.

  New administrator-only scopes, in no preset: `content:delete`,
  `payments:read`, `payments:write`, `payments:refund`, `consent:read`,
  `consent:write`, `consent:publish`, `calendar:read`, `calendar:write` and
  `credentials:manage`. Access tokens carrying `content:delete`, the payments
  scopes, `consent:publish` or `credentials:manage` last 15 minutes, as the
  CRM and publishing scopes already do; one exported table,
  `SHORT_LIVED_API_SCOPE_EXPIRATIONS`, now sets these lifetimes everywhere. The
  OAuth consent screen labels every scope, Booking's included, and marks every
  scope beyond everyday content work.

  Permanent deletions now need both: `page.delete-draft` and `people.remove`
  require the `content:delete` scope instead of `content:publish`, and their
  MCP tools require `operatorAttested: true`. Their audit events record the
  attestation. The MCP server now runs an application's `publish` module phase
  for a credential holding `content:delete` as well as `content:publish`, so a
  credential that may delete but not publish reaches the removal tools; each
  tool is still offered only when the credential holds its own scopes. Site
  work: an agent credential that deletes page drafts or team records needs
  `content:delete` added.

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

- [#22](https://github.com/lukaszliniewicz/carlinacms/pull/22) [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The core page operations are now mounted under `/api/v1`. Page lists, reads,
  translation status, revision reads, SEO preview, validation, creation,
  translation creation, updates, page-pair updates and publication, single-page
  publication and unpublication, draft deletion, revision restore and reverting
  to the published version all answer through the engine REST routes, and the
  default OpenAPI manifest includes them. `page.validate` and
  `page.revert-to-published` gained REST adapters, and `page.update-pair` and
  `page.publish-pair` gained REST and MCP adapters with the
  `update_page_pair` and `publish_page_pair` tools. `PATCH
/api/v1/pages/{id}` with `dryRun: true` validates the draft through
  `page.validate` without saving it. No operation policy, scope, or stored data
  changes.

  A site that already serves its own routes at these paths keeps them:
  SvelteKit prefers a specific route to the engine's catch-all, so the engine
  routes answer only where the site has none.

  The capabilities endpoint map is now derived from the mounted REST manifest,
  so it lists only routes the engine actually mounts. It no longer advertises
  media, navigation, redirects, locales, or articles endpoints. A site that
  serves such routes itself adds them through its capabilities contribution's
  `endpoints`.

  Migration: None.

Versions before 0.8.2 were released privately.

## 0.8.2

### Patch Changes

- Editor fixes. The block palette closes on Escape and returns focus
  to the button that opened it. An empty body shows a placeholder ("Start
  writing"). The inline text toolbar stays next to the selection when a page
  element above it has a CSS transform. The page's eyebrow, the line above the
  heading, is editable in the frontend editor under More fields; `eyebrow`
  joins the page editor's field ids. Fields in editor dialogs keep readable
  colours on a dark site theme, and a focused field's character counter no
  longer covers the text below it.

  Accessibility: each field in the translation workspace is named by its
  heading, hidden state fields are removed from the accessibility tree, the
  media library's edit button is named starting with its visible text, and
  status pills and paired-action links on the dashboard and page list meet
  WCAG AA contrast, using the admin theme's own colours.

  Environment: None.

  Migration: None.

- Messages from the server now reach editors in their interface language.
  Responses that editors see carry a stable `code` and, where the wording needs
  values, `params`, beside the English `message`: page saves, publication
  checks and field errors, unpublishing and restoring versions, brand, design,
  search engines, users and invitations, menus, redirects, the media library,
  agent access and the password change. The interface translates by code and
  shows the server's English whenever a code is unknown or a value is missing.
  Sign-in, password reset, two-factor and agent consent errors from Better Auth
  are translated by the library's own codes.

  Default labels that come from the engine are translated by id: design
  tokens and their descriptions, the five brand roles, the primary and footer
  menus, and the changes listed in page history. A label the site has changed
  is shown as the site wrote it.

  Some of those English defaults change wording: "Organisation logo", "Default
  sharing image", "Sharing" in page history, "Decorative hero image", the main
  menu's description, and design token descriptions such as "The base type
  size, within the allowed range." A site test that pins the old English needs
  the new words.

  REST and MCP keep every existing code and English message. New codes are
  additive: in REST bodies, in form results, and in `details` where MCP allows
  it. The issue types of editable content, brand, theme and site SEO gain an
  optional `params`. Publication validation keeps its string lists and adds
  coded ones (`codedErrors`, `codedWarnings`, `codedFieldErrors`). The
  brand, design and search-engine loaders keep `error` as the English string
  and add `errorCode` and `errorParams`.

  Environment: None.

  Migration: None.

- Links are chosen in a dialog instead of a browser prompt. `LinkDialog`
  offers the published pages of the page's language or a web, email or phone
  address, completes a bare email address, phone number or domain, and keeps
  to a link field's `allowedSchemes`. In rich text, Ctrl or Cmd+K and the
  toolbar button open it: it links the selected words, edits or removes the
  whole link around the caret, and inserts a link with its own text where
  nothing is selected. Link fields use the same dialog.

  The page list comes from a new editor-only endpoint,
  `GET /api/admin/link-targets?locale=<code>`, mounted with the engine's API
  routes. `@carlinacms/core/editable-surfaces` exports `linkScheme`, the rule
  link fields were already validated with.

  Clicking a link in rich text being edited no longer follows it: before,
  the router took an internal link, leaving the page and its editor.

  Medium editor dialogs, such as the link and media dialogs, now fit their
  content instead of filling the viewport's height; long content still scrolls
  inside the dialog under its title.

  Environment: None.

  Migration: None.

- Hero, search and sharing fields are edited with one set of panels in the
  admin editor, the frontend editor and the legacy `RegularPage` editor. The
  admin editor gains an image picker for the hero, both editors can choose
  the image a page shares (before, only the API could set it), and the
  frontend editor edits search and sharing under More fields instead of
  resending the values it loaded. The panels speak plainly ("Title in search
  results" for "SEO title") and say what an empty field falls back to.

  Core adds `@carlinacms/core/page-fields`, the one definition of these
  fields' labels, limits and fallbacks; the server's validation reads its
  limits. `SeoFields` gains `socialMediaId`. The admin save action accepts
  `heroMediaId` and `socialMediaId`, and the page-pair save now honours
  `socialMediaId` on both pages: absent keeps the image, empty removes it.
  A form inside an admin dialog, such as the media library's search, no
  longer saves the page it sits in or marks it changed.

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

- Frontend editing gains safety nets. Preview, in the toolbar or from
  `?preview=1`, shows the draft as visitors will see it without leaving the
  editor, and the full editor's Preview link now opens it. History lists a
  page's published versions with author, time and what changed; any version
  can be read, an administrator can restore one into the draft, and an editor
  can revert the draft to the published page. Both ask first. Removing a
  collection item, an image, a link or a rich-text block offers Undo instead
  of asking, and the admin revisions screen shows the same detail and asks
  before restoring. A revert leaves the page with no unpublished changes, and
  a stored version is sanitised again when it is read, against the current
  field definitions.

  Core adds the `page.revert-to-published` operation (editor role,
  optimistic lock, MCP tool `revert_page_to_published`) and UI actions for
  the frontend history on the revision operations. The engine's API routes
  add `GET /api/admin/pages/<id>/revisions`, `GET …/revisions/<revisionId>`,
  `POST …/revisions/<revisionId>/restore` and `POST …/revert`. Revision lists
  from `page.list-revisions` carry `createdByName` and `changes`.

  Environment: None.

  Migration: None.
