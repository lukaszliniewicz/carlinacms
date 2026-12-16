---
'@carlinacms/module-crm': minor
---

CRM operations are now reachable through MCP for administrator credentials,
matching what the admin screen already allows. The five queries take the
`crm:read` scope and the ordinary commands take `crm:write`, both automatic;
`crm.party.merge.apply` is human-confirmed with an operator attestation and
needs both `crm:write` and `crm:privacy`. Commands carry an `idempotencyKey`,
which the registrar strips into the operation context for the handlers to map
onto the existing service request ids. Personal and restricted data
classifications are unchanged, and the module still contributes no REST
routes. The tool schemas count text lengths as the service does, in
characters after normalisation, so they accept decomposed text the service
accepts.

Site work: an installation that wants the tools calls
`registerCrmMcpOperations` from `@carlinacms/module-crm/server/mcp` in its MCP
application's `registerModuleOperations` hook, and issues administrator
credentials holding `crm:read` and `crm:write` (plus `crm:privacy` for
merges).

Migration: None.
