---
'@carlinacms/module-consent': minor
'@carlinacms/module-calendar': minor
---

Consent catalogue and Calendar operations are now reachable through MCP,
following maintainer decision M11: everything an administrator can do in
the admin screens can be done by an MCP credential of that role, and no
first-party operation in either module stays human-only.

Consent's seven catalogue operations declare the staff and API audiences.
Reading needs `consent:read`; creating and updating documents, draft
versions and localizations need `consent:write`; publishing and retiring a
document version need `consent:publish`, are human-confirmed, and their MCP
tools require `operatorAttested: true`.

Calendar's operations declare the staff and API audiences. Queries need
`calendar:read`; creating, updating and refreshing connections need
`calendar:write`; changing connection state needs `calendar:write` with the
operator attestation, because revocation is permanent. Two admin actions
that bypassed the registry are now operations: `calendar.connection.refresh`
queues a forced scheduler run, and `calendar.channel.list` lists the
deployment-configured channels. `calendar.connection.create` now takes only
the configured channel code and prepares (verifies) the channel inside the
handler, so an MCP caller can create a connection end to end; the admin
setup screen sends the same code.

Site work: an installation that wants the tools calls
`registerConsentMcpOperations` or `registerCalendarMcpOperations` from its
MCP application's `registerModuleOperations` hook and grants the matching
administrator scopes to the credential. The admin screens keep invoking the
same operations through the registry, unchanged for operators.

Migration: None.
