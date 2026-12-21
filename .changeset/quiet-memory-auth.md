---
'@carlinacms/sveltekit': patch
---

Start the in-memory auth store with an empty table for every auth model. Builds
and tests that run without a database use that store, and better-auth 1.7's
OAuth provider reads `oauthResource` at startup to seed the agent resource. The
memory adapter throws on a model it has not seen yet, so every such start
logged `could not seed resources at startup … Model oauthResource not found` as
an error, and signing in on such a site answered 500 instead of refusing the
credentials, because the `user` table did not exist yet either. The agent
resource is now seeded in memory as it is in the database, and an unknown
sign-in is refused with 401.

Site work: none. The upgrade guide now says how to handle a generated auth
migration that also repeats package-owned changes.

Migration: None.
