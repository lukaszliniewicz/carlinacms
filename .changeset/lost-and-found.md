---
'@carlinacms/module-booking': minor
'@carlinacms/module-payments': minor
'@carlinacms/integration-stripe-checkout': minor
'@carlinacms/domain-contracts': minor
'@carlinacms/sveltekit': minor
'@carlinacms/cli': minor
---

Staff can settle a Stripe refund that was lost on the way. The site sends each
refund once, so if it stops or loses its connection at the wrong moment, the
refund stays open for good. Until now that kept the dates of a cancelled
reservation blocked, or kept a reservation from being cancelled after a price
change.

The reservations screen now lists refunds that nobody has confirmed for more
than a day. Staff ask Stripe about one again. If Stripe does not have it, they
check the Stripe dashboard, confirm that no such refund exists, and mark it as
failed. Staff pay the guest another way, and what waited for the refund carries
on. Neither step sends money. If a cancellation stopped before it had sent all
of its refunds, the screen says how much is still to come, and the cancellation
sends it when it carries on. If the lost refund turns up at Stripe within 31
days, the site records it and emails staff. Cancellations now also send the
email about an unconfirmed refund that price changes already had. If a price
change returns money from two payments, staff now hear about each failed refund
with its own amount. An email about a refund that has to wait for the mail server
stays unsent if it is no longer true by then.

Agents get the same through `booking_reservation_refund_unconfirmed_list`,
`booking_reservation_refund_check` and `booking_reservation_refund_settle`; the
last one needs `booking:attest`.

Payments provides the new `payments.refund-settlement` capability, which Booking
requires when it takes payments. The Stripe refund executor answers `not-found`
instead of `unavailable` for a refund that was sent and that Stripe does not
have. A site with its own refund executor can answer `absent` in that case. A site
with its own price adjustment provider has to list the `refunds` in its answer. See
`docs/architecture/payments-refund-settlement.md`.

Migration: None.
