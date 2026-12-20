---
'@carlinacms/core': patch
'@carlinacms/module-booking': patch
'@carlinacms/module-calendar': patch
'@carlinacms/module-consent': patch
'@carlinacms/module-crm': patch
'@carlinacms/module-payments': patch
---

REST omission reasons now distinguish operations that need more than the
module-wide explanation. A module keeps its single reason where it is true for
every operation, and an operation that also requires an explicit operator
attestation says so, since its MCP tool is the adapter that carries the
attestation field. The app-password creation reason names its attestation too.
The transport parity suite now requires a non-empty reason for every omitted
transport and an attestation mention for every attested operation without REST.

Site work: none required.

Migration: None.
