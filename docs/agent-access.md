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
| `credential.oauth-grant.update` | command | none | human-only |
| `credential.oauth-grant.revoke` | command | `revoke_oauth_grant` | automatic |

The four with an MCP tool require the `credentials:manage` scope and an
administrator credential, for whom the tools are registered with the other core
operation tools. The scope is administrator-only and belongs to no preset, so no
credential holds it by default. The operations declare no REST adapter: the
administration screen and MCP are the supported surfaces.

## Connecting a client with OAuth

The person decides what a client may do, whatever the client asks for. Before
the OAuth provider reads an authorisation request, the site widens it to every
scope (`offerEveryOAuthScope`), and the consent screen lists the ones this
account may grant. It ticks the everyday content scopes the client asked for
(`DEFAULT_AGENT_SCOPES`) and staying signed in, and marks the rest of the
client's request as asked for. Booking, CRM, payments, publishing and user
access are granted only when the person ticks them.

The token carries what the person chose, and its `scope` tells the client. A
renewed token follows the grant too, so the site ignores a scope list that a
client sends with its refresh token. A client that signs in again for no more
than it already holds keeps the whole grant without the screen; one that asks
for more, or sends `prompt=consent`, gets the screen with the earlier choice
ticked. A client an operator trusts to
skip consent keeps the limits of its own request and registration. Reset its
`scopes` when you set `skip_consent`: signing in with consent may have widened
them.

A site with a consent screen of its own is limited, because the site cannot tell
whether that screen starts with everything ticked. Whatever it sends, the site
records only what the client asked for and no administrator scope, so not
publishing, bookings or payments either. To offer the whole list, mount `AdminOAuthConsent`, or start with
`preselectedScopes` from `projectOAuthConsent` (given `askedScope` from the
`carlina_asked_scope` parameter) and send the header
`x-carlina-person-chose-scopes: 1` with the consent.

## Changing what a connected app may do

An administrator changes a grant under "Connected apps" on `/admin/api-keys`.
The app does not sign in again:

- A removed permission stops working on the next request.
- After one is added, the app's current token is refused once, so the app
  renews it. The new token carries the added scope, and with it the shorter
  lifetime of the sensitive ones (`SHORT_LIVED_API_SCOPE_EXPIRATIONS`). An app
  that was not allowed to stay signed in has no refresh token and signs in
  again.
- Only the person who connected an app can add to it, because it acts in their
  name. Any administrator can take permissions away.
- Agents have no tool for this: one that could widen a grant could widen its
  own. Each change writes an `oauth-consent.update` audit event with the scopes
  added and removed.

The person's role stays the ceiling. It is checked on every request, so a scope
their account no longer covers stops working at once.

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

## Requests from outside the browser

An agent sends no `Origin` header, and SvelteKit refuses a form request without
one. The site handle therefore replaces SvelteKit's check (`carlinaCmsCsrf` in
the SvelteKit options) and, when a request carries no cookies, lets through the
OAuth token and revocation endpoints and any `Authorization: Bearer`
credential, an OAuth access token or an app password. Every other form request
needs the site's own `Origin`, and so does a request without a content type.

The exceptions cover only what a browser cannot be made to send, or what gains
nothing from the browser that sends it. `Basic` credentials are not among them,
because a browser repeats them on its own, nor is client registration, which
links the client to the signed-in user. A request that carries its app password
in the site's own header is checked like any other: send JSON, or use the
`Authorization` header.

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
  `page.schedule_changed_elsewhere`, `record.source_changed`,
  `booking.changed_elsewhere`, `calendar.changed_elsewhere`,
  `consent.changed_elsewhere`, `payments.changed_elsewhere`,
  `crm.record_changed`). Read the target
  again and resend with the version it now reports and a fresh idempotency
  key: a repeat with the same key replays the stored answer. The replay is
  not a guarantee for writes that commit on their own before the envelope
  stores its answer (see below). Booking's cancellation
  preview and its cancellation request are the deliberate exception, and so
  is its payment-hold path: a stale version there answers `conflict`, because
  money moves, so it stays not retryable.
- Every other conflict is a refusal that repeats until something about the
  request or the site changes: an address, name or slug already in use
  (`page.slug_taken`, `redirects.source_exists`), an address a redirect,
  live page or collection holds (`page.slug_redirected`,
  `redirects.source_live_page`, `page.slug_collection_route`), a state that
  does not allow the change, an idempotency key reused for another request
  (`idempotency_conflict`), or a bare `conflict`. Where an operation checks
  state before the version, as Booking, Calendar, Consent, Payments and CRM
  administration do, a state refusal that applies with a stale version is the
  answer. Where it checks the version first, as the page operations do (a home
  page answers `page.changed_elsewhere` before `page.home_slug_fixed`), resend
  with the version it now reports and the state refusal follows if it still
  applies. A bare `conflict` (or CRM's `crm.record_conflict`) is a refused
  state there, not a stale version.
- A rate limit (429) and a server or provider failure (5xx) are retryable.
  `idempotency_busy` means the first call with that key is still running:
  wait and resend with the same key, which returns that call's answer
  instead of running the operation a second time. `busy` means the site was
  already handling its limit of other changes, a lock the operation needs
  inside it (such as the redirect guard while pages publish) stayed taken,
  or a concurrent change interrupted it. None of them stores an answer under
  the key, so resend with the same key as well: the resend runs the operation
  once, and a page or redirect write the first attempt already committed is
  handled as described below. A workflow the
  installation has not enabled (`disabled`) is not retryable, nor is a
  `database_not_configured` code, with or without a prefix.
- Validation, permission and not-found answers (400, 403, 404, 422) are not
  retryable.

The stored answer is not the whole promise. A write that joins the
envelope's transaction rolls back with it, but many commit in their own
transaction before the envelope stores its answer: page publications, address
changes and redirects, page and News creation, and media uploads among them.
If the envelope then fails before it stores its answer (it answers `busy`,
or the process stops), a resend with the same key runs the operation again
and can answer a conflict instead of replaying, such as
`page.changed_elsewhere`, `page.pair_changed_elsewhere`,
`redirects.changed_elsewhere`, `redirects.source_exists` or a slug already in
use. Read the target and compare it with the result the request asked for. It
may be this operation's earlier write, or another actor's change made in the
meantime (a redirect from the same source to a different destination, for
example), and the answer itself does not say which. While that ownership is
uncertain, treat the state you find as the starting point for the next
request rather than assuming the conflict is yours to undo or overwrite.

A tool that builds an error from a service result passes the result's code
on; a repository test checks every MCP tool source for it.
