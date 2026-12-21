# Scoped verification

Run commands from the platform root against the final source/artifact. Record
engine, configuration, passed/failed/not-run results and cleanup. Historical test
counts and workspace symlinks do not establish current distribution acceptance.
The [quality policy](quality-gates.md) governs static, browser and release gates.

## Platform and packed consumers

| Changed scope | Required commands |
| --- | --- |
| Platform source | `pnpm quality:static`, focused regressions, `pnpm test` |
| Package exports/dependencies/templates | `pnpm packages:verify`, `pnpm starter:verify`, `pnpm starter:verify:kit2` |
| Reference integration | `pnpm reference:verify` (schema drift, check, test, build, server chunk imports) |
| CRM/Consent/Booking/Payments/Stripe/Calendar profiles | Matching `pnpm starter:verify:<profile>` |
| Recipe public routes (booking page, payment, returns, Stripe webhook, privacy submit, abuse challenge) | `pnpm vitest run tests/unit/recipe-route-` (part of `pnpm test`), then the matching profile verifier |
| Complete default release preparation | `pnpm release:verify` plus affected optional/domain commands |

Supported profile commands match [recipes and creation profiles](architecture/creation-profiles.md).
`pnpm starter:verify:kit2` builds the packed starter as a SvelteKit 2.70.1 site
with adapter-node 5.5.7, proving the packages on the other major of their peer
range.
`pnpm starter:verify` also builds every former profile by `carlinacms add`ing
its recipes one at a time (and the full one in reverse order) and requires the
tree to equal direct `create --with` output, with `doctor`'s recipe check
passing; it touches no database. The default verifier also starts the
generated site under `vite dev` and opens `/admin/login` in Playwright's
Chromium, which `pnpm exec playwright install chromium` provides. The expanded
profile verifiers check the production build and open the generated admin the
same way with the profile's validated environment, because the development
module graph resolves server imports differently.
Default/expanded starter verifiers repack into `artifacts/packages`; run
sequentially and preserve any previously accepted artifact set. Consumers install
all selected CMS dependencies from tarballs and prove exact adoption and boundaries.
Full Calendar composition acceptance does not prove every omitted profile.

To verify an existing release without repacking, supply its trusted manifest and
tarball directory to the default or an expanded profile starter verifier:

```sh
CARLINACMS_VERIFICATION_ARTIFACTS_DIR=/absolute/release-directory pnpm starter:verify
CARLINACMS_VERIFICATION_ARTIFACTS_DIR=/absolute/release-directory pnpm starter:verify:crm-consent-booking-payments-stripe-checkout-calendar
```

It validates the inventory and every tarball's SHA-256 before extracting or running
the consumer. Retain the original and published hashes separately: line endings
and gzip versions can change archive bytes even when the canonical payload is
identical. Verify registry integrity and source tags, compare payloads, then accept
the actual published bytes through this consumer check.

Publication itself uploads the archives that `starter:verify` proved and compares
the registry's integrity with them; see
[releasing packages](releasing-packages.md#the-archives-are-the-release).

## Database domains

The matrix runner provisions a fresh owned schema for each allowlisted command:

```sh
DOMAIN_TEST_DATABASE_URL=<loopback-test-url> node scripts/verify-domain-matrix.mjs
DOMAIN_TEST_DATABASE_URL=<loopback-test-url> DOMAIN_TEST_GROUP=migrations node scripts/verify-domain-matrix.mjs
```

Groups are `migrations`, `booking`, `payments`, `privacy`, and `content`. Both
MariaDB 11.8 and MySQL 8.4 are required for changed database contracts; hosted
CI runs both, so a local run may use one. The runner reads the connected
server's version and skips a verifier whose `engines` list excludes it:
`crm:verify:mariadb` (`privacy`) is a MariaDB-only entry, so MySQL still runs
that group's other verifiers. The
supplied schema is connection context, not the schema mutated by the owned
command. The `content` group runs each `tests/database` file in a schema of its
own, because each file migrates an empty schema and refuses one that has
tables.

A disposable local server is enough for a local run. MariaDB logs "ready for
connections" twice; the second time it listens on TCP:

```sh
podman run -d --rm --name carlina-verify -p 127.0.0.1:33391:3306 \
  -e MARIADB_ROOT_PASSWORD=root -e MARIADB_ROOT_HOST=% -e MARIADB_DATABASE=test \
  docker.io/library/mariadb:11.8
DOMAIN_TEST_DATABASE_URL=mysql://root:root@127.0.0.1:33391/test \
  DOMAIN_TEST_GROUP=content node scripts/verify-domain-matrix.mjs
podman stop carlina-verify
```

| Contract | Standalone command and variable |
| --- | --- |
| Package SQL | `MIGRATION_TEST_DATABASE_URL=<url> pnpm migrations:verify` |
| Calendar range migration | Same variable with `pnpm calendar:verify:database` (included in the migrations matrix) |
| Public protocol | Same variable with `pnpm public-protocol:verify:database` |
| Page content | The matrix's `content` group, or the same variable with `pnpm content:verify:database tests/database/<file>`, one file per fresh schema (site baseline, stale-lock refusal, media usage of live pages, history and revert, page media saves, idempotent request replay, the Better Auth 1.7 site migration and the OAuth refresh-token race) |
| Consent | Same variable with `pnpm consent:verify:database` and `pnpm consent:verify:runtime` |
| Booking | `BOOKING_TEST_DATABASE_URL=<url> pnpm booking:verify:runtime`; database verifier uses `MIGRATION_TEST_DATABASE_URL` |
| Joined Booking/Payments/Stripe | `MIGRATION_TEST_DATABASE_URL=<url> pnpm booking-payments:verify:runtime` (`stripe-checkout:verify:runtime` aliases it) |
| Payments | `PAYMENTS_RUNTIME_DATABASE_URL=<url> pnpm payments:verify:runtime` and `pnpm payments:verify:reconciliation`; SQL uses `MIGRATION_TEST_DATABASE_URL` |
| CRM | `MIGRATION_TEST_DATABASE_URL=<url> pnpm crm:verify:mariadb`; the matrix's `privacy` group, MariaDB only |
| People team service | `MIGRATION_TEST_DATABASE_URL=<url> pnpm people:verify:mariadb`; the matrix's `content` group, both engines |
| ALTCHA | `MIGRATION_TEST_DATABASE_URL=<url> pnpm altcha:verify:runtime` |
| Booking mail recovery | `BOOKING_MAIL_TEST_DATABASE_URL=<url> pnpm booking-mail:verify:runtime` |
| Scheduled mail/settings | `BOOKING_SCHEDULED_TEST_DATABASE_URL=<url> pnpm booking-scheduled-mail:verify:runtime` |

Use fresh empty loopback schemas named with a `test`/`verify` marker, valid TCP
port and scoped DDL/DML/trigger privileges. Most Booking/joined suites require
the whole schema empty; narrower namespace guards are not permission to reuse
unrelated data. Any separate worker `DATABASE_URL` must identify that exact schema.
Errors must not print credentials.

Default starter `STARTER_DATABASE_URL` is validated before packing and permits
only fresh empty loopback test/verify targets. It checks emptiness before packing
and again before migration. With it set, the verifier also scripts the
four-command first run (scenario A): `pnpm run setup` prepares the schema
(initial migration, migrations, baseline and seed, administrator), is repeated,
and the built site is then served from it, an administrator signs in, passes
the temporary-password gate, publishes an edit and an anonymous visitor reads
it. It does not start the starter's `compose.yaml` database. Provision the
schema fresh and dispose of it afterward. Expanded `CRM_STARTER_TEST_DATABASE_URL` uses
an empty external test schema or a task-owned MariaDB container when unset. The
verifier removes its container but leaves an external schema populated.

The dedicated mail verifier instead needs one synthetic accepted dispatch with a
completed job and no active work. It restores that dispatch/job after nine fake
provider recovery cases. Never use a real guest's dispatch or confuse fake SMTP
proof with delivery. Scheduled-mail proofs likewise use synthetic identities.

## Migration acceptance

Fresh apply, supported upgrade, exact history-free adoption, deliberate catalog
drift rejection, guarded rollback and cleanup are separate evidence classes.
Every preflight/postflight/adoption/post-rollback validator emits exactly one typed
aggregate result row. Reject missing or multiple candidates; selecting the last
`ok` row can accept an embedded predecessor oracle. Diagnostic sets use distinct
aliases. Preflight/post-rollback must reject an already-applied successor shape.
A temporary guard table gives its guard column a `PRIMARY KEY`: MySQL's
`sql_require_primary_key` rejects the table without one, and several released
migrations predate that rule.

Execute real catalogs and SQL validators that throw. Preliminary failure may
start guarded recovery; final validation must succeed before completion is
reported. Destructive rollback inspects a locked snapshot and retains writer
locks through conditional DDL. Prove unsafe non-empty rollback changes no shape
or data on both engines. Applied SQL and checksums are immutable.

Calendar v2 adds nullable publication interval evidence. Legacy unknown intervals
survive upgrade and cannot authorize cancellation. Rollback preserves unknown-only
rows but rejects any recorded range evidence. Its aggregate v2 oracle validates
the complete Calendar namespace, rather than just the added columns.

## Runtime invariants

Booking proves half-open dates, resource-row serialization, exact replay/conflict,
concurrent commands, ID failures, active-block protection and audit rollback.
Pricing changes also require deterministic/property tests for bounded, exact,
JSON-safe, immutable and locale-independent snapshots. Discounts cannot hide an
unrepresentable subtotal. Later public/payment/channel flows need their joined
runtime evidence as well.

Payments proves exact receipt/provider evidence, collection concurrency,
settlement/failure/refund/dispute transitions, immutable audit, reconciliation,
lost-completion replay, lease/retention fencing and cleanup. Consent proves exact
published tuples, current-document locks and two-connection contention, key-ring
rotation/reprotection, replay, legal hold, export and dependent-before-finalizer
privacy behavior. Core capability and registry invocation boundaries are tested
through real compositions, not only service mocks.

Media/public-protocol/worker changes need realistic failure and ownership
boundaries in addition to static checks. A fake provider or fixture benchmark
supports only that bounded boundary. Installation providers, browser interaction,
external delivery, protected publication and live deployment remain separate.
