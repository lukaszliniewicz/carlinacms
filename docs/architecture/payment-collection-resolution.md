# Durable resolution of stopped payment collection

After [cancellation initiation](booking-cancellation-initiation.md), a collection
stop prevents new dispatch authorization but does not close provider sessions or
settle an ambiguous payment result. The next stage is
`payments.collection-resolution@1`, implemented by Payments and composed by the
installation with a trusted `payments.attempt-resolution@1` provider adapter.

The resolver verifies the complete stop manifest before inspecting every attempt,
including locally terminal attempts. Provider calls run outside database locks.
The Stripe adapter delegates to the existing session-closure service: verify the
session and PaymentIntent identities, expire an eligible open session, re-read,
and distinguish a closed unpaid session from successful payment. Pending or
contradictory observations cannot produce a resolution receipt.

Payments persists immutable observation audits and reconciles through its normal
provider-event and ledger services. Stable request identities and persisted
observation times permit retries after a lost acknowledgement. Settlements newly
recorded by this resolver are delivered to the configured settlement consumer
before aggregate completion; existing webhook settlements retain their original
delivery workflow. The final locked check re-enumerates the entire manifest and
requires matching terminal attempts, settlement records and obligation totals.
If a webhook wins reconciliation, the resolver closes its unused synthetic event
with the existing `expired-domain-condition` rejection before completion. One immutable
resolution audit per obligation commits atomically. Exact aggregate replay
validates the stored evidence and returns the original receipt without another
provider call. These operational receipts must remain with their obligations.
The aggregate fingerprint also binds whether settlement delivery was required;
changing that configuration cannot silently reuse a weaker completion receipt.

No new table or migration is introduced. The receipt commits to the canonical
attempt proof set through a SHA-256 hash and includes the original stop time and
resolution time. It proves neither refund completion nor reservation cancellation.
The bound is 256 attempts across the manifest; larger histories remain unresolved
for explicit maintenance rather than silently accepting a truncated enumeration.

The generated Stripe composition installs this resolver and Booking's settlement
consumer. Calendar inherits that composition. Booking's existing leased
cancellation job first persists collection stop, then retries resolution until
the provider and ledger agree. Its reservation remains confirmed and inventory
remains blocked throughout. Provider-neutral Payments compositions retain the
stop-only foundation until an installation supplies its attempt-resolution
adapter. Booking's optional resolution seam does not enable a public operation.

A `created` attempt without an attached provider reference is ambiguous: a
provider request authorized before the stop might still have succeeded. The
resolver does not recreate Checkout, infer nonpayment from an absent reference,
or treat a missing session as closed. It stays unresolved until trusted recovery
attaches the original reference. Unsupported providers and unresolved asynchronous
payments likewise retain the stop and use normal durable retry/dead-letter
handling. There is no automatic administrative override or inventory release.

Recovery of missing provider references and separate pre-confirmation abandonment
fencing remain unfinished. The completion stage described below now coordinates
policy refunds and the final reservation transition.
Provider sandbox acceptance and installation deployment are separate from the
deterministic fake-provider/database tests of this milestone.

The provider boundary follows Stripe's [Session status contract](https://docs.stripe.com/api/checkout/sessions/object),
[expiration API](https://docs.stripe.com/api/checkout/sessions/expire) and
[idempotency retention contract](https://docs.stripe.com/api/idempotent_requests),
reviewed on 2026-09-28. In particular, a complete Session can still have payment
processing in progress, and reusing a pruned idempotency key can create a new
request. Expiration's exact effect on a linked PaymentIntent still needs provider
sandbox evidence; the adapter conservatively refuses unresolved intent states.

This workspace change does not reschedule previously completed stop-only jobs.
An installation adopting it must explicitly resume unfinished cancellations
through its trusted server workflow and verify the resulting resolution receipt;
an old `collection-stopped` Booking row alone is not completion evidence.

The [completion stage](booking-cancellation-completion.md) now joins durable policy
refund completion to the final cancelled reservation transition and inventory release
for the supported confirmed-reservation workflow. Missing references still block it.
