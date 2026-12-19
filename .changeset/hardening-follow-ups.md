---
'@carlinacms/core': minor
'@carlinacms/sveltekit': minor
'@carlinacms/module-booking': minor
'@carlinacms/module-calendar': minor
'@carlinacms/module-consent': minor
'@carlinacms/module-payments': minor
'@carlinacms/module-crm': minor
'@carlinacms/module-news': minor
'@carlinacms/module-documentation': minor
'@carlinacms/integration-google-calendar': minor
'@carlinacms/integration-icalendar': minor
---

Stale versions get their own error codes, a missing database one code, the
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
