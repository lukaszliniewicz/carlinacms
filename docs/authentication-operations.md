# Authentication secret and signing-key operations

CarlinaCMS uses Better Auth cookie sessions for the editor and encrypted
asymmetric signing keys for OAuth access and identity tokens. Editor session
reads are deliberately independent from OAuth signing, but both facilities
use the configured authentication secrets and must be checked during
deployment.

## Invariants

- Production has either `BETTER_AUTH_SECRET` or a valid
  `BETTER_AUTH_SECRETS` key ring.
- Every configured secret contains at least 32 random characters.
- Private signing keys remain encrypted at rest.
- A secret is never overwritten in place while data encrypted with it still
  exists.
- `/healthz` must report `200` before and after a deployment. It checks the
  database and verifies that the current OAuth signing key can be decrypted.
- Signing-key deletion or regeneration is never an automatic startup action.
  It can invalidate active OAuth access and identity tokens.

## Adopt versioned secrets

An installation using only a stable `BETTER_AUTH_SECRET` can begin emitting
versioned encrypted data without changing the actual key:

```dotenv
BETTER_AUTH_SECRET=<current-secret>
BETTER_AUTH_SECRETS=1:<current-secret>
```

Keep the singular value while any legacy, unversioned encrypted records
remain. Better Auth uses it only as the legacy decryption fallback once the
versioned key ring is configured. Confirm `/healthz`, editor login, password
recovery, two-factor authentication, OAuth authorization, token exchange,
and MCP access after adoption.

## Rotate a secret

Treat rotation as a planned authentication maintenance operation:

1. Back up the application database and verify that the backup can be read.
2. Confirm that `/healthz` is healthy and inspect current OAuth token use.
3. Generate a new high-entropy secret without putting it in shell history,
   source control, logs, or command arguments.
4. Put the new version first, retain the prior version, and keep the prior
   singular secret as the fallback for legacy encrypted records:

   ```dotenv
   BETTER_AUTH_SECRET=<previous-secret>
   BETTER_AUTH_SECRETS=2:<new-secret>,1:<previous-secret>
   ```

5. Deploy during an announced authentication maintenance window. Existing
   cookies signed by the previous current secret will require users to sign
   in again.
6. Repeat the complete authentication and MCP verification and require
   `/healthz` to return `200`.
7. Retain old versions for at least the longest supported token and recovery
   lifetime. Do not remove the singular fallback until legacy encrypted
   JWKS and two-factor records have been migrated, replaced, or deliberately
   retired.

The first entry in `BETTER_AUTH_SECRETS` is the current encryption and signing
secret. Remaining entries are decryption-only versions. Versions must be
unique non-negative integers; CarlinaCMS rejects weak or malformed entries
before serving production traffic.

## Incompatible signing key

If `/healthz` reports `503` while public pages and editor cookie sessions are
otherwise available:

1. Stop deployment and inspect the application error log without exposing
   secret or private-key values.
2. Verify that the intended prior secret is still present in
   `BETTER_AUTH_SECRET` and that all required versions remain in
   `BETTER_AUTH_SECRETS`.
3. Restore the correct configuration when possible. This preserves signing
   key identity and existing OAuth tokens.
4. If the old secret is irretrievably lost, take a restricted backup of the
   `jwks` records and inventory active OAuth access and refresh tokens before
   any mutation.
5. Regenerate keys only in an explicit recovery window. Treat every existing
   asymmetric access or identity token as invalidated, verify the new JWKS,
   and repeat editor, OAuth, and MCP checks.

Do not resolve a mismatch by disabling private-key encryption. Do not make
the readiness endpoint delete data or silently generate a replacement key.

## Installation user recovery and maintenance

Current implementations expose an installation-owned maintenance entry point
through the platform CLI:

```sh
pnpm carlinacms users list
pnpm carlinacms users invite editor@example.com --name "Site editor"
pnpm carlinacms users reset-password editor@example.com
pnpm carlinacms users set-role editor@example.com admin
pnpm carlinacms users suspend editor@example.com --reason "Access review"
pnpm carlinacms users unsuspend editor@example.com
```

Run it only from the intended implementation root, with that deployment's
`DATABASE_URL` and authentication configuration. A password reset uses the
platform's Better Auth-compatible password hash, creates the credential
account when missing, revokes sessions and OAuth access/refresh tokens, marks
the password as temporary, and records audit evidence. It does not disable
two-factor authentication or revoke app passwords.

At the next successful sign-in, the new authenticated session is the proof
that the temporary credential was presented. The forced setup screen asks
only for the replacement password and its confirmation; it must never retain,
echo, or ask for the temporary plaintext again. Completion atomically replaces
the credential through the configured Better Auth password implementation,
clears the provisioning gate, preserves the active session, revokes any other
session created with the temporary credential, and records a separate audit
event.

Passwords are never accepted as command arguments. The command generates a
temporary password by default or reads exactly one line from stdin with
`--password-stdin`. Use `--actor <active-admin-email-or-id>` for attributable
maintenance; an email-link invitation requires that sponsor. A maintenance
actor cannot demote or suspend the last active administrator.
