# @carlinacms/module-booking

## 0.18.0

### Minor Changes

- [#122](https://github.com/lukaszliniewicz/carlinacms/pull/122) [`20b3073`](https://github.com/lukaszliniewicz/carlinacms/commit/20b30739be2f15656979f5b4a593ba1c35abc341) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - A cancellation now completes when the payment provider reports one of its
  refunds as failed. Until now the reservation stayed confirmed and its dates
  stayed blocked, with no way for staff to finish the cancellation. The provider
  has the money again in that case, so the site releases the dates, states the
  unpaid amount in the financial proof and emails staff to pay the guest another
  way. It does not send the refund again. If another refund of the same
  cancellation is still under way, the dates wait for that one, and the
  reservations screen shows the failed amount next to what the cancellation is
  waiting for.
  
  A cancellation that had already stopped for this reason completes once its
  failed background job is retried.
  
  For sites with their own adapters: the proof of
  `payments.cancellation-completion@2` can carry `failedRefundMinor`, and
  `refund-failed` is no longer one of its error codes. In the cancellation status,
  `refund-failed` now means that the cancellation is complete; before that,
  `delivery` describes the job and `failedRefund` states the amount. Until the
  cancellation is complete, Booking calls `reviewRefunds` with `leaveEnded`, and
  the provider then reports ended refunds from the ledger without a new lookup.
  
  Migration: None.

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

### Patch Changes

- Updated dependencies [[`20b3073`](https://github.com/lukaszliniewicz/carlinacms/commit/20b30739be2f15656979f5b4a593ba1c35abc341), [`a73e61e`](https://github.com/lukaszliniewicz/carlinacms/commit/a73e61e424b4812f2b8e24126d6b80b6e726f915), [`b686268`](https://github.com/lukaszliniewicz/carlinacms/commit/b686268cd1813be27b31379d0b0d92c984a51fb3), [`500503d`](https://github.com/lukaszliniewicz/carlinacms/commit/500503d973668656eadd4ea7823ee4fb688248aa), [`b78cadd`](https://github.com/lukaszliniewicz/carlinacms/commit/b78cadd70545062509757e967193a4bffe08ecf5)]:
  - @carlinacms/domain-contracts@0.18.0
  - @carlinacms/sveltekit@0.18.0
  - @carlinacms/agent@0.18.0
  - @carlinacms/core@0.18.0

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

### Patch Changes

- Updated dependencies [[`d8f6a76`](https://github.com/lukaszliniewicz/carlinacms/commit/d8f6a76f95456f8d591b99e8354506df4aa0994c), [`d6b3de5`](https://github.com/lukaszliniewicz/carlinacms/commit/d6b3de56e5dd3eb129f251feb364377003d6a0f9)]:
  - @carlinacms/agent@0.17.0
  - @carlinacms/sveltekit@0.17.0
  - @carlinacms/domain-contracts@0.17.0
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
  - @carlinacms/domain-contracts@0.16.0

## 0.15.2

### Patch Changes

- [#106](https://github.com/lukaszliniewicz/carlinacms/pull/106) [`03d6ae4`](https://github.com/lukaszliniewicz/carlinacms/commit/03d6ae4942e37472740a7bec0f3c9ba0826933d5) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - A brief database failure no longer costs a guest a started booking. A resume
  lookup that cannot answer now keeps the resume cookie and is reported as
  temporary: the booking page and the payment page answer 503, the booking
  actions release the submission so it can run again (an offer no longer goes on
  without releasing the previous dates), and the payment start asks the guest to
  try again instead of refusing.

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
- Updated dependencies [[`9a0a550`](https://github.com/lukaszliniewicz/carlinacms/commit/9a0a550f60c2ec67b4c57ff01b8ef8d690bfca4f)]:
  - @carlinacms/domain-contracts@0.15.2
  - @carlinacms/sveltekit@0.15.2
  - @carlinacms/agent@0.15.2
  - @carlinacms/core@0.15.2

## 0.15.1

### Patch Changes

- [#103](https://github.com/lukaszliniewicz/carlinacms/pull/103) [`254f7ef`](https://github.com/lukaszliniewicz/carlinacms/commit/254f7ef67a57d573c317cede9db16c21c6514daf) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - A guest can no longer be locked out of a payment for up to 24 hours by a brief
  database failure. When the check for an earlier commit fails, the Booking
  payment start and the payment details step release their claim, so the same
  submission may run again. When a payment step was committed but its claim could
  not be completed, submitting the form again leads to the payment instead of
  answering that the submission is still being processed. The booking forms no
  longer offer the key of a claim that could not be released.
  
  Migration: None.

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
- Updated dependencies [[`bfacddd`](https://github.com/lukaszliniewicz/carlinacms/commit/bfacddd11df3279dd702eccfff8c2f149cd62e1f)]:
  - @carlinacms/sveltekit@0.15.1
  - @carlinacms/agent@0.15.1
  - @carlinacms/core@0.15.1
  - @carlinacms/domain-contracts@0.15.1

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

### Patch Changes

- Updated dependencies [[`5984090`](https://github.com/lukaszliniewicz/carlinacms/commit/5984090fa5f95b8c4a202e42bba497442ae8275d)]:
  - @carlinacms/sveltekit@0.15.0
  - @carlinacms/agent@0.15.0
  - @carlinacms/core@0.15.0
  - @carlinacms/domain-contracts@0.15.0

## 0.14.2

### Patch Changes

- Updated dependencies []:
  - @carlinacms/agent@0.14.2
  - @carlinacms/core@0.14.2
  - @carlinacms/sveltekit@0.14.2
  - @carlinacms/domain-contracts@0.14.2

## 0.14.1

### Patch Changes

- Updated dependencies [[`96e154f`](https://github.com/lukaszliniewicz/carlinacms/commit/96e154fbd6a75f83d134b2142409683e28621d4f)]:
  - @carlinacms/sveltekit@0.14.1
  - @carlinacms/agent@0.14.1
  - @carlinacms/core@0.14.1
  - @carlinacms/domain-contracts@0.14.1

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
  - @carlinacms/domain-contracts@0.14.0

## 0.13.1

### Patch Changes

- Updated dependencies [[`2638e79`](https://github.com/lukaszliniewicz/carlinacms/commit/2638e7927a214059543dcde915668324002aca8d)]:
  - @carlinacms/sveltekit@0.13.1
  - @carlinacms/agent@0.13.1
  - @carlinacms/core@0.13.1
  - @carlinacms/domain-contracts@0.13.1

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

- [#71](https://github.com/lukaszliniewicz/carlinacms/pull/71) [`538d06f`](https://github.com/lukaszliniewicz/carlinacms/commit/538d06f79bbb711eacfafda798638aac20e95769) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - REST omission reasons now distinguish operations that need more than the
  module-wide explanation. A module keeps its single reason where it is true for
  every operation, and an operation that also requires an explicit operator
  attestation says so, since its MCP tool is the adapter that carries the
  attestation field. The app-password creation reason names its attestation too.
  The transport parity suite now requires a non-empty reason for every omitted
  transport and an attestation mention for every attested operation without REST.
  
  Site work: none required.
  
  Migration: None.
- Updated dependencies [[`1600ce0`](https://github.com/lukaszliniewicz/carlinacms/commit/1600ce0297e7eef8752f274c80e7753b6e3f9344), [`0ec0fba`](https://github.com/lukaszliniewicz/carlinacms/commit/0ec0fba7c882e1bfeeed3d3c72815799cd8008ff), [`3099ef9`](https://github.com/lukaszliniewicz/carlinacms/commit/3099ef9f0912cff193c719e3ea9790354dc4d258), [`d163a39`](https://github.com/lukaszliniewicz/carlinacms/commit/d163a39dabdefa08ed8b2528a1cb6c7997f5b33a), [`538d06f`](https://github.com/lukaszliniewicz/carlinacms/commit/538d06f79bbb711eacfafda798638aac20e95769), [`538d06f`](https://github.com/lukaszliniewicz/carlinacms/commit/538d06f79bbb711eacfafda798638aac20e95769)]:
  - @carlinacms/sveltekit@0.13.0
  - @carlinacms/agent@0.13.0
  - @carlinacms/core@0.13.0
  - @carlinacms/domain-contracts@0.13.0

## 0.12.1

### Patch Changes

- Updated dependencies [[`4b760f1`](https://github.com/lukaszliniewicz/carlinacms/commit/4b760f189d695c0099b462be099a4a99a5899599), [`4b760f1`](https://github.com/lukaszliniewicz/carlinacms/commit/4b760f189d695c0099b462be099a4a99a5899599)]:
  - @carlinacms/sveltekit@0.12.1
  - @carlinacms/agent@0.12.1
  - @carlinacms/core@0.12.1
  - @carlinacms/domain-contracts@0.12.1

## 0.12.0

### Patch Changes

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
  - @carlinacms/domain-contracts@0.12.0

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

- Updated dependencies [[`5b666b3`](https://github.com/lukaszliniewicz/carlinacms/commit/5b666b31e81a3c452af835291a48559fa2c9978d), [`d527bd1`](https://github.com/lukaszliniewicz/carlinacms/commit/d527bd13ed00cb64dc9cd7176ea6627d364b692e), [`efcd07e`](https://github.com/lukaszliniewicz/carlinacms/commit/efcd07e6c7feb2766d1ac61c75129fdb5dcdd97a), [`9c95e25`](https://github.com/lukaszliniewicz/carlinacms/commit/9c95e25e0c125ae22a728f6bd232bed782b6e902), [`9c95e25`](https://github.com/lukaszliniewicz/carlinacms/commit/9c95e25e0c125ae22a728f6bd232bed782b6e902), [`cb9e6ff`](https://github.com/lukaszliniewicz/carlinacms/commit/cb9e6ff3dbf166317a098652e08dafdf05ce0ba8), [`0d05c5d`](https://github.com/lukaszliniewicz/carlinacms/commit/0d05c5db2af8fc6a93c65a66d2b2a60fef9919f9), [`0d05c5d`](https://github.com/lukaszliniewicz/carlinacms/commit/0d05c5db2af8fc6a93c65a66d2b2a60fef9919f9), [`bebf601`](https://github.com/lukaszliniewicz/carlinacms/commit/bebf6014cb3ecc19191b7ebc0e1091ecafba7822)]:
  - @carlinacms/agent@0.11.0
  - @carlinacms/sveltekit@0.11.0
  - @carlinacms/core@0.11.0
  - @carlinacms/domain-contracts@0.11.0

## 0.10.0

### Patch Changes

- Updated dependencies [[`2749a58`](https://github.com/lukaszliniewicz/carlinacms/commit/2749a58f84093a63008be803635633703ddee3f5), [`abfc56e`](https://github.com/lukaszliniewicz/carlinacms/commit/abfc56e459d3cec02d94ffe9c03f5cf195feab30), [`f951eae`](https://github.com/lukaszliniewicz/carlinacms/commit/f951eaecbf4644851dd64f651f66f24556dcd203)]:
  - @carlinacms/sveltekit@0.10.0
  - @carlinacms/core@0.10.0

## 0.9.0

### Minor Changes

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
