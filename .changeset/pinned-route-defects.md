---
'@carlinacms/cli': patch
'@carlinacms/module-booking': patch
'@carlinacms/module-consent': patch
---

Three defects in the public routes of the Booking, Payments, Stripe Checkout
and Consent profiles are fixed. A transient failure of the booking page's
`offer` and `prepare-payment-details` actions now returns the browser's
idempotency key, as `confirm` and `submit` already did, so the form resubmits
with the key of the released claim. A failed site settings read on the payment
page, `payment/start` and the localized payment complete and cancel pages now
answers the bounded 503 instead of escaping as a 500. The privacy settings
submit now answers 404 for a malformed or uninstalled locale instead of
redirecting to it, and answers an empty 503 for a failure of the site settings,
composition, guard ports or database. No other status code, message or header
changes.

Site work: a site that copied the generated recipe routes applies the same
changes to its own booking page, payment page and `payment/start` route; a
site that mounts `createConsentPreferenceSubmit` or
`createBookingPaymentReturnPage` gets the fixes with the upgrade.

Migration: None.
