# `@carlinacms/cli`

The CarlinaCMS command line creates sites, diagnoses installation drift,
prepares exact upgrades, and executes a separately reviewed package-migration
plan. `doctor` and `upgrade` never mutate a database. No command commits,
pushes, or deploys a site.

```sh
pnpm dlx @carlinacms/cli create my-site \
  --name "My Site" \
  --site-id my-site \
  --site-url https://www.example.com \
  --country-code GB \
  --mail-from website@example.com
pnpm carlinacms add crm booking
pnpm carlinacms doctor
pnpm carlinacms profile status
pnpm carlinacms upgrade --to <version>
pnpm carlinacms upgrade --to <version> --apply
pnpm carlinacms users list
pnpm carlinacms users reset-password editor@example.com
```

`create` generates a site-owned SvelteKit application with exact package
versions, a complete editor authentication flow, an OAuth consent screen for
agent access, CI, Dependabot, and an `AGENTS.md` ownership contract. Identity,
locales, presentation, product-specific features, and deployment remain in
the generated repository.

`upgrade` is a preview unless `--apply` is supplied. Applied upgrades update
exact package declarations and, when necessary, the conventional site module's
`engineVersion` compatibility range, and install the train. On a SvelteKit 3
site they also move `svelte.config.js` into the `sveltekit({...})` options of
`vite.config.ts`, or refuse a configuration that cannot move mechanically. They
write a
reviewable plan to `node_modules/.cache/carlinacms/carlinacms-upgrade-plan.json`
and print its path, and run the same compatibility inspection as `doctor`.
Database work remains a separately reviewed operation.

## Recipes

A recipe adds one first-party private-domain module to a site: its dependency,
registry entry, schema export, migration adoption, environment example and
routes. `create --with <profile-or-recipe>[,...]` selects a set at creation,
`create --preset card|content` a named set (`card` runs the site's queues
inline; `content` adds a posts collection with public list and detail pages and
runs the queues inline too),
and `add <recipe>...` applies recipes to an existing site (`--dry-run`
previews, `--force` refreshes the recorded files and reports each one,
`add --list` names them). `add` writes files only: it never installs packages
or migrates a database, and `doctor` verifies the result.
The four composition files are rendered from the resolved set, so the order
of adding does not matter. See the
[recipe contract](https://github.com/lukaszliniewicz/carlinacms/blob/main/docs/architecture/creation-profiles.md).

## Generated site helpers

Generated installations also include `media:manifest` (preview by default,
explicit administrator-backed apply and read-only batch status) and
`test:public` (acceptance of a production build). The latter uses the exported
`@carlinacms/cli/public-acceptance` utility with installation-owned routes,
privacy markers and byte budgets. See the platform's
[creation guide](https://github.com/lukaszliniewicz/carlinacms/blob/main/docs/create-site.md) and
[site upgrade guide](https://github.com/lukaszliniewicz/carlinacms/blob/main/docs/guides/upgrade-site.md)
for recipes and the limits of each check.

## Installation user maintenance

Run user maintenance from an implementation root so the command loads that
installation's environment, schema composition, authentication configuration,
and audited user service:

```sh
pnpm carlinacms users list
pnpm carlinacms users invite editor@example.com \
  --name "Site editor" --role editor
pnpm carlinacms users reset-password editor@example.com
pnpm carlinacms users set-role editor@example.com admin
pnpm carlinacms users suspend editor@example.com --reason "Access review"
pnpm carlinacms users unsuspend editor@example.com
```

`reset-password` generates a temporary password and shows it once. Use
`--password-stdin` when an operator-supplied password is required; passwords
are deliberately rejected as command flags so they do not enter shell history
or process listings. A reset revokes sessions and OAuth tokens, marks the
credential as temporary, and requires the user to choose a new password after
sign-in. Mutations write audit evidence with the `maintenance-cli` surface.
Use `--actor <active-admin-email-or-id>` to bind an accountable administrator
to an action; an email-link invitation requires that sponsor. The last active
administrator cannot be demoted or suspended.

## Implementation profiles

The default profile tracks the thin administration, API, media, discovery,
health, and SEO mounts copied into an implementation. It records SHA-256
baselines in `.carlinacms-profile.json` so upgrades can update unchanged
framework mounts while protecting site-owned changes.

```sh
pnpm carlinacms profile status
pnpm carlinacms profile adopt
pnpm carlinacms profile adopt --apply
pnpm carlinacms profile sync
pnpm carlinacms profile sync --apply
```

Both `adopt` and `sync` preview by default. Adoption protects every
pre-existing mount that differs from the installed template; it never assumes
that an unknown difference is safe to overwrite. Review `customized`,
`missing`, and retired entries explicitly. `sync` holds back, as `blocked`,
any new or updated mount that imports a `$lib` or `#lib` module the site lacks
and the profile does not provide. A generated site receives profile metadata
automatically.

## Guarded package migrations

Package installation never executes SQL. A migration uses three separate
steps:

```sh
# Read the installed manifests and the target database ledger. This is
# read-only and writes carlinacms-migration-plan.json.
pnpm carlinacms migrate plan

# After taking and restore-testing a real backup, bind its recoverable
# reference to the exact plan and database.
pnpm carlinacms migrate backup-receipt \
  --provider restic \
  --reference backup-20260726T020000Z \
  --completed-at 2026-07-26T02:00:00Z \
  --verified-at 2026-07-26T02:20:00Z \
  --restorable

# Execute only the reviewed digest.
pnpm carlinacms migrate execute \
  --approve <digest-printed-by-plan>
```

The database URL is read from `DATABASE_URL` after loading the site's `.env`
file. Use `--database-url-env <name>` or `--env-file <path>` when an
installation uses a different deployment convention.

Every non-empty package migration contains checksummed apply, preflight,
postflight, rollback, and post-rollback artifacts. Execution verifies the
installed package, plan digest, database fingerprint, ledger fingerprint,
backup age, restore verification, dependency order, and an advisory lock.
The ledger is written only after postflight succeeds. A failed apply attempts
and verifies its immutable rollback; if recovery fails, execution stops and
names the backup reference to restore.

Sites whose own historical journal already applied a package-owned shape
declare `adoptedMigrations` in `carlinacms.schema.json`. `migrate plan`
automatically prepares an adoption plan for unrecorded declarations.
Adoption runs the package postflight check and then records the ledger; it
never replays the apply SQL. An explicit rollback plan uses:

```sh
pnpm carlinacms migrate plan \
  --direction rollback \
  --ids @carlinacms/sveltekit:0001
```

Rollback planning rejects any migration that still has an applied dependent.
It requires a new reviewed plan and backup receipt just like forward
execution.

Some later migrations declare a checksummed **adoption aggregate** for a
complete evolved schema. The reviewed plan binds its covered identities and
artifact checksum. During adoption, the CLI runs every uncovered ordinary
postflight plus each active aggregate proof before it writes any new ledger
row, then records the selected identities in dependency order. A covered
identity must be included in the plan or already be present in the ledger;
the aggregate is an equivalent shape proof, never a silent history skip.
