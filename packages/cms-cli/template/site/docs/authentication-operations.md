# Authentication operations

This installation uses Better Auth cookie sessions for editors and encrypted
signing keys for OAuth and MCP tokens.

Never replace the only configured production secret in place. Adopt a
versioned key ring first:

```dotenv
BETTER_AUTH_SECRET=<current-secret>
BETTER_AUTH_SECRETS=1:<current-secret>
```

For a later rotation, back up and verify the database, generate the new
secret outside shell history and source control, then deploy:

```dotenv
BETTER_AUTH_SECRET=<previous-secret>
BETTER_AUTH_SECRETS=2:<new-secret>,1:<previous-secret>
```

The first version is current; the others are decryption-only. Keep the
singular previous secret while legacy unversioned JWKS or two-factor records
remain. Existing signed editor cookies may require users to sign in again.

Require `/healthz` to return `200` before and after deployment, then verify
editor login, password recovery, two-factor authentication, OAuth
authorization and token exchange, and MCP access.

If `/healthz` reports an incompatible signing key, restore the intended
secret configuration. Do not automatically delete keys or disable private-key
encryption. If the old secret is irretrievably lost, back up the `jwks`
records, inventory active OAuth tokens, and schedule explicit key regeneration
as a token-invalidating recovery operation.

## Maintain editor accounts from the shell

Run maintenance from this installation root. The command loads this site's
environment and schema; it does not send credentials to a central service.

```sh
pnpm carlinacms users list
pnpm carlinacms users invite editor@example.com --name "Site editor"
pnpm carlinacms users reset-password editor@example.com
pnpm carlinacms users set-role editor@example.com admin
pnpm carlinacms users suspend editor@example.com --reason "Access review"
pnpm carlinacms users unsuspend editor@example.com
```

`reset-password` prints one generated temporary password. To supply one
without placing it in shell history or a process listing:

```sh
read -r -s TEMPORARY_PASSWORD
printf '%s\n' "$TEMPORARY_PASSWORD" \
  | pnpm carlinacms users reset-password editor@example.com --password-stdin
unset TEMPORARY_PASSWORD
```

The reset revokes every editor session and OAuth access/refresh token for the
account and forces a password change at the next sign-in. It does not disable
two-factor authentication or revoke app passwords. User mutations record an
audit event with the `maintenance-cli` surface. Supply
`--actor <active-admin-email-or-id>` when an action should name an accountable
administrator; email-link invitations require this sponsor. The last active
administrator cannot be demoted or suspended.

After the temporary password is accepted, the authenticated session proves
possession. The forced setup screen therefore asks only for the new password
and confirmation. Completion replaces the credential atomically, keeps that
session, revokes any sibling session created with the temporary credential,
clears the forced-change gate, and records a separate audit event; the
temporary plaintext is never carried into or stored by the setup form.
