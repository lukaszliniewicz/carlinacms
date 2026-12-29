---
'@carlinacms/agent': minor
'@carlinacms/sveltekit': minor
---

The screen that authorises an agent lists every permission your account may
grant, bookings, CRM and payments included, and ticks only the ones for everyday
content work, which come first. Before, a client was told to ask for the content permissions alone,
so the others never appeared, and whatever a client did ask for arrived ticked.

Migration: None for connected clients. To give one more permissions, sign it out
and in again, so that it registers anew. A site that loads `AdminOAuthConsent`
itself passes `preselectedScopes` from `projectOAuthConsent`; without it nothing
is ticked.
