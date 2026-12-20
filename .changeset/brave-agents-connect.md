---
'@carlinacms/sveltekit': minor
---

Move the engine to better-auth 1.7.31 and `@better-auth/oauth-provider`
1.7.31. The OAuth provider replaces its audience list with protected
resources, so the agent endpoint `<origin>/api/mcp` is now a resource that new
client registrations link to and that tokens carry as their audience. The
access-token verifier is `verifyBearerToken`, and the removed `validAudiences`
and `silenceWarnings` options are gone. A dynamic registration that omits
`application_type` is classified from its redirect URIs, so a local agent with
a loopback callback still registers as a native client, as it did with 1.6. The new release also fixes
GHSA-392p-2q2v-4372, where concurrent refreshes of one token could each mint a
valid replacement. `zod` moves to 4.6.7 across the train, because better-auth
1.7's IP validation uses the `z.validate` helper added in 4.6.

Site work: the auth tables stay in each site's own Drizzle history. Regenerate
the site's migration from the new auth schema, insert the guard and the
`oauth_client` backfill from the upgrade guide, and apply it from a
restore-checked backup. Returning to 0.12 afterwards means restoring that
backup, since the migration drops columns 0.12 reads. Existing agents keep their
registration; an agent holding a 1.6 refresh token that does not request the
resource when refreshing may need to reconnect and authorise again.

Migration: a site-owned Drizzle migration adds `oauth_resource`,
`oauth_client_resource`, `oauth_client_assertion`, the new token, consent,
client and `jwks` columns, removes tokens without a value or an expiry and
dates undated token and consent rows before their columns become `NOT NULL`,
backfills `application_type`,
`token_endpoint_auth_method` and `client_credentials_scopes` from the legacy
`type` and `public` columns, and then drops those two columns. Fresh sites
contain the shape in their initial migration.
