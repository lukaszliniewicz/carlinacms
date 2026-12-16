---
'@carlinacms/module-consent': minor
'@carlinacms/module-calendar': minor
---

Consent catalogue and Calendar operations are now reachable through MCP,
following maintainer decision M11: everything an administrator can do in
the admin screens can be done by an MCP credential of that role, and no
first-party operation in either module stays human-only.

Consent's seven catalogue operations declare the staff and API audiences.
Reading needs `consent:read`; creating documents, draft versions and
localizations need `consent:write`. Publishing and retiring a document
version, and updating a document (which only changes its kind or enables or
disables it, so disabling takes a published version offline), need
`consent:publish`, are human-confirmed, and their MCP tools require
`operatorAttested: true`. Each Consent command's result is stored under its
idempotency key, and the change commits in the same transaction as that
record, so a retry after a lost response returns the result instead of a
version conflict.

Calendar's operations declare the staff and API audiences. Queries need
`calendar:read`; creating, updating and refreshing connections need
`calendar:write`; changing connection state needs `calendar:write` with the
operator attestation, because revocation is permanent. Two admin actions
that bypassed the registry are now operations: `calendar.connection.refresh`
queues a forced scheduler run, and `calendar.channel.list` lists the
deployment-configured channels. `calendar.connection.update` keeps the stored credential handle when the
caller omits it, and its MCP tool does not accept one, as the admin screen
never sends one from the browser. `calendar.connection.create` now takes only
the configured channel code and prepares (verifies) the channel inside the
handler, so an MCP caller can create a connection end to end; the admin
setup screen sends the same code. A retry of a create that already
succeeded returns the stored connection before verifying the provider again.
An update to a deployment-configured connection must keep its configured
direction and time zone (`calendar.connection.configuration_mismatch`, 409),
since the channel worker stops serving a connection that differs. A refresh
writes a core audit event naming who asked for it, and a forced refresh
retried after UTC midnight replays the original publication job instead of
failing.

Site work: an installation that wants the tools calls
`registerConsentMcpOperations` or `registerCalendarMcpOperations` from its
MCP application's `registerModuleOperations` hook and grants the matching
administrator scopes to the credential. The admin screens keep invoking the
same operations through the registry, unchanged for operators.

Migration: None.
