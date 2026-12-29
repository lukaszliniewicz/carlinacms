# Stripe refund execution and recovery

`createStripeCheckoutRefundExecutionProvider` is a trusted server-only adapter
for an already requested Payments refund. It requires the package-created,
mode-bound Stripe SDK, the pinned API version, a Payments repository and a fixed
system actor. The explicitly named test factory accepts deterministic clients in
test mode only. No public operation, generated worker or Booking coordinator is
registered by either factory.

The input contains only the refund ID, settlement ID and correlation ID. Money,
provider and payment identity come from the persisted ledger. The adapter uses
stable dispatch and completion request identities derived from the refund ID.
The caller must preserve the correlation ID across retries.

## Persisted dispatch boundary

Payments' trusted `createPaymentsRefundDispatchService` claims a requested refund
in a transaction. It locks and validates the obligation, settlement, collection
attempt and refund chain, checks the reserved refund cap, changes the refund to
`processing`, and writes an immutable dispatch audit with database time. The
scope binds the provider mode. The existing schema suffices; there is no new
migration. A failed audit rolls back the claim. Totals and obligation version do
not change when dispatch is claimed.

Only the first committed claim authorizes one provider create call. An exact
replay returns the current processing or terminal records without granting another
create call. Different request, scope, correlation or actor evidence is refused.
A preassigned provider refund reference also forces reconciliation only.

This is deliberately at-most-once dispatch, not guaranteed delivery. A process
that dies after claiming but before sending can leave a processing refund with
no provider result. Likewise, a rejected provider call does not reset the claim.
Automatic retries must never reset it, create a replacement local refund, or use
a new provider key to bypass the uncertainty. An executed refund that Stripe
does not have answers `not-found`. After a day a person can
[attest that it does not exist](payments-refund-settlement.md), which ends it as
failed. Executing it again still only looks: if Stripe has it after all, the
refund is reopened with its reference and its actual state is recorded.

## Provider verification and completion

Before provider mutation, the adapter verifies the locally attached attempt and
retrieves its settled PaymentIntent. Identity, mode, full received amount,
currency and original collection metadata must match. Checkout settlement
references in this integration identify PaymentIntents, not Checkout Sessions.

The adapter searches the PaymentIntent's refunds using explicit pagination
(100 results per page, at most 20 pages), matching the local refund metadata.
Incomplete pagination, malformed results or multiple matches cannot authorize
creation or completion. Metadata is a correlation mechanism, not a uniqueness
constraint. A new refund receives stable local identity metadata and an
idempotency key, with SDK automatic network retries disabled.

After creation, only the returned ID is used to retrieve fresh evidence. If the
create response is lost, the adapter searches again and retrieves a unique
matching refund. Replayed calls only reconcile; even an empty result never
causes another create. A successful provider response alone does not alter local
money totals.

Only a retrieved `succeeded` refund with the exact PaymentIntent, metadata,
amount and currency reaches the existing Payments completion service. Its stable
evidence hash and command identity permit replay after local write failure.
Initial pending/action-required refunds report `outcome: pending`, and executing
the same refund again only reconciles it. If a refund has already
been credited, a verified nonterminal regression invokes the
[suspension command](payments-refund-suspension.md) and reports `outcome: suspended`.
It removes the prior credit, keeps capacity reserved and fences stale success.
Verified failed/canceled refunds
reach the [failure-accounting command](payments-refund-failure.md). A previously
recorded success can be reversed only against its exact original completion
receipt. Otherwise, terminal failure changes no totals and releases only the
local reserved capacity. The executor reports explicit failed/cancelled outcomes;
consumers must inspect `outcome`, not treat `ok` alone as customer repayment.

Stripe documents that a refund can appear succeeded and later fail. Therefore
this completion records observed success, not a guarantee against later provider
reversal. Booking's cancellation worker
[follows each refund](booking-cancellation-completion.md#following-refunds-after-completion)
for 31 days and records a later reversal. Guarded success restoration after
suspension remains unimplemented.
[Stripe testing and refund behavior](https://docs.stripe.com/testing).

## Why retries do not dispatch again

Stripe can prune idempotency keys once they are at least 24 hours old, after
which reuse starts a new request. A repeated partial refund could still fit the
remaining payment amount. Stripe also does not document refund-list read-after-
write consistency. Neither a stable key forever nor an empty list is sufficient
to authorize retrying an uncertain money movement.
[Idempotent requests](https://docs.stripe.com/api/idempotent_requests),
[creating refunds](https://docs.stripe.com/api/refunds/create),
[listing refunds](https://docs.stripe.com/api/refunds/list).

The Refund object has no documented `livemode` field; mode is verified through
the associated PaymentIntent and bound SDK. Refund metadata is checked against
the exact local command, and only required identifiers and evidence hashes enter
the ledger; raw provider payloads and diagnostics are not persisted.
[Refund object](https://docs.stripe.com/api/refunds/object).

Local acceptance uses deterministic Stripe responses with a real disposable
Payments database. It covers concurrent calls, lost provider responses, pending
to succeeded reconciliation, a restart after an interrupted claim, and dispatch
and completion audit failures. It is not a real Stripe transaction or deployment.
