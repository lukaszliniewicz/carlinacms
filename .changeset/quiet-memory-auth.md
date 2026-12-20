---
'@carlinacms/sveltekit': patch
---

Start the in-memory auth store with an empty table for every auth model. Builds
and tests that run without a database use that store, and better-auth 1.7's
OAuth provider reads `oauthResource` at startup to seed the agent resource. The
memory adapter throws on a model it has not seen yet, so every such start
logged `could not seed resources at startup … Model oauthResource not found` as
an error. The agent resource is now seeded in memory as it is in the database.

Site work: none.

Migration: None.
