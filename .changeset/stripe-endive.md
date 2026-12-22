---
'@carlinacms/integration-stripe-checkout': minor
---

The Stripe adapter uses `stripe` 23.4.0 and API version `2026-12-16.endive`, and
accepts webhook events in that version only. A site that takes payments needs a
second webhook endpoint before it deploys this release. `paymentMethodTypes` now
limits Checkout to the listed methods that are also turned on in the Stripe
Dashboard. The steps are in the
[upgrade guide](https://github.com/lukaszliniewicz/carlinacms/blob/main/docs/guides/upgrade-site.md#stripe-api-version-2026-12-16endive-0150).

Migration: None.
