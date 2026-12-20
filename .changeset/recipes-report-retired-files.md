---
'@carlinacms/cli': patch
---

`carlinacms upgrade` and `carlinacms add` now report recipe files that earlier
releases wrote and the current recipes no longer write, without deleting them.
A recipe declares them in `retiredFiles`, so the 0.10-era
`src/lib/site/server/booking-payment-return-locale.ts` from the Stripe Checkout
recipe is named on a site that still has it. The report says each file can be
removed once the site no longer imports it. Files recorded in
`carlinacms.recipeOutput` are still named as before.

Site work: none required. Nothing is deleted, and a site removes a named file
only after checking that nothing imports it.

Migration: None.
