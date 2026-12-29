---
'@carlinacms/module-booking': minor
'@carlinacms/module-payments': minor
'@carlinacms/domain-contracts': minor
'@carlinacms/cli': minor
---

A booking's price can change after it was made or paid. On the
reservations screen staff give a discount, add a charge or change the number of
guests, check what that does to the balance, and confirm it. A reduction first
lowers what the guest still owes and refunds the rest; an increase becomes
payable. New guest numbers are priced by the rules saved with the booking, or
by an amount staff enter. The screen lists every change with its reason and the
state of its refund. Staff get an email if a refund fails, or if nobody has
confirmed it after a day. A cancellation afterwards applies its policy to the
price the guest paid in the end.

The screen now also lists bookings that wait for their first payment. Their
price can change too, except for that first payment, whose amount the guest
already has. The confirmation email states the price agreed by then.

Agents get the same through `booking_reservation_awaiting_list`,
`booking_reservation_price_read`, `booking_reservation_price_preview` and
`booking_reservation_price_adjust`; the last one needs `booking:attest`.

Payments provides the new `payments.price-adjustment` capability, which Booking
requires when it takes payments. See
`docs/architecture/booking-price-adjustments.md`.

Migration: Booking 0024 adds the table `booking_reservation_adjustments` and the
column `adjusted_minor` on `booking_payment_schedule_items`. Site code that
compares a schedule item's `amount_minor` with the schedule's snapshot subtracts
`adjusted_minor` first.
