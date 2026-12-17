---
'@carlinacms/module-booking': patch
'@carlinacms/module-calendar': patch
'@carlinacms/module-consent': patch
'@carlinacms/module-crm': patch
'@carlinacms/module-payments': patch
'@carlinacms/integration-icalendar': patch
'@carlinacms/integration-stripe-checkout': patch
'@carlinacms/cli': patch
---

The CRM, Consent, Booking, Payments and Calendar modules and the iCalendar and
Stripe Checkout integrations import their capability contracts from
`@carlinacms/domain-contracts` and declare it as a dependency. The Stripe
Checkout recipe's payment start route does the same, and the recipe adds the
package to the site.

Site work: none beyond the recipe; a site keeps its own imports until
`carlinacms upgrade` rewrites them.

Migration: None.
