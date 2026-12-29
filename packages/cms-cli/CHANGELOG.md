# @carlinacms/cli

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

### Minor Changes

- [#118](https://github.com/lukaszliniewicz/carlinacms/pull/118) [`d6b3de5`](https://github.com/lukaszliniewicz/carlinacms/commit/d6b3de56e5dd3eb129f251feb364377003d6a0f9) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - A booking's price can change after it was made or paid. On the
  reservations screen staff give a discount, add a charge or change the number of
  guests, check what that does to the balance, and confirm it. A reduction first
  lowers what the guest still owes and refunds the rest; an increase becomes
  payable. New guest numbers are priced by the rules saved with the booking, or
  by an amount staff enter. The screen lists every change with its reason and the
  state of its refund. Staff get an email if a refund fails, or if nobody has
  confirmed it after a day. A cancellation afterwards applies its policy to the
  price the guest paid in the end.
  
  The screen now also lists bookings that wait for their first payment. Their
  price can change too, except for that first payment, whose amount the guest
  already has. The confirmation email states the price agreed by then.
  
  Agents get the same through `booking_reservation_awaiting_list`,
  `booking_reservation_price_read`, `booking_reservation_price_preview` and
  `booking_reservation_price_adjust`; the last one needs `booking:attest`.
  
  Payments provides the new `payments.price-adjustment` capability, which Booking
  requires when it takes payments. See
  `docs/architecture/booking-price-adjustments.md`.
  
  Migration: Booking 0024 adds the table `booking_reservation_adjustments` and the
  column `adjusted_minor` on `booking_payment_schedule_items`. Site code that
  compares a schedule item's `amount_minor` with the schedule's snapshot subtracts
  `adjusted_minor` first.

## 0.16.0

### Minor Changes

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

### Patch Changes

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

## 0.15.2

No changes in this release.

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

- [#102](https://github.com/lukaszliniewicz/carlinacms/pull/102) [`f12c1ca`](https://github.com/lukaszliniewicz/carlinacms/commit/f12c1ca8bd7bd9a04e22a19cff1241e51271b2cc) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - A new site installs one copy of `prosemirror-model` again. The template pinned
  it to 1.25.13 exactly, while the current `prosemirror-transform` needs 1.26, so
  a site got both and the rich-text editor had two sets of node classes. The
  template now declares the same range as `@carlinacms/sveltekit`.
  
  Migration: In a site's `package.json`, change `prosemirror-model` to `^1.25.13`,
  then run `pnpm install` and `pnpm dedupe`, as the upgrade guide describes.

## 0.15.0

### Minor Changes

- [#98](https://github.com/lukaszliniewicz/carlinacms/pull/98) [`c0d9e5f`](https://github.com/lukaszliniewicz/carlinacms/commit/c0d9e5fb22dc5cb4f67ec469ac0e6281378a6be7) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The Booking payment, completion and cancellation pages get the site's copy as
  `paymentPresentation` instead of `presentation`, which replaced the layout's
  theme and brand on those pages. A site renames it in its three payment
  `+page.svelte` files; the
  [upgrade guide](https://github.com/lukaszliniewicz/carlinacms/blob/main/docs/guides/upgrade-site.md#booking-payment-pages-0150)
  has the details.
  
  Migration: None.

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

## 0.14.2

No changes in this release.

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

### Patch Changes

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

- [#70](https://github.com/lukaszliniewicz/carlinacms/pull/70) [`7592818`](https://github.com/lukaszliniewicz/carlinacms/commit/759281858148a2676c35b0a186a2421528dd7cbb) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Generate starter sites with pnpm 12.30.1 in the site manifest and CI
  workflow, matching the platform release tooling.
  
  Migration: None.

- [#71](https://github.com/lukaszliniewicz/carlinacms/pull/71) [`538d06f`](https://github.com/lukaszliniewicz/carlinacms/commit/538d06f79bbb711eacfafda798638aac20e95769) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - `carlinacms upgrade` and `carlinacms add` now report recipe files that earlier
  releases wrote and the current recipes no longer write, without deleting them.
  A recipe declares them in `retiredFiles`, so the 0.10-era
  `src/lib/site/server/booking-payment-return-locale.ts` from the Stripe Checkout
  recipe is named on a site that still has it. The report says each file can be
  removed once the site no longer imports it. Files recorded in
  `carlinacms.recipeOutput` are still named as before.
  
  Site work: none required. Nothing is deleted, and a site removes a named file
  only after checking that nothing imports it.
  
  Migration: None.

- [#71](https://github.com/lukaszliniewicz/carlinacms/pull/71) [`538d06f`](https://github.com/lukaszliniewicz/carlinacms/commit/538d06f79bbb711eacfafda798638aac20e95769) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The generated site's seed now records a first revision for every page it
  publishes, alongside the publication, so History shows the seeded version
  instead of explaining that the page has none. An existing revision is kept, and
  a repeated seed does not add another. The reference site's seed does the same.
  
  Site work: none required. A site that has already applied its seed keeps its
  records; a fresh seed records the revisions.
  
  Migration: None.

- [#71](https://github.com/lukaszliniewicz/carlinacms/pull/71) [`538d06f`](https://github.com/lukaszliniewicz/carlinacms/commit/538d06f79bbb711eacfafda798638aac20e95769) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - `pnpm run setup` now records a `DATABASE_URL` supplied in the environment in
  the site's `.env`, so a later `pnpm start` uses the same database instead of
  starting without one. A value already written in `.env` is replaced by the
  supplied one, because it is the database this run prepares. The value is never
  printed, and it is written nowhere except `.env`.
  
  Site work: none required for a new site. An existing site keeps its own
  `scripts/setup.mjs` and may copy the updated one from the current template.
  
  Migration: None.

- [#73](https://github.com/lukaszliniewicz/carlinacms/pull/73) [`d163a39`](https://github.com/lukaszliniewicz/carlinacms/commit/d163a39dabdefa08ed8b2528a1cb6c7997f5b33a) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Generate starter sites with Vitest 5.1 and follow its migration contracts.
  Property tests import `* as fc` and await `fc.assert`.
  
  Vitest 5 clears every mock's recorded calls before each test (`clearMocks`
  now defaults to true). The platform's suites keep their assertions in the
  tests that record the calls, so no test needed a configuration opt-out.
  
  Site work: move site tests to Vitest 5.1. In property tests use `import * as
  fc` and `await fc.assert`; a test that inspects mock calls recorded in
  `beforeAll` or at module scope must record them where it asserts. jsdom 31.3
  and fast-check 5 arrive with the packages and the site's own test stack.
  
  Migration: None.

- [#73](https://github.com/lukaszliniewicz/carlinacms/pull/73) [`d163a39`](https://github.com/lukaszliniewicz/carlinacms/commit/d163a39dabdefa08ed8b2528a1cb6c7997f5b33a) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The starter template declares `"types": ["node"]` in its tsconfig and checks
  with svelte-check 4.8.1. TypeScript 7 defaults `types` to an empty list, so the
  explicit entry keeps the site's server globals when the compiler moves.
  TypeScript itself stays on 6.0.
  
  Site work: move to TypeScript 6.0 and add `"types": ["node"]` to the site's
  tsconfig, then run svelte-check 4.8.1.
  
  Migration: None.

## 0.12.1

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

- [#55](https://github.com/lukaszliniewicz/carlinacms/pull/55) [`b609906`](https://github.com/lukaszliniewicz/carlinacms/commit/b6099060571143e03f415e0c53ffcbd528a4f76c) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The booking page's protocol moves from the recipes into Booking, so a fix
  reaches an installation through an upgrade. Booking exports
  `createBookingPublicPage` from
  `@carlinacms/module-booking/server/public-routes`. It returns the page's `load`
  and its action table for the site's `flow`: `'payment'` mounts `offer`,
  `prepare-payment-details` and `confirm`, `'request'` mounts `offer`, `submit`
  and `confirm`. The factory also takes the site's `legalDocuments` port, which
  reads one published document (the recipes wire it to Consent), and the options
  a site may extend the page with: `extraFields` (a form field the site owns, such
  as a payment method), `afterSuccess` (for example a preference cookie; it is
  best effort, so a failing hook is logged and never blocks the completed
  booking's cookie updates or redirect), `decorate` (view fields merged over the
  page data, and carried into the page's load type) and
  `availabilityHorizonDays`. The action table is typed as exactly the mounted
  flow's actions. Statuses, message keys, cookies, headers, redirect
  targets and guard policies are unchanged, with one correction: a retried
  payment-details or confirmation request now checks for an earlier committed
  attempt before it runs the site's field parsers, so a parser that answers
  differently on the retry no longer refuses a step that already happened. The booking page route files of the
  Stripe Checkout, Booking with Consent and Payments recipes become calls of the
  factory and keep the pages, copy and layout.

  Site work: a site created earlier keeps its copy of the route file and it keeps
  working. `carlinacms profile sync` reconciles starter mounts only, not recipe
  files, so taking the factory means replacing the route file with the recipe's
  current version by hand and rerunning the site's tests. A site that extended
  the page (a payment-method field, a view field, a longer availability horizon)
  passes the extension as the option named above.

  Migration: None.

- [#55](https://github.com/lukaszliniewicz/carlinacms/pull/55) [`b609906`](https://github.com/lukaszliniewicz/carlinacms/commit/b6099060571143e03f415e0c53ffcbd528a4f76c) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The payment start and payment page routes of the Stripe Checkout profile move
  from the recipe into Booking, so a protocol fix reaches an installation through
  an upgrade. `@carlinacms/module-booking/server/public-routes` exports
  `createBookingPaymentStart` (with `extraFields`, `collectionFor`,
  `handoffTarget` and `beforeHostedRedirect`) and `createBookingPaymentPage`
  (with `decorate`, `siteCollectionView` and the site's `presentation`), and their
  option types. A hook's fields are part of the page's load type, and the
  payment page's `decorate` receives the resolved review on its `prepared`
  branch, so a site need not resolve the resume token again. Statuses, headers,
  cookies, redirects and messages are unchanged, with one correction: a retried
  payment start now checks for an earlier committed attempt before it runs the
  site's field parsers, so a parser that answers differently on the retry no
  longer refuses a payment that was already prepared.
  The recipe's `[locale]/booking/payment/start/+server.ts` and
  `[locale]/booking/payment/+page.server.ts` shrink to calls of these factories.

  Site work: a site created earlier keeps its copies of the route files and they
  keep working. `carlinacms profile sync` reconciles starter mounts only, not
  recipe files, so taking a factory means replacing the route file with the
  recipe's current version by hand and rerunning the site's tests. A site that
  extended a route (an extra payment field, its own collection choice, a
  bank-transfer handoff, a cookie to clear before the hosted redirect, extra page
  fields or its own payment view) passes the extension as the option named above.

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

- [#45](https://github.com/lukaszliniewicz/carlinacms/pull/45) [`39071bc`](https://github.com/lukaszliniewicz/carlinacms/commit/39071bcf3e1e58dd7174a0cf2bc495053f3a1da9) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The small public routes' protocol moves from the recipes into the packages, so
  a protocol fix reaches an installation through an upgrade. Consent exports
  `createConsentPreferenceSubmit`, `createConsentPreferencePage` and
  `createConsentDocumentPage` from `@carlinacms/module-consent/server/public-routes`.
  Booking exports `createBookingAbuseChallenge`, `createBookingPaymentReturnPage`
  and `createBookingPaymentReturnRedirect` (with a `beforeReturn` option) from
  `@carlinacms/module-booking/server/public-routes`. Stripe Checkout exports
  `createStripeWebhookRoute` (with a `gate` option that runs before the body is
  read) and `stripeFormActionSources` (with `formActionPaths`). Statuses, headers,
  redirects, cookies and messages are unchanged. The recipes' route files shrink
  to calls of these factories and keep the pages, copy and layout; a site that
  wants its own handler does not call the factory. The Stripe Checkout recipe no
  longer ships `booking-payment-return-locale.ts`, which moved into Booking as
  `uniqueBookingPaymentReturnLocale`.

  Site work: a site created earlier keeps its copies of the route files and they
  keep working. `carlinacms profile sync` reconciles starter mounts only, not
  recipe files, so taking a factory means replacing the route file with the
  recipe's current version by hand and rerunning the site's tests. A site that
  extended a route (a gate before the webhook, another form-action path, a
  pre-branch on the return redirect) passes the extension as the option named
  above.

  Migration: None.

### Patch Changes

- [#41](https://github.com/lukaszliniewicz/carlinacms/pull/41) [`50a4ef6`](https://github.com/lukaszliniewicz/carlinacms/commit/50a4ef6db32eb91cdf417a7f7b7ab5bc76096a27) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The CRM, Consent, Booking, Payments and Calendar modules and the iCalendar and
  Stripe Checkout integrations import their capability contracts from
  `@carlinacms/domain-contracts` and declare it as a dependency. The Stripe
  Checkout recipe's payment start route now calls Booking's factory, so a new
  site does not import the package directly.

  Site work: a site keeps its own imports until `carlinacms upgrade` rewrites
  them, and the upgrade declares `@carlinacms/domain-contracts` when a rewritten
  import needs it.

  Migration: None.

- [#46](https://github.com/lukaszliniewicz/carlinacms/pull/46) [`e0ac885`](https://github.com/lukaszliniewicz/carlinacms/commit/e0ac885bc46f59c0eac964a3d68eccca5dd276a6) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Three defects in the public routes of the Booking, Payments, Stripe Checkout
  and Consent profiles are fixed. A transient failure of the booking page's
  `offer` and `prepare-payment-details` actions now returns the browser's
  idempotency key, as `confirm` and `submit` already did, so the form resubmits
  with the key of the released claim. A failed site settings read on the payment
  page, `payment/start` and the localized payment complete and cancel pages now
  answers the bounded 503 instead of escaping as a 500. The privacy settings
  submit now answers 404 for a malformed or uninstalled locale instead of
  redirecting to it, and answers an empty 503 for a failure of the site settings,
  composition, guard ports or database. No other status code, message or header
  changes.

  Site work: a site that copied the generated recipe routes applies the same
  changes to its own booking page, payment page, `payment/start` route,
  localized payment complete and cancel pages and privacy settings submit
  route, or replaces them with the routes that call the package factories; a
  site that mounts `createConsentPreferenceSubmit` or
  `createBookingPaymentReturnPage` gets the fixes with the upgrade.

  Migration: None.

- [#47](https://github.com/lukaszliniewicz/carlinacms/pull/47) [`72911c0`](https://github.com/lukaszliniewicz/carlinacms/commit/72911c0017b7a066e5c1ca40109220bbdc013a02) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - `carlinacms profile sync` now brings `src/lib/site/server/tier.ts` along
  with the static tier's `robots.txt` and `sitemap.xml` mounts. A site created
  before the static tier was offered those mounts as safe updates without the
  helper they import, so applying them broke its build. The helper is now a
  profile file: the sync adds it as a new mount, and doctor counts it among the
  default mounts until it is there.

  The sync also holds back any new or updated mount that imports a `$lib`
  module the site lacks and the profile does not provide, instead of writing a
  file the site cannot build. `profile sync` names each held-back mount and the
  modules it needs, and doctor reports them as `profile-blocked`.

  To take the fix, run `carlinacms profile sync`, review the preview, and run
  it again with `--apply`. A site whose robots and sitemap mounts are unchanged
  receives the helper and both mounts; a site that customised them keeps its
  own.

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

## 0.10.0

### Minor Changes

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

- [#37](https://github.com/lukaszliniewicz/carlinacms/pull/37) [`813b53d`](https://github.com/lukaszliniewicz/carlinacms/commit/813b53d32b72c031ca7016b56419019c24d1b6b4) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The booking, payments and Stripe Checkout recipes now resolve the guest flow runtime of the route's own locale on the public booking page, in the load and in the offer, details and confirm actions. The page previously used the base policy, so a locale with its own legal documents or messages ran the flow on the wrong policy.

- [#39](https://github.com/lukaszliniewicz/carlinacms/pull/39) [`7f97f7b`](https://github.com/lukaszliniewicz/carlinacms/commit/7f97f7ba9204cb5e0a7e83b527236453a06c05dd) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The full tier now serves `/media/<id>/social.jpg`, the address the engine writes as a page's social image. It previously answered 404, so social previews had no image. `serveSocialImage` in `@carlinacms/media/server/routes` returns the 1200 px responsive JPEG, as the static tier's `social.jpg` is, and falls back to the original while the worker has not derived one. Caches revalidate the address hourly. The starter mounts it in `src/routes/media/[id]/social.jpg/+server.ts`; `carlinacms profile sync` adds the file to an existing site.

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
