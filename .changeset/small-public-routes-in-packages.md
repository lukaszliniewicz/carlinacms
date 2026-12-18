---
'@carlinacms/module-consent': minor
'@carlinacms/module-booking': minor
'@carlinacms/integration-stripe-checkout': minor
'@carlinacms/cli': minor
---

The small public routes' protocol moves from the recipes into the packages, so
a protocol fix reaches an installation through an upgrade. Consent exports
`createConsentPreferenceSubmit`, `createConsentPreferencePage` and
`createConsentDocumentPage` from `@carlinacms/module-consent/server/public-routes`.
Booking exports `createBookingAbuseChallenge`, `createBookingPaymentReturnPage`
and `createBookingPaymentReturnRedirect` (with a `beforeReturn` option) from
`@carlinacms/module-booking/server/public-routes`. Stripe Checkout exports
`createStripeWebhookRoute` (with a `gate` option that runs before the body is
read) and `stripeFormActionSources` (with `formActionPaths`). Statuses, headers,
redirects, cookies and messages are unchanged. The recipes' route files shrink
to calls of these factories and keep the pages, copy and layout; a site that
wants its own handler does not call the factory. The Stripe Checkout recipe no
longer ships `booking-payment-return-locale.ts`, which moved into Booking as
`uniqueBookingPaymentReturnLocale`.

Site work: a site created earlier keeps its copies of the route files and they
keep working. `carlinacms profile sync` reconciles starter mounts only, not
recipe files, so taking a factory means replacing the route file with the
recipe's current version by hand and rerunning the site's tests. A site that
extended a route (a gate before the webhook, another form-action path, a
pre-branch on the return redirect) passes the extension as the option named
above.

Migration: None.
