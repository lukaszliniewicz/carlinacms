# @carlinacms/agent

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

### Patch Changes

- Updated dependencies [[`a73e61e`](https://github.com/lukaszliniewicz/carlinacms/commit/a73e61e424b4812f2b8e24126d6b80b6e726f915), [`b686268`](https://github.com/lukaszliniewicz/carlinacms/commit/b686268cd1813be27b31379d0b0d92c984a51fb3), [`500503d`](https://github.com/lukaszliniewicz/carlinacms/commit/500503d973668656eadd4ea7823ee4fb688248aa), [`b78cadd`](https://github.com/lukaszliniewicz/carlinacms/commit/b78cadd70545062509757e967193a4bffe08ecf5)]:
  - @carlinacms/sveltekit@0.18.0
  - @carlinacms/core@0.18.0

## 0.17.0

### Minor Changes

- [#117](https://github.com/lukaszliniewicz/carlinacms/pull/117) [`d8f6a76`](https://github.com/lukaszliniewicz/carlinacms/commit/d8f6a76f95456f8d591b99e8354506df4aa0994c) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The screen that authorises an agent lists every permission your account may
  grant, bookings, CRM and payments included, and ticks only the ones for everyday
  content work, which come first. Before, a client was told to ask for the content permissions alone,
  so the others never appeared, and whatever a client did ask for arrived ticked.
  
  Migration: None for connected clients. To give one more permissions, sign it out
  and in again, so that it registers anew. A site that loads `AdminOAuthConsent`
  itself passes `preselectedScopes` from `projectOAuthConsent`; without it nothing
  is ticked.

### Patch Changes

- Updated dependencies [[`d8f6a76`](https://github.com/lukaszliniewicz/carlinacms/commit/d8f6a76f95456f8d591b99e8354506df4aa0994c)]:
  - @carlinacms/sveltekit@0.17.0
  - @carlinacms/core@0.17.0

## 0.16.0

### Patch Changes

- Updated dependencies [[`d8a7b57`](https://github.com/lukaszliniewicz/carlinacms/commit/d8a7b5779cdd1452650b076f0f4a7978edacf682), [`4fa3876`](https://github.com/lukaszliniewicz/carlinacms/commit/4fa387619c5a2d25178b24426dfb084a8798b712), [`f362cf8`](https://github.com/lukaszliniewicz/carlinacms/commit/f362cf86f36d97807523f61fbbece3bcb5f5cf43), [`d8a7b57`](https://github.com/lukaszliniewicz/carlinacms/commit/d8a7b5779cdd1452650b076f0f4a7978edacf682), [`8120349`](https://github.com/lukaszliniewicz/carlinacms/commit/8120349fbf5e4d36f1e1bf0c7c417f27d06b808c), [`4a77a9f`](https://github.com/lukaszliniewicz/carlinacms/commit/4a77a9f359624a3d6f34189fd13ca47a56318a1d), [`8120349`](https://github.com/lukaszliniewicz/carlinacms/commit/8120349fbf5e4d36f1e1bf0c7c417f27d06b808c)]:
  - @carlinacms/sveltekit@0.16.0
  - @carlinacms/core@0.16.0

## 0.15.2

### Patch Changes

- Updated dependencies [[`9a0a550`](https://github.com/lukaszliniewicz/carlinacms/commit/9a0a550f60c2ec67b4c57ff01b8ef8d690bfca4f)]:
  - @carlinacms/sveltekit@0.15.2
  - @carlinacms/core@0.15.2

## 0.15.1

### Patch Changes

- Updated dependencies [[`bfacddd`](https://github.com/lukaszliniewicz/carlinacms/commit/bfacddd11df3279dd702eccfff8c2f149cd62e1f)]:
  - @carlinacms/sveltekit@0.15.1
  - @carlinacms/core@0.15.1

## 0.15.0

### Minor Changes

- [#96](https://github.com/lukaszliniewicz/carlinacms/pull/96) [`5984090`](https://github.com/lukaszliniewicz/carlinacms/commit/5984090fa5f95b8c4a202e42bba497442ae8275d) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The packages need SvelteKit 3: the peer range is `^3` and no longer accepts
  SvelteKit 2.70. A site on SvelteKit 2 upgrades to the 0.14 train first, which
  runs on both, and moves to SvelteKit 3 there. `carlinacms upgrade` refuses a
  0.15 target on a SvelteKit 2 site, and `carlinacms doctor` reports one as an
  error.
  
  `cmsPath` moves from `@carlinacms/sveltekit/kit-compat` to
  `@carlinacms/sveltekit/paths`. The rest of the compatibility modules is gone:
  `Handle` comes from `@sveltejs/kit/hooks`, `BeforeNavigate` from
  `$app/navigation`, and `redirectExternal(status, location)` is
  `redirect(status, location, { external: true })`.
  
  Site work: run `carlinacms upgrade` twice, since the new CLI rewrites the
  `cmsPath` imports in the second run. Change imports of the other names by hand.
  
  Migration: None.

### Patch Changes

- Updated dependencies [[`5984090`](https://github.com/lukaszliniewicz/carlinacms/commit/5984090fa5f95b8c4a202e42bba497442ae8275d)]:
  - @carlinacms/sveltekit@0.15.0
  - @carlinacms/core@0.15.0

## 0.14.2

### Patch Changes

- Updated dependencies []:
  - @carlinacms/core@0.14.2
  - @carlinacms/sveltekit@0.14.2

## 0.14.1

### Patch Changes

- Updated dependencies [[`96e154f`](https://github.com/lukaszliniewicz/carlinacms/commit/96e154fbd6a75f83d134b2142409683e28621d4f)]:
  - @carlinacms/sveltekit@0.14.1
  - @carlinacms/core@0.14.1

## 0.14.0

### Minor Changes

- [#87](https://github.com/lukaszliniewicz/carlinacms/pull/87) [`40d268e`](https://github.com/lukaszliniewicz/carlinacms/commit/40d268ed8c278fb996ba7fc2a332f112984dacf2) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The packages support SvelteKit 2.70.1 and SvelteKit 3. Each peer dependency on
  `@sveltejs/kit` reads `^2.70.1 || ^3`, so a site on either major installs
  without a peer warning and runs the same package source. The reference site
  builds and verifies on SvelteKit 3.5.3 with adapter-node 6.0.7, which exercises
  the upper bound in this repository.
  
  Forms that use `enhanceForm` apply the action result to the page they were
  submitted from, so a panel or language view stays open when the page address
  carries the state it shows. SvelteKit 3 otherwise navigates to the action
  result's own address after a save.
  
  Site work: None. A site moves to SvelteKit 3 when it chooses; the steps follow
  in the upgrade guide.
  
  Migration: None.

### Patch Changes

- Updated dependencies [[`327e0cd`](https://github.com/lukaszliniewicz/carlinacms/commit/327e0cda9fe02202c91ac0dd69e8a5e08d18e9e3), [`8028465`](https://github.com/lukaszliniewicz/carlinacms/commit/8028465bb2af2d549d2edc861090f86f792288d7), [`9b6ed3d`](https://github.com/lukaszliniewicz/carlinacms/commit/9b6ed3d9b45922aa2bb093a79aa322799c860b31), [`3395673`](https://github.com/lukaszliniewicz/carlinacms/commit/33956732085f17535ee9949c66edf8099c5b0b12), [`1d71860`](https://github.com/lukaszliniewicz/carlinacms/commit/1d718604d4f5a146b2b41316a7790f771b33d3e3), [`40d268e`](https://github.com/lukaszliniewicz/carlinacms/commit/40d268ed8c278fb996ba7fc2a332f112984dacf2), [`2111069`](https://github.com/lukaszliniewicz/carlinacms/commit/211106956f451a936c07ddaad2ee49c814d45015)]:
  - @carlinacms/sveltekit@0.14.0
  - @carlinacms/core@0.14.0

## 0.13.1

### Patch Changes

- Updated dependencies [[`2638e79`](https://github.com/lukaszliniewicz/carlinacms/commit/2638e7927a214059543dcde915668324002aca8d)]:
  - @carlinacms/sveltekit@0.13.1
  - @carlinacms/core@0.13.1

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

- Updated dependencies [[`1600ce0`](https://github.com/lukaszliniewicz/carlinacms/commit/1600ce0297e7eef8752f274c80e7753b6e3f9344), [`0ec0fba`](https://github.com/lukaszliniewicz/carlinacms/commit/0ec0fba7c882e1bfeeed3d3c72815799cd8008ff), [`3099ef9`](https://github.com/lukaszliniewicz/carlinacms/commit/3099ef9f0912cff193c719e3ea9790354dc4d258), [`d163a39`](https://github.com/lukaszliniewicz/carlinacms/commit/d163a39dabdefa08ed8b2528a1cb6c7997f5b33a), [`538d06f`](https://github.com/lukaszliniewicz/carlinacms/commit/538d06f79bbb711eacfafda798638aac20e95769), [`538d06f`](https://github.com/lukaszliniewicz/carlinacms/commit/538d06f79bbb711eacfafda798638aac20e95769)]:
  - @carlinacms/sveltekit@0.13.0
  - @carlinacms/core@0.13.0

## 0.12.1

### Patch Changes

- Updated dependencies [[`4b760f1`](https://github.com/lukaszliniewicz/carlinacms/commit/4b760f189d695c0099b462be099a4a99a5899599), [`4b760f1`](https://github.com/lukaszliniewicz/carlinacms/commit/4b760f189d695c0099b462be099a4a99a5899599)]:
  - @carlinacms/sveltekit@0.12.1
  - @carlinacms/core@0.12.1

## 0.12.0

### Minor Changes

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

- Updated dependencies [[`f7cc8d2`](https://github.com/lukaszliniewicz/carlinacms/commit/f7cc8d280b7d9b81cdf6c37d9cf27bc3329a7b18), [`6f95202`](https://github.com/lukaszliniewicz/carlinacms/commit/6f95202e3071c75776bed8c5ec8d63e35bc2234a), [`0945c37`](https://github.com/lukaszliniewicz/carlinacms/commit/0945c3786f06dc275b1103cfd48c90896d5d0784), [`5aa6a4b`](https://github.com/lukaszliniewicz/carlinacms/commit/5aa6a4b08fa80148c285a60a1ee3225e407ed834), [`d5be0cb`](https://github.com/lukaszliniewicz/carlinacms/commit/d5be0cbf63267e472f89e83babe090d15ea48be0)]:
  - @carlinacms/sveltekit@0.12.0
  - @carlinacms/core@0.12.0

## 0.11.0

### Minor Changes

- [#50](https://github.com/lukaszliniewicz/carlinacms/pull/50) [`5b666b3`](https://github.com/lukaszliniewicz/carlinacms/commit/5b666b31e81a3c452af835291a48559fa2c9978d) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The agent transport has left `@carlinacms/sveltekit`. The MCP server, the REST
  handlers and router, OpenAPI generation and the discovery responses now live in
  `@carlinacms/agent`, and the engine keeps no re-export of them. The operation
  registry, its context and policy, the API credentials and scopes, the OAuth
  provider and the shared contracts stay in the engine, since every module
  defines its operations through them. `@carlinacms/agent` stops forwarding
  engine code under its own paths (`/auth`, `/scopes`, `/contracts`,
  `/agent-operations`, `/api-operations`, `/operations/context`,
  `/operations/registry`, `/operations/page-operations`), its `/operations`
  entry point now holds only `authorizeRestOperation`, `operationApiScopes` and
  the OpenAPI functions, and the bare root keeps only the package's own
  transport helpers instead of re-exporting the engine's contracts, operations
  and MCP configuration. The engine and core no longer depend on
  `@modelcontextprotocol/server`, and a dependency rule and a boundary test keep
  protocol modules out of them. `ContributionMcpRegistrar` now takes its server as
  `never` in the engine: a module's registrar declares `McpServer` itself, and
  `SiteComposition.registerMcpOperations` accepts any server.

  Other moves in the same change: `idempotentJson` moved from
  `@carlinacms/sveltekit/server/api/auth` to `@carlinacms/agent/rest-handler`
  (its engine half, `runIdempotentOperation`, stays); `API_SCOPES` and `ApiScope`
  are no longer re-exported from `server/api/auth` (use `server/api/scopes`);
  `toolEnvelopeSchema`, `toolErrorSchema` and `ToolEnvelope` are no longer
  re-exported from `server/api/contracts` (use `@carlinacms/agent/mcp/tool-result`);
  `createCollectionApiRoutes` and `registerCollectionMcpOperations` are no longer
  exported from `server/collections` (use `@carlinacms/agent/collections/rest`
  and `/collections/mcp`); `protectedResourceDiscoveryResponse` and
  `openCodeDiscoveryResponse` moved from `server/discovery` to
  `@carlinacms/agent/discovery`; the engine's address and audience helpers moved to
  `server/oauth-resource-config` (`mcpValidAudiences` is now
  `agentResourceAudiences`, and `verifyMcpAccessToken` is now
  `verifyAgentAccessToken`). The Booking, Calendar, Consent, CRM, Payments and
  Media packages now depend on `@carlinacms/agent`.

  Site work, which `carlinacms upgrade` performs once the CLI of this release is
  installed (once the first `upgrade --to <version> --apply` has installed it, run `upgrade --to <version>` again to preview the rewrites, then again with `--apply`): every
  moved or dropped import is rewritten by name where its declaration can carry
  the change, including imports under a site's `src/routes/.well-known` and the
  engine names the bare `@carlinacms/agent` root used to forward; a declaration
  that mixes destinations is split, and a site that now imports
  `@carlinacms/agent` gets it as an exact dependency. A renamed helper keeps the
  site's local name, importing the new export under it when the two differ
  (`import { agentResourceAudiences as mcpValidAudiences }`). It reports, and
  leaves to the site, a `vi.mock()` or other quoted reference to a moved
  specifier (a test that replaced `idempotentJson` mocks
  `@carlinacms/agent/rest-handler` now, or `runIdempotentOperation` in the engine's
  auth module), a namespace import whose members moved or were renamed, an
  `export *` that cannot keep a renamed name under its old name, a bare
  `import()`, and a renamed helper used in a form that cannot carry an alias.

  Migration: None.

### Patch Changes

- [#54](https://github.com/lukaszliniewicz/carlinacms/pull/54) [`0d05c5d`](https://github.com/lukaszliniewicz/carlinacms/commit/0d05c5db2af8fc6a93c65a66d2b2a60fef9919f9) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Module plumbing has moved into shared engine helpers, with no behaviour change for an installation:

  - `@carlinacms/sveltekit/server/lease-heartbeat` exports `withLeaseHeartbeat`, which keeps a claimed durable-work job fenced while a slow effect runs; a caller with a trusted clock passes it as `now`.
  - `@carlinacms/sveltekit/server/configuration` exports `createConfigurationReader`, which gives a module its own error prefix plus the shared `required`, `decodeKey` and `isPlainObject` readers.
  - `@carlinacms/sveltekit/server/admin/module-runtime` exports `adminNavigationRuntime`, which builds a module runtime that contributes private administration navigation.
  - `@carlinacms/agent/mcp/module-registration` exports `createModuleMcpRegistrar` and `ModuleMcpOptions`, which register a module's MCP tools from its fixed registration and the installation's optional guard.
  - `@carlinacms/agent/mcp/schemas` exports the shared zod primitives `opaqueString`, `containsControlCharacters`, `uuidV4`, `uuidV4CaseInsensitive`, `tokenPattern` and `utcTimestampPattern`.

  The Booking, Payments, CRM, Consent, Calendar and Stripe Checkout packages now call these helpers. Each module keeps its own labels, messages, regex flags, key bounds, parse strictness and MCP options, so the tools and configuration errors an installation sees are unchanged. Booking's internal `server/repository-internals/durable-effect-heartbeat` entry (`withBookingDurableEffectHeartbeat`) is removed; code that imported it calls `withLeaseHeartbeat` instead. No migration.

- Updated dependencies [[`5b666b3`](https://github.com/lukaszliniewicz/carlinacms/commit/5b666b31e81a3c452af835291a48559fa2c9978d), [`d527bd1`](https://github.com/lukaszliniewicz/carlinacms/commit/d527bd13ed00cb64dc9cd7176ea6627d364b692e), [`efcd07e`](https://github.com/lukaszliniewicz/carlinacms/commit/efcd07e6c7feb2766d1ac61c75129fdb5dcdd97a), [`9c95e25`](https://github.com/lukaszliniewicz/carlinacms/commit/9c95e25e0c125ae22a728f6bd232bed782b6e902), [`9c95e25`](https://github.com/lukaszliniewicz/carlinacms/commit/9c95e25e0c125ae22a728f6bd232bed782b6e902), [`cb9e6ff`](https://github.com/lukaszliniewicz/carlinacms/commit/cb9e6ff3dbf166317a098652e08dafdf05ce0ba8), [`0d05c5d`](https://github.com/lukaszliniewicz/carlinacms/commit/0d05c5db2af8fc6a93c65a66d2b2a60fef9919f9), [`0d05c5d`](https://github.com/lukaszliniewicz/carlinacms/commit/0d05c5db2af8fc6a93c65a66d2b2a60fef9919f9), [`bebf601`](https://github.com/lukaszliniewicz/carlinacms/commit/bebf6014cb3ecc19191b7ebc0e1091ecafba7822)]:
  - @carlinacms/sveltekit@0.11.0
  - @carlinacms/core@0.11.0

## 0.10.0

### Patch Changes

- Updated dependencies [[`2749a58`](https://github.com/lukaszliniewicz/carlinacms/commit/2749a58f84093a63008be803635633703ddee3f5), [`abfc56e`](https://github.com/lukaszliniewicz/carlinacms/commit/abfc56e459d3cec02d94ffe9c03f5cf195feab30), [`f951eae`](https://github.com/lukaszliniewicz/carlinacms/commit/f951eaecbf4644851dd64f651f66f24556dcd203)]:
  - @carlinacms/sveltekit@0.10.0
  - @carlinacms/core@0.10.0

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

- [#23](https://github.com/lukaszliniewicz/carlinacms/pull/23) [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Revoking an OAuth grant now ends its access at once. Access tokens are
  self-contained JWTs that the server never stored, so deleting their rows
  did not stop them; until they expired (up to an hour) they kept working.
  Authentication now also requires the person's consent to the client to stand,
  or the client to be enabled and trusted to skip consent. A disabled client's
  tokens stop working too. A token issued before the consent it relies on is
  refused, so authorising the client again after a revocation does not revive
  the revoked grant's tokens, and a token carries only the scopes the consent
  still grants.

  An app password created by another credential cannot hold a scope the
  platform keeps short-lived, nor expire later or allow more requests a minute
  than the app password that creates it, and its audit event names the creating
  credential and whether the operator attestation was given.

  Site work: none, unless an installation registers OAuth clients that skip
  consent outside the platform's consent screen; those keep working while they
  are enabled.

  Migration: None.

### Patch Changes

- Updated dependencies [[`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`fecd03d`](https://github.com/lukaszliniewicz/carlinacms/commit/fecd03d4c3914ae98ecc3f0ef4d17c079431a6dd), [`d474a36`](https://github.com/lukaszliniewicz/carlinacms/commit/d474a36f3861df6a60ff4a54f6fd4b051d555265), [`7c4b670`](https://github.com/lukaszliniewicz/carlinacms/commit/7c4b6705203756f5bd62fae904c430ac06e74552), [`587efa5`](https://github.com/lukaszliniewicz/carlinacms/commit/587efa51d1aff62040e74c1a0881d8399352afc8), [`0719ea4`](https://github.com/lukaszliniewicz/carlinacms/commit/0719ea4709a8cba0d1c1db601d63cf78f3da1e94), [`535adcf`](https://github.com/lukaszliniewicz/carlinacms/commit/535adcfae206d2db48126f816b41aa72928d322e), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`587efa5`](https://github.com/lukaszliniewicz/carlinacms/commit/587efa51d1aff62040e74c1a0881d8399352afc8), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`deeaf21`](https://github.com/lukaszliniewicz/carlinacms/commit/deeaf211018d859803a399ff8936174a69926574), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`78f7e9b`](https://github.com/lukaszliniewicz/carlinacms/commit/78f7e9b98b4dcd262c5655d39afae204355cfca3), [`f122e31`](https://github.com/lukaszliniewicz/carlinacms/commit/f122e318fa47e88e04579823e3e6d5e0e83aade6), [`587efa5`](https://github.com/lukaszliniewicz/carlinacms/commit/587efa51d1aff62040e74c1a0881d8399352afc8)]:
  - @carlinacms/core@0.9.0
  - @carlinacms/sveltekit@0.9.0

Versions before 0.8.2 were released privately.

## 0.8.2

### Patch Changes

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

- Updated dependencies:
  - @carlinacms/core@0.8.2
  - @carlinacms/sveltekit@0.8.2
