---
'@carlinacms/module-booking': minor
'@carlinacms/cli': minor
---

The Booking payment, completion and cancellation pages get the site's copy as
`paymentPresentation` instead of `presentation`, which replaced the layout's
theme and brand on those pages. A site renames it in its three payment
`+page.svelte` files; the
[upgrade guide](https://github.com/lukaszliniewicz/carlinacms/blob/main/docs/guides/upgrade-site.md#booking-payment-pages-0150)
has the details.

Migration: None.
