# Booking MCP contract and delivery

Accepted 2026-09-30, extended 2026-10-08 and 2026-12-29. Default operating model: one authenticated administrator.
Additional administrators/editors remain supported by existing identities and
roles. No new tenant, team or delegation hierarchy is required.

## Original baseline (before this delivery)

Booking is in the selected module and server operation registries, but does not
currently extend an installation's MCP tools. Its operation definitions declare staff/UI,
admin and human-only execution. The public reservation protocol is browser-form
only. An installation's `server/mcp.ts` registers News's module MCP tools; framework tools
remain separate. Registered internal operations do not imply MCP exposure.

## Delivered source contract — 2026-09-30

`@carlinacms/module-booking/server/mcp` exports
`registerBookingMcpOperations(server, credential, definition, registry, options?)`.
The Booking contribution registers it through its `mcpOperations` hook, and the
site's MCP application mounts every contribution's tools by calling
`siteComposition.registerMcpOperations` in the `domain` phase, which is
independent of content scopes. Call the registrar directly only where Booking
is not composed, never both. An installation constraint (`beforeInvoke`)
goes in the contribution's `mcp` option. Existing credentials are not changed: every
Booking scope must be granted deliberately.

All 45 private Booking operations have strict MCP schemas and adapters,
plus a `booking_capabilities` tool. Names are the site's agent prefix followed by
the operation ID with dots/hyphens replaced by underscores. Dedicated
`booking:read`, `booking:write` and `booking:attest` scopes are
administrator-only and absent from every preset. Write includes read access.
The six operator-attested commands (requesting a cancellation, changing a
price after booking, settling a lost refund, publishing a reservation policy,
check-in and completion)
need `booking:attest` instead of `booking:write`, and their tools require `operatorAttested: true`; a
`booking:attest` access token lives 15 minutes. Authentication/revocation continues
through the existing MCP endpoint. No REST adapter or public protocol is added.

Commands require a UUIDv4 `requestId`; it is also the invocation idempotency key.
Booking's transactional request receipts provide replay/conflict protection.
Read the domain `version` (or policy `lockVersion`) and supply `lockVersion` on
versioned mutations. Tool success envelopes retain the domain result under `data`,
including its `replayed` flag; failures set MCP `isError` and return bounded codes.
Unexpected provider/database errors are not serialized.

Policy publication, cancellation requests, price changes, settling a lost refund,
check-in and completion require `operatorAttested: true`. The agent must obtain the actual operator decision or
observation; the flag is an explicit assertion of intent, not proof that the agent
observed a physical event. Cancellation additionally requires the reviewed refund
basis points and current reservation version; domain evidence is reassessed by
the existing durable workflow. A [price change](booking-price-adjustments.md)
requires the total and the refund its preview showed. To
[settle a lost refund](payments-refund-settlement.md), a person has to have looked
the payment up in the provider's dashboard. The flag is removed before domain validation.
Booking audit events preserve `surface: mcp` and the authenticated administrator.
Payments service actors retain the authenticated administrator role/identity;
its transition ledger still classifies that actor as `admin`.

`beforeInvoke` is an optional installation guard. An installation uses it, for example, to preserve its
online-payment policy publication constraints. It cannot widen operation access.

`booking.communication.status.list` accepts only an optional `limit` (1..100).
With the installation's `communicationStatus` reader configured, it returns
bounded delivery/attempt metadata and review flags; otherwise it reports the
workflow as unavailable. It exposes no recipients, bodies or raw provider errors.
Its tool name is `booking_communication_status_list`, distinct from an
installation's existing `booking_communication_list`. Admin and MCP invoke the
same operation. Permanent and ambiguous sends require operator review; no safe
resolution/resend command is implemented yet. SMTP acceptance is not proof of
provider delivery or inbox placement.

Current domain limits are explicit: reservation confirmation consumes a prepared
intake, rather than fabricating CRM identity or guest legal consent; no general
reservation rescheduling or text search operation exists. Calendar, settlement
and message delivery are composed by the installation. No invoice generation or
unscoped queue retry is offered without a supported provider/domain operation.

## Full workflow target and ownership

Add explicit module-owned MCP metadata, schemas and adapters; opt into those
adapters in the installation. Use the same application operations as the UI,
including authorization, validation, optimistic locks, revisions, durable work,
audit and idempotency. Never route public guest browser-form operations through
an administrator tool or let request payloads forge actor provenance.

An administrator-authorized MCP credential should cover the complete approved
Booking workflow. Keep meaningful read/write scopes and revocation even when
there is one owner. Do not add approval clicks to every ordinary edit. Require
concrete review evidence for money/inventory changes where the underlying
operation already requires it; do not weaken those contracts for agent access.

| Capability | Planned tools / acceptance |
| --- | --- |
| Discovery and readiness | Schema, resource IDs, configured payment methods, capability/readiness states, bounded actionable errors; no credentials |
| Resources and availability | List/read/create/update/archive resources; list/create/release manual blocks; calendar connection/sync status with no private feed URLs |
| Pricing | List/read/draft/rules/preview/publish/retire with exact currency units and lock versions |
| Reservation policy | List/read/create draft/replace/publish/retire; fixed-minor and percentage booking advances; separate optional damage security; immutable snapshots and explicit publication |
| Quotes and holds | List/read/issue and hold lifecycle; precise date/currency semantics and replay-safe requests |
| Reservations | Search/list/read, supported create/update/lifecycle transitions; minimum necessary guest data under admin authorization |
| Cancellation and refund | Preview assessment, review-bound cancellation, collection stop and refund progress; no duplicate refunds or implicit bypass of provider reconciliation |
| Payment administration | Supported settlement/reconciliation, balance status and expiry; payment credentials and card data excluded |
| Communications | Bounded delivery/failure status implemented; safe operator resolution/resend remains pending |
| Invoicing (optional) | Readiness, invoice status/references and supported generation/correction commands after the ING contract is validated |

Each module retains domain ownership. The installation composes cross-module
operations; Booking must not import Payments, CRM, Calendar or an ING adapter.
Unsupported operations must report unsupported, not simulate success. Attested
physical events such as check-in require an explicit trusted operator statement;
an agent must not invent an observation.

## Delivery and acceptance

1. Inventory exact operation IDs, input/output schemas, permissions and supported
   transport bindings. Identify missing domain operations separately from adapters.
2. Implement read/discovery and ordinary drafts first, then publication and the
   complete supported lifecycle. This is staged delivery of full MCP, not a
   permanent read-only substitute.
3. Add typed MCP registration tests, UI/MCP parity tests, authorization/role and
   scope denial, cross-resource rejection, stale versions, replay and conflict
   coverage. Keep registration and public/OpenAPI manifests explicit.
4. Exercise actual MCP SDK initialization, `tools/list` and representative calls
   with the installed credential, not just source assertions. Use a disposable
   installation for create/edit/publish/cancel; verify DB, work queue and audit.
5. Pack/release the changed platform, mount in an installation, verify the exact artifact and
   live tool discovery. Record the delivered tool matrix and remaining gaps.

The source implementation does not grant an existing connector broader privileges
or activate a deployment. Deployment and explicit credential scope selection are
separate installation actions.
