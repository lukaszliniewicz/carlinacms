# CRM, booking, integrations, and guest-access architecture

Status: accepted implementation architecture

Last reviewed: 2026-12-16

This is the accepted target architecture, not a claim that every named module
or operation is implemented. Invoicing and guest access remain planned; address
assistance has a contract but no selected provider. Current feature/activation
state belongs in the installation's own planning and release records, not in this architecture.

## 1. Product shape

The durable centre is a reusable CRM module. Booking is an optional domain
capability installed beside it. Payments, invoicing, notifications, address
assistance, and calendar/channel synchronization are provider-neutral ports
with optional adapters. Consent/privacy is a reusable legal-evidence and
preference capability. Guest access is a later external-identity capability,
not an extension of administrator login.

```text
@carlinacms/module-crm
  + optional @carlinacms/module-booking
  + optional @carlinacms/module-consent
  + optional @carlinacms/module-payments
  + optional @carlinacms/module-calendar
  + planned  @carlinacms/module-invoicing
  + future   @carlinacms/module-guest-access

site-selected adapters
  Stripe | ING Księgowość | SMTP | Google Address
  Google Calendar | iCalendar import/export
```

The CRM is not a disguised booking table. It must remain useful for contacts,
organizations, relationships, communication history, notes, tags, retention,
and data-subject workflows when Booking is absent.

## 2. Ownership boundaries

### CRM owns

- people and organizations as parties;
- names, communication channels, normalized postal addresses, locale, source,
  provenance, relationships, tags, notes, and interaction timeline;
- duplicate candidates, deliberate merges, redirect history, and the retained
  identity of an anonymized record;
- retention state, export/rectification/restriction/anonymization workflow,
  and references to legal or consent receipts;
- private admin/editor projections and explicitly authorized operations.

CRM does not own a reservation, price, payment, invoice, Stripe customer, or
public page as its primary record.

### Booking owns

- rentable resources and the property's local timezone;
- internal availability blocks, external blocks with provenance, quotes,
  expiring holds, reservations, stays, and lifecycle transitions;
- occupancy, guests, pets and other add-ons, cleaning charges, special wishes,
  discounts, taxes, and immutable monetary snapshots in integer minor units;
- seasons, date overrides, weekday/range rules, minimum/maximum stays, arrival
  constraints, and deterministic precedence;
- deposit/balance schedules, cancellation-policy snapshots, legal-document
  receipts, communication plan, and opaque references to external effects;
- an immutable guest/contact snapshot sufficient to explain a historical
  reservation after a CRM merge, correction, or lawful anonymization.

Booking requires a CRM capability in supported profiles, but the packages do
not import one another. The installation wires the party upsert/read port and
records readiness failure when it is missing.

### Consent/privacy owns

- localized, versioned legal documents and immutable hashes/snapshots;
- required contract or policy acknowledgements;
- optional purpose-specific consent, grant/withdrawal history, locale,
  presentation version, actor, and configurable evidence metadata;
- contracts and central localized messages for a necessary-only public
  preference surface; the installation owns the actual route and presentation;
- provider activation gates for optional analytics, marketing, or device
  storage.

Legal evidence is not reconstructed from the mutable CMS page/revision
history. A receipt identifies the stable document code, immutable version,
locale, and exact content hash that the person saw. Optional-purpose state is
an append-only grant/withdrawal event stream whose current value is derived,
not overwritten. Anonymous preference subjects use an opaque high-entropy
cookie token with only a keyed hash stored server-side; raw tokens, IP
addresses, device fingerprints, and arbitrary form payloads are not receipt
metadata. A later explicit server-side operation may bind a subject to an
opaque CRM party ID, but the platform never silently correlates an old browser
preference with a new party.

The anonymous preference command carries only the protected subject token,
policy/locale, the complete desired optional-purpose set, and—for every
optional purpose—the exact notice tuple rendered to the person: stable
document code, version label, and locale. It carries no trusted content hash,
database ID, subject, action, request, correlation, occurrence-time, or channel
identity.
The guarded server adapter supplies the claim-stable correlation and trusted
channel provenance; the repository allocates UUID identities. Public retries
therefore cannot place an email address, phone number, forged `admin`/`import`
channel, or another caller-selected value in the evidence ledger. Privileged
administrative and import workflows require separate explicit contracts.

The reusable runtime resolves only the exact published localized snapshot and
recomputes its canonical hash before accepting it as receipt evidence. A
caller creates either a party-bound subject or a keyed-token subject, never a
hybrid, and binding an anonymous subject to an opaque party is a separate
optimistically locked server operation. Service projections never expose the
stored token hash or key identifier. Restriction blocks new optional grants but
does not block withdrawal; immutable receipts and purpose events remain
available as approved evidence.

One complete preference replacement is atomic. Before any subject, action, or
purpose event is created, the repository resolves and validates every rendered
notice tuple under the same document primary-row lock used by publication and
retirement. A concurrently stale tuple therefore either completes before the
new publication or conflicts without mutation; it cannot be recorded as though
the new notice had been shown. The repository then locks the subject, samples
evidence time only after that lock, assigns a monotonically increasing per-
subject sequence, and writes the action plus each changed purpose event in one
transaction. Replay validates the recorded immutable event rather than the
later current publication. Projection order is `occurred_at` followed by that
subject sequence, so concurrent or same-microsecond events do not rely on
fabricated timestamp offsets.

The generated `crm-consent` profile starts with a noindex, server-rendered/no-
JavaScript privacy-settings route in explicit necessary-only mode. Its GET
creates no preference subject, cookie, CSRF token, idempotency claim, or legal
evidence, offers no broken policy link, and its POST returns not found. Optional
mode requires controller-selected policy and catalogue content, published
localized notice versions, and provider readiness. The generated profile now
includes one fixed, noindex exact-version legal-document renderer: it serves
only enabled, published, effective, non-retired snapshots; revalidates the
canonical hash; performs no locale/latest fallback; and projects no internal
IDs, hash, locks, subjects, or evidence. Readiness, link generation, rendering,
and POST all share its exact template and route-safe identifiers. The renderer's
existence is not proof that controller content exists or has been reviewed.
Provider gates are derived only from resulting active optional purposes; no
optional purpose is preselected.

The private controller-readiness evaluator is deliberately narrower than a
provider manager. It validates the existing policy grammar, presentation
assertion, exact active purpose/policy rows, a server-safe gate-to-purpose
binding manifest, one globally current published notice version, and that
same version in every active locale. Its closed, bounded diagnostics contain
metadata only. A green report is not counsel approval and cannot prove that a
browser bundle or third-party request is absent; each real installation-owned
provider loader must prove pre-grant absence, exact-gate activation, withdrawal
behavior, and failure isolation in browser acceptance.

### Consent catalogue MCP tools

`@carlinacms/module-consent/server/mcp` exports
`registerConsentMcpOperations(server, credential, definition, registry, options?)`.
The module's contribution registers the tools through its `mcpOperations`
hook, and a site's MCP application mounts every contribution's tools by
calling `siteComposition.registerMcpOperations` in the `domain` phase, as the
starter does. Call the registrar directly only where the module is not
composed, and never both, which registers each tool twice. An installation constraint
(`beforeInvoke`) goes in the contribution's `mcp` option. No credential
gains a scope automatically. The module contributes no REST routes.

The seven private catalogue operations declare the staff and API audiences
with the administrator role. `consent.catalogue.read` needs `consent:read` and
is automatic. Creating documents, creating draft versions, and saving
localizations need `consent:write` and are automatic (`consent:write` also
satisfies `consent:read`). Updating a document, which can disable it, and
publishing and retiring a document version need `consent:publish`, are
human-confirmed, and their MCP tools require `operatorAttested: true`; the
flag is removed before the operation runs and the scope on the credential
remains the control. Each command's result is stored under its idempotency
key, so an identical retry returns it instead of a version conflict. The admin screen invokes the
same operations as before, and its typed confirmation field stays the human
equivalent in the browser. The public browser-form preference operation stays
a guarded public protocol with no MCP tool.

Consent registers as a dependent version-2 retention participant. Privacy
action request fingerprints bind the operation, request identity, exact
identity-family snapshot, audit provenance, export bounds, evidence-retention
choice, and controller-owned legal-hold reason where applicable. Anonymization
requires the family to be restricted, refuses an active hold, detaches both the
opaque party reference and protected-token material, and preserves immutable
receipts/events only when the installation's approved policy explicitly
requires retained evidence. The module does not invent a legal basis, schedule,
or hold reason.

After anonymization erases the protected token hash, the same raw browser token
is deliberately indistinguishable from a newly issued anonymous token. Reuse
may create a new unbound preference subject, but it can neither rediscover nor
reattach the anonymized subject. Retaining a token tombstone merely to reject
that reuse would preserve the correlation material anonymization is meant to
remove.

Terms acceptance is not mislabeled as GDPR consent. Booking performance,
statutory invoicing, marketing, analytics, and cookie/device storage are
separate purposes and legal-basis decisions. Site legal text and retention
periods require qualified Polish/EU review before public launch.

### Required legal-document evidence

Required terms acknowledgement and privacy-notice presentation cross module
boundaries through the provider-neutral `legal.document-receipt@1` capability.
The caller supplies stable subject, party, receipt, request, and correlation
identities plus one exact document code/version/locale tuple. The provider
resolves the trusted published snapshot and content hash; callers never assert
the prose or hash they claim was shown. Successful results contain only the
bounded immutable evidence snapshot needed by the consuming domain.

`requestId` is the idempotency identity and must replay only the exact original
tuple. `correlationId` is a non-unique workflow trace and is part of replay
matching, not a substitute for idempotency. Historical evidence remains
replayable after a document version is retired, but a first write resolves the
exact version at a valid, non-future occurrence time. Provider storage must
preserve the contract's timestamp precision; lossy timestamp round-trips are
not acceptable evidence.

The capability records only `presented` or `acknowledged`. It cannot grant,
withdraw, infer, or expose an optional purpose. The installation may use
Consent as the evidence provider, but Booking imports only the neutral Core
contract and stores the exact receipt snapshot on the reservation. CRM party
resolution, Consent evidence, and Booking confirmation are independently
idempotent domain transactions; an installation must not pretend they form one
cross-module SQL transaction or hold a Booking resource lock during CRM or
Consent calls.

### Payments and invoicing own

The generic payments capability owns provider-neutral obligations, attempts,
settlements, refunds, disputes, reconciliation, and provider references. The
booking record owns why and when money is due. A Stripe adapter never becomes
the booking ledger.

The generic invoicing capability owns issue/correction/cancellation request
state, immutable invoice references, and document delivery state. The ING
adapter initially supports only publicly verified invoice creation and PDF
download; correction, cancellation, and status capabilities remain explicitly
unsupported until ING documents or enables them.

### Payments through MCP

`@carlinacms/module-payments/server/mcp` exports
`registerPaymentsMcpOperations(server, credential, siteDefinition, registry, options?)`.
The module's contribution registers the tools through its `mcpOperations`
hook, and a site's MCP application mounts every contribution's tools by
calling `siteComposition.registerMcpOperations` in the `domain` phase, as the
starter does. Call the registrar directly only where the module is not
composed, and never both, which registers each tool twice. An installation constraint
(`beforeInvoke`) goes in the contribution's `mcp` option. No credential
gains a scope automatically. The module contributes no REST routes. All six operations are available to
an administrator credential holding their scope:

| Tool | Scope | Automation |
| --- | --- | --- |
| `payments.obligation.read` | `payments:read` | automatic |
| `payments.obligation.create` | `payments:write` | automatic |
| `payments.collection-attempt.begin` | `payments:write` | automatic |
| `payments.dispute.record` | `payments:write` | automatic |
| `payments.obligation.cancel` | `payments:write` | automatic |
| `payments.refund.request` | `payments:refund` | human-confirmed, operator attestation |

`payments:write` also satisfies `payments:read`; `payments:refund` is separate
and satisfies neither. The refund tool requires `operatorAttested: true` and
records a refund request only. It does not move money or call the payment
provider: the installation refund dispatcher later claims the requested refund
and executes it with the provider, and completion or failure is recorded
separately. `collection-attempt.begin` likewise calls no provider; it records
an attempt in `created` state before provider handoff.

Commands carry the service's `requestId` and `correlationId`. `requestId`
doubles as the invocation idempotency key and stays in the input because the
service persists its request receipts with the command. Cancellation also
carries `lockVersion`; a collection attempt additionally carries its provider
`idempotencyKey`, which is domain evidence the service hashes. Obligation dates
are UTC timestamp strings and are converted to the service's date values.

Provider-facing service methods stay installation adapters and webhooks, not
MCP tools: attaching a provider attempt reference, recording and rejecting
provider events, reconciling a collection, recovering a provisioned
obligation, and claiming, completing, failing or suspending a refund dispatch.

## 3. Package and composition rules

- Preserve `site -> modules/integrations -> engine`.
- An optional module depends only on declared engine packages and its own
  source. Logical dependencies belong in registry metadata.
- The installation is the only complete Drizzle schema and runtime
  composition root.
- Capability ports are narrow, versioned, and readiness-reporting. Provider
  credentials and secret references never appear in browser-safe definitions.
- Port identifiers, DTOs, compatibility/error semantics, and readiness
  descriptors live in a neutral `@carlinacms/core` export. The server provider
  container lives in a server-only engine export. Modules and provider
  adapters import those neutral contracts only; the installation is the sole
  place that imports both concrete sides and binds them.
- Concrete provider adapters may begin installation-owned. Promote them to
  `packages/integrations/<provider>` only after their neutral boundary and a
  second credible consumer are proven. Provider SDK novelty is not, by itself,
  a reason to publish another package.
- Novel installation-specific pricing or presentation remains installation-owned unless its
  rule contract is genuinely generic.
- Creation overlays remain deliberate whole-installation profiles. The first
  two-module proof is the implemented named `crm-consent` profile, which owns
  the joined dependency, schema, runtime, participant, coordinator, and route
  composition. Do not weaken collision checks or pretend arbitrary
  `--with crm --with consent` merging is safe before a real fragment/ordering
  contract exists.

## 4. Core data rules

- Use UUID/ULID-style stable identities; never use array order or rendered DOM
  position as identity.
- Store money as integer minor units plus explicit ISO currency. No binary or
  database floating-point arithmetic participates in a quote.
- Use half-open stay intervals `[arrival, departure)` in the property's IANA
  timezone. Convert instants at boundaries; do not model a night as an
  arbitrary 24-hour duration.
- Every accepted quote snapshots all inputs, rules, line items, tax/discount
  treatment, version identifiers, and total. Historical prices are never
  recomputed from current rules.
- Availability confirmation serializes on the resource record inside one
  database transaction, rechecks overlap, and writes the reservation and
  released/replaced hold atomically. MariaDB has no range exclusion constraint
  to save us from getting this wrong.
- CRM merge, retention, and anonymization emit versioned cross-domain work.
  Field classification and an approved retention schedule decide whether a
  booking, communication, invoice, log, or provider snapshot is retained,
  reduced to non-identifying evidence, redacted, or erased. Legal hold and
  statutory accounting retention have an owner and expiry. A re-identifying
  tombstone is not described as anonymized.
- External payloads are retained only as bounded, redacted evidence when
  needed. Card data, access secrets, provider API keys, and unnecessary PII
  never enter metadata or audit text.

### Data-subject identity and finalization

A neutral, versioned data-subject identity capability resolves an opaque
requested party ID to its canonical CRM party and the complete bounded family
of historical merge predecessors. Consumers receive IDs, canonical state,
version, and a deterministic family commitment only; they never import the CRM
repository or receive names, contact values, source keys, lookup material, or
relationship labels. The commitment changes with the canonical identity,
state, version, or ordered member set. Missing redirects, cycles, changing
topology, excessive depth or breadth, and unavailable storage fail closed.

The installation composes that resolver with explicitly registered retention
participants. One normalized, immutable composition declares every participant,
its operations and data classes, exactly one identity finalizer, and the sole
owner of each rectifiable field. Inspection, export, restriction, and
rectification use the same resolved family, family commitment, canonical
version, operation request ID, and separate audit correlation ID. A retry
reuses its request ID; the same ID with changed operation evidence is a
conflict. Rectification builds a deterministic owner-only dispatch plan and
accepts success only when every requested field is reported exactly once by
its declared owner; it is never broadcast to unrelated modules.

Destructive anonymization runs dependent participants first, re-resolves the
exact family before finalization, and invokes CRM—the owner of the canonical
identity payload—only as the explicit finalizer after every expected dependent
participant has completed. If a participant is missing, unavailable, legally
held, retains approved evidence, or returns mismatched request or identity
evidence, the coordinator reports a bounded safe reason and leaves CRM
restricted; no module may independently report global completion. The generic
platform capability provides the fail-closed contract and evaluators. A live
installation composes the runtime coordinator only when there are real
participants to coordinate; a CRM-only installation must not pretend that a
cross-domain workflow has been proven.

Privacy ledgers persist only bounded machine codes, opaque identifiers,
timestamps, hashes, distinct idempotency and audit-correlation evidence, and
the family commitment used for the decision. Arbitrary exception text and PII
never become blocker diagnostics. Export content and review tokens are not
durable payloads or audit text. Retention schedules and legal bases are
installation/controller policy with qualified legal review, not generic
defaults hidden in module code.

High-impact privacy review is operation-typed. Export disclosure and identity
anonymization use short-lived, actor-bound, single-use review evidence bound to
the exact operation, request ID, canonical version, family commitment, and
normalized request fingerprint. One generic review ledger may serve those two
operations, but it may not blur their request semantics or authorize other
privacy actions implicitly. Raw tokens are shown only to the authenticated
admin flow, stored only as hashes, and never reused across operations.

A runtime-branded review-token carrier is transport, not authorization. It
proves only that the exact raw token crossed the trusted server/admin boundary;
it does not prove that a matching review exists, remains current, belongs to
the actor or family, or has not been consumed. The review-owning finalizer must
validate those facts against persisted evidence and consume the one-use review
atomically with the irreversible mutation and completion action. Random but
well-formed tokens must cause no action and no data mutation.

Audit provenance is derived on the server from an authenticated admin context
or a configured worker identity. Request/form DTOs carry no actor or audit
fields. The coordinator accepts only runtime-branded provenance and projects
to each participant the minimal frozen surface/actor/correlation reference;
the ingress IP remains local to the authorized central audit sink and never
enters participant dispatch plans or aggregate results.

## 5. Booking and payment lifecycle

### Minimum stays across a protected night

The additive 0.7.7 pricing contract accepts optional `dateMatch: "any-night"`
on `minimum-stay` rules. At least one occupied night must match the rule's
exclusive-end date range and optional weekday filter. A four-night rule on
December 31 therefore also catches a short stay arriving before New Year's
Eve. Departure on December 31 does not match. All matching minimums combine
by taking the greatest requirement. Omitted `dateMatch`, or explicit
`"arrival"`, retains the existing arrival-date behavior.

Booking schema 23 adds the nullable `date_match` discriminator with a strict
kind/value CHECK. Shared operations, MCP, persistence, evaluation and immutable
quote snapshots carry the same optional field. Historical quotes remain
unchanged. Rollback refuses rule rows or immutable quote history containing the
new field; it does not remove evidence to accommodate an older binary.
Installation-specific dates, minimums and approval of a selling horizon remain
installation-owned.

### Stay-length pricing discounts

The additive 0.7.4 contract supports `length-of-stay-discount` tiers with
`minimumNights` and integer `basisPoints`, plus `stay-discount-exclusion`
intervals with an exclusive end date. Any occupied night overlapping an
exclusion suppresses the whole stay discount. The greatest eligible night
threshold wins; equal thresholds use priority and equal-priority ambiguity
fails. Only accommodation is discounted, with BigInt half-up rounding; mandatory
fees remain intact. Discounts do not stack with the existing full-payment
discount: the larger monetary reduction wins, with ties favoring stay length.
Plans without these rules retain their previous evaluation and quote hashes.

Shared pricing-plan operations and MCP validate and persist the same rules.
Booking schema 22 changes only the two pricing-kind CHECK constraints. Existing
columns and historical migration bytes remain unchanged. Rollback refuses new
rule rows or immutable quotes containing either new kind; it never discards
commercial evidence to permit an older package. Installation-specific percentages,
holiday dates, public copy and sale windows remain installation-owned.

### Reservation policy and intake boundary

Booking owns a closed, machine-readable reservation policy rather than legal
prose: deposit mode and due interval, balance timing, and cancellation refund
tiers. Minimum stay and monetary discounts remain pricing rules. Localized
terms, privacy notices, and other controller text remain versioned Consent
documents. A policy has an immutable content revision distinct from its
optimistic lifecycle lock revision; publishing or retiring it must not change
the evidence identity captured by a quote.

Every newly issued quote binds the active policy's stable ID, content revision,
canonical domain-separated hash, and complete immutable snapshot. Historical
quote schema versions remain readable and are never silently upgraded or
recomputed. Replacing a draft increments both content and lock revisions;
publishing or retiring changes only lifecycle state and the lock revision.

The server-only `assessBookingCancellationPolicy` helper implements the separately
versioned `booking-cancellation-v1` calculation contract. It validates the complete
v2 quote against its stored hash and reads that quote's policy, currency, arrival
and timezone. It never substitutes the current resource or policy. The caller
supplies a canonical UTC evaluation instant and the authoritative gross settled
amount for this quote, before prior refunds. Neither the supplied hash nor the
helper authenticates the caller or proves those payment facts.

Tier thresholds count Gregorian civil dates in the quoted property timezone,
not elapsed 24-hour periods. The first descending threshold less than or equal
to the days before arrival applies, including equality; the arrival date is day
zero. Basis-point arithmetic uses integer half-up rounding to minor units. The
result identifies the evaluator, quote hash, policy revision/hash, local date,
matched tier and calculation inputs. `policyRefundMinor` is the **cumulative**
policy amount; `policyRetainedMinor` is the remainder of the supplied paid amount,
not an outstanding balance or additional charge. Previous refunds are not
deducted by this evaluator.

Legacy policy-free quotes, invalid evidence, currency mismatches, amounts above
the quoted total and dates after arrival are unsupported or invalid. No-show,
early-departure, overpayment, disputes and provider-fee decisions require their
own reviewed handling. Assessment does not determine reservation-state eligibility,
cancel a reservation, release availability or authorize a refund. A later durable
cancellation command must bind the database time, reservation version and locked
payment evidence, stop further collection, reconcile pending/completed refunds,
and retain the assessed policy evidence. Recording a Payments refund request alone
is not proof that its provider returned money.

The Payments prerequisite `payments.obligation.cancel` stops collection for one
existing open or partially settled obligation. It binds the exact obligation,
owner reference and expected lock version, refuses every non-terminal collection
attempt (including `created` attempts whose provider outcome may be unknown), and
records the state/version change and audit atomically. It preserves gross settled
and refunded amounts and all attempt, settlement and refund evidence. Exact
request replay is safe; new collection and new successful reconciliation cannot
reopen a cancelled obligation. Fully settled and expired obligations are outside
this transition. The operation is private administrator-only, with no public,
REST or MCP route; trusted server composition can use the same service. Older
operation-service adapters without cancellation remain compatible and return
unavailable for this operation; the engine creates the forwarder between the
two contributions, and the installation binds both sides by listing them.

The browser-safe Core contract `payments.obligation-cancellation@1` and Payments'
`server/obligation-cancellation` provider expose that same transition for trusted
installation composition. The request carries obligation ID, opaque owner
reference, expected lock version, idempotency key and correlation. Its frozen
proof echoes all five fields, `cancelled` state and the resulting version. A
consumer must compare the complete echo against its persisted command; valid DTO
shape is not authorization. The adapter derives its system audit actor from
installation configuration and never accepts one from the request. Errors expose
only bounded codes, correlation and retryability; no provider payload or financial
history crosses this port. No generated installation registers the port yet.

This is not an owner-wide collection fence: it does not stop another obligation
from being provisioned, cancel a provider session, or change Booking state. The
confirmed-reservation cancellation workflow must validate the closed Booking
schedule and complete obligation bindings, resolve in-flight collection attempts,
bind all obligation and refund evidence through versioned capabilities, and only
then commit reservation cancellation and availability release. Both normal
collection and direct settlement require a collectable schedule; the schedule
becomes collectable only when all its items are bound, and confirmation closes it.
Stopping a still-in-flight obligation create is a separate pre-confirmation
abandonment concern; late success there is retained as `bound-expired`. Refund completion needs separate durable provider evidence;
a requested refund still does not establish that money was returned.

The public installation owns untrusted form parsing and orchestration. It first
normalizes the bounded guest/contact/special-wishes DTO and asks Booking to
prepare the configured resource. Booking atomically creates or replays the
quote, bounded hold, and draft intake before the coordinator persists guest
PII; unavailable dates therefore do not create a CRM party or Consent receipt.
A confirmed replay is recovered from Booking's exact durable proof before any
external effect is repeated. For active draft/prepared work, the coordinator
then performs the stable CRM party upsert, writes the exact legal-document
receipts against the intake subject and party, prepares the intake snapshot,
and asks Booking to confirm. CRM and Consent effects are independently
idempotent. No Booking database transaction or resource-row lock spans those
module calls: only the domain hold remains active. Booking revalidates the
quote/hold under its own confirmation transaction. No coordinator describes
these domain writes as one atomic cross-module SQL transaction.

The durable public-protocol claim owns the workflow's first-received time. It
is immutable and distinct from the mutable lease claim time used for expiry and
reclamation. The engine exposes it only in the trusted server operation
context; it is not a browser response or public audit fact. Coordinators use
that value for legal-receipt occurrence time and fail closed when a custom
claim store cannot provide it rather than inventing a later timestamp.

A retryable dependency failure must not complete and cache an ordinary public
failure response. The guard releases the same unexpired claim into an explicit
retryable state, rotates its private claim token, and fences the old worker.
Reclaim with the same idempotency key and payload reuses the same row,
correlation, first-received time, and workflow expiry; a changed payload still
conflicts and every attempt remains rate-limited. Only a server-created,
runtime-branded transient result may request this transition. Provider
unavailability, transport exceptions, and infrastructure or handoff-proof
uncertainty may be transient. Invalid form/configuration/policy, unavailable
dates, expired holds, legal-document mismatch, changed input, and domain
conflicts are terminal. An expired retryable claim is prunable; an expired
claimed worker remains subject to reconciliation.

A no-JavaScript action that reports an authenticated transient release must
re-render the already validated idempotency key into that same form; generating
a replacement key would abandon the released workflow and could repeat partial
cross-module work. Terminal validation/correction renders a fresh key. The
adapter receives this transport value only from the shared guard and never
logs or stores it as domain data.

Public quote, hold, and intake preparation belongs to a Booking-owned,
server-only system service. The installation supplies trusted resource and
policy configuration plus stable command identities; it must not forge an
administrator actor or call Booking repositories directly. This seam remains
private to server composition and is not promoted to REST, MCP, or a generic
workflow engine. Booking configuration, rather than browser input, selects the
pricing evaluation mode and a bounded 60–900 second hold lifetime. One
resource-serialized transaction derives quote and hold expiry from the same
database timestamp, creates the quote/hold/draft-intake graph, and records one
replay receipt. A live replay returns that exact graph; changed input, an
expired aggregate, or any partial/colliding identity fails closed without
minting replacement artifacts.

The first public workflow is deliberately a no-payment reservation, not a
generic shortcut around the payment model. It may confirm only when the exact
immutable policy snapshot bound to the accepted quote has deposit mode `none`.
A fixed or percentage deposit fails closed into the payment workflow; a public
POST must never create an unpaid confirmed reservation that policy describes
as payment-dependent. Booking's prepared intake is internal evidence state,
not a customer-visible reservation request. A site that requires staff
approval needs an explicit `awaiting-approval` domain state and transition
rather than relabelling `prepared`.

The guarded public operation returns only a random opaque completion proof and
a bounded result code. Booking persists that proof atomically with final
reservation confirmation, bound to the exact public protocol and guard-owned
correlation. The public-protocol guard verifies the durable handoff before it
stores a successful replay response. Browser success therefore proves the
Booking transaction committed; it exposes no reservation, CRM, receipt, or
internal request identifier. CRM and Consent work performed after successful
preparation may survive a later Booking conflict, so every cross-domain call
uses stable server-derived request/source identities and is safe to repeat.

Payment-required intake uses a second, deliberately named preparation
operation rather than overloading confirmation or provider start. The browser
submits the existing guest and legal fields to
`booking.public-reservation.prepare-payment-details`; the installation repeats
CRM and Consent work through stable identities, while Booking atomically
prepares the intake and records an opaque details-proof correlation on the
offer flow. This success means only “details are durably ready for payment”.
It does not mean that a reservation, payment, or provider session exists. A
fresh empty-domain payment form then starts the provider-neutral payment
operation under a distinct guard claim. This separation keeps PII and legal
evidence out of payment adapters and makes both crash windows independently
recoverable.

Quote review or browser resume is a separate short-lived flow, not implicit
session state. Phase 5C implements it as an offer/review/confirm SSR+PRG
workflow: Booking persists a locale-bound, database-timed flow containing only
keyed token-hash material and opaque quote/hold/intake/correlation references.
The browser receives a short-lived `HttpOnly`, `SameSite=Strict`, root-path
resume cookie; HTTPS uses a `Secure` `__Host-` name, while the non-`__Host-`
form is allowed only for explicit loopback HTTP development. Raw tokens,
reservation identifiers, CRM identifiers, and PII do not enter URLs or generic
audit/protocol responses.

Resume keys are purpose-separated from public-protocol, CSRF, CRM, Consent,
and intake keys. Configuration accepts an active key plus at most three
retiring keys; server code derives all retained-key candidates, accepts exactly
one matching active flow, and reissues that matching key's deterministic cookie
on compatible replay. Only new flows use the active key, so a retiring key must
remain configured until every flow it issued has expired. Duplicate, malformed,
expired, locale-mismatched, revoked, or ambiguous cookies fail closed. A durable
offer proof, nominal server carrier, and flow lock prevent a browser from
reconstructing confirmation authority.
An offer may replace one prior browser flow only through a guarded revocation;
a concurrent or uncertain replacement fails closed rather than creating
parallel live offers. Confirmation first performs exact durable lost-response
recovery, then revalidates the current flow/hold and clears the cookie only
after success. GET is read-only; expiry materialization and terminal-flow
pruning remain installation-owned supervised maintenance work.

### Public availability and booking interaction

The reusable Booking module owns the public-safe availability projection and
the interaction contract for choosing a half-open stay range. It may also ship
an optional accessible Svelte reference component, but it does not own an
installation's route, brand, hero, typography, prose, or final visual design.
The projection contains only a bounded civil-date window, unavailable
intervals, and an authoritative generation time. The installation may combine
it with separately projected arrival/departure and stay-length policy. It
contains no publication keys or commitments derived from private entries,
hold/reservation kinds, provenance, guest data, private identifiers, prices,
or provider fields. The final offer transaction always rechecks current
availability; a calendar snapshot is helpful public presentation, never
booking authority.

Installations choose between two presentations over the same contract:

- a calendar mode with keyboard-operable date-range selection, unavailable and
  past dates, selected/preview ranges, one mobile month and an appropriately
  spacious desktop view; and
- a compact mode using native or ordinary arrival/departure controls.

Calendar mode progressively enhances the complete compact/manual path. It
must retain useful SSR, labels, error summaries, native field submission, and
operation when JavaScript fails. Both modes submit the same canonical civil
dates to the same guarded offer operation. They do not implement separate
pricing or availability logic.

The full review/details step permits the guest to edit arrival, departure,
adults, children, pets, and installation-declared extras and request a new
calculation before continuing. Replacement uses the existing guarded offer
replacement protocol and current server carrier. The prior offer remains the
current offer until the replacement transaction succeeds; a pricing,
availability, validation, or infrastructure failure must not silently revoke a
still-valid hold or create a parallel one. The returned immutable quote is the
only price displayed as accepted. Client-side arithmetic may preview nothing
more authoritative than a pending state.

An offer-expiry counter is progressive presentation over the server-projected
exact expiry instant. The exact localized time remains visible for no-
JavaScript and assistive-technology users. The counter announces sparingly,
never on every second, and transitions to a calm terminal state that disables
stale confirmation and offers a fresh availability check. Browser time never
extends or shortens the database-owned hold.

Reusable Booking presentation consumes semantic CarlinaCMS theme variables
and exposes bounded module-specific CSS custom-property hooks. An
implementation may deliberately restyle it, but controls, surfaces, focus,
errors, disabled states, and native select/date affordances must inherit the
resolved site theme. Hard-coded white/light control fills are not acceptable
fallbacks for a dark installation. Both themes, responsive transitions,
keyboard operation, 200% zoom, and reduced motion are release evidence.

Manual entry remains complete when address assistance is absent or unavailable.
The optional Core `AddressAssistanceContract` is deliberately provider-neutral:
it admits only bounded transient session/suggestion references and confirmed
address fields, and closed `unavailable`, `not-found`, or `invalid` outcomes.
No Google adapter, provider credentials, provider payload persistence, or
client lookup is shipped by the Booking profile. A later adapter must retain
the manual path, honour the provider's session, attribution, billing, EEA, and
cache rules, and never make assisted data more authoritative than the
customer-confirmed canonical CRM address.

```text
draft quote -> offered quote -> active hold -> pending confirmation
             -> confirmed -> checked in -> completed
             -> cancelled | expired | rejected
```

State transitions are registered operations with optimistic locking,
idempotency, audit classification, and explicit actor. A hold has its own
domain expiry; Stripe Checkout expiry is not an availability lock.

Availability and confirmation evaluate an active hold with database time
inside the resource-row transaction: `status = active AND expires_at > now`.
The expiry worker materializes status and audit but is never required for a
stale hold to stop blocking. Confirmation performs a conditional state update
under the same lock. Late payment or webhook delivery after hold expiry does
not resurrect or confirm a reservation automatically; it creates a
reconciliation case according to the payment/refund policy. Hold extension is
an explicit locked transition, not an update hidden inside provider code.

Deposit modes are `none`, fixed minor-unit amount, or percentage with an
explicit rounding rule. The schedule may include deposit, balance, add-on,
adjustment, and refund obligations. An optional full-payment discount is
calculated by the pricing engine before provider checkout. Staff can
[change the price of a confirmed reservation](booking-price-adjustments.md)
later, whether or not it was paid.

Phase 6 starts with a provider-neutral Payments module and a separate optional
Stripe integration. Booking continues to own the schedule, availability hold,
and whether a settlement satisfies a reservation condition; Payments owns the
obligation, provider attempt, settlement/refund/dispute evidence, and
reconciliation. Neither a Stripe object nor an invoice becomes the Booking
ledger. The installation composes the two through narrow versioned ports and
the durable-work registry; it must be possible to operate Booking without
Stripe and Payments without a Booking import.

Every payment mutation and its immutable command receipt share one short
database transaction. Exact replay is receipt-authoritative: a caller may not
replace the original business evidence with a new timestamp or prospective
identifier, and legitimate later lifecycle progress does not invalidate the
receipt. A verified provider event commits the provider key, provider attempt
reference, normalized outcome, amount, and currency through a versioned
SHA-256 fingerprint before reconciliation. The repository recomputes that
commitment from locked ledger rows; raw provider payloads, card data, customer
data, browser redirects, and provider SDK objects never enter the Payments
ledger. A legacy event without that commitment is reject-only and cannot
authorize settlement.

Obligation creation uses a durable cross-domain protocol rather than a remote
call inside a Booking transaction. Each immutable schedule item is the
Booking-owned intent. Booking queues a PII-free durable job with that intent,
then commits `pending-binding -> provisioning` and its command evidence before
calling the Core `payments.obligation-provisioning@1` port outside database
locks. The request carries a canonical `provisioningDeadlineAt`, distinct from
the obligation's business due/expiry terms. Payments checks an exact receipt
replay first and permits a new obligation only while that deadline is strictly
later than Payments' transaction database time. The returned proof establishes
that one obligation was created; it is not authority to collect it.

Once an item has crossed the `provisioning` fence, an ambiguous retry first
uses replay-only recovery. An exact prior obligation may be bound even after
the hold expired, in which case Booking records `bound-expired` and never
revives availability. If recovery proves no obligation exists, an active,
privacy-active aggregate may make one exact idempotent provision attempt;
inactive, expired, restricted, or anonymized aggregates instead become
`expired-unprovisioned` without creating anything. A privacy restriction stays
pending while an item is `provisioning`, so it cannot overtake an authorized
outside-lock provider call. Only a schedule whose every item is `bound`
becomes collectable. Exact local replay of an already bound item does not wait
for its sibling items, and late settlement against `bound-expired` produces
reconciliation evidence rather than confirmation.

The initial Payments package is fail-closed for data-subject operations. Its
opaque owner reference is not itself an identity mapping, so the package
registers its `payment` and `audit` data classes but reports the participant
unavailable until the installation composes a reviewed identity bridge and
legal-evidence retention policy. Installation code must not enable Payments
mutation paths while that participant is unavailable. Exact command replay is
based on a service-computed canonical fingerprint of validated business
evidence; neither browser code nor a provider adapter may supply the trusted
request hash.

The first Stripe path uses hosted Checkout Sessions. Its return page shows
only provisional state; verified webhook/provider reconciliation is the sole
authority for payment success. Current Checkout expiry is not compatible with
the existing 60–900-second public availability holds, so a payment-required
Booking flow must create an explicit, separately configured payment hold of at
least 30 minutes before it creates Checkout. It must not silently stretch an
ordinary offer hold or resurrect one after expiry. Direct PaymentIntents or
SetupIntents are deferred unless an installment/off-session case has explicit
customer permission, a mandate, and an on-session recovery path for SCA.

The accepted detailed implementation contract is
[Hosted Stripe Checkout adapter architecture](stripe-checkout-adapter.md).
Booking migration v12 extends the existing opaque resume aggregate with a
closed offer-review/payment-pending stage and a nullable Booking-owned payment
hold reference. It also records distinct details-preparation and payment-start
public-protocol correlations: the immutable offer correlation remains bearer
provenance, the details correlation proves a payment-required intake was
prepared, and the later payment correlation is the collection-transition
completion/replay fence. The
offer-to-payment transition, schedule creation, ordinary
hold release, payment-hold takeover, durable provisioning enqueue, intake
binding, capability deadline, receipt, and audit commit atomically. This is the
only safe way to preserve the browser continuation across the point where the
ordinary offer resolver deliberately stops working. The Stripe adapter owns no
table in the first slice.

The original offer hold remains immutable quote/preparation provenance. A
payment-required intake releases that offer hold when a distinct payment hold
atomically takes over availability authority; it never repoints one foreign
key at two hold tables. No-payment reservations continue to confirm the
ordinary hold. Payment-required reservations retain the released offer-hold
reference for evidence and record a separate payment-hold authority, which is
the only hold that settlement may confirm. This additive distinction keeps
historical/no-payment records valid and makes late settlement incapable of
relabeling or resurrecting the short offer hold.

### Payment choice and delayed bank transfer

The review/details step may show only payment methods currently enabled by
installation policy and supported by the exact Booking payment schedule. A
selection is a domain input, not an untrusted provider switch: it is validated
server-side, committed to the payment-preparation command and immutable
schedule evidence, and changes the amount due now, applicable discount,
availability-hold policy, instructions, and next action. The summary shows the
whole-stay total, amount due now, later balance and due date, method-specific
expiry, and any full-payment discount before the guest commits.

Hosted/instant online collection retains the separate bounded payment hold and
provider reconciliation described above. Direct bank transfer is a distinct
provider-neutral/manual collection method. A site may configure, for example,
a two-day transfer payment hold, but the exact duration is installation policy
with an explicit minimum/maximum and capacity consequence; it is never a CSS
or form constant. Booking owns that hold and its expiry, Payments owns the
transfer obligation/attempt/settlement evidence, and an installation-owned
operator or bank-feed adapter records verified settlement. An expired transfer
hold releases availability by database time. A transfer received after expiry
opens reconciliation and never resurrects or confirms a stale booking
automatically.

Bank-transfer presentation is installation-owned audited configuration: an
enabled flag, supported currencies/markets, account holder, bank name, IBAN,
optional BIC/SWIFT, localized instructions, reference-generation policy,
payment window, and reminder/escalation policy. The admin surface validates
and versions this configuration and never treats editable prose or an IBAN as
payment evidence. The public flow snapshots the applicable safe presentation
and schedule policy; provider credentials, statement-import secrets, and
private reconciliation notes remain server-only. Disabling or changing bank
details does not rewrite already-issued immutable instructions without an
explicit migration/operator workflow.

Changing payment method before payment preparation produces a fresh guarded
calculation and payment schedule. After a provider attempt or transfer
obligation has been authorized, changing methods is an explicit cancellation/
replacement transition with replay, reconciliation, and availability fences;
it is not a mutable select box over a live attempt.

Stripe webhooks verify the signature over the unmodified raw body, persist and
deduplicate provider event IDs, acknowledge quickly, and process replay-safe
effects through durable work. Provider mutations use internal-operation-derived
idempotency keys; reconciliation is required for duplicates, reordering,
missed delivery, and late payment after a hold has expired. Stripe Connect,
Stripe-issued invoice authority, card-data handling, tax authority, and
off-session collection are not Phase 6 scope. Controller/counsel decisions on
payment terms, cancellation/refund rules, retention, invoices, tax, and the
customer-facing policy remain required before live mode.

An expected delayed-method `processing` observation is durable, normalized
inbox evidence only. Its narrow completion work mutates neither Payments nor
Booking and the webhook is acknowledged; the later Stripe asynchronous
success/failure event is the reconciliation authority. Processing is never
invented into a settlement, failure, or deliberately retried webhook.

Refund request, pending, success, and failure remain distinct states.

## 6. Calendar and channel architecture

Internal confirmed reservations and active holds are canonical. External
calendars contribute blocking constraints; they never authorize an instant
booking by themselves.

The channel port supports full sync, incremental sync, reconciliation,
subscription renewal where available, publish, health, and manual refresh.
Persist connection, direction, source provenance, cursor/token, subscription
expiry, last success, staleness, and error state.

Cross-domain availability uses two versioned Core ports. The channel domain
delivers one normalized, monotonically revised external constraint through
`availability.constraint-consumer@1`; Booking applies it idempotently without
ceding transaction authority. The channel domain reads a complete, bounded,
PII-free snapshot through `availability.publication-source@1`. Publication
keys are opaque, intervals use inclusive start/exclusive end civil dates, and
external provenance is retained only to suppress loops. No guest, reservation,
hold, payment, provider credential, or display text crosses either port.

Google Calendar uses a direct server-side OAuth authorization-code adapter;
it is not an intermediary for Airbnb. Store refresh and sync tokens only as
encrypted deployment-owned values. Prefer `calendar.events.owned` for a
calendar owned by the authorizing user and `calendar.events` for an existing
shared property calendar. Pair that event scope with
`calendar.calendarlist.readonly`: the event scopes do not authorize the
calendar-list read needed to prove the configured calendar's `owner` or
`writer` access role. The adapter does not enumerate calendars and rejects the
implicit `primary` alias; installation configuration supplies one exact
calendar ID. Add broader discovery only when a real configuration workflow
needs it.

### Calendar MCP tools and configured channels

`@carlinacms/module-calendar/server/mcp` exports
`registerCalendarMcpOperations(server, credential, definition, registry, options?)`.
The module's contribution registers the tools through its `mcpOperations`
hook, and a site's MCP application mounts every contribution's tools by
calling `siteComposition.registerMcpOperations` in the `domain` phase, as the
starter does. Call the registrar directly only where the module is not
composed, and never both, which registers each tool twice. An installation constraint
(`beforeInvoke`) goes in the contribution's `mcp` option. No credential
gains a scope automatically. The module contributes no REST routes.

Nine operations declare the staff and API audiences with the administrator
role. The queries `calendar.connection.list`, `calendar.connection.read`,
`calendar.channel.list`, `calendar.event.list`, and
`calendar.publication.list` need `calendar:read` and are automatic.
`calendar.connection.create`, `calendar.connection.update`, and
`calendar.connection.refresh` need `calendar:write` and are automatic
(`calendar:write` also satisfies `calendar:read`).
`calendar.connection.set-state` needs `calendar:write`, is human-confirmed,
and its MCP tool requires `operatorAttested: true`, because it changes
externally visible availability and revocation is permanent; the admin
screen's typed `revoke` confirmation stays the human equivalent in the
browser. `calendar.connection.refresh` queues a forced scheduler run inside
the operation, and `calendar.channel.list` lists the deployment-configured
channels, so the admin refresh action and the setup screen now invoke both
through the registry like every other Calendar action.

`calendar.connection.create` takes only the configured channel `code`. The
handler prepares and verifies that channel inside the operation and then
creates the connection, so an MCP caller can create a connection end to end
from a deployment-configured channel. The admin setup screen sends the same
code; prepared provider fields are never caller-supplied.

Google Calendar credentials are deployment-configured: an installation
supplies the stored credential in its own environment configuration, obtained
through its own out-of-band flow. The packages provide no browser OAuth route
for obtaining one, and the MCP tools do not add one.

The first strict synchronization profile accepts non-recurring, date-only
events. Timed events, recurrence masters, and recurrence exceptions fail the
whole run as unsupported instead of being guessed across timezone or DST
boundaries. Recurrence support is an explicit later adapter capability with
expanded-instance identity and exception tests, not a permissive parser tweak.

Google notifications contain no event payload, expire, may arrive before the
watch response, and are not guaranteed. Validate the opaque channel ID,
resource ID, and high-entropy channel-token commitment, acknowledge quickly,
then enqueue an API read; periodic reconciliation remains mandatory. Persist a
`nextSyncToken` only after every page succeeds, retain the same incremental
query shape, process deletions, and perform a new full sync after HTTP 410.
Renew a watch before expiry with a new channel before stopping the old one.
Use provider event ID, iCalendar UID, recurrence identity, sequence, and ETag
as distinct evidence; writes use deterministic IDs and conditional ETag
updates. Quota failures use bounded exponential backoff with jitter.

Synchronization executes under an installation-owned durable-work lease. The
adapter checkpoints that lease between provider pages and Calendar mutations;
an expired claim cannot commit a cursor or healthy state. If a process dies
after marking a connection `running`, the next exclusive durable claimant
records the interrupted attempt before beginning again. Provider IDs, iCal
UIDs, ETags, OAuth refresh tokens, sync tokens, watch resource IDs, and channel
tokens remain server-only; Calendar persists only encrypted envelopes or
purpose-separated commitments.

Airbnb's official iCalendar import is approximately three-hour, eventually
consistent synchronization. Export sanitized `.ics` events with stable UID,
incrementing SEQUENCE, DTSTAMP, `TRANSP:OPAQUE`, DATE-valued inclusive DTSTART
and exclusive DTEND, and no guest PII. Use CRLF, RFC line folding/escaping, and
a neutral summary. Use a long random revocable feed token; `CLASS:PRIVATE` is
not access control. Import conservatively because Airbnb documents neither
exact fields nor cancellation-tombstone behavior. Record source provenance to
prevent loops. A stale inbound feed may disable instant confirmation or
require operator review according to site policy. Chaining Airbnb through a
Google subscribed calendar is display-only at best: Google's refresh cadence
for external URL calendars is undocumented, so the extra hop is never an
availability guarantee.

The 0.7.7 iCalendar adapter defaults to `eventSelection: "all-events"`.
An installation may explicitly select `"airbnb-reservations"` in its feed
client configuration when it wants actual reservations without Airbnb's manual
or availability-window blocks. This profile recognizes the observed Airbnb
Hosting Calendar 1.0 export, validates reservation metadata internally, and
projects only the existing opaque availability DTO. Unknown active event shapes
reject the complete feed without releasing existing inventory. This is an
adapter compatibility profile, not an official Airbnb event-type API.
Changing selection forces a complete reconciliation before conditional requests
resume; a 304 response alone never releases prior blocks. Provider fields and
private feed/reservation URLs remain server-only.

## 7. Address assistance

Address assistance is optional. The provider port returns suggestions and a
validation result, but the customer-confirmed manual address is canonical.
Manual entry always works.

A Google Places adapter uses per-interaction session tokens, field masks,
billing, required attribution, and the applicable EEA Maps terms. Address
Validation is a separate optional capability for installations that actually
need deliverability or normalization; ordinary completion does not pretend to
prove either. A Geoapify adapter is a reasonable OSM-derived, EU-endpoint
alternative when its current DPA, subprocessors, plan, attribution, and
retention terms have been accepted. The public OSMF Nominatim service is not a
CarlinaCMS autocomplete backend: its usage policy prohibits client-side
autocomplete and generic platform provisioning. A deliberately self-hosted
Nominatim installation may implement the same port, but the substantial
PostgreSQL/PostGIS, import, update, capacity, and operations burden remains an
installation decision.

The server adapter accepts a bounded query, locale, country restriction, and
opaque interaction reference and returns only bounded display text plus an
opaque suggestion reference. Resolution projects the provider result into the
canonical CarlinaCMS address fields; raw provider payloads, response headers,
ranking metadata, and user/network identifiers do not cross the port. The
browser uses the WAI-ARIA combobox interaction pattern, aborts stale requests,
debounces input, preserves native address autocomplete tokens, permits an
arbitrary manual value, and does not query a provider before the installation's
privacy policy permits it. A proxy is purpose-bound, authenticated/rate-limited
and country/range constrained; it never becomes an arbitrary geocoding relay.

Do not persist restricted provider result fields beyond their permitted cache
period; replace them with the end-user-confirmed address. Provider outage,
quota exhaustion, rejection, or disabled consent never prevents legitimate
manual entry.

### Abuse-resistant public interaction

Anti-automation is layered and provider-neutral. Same-origin and Fetch
Metadata checks, CSRF, bounded bodies, a shared durable rate limiter, strict
field/domain validation, atomic idempotency, redacted audit, and durable
handoff remain mandatory whether or not a challenge provider is configured.
A honeypot is an additional cheap signal, never evidence of humanity and never
a replacement for those controls. Its policy-owned reserved field is rendered
outside the accessible interaction, excluded from autocomplete and tab order,
strictly required to be present and empty, stripped before domain parsing, and
excluded with challenge tokens from the durable payload fingerprint. It must
not be persisted into Booking, CRM, logs, analytics, or replay bodies. Avoid a
strict minimum completion time: paste, autofill, keyboard expertise, and
assistive technology can all be legitimately fast.

The Core public-protocol contract owns one optional challenge-token transport
field and a server-only verification port. The installation chooses policy and
provider; Booking and Consent receive neither raw token nor provider result.
For a new idempotency claim the universal guard verifies the challenge before
domain invocation. A completed replay returns its stored safe response without
requiring a fresh challenge. Provider tokens and honeypot fields never alter
domain idempotency. Invalid, expired, duplicate, or missing required proof
fails closed; a verifier outage/timeout releases and fences the claim as a
transient retry and preserves the guest's editable form. No public state-
changing route silently fails open.

Self-hosted ALTCHA is the privacy-first reference adapter: bundle and serve the
widget locally, verify signed proof-of-work locally, and store a durable
single-use challenge commitment because cryptographic solution verification
alone does not prevent replay. Cloudflare Turnstile Managed is the low-
operations hosted adapter when its data processing is acceptable; Siteverify
tokens are short-lived and single-use and server-side verification is
mandatory. hCaptcha remains an optional hosted adapter. reCAPTCHA is legacy/
compatibility rather than the greenfield default. mCaptcha's operational and
accessibility burden and Anubis's page-proxy purpose make neither a default
form adapter.

Challenge UX starts silent. Installations may require proof for a high-value
booking command or escalate only suspicious/repeated attempts, but risk policy
cannot weaken a module's declared minimum. Interactive puzzle escalation is a
last resort. Because the practical browser widgets require JavaScript, every
site that makes challenge proof mandatory also declares a no-JavaScript
alternative such as an email-link or bounded manual-review path; email
verification confirms contact reachability and is not the sole anti-bot
control.

## 8. Communications

Localized templates are versioned content with typed variables and a rendered
snapshot stored against each dispatch. Email delivery uses a durable outbox,
idempotent worker, retry/dead-letter state, and provider message reference.

Reservation commitment and message delivery are distinct facts. The public
request atomically commits Booking state, its durable handoff proof, the exact
recipient-bound communication snapshots, and their shared-outbox jobs. It
does not send mail synchronously and does not claim that an email was
delivered. Provider submission begins only after that database transaction
commits. Queue payloads contain only a versioned dispatch reference; rendered
content and recipients remain in Booking-owned, explicitly retained/redacted
private rows and never enter generic audit text. Provider failure, retry, or
dead letter therefore cannot roll back or falsify the reservation state.

The six implemented Booking topics have plain-text and HTML alternatives in
Polish, English and German. Built-in template version 2 declares
`bodyFormat: text-html-v1`; text remains mandatory. HTML is derived from the
same subject/text snapshot, with escaped values, inline system-font styling,
semantic details tables and no remote assets or tracking. The SMTP adapter
assembles `multipart/alternative` with text first and HTML second and disables
file/URL content access. This is transactional copy, without marketing or
unsubscribe controls.

Version 1 sources, normalized shapes and hashes remain immutable. Delivery
resolves the saved template version rather than the latest default. Existing
rows retain subject, text, template version/hash and rendered hash; no HTML
column or additional retained personal-data copy is needed. The worker
reconstructs version 2 HTML from those exact values and verifies a rendered
hash that includes the HTML bytes before creating a send attempt. The
`text-html-v1` presentation is immutable: any later layout change requires a
new format/template version, preserving delivery of older queued snapshots.
Golden fixtures pin all 18 version 1 and version 2 representations. Browser
previews and captured MIME are separate evidence from testing Outlook, a webmail
client or any other recipient client.

The outbox claim is also the in-flight privacy fence. A Booking restriction or
anonymization operation locks the associated work record and cannot complete
while that record remains in `processing`; an expired lease must first be
resolved by the worker/reconciliation path rather than guessed safe by the
privacy path. Delivery and CRM repair do not
hold a database transaction open across a provider call: the worker verifies
the lease and Booking snapshot in a short transaction, actively renews that
lease while submitting with the stable Message-ID, persists provider
acceptance, then records the idempotent
metadata-only CRM interaction before completing the job. A retry of an
accepted dispatch repairs CRM state and never resubmits mail. Restriction or
anonymization terminalizes/redacts non-processing work; restricted or
anonymized dispatches are never submitted or copied to CRM.

The installation owns process composition. Generated Booking profiles expose
one separately supervised communication worker that registers the Booking
handler and metadata-only CRM provider against the shared durable-work runner.
It uses a per-process worker identity, reconciles leases at startup and clean
shutdown, processes jobs sequentially, responds to abort without waiting out
the polling interval, and surfaces fatal errors to the supervisor. Health
probes validate configuration, schema, and bounded queue/dispatch state; queue
timestamps can warn about stale work but are not evidence that a worker is
alive. Adding another durable topic requires extending the installation's
handler registry or deliberately filtering claim scope—an unhandled claimed
topic is a deployment error, not an invitation to improvise.

SMTP acceptance is not an exactly-once transport guarantee or proof of inbox
delivery. Booking v18 persists a `sending` attempt before calling SMTP. Explicit
SMTP 4xx rejection may return the dispatch to `queued`; explicit 5xx rejection
becomes `failed`. Network errors, malformed receipts, and recovery of a `sending`
attempt become `uncertain` and stop automatic submission. The operator must
check provider evidence before arranging another message. A stable RFC Message-ID
is a correlation identifier, not a promise that a relay deduplicates submissions.
Once Booking persists acceptance, retries repair CRM only and never resubmit.
Bounded admin/MCP status exposes these states and dead jobs without recipients,
bodies or provider errors. Post-acceptance bounces remain an installation-owned
provider-report/notification concern; Booking does not label SMTP acceptance
as provider delivery. A public authenticated event endpoint would be needed for
automatic provider delivery/bounce ingestion.

Cancellation completion commits localized guest and internal notices in the
same transaction as financial completion evidence, cancellation audit and
inventory release. A completed replay does not create another notice pair.
Notice copy confirms cancellation without promising an unverified refund.

Templates include quote, reservation request, payment required/succeeded/
failed, confirmation, cancellation, balance reminder, arrival instructions,
and guest-access invitation. Operational values such as key-safe codes are
resolved at send/view time under an explicit policy; changing a code does not
require rewriting old generic template content.

### Installation-owned confirmation presentation

Booking 0.7.3 projects optional `BookingPublicCommercialTerms` through its
browser-safe `public` export. The closed DTO contains accepted price, deposit,
confirmation payment, balance timing and cancellation rules; it contains no
policy identities/hashes, guest details or provider values. It is display data,
never payment or confirmation authority. The derivation validates the saved
quote and uses the unchanged payment-schedule arithmetic. Legacy v1 quotes have
no breakdown. A historical full-payment quote with an incompatible unused
deposit rule omits only this optional display; incompatible deposit-mode money
still fails closed.

Installations may supply `communicationPresentation` to the Booking and payment
repositories. The synchronous factory receives only topic, recipient kind, locale
and accepted commercial terms, and returns a validated versioned template plus
additional declared variables, or `undefined` for the existing catalogue.
It cannot replace base guest/stay variables. This hook is trusted server code,
not a stored setting, and affects only newly planned confirmations.

Every confirmation delivery worker must also receive the installation's
`templateResolver`. It resolves the exact persisted ID, version, locale, topic,
recipient kind and source hash before send intent; missing or altered sources
fail before SMTP. Keep all template versions needed by queued messages.
Default templates and historical subject/text/rendered hashes remain unchanged.
No new database migration or cross-module capability is required. Scheduled
notices and cancellation planning retain their existing contracts.

### Payment follow-ups

Pre-confirmation payment follow-ups are not reservation confirmations with a
different subject line. They are schedule-bound private effects and must not
weaken the existing confirmation dispatch identity, uniqueness, foreign-key,
privacy, or delivery contract. The first bounded implementation therefore
uses a separate Booking-owned payment-communication dispatch record linked to
the exact payment schedule, payment hold, intake, party and durable outbox job.
It reuses the same validated template/rendering contract, stable Message-ID,
lease-renewed mail delivery, provider-acceptance receipt, metadata-only CRM
timeline repair, retention and privacy redaction behavior.

The first policy deliberately schedules only two single-shot effects:

- one localized guest reminder before the immutable payment deadline; and
- one internal overdue/reconciliation escalation after that deadline plus a
  configured grace period.

The installation owns an append-only reminder/escalation policy with an
identity, version and hash. Its lead/grace timings and selected templates are
snapshotted into each dispatch when the first required bank-transfer
obligation becomes durably bound. This is the earliest transaction that owns
both the immutable schedule and the provider obligation identity from which
the guest-visible transfer reference is derived. The payment page, reminder
and reconciliation view must use that one deterministic reference; changing
configuration cannot move or rewrite existing jobs. The durable job's
`availableAt` is the exact scheduled time and its retention deadline must be
strictly later. Generic durable work supplies delayed admission and bounded
retry only. It is not the business ledger, recurrence engine or cancellation
authority.

On-time settlement that confirms the reservation suppresses any unclaimed
guest reminder and internal overdue escalation in the same Booking
transaction. A provider call already protected by an active durable-work lease
remains an in-flight effect and must finish or lose its lease before settlement
can safely terminalize it; the system does not pretend that accepted email can
be recalled.
Payment-hold expiry suppresses the guest reminder but retains the internal
escalation, because an expired schedule or a later transfer needs operator
visibility. Privacy restriction/anonymization retains the existing in-flight
lease fence and suppresses or redacts both effects. A worker may send only a
still-active dispatch snapshot; it never recomputes recipient, text, amount,
deadline, reference or policy from current mutable configuration.

The first slice is email-only and non-recurring. SMS, multiple reminder
cadences, snooze/reschedule, editable in-flight jobs, marketing content and
automatic collection are explicit later phases. German joins Polish and
English as a closed Booking communication locale before an installation enables the
guest reminder.

## 9. Future guest portal

Guest access extends CarlinaCMS with external identity and authorized content
projection. It does not create open self-registration by default.

- Invitations contain a cryptographically random, short-lived, single-use
  token. Store only its hash.
- Redemption is rate-limited and audited. One database transaction
  conditionally consumes the matching hash only when it is unredeemed and
  unexpired, creates the narrowly scoped session/grant, regenerates the
  session identifier, and then redirects to a clean URL. Concurrent
  redemption yields exactly one success.
- Guest cookies are `Secure`, `HttpOnly`, and appropriately `SameSite`; tokens
  are never stored in browser storage.
- Grants are reservation/resource/audience scoped, time-bounded, revocable,
  and versioned. A forwarded link must not reveal another reservation.
- Protected pages and responses are omitted from sitemap/feed/search, emit
  noindex/noarchive, use `Cache-Control: no-store`, and apply a restrictive
  referrer policy.
- Localized guides and manuals may reuse ordinary CMS content identities and
  media derivatives, but protected downloads require an authorized delivery
  route. Public `/media/<id>` URLs are not access control.
- Door, Wi-Fi, alarm, or key-safe codes are separate encrypted secret records
  with reveal windows, resource-level authorization, access audit, rotation,
  and revocation. They are not ordinary rich text, SEO data, or email metadata.

## 10. Editing and administration

These are domain modules, not page-builder blocks. Their administration uses
purpose-built views while preserving common CarlinaCMS interaction and
operation contracts.

- CRM: searchable parties, duplicates/merge, timeline, retention and data-
  subject actions.
- Booking: calendar, rule editor, quote breakdown, reservation timeline,
  conflicts, communications, payments, and invoices.
- Public booking: accessible localized form, deterministic quote explanation,
  manual address fallback, terms/privacy evidence, recoverable errors, and a
  clear provisional-versus-confirmed state.
- Frontend editing remains appropriate for descriptive copy, photos, legal
  documents, email templates, and public labels. Inventory, money, identity,
  availability, and secrets use domain administration rather than inline page
  editing.

The visual booking component may be custom, but its editable copy/media still
declares stable localization, media, SEO, validation, and agent contracts.

### CRM through MCP

Every operation on the CRM admin screen is also available as an MCP tool to
an administrator credential, under the scopes its policy declares. The module
contributes no REST routes. The CRM contribution registers the tools, and the
site's MCP application mounts every contribution's tools from its
`registerModuleOperations` hook, as the starter does:

```ts
registerModuleOperations(server, credential, definition, registry, phase) {
  if (phase === 'domain') {
    siteComposition.registerMcpOperations(server, credential, definition, registry);
  }
}
```

Where CRM is not composed, call `registerCrmMcpOperations` from
`@carlinacms/module-crm/server/mcp` there instead, never both. An installation
constraint (`beforeInvoke`) goes in `crmContribution({ mcp: { beforeInvoke } })`.

- `crm:read` covers the five queries: party list and read, candidate search,
  interaction list, and association read.
- `crm:write` covers the ordinary commands: party create and update,
  interaction create, tag and relationship replacement, and merge preparation.
  Commands take an `idempotencyKey` (8 to 120 letters, digits, dots,
  underscores, colons or hyphens); the registrar removes it from the tool
  input and the handlers pass it to the service request ids the admin form
  supplies directly. Locked commands also take `lockVersion`.
- `crm.party.merge.apply` additionally needs `crm:privacy` and is the only
  attested tool: its schema requires `operatorAttested: true`, stating that
  the person the agent acts for authorised this exact irreversible merge.
  The admin screen keeps its own typed acknowledgement as the equivalent
  confirmation there.
- The association-recovery confirmation on the admin screen guards only the
  browser's bounded recovery drafts, which can lose submitted values. MCP
  input is structured, so no equivalent confirmation is needed.
- The privacy service (export, restrict, rectify, anonymize) is not an
  operation and stays out of MCP: the module registers it as a retention
  participant through its contribution, and no admin screen or route exposes
  it directly.

## 11. SSR, SEO, media, localization, and security

- The operation context uses discriminated principals for `staff`, `api`,
  `public-protocol`, and `guest`. Audience policy is default-deny. Existing
  editor/admin roles cannot stand in for a guest or anonymous booking actor.
- Public booking and consent protocols declare origin/CSRF behavior, abuse and
  rate limits, request idempotency, allowed fields, and bounded error output.
  A public preference route requires persistent atomic replay/idempotency and
  abuse-limiting ports; it may not ship on a test-only in-memory substitute.
  A native no-JavaScript form declares its reserved CSRF/idempotency envelope
  in the operation policy. The shared guard strictly extracts and removes that
  envelope from one bounded URL-encoded body, validates CSRF through the
  installation port, and hashes only the untouched ordered domain-field bytes;
  a route may not pre-parse the form or pass a caller-selected trust assertion.
  The raw-body budget must cover worst-case percent encoding of every accepted
  UTF-8 field plus the transport envelope. Guard-originated throttling retains
  HTTP 429 and its bounded `Retry-After`; dependency unavailability uses 503.
  Guest operations require a current entitlement on every read and write.
  API/MCP remains staff/client-only unless an operation explicitly and safely
  declares another exposure.
- Public quote structure and descriptive content are server-rendered; private
  CRM/payment/guest data is never serialized into anonymous `__data.json`.
- Before issuing Booking CSRF state or rendering legal acknowledgements, GET
  resolves and validates every exact configured published legal-document tuple.
  Submission revalidates the same tuples to close publication/retirement races.
- Booking forms and confirmation pages do not create indexable thin/duplicate
  pages. Guest and payment-return routes are noindex and excluded from sitemap.
- Media uses immutable IDs and only recorded derivatives. Restricted media
  adds authorization before delivery without duplicating derivative logic.
- Customer locale is shared operational data. Legal documents, templates,
  public labels, guides, and accessibility text are localized with stable
  paths and central translation state.
- PII operations receive dedicated scopes (`crm:*`, `booking:*`,
  `payments:*`, `invoicing:*`, `guest:*`) and least-privilege role policy.
- CRM and Consent protocols use purpose-separated subject, CSRF, idempotency,
  and general protection keys. Public cookies are `__Host-`, `Secure`,
  `HttpOnly`, and `SameSite=Lax` over HTTPS; only explicit loopback HTTP
  development may use the non-`__Host-` form. CSRF accepts a bounded active and
  verification key ring. Consent subject tokens use a strict active-plus-legacy
  key ring of at most four keys. Routes derive active-first exact `(hash, key
  ID)` candidates server-side; repositories resolve them in one query and fail
  closed on ambiguity. Successful preference writes and compatible replays
  reprotect a legacy subject to the active key atomically. A retiring key stays
  available for at least the 180-day cookie lifetime plus deployment skew.
- Consent legal-document administration is private and UI-only. Installation
  code supplies the legal-prose sanitizer; the module stores and hashes the
  resulting canonical snapshot, requires complete active-locale publication,
  freezes published versions, and writes redacted audit in the same
  transaction. Purpose/legal-basis/provider activation remains controller-
  owned rather than an administrator toggle.
- Export, merge, anonymize, refund, invoice, send-access, and secret operations
  require explicit audit and may require human confirmation.
- Data-subject export and retention work spans CRM, Booking, Consent,
  communications, payments, invoices, integration inbox/outbox, audit, and
  provider evidence. A cross-domain report proves completion or names the
  legal hold that prevents it.
- Secrets live in deployment secret management; logs and metrics contain
  opaque IDs. Backups, restore drills, retention, and key rotation are launch
  requirements.

## 12. Evidence and external constraints

The baseline below was last revalidated on 2026-08-30. “Owner” names the live-gate
revalidation responsibility, not legal authorship.

| Area | Baseline claim | Primary source | Live-gate owner |
| --- | --- | --- | --- |
| Stripe API | Pin API/SDK/webhook versions together; the 2026-12-22 revalidation found API `2026-12-16.endive` and `stripe-node` `23.4.0` | [API versioning](https://docs.stripe.com/api/versioning?lang=node), [stripe-node 23.4.0](https://github.com/stripe/stripe-node/releases/tag/v23.4.0) | payments integrator |
| Stripe Checkout | A Session expires 30 minutes–24 hours after creation (24 hours by default); its expiry is not the Booking availability authority | [create a Checkout Session](https://docs.stripe.com/api/checkout/sessions/create?lang=node), [Checkout lifecycle](https://docs.stripe.com/payments/checkout/how-checkout-works?payment-ui=stripe-hosted) | payments integrator |
| Stripe fulfillment | Verified webhook/provider state, not the return page, authorizes payment success; delayed methods require `async_payment_succeeded`, and handlers must tolerate duplicate and unordered events | [Checkout fulfillment](https://docs.stripe.com/checkout/fulfillment?payment-ui=stripe-hosted), [webhooks](https://docs.stripe.com/webhooks?lang=node) | payments integrator |
| Stripe safety | Raw-body signature verification, idempotent mutations, no card data in CarlinaCMS | [webhooks](https://docs.stripe.com/webhooks), [idempotent requests](https://docs.stripe.com/api/idempotent_requests), [PCI guidance](https://stripe.com/guides/pci-compliance) | security reviewer |
| Google Calendar | Server OAuth needs offline access; scopes remain narrow; incremental tokens require stable query parameters and HTTP 410 full resync; push channels expire, carry no event payload, and require periodic reconciliation | [web-server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server), [authorization scopes](https://developers.google.com/workspace/calendar/api/auth), [push notifications](https://developers.google.com/workspace/calendar/api/guides/push), [incremental sync](https://developers.google.com/workspace/calendar/api/guides/sync), [events resource](https://developers.google.com/workspace/calendar/api/v3/reference/events) | calendar integrator |
| Airbnb/iCalendar | Airbnb imports `.ics` approximately every three hours; it is not transactional inventory | [Airbnb calendar synchronization](https://www.airbnb.com/help/article/99) | installation operator |
| iCalendar | Persistent UID, DTSTAMP, SEQUENCE, inclusive DTSTART, exclusive DTEND, CRLF/folding/escaping, recurrence, cancellation, timezone, and privacy rules | [RFC 5545](https://www.rfc-editor.org/rfc/rfc5545), [RFC 5546](https://www.rfc-editor.org/rfc/rfc5546), [RFC 7986](https://www.rfc-editor.org/rfc/rfc7986) | calendar integrator |
| ING Księgowość | Public docs verify invoice creation and PDF download; correction/cancellation/status are not publicly documented | [ING OpenAPI](https://www.ingksiegowosc.pl/uslugi-dodatkowe/integracje-e-commerce/api) | invoicing integrator/accountant |
| Google address data | Billing, attribution, field/session discipline, EEA terms, and cache limits apply; manual input stays canonical | [Address Validation policies](https://developers.google.com/maps/documentation/address-validation/policies), [Places session tokens](https://developers.google.com/maps/documentation/places/web-service/place-session-tokens), [EEA Maps terms](https://cloud.google.com/terms/maps-platform/eea) | privacy reviewer |
| GDPR/legal basis | Data minimization, purpose limitation, privacy by default, and data-subject workflows apply | [GDPR](https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=celex:32016R0679), [EDPB principles](https://www.edpb.europa.eu/topics/key-gdpr-concepts/basic-principles_en) | controller/counsel |
| Consent/cookies/marketing | Optional consent is specific, informed, affirmative, granular, and as easy to withdraw as to give; contract acknowledgement, privacy information, electronic marketing, and terminal storage/access are separate decisions. Polish PKE Articles 398–400 apply in addition to GDPR | [EDPB consent guideline 05/2020](https://www.edpb.europa.eu/documents/guideline/guidelines-052020-on-consent-under-regulation-2016679_en), [Polish PKE](https://eli.gov.pl/eli/DU/2024/1221/ogl), [UODO cookie guidance](https://bip.uodo.gov.pl/pl/file/5869) | controller/counsel |
| Consent accessibility | Reject and accept controls receive equal clarity; no preselection, shaming, repeated nagging, hidden withdrawal, or colour-only state. Booking/e-commerce consent surfaces require keyboard, focus, screen-reader, contrast, and understandable-label acceptance | [European Accessibility Act](https://eur-lex.europa.eu/eli/dir/2019/0882), [Polish accessibility act](https://eli.gov.pl/eli/DU/2024/731/ogl), [EDPB deceptive-design guidance](https://www.edpb.europa.eu/documents/guideline/guidelines-032022-on-deceptive-design-patterns-in-social-media-platform_en) | accessibility and privacy reviewers |
| Guest tokens/sessions | Tokens are random, hashed, expiring and single use; redemption creates a regenerated secure server session | [OWASP Forgot Password](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html), [Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) | security reviewer |

Provider behavior, law, and commercial terms are release-gate facts, not
timeless code comments. Reverify the applicable source, record the result, and
obtain qualified Polish/EU advice before live processing.
