# @carlinacms/integration-stripe-checkout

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

### Patch Changes

- Updated dependencies [[`20b3073`](https://github.com/lukaszliniewicz/carlinacms/commit/20b30739be2f15656979f5b4a593ba1c35abc341), [`a73e61e`](https://github.com/lukaszliniewicz/carlinacms/commit/a73e61e424b4812f2b8e24126d6b80b6e726f915), [`b686268`](https://github.com/lukaszliniewicz/carlinacms/commit/b686268cd1813be27b31379d0b0d92c984a51fb3), [`500503d`](https://github.com/lukaszliniewicz/carlinacms/commit/500503d973668656eadd4ea7823ee4fb688248aa), [`b78cadd`](https://github.com/lukaszliniewicz/carlinacms/commit/b78cadd70545062509757e967193a4bffe08ecf5)]:
  - @carlinacms/module-payments@0.18.0
  - @carlinacms/domain-contracts@0.18.0
  - @carlinacms/sveltekit@0.18.0
  - @carlinacms/core@0.18.0

## 0.17.0

### Patch Changes

- Updated dependencies [[`d8f6a76`](https://github.com/lukaszliniewicz/carlinacms/commit/d8f6a76f95456f8d591b99e8354506df4aa0994c), [`d6b3de5`](https://github.com/lukaszliniewicz/carlinacms/commit/d6b3de56e5dd3eb129f251feb364377003d6a0f9)]:
  - @carlinacms/sveltekit@0.17.0
  - @carlinacms/module-payments@0.17.0
  - @carlinacms/domain-contracts@0.17.0
  - @carlinacms/core@0.17.0

## 0.16.0

### Patch Changes

- Updated dependencies [[`d8a7b57`](https://github.com/lukaszliniewicz/carlinacms/commit/d8a7b5779cdd1452650b076f0f4a7978edacf682), [`4fa3876`](https://github.com/lukaszliniewicz/carlinacms/commit/4fa387619c5a2d25178b24426dfb084a8798b712), [`f362cf8`](https://github.com/lukaszliniewicz/carlinacms/commit/f362cf86f36d97807523f61fbbece3bcb5f5cf43), [`d8a7b57`](https://github.com/lukaszliniewicz/carlinacms/commit/d8a7b5779cdd1452650b076f0f4a7978edacf682), [`8120349`](https://github.com/lukaszliniewicz/carlinacms/commit/8120349fbf5e4d36f1e1bf0c7c417f27d06b808c), [`4a77a9f`](https://github.com/lukaszliniewicz/carlinacms/commit/4a77a9f359624a3d6f34189fd13ca47a56318a1d), [`8120349`](https://github.com/lukaszliniewicz/carlinacms/commit/8120349fbf5e4d36f1e1bf0c7c417f27d06b808c)]:
  - @carlinacms/sveltekit@0.16.0
  - @carlinacms/core@0.16.0
  - @carlinacms/module-payments@0.16.0
  - @carlinacms/domain-contracts@0.16.0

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
- Updated dependencies [[`9a0a550`](https://github.com/lukaszliniewicz/carlinacms/commit/9a0a550f60c2ec67b4c57ff01b8ef8d690bfca4f)]:
  - @carlinacms/domain-contracts@0.15.2
  - @carlinacms/sveltekit@0.15.2
  - @carlinacms/module-payments@0.15.2
  - @carlinacms/core@0.15.2

## 0.15.1

### Patch Changes

- Updated dependencies [[`bfacddd`](https://github.com/lukaszliniewicz/carlinacms/commit/bfacddd11df3279dd702eccfff8c2f149cd62e1f)]:
  - @carlinacms/sveltekit@0.15.1
  - @carlinacms/module-payments@0.15.1
  - @carlinacms/core@0.15.1
  - @carlinacms/domain-contracts@0.15.1

## 0.15.0

### Minor Changes

- [#97](https://github.com/lukaszliniewicz/carlinacms/pull/97) [`fad39b6`](https://github.com/lukaszliniewicz/carlinacms/commit/fad39b6f659daac725228709277281648f38cfef) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The Stripe adapter uses `stripe` 23.4.0 and API version `2026-12-16.endive`, and
  accepts webhook events in that version only. A site that takes payments needs a
  second webhook endpoint before it deploys this release. `paymentMethodTypes` now
  limits Checkout to the listed methods that are also turned on in the Stripe
  Dashboard. The steps are in the
  [upgrade guide](https://github.com/lukaszliniewicz/carlinacms/blob/main/docs/guides/upgrade-site.md#stripe-api-version-2026-12-16endive-0150).
  
  Migration: None.

### Patch Changes

- Updated dependencies [[`5984090`](https://github.com/lukaszliniewicz/carlinacms/commit/5984090fa5f95b8c4a202e42bba497442ae8275d)]:
  - @carlinacms/sveltekit@0.15.0
  - @carlinacms/module-payments@0.15.0
  - @carlinacms/core@0.15.0
  - @carlinacms/domain-contracts@0.15.0

## 0.14.2

### Patch Changes

- Updated dependencies []:
  - @carlinacms/core@0.14.2
  - @carlinacms/sveltekit@0.14.2
  - @carlinacms/domain-contracts@0.14.2
  - @carlinacms/module-payments@0.14.2

## 0.14.1

### Patch Changes

- Updated dependencies [[`96e154f`](https://github.com/lukaszliniewicz/carlinacms/commit/96e154fbd6a75f83d134b2142409683e28621d4f)]:
  - @carlinacms/sveltekit@0.14.1
  - @carlinacms/module-payments@0.14.1
  - @carlinacms/core@0.14.1
  - @carlinacms/domain-contracts@0.14.1

## 0.14.0

### Patch Changes

- Updated dependencies [[`327e0cd`](https://github.com/lukaszliniewicz/carlinacms/commit/327e0cda9fe02202c91ac0dd69e8a5e08d18e9e3), [`8028465`](https://github.com/lukaszliniewicz/carlinacms/commit/8028465bb2af2d549d2edc861090f86f792288d7), [`9b6ed3d`](https://github.com/lukaszliniewicz/carlinacms/commit/9b6ed3d9b45922aa2bb093a79aa322799c860b31), [`3395673`](https://github.com/lukaszliniewicz/carlinacms/commit/33956732085f17535ee9949c66edf8099c5b0b12), [`1d71860`](https://github.com/lukaszliniewicz/carlinacms/commit/1d718604d4f5a146b2b41316a7790f771b33d3e3), [`40d268e`](https://github.com/lukaszliniewicz/carlinacms/commit/40d268ed8c278fb996ba7fc2a332f112984dacf2), [`2111069`](https://github.com/lukaszliniewicz/carlinacms/commit/211106956f451a936c07ddaad2ee49c814d45015)]:
  - @carlinacms/sveltekit@0.14.0
  - @carlinacms/core@0.14.0
  - @carlinacms/module-payments@0.14.0
  - @carlinacms/domain-contracts@0.14.0

## 0.13.1

### Patch Changes

- Updated dependencies [[`2638e79`](https://github.com/lukaszliniewicz/carlinacms/commit/2638e7927a214059543dcde915668324002aca8d)]:
  - @carlinacms/sveltekit@0.13.1
  - @carlinacms/module-payments@0.13.1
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

- Updated dependencies [[`1600ce0`](https://github.com/lukaszliniewicz/carlinacms/commit/1600ce0297e7eef8752f274c80e7753b6e3f9344), [`0ec0fba`](https://github.com/lukaszliniewicz/carlinacms/commit/0ec0fba7c882e1bfeeed3d3c72815799cd8008ff), [`3099ef9`](https://github.com/lukaszliniewicz/carlinacms/commit/3099ef9f0912cff193c719e3ea9790354dc4d258), [`d163a39`](https://github.com/lukaszliniewicz/carlinacms/commit/d163a39dabdefa08ed8b2528a1cb6c7997f5b33a), [`538d06f`](https://github.com/lukaszliniewicz/carlinacms/commit/538d06f79bbb711eacfafda798638aac20e95769), [`538d06f`](https://github.com/lukaszliniewicz/carlinacms/commit/538d06f79bbb711eacfafda798638aac20e95769)]:
  - @carlinacms/sveltekit@0.13.0
  - @carlinacms/core@0.13.0
  - @carlinacms/domain-contracts@0.13.0
  - @carlinacms/module-payments@0.13.0

## 0.12.1

### Patch Changes

- Updated dependencies [[`4b760f1`](https://github.com/lukaszliniewicz/carlinacms/commit/4b760f189d695c0099b462be099a4a99a5899599), [`4b760f1`](https://github.com/lukaszliniewicz/carlinacms/commit/4b760f189d695c0099b462be099a4a99a5899599)]:
  - @carlinacms/sveltekit@0.12.1
  - @carlinacms/module-payments@0.12.1
  - @carlinacms/core@0.12.1
  - @carlinacms/domain-contracts@0.12.1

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
  - @carlinacms/domain-contracts@0.12.0
  - @carlinacms/module-payments@0.12.0

## 0.11.0

### Minor Changes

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

- Updated dependencies [[`5b666b3`](https://github.com/lukaszliniewicz/carlinacms/commit/5b666b31e81a3c452af835291a48559fa2c9978d), [`d527bd1`](https://github.com/lukaszliniewicz/carlinacms/commit/d527bd13ed00cb64dc9cd7176ea6627d364b692e), [`50a4ef6`](https://github.com/lukaszliniewicz/carlinacms/commit/50a4ef6db32eb91cdf417a7f7b7ab5bc76096a27), [`efcd07e`](https://github.com/lukaszliniewicz/carlinacms/commit/efcd07e6c7feb2766d1ac61c75129fdb5dcdd97a), [`9c95e25`](https://github.com/lukaszliniewicz/carlinacms/commit/9c95e25e0c125ae22a728f6bd232bed782b6e902), [`9c95e25`](https://github.com/lukaszliniewicz/carlinacms/commit/9c95e25e0c125ae22a728f6bd232bed782b6e902), [`cb9e6ff`](https://github.com/lukaszliniewicz/carlinacms/commit/cb9e6ff3dbf166317a098652e08dafdf05ce0ba8), [`0d05c5d`](https://github.com/lukaszliniewicz/carlinacms/commit/0d05c5db2af8fc6a93c65a66d2b2a60fef9919f9), [`0d05c5d`](https://github.com/lukaszliniewicz/carlinacms/commit/0d05c5db2af8fc6a93c65a66d2b2a60fef9919f9), [`bebf601`](https://github.com/lukaszliniewicz/carlinacms/commit/bebf6014cb3ecc19191b7ebc0e1091ecafba7822)]:
  - @carlinacms/sveltekit@0.11.0
  - @carlinacms/module-payments@0.11.0
  - @carlinacms/core@0.11.0
  - @carlinacms/domain-contracts@0.11.0

## 0.10.0

### Patch Changes

- Updated dependencies [[`2749a58`](https://github.com/lukaszliniewicz/carlinacms/commit/2749a58f84093a63008be803635633703ddee3f5), [`abfc56e`](https://github.com/lukaszliniewicz/carlinacms/commit/abfc56e459d3cec02d94ffe9c03f5cf195feab30), [`f951eae`](https://github.com/lukaszliniewicz/carlinacms/commit/f951eaecbf4644851dd64f651f66f24556dcd203)]:
  - @carlinacms/sveltekit@0.10.0
  - @carlinacms/module-payments@0.10.0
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

- Updated dependencies [[`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`fecd03d`](https://github.com/lukaszliniewicz/carlinacms/commit/fecd03d4c3914ae98ecc3f0ef4d17c079431a6dd), [`d474a36`](https://github.com/lukaszliniewicz/carlinacms/commit/d474a36f3861df6a60ff4a54f6fd4b051d555265), [`7c4b670`](https://github.com/lukaszliniewicz/carlinacms/commit/7c4b6705203756f5bd62fae904c430ac06e74552), [`587efa5`](https://github.com/lukaszliniewicz/carlinacms/commit/587efa51d1aff62040e74c1a0881d8399352afc8), [`0719ea4`](https://github.com/lukaszliniewicz/carlinacms/commit/0719ea4709a8cba0d1c1db601d63cf78f3da1e94), [`535adcf`](https://github.com/lukaszliniewicz/carlinacms/commit/535adcfae206d2db48126f816b41aa72928d322e), [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`587efa5`](https://github.com/lukaszliniewicz/carlinacms/commit/587efa51d1aff62040e74c1a0881d8399352afc8), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`deeaf21`](https://github.com/lukaszliniewicz/carlinacms/commit/deeaf211018d859803a399ff8936174a69926574), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`78f7e9b`](https://github.com/lukaszliniewicz/carlinacms/commit/78f7e9b98b4dcd262c5655d39afae204355cfca3), [`f122e31`](https://github.com/lukaszliniewicz/carlinacms/commit/f122e318fa47e88e04579823e3e6d5e0e83aade6), [`587efa5`](https://github.com/lukaszliniewicz/carlinacms/commit/587efa51d1aff62040e74c1a0881d8399352afc8)]:
  - @carlinacms/core@0.9.0
  - @carlinacms/sveltekit@0.9.0
  - @carlinacms/module-payments@0.9.0

Versions before 0.8.2 were released privately.

## 0.8.2

### Patch Changes

- Updated dependencies:
  - @carlinacms/core@0.8.2
  - @carlinacms/sveltekit@0.8.2
  - @carlinacms/module-payments@0.8.2
