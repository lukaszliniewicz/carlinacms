# Booking cancellation preflight

The trusted server-only `createBookingCancellationPreflight` joins a confirmed
Booking reservation's immutable quote and closed payment schedule to the
`payments.cancellation-inspection` Core capability. This is a read-only diagnostic,
not a cancellation command. Installation code must authorize staff access before
calling it; no admin/public operation or generated worker is registered.

## Evidence and calculation

Booking reads a confirmed reservation at the caller's expected version, verifies
its quote hash, and checks the entire confirmed schedule against its immutable
snapshot and bound items. Every obligation must have its exact owner reference,
amount and currency. Missing, incomplete, drifted or unsupported evidence fails
closed. Manual/unpaid reservations currently return `unavailable`; they need a
separate proven no-payment path.

Payments reads the requested obligations and their attempts, settlements, refunds,
disputes and suspension audits in one explicitly read-only, repeatable-read,
consistent database snapshot. It checks ledger totals and bounds each child set
at 256 rows, refusing overflow instead of truncating. Reversed settlements and
expired obligations remain unsupported. The result includes recorded totals,
versions and unresolved-work counts, excluding customer data and provider IDs.
The observation timestamp is sampled on transaction entry; it is diagnostic
metadata, not a provider timestamp or cross-domain ordering proof.

Booking releases its locks before calling Payments, then re-reads its evidence
and refuses changes. Policy evaluation uses the second Booking read's database
clock and the verified quote's resource timezone. It applies the immutable policy
to gross settled money, then subtracts already-recorded successful refunds.
Money a [price adjustment](booking-price-adjustments.md) returned counts on
neither side, one that failed is left to staff, and an unfinished one gives `price-adjustment-pending`.
The additional-refund estimate is withheld (`null`) while any refund or dispute
is unresolved. Every successful result explicitly carries
`executionAvailable: false`.

## Limits and next work

Payment rows can change after the snapshot. A successful refund row is recorded
accounting, not current provider verification. An open balance is observed, not
closed. No amount in this result authorizes a refund, and no reservation state,
collection attempt, availability or calendar publication is changed.

The staff cancellation milestone still needs a durable cancellation request and
state machine, a fence covering the entire closed schedule, collection-session
closure and reconciliation, refund planning/dispatch and uncertain-outcome
recovery, provider-verified completion, and atomic reservation cancellation and
availability release. Staff controls and installation worker wiring follow that
executable workflow. Pre-confirmation abandonment remains a separate path.

## Acceptance

Unit coverage checks strict detached DTOs, invalid and mismatched evidence,
policy arithmetic with prior refunds, unresolved-refund withholding, date-boundary
re-evaluation, changed Booking evidence and exception handling. Existing Payments
and joined Booking/Payments disposable database verifiers exercise the real
package boundary, complete deposit/balance inspection, recorded versus suspended
refunds, read-only behavior, concurrent-snapshot visibility and refusal paths.
These checks use synthetic data and provider fixtures, not real transactions.
