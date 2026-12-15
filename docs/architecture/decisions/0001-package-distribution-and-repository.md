# ADR 0001: CarlinaCMS package and repository distribution

- Status: accepted
- Date: 2026-07-25
- Decision owners: platform maintainers

## Context

CarlinaCMS started inside one branded website repository. Phases 1–9 proved
the dependency direction `site -> modules -> engine`, converted the reusable
boundaries into workspace packages, and added a second core-only application.
The next boundary must let independent branded sites receive engine and module
updates without copying platform source.

That first website is a real deployment with its own history, database migrations,
branding, routes, and production automation. Moving that history merely to
make the current combined repository look like the target architecture would
create unnecessary deployment risk.

## Decision

The permanent source topology has the public `lukaszliniewicz/carlinacms` platform
monorepo and one repository per branded installation.

The platform repository owns:

- `@carlinacms/core`, `@carlinacms/sveltekit`, `@carlinacms/agent`,
  `@carlinacms/media`, and `@carlinacms/cli`;
- reusable first-party modules such as News, People, Contact, and eventually
  Booking;
- the site starter seed and generic consumer fixtures;
- platform architecture, module-authoring, migration, and release
  documentation.

Installation repositories own:

- site identity, module selection and configuration;
- public routes, layouts, components, styles, assets, copy, and unusual
  behavior;
- site-specific blocks, integrations, and business policy;
- site schema, historical migrations, package-migration adoption state,
  deployment configuration, and the dependency lockfile.

Reusable packages are published under the `@carlinacms` scope as exact,
immutable versions in the public npm registry at
`https://registry.npmjs.org`. Publication is an explicit, approval-gated
release operation using npm trusted publishing from GitHub Actions (OIDC, no
token secret is stored in the repository); it is not performed by ordinary CI
or package installation.

Sites copy the starter's site-owned files once. They do not copy, vendor, use
Git submodules for, or modify engine and module source. Automated dependency
updates arrive as grouped pull requests and must pass the site's normal
checks before deployment.

First-party packages initially use a fixed, synchronized release train. A
module may move to an independent release cadence or repository only after
its migration bundle, compatibility range, ownership, and release process are
independently supportable.

The platform repository was extracted from the reusable paths in that first website while
preserving useful history. The transition sequence is:

1. build and inspect publishable package artifacts;
2. install those artifacts into a clean non-workspace consumer;
3. create this CarlinaCMS repository from reusable paths while preserving
   useful history;
4. publish the first package train;
5. replace its workspace links with exact registry dependencies;
6. remove reusable source copies from that repository.

All six transition steps were completed on 2026-07-25. The platform repository
retains generic minimal and all-module fixtures. That first website is now an ordinary
external, production downstream compatibility consumer for future upgrades.

## Module presentation boundary

A reusable module owns its domain model, schema and migrations, operations,
permissions, agent guidance, localized messages, and common admin
experience. Its public interface should expose headless data/actions and may
offer neutral, replaceable components.

The installation owns public composition and visual identity. A module must
not require brand assets, brand copy, or a particular public layout. A feature
that has only one policy-heavy use remains site-owned until a reusable
contract is demonstrated.

## Consequences

- Platform fixes can reach every installation through normal package updates.
- A clean artifact test is mandatory because workspace symlinks can conceal
  missing exports and dependencies.
- Cross-repository development needs prerelease packages, packed artifacts,
  or an explicit local override; source copying is not an accepted workflow.
- Existing installation migration history stays untouched.
- Package schema changes require the migration ledger described in the
  persistence contract.
- Installations read exact published versions from the public npm registry
  without a credential; deployment and service credentials are never committed
  or copied into release artifacts.
- Registry availability affects installation of new versions and upgrades, not
  already-built running sites. Published versions are immutable.
- The public source repository and the public npm scope use the same package
  boundary; installations never copy engine source.

## Rejected alternatives

### Copy the engine into every site

This makes fixes diverge, obscures ownership, and turns every update into a
manual source merge.

### Keep branded implementations in the platform repository permanently

This couples platform release access and CI to deployment-specific code and
encourages site behavior to leak into reusable packages.

### Put every module in its own repository immediately

The present modules share a release train and migration model. Immediate
repository proliferation would add release coordination before the contracts
support independent operation.
