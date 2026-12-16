---
'@carlinacms/core': minor
'@carlinacms/sveltekit': minor
'@carlinacms/agent': minor
'@carlinacms/cli': minor
---

Agent credentials are now registry operations with MCP tools. Listing app
passwords and OAuth grants, creating an app password, revoking an app password
and revoking an OAuth grant with its tokens are the `credential.list`,
`credential.create`, `credential.revoke` and `credential.oauth-grant.revoke`
operations, behind the administrator-only `credentials:manage` scope and
registered with the other core operation tools as `list_agent_credentials`,
`create_app_password`, `revoke_app_password` and `revoke_oauth_grant`. They
declare no REST adapter; the administration screen and MCP are the surfaces.
Creating a credential is human-confirmed with an operator attestation, its
token is returned once and never stored or logged (a replayed request says the
token cannot be shown again, since not even the idempotency record keeps it),
a credential created
through MCP can never hold `credentials:manage`, and its scopes must be a
subset of the calling credential's scopes and pass the role filter for the
user it belongs to. Revoking the calling credential works and the result says
so. Through MCP, a credential and its audit event commit in the same
transaction as the idempotency record, so an interrupted call cannot leave a
credential minted without a record that stops a retry minting another, and a
revocation records the credential that made it. The agent-access
administration screen now invokes these operations
through the registry it is handed instead of writing the database itself.

Site work: pass the operation registry as the second argument when mounting
the screen, as the generated starter and reference site now do:
`createAgentAccessAdminScreens(siteDefinition, getOperationRegistry())`.

The `list_media` tool and REST media list now accept the media picker's
filters: `query` searches original filenames and `mimeTypes` restricts the
list to those MIME types (repeated `mime` or `mimeTypes` parameters and `q`
on the REST list).

Migration: None.
