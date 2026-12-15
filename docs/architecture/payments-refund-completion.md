# Payments successful-refund completion

`@carlinacms/module-payments/server/refund-completion` exports
`createPaymentsRefundCompletionService({ repository, systemActorId, clock? })`.
This is a trusted server boundary for recording successful provider evidence. It
is not registered as a public, guest, admin, REST or MCP operation, and generated
installations do not call it automatically.

An installation-owned adapter must verify provider success and resolve the exact
local refund and settlement before calling `completeRefund`. The command accepts
only these fields: `refundId`, `settlementId`, `providerKey`,
`providerRefundReference`, `amountMinor`, `currency`, `evidenceHash`, `requestId`
and `correlationId`. The actor comes from the factory, never the request.

The adapter must provide a stable SHA-256 commitment to its verified evidence and
stable request/correlation identities for retries. A hash is not authentication
or proof of provider success by itself. Do not expose this method directly to
untrusted request bodies. No raw provider response, webhook body or personal data
is stored by this command. The audit commits to all domain fields plus the
supplied evidence hash; it separately records request, correlation and actor.

The transaction locks its audit receipt, locates and locks the obligation, then
locks the settlement and its refunds in ID order. It validates the full chain,
provider, currency, amount, reference uniqueness, refund caps and version ceiling.
Only requested or processing refunds can complete. The existing optional provider
refund reference may be assigned once; an existing reference must match.

The refund becomes succeeded and the obligation's `refundedMinor` and
`lockVersion` advance atomically with one audit. Collection state and settled
totals stay unchanged: refunding a settled obligation does not reopen collection.
The acceptance timestamp comes from the database. A failed audit write rolls back
the financial changes. The existing schema and migration identities are unchanged.

Exact replay returns the original completion timestamp and current succeeded
refund without another increment or audit. Changed evidence, correlation, actor
or a different request for an already completed refund fails. The original refund
request can still replay after completion assigns a reference. An earlier
cancellation can replay against the later cancelled ledger row; its versioned Core
proof continues to identify the original cancellation version, not the current
financial version.

Acceptance lives in `scripts/verification/payments-refund-completion.ts`, called
by `pnpm payments:verify:runtime` on the verifier's disposable database. It covers
concurrent exact and competing requests, independent refund increments, changed
evidence, provider-reference collisions, audit-failure rollback, terminal-state
refusal, version exhaustion and cancellation proof replay.

The [Stripe refund executor](stripe-refund-execution.md) now verifies provider
evidence before calling this service. Its durable dispatch claim prevents repeat
provider creation. The [failure command](payments-refund-failure.md) now accounts
for verified terminal failures, including reversal of audited success. Uncertain
dispatches, nonterminal provider regressions and the Booking cancellation
coordinator remain separate work. This server primitive alone does
not authorize releasing reservation availability.
