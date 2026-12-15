# Scheduled Booking communications

The Booking v19 ledger schedules bank-transfer deposit reminders, an overdue
owner notice, and arrival instructions. Installation settings, private access
details and activation remain installation-owned. Accepted artifacts and deployment evidence are installation records, not platform contracts.

## Authority and scheduling

`booking_scheduled_mail_dispatches` is separate from the reservation-confirmation
ledger. Its closed payment basis requires schedule/item/hold identities; its
arrival basis requires a reservation. Each topic has one immutable snapshot,
deduplication key, Message-ID and durable job. Old migrations and message
snapshots remain unchanged. Payment templates use version 3; the new arrival
template uses version 1, both with matching localized text/HTML alternatives.

The first required bank-transfer obligation binding commits its guest reminder
and owner notice in the same transaction. The immutable hold deadline determines
their due times. Hosted checkout and the balance due on arrival do not create
these notices. Enabling settings later does not backfill existing obligations.
An incomplete but valid first-deposit binding retries until the aggregate is
collectable, while a changed or invalid source stops delivery.

A guest reminder is eligible only before expiry and before any deposit payment.
The owner notice remains eligible after expiry, with a seven-day bounded window,
so the operator can review the original requested amount against the payment
ledger. Confirmed settlement suppresses both; late reconciliation prevents
automatic notices without reopening inventory.

Arrival materialization uses the quote's civil dates and IANA timezone. It queues
only inside the configured window, ending at check-in. Gaps and overlaps fail
closed. A confirmed deposit is sufficient even if the arrival-day balance is
unpaid. Any cancellation request, restricted identity or inactive source blocks
production/delivery. An installation's bounded keyset scan must carry the cursor
across cycles, including past candidates in different timezones.

Private arrival details are read when a due message is materialized, rather than
at booking time. There is one arrival message per reservation; edits never replace
or automatically resend a committed message.

## Delivery fence and privacy

The existing durable mail worker supplies leases, send-intent evidence, explicit
retryable rejection, permanent/uncertain stopping and accepted-only CRM repair.
The scheduled owner is closed and its job payload contains only the version and
dispatch UUID. A mutable outbox retry time must not precede the dispatch's
immutable due time. Eligibility uses database time even if a worker clock claims
a job early.

Business locks precede the outbox/dispatch locks. The installation's
`isPolicyEnabled(input, transaction)` callback must read its current private
settings through that active transaction and hold its settings lock until send
intent commits. A temporary lookup/storage failure retries; it cannot become a
silent permanent suppression. Arrival delivery must verify the exact current
settings version/hash, so an older queued PIN cannot cross a later settings edit.
Payment notices check the current enable switch while retaining their historical
transfer instructions/reference.

After send intent commits, cancellation, settlement or settings changes cannot
undo an SMTP submission. An ambiguous outcome needs operator review; a stable
Message-ID is not an exactly-once transport guarantee. CRM repair after accepted
SMTP skips business/policy eligibility and never submits SMTP again.

Booking privacy discovers both communication ledgers through locked intake/party
identity even before confirmation. Processing work fences redaction; restriction,
anonymization and bounded private export retain that fence. Generic audit/status
contains no recipient, body, PIN, provider payload or policy hash. Stored bodies
remain private data subject to retention and authorized export.

The old confirmation handlers retain their prior eligibility contract. A queued
confirmation can still be submitted after a later cancellation; this adjacent
ordering issue is deferred and must be considered during production acceptance.

## Installation and acceptance

An installation may add private append-only settings and one current-version pointer, outside
the generic public `siteSettings` projection. Admin/MCP use the same registered
read/update operations with optimistic locking, exact replay, administrator scope
and explicit attestation. PIN input supports keep/set/clear; safe reads report only
whether a PIN is configured. UI and MCP also expose delivery metadata without
automatic resend.

Installation timing defaults are installation-owned policy, not platform defaults: for example, check-in 14:00, check-out 11:00, arrival lead two days at 10:00,
payment reminder lead 24 hours and overdue delay zero. Both automation switches
are off. Arrival activation requires location, contact and all three localized
instruction fields. Old accepted terms/receipts are immutable; a new reviewed
terms revision must reconcile historical 16:00/10:00 copy with the chosen defaults.

Acceptance requires exact packed installation artifacts, native MySQL/MariaDB
migration and runtime proofs, settings concurrency/PIN fences, privacy/retention,
browser accessibility/responsive checks and authenticated MCP reads/updates.
Mailpit proof establishes worker behavior, not external delivery or Inbox receipt.
