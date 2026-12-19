---
'@carlinacms/module-booking': minor
'@carlinacms/cli': minor
---

The booking page's protocol moves from the recipes into Booking, so a fix
reaches an installation through an upgrade. Booking exports
`createBookingPublicPage` from
`@carlinacms/module-booking/server/public-routes`. It returns the page's `load`
and its action table for the site's `flow`: `'payment'` mounts `offer`,
`prepare-payment-details` and `confirm`, `'request'` mounts `offer`, `submit`
and `confirm`. The factory also takes the site's `legalDocuments` port, which
reads one published document (the recipes wire it to Consent), and the options
a site may extend the page with: `extraFields` (a form field the site owns, such
as a payment method), `afterSuccess` (for example a preference cookie; it is
best effort, so a failing hook is logged and never blocks the completed
booking's cookie updates or redirect), `decorate` (view fields merged over the
page data, and carried into the page's load type) and
`availabilityHorizonDays`. The action table is typed as exactly the mounted
flow's actions. Statuses, message keys, cookies, headers, redirect
targets and guard policies are unchanged, with one correction: a retried
payment-details or confirmation request now checks for an earlier committed
attempt before it runs the site's field parsers, so a parser that answers
differently on the retry no longer refuses a step that already happened. The booking page route files of the
Stripe Checkout, Booking with Consent and Payments recipes become calls of the
factory and keep the pages, copy and layout.

Site work: a site created earlier keeps its copy of the route file and it keeps
working. `carlinacms profile sync` reconciles starter mounts only, not recipe
files, so taking the factory means replacing the route file with the recipe's
current version by hand and rerunning the site's tests. A site that extended
the page (a payment-method field, a view field, a longer availability horizon)
passes the extension as the option named above.

Migration: None.
