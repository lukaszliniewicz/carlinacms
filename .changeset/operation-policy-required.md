---
'@carlinacms/core': minor
'@carlinacms/sveltekit': minor
---

Every operation must now declare its `policy`: the type requires it and
`createCmsRegistry` rejects an operation without one. Before, an operation
without a policy was skipped by the server registry. Every first-party
operation already declares one. Site work: an installation operation without
a `policy` must gain one, or be removed if it is unused, before the upgrade;
the registry refuses to start otherwise.

An operation may now say why it leaves out REST or MCP with
`adapters.omitted` (`omitted: { rest: '…' }`). The registry rejects an empty
reason, a reason beside the adapter it explains, and a reason on a
public-protocol or human-only operation, whose policy already rules both
transports out. `findOperationTransportGaps` from
`@carlinacms/core/cms-registry` lists each transport an operation neither
declares nor explains. A declared adapter is not by itself a mounted
REST route or a registered MCP tool.

Migration: None.
