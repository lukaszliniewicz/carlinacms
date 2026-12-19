---
'@carlinacms/agent': minor
'@carlinacms/sveltekit': minor
'@carlinacms/cli': minor
'@carlinacms/media': minor
'@carlinacms/module-booking': minor
'@carlinacms/module-calendar': minor
'@carlinacms/module-consent': minor
'@carlinacms/module-crm': minor
'@carlinacms/module-payments': minor
---

The agent transport has left `@carlinacms/sveltekit`. The MCP server, the REST
handlers and router, OpenAPI generation and the discovery responses now live in
`@carlinacms/agent`, and the engine keeps no re-export of them. The operation
registry, its context and policy, the API credentials and scopes, the OAuth
provider and the shared contracts stay in the engine, since every module
defines its operations through them. `@carlinacms/agent` stops forwarding
engine code under its own paths (`/auth`, `/scopes`, `/contracts`,
`/agent-operations`, `/api-operations`, `/operations/context`,
`/operations/registry`, `/operations/page-operations`), its `/operations`
entry point now holds only `authorizeRestOperation`, `operationApiScopes` and
the OpenAPI functions, and the bare root keeps only the package's own
transport helpers instead of re-exporting the engine's contracts, operations
and MCP configuration. The engine and core no longer depend on
`@modelcontextprotocol/server`, and a dependency rule and a boundary test keep
protocol modules out of them. `ContributionMcpRegistrar` now takes its server as
`never` in the engine: a module's registrar declares `McpServer` itself, and
`SiteComposition.registerMcpOperations` accepts any server.

Other moves in the same change: `idempotentJson` moved from
`@carlinacms/sveltekit/server/api/auth` to `@carlinacms/agent/rest-handler`
(its engine half, `runIdempotentOperation`, stays); `API_SCOPES` and `ApiScope`
are no longer re-exported from `server/api/auth` (use `server/api/scopes`);
`toolEnvelopeSchema`, `toolErrorSchema` and `ToolEnvelope` are no longer
re-exported from `server/api/contracts` (use `@carlinacms/agent/mcp/tool-result`);
`createCollectionApiRoutes` and `registerCollectionMcpOperations` are no longer
exported from `server/collections` (use `@carlinacms/agent/collections/rest`
and `/collections/mcp`); `protectedResourceDiscoveryResponse` and
`openCodeDiscoveryResponse` moved from `server/discovery` to
`@carlinacms/agent/discovery`; the engine's address and audience helpers moved to
`server/oauth-resource-config` (`mcpValidAudiences` is now
`agentResourceAudiences`, and `verifyMcpAccessToken` is now
`verifyAgentAccessToken`). The Booking, Calendar, Consent, CRM, Payments and
Media packages now depend on `@carlinacms/agent`.

Site work, which `carlinacms upgrade` performs once the CLI of this release is
installed (run `upgrade --to <version>` again after the first `--apply`): every
moved or dropped import is rewritten by name where its declaration can carry
the change, including imports under a site's `src/routes/.well-known` and the
engine names the bare `@carlinacms/agent` root used to forward; a declaration
that mixes destinations is split, and a site that now imports
`@carlinacms/agent` gets it as an exact dependency. A renamed helper keeps the
site's local name, importing the new export under it when the two differ
(`import { agentResourceAudiences as mcpValidAudiences }`). It reports, and
leaves to the site, a `vi.mock()` or other quoted reference to a moved
specifier (a test that replaced `idempotentJson` mocks
`@carlinacms/agent/rest-handler` now, or `runIdempotentOperation` in the engine's
auth module), a namespace import whose members moved or were renamed, an
`export *` that cannot keep a renamed name under its old name, a bare
`import()`, and a renamed helper used in a form that cannot carry an alias.

Migration: None.
