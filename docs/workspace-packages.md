# CarlinaCMS package architecture

Phase 8 turned the proven logical boundaries into pnpm workspace packages.
Phase 10 moved their permanent ownership into this platform repository and
made them publishable under `@carlinacms`. Branded installations live in
independent repositories and consume exact immutable package versions.

## Dependency direction

```text
Installation repository (site code + routes)
  ├─ modules/news
  ├─ modules/people
  ├─ modules/contact
  ├─ modules/documentation
  ├─ modules/crm
  ├─ modules/consent
  ├─ modules/booking
  ├─ modules/payments
  ├─ modules/calendar
  │    └─ domain-contracts (with the domain modules and integrations)
  ├─ integration-stripe-checkout (optional)
  ├─ integration-google-calendar / integration-icalendar (optional)
  ├─ integration-altcha / integration-turnstile (optional)
  ├─ cms-agent
  ├─ cms-media
  ├─ cms-sveltekit
  │    └─ cms-core
  └─ cms-cli (development time: create, doctor, upgrade, migrate)

Northstar reference (apps/reference-site)
  ├─ cms-agent
  ├─ cms-media
  └─ cms-sveltekit
       └─ cms-core
```

The enforced direction is `site -> modules -> engine`. The CRM, Consent,
Booking, Payments and Calendar modules and their integrations also depend on
`@carlinacms/domain-contracts`, which depends only on `@carlinacms/core`;
engine packages never import it, so a site without those modules never
installs it.

- `@carlinacms/core` is framework-free policy, contracts, registry metadata,
  application composition, settings, media contracts, and content types. It
  holds the generic capability mechanism (`@carlinacms/core/capabilities`) and
  the data-subject retention contract
  (`@carlinacms/core/data-subject-retention`), whose coordinator is part of the
  engine.
- `@carlinacms/domain-contracts` is the framework-independent CRM, Booking,
  Payments and Calendar capability contracts: the party directory, legal
  receipts, outbound communication, address assistance, payment collection,
  cancellation and settlement, provider adapters and calendar channels. It is
  installed only with the modules and integrations that use it.
- `@carlinacms/sveltekit` is the reusable SvelteKit UI and server foundation:
  generic renderers and editors, localization, SEO, authentication, core
  persistence, publication, navigation, and administration services.
- `@carlinacms/agent` is the agent transport: the MCP server, the REST handlers
  and router, OpenAPI generation, and the discovery responses. It is built on
  `@carlinacms/sveltekit` and never part of it. The operation registry, its
  context and its policy, the API credentials and scopes, and the OAuth
  provider stay in the engine, since every module defines its operations
  through them.
- `@carlinacms/media` exposes browser-safe media contracts at its root and
  server media services below `@carlinacms/media/server/*`.
- `@carlinacms/cli` creates site-owned repositories, diagnoses package/schema
  drift, prepares reviewable upgrades, and executes only separately approved,
  backup-gated package-migration plans. Create, doctor, and upgrade do not
  mutate databases or deploy.
- `@carlinacms/module-news`, `@carlinacms/module-people`,
  `@carlinacms/module-contact`, `@carlinacms/module-documentation`, and
  `@carlinacms/module-crm` own their definitions and package-private behavior
  and schemas. `@carlinacms/module-consent` owns the neutral legal-document and
  consent-evidence foundation; `@carlinacms/module-booking` owns reservation
  policy and lifecycle; `@carlinacms/module-payments` owns its provider-neutral
  payment ledger. `@carlinacms/module-calendar` owns channel orchestration.
  CRM, Consent, Booking, Payments and Calendar are not selected by the
  core reference site or generated starter by default.
- `@carlinacms/integration-stripe-checkout` is a server-only, schema-free
  provider adapter over the versioned Payments capability contracts. It
  does not import Booking, Consent, CRM, or generated application code.
- Each installation owns its identity, copy, assets, public behavior, seed
  content, style composition, and module selection.
- `apps/reference-site` is an independent, core-only application composition.
  It owns Northstar identity, localized seed content, routes, visual design,
  migration composition, a fixed editable feature-card surface, and its
  implementation-owned renderer. Its former managed feature-grid marker is a
  compatibility fixture.

Packages must never import `#lib`, `$server`, `$components`, `src/lib/site`,
or another application's code. Engine packages must not import optional modules
or the domain contracts.
The boundary tests in `tests/unit/package-boundaries.test.ts` enforce these
rules as well as version pins, export targets, core portability, and absence
of deployment branding.

## Application bootstrap

Server processes configure their code-owned application before importing
services that need active deployment metadata:

```ts
import '#lib/site/application.ts';
```

A site declares `#lib` subpath imports in its `package.json`; Vite resolves the
same file through them under SvelteKit 2 and 3. SvelteKit 2 also offers the
`$lib` alias, which SvelteKit 3 deprecates.

`src/lib/site/application.ts` installs:

1. the immutable `SiteDefinition`;
2. the selected `CmsRegistry`;
3. the deployment-owned fallback content provider.

The fallback provider is deliberately supplied by the application. Engine
packages contain no installation seed content. SvelteKit hooks, tests,
workers, and administrative scripts load the bootstrap explicitly.

## Browser and server entry points

Root exports are browser-safe unless the package is explicitly server-only:

- `@carlinacms/core/*`
- `@carlinacms/sveltekit`, `/components/*`, `/editor/*`, `/i18n/*`, `/seo`
- `@carlinacms/media`, `/derivatives`, `/localization`, `/storage`
- module roots and `/components/*`

Server code uses:

- `@carlinacms/sveltekit/server/*`
- `@carlinacms/agent/*`
- `@carlinacms/media/server/*`
- `@carlinacms/module-*/server/*`

Do not import `packages/**/src` directly. Add or refine a package export
instead.

The end-to-end application scaffolding and composition sequence is documented
in `docs/create-site.md`.

## Database schema ownership

The engine schema compatibility export is core-only. News, People,
Documentation, CRM, Consent, Booking, and Payments export their own schemas;
the Stripe integration exports none, and an installation owns any
site-specific schema. Drizzle
receives the complete deployment schema only through
`src/lib/site/server/schema.ts`, the migration composition root.

Runtime services import only the schema owned by their package. This prevents
a generic service from silently acquiring an optional-module dependency.

## Repository and distribution boundary

Reusable packages, first-party modules, CLI, starter, generic fixtures, and
platform documentation live in this dedicated CarlinaCMS repository.
Installations live in their own repositories as ordinary downstream
consumers of exact release trains. See
`docs/architecture/decisions/0001-package-distribution-and-repository.md`.

Every package in the initial fixed train has the same version. Internal
dependencies and in-repository fixtures use the exact
`workspace:<version>` form; external sites use the exact immutable
`<version>` form. Changesets and `scripts/sync-release-metadata.mjs` keep
package versions, engine ranges, consumers, and the runtime engine constant
synchronized.

For an engine refinement:

1. change the owning package and its tests;
2. keep the public export stable or document the migration;
3. add a Changeset with an explicit migration declaration;
4. pack and install the artifacts into the clean starter;
5. run the platform fixtures, then test the candidate in each affected
   installation;
6. publish through the protected manual workflow;
7. review the grouped dependency-update pull request in each installation.

Site identity, copy, styling, routes, and deployment configuration do not
belong in an engine release.

## Adding another module

Create `packages/modules/<id>` with:

- a browser-safe root definition and message/catalog exports;
- optional components under `components/*`;
- server services and an owned schema under `server/*`;
- an exact dependency on only the engine packages it actually uses;
- a `server/contribution` factory built with `defineContribution` when it binds
  capabilities, operations, runtimes, screens or workers; the application
  lists it, and a module without one is selected through the registry and its
  runtime alone;
- registry/runtime contributions selected by the application.

Mount its routes and compose its UI in the site application. Do not add
feature-kind conditionals to generic engine routes or renderers.

## Validation

The package source gate is explicit and independent of generated installation
validation:

```sh
pnpm platform:check
pnpm check
```

`platform:check` synchronizes the reference SvelteKit environment and then
strictly checks every publishable engine and first-party module `src/` tree,
including package-owned Svelte components. It deliberately excludes the CLI
template, immutable migrations, and generated output. The template is checked
through the clean-artifact workflow below, where it is first materialized as a
real SvelteKit application; a passing package gate is not a substitute for
that consumer proof.

From this repository root, the default distribution checks are:

```sh
pnpm install --frozen-lockfile
pnpm carlinacms:doctor
pnpm check
pnpm test
pnpm reference:verify
pnpm packages:verify
pnpm starter:verify
```

`pnpm release:verify` combines the source check, default packed starter, platform
tests and reference consumer. It does not run all optional-module profiles or
domain SQL verifiers. Use [quality gates](quality-gates.md) for those commands,
including the joined Calendar profile and disposable MariaDB/MySQL evidence.

There is no root `db:generate`, `test:integration`, media-worker,
publication-worker or deployment command. Reference schema work uses
`reference:db:generate`; workers, deployment and full-schema composition belong
to each installation. Never use a production database for fixture verification.
