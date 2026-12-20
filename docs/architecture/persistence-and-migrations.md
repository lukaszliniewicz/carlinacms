# Package and site migration ownership

CarlinaCMS separates immutable package migrations from each installation's
historical and site-specific migrations.

## Ownership

- A platform package owns migrations for tables and records owned by that
  package.
- A site owns its historical migration journal, deployment-specific tables,
  and any schema introduced by site-only features.
- Existing installation Drizzle migrations are never moved, replayed, rewritten, or
  renumbered.
- A package may not import a site's migration or schema composition root.

The authentication tables follow the same rule. The engine ships their Drizzle
definition as `packages/cms-sveltekit/src/server/db/auth-schema.generated.ts`,
each site's composition root re-exports it, and the site's own journal carries
every change to it. No package ledger owns these tables. The file is generated
with the better-auth CLI by `pnpm auth:schema`, which normalises the CLI's
MySQL output before formatting it; review the diff, then generate and review
each site's migration from the new definition.

## Package migration identity

Every distributed migration has:

- an owner equal to a published package name;
- a stable, owner-local sequence;
- the package version that introduced it;
- dependencies on earlier migration identities;
- a SHA-256 checksum of its immutable payload;
- checksummed preflight and postflight queries;
- a checksummed rollback and post-rollback query;
- an explicit maximum backup age and restore-verification requirement.

When a later migration needs to prove an evolved schema in one check, its
immutable manifest may declare an **adoption aggregate**. Its checksummed
postflight artifact explicitly covers the declaring migration and a declared
set of same-owner transitive dependencies. If it supersedes an earlier
aggregate, it must also cover that aggregate's complete coverage set. It is
current-equivalent proof of the covered shape, not a request to skip history:
adoption still records every
selected migration identity and immutable payload checksum in dependency
order. Coverage must be disjoint or wholly nested; a later nested aggregate
supersedes an earlier aggregate for that reviewed plan.

The canonical identity is `<package-name>:<sequence>`, for example
`@carlinacms/core:0001`.

An installation composes the manifests contributed by its selected packages,
rejects duplicate identities or checksum drift, and orders the resulting
dependency graph deterministically.

## Installation ledger

Each database records applied package migrations in a CarlinaCMS ledger. The
ledger stores at least the migration identity, the package version installed
when it was applied, checksum, successful application timestamp, and optional
execution duration. A failed migration is not recorded as applied; its
deployment log remains the failure record.

Adopting an existing database records explicit entries only after the package
postflight query verifies the existing shape. It does not replay historical
package migrations against tables already managed by the installation. Before
the first new adoption-ledger row is written, the runner validates every
selected ordinary postflight and every active aggregate postflight. A covered
identity must be selected in the plan or already present in the verified
ledger; a partial aggregate plan fails closed. Existing covered ledger rows
remain immutable and are never rewritten.
Site-history adoption identities are declared in
`carlinacms.schema.json`; an adoption plan remains a separately approved
ledger mutation.

## Safety workflow

Dependency installation, `carlinacms upgrade`, and `carlinacms doctor` never
mutate a production database.

An upgrade pull request:

1. updates exact package versions;
2. resolves and verifies package migration manifests;
3. records the proposed migration plan as a reviewable artifact;
4. runs fresh-database and supported upgrade-path tests;
5. identifies the required backup and post-migration verification.

The deployment pipeline applies an approved plan only through a separately
authorized `carlinacms migrate execute` step. Execution requires:

- an immutable plan whose SHA-256 approval digest is supplied verbatim;
- the same installed migration artifacts used to create the plan;
- the same database and ledger fingerprints;
- a fresh, restorable backup receipt bound to that plan and database;
- successful advisory-lock acquisition and preflight validation;
- an installation-owned write-quiescence window: public, administrator,
  scheduled, webhook, and worker processes that can mutate the selected
  schema are stopped or placed behind a verified maintenance fence before
  preflight, and remain fenced through postflight, ledger recording, or
  completed rollback recovery.

The database advisory lock serializes CarlinaCMS migration executors only. It
does not block ordinary application connections and is not evidence that an
installation is write-quiescent. A backup receipt protects recovery but does
not make concurrent destructive DDL safe. Deployment automation must record
how writers were fenced and how the fence was verified before execution.

Rollback SQL must still fail closed independently: inspect immutable-history
rows under the strongest required table locks, derive every destructive
statement from that same guarded snapshot, and keep the lock window through
the conditional DDL where both supported engines permit it. Unlocking after a
row-count check and then executing unconditional destructive DDL is invalid,
even when the operational runbook also requires write quiescence.

The plan digest binds adoption coverage and the aggregate artifact checksum,
as well as ordinary migration safety artifacts. Package discovery and doctor
reject a missing, mismatched, or unsafe aggregate artifact before a plan can
be created.

The ledger is updated only after postflight validation. If apply or
postflight fails, the runner attempts the checksummed rollback and requires
post-rollback validation. If automatic recovery cannot be proven, the runner
stops and identifies the backup reference that must be restored.

Destructive changes use
expand-migrate-contract and are delayed until compatibility reads and writes
have completed their documented observation period.

## Baseline and first executable migration

The first distribution train adds the `carlinacms_migrations` ledger as part
of the baseline core schema. Existing incubation consumers create it through
their own additive Drizzle migrations:

- Northstar reference: `0001_nebulous_adam_destine`.

Fresh sites include the table in their generated initial schema. Because this
is the adoption baseline rather than a post-publication package change, the
initial package migration manifests contain no replayable entries.

The baseline established manifest validation, deterministic dependency
ordering, checksum-drift detection, adoption metadata, and doctor checks while
the existing site journals remained authoritative.

Schema version 2 is the first executable package migration:
`@carlinacms/sveltekit:0001` adds the nullable page
`structured_content` payload. Northstar and generated sites already contain
that shape in their site history and declare the identity under
`adoptedMigrations`; their adoption plan verifies the column before recording
the package ledger. A schema-version-1 installation using package-ledger mode
uses the forward apply plan instead.

The executor is covered with fresh apply, site-history adoption, stale-ledger,
checksum, dependency, postflight failure, automatic rollback, and explicit
rollback fixtures. Production execution and deployment remain independently
authorized installation actions.

Schema version 3 adds `@carlinacms/sveltekit:0002`. It creates three
singleton JSON settings tables:

- `site_brand_profiles` for organization fields and media-backed brand roles;
- `site_theme_settings` for values constrained by the implementation's theme
  definition;
- `site_seo_settings` for localized global defaults and indexing state.

Each table has its own optimistic `lock_version`; their records are not
coupled to the older localized `site_settings` lock. Theme history reuses the
generic immutable `revisions` table with entity type `site_theme`. Brand
writes replace `site_brand` media usages in the same transaction so active
logos and social images cannot be deleted.

Northstar adopts this shape through its reviewed site migration
`0003_misty_thunderbolt_ross` and records
`@carlinacms/sveltekit:0002` in `carlinacms.schema.json`. A generated site
includes the same tables in its initial full-schema migration. An existing
schema-version-2 installation must review and execute the package migration,
or add a site-owned equivalent and pass postflight adoption, before enabling
persisted presentation settings.
