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
Checkout recipe's payment start route now calls Booking's factory, so a new
site does not import the package directly.

Site work: a site keeps its own imports until `carlinacms upgrade` rewrites
them, and the upgrade declares `@carlinacms/domain-contracts` when a rewritten
import needs it.

Migration: None.
