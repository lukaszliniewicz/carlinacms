# Observed refund failure and reversal

`createPaymentsRefundFailureService` is a trusted server-only ledger command.
An installation adapter must verify current provider evidence before invoking
`failRefund`; an evidence hash is a commitment, not provider authentication.
The service fixes the system actor at construction and registers no public,
admin, REST, MCP or generated worker operation.

The command binds the refund, settlement, provider reference, amount, currency,
terminal outcome (`failed` or `cancelled`), provider evidence hash, request and
correlation identities. It also requires the original successful-completion
request ID and evidence hash. These are deterministic in the Stripe executor;
when no completion exists, they identify the expected absent receipt.

A transaction locks the obligation, settlement and refunds, validates the chain
and reference uniqueness, and records one terminal transition with a database
timestamp. A requested/processing refund changes state without changing the
obligation's totals or version. The existing refund-cap calculation excludes the
failed/cancelled row afterward. That frees capacity for a separately authorized
refund request; it never issues a replacement refund automatically.

For a previously succeeded refund, the command must locate its exact original
completion audit, including the amount/evidence fingerprint, actor, correlation,
entity and prior state. A succeeded row without that receipt is insufficient.
The transition subtracts precisely that refund's amount from `refundedMinor` and
increments the obligation version once. Underflow and version exhaustion refuse
the transition. Collection state and settled totals are preserved.

The terminal row, total adjustment and audit commit together. Audit failure rolls
everything back. Exact replay returns the original failure timestamp and reversed
amount without another subtraction. Changed receipt, command, actor, correlation,
provider reference or outcome fails. Terminal states do not automatically change
back to success: both stale completion commands and stale successful provider
observations are refused. Contradictory later evidence needs explicit review.

Dispatch replay can now return the terminal row for read-only reconciliation,
but never grants another provider create. The original refund request can replay
after terminal accounting assigns a provider reference. No schema or migration
identity changes are needed.

## Stripe integration and remaining boundaries

The Stripe executor still retrieves fresh, fully bound refund evidence rather
than trusting a snapshot event or mutation response. Verified failed/canceled
observations now reach this ledger command. Its successful response explicitly
reports `outcome: 'failed' | 'cancelled'`; `ok: true` means accounting completed,
not that the customer received a refund. Consumers must inspect `outcome`.

Stripe documents asynchronous failures after initial success and classifies
canceled refunds as failures. Its API cancellation endpoint is restricted to
`requires_action`, while some card refunds can be canceled through the Dashboard.
This implementation observes those outcomes; it does not call a cancellation API.
[Refund guide](https://docs.stripe.com/refunds),
[asynchronous refund testing](https://docs.stripe.com/testing#simulate-an-asynchronous-refund),
[cancellation API](https://docs.stripe.com/api/refunds/cancel).

Failure balance transactions may be absent and are not required to recognize the
verified failed status. No raw provider payload, failure explanation or balance
transaction is persisted by this command.
[Refund object](https://docs.stripe.com/api/refunds/object).

An empty refund list alone still cannot resolve an uncertain dispatch. Its claim
remains reserved, with no automatic reset or redispatch, until a later lookup
finds the refund and records its outcome, or a person
[attests that it does not exist](payments-refund-settlement.md). A previously succeeded refund
returning to `requires_action` is now [suspended](payments-refund-suspension.md):
its contribution is reversed with the original receipt, capacity stays reserved,
and all success completion is fenced until explicit guarded resolution. A later
terminal failure may finish that hold without another subtraction. Recorded
historical success alone must not authorize the future Booking cancellation
coordinator.

Booking's cancellation worker coordinates refunds and
[follows them for 31 days](booking-cancellation-completion.md#following-refunds-after-completion).
Guarded restoration after suspension remains a separate gate. Local proofs use deterministic provider observations
against a disposable Payments database.
