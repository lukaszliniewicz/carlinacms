# Settling a refund whose outcome was lost

The site [sends each refund at most once](stripe-refund-execution.md). If the
process ends, or Stripe cannot be reached, after a refund was claimed and before
Stripe created it, the refund stays `processing` for good. It holds back what
depends on it: the dates of a cancelled reservation stay blocked, and after a
[price change](booking-price-adjustments.md) the reservation cannot be cancelled.

Staff can end such a refund. The site asks Stripe again, and if Stripe does not
have it, a person who has checked the Stripe dashboard attests that no such
refund exists. The refund then ends as `failed`, and staff pay the guest another
way. Neither the lookup nor the attestation sends money.

## For staff and agents

The reservations screen lists refunds to check. The reservation shows the
amount, when the refund was sent and the payment's reference to search for in
the dashboard. Staff first ask the payment provider again. Only when it does not
have the refund does the screen offer the attestation.

| Operation | Scope | What it does |
| --- | --- | --- |
| `booking.reservation.refund.unconfirmed.list` | `booking:read` | Refunds sent more than 24 hours ago and still unconfirmed, the oldest first |
| `booking.reservation.refund.check` | `booking:write` | Asks the provider again and records its answer |
| `booking.reservation.refund.settle` | `booking:attest` | Asks once more and, if the refund is still absent, ends it as failed |

`check` and `settle` take the `reservationId` and `refundId` of the list and a
`requestId`. Both answer with a `state`:

| State | Meaning |
| --- | --- |
| `absent` | The provider does not have the refund. Nothing changed. |
| `settled` | The attestation ended the refund as failed. |
| `pending` | The provider has it, and the bank has not finished it. |
| `paid`, `failed` | The provider has it, and this is how it ended. |

A refusal gives the reason `too-early`, `already-settled` or `refused`. If the
provider cannot be asked, the answer is `unavailable` and nothing changes. With
the reason `interrupted` the provider did answer, and the booking could not
carry on: the site stopped, or the background job was running at that moment and
may have looked too early. The same request can be sent again. By then a settled
refund has left the list, so the screen offers to ask about it once more.

Once the refund has an outcome, the background job that waited for it runs
again, also if it had used up its attempts. That job, and not the person's
request, completes the cancellation. If the cancellation stopped before it had
sent all of its refunds, the job sends the rest, as it would have done without
the lost one. `unsentMinor` says how much that is, and the screen shows it before
the attestation, so that nobody pays that part by hand as well. After the answer
`absent` nothing runs.

Both actions are in the audit log with the person, the refund and the outcome.

The list can also show a refund that Stripe has accepted and the bank has not
finished after a day. Asking again says so, and it cannot be settled.

## What the ledger guarantees

Payments provides `payments.refund-settlement@1`. A caller names the obligations
it owns, and any other refund is neither listed nor found.

- A refund is looked up only if its single dispatch was already claimed, so a
  lookup can never become the first request that sends the money.
- `settleAbsentRefund` always asks the provider itself. It ends the refund only
  after the answer `absent`, whoever attests what.
- The refund has to be claimed for at least 24 hours by the database clock.
  Stripe keeps idempotency keys at least that long.
- The attestation is an immutable `payments.refund.attest-absent` receipt with
  the person who made it. It is written with the change, under the locks of the
  obligation, the settlement and its refunds. Of two people who act at once, one
  settles the refund and the other gets `already-settled`. If the provider's
  answer is recorded in between, that answer stands.
- The reserved amount is free again. The totals never counted the refund, so
  they stay as they are.

The [failure command](payments-refund-failure.md) does not cover this case. It
records what the provider reported, so it needs a provider reference, acts as
the system and is final. Here there is no reference, a person is the authority,
and the refund may still turn up. A failed refund without a provider reference
is therefore always an attested one.

## If the refund turns up after all

Stripe is right, whatever was attested. The jobs that follow a cancellation and
a price change keep asking about a refund that was given up, for 31 days: after
ten minutes at first, later once a day. If Stripe has it, a
`payments.refund.reopen` receipt puts it back to `processing` with its
reference, and its state at Stripe is recorded like that of any other refund.
Staff get an email that asks them not to pay the guest twice, also when the
refund turns up before the site has reported its failure, or while the bank is
still working on it.

Each refund is reported on its own, so one that is found and another that fails
are two emails with their own amounts. An email can wait for hours while the mail
server is down. One that is out of date by then stays unsent: staff never get
the request to pay the guest after the refund was found.

- The ledger does not reopen a refund while another refund has reserved the
  amount. The site asks about it again until the 31 days are over.
- A cancellation fixes its amounts once the ledger has stopped the collection.
  A price change's refund that turns up earlier counts as what it is, and the
  cancellation waits until the bank has finished it. One that turns up later
  counts as failed. The price change then goes on showing it as failed, because
  the cancellation was calculated that way; the ledger and the email have the
  real outcome.
- From that stop until Booking has completed the cancellation, the site does not
  ask about a refund that was given up, whether it belongs to the cancellation or
  to an earlier price change. The same holds for the cancellation's other
  refunds, except where the cancellation itself still waits for one. The
  questions start again afterwards, also if the 31 days are over by then.
- Once the ledger has completed a cancellation, it repeats the same answer until
  Booking has it. A lookup that began earlier can still find a refund in between.
  The ledger records it, and the completed cancellation goes on counting it as it
  did.

## Other providers

An executor answers `absent` for a refund that it sent once before and that the
provider, having listed all refunds of the payment, does not have. Of the
included ones, only Stripe's does. With an executor that never gives this answer
refunds are listed, and none can be settled here.
