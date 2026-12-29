# @carlinacms/module-contact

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

### Patch Changes

- Updated dependencies [[`5b666b3`](https://github.com/lukaszliniewicz/carlinacms/commit/5b666b31e81a3c452af835291a48559fa2c9978d), [`d527bd1`](https://github.com/lukaszliniewicz/carlinacms/commit/d527bd13ed00cb64dc9cd7176ea6627d364b692e), [`efcd07e`](https://github.com/lukaszliniewicz/carlinacms/commit/efcd07e6c7feb2766d1ac61c75129fdb5dcdd97a), [`9c95e25`](https://github.com/lukaszliniewicz/carlinacms/commit/9c95e25e0c125ae22a728f6bd232bed782b6e902), [`9c95e25`](https://github.com/lukaszliniewicz/carlinacms/commit/9c95e25e0c125ae22a728f6bd232bed782b6e902), [`cb9e6ff`](https://github.com/lukaszliniewicz/carlinacms/commit/cb9e6ff3dbf166317a098652e08dafdf05ce0ba8), [`0d05c5d`](https://github.com/lukaszliniewicz/carlinacms/commit/0d05c5db2af8fc6a93c65a66d2b2a60fef9919f9), [`0d05c5d`](https://github.com/lukaszliniewicz/carlinacms/commit/0d05c5db2af8fc6a93c65a66d2b2a60fef9919f9), [`bebf601`](https://github.com/lukaszliniewicz/carlinacms/commit/bebf6014cb3ecc19191b7ebc0e1091ecafba7822)]:
  - @carlinacms/agent@0.11.0
  - @carlinacms/sveltekit@0.11.0
  - @carlinacms/core@0.11.0

## 0.10.0

### Patch Changes

- Updated dependencies [[`2749a58`](https://github.com/lukaszliniewicz/carlinacms/commit/2749a58f84093a63008be803635633703ddee3f5), [`abfc56e`](https://github.com/lukaszliniewicz/carlinacms/commit/abfc56e459d3cec02d94ffe9c03f5cf195feab30), [`f951eae`](https://github.com/lukaszliniewicz/carlinacms/commit/f951eaecbf4644851dd64f651f66f24556dcd203)]:
  - @carlinacms/sveltekit@0.10.0
  - @carlinacms/agent@0.10.0
  - @carlinacms/core@0.10.0

## 0.9.0

### Patch Changes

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

- Updated dependencies:
  - @carlinacms/core@0.8.2
  - @carlinacms/sveltekit@0.8.2
  - @carlinacms/agent@0.8.2
