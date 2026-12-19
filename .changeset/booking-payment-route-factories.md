---
'@carlinacms/module-booking': minor
'@carlinacms/cli': minor
---

The payment start and payment page routes of the Stripe Checkout profile move
from the recipe into Booking, so a protocol fix reaches an installation through
an upgrade. `@carlinacms/module-booking/server/public-routes` exports
`createBookingPaymentStart` (with `extraFields`, `collectionFor`,
`handoffTarget` and `beforeHostedRedirect`) and `createBookingPaymentPage`
(with `decorate`, `siteCollectionView` and the site's `presentation`), and their
option types. A hook's fields are part of the page's load type, and the
payment page's `decorate` receives the resolved review on its `prepared`
branch, so a site need not resolve the resume token again. Statuses, headers,
cookies, redirects and messages are unchanged, with one correction: a retried
payment start now checks for an earlier committed attempt before it runs the
site's field parsers, so a parser that answers differently on the retry no
longer refuses a payment that was already prepared.
The recipe's `[locale]/booking/payment/start/+server.ts` and
`[locale]/booking/payment/+page.server.ts` shrink to calls of these factories.

Site work: a site created earlier keeps its copies of the route files and they
keep working. `carlinacms profile sync` reconciles starter mounts only, not
recipe files, so taking a factory means replacing the route file with the
recipe's current version by hand and rerunning the site's tests. A site that
extended a route (an extra payment field, its own collection choice, a
bank-transfer handoff, a cookie to clear before the hosted redirect, extra page
fields or its own payment view) passes the extension as the option named above.

Migration: None.
