# Refund suspension after nonterminal provider regression

`createPaymentsRefundSuspensionService` is a trusted server-only command. An
installation adapter must first verify a current provider observation. The command
binds the refund/settlement/provider/money tuple, observed nonterminal state,
evidence hash, original completion receipt, request, actor and correlation.
It is not a public operation and registers no worker.

An initial pending or action-required refund stays pending: the command returns
`unchanged` without an audit, total change or provider-reference assignment. It
checks the current locked row and completion history, rather than trusting the
adapter's earlier local snapshot.

If the refund was previously succeeded, suspension requires its exact original
completion audit, including the evidence fingerprint, actor, correlation and
completion timestamp. It atomically moves the refund to `processing`, subtracts
that refund's prior contribution from `refundedMinor`, increments the obligation
version once and writes `payments.refund.suspend`. Collection state and settled
totals are preserved. Underflow, exhausted versions, changed receipts and audit
write failures refuse or roll back the transition.

The refund remains reserved against the settlement's refundable capacity. The
suspension audit distinguishes this review hold from an ordinary processing
refund; it is an immutable accounting receipt and a durable completion fence.
Exact suspension replay returns the original receipt without a second subtraction.
A changed request or changed evidence cannot replace that receipt.

After suspension, **all success completion commands are refused**, including the
original command and a new request ID. A current-looking success response alone
cannot remove the hold. Automatic success restoration needs a separate guarded
resolution protocol; it is not implemented by this slice.

A verified terminal failure/cancellation may finish the suspended refund against
the matching completion and suspension receipts. It releases the refund capacity
without subtracting totals or incrementing the obligation version again. Terminal
replay is idempotent; an old suspension cannot reopen a terminal refund.

## Stripe observations

The executor retrieves the refund, verifies its complete binding and invokes this
command for `pending` or `requires_action`. Initial pending remains unavailable
for completion. A recorded regression returns `ok: true, outcome: 'suspended'`.
This means the review hold was recorded, not that the customer received money.
The factory requires the suspension repository method, and consumers must inspect
`outcome`.

Stripe documents a refund moving from succeeded back to requires-action when a
bank returns funds and corrected bank details are needed. It also documents
pending-to-success and asynchronous success-to-failure. Handling a pending
observation after local success is conservative; the direct succeeded-to-pending
transition is not separately established by these sources.
[Refund guide](https://docs.stripe.com/refunds#requires-action),
[asynchronous refund testing](https://docs.stripe.com/testing#refunds).

The Refund object has no documented revision/generation field. Webhook delivery
is unordered; event time and API version are not a refund revision fence. Fresh
retrieval is necessary evidence, but does not justify accepting an older in-flight
success after suspension.
[Refund object](https://docs.stripe.com/api/refunds/object),
[webhook ordering](https://docs.stripe.com/webhooks#event-ordering),
[Event object](https://docs.stripe.com/api/events/object).

No schema or migration identity changes are required. Durable monitoring,
explicit uncertain-dispatch resolution, guarded restoration after suspension,
provider test-mode rehearsal and Booking coordination remain separate gates.
Booking cancellation and availability release remain unavailable.
