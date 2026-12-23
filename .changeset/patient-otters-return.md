---
'@carlinacms/domain-contracts': patch
'@carlinacms/sveltekit': patch
'@carlinacms/integration-stripe-checkout': patch
'@carlinacms/module-booking': patch
'@carlinacms/module-payments': patch
---

Cancellations now wait for refunds that a bank takes hours to finish, such as
BLIK refunds. Until now the worker gave up after a few minutes and the dates
stayed blocked. The staff screen says that it is waiting for the refund.

Booking follows each refund for 31 days after a cancellation. If the bank
returns the money, the payment ledger is corrected, the staff screen shows it and
the internal Booking recipient gets an email. No Stripe setting changes and no
migration is needed.

A durable-work handler can return a `DurableWorkDeferral` to be called again
later without spending an attempt. `executeRefund` of the Stripe refund adapter
reports an unfinished refund as `outcome: 'pending'` instead of an `unavailable`
error; as before, only `succeeded` means that the customer was paid.
