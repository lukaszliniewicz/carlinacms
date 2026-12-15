# Confirmed-reservation cancellation and inventory release

The trusted server cancellation workflow now continues from collection stop and
[attempt resolution](payment-collection-resolution.md) through durable policy
refund completion to a final Booking transaction. Installation authorization is
still required before requesting cancellation. The subsequent
[staff cancellation adapter](booking-staff-cancellation.md) adds opted-in review,
confirmation and status controls; there is no public cancellation endpoint.

## Financial completion

Booking evaluates the immutable quote policy at the original cancellation
request time. It passes the resulting percentage or exact retained amount and
policy hash through `payments.cancellation-completion@2`, together with the exact
stopped binding manifest. Legacy percentage requests retain their v1 proof shape;
fixed-retention requests use v2 proofs. It does not pass a mutable current policy or a caller-provided amount.
Payments revalidates collection-resolution evidence, computes the cumulative
half-up percentage target or `max(0, gross settlements - retained amount)`, and
subtracts prior successful refunds. The policy v3 mode derives retention from the
accepted confirmation deposit, never an unpaid balance. Explicit reviewed
return-all resolutions retain zero and bind their opaque evidence reference into
the immutable command and financial proof. Unresolved refunds, suspended credit, open or lost disputes, unknown attempts and
malformed ledger evidence prevent completion.

A canonical plan allocates any additional refund across the locked settlements.
The plan receipts and all requested refund rows commit together, reserving refund
capacity before provider execution. Stable cancellation/settlement request IDs
make retries reuse the same refund rows. The plan commits to the preexisting
refund evidence; changes do not silently produce a different allocation. New
independent refund requests are fenced under the same settlement lock once a
cancellation plan exists; exact earlier refund-request replay remains available.

Provider execution occurs outside database transactions through the installation
refund executor. Stripe uses its existing provider execution path; installations
using manual bank transfers must wait for verified outgoing statement evidence
and record it through Payments completion before allowing inventory release. Its dispatch claim, observed outcome, completion and
suspension receipts remain authoritative. A successful adapter invocation is not
sufficient: Payments rechecks the persisted refund states, completion audits and
ledger totals before committing aggregate completion receipts. Failed, cancelled,
pending or suspended refunds never trigger an automatic replacement refund or
release inventory. Existing completion audits commit to provider evidence hashes;
the original provider evidence is not reconstructed from ledger totals alone.

## Atomic Booking transition

Booking rechecks the original quote, complete closed schedule, immutable bindings,
request and normalized financial proof under its resource/reservation locks. One
transaction records reservation state `cancelled`, its cancellation timestamp,
request state `completed`, the financial proof and its hash, and the completion
audit. An audit failure rolls back the entire transition. Exact completion replay
returns that recorded result without another provider call.

The existing availability and calendar publication queries include only blocking
reservation states. Changing the reservation to `cancelled` therefore releases
its dates under the same resource lock used by inventory writers. Original
confirmed holds, schedules and financial history remain intact. Other reservations
and manual/external availability blocks retain their independent authority.
Cancelled reservations cannot subsequently check in or complete a stay. Admin
reads and privacy exports retain the cancellation timestamp.

The financial receipt records completion at a point in time. A later provider
reversal or dispute remains financial follow-up; it cannot safely reclaim inventory
that may already have been sold again. Completed Booking replay checks its stored
completion evidence rather than restarting refunds.

## Adoption and limits

Booking v21 adds nullable bounded cancellation `resolution` and permits policy
v3. Historical v1/v2 canonical hashes and accepted quotes remain unchanged. Its
rollback refuses any v3 policy/quote or non-null resolution history. Host
compensation beyond original paid funds is an installation-reviewed separate
obligation, not an over-refund of the original settlement.


Booking v17 adds `cancelled_at` to reservations and `completed_at`,
`financial_proof`, and `financial_proof_hash` to cancellation requests, with exact
lifecycle constraints. The new immutable migration includes exact adoption and
rollback checks. Rollback refuses stored cancellation/completion evidence.
Generated Stripe and Calendar compositions install the completion coordinator;
provider-neutral compositions require their own trusted completion provider.

Previously completed stop-only jobs are not automatically rescheduled. Resume an
unfinished request explicitly through the trusted server workflow after adopting
v17. Missing provider references remain unresolved until trusted recovery attaches
the original reference; no absence-of-reference override exists. Manual/unpaid
reservations and pre-confirmation abandonment remain separate workflows. Provider
sandbox acceptance, package publication and installation deployment are separate
gates from fake-provider and disposable-database acceptance.
