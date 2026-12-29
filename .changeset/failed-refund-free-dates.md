---
'@carlinacms/module-booking': minor
'@carlinacms/module-payments': minor
'@carlinacms/domain-contracts': minor
---

A cancellation now completes when the payment provider reports one of its
refunds as failed. Until now the reservation stayed confirmed and its dates
stayed blocked, with no way for staff to finish the cancellation. The provider
has the money again in that case, so the site releases the dates, states the
unpaid amount in the financial proof and emails staff to pay the guest another
way. It does not send the refund again. If another refund of the same
cancellation is still under way, the dates wait for that one, and the
reservations screen shows the failed amount next to what the cancellation is
waiting for.

A cancellation that had already stopped for this reason completes once its
failed background job is retried.

For sites with their own adapters: the proof of
`payments.cancellation-completion@2` can carry `failedRefundMinor`, and
`refund-failed` is no longer one of its error codes. In the cancellation status,
`refund-failed` now means that the cancellation is complete; before that,
`delivery` describes the job and `failedRefund` states the amount. Until the
cancellation is complete, Booking calls `reviewRefunds` with `leaveEnded`, and
the provider then reports ended refunds from the ledger without a new lookup.

Migration: None.
