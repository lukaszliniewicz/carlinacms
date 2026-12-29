# @carlinacms/sveltekit

## 0.18.0

### Minor Changes

- [#120](https://github.com/lukaszliniewicz/carlinacms/pull/120) [`a73e61e`](https://github.com/lukaszliniewicz/carlinacms/commit/a73e61e424b4812f2b8e24126d6b80b6e726f915) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Staff can settle a Stripe refund that was lost on the way. The site sends each
  refund once, so if it stops or loses its connection at the wrong moment, the
  refund stays open for good. Until now that kept the dates of a cancelled
  reservation blocked, or kept a reservation from being cancelled after a price
  change.
  
  The reservations screen now lists refunds that nobody has confirmed for more
  than a day. Staff ask Stripe about one again. If Stripe does not have it, they
  check the Stripe dashboard, confirm that no such refund exists, and mark it as
  failed. Staff pay the guest another way, and what waited for the refund carries
  on. Neither step sends money. If a cancellation stopped before it had sent all
  of its refunds, the screen says how much is still to come, and the cancellation
  sends it when it carries on. If the lost refund turns up at Stripe within 31
  days, the site records it and emails staff. Cancellations now also send the
  email about an unconfirmed refund that price changes already had. If a price
  change returns money from two payments, staff now hear about each failed refund
  with its own amount. An email about a refund that has to wait for the mail server
  stays unsent if it is no longer true by then.
  
  Agents get the same through `booking_reservation_refund_unconfirmed_list`,
  `booking_reservation_refund_check` and `booking_reservation_refund_settle`; the
  last one needs `booking:attest`.
  
  Payments provides the new `payments.refund-settlement` capability, which Booking
  requires when it takes payments. The Stripe refund executor answers `not-found`
  instead of `unavailable` for a refund that was sent and that Stripe does not
  have. A site with its own refund executor can answer `absent` in that case. A site
  with its own price adjustment provider has to list the `refunds` in its answer. See
  `docs/architecture/payments-refund-settlement.md`.
  
  Migration: None.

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

- [#124](https://github.com/lukaszliniewicz/carlinacms/pull/124) [`b686268`](https://github.com/lukaszliniewicz/carlinacms/commit/b686268cd1813be27b31379d0b0d92c984a51fb3) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Double-clicking a block on its lower half edits that block. Saving its form used
  to leave the block as it was and write the result behind it: over the next block
  if that has a form too, otherwise as a second copy, which shifted the block IDs.
  
  Saving or reverting a source page without changing it leaves its translations
  alone. A page without sections, and on MySQL every page with them, counted as
  changed: its translations were marked as outdated, and publishing only the
  translation from the side-by-side editor was refused. Translations already
  marked this way keep the mark until they are published again.
  
  Migration: None.
- Updated dependencies [[`500503d`](https://github.com/lukaszliniewicz/carlinacms/commit/500503d973668656eadd4ea7823ee4fb688248aa), [`b78cadd`](https://github.com/lukaszliniewicz/carlinacms/commit/b78cadd70545062509757e967193a4bffe08ecf5)]:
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

- Updated dependencies []:
  - @carlinacms/core@0.17.0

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

- [#110](https://github.com/lukaszliniewicz/carlinacms/pull/110) [`d8a7b57`](https://github.com/lukaszliniewicz/carlinacms/commit/d8a7b5779cdd1452650b076f0f4a7978edacf682) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The text toolbar of the frontend editor is placed by its own width, so it stays
  closer to text selected near the edge of the window.

- [#113](https://github.com/lukaszliniewicz/carlinacms/pull/113) [`f362cf8`](https://github.com/lukaszliniewicz/carlinacms/commit/f362cf86f36d97807523f61fbbece3bcb5f5cf43) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - A page whose heading, introduction and picture open for editing in place keeps
  the site's own layout meanwhile. The editor's defaults for `.page-hero` and
  `.page-content` weigh nothing now, and it no longer adds a frame, a background, a
  shadow or space around the sections. The menu that picks a translation language
  is as wide as its words.
  
  Migration: None. A site that repeated its layout under `.inline-edit-mode` to
  beat the old defaults can delete those rules.

- [#111](https://github.com/lukaszliniewicz/carlinacms/pull/111) [`8120349`](https://github.com/lukaszliniewicz/carlinacms/commit/8120349fbf5e4d36f1e1bf0c7c417f27d06b808c) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Editing on the page no longer draws the block under the pointer again on every
  frame, which kept the processor busy and could swallow a click. The classes
  `is-active` and `is-drop-target` now stay on a block for as long as they apply.
  
  The toolbar of a block hangs below the block where it would cover the words
  being edited.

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
- Updated dependencies [[`4fa3876`](https://github.com/lukaszliniewicz/carlinacms/commit/4fa387619c5a2d25178b24426dfb084a8798b712), [`d8a7b57`](https://github.com/lukaszliniewicz/carlinacms/commit/d8a7b5779cdd1452650b076f0f4a7978edacf682)]:
  - @carlinacms/core@0.16.0

## 0.15.2

### Patch Changes

- [#107](https://github.com/lukaszliniewicz/carlinacms/pull/107) [`9a0a550`](https://github.com/lukaszliniewicz/carlinacms/commit/9a0a550f60c2ec67b4c57ff01b8ef8d690bfca4f) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Cancellations now wait for refunds that a bank takes hours to finish, such as
  BLIK refunds. Until now the worker gave up after a few minutes and the dates
  stayed blocked. The staff screen says that it is waiting for the refund.
  
  Booking follows each refund for 31 days after a cancellation. If the bank
  returns the money, the payment ledger is corrected, the staff screen shows it and
  the internal Booking recipient gets an email. No Stripe setting changes and no
  migration is needed.
  
  A durable-work handler can return a `DurableWorkDeferral` to be called again
  later without spending an attempt. `executeRefund` of the Stripe refund adapter
  reports an unfinished refund as `outcome: 'pending'` instead of an `unavailable`
  error; as before, only `succeeded` means that the customer was paid.
- Updated dependencies []:
  - @carlinacms/core@0.15.2

## 0.15.1

### Patch Changes

- [#101](https://github.com/lukaszliniewicz/carlinacms/pull/101) [`bfacddd`](https://github.com/lukaszliniewicz/carlinacms/commit/bfacddd11df3279dd702eccfff8c2f149cd62e1f) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The Booking payment start no longer leaves a guest on a blank page, or on raw
  JSON, when it refuses or cannot start a payment. A browser's own form post is
  answered with a 303 to `/[locale]/booking/payment` and a `notice` code, and
  the payment page passes it to the site as `data.notice`: `retry`, `pending`,
  `refused` or `ended`. Every other request keeps its status code, and claims,
  idempotency and payment attempts are unchanged. The Stripe Checkout recipe's
  payment page shows the notice in English and Polish.
  `publicProtocolRequestIsInProgress` tells a claim still held by another
  request from a changed submission, which the guard also answers with 409.
  
  Migration: None. A site with its own payment page renders `data.notice`, as the
  upgrade guide describes.
- Updated dependencies []:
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

- Updated dependencies []:
  - @carlinacms/core@0.15.0

## 0.14.2

### Patch Changes

- Updated dependencies []:
  - @carlinacms/core@0.14.2

## 0.14.1

### Patch Changes

- [#92](https://github.com/lukaszliniewicz/carlinacms/pull/92) [`96e154f`](https://github.com/lukaszliniewicz/carlinacms/commit/96e154fbd6a75f83d134b2142409683e28621d4f) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - An agent can finish an OAuth sign-in. SvelteKit refuses a form request without
  the site's `Origin` before any hook runs, which stopped every OAuth token and
  revocation request and every multipart upload with a Bearer credential.
  `createSiteHandle` now applies the same check itself and lets those through;
  `carlinaCmsCsrf`, from `@carlinacms/sveltekit/vite`, switches SvelteKit's own
  check off. Origins that may submit forms go in the new `trustedOrigins` option
  of `createSiteHandle`. `carlinacms doctor` reports an error when SvelteKit's
  check is off and `createSiteHandle` does not replace it, and warns when it
  cannot tell, or when SvelteKit's check is still on.
  
  Site work: add `csrf: carlinaCmsCsrf` to the SvelteKit options, as "Cross-site
  requests and agent sign-in (0.14.1)" in `docs/guides/upgrade-site.md`
  describes. A site that does not keeps SvelteKit's check, and agents still
  cannot sign in.
  
  Migration: None.
- Updated dependencies []:
  - @carlinacms/core@0.14.1

## 0.14.0

### Minor Changes

- [#84](https://github.com/lukaszliniewicz/carlinacms/pull/84) [`327e0cd`](https://github.com/lukaszliniewicz/carlinacms/commit/327e0cda9fe02202c91ac0dd69e8a5e08d18e9e3) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - `site_configuration` holds only the core settings. News keeps its enabled
  flag and address in its own `news_configuration` row, which
  `@carlinacms/module-news:0002` created and `0003` filled from the legacy
  columns. A site row added after `0003`, such as the seed's site row on a
  fresh schema, has no News row and reads as the defaults until the News
  settings are saved. Since 0.13.0 nothing writes the legacy columns.
  
  `@carlinacms/sveltekit:0010` drops `site_configuration.news_enabled` and
  `site_configuration.news_slug`. Where `news_configuration` exists, its
  preflight accepts a row without a News row when it still holds the defaults
  (enabled, `news`), because a missing News row reads as those defaults. It
  refuses only non-default values that never reached `news_configuration`, and
  the message names `@carlinacms/module-news:0003` when that is pending and
  otherwise says to copy the row's `news_enabled` and `news_slug` into
  `news_configuration`, as the upgrade guide shows, then retry. It
  does not compare the legacy values with the News row, which may be newer. Its
  postflight requires both columns to be absent. Its rollback restores them with
  their original types and defaults and copies `enabled` and `slug` back from
  the News row.
  
  Admin site-configuration and language responses no longer carry
  `legacyModuleEnabled` and `legacyModuleSlug`: `set_primary_locale` over MCP
  returned the whole `site_configuration` row, so its success payload loses both
  compatibility fields.
  
  Site work: raise the SvelteKit schema version from 10 to 11 in
  `carlinacms.schema.json` and in `package.json`. An installation whose package
  migrations run through `carlinacms migrate` applies `0010` with it, from a
  restore-checked backup. A site-history installation applies or adopts
  `@carlinacms/module-news:0003` before it generates the same two drops in its
  own Drizzle journal, applies them, and adds
  `@carlinacms/sveltekit:0010` to `adoptedMigrations`. The code that starts
  after the migration is 0.14 or later: 0.14 works with the columns present or
  absent, so switching the code first is also safe, and 0.13 must never run
  against the dropped columns. Returning to 0.13.0 code needs the migration
  rolled back through the guarded CLI, or the backup taken before it, because
  0.13.0 declares both columns and selects the whole `site_configuration` row.
  
  Migration: `@carlinacms/sveltekit:0010` drops
  `site_configuration.news_enabled` and `site_configuration.news_slug`. Apply
  `@carlinacms/module-news:0003` first on a site that has the News module and has
  not recorded it. Its rollback restores both columns and their values from
  `news_configuration`.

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

- [#86](https://github.com/lukaszliniewicz/carlinacms/pull/86) [`9b6ed3d`](https://github.com/lukaszliniewicz/carlinacms/commit/9b6ed3d9b45922aa2bb093a79aa322799c860b31) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The rich-text editor installs one copy of `prosemirror-model`. Two copies
  break ProseMirror's `instanceof` checks and node identity, and a bundle
  carrying both contains the error "Called contentMatchAt on a node with invalid
  content" twice. The editor's schema now comes from an engine module instead of
  `prosemirror-schema-basic`, whose caret range could resolve to a different
  version than the engine's, and `@carlinacms/sveltekit` declares
  `prosemirror-model` with the caret range the other ProseMirror packages use, so
  they converge on one version.
  
  Migration: None.

- [#88](https://github.com/lukaszliniewicz/carlinacms/pull/88) [`2111069`](https://github.com/lukaszliniewicz/carlinacms/commit/211106956f451a936c07ddaad2ee49c814d45015) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The CLI template builds on SvelteKit 3.5.3 with adapter-node 6.0.7 and
  adapter-static 4: its configuration lives in `vite.config.ts`, its imports use
  `#lib`, `PUBLIC_SITE_URL` comes from `$app/env/public` declared with
  `defineEnvVars`, and it declares `@opentelemetry/api`. Its recipes and presets
  follow. A packed starter still builds on SvelteKit 2.70.1 in a verifier
  variant, so both majors in the peer range are proven.
  
  `carlinacms upgrade` moves a SvelteKit 3 site's `svelte.config.js` options into
  the `sveltekit({...})` call of `vite.config.ts` and removes the file. It
  refuses a configuration it cannot move mechanically, and leaves a SvelteKit 2
  site's configuration alone; it reads the major from a declared range only
  when the range admits one major, and otherwise from the installed copy.
  The profile mounts now import `#lib`, so `carlinacms profile sync` holds a
  mount back until the site's `package.json` maps `#lib/*`, and checks that the
  site modules it imports exist through either prefix. A mount that imports a
  SvelteKit 3 module such as `$app/env/public` waits until the site runs
  SvelteKit 3, and one that imports an environment variable waits until the
  site's `src/env.ts` declares it. When `upgrade` both rewrites imports in `svelte.config.js` or
  `vite.config.ts` and moves the configuration, the move keeps the rewrites.
  
  `createSiteHandle` reads the query string only outside prerendering, so a
  static tier build with a database configured prerenders instead of failing on
  `event.url.searchParams`.
  
  Site work: follow "SvelteKit 3 (0.14.0)" in `docs/guides/upgrade-site.md`.
  
  Migration: None.
- Updated dependencies [[`3395673`](https://github.com/lukaszliniewicz/carlinacms/commit/33956732085f17535ee9949c66edf8099c5b0b12)]:
  - @carlinacms/core@0.14.0

## 0.13.1

### Patch Changes

- [#81](https://github.com/lukaszliniewicz/carlinacms/pull/81) [`2638e79`](https://github.com/lukaszliniewicz/carlinacms/commit/2638e7927a214059543dcde915668324002aca8d) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Start the in-memory auth store with an empty table for every auth model. Builds
  and tests that run without a database use that store, and better-auth 1.7's
  OAuth provider reads `oauthResource` at startup to seed the agent resource. The
  memory adapter throws on a model it has not seen yet, so every such start
  logged `could not seed resources at startup … Model oauthResource not found` as
  an error, and signing in on such a site answered 500 instead of refusing the
  credentials, because the `user` table did not exist yet either. The agent
  resource is now seeded in memory as it is in the database, and an unknown
  sign-in is refused with 401.
  
  Site work: none. The upgrade guide now says how to handle a generated auth
  migration that also repeats package-owned changes.
  
  Migration: None.
- Updated dependencies []:
  - @carlinacms/core@0.13.1

## 0.13.0

### Minor Changes

- [#72](https://github.com/lukaszliniewicz/carlinacms/pull/72) [`1600ce0`](https://github.com/lukaszliniewicz/carlinacms/commit/1600ce0297e7eef8752f274c80e7753b6e3f9344) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Move the engine to better-auth 1.7.31 and `@better-auth/oauth-provider`
  1.7.31. The OAuth provider replaces its audience list with protected
  resources, so the agent endpoint `<origin>/api/mcp` is now a resource that new
  client registrations link to and that tokens carry as their audience. The
  access-token verifier is `verifyBearerToken`, and the removed `validAudiences`
  and `silenceWarnings` options are gone. A dynamic registration that omits
  `application_type` is classified from its redirect URIs, so a local agent with
  a loopback callback still registers as a native client, as it did with 1.6. The new release also fixes
  GHSA-392p-2q2v-4372, where concurrent refreshes of one token could each mint a
  valid replacement. `zod` moves to 4.6.7 across the train, because better-auth
  1.7's IP validation uses the `z.validate` helper added in 4.6.
  
  Site work: the auth tables stay in each site's own Drizzle history. Regenerate
  the site's migration from the new auth schema, insert the guard and the
  `oauth_client` backfill from the upgrade guide, and apply it from a
  restore-checked backup. Returning to 0.12 afterwards means restoring that
  backup, since the migration drops columns 0.12 reads. Existing agents keep their
  registration; an agent holding a 1.6 refresh token that does not request the
  resource when refreshing may need to reconnect and authorise again.
  
  Migration: a site-owned Drizzle migration adds `oauth_resource`,
  `oauth_client_resource`, `oauth_client_assertion`, the new token, consent,
  client and `jwks` columns, removes tokens without a value or an expiry and
  dates undated token and consent rows before their columns become `NOT NULL`,
  backfills `application_type`,
  `token_endpoint_auth_method` and `client_credentials_scopes` from the legacy
  `type` and `public` columns, and then drops those two columns. Fresh sites
  contain the shape in their initial migration.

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

- [#69](https://github.com/lukaszliniewicz/carlinacms/pull/69) [`0ec0fba`](https://github.com/lukaszliniewicz/carlinacms/commit/0ec0fba7c882e1bfeeed3d3c72815799cd8008ff) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Editor polish for collections and lists:
  
  - Collection screens call their entries items, and the messages the server
    sends about collections and their items (validation, titles, slugs, tags,
    save conflicts and refusals such as a missing item or language) now carry a
    code and appear in the editor's language, in English, Polish and German.
    Every refusal from the localized record store has a `record.*` code, so the
    People module's API answers carry one too; its own wording is unchanged.
  - A list item's move buttons follow the list's layout: left and right when the
    items sit side by side, up and down when they stack. Their labels name the
    item and are translated.
  - In More fields, a list item's heading adds its first text, for example
    "Feature 2: Fast setup".
  - The list controls, the draft conflict notice and the editor issue summary
    carry their styles with their script. A site that loads its edit view on
    demand no longer links those stylesheets on every public page, and the public
    bundle gate now fails when the edit view would add one.
  - The admin header's theme button is labelled in the editor's language.
  
  Site work: none required.
  
  Migration: None.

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

- [#71](https://github.com/lukaszliniewicz/carlinacms/pull/71) [`538d06f`](https://github.com/lukaszliniewicz/carlinacms/commit/538d06f79bbb711eacfafda798638aac20e95769) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - A page-editor profile's creation label now takes translations. `creation.labels`
  accepts interface language codes beside `creation.label`, the same way a
  surface, field, enum option, collection or data block does, and the new-page
  chooser shows the label for the editor's interface language. The reference site
  declares German and Polish for its feature-overview choice.
  
  Site work: none required. A site that wants a translated choice adds `labels`
  to the profile's `creation` entry.
  
  Migration: None.
- Updated dependencies [[`d163a39`](https://github.com/lukaszliniewicz/carlinacms/commit/d163a39dabdefa08ed8b2528a1cb6c7997f5b33a), [`538d06f`](https://github.com/lukaszliniewicz/carlinacms/commit/538d06f79bbb711eacfafda798638aac20e95769), [`538d06f`](https://github.com/lukaszliniewicz/carlinacms/commit/538d06f79bbb711eacfafda798638aac20e95769)]:
  - @carlinacms/core@0.13.0

## 0.12.1

### Patch Changes

- [#66](https://github.com/lukaszliniewicz/carlinacms/pull/66) [`4b760f1`](https://github.com/lukaszliniewicz/carlinacms/commit/4b760f189d695c0099b462be099a4a99a5899599) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Keep every `@carlinacms/*` package in the SSR bundle under `vite dev`.
  vite-plugin-svelte lists the dependencies of a site's Svelte packages, such as
  the Calendar and CRM modules, as SSR externals before any other plugin's config
  runs, and Vite gives an exactly listed external precedence over `noExternal`
  without checking its file type. A site with those modules (the full starter
  profile, for example) therefore answered 500 on `/admin/login` under
  `vite dev`, with `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING` for
  `@carlinacms/domain-contracts`, which ships TypeScript. `carlinaCms()` now
  removes every CMS package from each server environment's external list once
  all `config` hooks have run, whatever order the plugins are in. Production
  builds were not affected.

  Site work: a site that added `ssr: { noExternal: [/^@carlinacms\//] }` to its
  `vite.config.ts` to work around this may remove it.

  Migration: None.

- [#66](https://github.com/lukaszliniewicz/carlinacms/pull/66) [`4b760f1`](https://github.com/lukaszliniewicz/carlinacms/commit/4b760f189d695c0099b462be099a4a99a5899599) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The confirmation after saving or publishing a page ("Draft saved.", "Page
  published.", and the translation view's "Both drafts saved." and its two
  publishing variants) now carries a stable code, so the in-place editor, the
  page editor and the translation view show it in the interface language. It was
  English in every interface. REST and MCP answers keep the English `message`
  and gain the `code`.

  Site work: none required.

  Migration: None.

- Updated dependencies []:
  - @carlinacms/core@0.12.1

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

### Patch Changes

- [#61](https://github.com/lukaszliniewicz/carlinacms/pull/61) [`f7cc8d2`](https://github.com/lukaszliniewicz/carlinacms/commit/f7cc8d280b7d9b81cdf6c37d9cf27bc3329a7b18) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Text edited in place becomes editable once the page has hydrated. The server's
  HTML marked it editable, so on a slow device an editor could type into it
  before the page took the element over and lose what they typed. Until then it
  is read-only and out of the tab order.

  Migration: None.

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

- Updated dependencies [[`6f95202`](https://github.com/lukaszliniewicz/carlinacms/commit/6f95202e3071c75776bed8c5ec8d63e35bc2234a), [`5aa6a4b`](https://github.com/lukaszliniewicz/carlinacms/commit/5aa6a4b08fa80148c285a60a1ee3225e407ed834), [`d5be0cb`](https://github.com/lukaszliniewicz/carlinacms/commit/d5be0cbf63267e472f89e83babe090d15ea48be0)]:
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

### Patch Changes

- [#52](https://github.com/lukaszliniewicz/carlinacms/pull/52) [`9c95e25`](https://github.com/lukaszliniewicz/carlinacms/commit/9c95e25e0c125ae22a728f6bd232bed782b6e902) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - A repeat of an idempotent request can no longer perform the operation a second
  time by taking the request's lock in the moment between the first request
  releasing it and committing. The named lock is held on the connection that
  runs the transaction until that transaction has committed or rolled back, so a
  repeat that gets the lock reads the stored answer and replays it.

  Named locks no longer nest. A guarded service called inside another one (the
  idempotency envelope, most of the time) takes its own connection and its own
  transaction, so it reads what is committed and its writes commit on their own.
  Taking a lock the same call chain already holds is a programming error and is
  refused at once instead of waiting on itself.

  Concurrent envelopes are admitted against a process-wide limit of half the
  pool, never more than one connection fewer than the pool has, so the guarded
  work inside an envelope always finds a connection to take. A request that
  waits fifteen seconds for a slot answers 503 `busy` with nothing saved. A lock
  the operation takes inside it that stays busy answers `busy` too, and a
  deadlock, lock-wait timeout or changed-record error raised inside the envelope
  answers `busy` once its transaction has rolled back. A request whose own key
  lock times out keeps answering `idempotency_busy`. All of them are retried
  with the same idempotency key. The transaction keeps the default isolation
  level, so a service that joins it is not moved to read committed.

  A guarded write inside an envelope commits on its own, so it can stay
  committed when the envelope then answers `busy`; a retry with the same key
  may then meet the changed record instead of a replay. Read the target before
  treating that answer as a refusal, as the agent access guide describes.
  During a rolling deploy the two versions name the key lock differently, so
  a client that reuses one idempotency key for two different requests while
  both versions serve can have both applied; avoid reusing a key for a
  different request, and do not take a conflict in that window as proof that
  neither ran.

  Migration: None.

- [#54](https://github.com/lukaszliniewicz/carlinacms/pull/54) [`0d05c5d`](https://github.com/lukaszliniewicz/carlinacms/commit/0d05c5db2af8fc6a93c65a66d2b2a60fef9919f9) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Module plumbing has moved into shared engine helpers, with no behaviour change for an installation:

  - `@carlinacms/sveltekit/server/lease-heartbeat` exports `withLeaseHeartbeat`, which keeps a claimed durable-work job fenced while a slow effect runs; a caller with a trusted clock passes it as `now`.
  - `@carlinacms/sveltekit/server/configuration` exports `createConfigurationReader`, which gives a module its own error prefix plus the shared `required`, `decodeKey` and `isPlainObject` readers.
  - `@carlinacms/sveltekit/server/admin/module-runtime` exports `adminNavigationRuntime`, which builds a module runtime that contributes private administration navigation.
  - `@carlinacms/agent/mcp/module-registration` exports `createModuleMcpRegistrar` and `ModuleMcpOptions`, which register a module's MCP tools from its fixed registration and the installation's optional guard.
  - `@carlinacms/agent/mcp/schemas` exports the shared zod primitives `opaqueString`, `containsControlCharacters`, `uuidV4`, `uuidV4CaseInsensitive`, `tokenPattern` and `utcTimestampPattern`.

  The Booking, Payments, CRM, Consent, Calendar and Stripe Checkout packages now call these helpers. Each module keeps its own labels, messages, regex flags, key bounds, parse strictness and MCP options, so the tools and configuration errors an installation sees are unchanged. Booking's internal `server/repository-internals/durable-effect-heartbeat` entry (`withBookingDurableEffectHeartbeat`) is removed; code that imported it calls `withLeaseHeartbeat` instead. No migration.

- [#54](https://github.com/lukaszliniewicz/carlinacms/pull/54) [`0d05c5d`](https://github.com/lukaszliniewicz/carlinacms/commit/0d05c5db2af8fc6a93c65a66d2b2a60fef9919f9) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The engine exports shared helpers that modules previously carried as copies:

  - `someDatabaseErrorLayer` (`@carlinacms/sveltekit/server/db/errors`) tests
    one predicate along the bounded `.cause` chain Drizzle builds, and
    `isDuplicateKeyError` now uses it;
  - `retryTransaction` (`@carlinacms/sveltekit/server/db/transaction-retry`)
    repeats one whole transaction under the caller's transient classifier, an
    optional own-guard condition and attempt count;
  - `selectDatabaseUtcNow` and `parseDatabaseUtcTimestamp`
    (`@carlinacms/sveltekit/server/db/database-time`) read
    `SELECT UTC_TIMESTAMP(6)` and parse its DATETIME(6) value as UTC;
  - `adminOperationActor`
    (`@carlinacms/sveltekit/server/operations/admin-actor`) resolves the
    administrator facts that module operation adapters audit.

  Booking, Payments, CRM, Consent and Calendar call these helpers and keep their
  own transient classifiers, duplicate predicates, error strings, attempt
  counts, actor records and strict or lenient clock parsing. Persisted data,
  statuses, messages and retry behaviour are unchanged, so an installation needs
  no source, configuration or schema change.

  Migration: None.

- [#44](https://github.com/lukaszliniewicz/carlinacms/pull/44) [`bebf601`](https://github.com/lukaszliniewicz/carlinacms/commit/bebf6014cb3ecc19191b7ebc0e1091ecafba7822) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Follow up on the static tier and the media library.

  Pages outside a locale route (the root, the not-found page and error pages)
  now take the site's default locale for `lang` and `dir`, where they carried
  `lang="en"`. The generated site's error page and the reference site's link home
  to `/`, which sends visitors to their saved or preferred language and falls
  back to the default locale, where they linked to `/en`. An existing site
  keeps its own `src/routes/+error.svelte` and changes the link the same way.

  Deleting a media asset repeats its in-use check after taking the asset lock. A
  page save that committed its usage row between the first check and the lock is
  now seen, and the deletion answers `media.in_use` instead of removing an asset
  a page still shows.

  Importing a file whose checksum matches an existing asset writes the original
  back when the stored file is gone, where it reported the asset as imported
  while it could not be served. This covers the media manifest import that
  `pnpm run setup` runs, and an ordinary upload of the same file.

  Migration: None.

- Updated dependencies [[`d527bd1`](https://github.com/lukaszliniewicz/carlinacms/commit/d527bd13ed00cb64dc9cd7176ea6627d364b692e), [`efcd07e`](https://github.com/lukaszliniewicz/carlinacms/commit/efcd07e6c7feb2766d1ac61c75129fdb5dcdd97a), [`9c95e25`](https://github.com/lukaszliniewicz/carlinacms/commit/9c95e25e0c125ae22a728f6bd232bed782b6e902), [`cb9e6ff`](https://github.com/lukaszliniewicz/carlinacms/commit/cb9e6ff3dbf166317a098652e08dafdf05ce0ba8)]:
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

- [#35](https://github.com/lukaszliniewicz/carlinacms/pull/35) [`abfc56e`](https://github.com/lukaszliniewicz/carlinacms/commit/abfc56e459d3cec02d94ffe9c03f5cf195feab30) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - A site's pages, navigation, settings, redirects and images can live in JSON
  files that every part of the site reads.

  `parseSiteContent` from `@carlinacms/sveltekit/server/content/site-content`
  reads `pages.json`, `navigation.json`, `settings.json`, `redirects.json` and
  `media.json` (the format `pnpm media:manifest` already imports) and returns
  the engine's page and navigation records. It derives ids, page groups,
  translation sources and navigation addresses from page keys, keeping ids
  within 36 characters, and checks what types cannot: one slug per locale and
  page, the home page, translations for every locale unless a page lists the
  locale in `untranslated`, navigation targets, media keys, alt text for heroes,
  raster social images, a file listed under two keys or at a path the media
  import would refuse, ids that two keys derive alike, and redirects that start
  at live page addresses or lead in a circle. Navigation items in several areas
  get ids per area, and an item may link to a path of the site that is not a
  page, such as a module's listing. It
  throws one `SiteContentError` that lists every problem with its file and JSON
  path. Media keys are single safe names, and redirect paths may not use the
  hosts' pattern syntax (`*`, `/:name`). The package ships JSON Schemas for the
  files in `schemas/`. `mediaManifestFormatProblem` from
  `@carlinacms/sveltekit/server/media-manifest` reports, without reading files
  or the database, why `importMediaManifest` would refuse a manifest's format.

  New sites keep their content in `content/`, with `docs/content.md` for
  editors and agents. `src/lib/site/content.ts` parses the files for the
  fallback provider, and `pnpm content:verify` checks them, each image
  against its SHA-256 and `media.json` against the media import's rules, without a build or a database; the generated CI runs it.
  The seed reads the same files. It links a page's hero and social image to the
  asset the media import stored with the same checksum, writes the page's media
  usage rows, and seeds `redirects.json` into the redirect table without
  touching an existing redirect, refusing one that starts at a page the
  database serves or closes a loop with its redirects. On a later run it links media imported since
  the first seed to pages nobody has edited, changing only their media: a page
  someone unpublished stays unpublished. `pnpm run setup` imports the
  images in `content/media.json` after creating the administrator and seeds
  again, so one command takes the content files, images included, into a
  database.

  Existing sites keep their own `content.ts` and seed and need no change. A
  site that wants the files copies `content/`, `src/lib/site/content.ts`,
  `scripts/seed.ts`, `scripts/content-verify.ts` and the `content:verify`
  script from the starter and moves its pages into `pages.json`. The derived
  ids match those of the starter's own pages, so a database seeded from an
  unchanged starter keeps its rows; a page a site added with its own id gets a
  new one.

  The content fallback no longer serves a draft page to a public read, which
  matches what a database-backed site does.

  Migration: None.

- [#36](https://github.com/lukaszliniewicz/carlinacms/pull/36) [`f951eae`](https://github.com/lukaszliniewicz/carlinacms/commit/f951eaecbf4644851dd64f651f66f24556dcd203) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - A simple site can be built into plain files for Cloudflare Pages or Netlify,
  with no database or server: the static tier.

  `carlinacms create --tier static` writes `"carlinacms": { "tier": "static" }`
  into the site's `package.json` and refuses `--with` and `--preset`: the tier
  serves core pages only. One codebase serves both tiers. `svelte.config.js`
  reads the field and builds with `@sveltejs/adapter-static` (now a dev
  dependency of every new site) or `adapter-node`. On the static tier the
  public routes are prerendered, with `entries()` from the content files, and
  `pnpm build` (now `scripts/build.mjs`) derives the images, prerenders with
  no database and a one-off authentication secret, then writes `_headers` and
  `_redirects` and fails if a published page is missing, a page or sitemap
  entry is not a published page, server code or a server route is present, or
  a file contains that secret, or a navigation link or redirect leads to an
  address that was not built. Prerendering follows links between pages and
  stops the build at a broken one; a link to a redirected address is allowed.
  Assets load from absolute addresses, and `404.html` is a prerendered page
  that offers each language's home page. `/` lists the languages and a small script sends
  the visitor to the one they chose before or their browser prefers; without
  scripts a refresh goes to the default. The language switcher now remembers
  the choice in the locale cookie, which the full tier's `/` redirect reads
  too, and it offers the site's other active language instead of assuming
  English and Polish; a site with one language shows none. `scripts/static-server.mjs` serves a build as the hosts do, sending
  `/en/` and `/en.html` on to `/en`, so `pnpm test:public` checks it with its headers. The generated `docs/static-hosting.md`
  covers both hosts, an nginx example, why GitHub Pages is not supported, and
  the move to the full tier: remove the field and run `pnpm run setup`, which
  seeds a new database from the same content files. A database seeded
  earlier keeps its content: the seed runs once and afterwards only links
  new media.

  `@carlinacms/sveltekit/server/security-headers` holds the public security
  headers: `createSiteHandle` sends them as before, and `staticHostHeaders()`
  writes the same values into `_headers`, so the tiers cannot drift apart.
  `staticHostRedirects()` writes `_redirects`. `@carlinacms/media/server/derivative-rendering`
  exports `renderMediaDerivative`, the media worker's encoder, which
  `pnpm media:derive` uses for the static tier's images; their URLs come from
  the engine's `projectResponsiveImageSource`. `carlinacms doctor` recognises
  the static tier and does not ask it for a migration journal.

  The starter's page loader no longer reads the query string while
  prerendering, its public page renders the hero image, and its footer links
  to the editor only on the full tier.

  Existing sites are on the full tier and need no change: without the field a
  site builds and runs exactly as before.

  Migration: None.

### Patch Changes

- Updated dependencies:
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
  `CARLINACMS_WORKERS=inline` (clear any `CARLINACMS_WORKERS=separate`, which
  overrides the file), deploy, check the log for `Inline workers running in this process`, and only then stop and disable the worker units. To switch
  back, set `separate`, start the worker units and deploy.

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

- [#24](https://github.com/lukaszliniewicz/carlinacms/pull/24) [`587efa5`](https://github.com/lukaszliniewicz/carlinacms/commit/587efa51d1aff62040e74c1a0881d8399352afc8) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The inline formatting toolbar now sits by the selected text when a selection
  starts at the end of one block, or ends at the start of another. It used to
  measure the selection's raw ends, so a selection from the end of a paragraph
  into the next one lifted the toolbar a line or more above the highlighted
  text. The new `@carlinacms/sveltekit/editor/selected-text` helper returns the
  part of a selection that holds text.

  Migration: None.

- [#22](https://github.com/lukaszliniewicz/carlinacms/pull/22) [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The hand-written framework MCP tools (discovery, media, maintenance, navigation, redirects, locales and site configuration) are now listed in `frameworkMcpTools` with a one-sentence reason each, and they are registered only through `registerFrameworkTool`, which rejects a tool name with no manifest entry. A new manifest test checks that every registered MCP tool is either the adapter of a registry operation or a listed framework tool, and that every listed framework tool is registered. Tool names, schemas, scopes and handlers are unchanged.

  Migration: None.

- [#24](https://github.com/lukaszliniewicz/carlinacms/pull/24) [`587efa5`](https://github.com/lukaszliniewicz/carlinacms/commit/587efa51d1aff62040e74c1a0881d8399352afc8) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Mermaid diagrams render with Mermaid 12.4.1 (from 11.16.0), and DOMPurify
  moves to 3.5.1 (from 3.4.12). Mermaid 12 requires DOMPurify 3.4.17 or later,
  so the two move together: a site then resolves a single DOMPurify copy, which
  the jsdom shim behind server-side diagram validation needs.

  Migration: None.

- [#31](https://github.com/lukaszliniewicz/carlinacms/pull/31) [`78f7e9b`](https://github.com/lukaszliniewicz/carlinacms/commit/78f7e9b98b4dcd262c5655d39afae204355cfca3) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Close small gaps left by data blocks and the page model work.

  A redirect can no longer hide a live page. The redirect screen and the
  `add_redirect` and `update_redirect` tools refuse an active redirect from the
  address of a published page (`/{locale}` for a home page, `/{locale}/{slug}`
  otherwise) with `redirects.source_live_page`. The address is compared as the
  site handle compares redirect paths, so a variant that differs only in letter
  case is refused too. A redirect from that address may still be
  saved switched off, and turned on once the page is unpublished or has moved.
  Kinds a module routes under its own path are not affected. A redirect that
  already leads from a live page's address keeps working; it is refused only
  when it is next changed or turned on, and turning it off or removing it is
  the fix.

  Translation review now checks that a data block translates a data block of
  the same kind. A translated block linked to a source data block of another
  kind, or a data block linked to an ordinary block, counts as outdated,
  whatever status a client saves for it, so it holds back a required review
  and asks for acknowledgement under an advisory one. Ordinary blocks are not
  compared with each other.

  The refusals of `setPrimaryLocale` (`set_primary_locale`) carry `locales.*`
  codes, translated in every interface language, like the other language
  refusals. The redirect and language MCP tools now report the service's code
  as the error code instead of a generic one; the status and retry hint are
  unchanged.

  The block palette shows a data block's label in the interface language from
  the `labels` map `defineDataBlock` already accepts, falling back to `label`
  when a language has no label or an empty one.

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

- Updated dependencies [[`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`fecd03d`](https://github.com/lukaszliniewicz/carlinacms/commit/fecd03d4c3914ae98ecc3f0ef4d17c079431a6dd), [`d474a36`](https://github.com/lukaszliniewicz/carlinacms/commit/d474a36f3861df6a60ff4a54f6fd4b051d555265), [`7c4b670`](https://github.com/lukaszliniewicz/carlinacms/commit/7c4b6705203756f5bd62fae904c430ac06e74552), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`deeaf21`](https://github.com/lukaszliniewicz/carlinacms/commit/deeaf211018d859803a399ff8936174a69926574), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a)]:
  - @carlinacms/core@0.9.0

Versions before 0.8.2 were released privately.

## 0.8.2

### Patch Changes

- `createSiteHandle` keeps a Content-Security-Policy that a route already set
  instead of replacing it with the site policy. The media route's sandbox
  policy for SVG files, replaced since 0.8.0, applies again, so scripts in an
  uploaded SVG cannot run when the file is opened directly.

  Environment: None.

  Migration: None.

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

- The rest of the editor now follows the interface language: sign-in, password
  reset, two-factor setup, account security and the agent sign-in consent,
  users and invitations, agent access, the dashboard and page list, the media
  library, brand, design, search engines, menus and redirects. The sign-in
  pages offer the language choice below the card.

  The wording no longer assumes a developer. Agent access speaks of agent apps,
  connected apps and a connection address rather than MCP, OAuth and endpoints,
  scope descriptions avoid "locale", "revision" and "token", and media chosen
  from the library is described as such instead of by its id.

  `createAdminLayoutLoad`'s `editorName` no longer defaults to English. Without
  it, page titles use a translated "{site} editor". A site that passed an English
  `editorName` only to get that default can drop it.

  Admin navigation items accept `labels`, a map from interface language to
  label, for module and site entries that have no engine translation.

  New package exports `./components/*.text` and `./components/admin/*.text`
  let modules reuse the engine's catalogues.

  Signing in no longer fails with "the editor session could not start" for a
  person who must change a temporary password and has used frontend edit mode
  before: the remembered edit mode now restricts page views only, not the
  sign-in and session requests.

  Environment: None.

  Migration: None.

- The page editor, the side-by-side translation view, page sections,
  publishing history, the rich text editor, the block palette, the Word import
  and the media picker now follow the interface language: English, Polish or
  German. Block names in the palette are translated by block kind at display
  time. Agents and MCP keep the block kit's English, and blocks from modules
  and sites keep their own labels.

  Editors no longer meet internal words or identifiers. "Source" and
  "target" are now "original" and "translation", and "Implementation content"
  is "Page sections". The draft's internal version number, the page's template
  kind and the item ids and field paths in page sections are no longer shown;
  an unchanged page says "All changes saved". Other plain-language changes:
  "Published" instead of "Live", "Image description" instead of "Alternative
  text", "Proportions" instead of "Reserved aspect ratio", "Line above the
  heading" instead of "Kicker", "Review menus" instead of "Review navigation",
  and "block" instead of "element" throughout.

  Content languages are named in the interface language ("French" in an
  English interface). A site's own `nativeName` is used only for a language
  the browser cannot name.

  `ElementPalette`'s `title` default now follows the interface language.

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

- Updated dependencies:
  - @carlinacms/core@0.8.2
