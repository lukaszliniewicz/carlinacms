# Changing a reservation's price after booking

Staff can give a discount, add a charge or change the party of a reservation
after it was confirmed, whether or not it has been paid. The reservations screen
and three operations offer it, each with its MCP tool:

| Operation | Scope | What it does |
| --- | --- | --- |
| `booking.reservation.price.read` | `booking:read` | The present price, party, payments and every change so far |
| `booking.reservation.price.preview` | `booking:read` | What a change would do to the price, the balance and refunds |
| `booking.reservation.price.adjust` | `booking:attest` | Makes the previewed change |

There is no switch. An installation that composes Payments also needs Payments
of the same release, which provides the `payments.price-adjustment` capability.

## What can change

- `discount`: an amount, or basis points of the present price, rounded half up.
- `charge`: an amount.
- `guests`: new numbers of adults, children and pets. The price moves by the
  difference between the two parties under the pricing rules saved in the
  booking's quote, so earlier discounts and charges keep their amounts. With
  `priceChangeMinor` staff set the difference themselves, 0 included. Booking
  does not check whether the property can take the party.

A reservation can be changed while it is confirmed, checked in or completed.
A booking that still waits for its deposit, a cancelled one, one whose
cancellation has begun and one whose guest data is restricted or erased cannot.

The quote and the payment schedule keep their original snapshots. Each change
is a row of `booking_reservation_adjustments`, and the last one that was not
refused holds the present total and party. What was agreed is never changed
afterwards, so a mistake is corrected with the opposite change. Only the
progress of a row moves on, and erasing the guest's data removes its reason.

## Where the money goes

The last payment of the schedule carries every change.

- A reduction first lowers what the guest still owes. Only the rest is
  refunded, from the newest payment backwards.
- An increase is added to what the guest owes. A payment that was complete
  becomes payable again by the difference.
- A reduction that leaves an unpaid last payment at zero releases it: its
  obligation is cancelled, and nothing more can be collected on it. A later
  increase is refused, and money that arrives anyway opens a reconciliation
  case.

A reservation taken without payments through the site only changes its price.

`booking_payment_schedule_items.amount_minor` is the present amount and
`adjusted_minor` the sum of all changes to it, so the difference is still the
amount in the schedule's snapshot. Code that compares the two must subtract it.

## Making a change

`adjust` takes the `totalMinor` and `refundMinor` of the preview as
`reviewedTotalMinor` and `reviewedRefundMinor`. If the price or the payments
have moved since, it is refused with the reason `preview-outdated`, so two
operators cannot both act on one preview. `requestId` makes it safe to repeat.
A `reason` is required; only staff see it, and it is erased with the guest's
data. The audit has the amounts and leaves the reason out.

1. Booking stores the change as `pending`, together with a worker job.
2. Payments changes the obligation and reserves the refunds in one transaction.
   It refuses while the guest is paying. It keeps a refusal like an approval,
   so a second attempt at the same change gets the same answer.
3. Booking takes over the amounts, or marks the change `rejected`.
4. Payments asks the provider for the refunds.

The request runs all four at once, so staff see the outcome. The worker finishes
whatever an interruption leaves behind and follows a refund until it is `paid`
or `failed`. Until step 3 no other change can be made, and until step 4 ends the
reservation cannot be cancelled. A failed refund is shown with the change and
emailed to staff; the price stays as agreed, and the site does not try again.

A guest can pay a raised price between steps 2 and 3. Booking then asks Payments
to deliver that payment again later, when it knows the new amount.

The site [never sends a refund twice](stripe-refund-execution.md), so a refund
whose answer was lost can stay `pending` for good. The worker keeps asking, at
least once an hour. After a day it emails staff to look the refund up with the
provider. The reservation cannot be cancelled until the refund turns up there.

Bank transfers have no provider to ask: their refund stays `pending` until the
installation records it in Payments and calls
`services.priceAdjustments.advance(adjustmentId)` or its worker looks again. An
installation with a refund executor of its own answers `pending` meanwhile, not
`unavailable`, which counts as a lost answer.

## Cancelling afterwards

The saved policy applies to what the guest paid for the present price. Money a
change returned is left out on both sides: after paying 500.00 and getting
100.00 back as a discount, a 50 % policy returns another 200.00. A policy that
keeps a fixed deposit keeps the same amount as before.

A refund of a change that failed is for staff to return, as their email says. The
cancellation neither refunds that money again nor counts it as paid for the
stay. The review shows it as `failedPriceRefundMinor`.

## Limits

- Guests are not told about a change.
- A refund the bank sends back days after it was paid is recorded by Payments,
  but only cancellations are watched for it.
