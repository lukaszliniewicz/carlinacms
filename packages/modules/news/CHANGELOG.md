# @carlinacms/module-news

## 0.18.0

### Patch Changes

- Updated dependencies [[`a73e61e`](https://github.com/lukaszliniewicz/carlinacms/commit/a73e61e424b4812f2b8e24126d6b80b6e726f915), [`b686268`](https://github.com/lukaszliniewicz/carlinacms/commit/b686268cd1813be27b31379d0b0d92c984a51fb3), [`500503d`](https://github.com/lukaszliniewicz/carlinacms/commit/500503d973668656eadd4ea7823ee4fb688248aa), [`b78cadd`](https://github.com/lukaszliniewicz/carlinacms/commit/b78cadd70545062509757e967193a4bffe08ecf5)]:
  - @carlinacms/sveltekit@0.18.0
  - @carlinacms/agent@0.18.0
  - @carlinacms/core@0.18.0

## 0.17.0

### Patch Changes

- Updated dependencies [[`d8f6a76`](https://github.com/lukaszliniewicz/carlinacms/commit/d8f6a76f95456f8d591b99e8354506df4aa0994c)]:
  - @carlinacms/agent@0.17.0
  - @carlinacms/sveltekit@0.17.0
  - @carlinacms/core@0.17.0

## 0.16.0

### Minor Changes

- [#111](https://github.com/lukaszliniewicz/carlinacms/pull/111) [`8120349`](https://github.com/lukaszliniewicz/carlinacms/commit/8120349fbf5e4d36f1e1bf0c7c417f27d06b808c) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The administration and the frontend editor look the same in every site: black on
  white or white on black, in the system font, with no small capital labels above
  headings, no pill-shaped labels and no coloured edges. The pages screen is a
  table with a column per language, a search field and statuses in words, and
  translations into every language can be started from it.
  
  The bar of the frontend editor is one slim row of icons that say what they do
  on hover and keyboard focus, with Publish in words. The controls on the page and
  the format buttons follow. On a touch screen the words are written out.
  Buttons are outlined; one action on each screen is filled.
  
  A site's own CSS no longer restyles the frontend editor. `FrontendEditorAssets`
  protects the controls, and a custom panel gets the same protection from a
  `data-cms-ui` attribute on its root element. Controls can still be moved with
  ordinary rules on their classes.
  
  `resolveAdminThemePresentation` no longer derives colours from the site's theme
  or returns `contrastFallbacks`; `ADMIN_THEME_ALIAS_IDS` and
  `adminThemeAliasCss` are gone, and `adminColors` holds the palette.
  `EditorDialog`, the page editor's `moduleNotice` and the contact notice have no
  `eyebrow` any more. The classes `status-pill`, `translation-pill`, `review-dot`
  and `language-chip` give way to the `StatusLabel` component and `plain-label`.
  
  Migration: A site that recolours the administration sets the `--cms-admin-*`
  variables in its own admin stylesheet. `--cms-admin-accent` is now a pale grey
  in the light mode, for fills behind dark text: a site's own admin page that used
  it for text, borders or outlines takes `--cms-admin-primary`, `--cms-admin-link`
  or `--cms-admin-focus` instead. Rules a site wrote to restyle the
  frontend editor's controls no longer apply; delete them, or set the
  `--cms-admin-*` and `--cms-editor-*` variables instead.

### Patch Changes

- [#109](https://github.com/lukaszliniewicz/carlinacms/pull/109) [`4a77a9f`](https://github.com/lukaszliniewicz/carlinacms/commit/4a77a9f359624a3d6f34189fd13ca47a56318a1d) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Dark themes stay legible where styles used fixed colours. The News list, its
  byline and its administration screen take their colours from the site's theme
  and the admin theme instead of fixed light ones, and keep `--cms-accent` and
  `--font-heading` where a site defines them. Links in the administration that
  had the browser's default blue use the admin link colour, and the theme
  screen's example button stays readable when a theme declares a primary colour
  without the text colour that goes on it.
  
  A new starter site declares its muted text, border and danger colours, so its
  footer, borders and contact form can be read in the dark theme, and no longer
  ships styles for sign-in and consent screens it does not have.
  
  `admin-profile.css` and `editor-profile.css` import one file per part of the
  interface. Their paths and rules are unchanged.
  
  Migration: None. Existing sites keep their own `app.css`; a site on the
  News module whose theme declares a surface colour sees it behind the News list
  in place of a fixed pale grey.
- Updated dependencies [[`d8a7b57`](https://github.com/lukaszliniewicz/carlinacms/commit/d8a7b5779cdd1452650b076f0f4a7978edacf682), [`4fa3876`](https://github.com/lukaszliniewicz/carlinacms/commit/4fa387619c5a2d25178b24426dfb084a8798b712), [`f362cf8`](https://github.com/lukaszliniewicz/carlinacms/commit/f362cf86f36d97807523f61fbbece3bcb5f5cf43), [`d8a7b57`](https://github.com/lukaszliniewicz/carlinacms/commit/d8a7b5779cdd1452650b076f0f4a7978edacf682), [`8120349`](https://github.com/lukaszliniewicz/carlinacms/commit/8120349fbf5e4d36f1e1bf0c7c417f27d06b808c), [`4a77a9f`](https://github.com/lukaszliniewicz/carlinacms/commit/4a77a9f359624a3d6f34189fd13ca47a56318a1d), [`8120349`](https://github.com/lukaszliniewicz/carlinacms/commit/8120349fbf5e4d36f1e1bf0c7c417f27d06b808c)]:
  - @carlinacms/sveltekit@0.16.0
  - @carlinacms/core@0.16.0
  - @carlinacms/agent@0.16.0

## 0.15.2

### Patch Changes

- Updated dependencies [[`9a0a550`](https://github.com/lukaszliniewicz/carlinacms/commit/9a0a550f60c2ec67b4c57ff01b8ef8d690bfca4f)]:
  - @carlinacms/sveltekit@0.15.2
  - @carlinacms/agent@0.15.2
  - @carlinacms/core@0.15.2

## 0.15.1

### Patch Changes

- Updated dependencies [[`bfacddd`](https://github.com/lukaszliniewicz/carlinacms/commit/bfacddd11df3279dd702eccfff8c2f149cd62e1f)]:
  - @carlinacms/sveltekit@0.15.1
  - @carlinacms/agent@0.15.1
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
  - @carlinacms/agent@0.15.0
  - @carlinacms/core@0.15.0

## 0.14.2

### Patch Changes

- Updated dependencies []:
  - @carlinacms/agent@0.14.2
  - @carlinacms/core@0.14.2
  - @carlinacms/sveltekit@0.14.2

## 0.14.1

### Patch Changes

- Updated dependencies [[`96e154f`](https://github.com/lukaszliniewicz/carlinacms/commit/96e154fbd6a75f83d134b2142409683e28621d4f)]:
  - @carlinacms/sveltekit@0.14.1
  - @carlinacms/agent@0.14.1
  - @carlinacms/core@0.14.1

## 0.14.0

### Minor Changes

- [#85](https://github.com/lukaszliniewicz/carlinacms/pull/85) [`8028465`](https://github.com/lukaszliniewicz/carlinacms/commit/8028465bb2af2d549d2edc861090f86f792288d7) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The package source now compiles under SvelteKit 2 and 3, so a site can move to
  SvelteKit 3 without a package upgrade changing the packages' behaviour.
  `@carlinacms/sveltekit/kit-compat` exports `cmsPath`, which resolves an internal
  path as `resolve` does, and every package component uses it for its internal
  links. `@carlinacms/sveltekit/server/kit-compat` exports `redirectExternal` for
  redirects to another origin, used by the hosted checkout hand-off.
  
  The SEO helpers no longer import `$env/dynamic/public`. `absoluteUrl`,
  `resolveSeo`, `structuredData` and `resolveSeoPresentation` require the site's
  canonical origin, and `SeoHead` takes it as `siteUrl` or uses the request's
  origin. Server code reads `PUBLIC_SITE_URL`, or the development origin when it
  is unset, so robots and sitemap output keep today's URLs.
  
  Site work: robots, sitemap and `SeoHead` keep working on a server that has
  `PUBLIC_SITE_URL` or `ORIGIN` in its process environment, where adapter-node
  reads them in production; `SeoHead` otherwise uses the request origin. A
  static-tier site,
  or a build that keeps `PUBLIC_SITE_URL` only in a `.env` file, passes it to
  `handleRobotsTxt` and `handleSitemapXml`, as the template does. A site whose
  `PUBLIC_SITE_URL` differs from the address it answers on passes `siteUrl` to
  `SeoHead`, so canonical URLs match the sitemap. A site that calls
  `absoluteUrl`, `resolveSeo`, `structuredData` or `resolveSeoPresentation`
  directly passes its origin, which its type check will point out. A Booking
  `handoffTarget` must return a site path starting with a single `/`.
  
  Migration: None.

- [#83](https://github.com/lukaszliniewicz/carlinacms/pull/83) [`1d71860`](https://github.com/lukaszliniewicz/carlinacms/commit/1d718604d4f5a146b2b41316a7790f771b33d3e3) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The packages' components no longer use syntax that Svelte 5.62 deprecates, so
  a site on Svelte 5.62 or later compiles them without warnings: `class:`
  directives became `class` objects and arrays, `{@const}` tags became
  declaration tags with `$derived`, and actions became attachments. The CLI
  template and its recipes follow, and new sites start on Svelte 5.63.0.
  
  `@carlinacms/sveltekit/forms` exports `enhanceForm`, SvelteKit's `enhance` as
  an attachment: `<form method="POST" {@attach enhanceForm(submit)}>`, with the
  same submit callback `use:enhance` takes. Every admin and module form uses it.
  
  Site work: the packages need Svelte 5.60.2 or later (the peer range was
  `^5.56.5`). A site's own components keep compiling on any Svelte 5 version
  from 5.60.2; the upgrade guide says how to move them off the deprecated
  syntax before the site moves to Svelte 5.62 or later.
  
  Migration: None.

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
  - @carlinacms/agent@0.14.0

## 0.13.1

### Patch Changes

- Updated dependencies [[`2638e79`](https://github.com/lukaszliniewicz/carlinacms/commit/2638e7927a214059543dcde915668324002aca8d)]:
  - @carlinacms/sveltekit@0.13.1
  - @carlinacms/agent@0.13.1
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

- [#68](https://github.com/lukaszliniewicz/carlinacms/pull/68) [`3099ef9`](https://github.com/lukaszliniewicz/carlinacms/commit/3099ef9f0912cff193c719e3ea9790354dc4d258) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Saving the News settings no longer writes the legacy
  `site_configuration.news_enabled` and `news_slug` columns. Since 0.12.0 every
  release reads the setting from `news_configuration`, so the columns are stale
  from now on; the core schema still declares them so that a site's next
  `drizzle-kit generate` does not drop them, and 0.14.0 drops them with a package
  migration.
  
  Site work: none required. After this release, returning to code older than
  0.12.0, or rolling back and re-applying News migrations `0002` and `0003`,
  would bring back the last setting an older release saved, so restore the
  pre-upgrade backup instead.
  
  Migration: None.
- Updated dependencies [[`1600ce0`](https://github.com/lukaszliniewicz/carlinacms/commit/1600ce0297e7eef8752f274c80e7753b6e3f9344), [`0ec0fba`](https://github.com/lukaszliniewicz/carlinacms/commit/0ec0fba7c882e1bfeeed3d3c72815799cd8008ff), [`3099ef9`](https://github.com/lukaszliniewicz/carlinacms/commit/3099ef9f0912cff193c719e3ea9790354dc4d258), [`d163a39`](https://github.com/lukaszliniewicz/carlinacms/commit/d163a39dabdefa08ed8b2528a1cb6c7997f5b33a), [`538d06f`](https://github.com/lukaszliniewicz/carlinacms/commit/538d06f79bbb711eacfafda798638aac20e95769), [`538d06f`](https://github.com/lukaszliniewicz/carlinacms/commit/538d06f79bbb711eacfafda798638aac20e95769)]:
  - @carlinacms/sveltekit@0.13.0
  - @carlinacms/agent@0.13.0
  - @carlinacms/core@0.13.0

## 0.12.1

### Patch Changes

- Updated dependencies [[`4b760f1`](https://github.com/lukaszliniewicz/carlinacms/commit/4b760f189d695c0099b462be099a4a99a5899599), [`4b760f1`](https://github.com/lukaszliniewicz/carlinacms/commit/4b760f189d695c0099b462be099a4a99a5899599)]:
  - @carlinacms/sveltekit@0.12.1
  - @carlinacms/agent@0.12.1
  - @carlinacms/core@0.12.1

## 0.12.0

### Minor Changes

- [#60](https://github.com/lukaszliniewicz/carlinacms/pull/60) [`0945c37`](https://github.com/lukaszliniewicz/carlinacms/commit/0945c3786f06dc275b1103cfd48c90896d5d0784) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - News reads its enabled flag and address from its own `news_configuration`
  row. `@carlinacms/module-news:0003` re-syncs that row from the legacy
  `site_configuration.news_enabled` and `news_slug` columns first, so a write
  that reached the columns alone while 0.11.0 served is kept. Saves still write
  both, so a code rollback to 0.11.0 keeps working. The News REST and MCP
  contract is unchanged.

  Consent gains a German interface-message catalogue for its preference
  surface, complete like the English and Polish ones. Its public preference and
  legal-document pages answer 503 when the site configuration fails instead of
  escaping as a 500, as Booking's pages already did. Booking's public page,
  payment page, payment return page and redirect, and abuse challenge now log a
  configuration failure once per request at error level, without configuration
  values, before answering 503. A configuration failure rethrown
  by the composition is a fresh `Error` for each caller with the cached failure
  as its `cause`, so later callers no longer see the first caller's stack.

  Migration: take a fresh, verified database backup first. `@carlinacms/module-news:0003`
  requires the table from `0002`, is safe to repeat, and also creates the News
  row on a site that has none. Its preflight refuses a site that holds only one
  legacy column and a site whose legacy and News columns use different
  collations. Its postflight checks that every `site_configuration` row has a
  matching News row. Its rollback restores nothing: the legacy columns stay
  authoritative for any release that ships with them. A code rollback to a
  release before 0.11.0, which writes only the legacy columns, also rolls back
  `0003`, so the next upgrade re-syncs the row.

  Site work: an executor-applied installation bumps the News schema version from
  3 to 4 in its `carlinacms.schema.json` and in `package.json`
  (`carlinacms.schema.owners`), then runs the reviewed plan; no Drizzle
  regeneration is needed. A site-history installation re-syncs its News row in
  its own migration and adopts `@carlinacms/module-news:0003` under the
  `@carlinacms/module-news` owner in `adoptedMigrations`. A seed or script that
  writes `legacyModuleEnabled` or `legacyModuleSlug` directly must move to the
  News configuration service.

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
  - @carlinacms/agent@0.12.0

## 0.11.0

### Minor Changes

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

- [#53](https://github.com/lukaszliniewicz/carlinacms/pull/53) [`951c92f`](https://github.com/lukaszliniewicz/carlinacms/commit/951c92ff7f96d1251bbb98eea7c3228f61622762) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - News keeps its enabled flag and address in its own `news_configuration` row,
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

### Patch Changes

- Updated dependencies [[`5b666b3`](https://github.com/lukaszliniewicz/carlinacms/commit/5b666b31e81a3c452af835291a48559fa2c9978d), [`d527bd1`](https://github.com/lukaszliniewicz/carlinacms/commit/d527bd13ed00cb64dc9cd7176ea6627d364b692e), [`efcd07e`](https://github.com/lukaszliniewicz/carlinacms/commit/efcd07e6c7feb2766d1ac61c75129fdb5dcdd97a), [`9c95e25`](https://github.com/lukaszliniewicz/carlinacms/commit/9c95e25e0c125ae22a728f6bd232bed782b6e902), [`9c95e25`](https://github.com/lukaszliniewicz/carlinacms/commit/9c95e25e0c125ae22a728f6bd232bed782b6e902), [`cb9e6ff`](https://github.com/lukaszliniewicz/carlinacms/commit/cb9e6ff3dbf166317a098652e08dafdf05ce0ba8), [`0d05c5d`](https://github.com/lukaszliniewicz/carlinacms/commit/0d05c5db2af8fc6a93c65a66d2b2a60fef9919f9), [`0d05c5d`](https://github.com/lukaszliniewicz/carlinacms/commit/0d05c5db2af8fc6a93c65a66d2b2a60fef9919f9), [`bebf601`](https://github.com/lukaszliniewicz/carlinacms/commit/bebf6014cb3ecc19191b7ebc0e1091ecafba7822)]:
  - @carlinacms/agent@0.11.0
  - @carlinacms/sveltekit@0.11.0
  - @carlinacms/core@0.11.0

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
