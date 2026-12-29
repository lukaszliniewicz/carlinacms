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
ledger totals before committing aggregate completion receipts. Pending and
suspended refunds never release inventory, and no outcome triggers an automatic
replacement refund. Existing completion audits commit to provider evidence hashes;
the original provider evidence is not reconstructed from ledger totals alone.

## Waiting for a slow refund

A provider can accept a refund that the bank finishes later: hours for some
payment methods, weeks when the provider balance is too low. The executor answers
`pending` for such a refund, and completion answers `refund-pending`. The worker
job then defers itself: it returns to the queue without spending an attempt, after
half the time the cancellation has taken so far, at least 30 seconds and at most
an hour. The reservation stays confirmed and its dates blocked meanwhile. Outages
and conflicts keep the ordinary attempt limit.

A refund that was sent and that the provider does not have also answers
`refund-pending`. After a day staff get an email about it and can
[settle it](payments-refund-settlement.md). The cancellation then completes
without that refund: the proof states its amount as `attestedAbsentMinor`, and
staff pay the guest another way.

## When a refund fails

A refund that the provider ends without paying does not hold the cancellation up.
The provider's verified answer is on record and it has the money again, so nobody
has to attest anything. No replacement refund is created. Once no other refund is
unfinished, the cancellation completes: the proof states the amount as
`failedRefundMinor`, the dates are released, and staff pay the guest another way.
Staff get an email about the failed refund at once, also while another refund is
still under way, and the reservations screen shows the amount.

Until Booking has completed the cancellation, the review below asks only about
refunds that have not ended. One that was paid and that the bank returns in the
meantime is found afterwards. An interruption between the two completions can
therefore repeat the last step with the same evidence.

Before this rule a failed refund ended the job, and the dates stayed blocked. To
finish such a cancellation, retry its failed background job within a year of the
request.

## Following refunds after completion

A bank can return a refund up to 30 days after the provider reported it as paid.
The transaction that completes a cancellation with refunds therefore queues a
review job. It asks the provider again through `reviewRefunds` of
`payments.cancellation-completion@2`: ten minutes after completion, or at once if
money did not reach the guest, then at doubling intervals up to a day, until 31
days after the last refund was paid. An outage postpones the review instead of
ending it, and a provider that still does not answer at the end leaves a dead job
for the operator. Refunds that no composed provider handles, such as manual bank
transfers, are not reviewed. No webhook event or Dashboard setting is needed. A
refund that staff settled as absent is followed for as long, in case the provider
has it after all.

A returned refund reverses the ledger credit through the existing
[failure accounting](payments-refund-failure.md). Booking records it once in the
audit log as `booking.reservation.cancellation.refund-failed` and queues one email
to the internal recipient in the same transaction. A send without a clear answer is
repeated, so staff can receive that email twice. The cancellation stays complete
and the dates stay released. Paying the guest another way is up to the operator.

A service composed without `refundReview: true` queues no review and tells nobody
about a failed refund; only the financial proof then shows it. One that sets it
must register `createBookingRefundReviewHandlerRegistry` in its worker. The Booking
contribution does both when hosted payment collection is composed. Cancellations
completed before the upgrade are not reviewed.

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
that may already have been sold again. The review above watches for returned
refunds; disputes are not watched. Completed Booking replay checks its stored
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
