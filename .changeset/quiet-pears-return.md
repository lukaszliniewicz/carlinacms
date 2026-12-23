---
'@carlinacms/module-booking': patch
'@carlinacms/sveltekit': patch
'@carlinacms/cli': patch
---

The Booking payment start no longer leaves a guest on a blank page, or on raw
JSON, when it refuses or cannot start a payment. A browser's own form post is
answered with a 303 to `/[locale]/booking/payment` and a `notice` code, and
the payment page passes it to the site as `data.notice`: `retry`, `pending`,
`refused` or `ended`. Every other request keeps its status code, and claims,
idempotency and payment attempts are unchanged. The Stripe Checkout recipe's
payment page shows the notice in English and Polish.
`publicProtocolRequestIsInProgress` tells a claim still held by another
request from a changed submission, which the guard also answers with 409.

Migration: None. A site with its own payment page renders `data.notice`, as the
upgrade guide describes.
