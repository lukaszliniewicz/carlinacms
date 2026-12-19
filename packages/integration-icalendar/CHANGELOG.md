# @carlinacms/integration-icalendar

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

- Updated dependencies [[`5b666b3`](https://github.com/lukaszliniewicz/carlinacms/commit/5b666b31e81a3c452af835291a48559fa2c9978d), [`d527bd1`](https://github.com/lukaszliniewicz/carlinacms/commit/d527bd13ed00cb64dc9cd7176ea6627d364b692e), [`50a4ef6`](https://github.com/lukaszliniewicz/carlinacms/commit/50a4ef6db32eb91cdf417a7f7b7ab5bc76096a27), [`efcd07e`](https://github.com/lukaszliniewicz/carlinacms/commit/efcd07e6c7feb2766d1ac61c75129fdb5dcdd97a), [`9c95e25`](https://github.com/lukaszliniewicz/carlinacms/commit/9c95e25e0c125ae22a728f6bd232bed782b6e902), [`9c95e25`](https://github.com/lukaszliniewicz/carlinacms/commit/9c95e25e0c125ae22a728f6bd232bed782b6e902), [`cb9e6ff`](https://github.com/lukaszliniewicz/carlinacms/commit/cb9e6ff3dbf166317a098652e08dafdf05ce0ba8), [`0d05c5d`](https://github.com/lukaszliniewicz/carlinacms/commit/0d05c5db2af8fc6a93c65a66d2b2a60fef9919f9), [`0d05c5d`](https://github.com/lukaszliniewicz/carlinacms/commit/0d05c5db2af8fc6a93c65a66d2b2a60fef9919f9), [`bebf601`](https://github.com/lukaszliniewicz/carlinacms/commit/bebf6014cb3ecc19191b7ebc0e1091ecafba7822)]:
  - @carlinacms/sveltekit@0.11.0
  - @carlinacms/module-calendar@0.11.0
  - @carlinacms/core@0.11.0
  - @carlinacms/domain-contracts@0.11.0

## 0.10.0

### Patch Changes

- Updated dependencies [[`2749a58`](https://github.com/lukaszliniewicz/carlinacms/commit/2749a58f84093a63008be803635633703ddee3f5), [`abfc56e`](https://github.com/lukaszliniewicz/carlinacms/commit/abfc56e459d3cec02d94ffe9c03f5cf195feab30), [`f951eae`](https://github.com/lukaszliniewicz/carlinacms/commit/f951eaecbf4644851dd64f651f66f24556dcd203)]:
  - @carlinacms/sveltekit@0.10.0
  - @carlinacms/module-calendar@0.10.0
  - @carlinacms/core@0.10.0

## 0.9.0

### Patch Changes

- Updated dependencies [[`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`fecd03d`](https://github.com/lukaszliniewicz/carlinacms/commit/fecd03d4c3914ae98ecc3f0ef4d17c079431a6dd), [`d474a36`](https://github.com/lukaszliniewicz/carlinacms/commit/d474a36f3861df6a60ff4a54f6fd4b051d555265), [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`7c4b670`](https://github.com/lukaszliniewicz/carlinacms/commit/7c4b6705203756f5bd62fae904c430ac06e74552), [`587efa5`](https://github.com/lukaszliniewicz/carlinacms/commit/587efa51d1aff62040e74c1a0881d8399352afc8), [`0719ea4`](https://github.com/lukaszliniewicz/carlinacms/commit/0719ea4709a8cba0d1c1db601d63cf78f3da1e94), [`535adcf`](https://github.com/lukaszliniewicz/carlinacms/commit/535adcfae206d2db48126f816b41aa72928d322e), [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`587efa5`](https://github.com/lukaszliniewicz/carlinacms/commit/587efa51d1aff62040e74c1a0881d8399352afc8), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`deeaf21`](https://github.com/lukaszliniewicz/carlinacms/commit/deeaf211018d859803a399ff8936174a69926574), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`78f7e9b`](https://github.com/lukaszliniewicz/carlinacms/commit/78f7e9b98b4dcd262c5655d39afae204355cfca3), [`f122e31`](https://github.com/lukaszliniewicz/carlinacms/commit/f122e318fa47e88e04579823e3e6d5e0e83aade6), [`587efa5`](https://github.com/lukaszliniewicz/carlinacms/commit/587efa51d1aff62040e74c1a0881d8399352afc8)]:
  - @carlinacms/core@0.9.0
  - @carlinacms/sveltekit@0.9.0
  - @carlinacms/module-calendar@0.9.0

Versions before 0.8.2 were released privately.

## 0.8.2

### Patch Changes

- Updated dependencies:
  - @carlinacms/core@0.8.2
  - @carlinacms/sveltekit@0.8.2
  - @carlinacms/module-calendar@0.8.2
