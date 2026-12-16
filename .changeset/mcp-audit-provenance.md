---
'@carlinacms/module-crm': minor
'@carlinacms/module-payments': minor
'@carlinacms/module-consent': minor
'@carlinacms/module-calendar': minor
---

Audit records written by CRM, Payments, Consent and Calendar now carry the
provenance of the call that caused them. An MCP administrator call records
the `mcp` surface, the API credential id that acted and, when the call passed
the operator attestation check, that attestation, so an audit reader can
tell an agent action from a human administrator action. CRM and Consent
record this in the core audit event payload, which already named the
surface. Payments and Calendar transition audits have no payload column and
their actor kind column only allows `admin` or `system`, so their transition
audit rows are unchanged and an MCP call additionally writes a core audit
event in the same transaction, carrying the same provenance in its payload
together with the transition audit row id. Admin and system calls write no
extra audit row.

Administrator audit records are unchanged: they record the admin surface
and carry no credential id or attestation.

Migration: None.
