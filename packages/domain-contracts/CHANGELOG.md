# @carlinacms/domain-contracts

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

- Updated dependencies [[`500503d`](https://github.com/lukaszliniewicz/carlinacms/commit/500503d973668656eadd4ea7823ee4fb688248aa), [`b78cadd`](https://github.com/lukaszliniewicz/carlinacms/commit/b78cadd70545062509757e967193a4bffe08ecf5)]:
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

- Updated dependencies []:
  - @carlinacms/core@0.17.0

## 0.16.0

### Patch Changes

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

- Updated dependencies []:
  - @carlinacms/core@0.15.1

## 0.15.0

### Patch Changes

- Updated dependencies []:
  - @carlinacms/core@0.15.0

## 0.14.2

### Patch Changes

- Updated dependencies []:
  - @carlinacms/core@0.14.2

## 0.14.1

### Patch Changes

- Updated dependencies []:
  - @carlinacms/core@0.14.1

## 0.14.0

### Patch Changes

- Updated dependencies [[`3395673`](https://github.com/lukaszliniewicz/carlinacms/commit/33956732085f17535ee9949c66edf8099c5b0b12)]:
  - @carlinacms/core@0.14.0

## 0.13.1

### Patch Changes

- Updated dependencies []:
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

- Updated dependencies [[`d163a39`](https://github.com/lukaszliniewicz/carlinacms/commit/d163a39dabdefa08ed8b2528a1cb6c7997f5b33a), [`538d06f`](https://github.com/lukaszliniewicz/carlinacms/commit/538d06f79bbb711eacfafda798638aac20e95769), [`538d06f`](https://github.com/lukaszliniewicz/carlinacms/commit/538d06f79bbb711eacfafda798638aac20e95769)]:
  - @carlinacms/core@0.13.0

## 0.12.1

### Patch Changes

- Updated dependencies []:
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

- Updated dependencies [[`6f95202`](https://github.com/lukaszliniewicz/carlinacms/commit/6f95202e3071c75776bed8c5ec8d63e35bc2234a), [`5aa6a4b`](https://github.com/lukaszliniewicz/carlinacms/commit/5aa6a4b08fa80148c285a60a1ee3225e407ed834), [`d5be0cb`](https://github.com/lukaszliniewicz/carlinacms/commit/d5be0cbf63267e472f89e83babe090d15ea48be0)]:
  - @carlinacms/core@0.12.0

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

### Patch Changes

- Updated dependencies [[`d527bd1`](https://github.com/lukaszliniewicz/carlinacms/commit/d527bd13ed00cb64dc9cd7176ea6627d364b692e), [`efcd07e`](https://github.com/lukaszliniewicz/carlinacms/commit/efcd07e6c7feb2766d1ac61c75129fdb5dcdd97a), [`9c95e25`](https://github.com/lukaszliniewicz/carlinacms/commit/9c95e25e0c125ae22a728f6bd232bed782b6e902), [`cb9e6ff`](https://github.com/lukaszliniewicz/carlinacms/commit/cb9e6ff3dbf166317a098652e08dafdf05ce0ba8)]:
  - @carlinacms/core@0.11.0
