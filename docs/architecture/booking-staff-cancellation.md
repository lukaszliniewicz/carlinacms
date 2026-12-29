# Staff cancellation review, confirmation and status

The private reservation screen can review and initiate the confirmed,
payment-backed cancellation workflow. Generated Stripe and Calendar profiles
supply the complete coordinator but leave the controls disabled by default.
Set `BOOKING_STAFF_CANCELLATION_ENABLED=true` only after the installation has
adopted Booking v17, configured the complete provider workflow and verified its
supervised Booking communication/cancellation worker. The provider-neutral
profiles do not opt in automatically.

## Authority and confirmation

Three registered operations own the adapters: `booking.reservation.cancellation.read`,
`.preview` and `.request`. They are administrator-only, restricted operations with UI adapters and an
MCP adapter the Booking contribution registers. MCP reads require `booking:read`;
requesting cancellation requires `booking:attest`, explicit operator attestation,
the reviewed refund rate, request identity and current reservation lock version.
The adapter invokes the same operation and retains `mcp` audit provenance.
The operator must review the saved policy and authorize the refund and inventory
release. No public, guest or REST cancellation mutation is introduced.
Installations resolve a server-only binding; an absent binding remains inert.

Native POST forms require authenticated administration, an exact same-origin
Origin header, single canonical fields and explicit confirmation. The command
retains optimistic reservation version checks and a UUID request identity.
Preview calls the existing joined preflight and exposes only the policy rate,
currency, recorded payments/refunds, additional-refund estimate and observation
time. It does not freeze collection, enqueue work or call the payment provider.
Provider references, raw diagnostics, financial proofs and private schedule/quote
linkages stay server-side.

Confirmation passes a reviewed refund rate, never a requested refund amount.
Inside the request transaction Booking reassesses its immutable quote policy at
database time. A changed rate refuses the command before any write and requires
another review. On exact replay the rate is assessed at the original request time,
so crossing a later cutoff cannot rewrite the accepted policy. The optional review
precondition is derived from stored quote/time evidence and is excluded from the
legacy request fingerprint; existing trusted callers and receipts remain compatible.

The estimate is deliberately not a guaranteed refund amount: a dispatched payment
can finish between review and collection resolution. The durable completion
workflow calculates the final amount from the saved policy and verified ledger.
Confirmation starts that workflow; the screen does not offer withdrawal or change
its financial rules. With Booking communication configured, the guest and staff
receive a notice when the cancellation completes.

## Progress and recovery

One left-joined database statement reads the cancellation request and its exact
outbox job, avoiding a mixed snapshot when the worker finishes concurrently.
The screen distinguishes queued, processing, retrying, waiting for the refund,
operator attention and completed cancellation. A second read finds a refund that
did not reach the guest. The screen reports its amount before and after
completion, and before completion the state of the job as well. Only completed
domain cancellation reports dates released;
a completed old stop-only job reports operator attention while its request is
unfinished. Missing, expired, redacted or dead jobs also require attention.
A refresh is read-only. A refund that the provider does not have can be
[settled as failed](payments-refund-settlement.md) on the same screen, so that the
cancellation completes. The UI exposes no other provider override, no automatic
replacement refund, and no requeue control for old stop-only jobs.

A pending request hides stay check-in and further cancellation controls. Existing
domain locks remain the authority against racing forms. Manual/unpaid cancellation,
pre-confirmation abandonment, missing-reference recovery and recovery of old
stop-only jobs remain separate workflows.

## Acceptance boundaries

Unit and disposable-database checks exercise authorization, confirmation, policy
cutoff/replay, request atomicity and status projection. Parent browser acceptance
uses the actual components and native forms in a local fixture; it is not deployed
site acceptance. Packed consumers verify generated composition and dependency
boundaries.

Real Stripe sandbox acceptance on 2026-09-28 used the production Checkout,
Session-closure and refund-execution adapters with a disposable Payments database.
An unpaid Session expired and replayed safely; a separate hosted Checkout accepted
a documented test card for PLN 10, settled, and received one full successful refund.
Repeating execution reused the completed refund and local refunded amount.
The probe exposed and corrected a real-provider mismatch: hosted Checkout URLs
include an opaque fragment. The adapter now preserves it while enforcing HTTPS,
no URL credentials and the configured origin allowlist. Regression tests cover
fragments and forbidden origins, schemes and credentials.

Settlement reconciliation in this fixture used a verified API observation, not
signed webhook delivery. It does not prove the linked-PaymentIntent expiry case
(the expired unpaid Session had no PaymentIntent), full installed Booking
cancellation or deployed-site acceptance. Earlier standalone PaymentIntent probes
are separate evidence. Test credentials remain local, ignored and owner-only;
the disposable database was removed. No live payment, package publication or
installation deployment is part of this milestone.
