---
'@carlinacms/core': minor
'@carlinacms/sveltekit': minor
'@carlinacms/module-booking': minor
'@carlinacms/module-people': minor
---

High-impact operations can now require an operator attestation through MCP.
An operation declares `policy.attestation: 'operator'` (only on a
human-confirmed command), and `registerMcpOperation` refuses its tool without
`operatorAttested: true` before the tool's handler runs and says so in the
tool description. The server cannot verify the attestation; the credential's
scope remains the control.

`registerModuleMcpOperations` from
`@carlinacms/sveltekit/server/api/mcp/module-operations` registers a module's
operations as MCP tools from one map of input schemas, through the registry,
and strips the attestation and the idempotency key before the operation runs.
Its `storeResults` option keeps each command's result under its
idempotency key, for a module whose services keep no replay record; a
module whose database shares the engine's connection pool can run its writes
in that record's transaction through `ambientTransaction()` from
`@carlinacms/sveltekit/server/db/ambient-transaction`, as Consent does, so the
change and its result commit together. A failure keeps the status a module gives it in `{ error: { code, status } }`. Booking
now uses it; its tools, schemas and results are unchanged, and its
four attested commands (cancellation request, reservation policy publication,
check-in and completion) declare the attestation in their policy.

New administrator-only scopes, in no preset: `content:delete`,
`payments:read`, `payments:write`, `payments:refund`, `consent:read`,
`consent:write`, `consent:publish`, `calendar:read`, `calendar:write` and
`credentials:manage`. Access tokens carrying `content:delete`, the payments
scopes, `consent:publish` or `credentials:manage` last 15 minutes, as the
CRM and publishing scopes already do; one exported table,
`SHORT_LIVED_API_SCOPE_EXPIRATIONS`, now sets these lifetimes everywhere. The
OAuth consent screen labels every scope, Booking's included, and marks every
scope beyond everyday content work.

Permanent deletions now need both: `page.delete-draft` and `people.remove`
require the `content:delete` scope instead of `content:publish`, and their
MCP tools require `operatorAttested: true`. Their audit events record the
attestation. The MCP server now runs an application's `publish` module phase
for a credential holding `content:delete` as well as `content:publish`, so a
credential that may delete but not publish reaches the removal tools; each
tool is still offered only when the credential holds its own scopes. Site
work: an agent credential that deletes page drafts or team records needs
`content:delete` added.

Migration: None.
