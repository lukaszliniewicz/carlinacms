# Bound Stripe Checkout Session closure

The Stripe integration exports `createStripeCheckoutSessionClosureProvider` for
trusted server composition. It requires the package-created, mode-bound SDK,
the pinned API version, and Payments' provider-evidence reader. The explicitly
named test factory accepts deterministic clients in test mode only. Neither
factory registers a public operation, worker or Booking coordinator.

`closeSession` accepts the exact attempt, obligation and provider Session tuple,
plus an idempotency key and correlation ID. It first reads the locally attached
attempt. Session and PaymentIntent retrieval must match the stored identity,
original correlation metadata, amount, currency and mode. Recovery configuration
and recovered Sessions are refused. The adapter then expires an open unpaid
Session with a deterministic idempotency key and retrieves fresh evidence, even
when the mutation throws or its response is lost. The mutation response itself
is never closure evidence. An observed PaymentIntent may not disappear or change
across that mutation.

A `closed` observation requires an expired unpaid Session with a literal null
PaymentIntent or a matching canceled intent with zero receipts. Unresolved,
processing or capturable intents remain retryable. A completed fully paid Session
with a matching succeeded intent yields `settled`; it is not expired. Errors
expose only normalized codes, not provider diagnostics or credentials.

These observations are not Payments ledger receipts. The adapter does not write
attempts, refund totals, obligations or Booking availability. The existing signed
webhook ingress and durable reconciliation must still resolve the collection
attempt before obligation cancellation. A future durable coordinator must persist
its work identity, handle observation/reconciliation races and refunds, and verify
the complete reservation schedule before releasing availability.

Stripe permits expiration only for an open Session and says the expired Session
cannot be completed. A complete Session may still be processing payment.
[Expiration API](https://docs.stripe.com/api/checkout/sessions/expire),
[Session object](https://docs.stripe.com/api/checkout/sessions/object).
Recovery can create a copied Session with another collection path, hence the
conservative recovery refusal.
[Recovery documentation](https://docs.stripe.com/payments/checkout/abandoned-carts?payment-ui=embedded-page).
Checkout-associated PaymentIntents cannot be canceled directly; Stripe directs
callers to expire the Session instead.
[PaymentIntent cancellation](https://docs.stripe.com/api/payment_intents/cancel).

The reference documentation does not establish the precise linked PaymentIntent
state after expiration. Local acceptance uses deterministic Stripe clients and a
real disposable Payments database; it is not a live Stripe test-mode round trip.
The pinned SDK/API combination and post-expiration intent behavior still require
provider rehearsal before activation. No schema or migration changes are needed
for this standalone observation primitive.
