---
'@carlinacms/sveltekit': minor
'@carlinacms/cli': minor
'@carlinacms/module-booking': minor
'@carlinacms/module-crm': minor
'@carlinacms/module-consent': minor
'@carlinacms/module-calendar': minor
'@carlinacms/module-payments': minor
'@carlinacms/module-documentation': patch
'@carlinacms/module-people': patch
---

Booking's four operator-attested commands (requesting a cancellation,
publishing a reservation policy, check-in and completion) now need a scope of
their own, `booking:attest`, instead of `booking:write`. It is
administrator-only, in no preset, labelled on the OAuth consent screen, and
its access tokens last 15 minutes. A credential holding `booking:write` keeps
every other Booking command but no longer sees those four tools.

Module tools now reach a generated site. A contribution can declare its MCP
tools through a new `mcpOperations` hook, and `SiteComposition` gains
`registerMcpOperations`, which registers every contribution's tools. CRM,
Consent, Booking, Payments and Calendar declare theirs, and the starter's MCP
application calls it in the `domain` phase, so every action on those modules'
admin screens is available to an administrator credential holding the
module's scopes. Each of those contributions takes an `mcp` option, its
module's MCP options, so an installation's `beforeInvoke` constraint applies
to the tools the composition registers. No credential gains a scope, but an
existing administrator credential that already holds module scopes reaches
the module's tools once its site mounts them, so review those credentials
first.

`boundedArray(element, max, { min })` from
`@carlinacms/sveltekit/server/api/bounded-array` refuses an over-long array
with one issue before it parses any element, where zod's own `max` reports one
issue per invalid element first. Its JSON Schema is the plain array's,
`maxItems` and a required key included. Every limited array in the MCP input
schemas now uses it.

The CRM admin screen passes its `limit` and `interactionLimit` page sizes as
numbers, so choosing 50 per page no longer fails with "Choose a supported page
size".

Site work: a credential that runs the four attested Booking commands needs
`booking:attest` added. A site created from an earlier starter mounts module
tools by adding a `registerModuleOperations` hook to
`src/lib/site/server/mcp.ts` that calls
`siteComposition.registerMcpOperations(server, credential, definition, registry)`
when `phase === 'domain'`; a site that already calls a module's
`register…McpOperations` by hand removes that call when it adds the hook, since
the two would register each tool twice, and moves any `beforeInvoke` it passed
there to the contribution's `mcp` option.

Migration: None.
