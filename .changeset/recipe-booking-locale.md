---
'@carlinacms/cli': patch
---

The booking, payments and Stripe Checkout recipes now resolve the guest flow runtime of the route's own locale on the public booking page, in the load and in the offer, details and confirm actions. The page previously used the base policy, so a locale with its own legal documents or messages ran the flow on the wrong policy.
