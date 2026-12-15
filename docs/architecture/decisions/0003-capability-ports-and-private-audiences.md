# ADR 0003: Capability ports and private audiences

Status: accepted

Date: 2026-08-21

## Context

CarlinaCMS modules are independently installable and preserve the dependency
direction `site -> modules -> engine`. A booking capability needs customer
records, legal receipts, notifications, payments, invoicing, and calendar
channels, but importing one optional module from another would turn a useful
composition into a dependency knot.

The platform also has staff authentication and anonymous public projection,
but it does not yet have an external-customer identity or an authorized
content projection. An unguessable URL is not authorization, and the existing
Documentation `audiences` metadata is not an access-control mechanism.

## Decision

1. Optional modules remain package-independent. They may declare logical
   runtime requirements, but they do not import another optional module.
2. Cross-domain collaboration uses narrow typed capability ports. The
   installation composition root selects providers, wires adapters, and fails
   readiness when a required capability is absent or incompatible.
3. Provider integrations are adapters. Stripe, ING Księgowość, Google
   Calendar, iCalendar, SMTP, and address assistance do not become the source
   of truth for CRM, booking, legal, or payment state.
4. Private and guest-visible records use explicit authorized projections.
   Anonymous projection, staff/editor projection, and external-audience
   projection are separate contracts.
5. External guest identity is separate from CarlinaCMS staff identity. A
   tokenized invitation may establish a narrowly scoped server session, but a
   bearer token in a URL is not the durable session credential.
6. Integration effects pass through durable inbox/outbox or job records with
   idempotency, retry, reconciliation, audit, and health state. Webhooks and
   calendar notifications are signals, not an implicit transaction log.
7. Operation execution uses a discriminated principal and an explicit
   audience policy. Staff, API clients, public protocols, and guest sessions
   are default-deny across audience boundaries; a guest is never represented
   as an editor actor. UI, REST, OpenAPI, and MCP exposure is deliberate per
   operation rather than implied by registration. High-impact operations may
   be explicitly human-confirmed or human-only.
8. Retention, legal hold, export, and anonymization are cross-domain
   capabilities. A module cannot call a CRM record anonymized while another
   active module retains unnecessary direct identifiers under the same data-
   subject relationship.

Required legal-document evidence uses a neutral receipt capability rather
than a Consent-package import. A receipt binds caller-stable subject, party,
receipt, request, and workflow-correlation identities to one provider-resolved
document code/version/locale/content-hash snapshot. Idempotent replay must
match that complete tuple and remain possible after the document is retired.
Acknowledgement or presentation evidence is never optional-purpose consent,
and the port exposes neither legal prose nor provider storage identities.

The resulting dependency shape is:

```text
installation
  -> reusable domain modules
  -> optional provider integrations
  -> CarlinaCMS engine

domain module A --typed port wired by installation--> domain module B
```

## Consequences

- CRM can be installed without Booking; Booking can require CRM in supported
  profiles without importing the CRM package.
- A concrete provider can be replaced without rewriting booking rules or
  historical records.
- The installation owns credentials, provider policy, route presentation,
  deployment workers, and legal copy.
- Capability identifiers and versions become compatibility-sensitive public
  contracts and require tests and release notes.
- Cross-domain workflows are idempotent compositions of domain transactions,
  not an implicit distributed SQL transaction. A failed later step may leave
  truthful CRM or legal evidence for retention to govern.
- Guest pages, downloads, and media need authorization-aware delivery,
  `no-store` caching, noindex behavior, and entitlement tests. Public media
  routes cannot be reused for restricted manuals or access codes.
- Site composition is intentionally explicit. A little wiring is preferable
  to hidden module coupling and a future ball of mud wearing a tasteful hat.

## Rejected alternatives

### Allow optional modules to import each other

This creates transitive install order, migration, release, and compatibility
coupling and makes independent reuse progressively less credible.

### Put provider SDKs inside Booking

This makes provider state authoritative by accident, complicates tests, and
prevents another module from reusing payments, invoicing, or notifications.

### Treat tokenized links as secret public pages

URLs leak through history, logs, referrers, screenshots, and forwarded mail.
They are suitable for short-lived redemption, not indefinite authorization.

## Addendum: capability contributions

Status: accepted

Date: 2026-12-06, accepted 2026-12-09

### Context

Composition code belongs in the package that owns the behaviour. Today every
creation profile writes its composition into the site: seven composition files
of 3,139 lines, configuration readers that parse each module's environment,
provider registrations, and 457 lines of forwarding objects in the full
profile that keep imports free of SQL and secrets. A package upgrade cannot
reach that code. An operating installation's composition differs from the template in thirteen
places, mostly options the template did not offer.

### Decision

1. A private module or provider integration exports a contribution factory
   from `<package>/server/contribution`, for example `crmContribution(options)`.
   A contribution has an id and the registry module it serves, the ports it
   provides, the collection entries it adds and the capabilities it requires.
   It reads its configuration in `configure`, a pure function of the
   environment, and builds its services and port values in `bind`, from that
   configuration, the installation database and its required ports. It may add
   operation registrations, application runtimes, administration screens and
   workers. The registry contributions of a `CmsModule` stay browser-safe
   declarations; a contribution here is their server-side counterpart.
2. The installation's composition root lists contributions and passes options:
   `composeSite({ registry, database, contributions })` from
   `@carlinacms/sveltekit/server/composition`. The installation still decides
   what is bound: a contribution exists only if the site lists it, and its
   options carry the installation's policy and its code for unusual behaviour.
   Secrets stay in the environment under the variable names each package
   documents.
3. The engine checks the composition when the site imports it: duplicate
   contribution ids, two providers of a single port, a required port that no
   listed contribution provides, a contract version mismatch, and a
   contribution whose module is missing from the site's registry. Each error
   names the capability and the contribution that needs it. These are code
   errors, so they fail the build instead of readiness.
4. Configuration is read for every listed contribution together, the first
   time any contribution binds, and readiness reads it as well. Each
   contribution claims its key material under named domains, and the engine
   refuses a key that appears in two domains. This replaces the cross-module
   checks the site's readers made by reading each other's environment. An
   error names the two domains, never the key.
5. Binding is demand-driven. Importing the composition reads neither the
   environment nor the database. The first call through a port, a service, an
   operation, a screen or a worker binds the contribution that owns it, and
   through its ports the contributions it uses. List order never matters, and
   the port cycle that exists today (Booking uses Payments' obligation
   provisioning, Payments uses Booking's settlement consumer) needs no
   restructuring. A bind that calls through a port of a contribution that is
   still binding fails with an error naming both. Ports and services cross
   contributions as forwarders the engine creates, so neither packages nor
   sites write forwarding objects.
6. A port with many providers is a collection: data-subject retention
   participants and payment provider adapters. A collection is declared like a
   capability; its entries are gathered from every listed contribution, in list
   order, which decides output order only. Its consumer receives the entries
   when it binds. The engine's retention coordinator receives the participants,
   and Payments sends attempt resolution and refund execution to the adapter
   registered for the payment's provider key instead of the site writing that
   switch.
7. Unusual business behaviour stays in the installation and plugs in two ways.
   A package contribution offers named, typed options for what installations
   have needed to change, such as a decorator for Booking's repository,
   Booking's communication presentation and payment communication policy, and
   Stripe's payment methods and online-payment switch. A site-local
   contribution provides ports, collection entries, operations, runtimes,
   screens and workers exactly as a package does, and may use another
   contribution's services through its handle. A package contribution reaches
   another package only through declared ports, so decision 1 and the
   dependency direction `site -> modules -> engine` are unchanged.
8. A site keeps the contribution list and its options, its policy (purposes,
   resources, legal documents, presentation), its browser-safe registry, its
   schema re-exports for Drizzle, its worker entry points and its route files.
   Public route protocol stays in route files for now; a later release moves
   it into the packages that own it.

### Consequences

- A package upgrade changes the composition of every installation that lists
  the contribution, without a regenerated file.
- Contribution ids, option names, collection ids and service handles become
  compatibility-sensitive public contracts, tested and released like
  capabilities.
- Wiring stays explicit: an explicit list with explicit options replaces
  explicit factory calls, and a site that needs different wiring writes its
  own contribution.
- A configuration error still stops every contribution, as the single
  composition function does today, but services bind independently.
- Because readiness reads every contribution's configuration, one missing or
  invalid setting makes the whole site report not ready, even for a
  contribution nothing has used yet: a Calendar site with no channel still
  needs its key ring. A load balancer that probes readiness then takes the
  public site out of service. This is deliberate: a deployment finds a missing
  setting before a visitor's request does.
- Profiles shrink to a contribution list, policy and routes, which is the
  shape the recipes need.

### Rejected alternatives

- **Generate the composition from a manifest and verify it with `doctor`.**
  Upgrades would still need a regeneration step, and customizations in an
  installation would break the generator or be lost to it.
- **Discover installed packages at runtime.** The installation must decide
  what is bound, and a runtime plugin loader is outside the plan.
- **Bind eagerly in list order.** Imports would need the environment and the
  database, which static builds and tests do not have, and today's port cycle
  would have to be broken up first.
- **A general override hook on every package object.** Named options keep the
  supported surface reviewable. A site that needs more writes its own
  contribution.
