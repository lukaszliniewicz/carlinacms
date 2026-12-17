# CarlinaCMS architecture

Status: current implementation
Last reviewed: 2026-10-12; status statements corrected 2026-11-14

CarlinaCMS is a code-first website foundation for distinct, branded
installations. It provides reusable editing, localization, SEO, media,
authentication, persistence, and agent operations without trying to make
every public design or business rule configurable from the browser.

The public API is in incubation. Compatibility uses exact immutable release
trains, reviewed upgrades and downstream verification. Source, local packed
artifacts, published versions and deployed installations are separate states.
Start with [the customization guide](../implementation-authoring.md) for
supported extension points.

## System shape

```mermaid
flowchart LR
  P["CarlinaCMS platform repository"] --> V["Public npm registry (@carlinacms)"]
  V --> S["Installation repositories"]
  P --> R["Core-only reference site"]
  P --> T["Generated clean starter"]

  subgraph Site["One installation"]
    B["Brand, routes, styles, policy"]
    M["Selected modules"]
    E["Engine packages"]
    B --> M
    M --> E
    B --> E
  end
```

There are no nested repositories, copied engine directories, or Git
submodules. The platform and every implementation have independent source
history, lockfiles, migrations, CI, and deployment. Implementations receive
platform changes only through exact, immutable `@carlinacms/*` package
updates.

The dependency direction is always:

```text
site -> modules -> engine
```

Engine packages cannot import an optional module, the domain contracts or an
installation. A reusable module depends only on declared engine packages,
`@carlinacms/domain-contracts` and its own source;
applications compose multiple modules instead of coupling them to each other.
A site module may declare logical registry dependencies on the selected
modules it adapts. Cross-package consumers use declared package exports, never
`packages/**/src` paths.

Cross-module private behavior uses versioned capability ports. The engine owns
the port mechanism and the data-subject retention contract; the CRM, Booking,
Payments and Calendar identifiers, DTOs, errors, and readiness descriptors
belong to `@carlinacms/domain-contracts`, which depends only on core.
The installation is the only composition root allowed to import both concrete
modules and bind their server providers. Anonymous, staff/API, public-protocol,
and external-guest operations are separate default-deny audiences; guest
metadata or an unguessable URL is not authorization. See
[ADR 0003](decisions/0003-capability-ports-and-private-audiences.md).

The CLI may materialize one optional creation-time profile with
`create --with crm`/`--with=crm` or
`create --with crm-consent`/`--with=crm-consent`. This is explicit installation
scaffolding, not a runtime plugin manager: it writes the selected dependencies,
the contribution list in `src/lib/site/server/selected-contributions.ts`, the
screen component map in `src/lib/site/selected-admin-screens.ts`, the registry
and runtime selection, schema/adoption metadata, environment placeholders and
the profile's public route files. Administration screens mount through the
engine's `admin/[...path]` route; the packages own their wiring and
configuration. The ordinary starter and reference profile remain CRM-free. The
CRM-only overlay owns a private party directory and administration surface
only; it contributes no public, REST/OpenAPI/MCP, SEO, or frontend-editing
projection.

The current deliberate profile set also includes `crm-booking`,
`crm-consent-booking`, `crm-consent-booking-payments`,
`crm-consent-booking-payments-stripe-checkout`, and its inherited
`crm-consent-booking-payments-stripe-checkout-calendar` profile. Provider-neutral profiles do
not gain provider routes merely by adopting the current Booking schema. The
Stripe profile adds installation-owned guarded browser/return/webhook adapters
around the versioned Payments collection capability while Booking, Payments,
CRM, and Consent retain their separate authority.

The deliberate `crm-consent` profile is the first supported two-module
composition. It joins one Drizzle schema/database, both site-history chains,
CRM directory/identity providers, the Consent evidence runtime and dependent
retention participant, and the CRM finalizer/coordinator. It lists the
retention, Consent and CRM contributions in that order in
`selected-contributions.ts`, with CRM last as the identity finalizer. It also
materializes an installation-owned, noindex, server-rendered/no-JavaScript
privacy-settings route and guarded POST endpoint plus an exact versioned
legal-document route.
The document route serves only enabled, published, effective, non-retired
localized snapshots, revalidates their canonical hash, performs no locale or
latest-version fallback, and projects no storage/evidence metadata. The
settings surface starts in an explicit necessary-only mode: its GET creates no
subject, cookie, CSRF token,
idempotency claim, or evidence, and its POST is disabled. Optional purposes
remain unavailable until the installation deliberately supplies a validated
policy, published localized catalogue/legal content, reviewed route-safe
document/version identifiers, and provider activation. This profile does not
imply arbitrary overlay merging. It also owns a private, administrator-only
catalogue screen for drafting, sanitizing, publishing, and retiring exact legal
document versions; purpose and provider activation remain code-owned.

## Repository ownership

The platform repository owns:

- reusable engine packages and first-party modules;
- the CLI and one-time site starter;
- the core-only Northstar reference application;
- package migrations and compatibility metadata;
- package release automation;
- platform architecture, development, and maintenance documentation.

An implementation repository owns:

- identity, public brand, layout, styles, routes, assets, and copy;
- selected modules and their application-level composition;
- site-only blocks, integrations, business rules, and fallback content;
- the complete Drizzle schema composition root and historical journal;
- deployment configuration, secrets, workers, backups, and lockfile;
- compatibility promises for its public URLs, stored data, and agent names.

The public npm registry is external infrastructure. Installations pin exact
published package versions from it and never copy platform source.

## Current implementation snapshot

An implementation repository pins one exact package train from the public
registry, or a retained archive set whose hashes are recorded during release
verification. A package label alone never identifies a published release or a
reproducible source commit. Keep moving facts such as source commits, package
trains and accepted deployments in the installation's own records, out of this
architectural contract. The current source workflow is in
[development](../development.md).

## Authoring and extension model

The default product profile provides a complete conventional authoring path:
editable page fields, a bounded registered block palette, frontend editing,
media workflows, translation, drafts, revisions, publication, and agent
operations. A branded implementation chooses the allowed blocks and public
presentation without rebuilding those mechanics.

Distinctive components use the same platform through a contract-driven custom
extension path. A site or module may own an interactive map, house plan,
carousel, comparison table, or another purpose-built Svelte component and
editor UI. Its declaration identifies stable values and records,
localization, media roles, SEO/text extraction, structural capabilities,
validation, operations, migrations, renderers, editor adapters, and agent
guidance. Central platform services continue to own translation state, media
delivery and derivatives, lifecycle, permissions, locking, audit, and
operation parity. Custom presentation or behavior never requires a parallel
mini-CMS.

Start a novel feature in the implementation that needs it. Promote it to a
reusable module only after its content and operation contract is stable or a
second implementation proves genuine reuse. Reusability is an extraction
decision, not a prerequisite for experimenting with a custom component.

Framework-independent contracts remain in `@carlinacms/core`. Reusable public
and editor adapters use Svelte/SvelteKit; persistence uses the composed Drizzle
schema, immutable migrations, repositories, services, and registered
operations. A specialized dependency such as a mapping library belongs to the
owning site or module, not the engine merely because one implementation needs
it. It must be declared directly, work with server rendering, and be reviewed
for licensing, security, accessibility, maintenance, and bundle impact.

Custom components should consume resolved semantic theme variables by
default. They may declare validated namespaced tokens when editors should
control additional values, or use deliberate code-owned CSS when a creative
surface needs to stand apart. CarlinaCMS constrains editable theme data and
editor accessibility; it does not require every public component to look
uniform.

## Package map

| Package | Current responsibility | Important boundary |
| --- | --- | --- |
| `@carlinacms/core` | Framework-independent definitions, application context, registry, runtime contracts, the capability mechanism, the data-subject retention contract, settings, migrations, and media contracts | Must remain independent of SvelteKit, Node-only APIs, modules, the domain contracts, and brands |
| `@carlinacms/domain-contracts` | Framework-independent CRM, Booking, Payments and Calendar capability contracts | Depends only on core; installed only with the modules and integrations that use it |
| `@carlinacms/sveltekit` | Generic public/editor components, content lifecycle, localization, SEO, authentication, persistence, administration, and server services | Owns the reusable SvelteKit implementation, not an installation's routes or presentation |
| `@carlinacms/agent` | Stable REST, OpenAPI, MCP, scope, and operation-facing package boundary | Currently delegates substantial implementation to `cms-sveltekit`; this may be refined behind unchanged exports |
| `@carlinacms/media` | Browser-safe media contracts plus storage, localization, library, Openverse, and derivative services | Storage policy and worker mounting remain deployment-owned |
| `@carlinacms/module-news` | Multilingual article lifecycle, configuration, admin, feeds, operations, agent bindings, and schema | Public route layout and brand presentation are replaceable site composition |
| `@carlinacms/module-people` | Multilingual people records, directory block, publication, translation, operations, and schema | An installation's “Team” terminology and homepage selection are site-owned compatibility adapters |
| `@carlinacms/module-contact` | Contact settings, validation, anti-abuse behavior, mail request construction, components, and structured data | Recipient policy, SMTP adapter, route mounting, and public composition belong to the site |
| `@carlinacms/module-documentation` | Hierarchical documentation, rich authoring, search, readiness, public loaders, operations, and schema | Documentation routes, brand presentation, and implementation-specific source policy remain site-owned |
| `@carlinacms/module-crm` | Private party-directory foundation, normalized contact/address/relationship/tag/timeline schema, and staff-only CRM administration operations/UI | No public projection, SEO, sitemap, provider, or Booking ownership; reference and starter remain CRM-free unless deliberately composed |
| `@carlinacms/module-consent` | Neutral localized legal-document, receipt, optional-purpose event, guarded preference protocol/evidence runtime, bounded controller-readiness diagnostics, private catalogue-administration contract/UI, `consent.ui` messages, and dependent privacy-retention participant | No controller policy/content, automatic public route mounting, CRM identity ownership, provider defaults, or purpose/provider activation; public route composition, gate bindings, and sanitizer policy remain installation-owned |
| `@carlinacms/module-booking` | Resource, pricing, quote, hold, intake, reservation, communication, payment-schedule, settlement-consumption, and opaque public-resume domain | No provider SDK, CRM/Consent implementation import, installation policy, or public route ownership |
| `@carlinacms/module-payments` | Provider-neutral obligation, attempt, event evidence, settlement, refund, dispute, reconciliation, private operations, and audit ledger | No Booking policy, provider transport, controller legal policy, or public route ownership |
| `@carlinacms/integration-stripe-checkout` | Hosted Checkout creation/recovery, signed webhook normalization, and the exact Stripe collection-capability provider | Schema-free and server-only; no Booking, CRM, Consent, implementation, or generated-route dependency |
| `@carlinacms/module-calendar` | Protected connection/sync metadata, durable channel orchestration and sanitized availability delivery/publication | Booking retains transactional availability authority; connections and credentials are installation-owned |
| `@carlinacms/integration-google-calendar` | Direct OAuth/API, incremental sync, conditional publication and watch-channel adapter | No provider event or credential becomes Booking domain truth |
| `@carlinacms/integration-icalendar` | Bounded feed import and sanitized export | External feeds are stale observations, not inventory authority |
| `@carlinacms/integration-altcha` | Local proof-of-work verification and immutable challenge ledger | Installation mounts challenge/form/fallback policy; no replacement for CSRF, rate limits or idempotency |
| `@carlinacms/integration-turnstile` | Optional schema-free hosted challenge verification | Credentials, disclosure, provider loading and fallback remain installation-owned |
| `@carlinacms/cli` | Site generation, diagnostics, guarded upgrade preparation, and separately approved package-migration execution | Installation, doctor, and upgrade never mutate a database; migration execution never commits, pushes, or deploys an installation |

All first-party packages currently share one version and release train.
Workspace packages use exact `workspace:<version>` references; external
installations use the equivalent exact version from the public registry.

## Application composition

CarlinaCMS has five related but separate composition layers.

### 1. Immutable application context

Each process first installs a `SiteDefinition` and `CmsRegistry` with
`configureCmsApplication`. The definition owns deployment identity,
locales, agent namespace, authentication cookie namespace, mail defaults,
immutable brand fallbacks, and the declared brand, theme, and global-SEO
editability policy.
The registry selects core, optional modules, and site modules and validates
their IDs, versions, dependencies, operations, blocks, messages, media
recipes, and contributions.

Message namespaces include module-owned default catalogs. Consent currently
registers neutral English and Polish `consent.ui` labels for its generated
preference surface; installations may override them through the same central
localization lifecycle. The shared seed
reconciler adds newly registered required keys to persisted locale catalogs
after an installation enables or upgrades a module. Reconciliation is
additive: non-empty editor-owned messages and installation-specific keys are
preserved, while missing or empty required values receive the locale default
or configured fallback. This keeps strict public rendering available across
module upgrades without moving presentation copy into an installation.
Runtime reads also layer registered module defaults beneath persisted values,
so a missed maintenance seed cannot turn an additive module upgrade into a
public outage; locale readiness still exposes unreconciled persisted keys.

Server entry points must import the site bootstrap before services that read
the active application. This includes SvelteKit hooks, workers, tests,
administrative scripts, and standalone handlers.

### 2. Capability contributions

`composeSite` from `@carlinacms/sveltekit/server/composition` takes the server
contributions the installation lists in
`src/lib/site/server/selected-contributions.ts`. A contribution declares the
ports it provides, the capabilities it requires and the collections it
contributes to or collects; it reads its settings in `configure` and builds
its services in `bind`. The composition feeds the other layers: its ports
register in the capability container, its operations join the site's operation
registry, its runtimes join the application runtime, its administration
screens mount through `admin/[...path]`, and `pnpm durable-work:worker` runs
every durable work handler it adds. Duplicate contribution ids, two providers
of one port, a required port that nobody provides, a contract version
mismatch, and a contribution whose module is missing from the registry throw
when the site imports its composition. The engine creates the forwarders
between contributions; neither packages nor sites write forwarding objects.
[ADR 0003](decisions/0003-capability-ports-and-private-audiences.md) records
the decision.

### 3. Runtime contributions

Static module metadata describes what is installed. Runtime adapters implement
deployment-selected behavior through `createApplicationRuntime`, including:

- public-layout and page decoration;
- module page and managed-block data;
- administration navigation;
- sitemap entries and public paths;
- media-usage protection;
- locale readiness and public-record queries;
- health checks.

Runtime composition is explicit and ordered. Disabled modules contribute no
runtime behavior.

### 4. Persistence composition

Every schema owner exports only its own schema and immutable migration
manifest. The installation combines selected schemas in one site-owned
Drizzle composition root and owns the resulting journal.

The first release established adoption metadata and the
`carlinacms_migrations` ledger. Schema version 2 added
`@carlinacms/sveltekit:0001` for nullable page structured content. Schema
version 3 adds `@carlinacms/sveltekit:0002` for singleton brand, theme, and
site-SEO settings. Package installation, `doctor`, and `upgrade` still never
mutate a database. A separately approved migration command verifies immutable
artifacts, plan and database fingerprints, a restorable backup receipt,
preflight and postflight checks, advisory locking, and rollback validation.
Fresh application and site-history adoption paths are both covered.

### 5. Operation adapters

Content behavior converges on one application-operation registry. UI, REST,
OpenAPI, and MCP are adapters over the same permissions, validation,
optimistic locking, idempotency, audit, and side-effect policy. Page,
editable-surface, brand, theme, site-SEO, and user-administration operations
already use this boundary.
Every operation declares policy metadata; the type and the registry reject one
without it. An operation that leaves out REST or MCP says why in
`adapters.omitted`, unless its policy (public-protocol or human-only) already
rules the transport out.

## Presentation and module boundary

A reusable module owns its domain model, schema, migrations, permissions,
operations, agent guidance, messages, and common administration. It may also
offer neutral public components and headless query/action interfaces.

The installation owns public composition. A site may replace a module's
public component, wrap it in branded layout, or mount its headless service in
a custom route. A one-off feature should remain site-owned until a second use
demonstrates a reusable domain contract.

Global presentation follows the same split. CarlinaCMS persists validated
media IDs and token values, registers media usages, resolves stable CSS
variables, applies global SEO fallbacks, and supplies common administration.
The installation declares the available roles and tokens and owns every
component, selector, layout decision, installed font, static fallback asset,
and branded default.

Use this placement test:

| Question | Owner |
| --- | --- |
| Is it identity, visual design, copy, URL policy, deployment, or a one-site business rule? | Installation |
| Is it a reusable optional domain with its own records, permissions, operations, and lifecycle? | Module |
| Is it a cross-domain primitive needed by most installations? | Engine |
| Is it merely a way to make one site's unusual behavior configurable? | Keep it in the installation |

Configuration is not a substitute for ownership. Moving bespoke behavior
into the engine because it can be expressed as options reverses the intended
architecture.

## Distribution and consumers

The platform is verified at three different boundaries:

1. workspace tests check contracts and package dependency rules;
2. the Northstar reference site proves a branded, core-only consumer;
3. `starter:verify` installs packed tarballs into a generated site outside
   the workspace and checks migration generation, `doctor`, types, tests, and
   production build.

Operating installations are the production consumers of the editorial,
documentation, CRM, Consent, Booking, Payments and Calendar compositions.
Because they live in other repositories, a candidate release must also be
tested through a temporary packed-artifact or prerelease update in each
affected installation and selected generated profile before a breaking or
schema-bearing train is promoted. The default starter alone does not prove
optional-module adoption.

Published packages are immutable. A defective version is repaired by a new
version, never by overwriting registry content.

## Current strengths

- The platform and implementation repositories are physically separated.
- Every published package set preserves one exact synchronized release train.
- Package boundaries and absence of installation branding are enforced by tests.
- A core-only reference site and a tarball-only generated starter pass CI.
- Installations consume exact package trains without copied or patched engine
  source.
- Registry, module, runtime, schema, and operation contracts provide explicit
  extension points for future sites and modules.
- Migration ownership, adoption metadata, checksums, and the site ledger are
  defined before independently distributed schema changes.
- Brand media, bounded light/dark theme tokens, global SEO defaults, and user
  provisioning share admin, REST, and MCP operation contracts.
- Generated sites preserve implementation-owned presentation while consuming
  resolved `--cms-*` variables and media-backed identity.

## Deliberate follow-up work

- Keep the editorial foundation's candidate and release gates repeatable for
  each synchronized train, including packed artifacts and downstream
  compatibility checks.
- Add an automated cross-repository candidate gate for each affected
  installation and later CRM/Booking reference consumers.
- Add explicit worker heartbeats; current maintenance health infers worker
  state from queue activity.
- Retire legacy News settings, Team naming, media-alt, and translation
  adapters only through documented expand-migrate-contract releases.
- Refine the physical `agent` and `media` implementation boundaries only when
  doing so preserves their public package exports.
- Before enabling optional Consent purposes, populate and review the generated
  exact immutable/versioned legal-document renderer with controller-approved
  policy, catalogue, and localized content. The renderer's existence is not
  evidence that controller content or provider activation is ready. The
  private readiness report proves only internal declaration/catalogue
  consistency; implementation browser tests must still prove that optional
  provider code and requests remain absent before an exact confirmed grant.
- Operate the implemented Consent subject-token rotation contract deliberately:
  configure one active and at most three legacy purpose-separated keys, retain
  a retiring key for at least the 180-day cookie lifetime plus deployment skew,
  and remove it only after that window. Lookup is active-first over exact
  `(hash, key ID)` candidates and successful preference writes/replays
  reprotect legacy subjects to the active key atomically.
- Execute the CRM-centred program in order: default-deny operation audiences,
  neutral capability ports and durable effects first; CRM second; then legal,
  Booking, provider adapters, and future guest access. Do not generalize module
  APIs ahead of the evidence in each phase.

These are maturity items, not reasons to recombine the repositories or copy
source into installations.

## Architectural invariants

- Preserve `site -> modules -> engine`.
- Keep engine and module source free of deployment identity.
- Use package exports as the only cross-package source boundary.
- Keep all release-train versions exact and synchronized.
- Keep module registration static and explicit.
- Compose the selected schema only in the installation.
- Never run a database migration as an installation side effect.
- Preserve persisted identifiers, public URLs, REST operation IDs, MCP tool
  names, and migration checksums unless an explicit compatibility plan says
  otherwise.
- Require an immutable migration declaration in every package release note,
  including `Migration: None`.

Related decisions and details:

- [Package and repository ADR](decisions/0001-package-distribution-and-repository.md)
- [Declarative editability and default-platform ADR](decisions/0002-declarative-editability-and-default-platform.md)
- [Capability ports and private audiences ADR](decisions/0003-capability-ports-and-private-audiences.md)
- [CRM, booking, integrations, and guest-access architecture](crm-booking-and-guest-platform.md)
- [Hosted Stripe Checkout adapter architecture](stripe-checkout-adapter.md)
- [Implementation authoring guide](../implementation-authoring.md)
- [Frontend editing experience](../frontend-editing-experience.md)
- [Compatibility policy](compatibility-policy.md)
- [Persistence and migrations](persistence-and-migrations.md)
- [Package layout](../workspace-packages.md)
- [Create-site guide](../create-site.md)
