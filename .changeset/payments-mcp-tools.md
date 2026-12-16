---
'@carlinacms/module-payments': minor
---

Every Payments operation is now reachable through MCP, following the operator
attestation rule for high-impact commands. The six operations gained staff and
API audiences, administrator scopes (`payments:read` for the obligation read,
`payments:write` for creating and cancelling obligations, beginning collection
attempts and recording disputes, and `payments:refund` for refund requests),
MCP adapters, and a statement that the module contributes no REST routes.
`payments.refund.request` is human-confirmed with an operator attestation: its
tool requires `operatorAttested: true` and the `payments:refund` scope. It
records a refund request only and does not move money; the installation refund
dispatcher executes it with the provider afterwards. Beginning a collection
attempt likewise calls no provider.

The new `@carlinacms/module-payments/server/mcp` entry point exports
`registerPaymentsMcpOperations(server, credential, siteDefinition, registry, options?)`,
built on `registerModuleMcpOperations` with strict input schemas derived from
the service contracts. Handlers now also accept an administrator API principal
on the MCP surface and record that surface on the service actor. Site work: an
installation that wants the tools calls the registration function from its MCP
application's `registerModuleOperations` hook and grants agent credentials the
payments scopes deliberately; the scopes are administrator-only and in no
preset. The obligation read now returns the same result envelope as the other
Payments commands. Timestamps must name a date that exists: 31 February is
refused rather than rolled over to 3 March.

Migration: None.
