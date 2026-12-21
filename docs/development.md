# CarlinaCMS development notes

Last reviewed: 2026-09-23

These notes describe work on reusable CarlinaCMS packages. Work on a branded
site belongs in that site's repository unless the change can be stated and
tested as a reusable contract.

## Prerequisites

- Node.js 22 or newer;
- pnpm exactly matching the root `packageManager` declaration;
- Git;
- disposable MariaDB 11.8 and MySQL 8.4 test schemas for scoped database work;
- access to the public npm registry only when testing external published
  packages rather than workspace or packed artifacts.

Install and establish the baseline:

```sh
pnpm install --frozen-lockfile
pnpm carlinacms:doctor
pnpm check
pnpm test
pnpm reference:verify
```

The workspace root is tooling and test orchestration. Reusable source lives
under `packages`, the generic consumer under `apps/reference-site`, and the
one-time generated seed under `packages/cms-cli/template/site`.

The reference site runs on SvelteKit 3 with adapter-node 6: its configuration
lives in `vite.config.ts`, it reads public environment variables through
`$app/env/public`, and it imports its own modules through `#lib` subpath
imports. The CLI template scaffolds the same setup, so `pnpm starter:verify`
proves the packed packages on SvelteKit 3. `pnpm starter:verify:kit2` turns a
generated site back into a SvelteKit 2.70.1 site and proves the same packed
packages there, while the peer range accepts both majors.
`pnpm reference:verify` builds the workspace packages into the reference site;
it does not install the tarballs.

Keep dated source and deployment evidence in the installation's own records,
not in this repository's permanent documentation.

## Decide the owner before editing

| Change | Work here? | Normal location |
| --- | --- | --- |
| Registry, site-definition, settings, migration, or runtime contract | Yes | `packages/cms-core` |
| Generic SvelteKit editing, auth, content, localization, SEO, or persistence | Yes | `packages/cms-sveltekit` |
| REST, OpenAPI, MCP, scopes, or shared operation adapter | Yes | `packages/cms-agent` public boundary; current implementation may delegate to `cms-sveltekit` |
| Generic media storage, localization, import, or derivative behavior | Yes | `packages/cms-media` |
| Reusable editorial, CRM, Consent, Booking, Payments or Calendar domain behavior | Yes | `packages/modules/<id>` |
| Site generator, diagnostics, or upgrade preparation | Yes | `packages/cms-cli` |
| Brand, public composition, one-site route, copy, or deployment policy | No | The implementation repository |

For editable content, translation, media, themes, and agent-facing operations,
follow the [implementation authoring guide](implementation-authoring.md). It
defines when to use typed fields, editable surfaces, blocks, modules, and
implementation-owned presentation.

If a reusable change is discovered while working in an installation:

1. reproduce it through a generic contract or fixture here;
2. implement and test it in the owning package;
3. publish a new immutable release train;
4. upgrade the installation through its exact dependency set.

Do not patch `node_modules`, import a sibling checkout from production code,
or copy the package source into an installation.

## Normal change workflow

1. Read the owning package manifest, exports, tests, and relevant
   architecture document.
2. Add or update the smallest generic test that expresses the contract.
3. Make the change without importing installation or optional-module code
   against the dependency direction.
4. Add or refine a package export when another package or installation needs
   the symbol. Deep `src` imports are unsupported.
5. Run the validation level appropriate to the change.
6. Add a Changeset for every publishable code or contract change.
7. Verify the candidate in an external consumer before release when it can
   affect installation composition, persistence, routing, rendering, or
   operations.

Documentation-only changes do not require a Changeset unless they alter a
published compatibility promise.

Every Changeset must say what consumers observe and include:

- required application-source changes;
- configuration or environment changes;
- REST, OpenAPI, MCP, URL, and stored-data compatibility;
- a `Migration` section, explicitly `None` when applicable.

## Validation ladder

Use the least expensive command that gives trustworthy feedback while
iterating, then run the complete gate before publication.

| Command | What it proves |
| --- | --- |
| `pnpm test` | Platform unit, registry, boundary, module, operation, schema, and tooling contracts |
| `pnpm reference:check` | Type and Svelte correctness for the generic core-only consumer |
| `pnpm reference:test` | Reference-site composition behavior |
| `pnpm reference:build` | Production bundling of the reference consumer |
| `pnpm reference:verify` | Reference migration drift, check, tests, build, and server chunk imports |
| `pnpm packages:verify` | Publishable manifests, file lists, exports, and tarball artifacts |
| `pnpm starter:verify` | Generated site using tarballs rather than workspace links |
| `MIGRATION_TEST_DATABASE_URL=... pnpm migrations:verify` | Fresh apply, reverse rollback, and site-history adoption against an empty disposable MariaDB/MySQL database |
| `pnpm release:verify` | Default source/packed-starter/reference gate; additional domain, database and downstream release evidence is required |

`starter:verify` is mandatory for package-boundary changes. Workspace
symlinks can hide missing files, undeclared dependencies, and invalid export
maps.

For changes that affect a real installation, also run that installation's
normal gates. A production installation can supply database integration tests,
Playwright coverage, link validation, a production build, and deployment
verification that the generic fixtures intentionally do not duplicate.

## Developing package APIs

- Root exports must remain browser-safe unless the package is explicitly
  server-only.
- Put server-only code below an exported `server/*` path.
- Prefer typed, domain-neutral arguments over importing an application's
  composed schema or settings shape.
- Add registry IDs for durable concepts and validate uniqueness.
- Preserve stored block kinds, content-type IDs, operation IDs, REST
  operation IDs, and MCP names once published.
- Every new command operation must declare role, scopes, side effect,
  idempotency, optimistic-lock behavior, and audit metadata.
- Runtime adapters should be selected by the application rather than
  discovered through filesystem scanning or dynamic feature flags. A module
  that binds capabilities, operations, runtimes, screens or workers exports a
  contribution factory from `<package>/server/contribution`, built with
  `defineContribution`, and the application lists it.
- Keep a public module interface headless or visually replaceable. Common
  administration may be opinionated; public branding may not be required.

When a physical implementation currently lives behind another package's
facade, change the implementation in place and preserve the facade export.
Moving files is a separate compatibility task, not a prerequisite for fixing
behavior.

## Adding a module

A first-party module normally contains:

```text
packages/modules/<id>/
  package.json
  src/
    definition.ts
    index.ts
    messages.ts
    types.ts
    components/
    server/
  migrations/manifest.json   # only when it owns schema
```

The module should provide, as needed:

- a stable module definition and dependency declaration;
- owned content types, blocks, messages, settings, and contributions;
- domain services and an installation-facing query/action contract;
- permissions and operation registrations;
- MCP/REST adapters over those operations;
- a common admin surface;
- its own schema and immutable migration bundle;
- runtime contributions for routes, readiness, media usage, feeds, jobs, or
  health;
- a `server/contribution` factory built with `defineContribution` when it binds
  capabilities, operations, runtimes, screens or workers, which the
  application lists with `composeSite`; a module that binds none of these is
  selected through the registry and its runtime alone.

Add omission fixtures as well as the enabled path. An engine that works only
when every first-party module is installed is not modular.

Do not derive a module from hypothetical generality. Build the first
site-specific version when necessary, then extract a module after its stable
domain boundary is visible. Booking now has a substantial reusable domain;
installation-specific presentation, bank configuration and deployment stay site-owned.

### Localized records

A module whose records are edited per locale, translated beside a source
record, published as a snapshot and removed under a lock does not reimplement
that lifecycle. `createLocalizedRecordStore` from
`@carlinacms/sveltekit/server/records` takes the module's own Drizzle tables and
a column map and owns create, translate, save and publish, remove, read, list
with the publication overlay, revisions, media usage rows, audit rows,
optimistic locks, dependant removal and locale readiness. It also owns reorder
when the record table has a sort-order column. The definition supplies what is
specific: the entity type, audit action names, row mapping, publication
snapshot, input validation, translatable snapshot and hash, review guidance,
media fields and references, creation identity, cache invalidation and the
result copy that names its records.

The definition receives what it needs to keep an existing contract. `present`
adds presentation values, such as media dimensions or responsive sources, to
every record the store returns and is called once per record set, so a list
stays one query; its context names the store call. `publicationSnapshot`,
`input.update`, `copyForTranslation` and `newGroupId` also receive the raw row,
so a column the record type normalises is written, copied and snapshotted as it
stands. `media.fields` declares the draft and published media fields the store
clears, and `label` names a record in removal.

`localizedRecordOperations` from
`@carlinacms/core/localized-record-operations` declares the standard operations
with their audiences, scopes, locks, side effects, audit names and adapters,
and `localizedRecordOperationRegistrations` from the same engine records entry
builds their handlers over the store. Reorder is generated only when the module
declares its identifier and adapter. One declaration therefore feeds the
registry, REST, MCP and the admin screen. People is the reference
implementation; see [People module](people-module.md).

## Schema and migration development

The installation's schema file is the only full-schema composition root.
Package runtime services import only their owner's schema.

For a schema-owning package:

1. make additive changes first;
2. create an immutable owner-namespaced migration;
3. add checksummed apply, preflight, postflight, rollback, and post-rollback
   artifacts plus the backup contract;
4. test fresh creation and every supported upgrade path;
5. update affected generated profiles and adoption metadata; keep optional modules out of the core-only reference;
6. test each affected installation's supported adoption/upgrade path in isolation;
7. leave execution to the separately approved deployment migration step.

The `0.1.0` manifests were adoption baselines with no executable entries.
Schema version 2 introduced structured page content through
`@carlinacms/sveltekit:0001`; schema version 3 adds singleton brand, theme,
and site-SEO settings through `@carlinacms/sveltekit:0002`. Use
`carlinacms migrate plan`, a database-bound verified backup receipt, and
`carlinacms migrate execute`; package installation, `doctor`, and `upgrade`
remain non-mutating.

When a site-owned journal already contains the package shape, list the exact
identity in that site's `adoptedMigrations`. Adoption must pass the package
postflight query before the runner writes the ledger. Never use adoption to
hide a schema mismatch.

For an immutable migration that declares an adoption aggregate, review its
coverage set and its separate checksummed current-shape postflight alongside
the ordinary artifacts. The aggregate must cover itself and only declared
same-owner transitive dependencies; when it supersedes an earlier aggregate,
its coverage must include the earlier aggregate's complete coverage set. It
replaces those ordinary *validations* only for that adoption plan. The runner
validates all ordinary and active aggregate
proofs before it writes any new ledger row, then records each selected identity
in dependency order. Do not remove a covered identity from the reviewed plan
unless it is already in the installation ledger.

Never rewrite an already-published migration or an installation's historical
Drizzle journal.

`pnpm migrations:verify` refuses a non-empty database. It creates and removes
only its exact fixture tables, exercises the shipped preflight, apply,
postflight, rollback, and post-rollback SQL, and independently verifies the
site-history adoption shape. The database itself remains the caller's
responsibility so CI and maintainers can provision and remove it through
their normal least-privilege infrastructure.

## Starter and reference-site changes

The starter is copied once into new implementation repositories. Updating the
template does not update existing sites. Treat a template change as a default
for future applications, and document any equivalent recommendation for
existing installations.

The Northstar reference site is deliberately branded and core-only. It should:

- use no optional first-party module;
- own its visual design, content, routes, schema composition, legacy custom
  block, and fixed feature-card surface renderer;
- exercise localization, publication, media, SEO, auth, and MCP foundations;
- expose engine assumptions that a richer installation composition might conceal.

Do not turn Northstar into a second default theme or add optional modules just
to increase coverage; use focused fixtures and future real consumers instead.

## Cross-repository candidate testing

For local work, use `pnpm packages:verify` and temporary `file:` overrides in
a disposable affected-consumer directory or worktree. Do not commit machine-specific
artifact paths. If CI or another machine must consume the candidate, publish
an immutable prerelease train and upgrade the consumer to that exact
prerelease version.

The packed manifest records `source.commit`, `source.dirty` and artifact hashes.
Dirty source is valid local development evidence but is not reproducible from
that commit alone. Preserve the exact source/diff and artifacts for any preview
that outlives the experiment; older manifests without provenance are not proof
of the current checkout. See [release verification](releasing-packages.md).

Never overwrite a released version. Never point an implementation at a moving
Git branch as its production dependency.

The final consumer change should contain only:

- exact package versions;
- the regenerated lockfile;
- reviewed source/configuration compatibility changes;
- `carlinacms.schema.json` and migration-plan changes where applicable.

## Definition of done

- Ownership and dependency direction remain clear.
- Public exports and package manifests are complete.
- New operations and durable IDs have compatibility metadata.
- Relevant omission and enabled-module tests pass.
- Packed-artifact and generated-starter verification pass.
- Schema work includes fresh and supported-upgrade tests.
- A Changeset records consumer and migration impact.
- Affected implementation repositories pass their own gates.
- Documentation describes any new extension point or maintenance obligation.
