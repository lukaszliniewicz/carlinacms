# Durable cancellation initiation and collection stop

Booking v16 adds a trusted server-only cancellation request for a confirmed,
paid reservation with a complete, closed, exactly bound payment schedule. It is
an intermediate workflow state, not completed reservation cancellation. No
public route, staff cancellation button, refund promise or availability release
is enabled by this milestone.

`createBookingCancellationService().requestCancellation(input, actor)` requires
installation staff authorization, an admin actor, reservation version, unique
UUID request ID and correlation ID. It locks the resource, reservation, immutable
quote and complete schedule, validates their lineage and policy, and atomically
persists the request, a durable outbox job and audit. The request fixes the policy
assessment time and quote/schedule/binding hashes. Exact replay preserves that
request; a different actor or command cannot silently replace it. Pending requests
prevent check-in and completion. Reservation state and inventory remain unchanged.

The worker uses `payments.collection-stop@1` with the persisted complete binding
manifest. Payments locks every obligation in canonical order and writes one
immutable `payments.collection.stop` transition receipt per obligation in the
same transaction. The receipts are operational fence evidence and must not be
pruned independently of their obligations. No obligation state, money total or
version changes. Complete exact replay returns the original timestamp; partial
or changed evidence is refused. Booking records `collection-stopped` only after
validating that proof and rechecking its own bindings. If acknowledgement is lost
after Payments commits, retry recovers the same proof. Durable lease heartbeats
cover the cross-domain effect.

Both new attempt creation and Stripe dispatch authorization check the committed
fence under the obligation lock, including retries of existing attempts. A
provider call authorized before the fence may still finish afterward. The fence
does not prove that Stripe sessions are closed or that attempts are terminal.
Attachment and reconciliation remain available so genuine in-flight financial
results can still be recorded. Database failures fail closed.

The generated Payments and Stripe installation compositions provide the service
and register its handler; Calendar inherits the Stripe composition. Provider-free
Booking profiles adopt the schema but have no Payments cancellation service.
Migrations include exact adoption/preflight/postflight contracts and refuse
rollback once a cancellation request exists.

The subsequent [collection-resolution stage](payment-collection-resolution.md)
adds durable provider closure and ledger reconciliation for referenced attempts
in the Stripe composition. Missing provider references remain unresolved.
The completion stage below now coordinates policy refunds and finalization.
Recovery of ambiguous missing references remains a separate gate.
Pre-confirmation abandonment needs its separate provisioning fence. Do not
interpret this confirmed-reservation collection stop as that fence.

The [completion stage](booking-cancellation-completion.md) now joins durable policy
refund completion to the final cancelled reservation transition and inventory release
for the supported confirmed-reservation workflow. Missing references still block it.
