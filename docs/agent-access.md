# Agent access: credentials and OAuth grants

Agent credentials (app passwords and OAuth grants) are administered through
registry operations. The administration screen at `/admin/api-keys` and the
MCP tools invoke the same operations, so both surfaces list, create and revoke
credentials in exactly the same way. Neither surface writes the credential
tables directly.

## Operations and MCP tools

| Operation | Kind | MCP tool | Automation |
| --- | --- | --- | --- |
| `credential.list` | query | `list_agent_credentials` | automatic |
| `credential.create` | command | `create_app_password` | human-confirmed, operator attestation |
| `credential.revoke` | command | `revoke_app_password` | automatic |
| `credential.oauth-grant.revoke` | command | `revoke_oauth_grant` | automatic |

All four require the `credentials:manage` scope and an administrator
credential, for whom the tools are registered with the other core operation
tools. The scope is administrator-only and belongs to no preset, so no
credential holds it by default. The operations declare no REST adapter: the
administration screen and MCP are the supported surfaces.

## Creating an app password

`create_app_password` is a high-impact command. It requires
`operatorAttested: true`, stating that the person the agent acts for has
explicitly authorised creating this credential, and an idempotency key. A
repeat call with the same key does not mint a second credential, and the
credential, its audit event and the stored result commit together.

The plaintext token is returned once, to the first call only. It is never
stored (only its hash is), listed, audited or logged, matching the
administration screen, which shows it once with the same warning. A repeat
call with the same key therefore returns the credential's details with
`appPassword: null` and a notice, not the token. If the first response was
lost, revoke that credential and create another.

Minting rules, enforced by the operation:

- When the caller is itself an API credential, the new credential's scopes
  must be a subset of the caller's own scopes. Requesting
  `content:publish` also grants `content:write`, as the administration screen
  has always done, and that added scope must be inside the caller's subset.
- A credential created through MCP can never hold `credentials:manage`, even
  when the calling credential does. A credential cannot mint one that mints
  credentials. The administration screen, acting as a person, still can.
- A credential cannot mint the scopes the platform keeps short-lived
  (`SHORT_LIVED_API_SCOPE_EXPIRATIONS`: publishing, deletion, user access,
  CRM, payments, legal-document publication and credential management) into
  an app password, which would hold them for days. An administrator grants
  those in the administration screen.
- An app password cannot mint one that expires later or allows more requests
  a minute than itself. An OAuth caller holding `credentials:manage` lives
  for 15 minutes, and the rule above keeps its children to everyday scopes.
- The scopes must survive `filterApiScopesForRole` for the user the credential
  belongs to (its creator), which is the same filter authentication applies.
- The `api-key.create` audit event records the surface, the creating
  credential (`createdByCredentialId`) and whether the operator attestation
  was given.

## Revoking

`revoke_app_password` revokes a credential by id. Revoking the credential that
is making the call works and the result says so
(`revokedCurrentCredential: true`); that credential simply stops
authenticating afterwards. `revoke_oauth_grant` revokes an OAuth consent by id
and deletes its access and refresh tokens in the same transaction. Access
tokens are self-contained JWTs, so authentication also requires the person's
consent to the client to stand (or the client to be trusted to skip consent,
and enabled): a revoked grant's tokens stop working on their next request.
A credential the grant created before it was revoked is a separate app
password; revoke it on its own. Both write
audit events (`api-key.revoke`, `oauth-consent.revoke`) with the surface that
made the call.

## Installation mounting

The MCP tools need no installation wiring beyond the operation registry,
which every installation already builds from `createPageOperationRegistrations`:
the credential operations join it there, and the MCP server registers their
tools for credentials holding the scope.

The administration screen factory now also needs that registry, because the
screen invokes the operations through it:

```ts
...createAgentAccessAdminScreens(siteDefinition, getOperationRegistry())
```

The generated starter and reference site pass it already. An existing
installation updates its admin route mount the same way.

## Media list filters

The `list_media` MCP tool (and the REST media list, which shares its input
schema) accepts the media picker's filters:

- `query`: search original filenames, matched as a substring with the same
  escaping the picker uses. Empty or omitted lists every filename.
- `mimeTypes`: only list assets whose MIME type is one of these values, for
  example `image/png`, `video/mp4`, `application/pdf` or `text/vtt`. Omitted
  lists every type, as before. On the REST list these arrive as repeated
  `mime` or `mimeTypes` parameters and the filename search as `q`.

## Errors and the retry hint

A failed MCP tool call returns `ok: false` and an `error` with a stable
`code`, the HTTP-style `status`, a `message` and `retryable`. The code is
the service's own (`page.slug_taken`, `redirects.changed_elsewhere`); a tool
passes it on whether the service reports it at the top of its result or in
its details.

`retryable` says whether the same call can succeed when it is sent again:

- A conflict (409) is retryable only when the target changed after the agent
  read it: a stale lock, schedule or configuration version. Its code ends in
  `changed` or `changed_elsewhere` (`page.changed_elsewhere`,
  `page.schedule_changed_elsewhere`, `record.source_changed`). Read the target
  again and resend with the version it now reports and a fresh idempotency
  key: a repeat with the same key replays the stored answer.
- Every other conflict is a refusal that repeats until something about the
  request or the site changes: an address, name or slug already in use
  (`page.slug_taken`, `redirects.source_exists`), an address a redirect,
  live page or collection holds (`page.slug_redirected`,
  `redirects.source_live_page`, `page.slug_collection_route`), a state that
  does not allow the change, an idempotency key reused for another request
  (`idempotency_conflict`), or a bare `conflict`. Some modules answer a
  stale version and a refused state alike with `conflict`; read the target
  again and resend only if its version moved.
- A rate limit (429) and a server or provider failure (5xx) are retryable.
  `idempotency_busy` means the first call with that key is still running:
  wait and resend with the same key, which returns that call's answer
  instead of running the operation a second time. A
  workflow the installation has not enabled (`disabled`) is not, nor is a
  `…database_not_configured` code.
- Validation, permission and not-found answers (400, 403, 404, 422) are not
  retryable.

A tool that builds an error from a service result passes the result's code
on; a repository test checks every MCP tool source for it.
