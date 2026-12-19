# CarlinaCMS quality gates

Status: enforced policy with separately staged targets
Last reviewed: 2026-12-15

This policy applies to platform packages, the generated starter and installations.
Use one primary tool per concern. New findings fail; exact reviewed historical
debt may only shrink. A passing static gate does not establish runtime, browser,
database, provider, publication or deployment acceptance.

## Enforced static checks

| Concern | Check | Scope and limitation |
| --- | --- | --- |
| Svelte/TypeScript | `svelte-check --fail-on-warnings`, strict TypeScript | Package source; separate reference/generated site checks; supplemental tests/scripts/configuration and hidden routes |
| Semantic correctness | ESLint flat config, typed typescript-eslint, Svelte plugin | JS/TS/Svelte; promise safety; explicit server/browser globals; no blanket unsafe-any rollout |
| Formatting | Prettier and Svelte plugin | Product/configuration source; a touched historical file must be formatted |
| Unused files/dependencies/exports | Knip | Public package exports and explicit installation integration hooks remain entry points |
| Cycles and boundaries | dependency-cruiser plus package inventory | Runtime cycles, declarations/exports/layers, browser runtime imports of server/private/Node code; erased type-only edges are allowed |
| Workflows/shell | Pinned actionlint and ShellCheck | Workflow expressions, embedded shell and standalone shell files; scripts are analyzed, never executed |
| Documentation | Local relative file-link check | Markdown file targets in the repository; external URLs, anchor validity and Markdown style remain staged |

`pnpm quality:static` runs the zero-warning package/site gate and the shared
quality runner. `pnpm lint`, `pnpm format:check`, and `pnpm docs:check` are focused
checks. The [operator guide](../quality/README.md) describes installation,
exact baselines and diagnostics. Root and starter helpers are byte-identical;
installations own their copies and independent baselines after creation.

Use Node 22.13+ in the 22 line, Node 24, or Node 26+ for development and the pinned
pnpm version. Keep published package runtime requirements separate. Frozen installs
and exact tool versions are mandatory. The current stack is supported; adding
Biome/Oxlint/another formatter would duplicate enforcement without a demonstrated
benefit. Typed ESLint retains explicit project configuration because the package
workspace intentionally has a shared type project rather than one project per package.

Promise rules are `no-floating-promises`, `no-misused-promises`, and
`await-thenable`. Explicit `any` is reviewed at framework/legacy boundaries;
full `no-unsafe-*` adoption needs a measured cleanup slice. CLI JS currently gets
semantic lint and syntax checks, not complete `checkJs` typing. Uninstantiated
CLI templates are checked through generated packed consumers.

Environment rules cover package and nested installation server paths, `.server`
files and SvelteKit server routes, plus components/editor/diagrams and Svelte
sources. Shared contracts, configs and tests are not assumed browser-only.
Direct runtime boundary checks complement SvelteKit's full build; they are not
a proof of every transitive bundle dependency or safe SSR initialization.

Tool crashes, unexpected statuses, malformed results and missing required source
sentinels fail. A sentinel guards empty/narrowed ESLint/dependency analysis; it
is not proof that every intended file was analyzed. Clean TypeScript output and
empty Knip diagnostics are valid. Keep representative real-tool negative probes
alongside parser, baseline, inventory and distribution tests.

## Baselines and suppressions

A baseline identifies exact tool/version/rule/path/message/context/count plus
owner, reason, creation/review dates and removal condition. Line numbers may move;
unrelated dependency declarations must not affect fingerprints. Formatting hashes
whole files after Git-compatible CRLF-to-LF normalization.

New findings, increased counts, changed versions, expired reviews and stale entries
fail. A review expires only while its baseline lists a finding; an empty
baseline accepts nothing and never expires. Use `quality:report` for ignored diagnostics and `quality:prune` only after
fixing findings. Pruning cannot accept new debt or renew a review. Never regenerate
an acceptance baseline to obtain green output. Current measured counts belong in
the release record for that run, not permanent policy.

Creation feature profiles replace the default seed's baselines. When shared
source loses a finding, prune its resolved entry from every profile that carries
that source. Pruning one generated site does not update the other profile copies.

Narrow suppressions need the exact rule/path, evidence, owner, creation/review
dates and removal condition. Generated output, immutable SQL/journals and bounded
fixtures may be excluded explicitly; difficulty alone is not an exclusion reason.

## Current repository gates and release evidence

Direct-main CI runs the full static gate, tests, doctor, reference verification,
packing and a default clean generated consumer. Database jobs group migrations,
Booking, Payments, privacy and page content on MariaDB 11.8 and MySQL 8.4; an
expanded packed Calendar composition runs on both engines. The People
team-service suite runs in the `content` group on both engines. The CRM
private-directory suite runs in the `privacy` group on MariaDB only, because
its lock-wait probe reads `information_schema.INNODB_LOCK_WAITS`, which MySQL
8 removed; the matrix reads the server version and skips it on MySQL. Each command, and each page content test file,
receives a freshly owned schema. The enforced
browser suite runs the reference site's editor main path in Chromium against a
disposable MariaDB schema through `pnpm browser:verify`, as the `browser` job
of `pnpm ci:local` and of the hosted workflow. See [verification](verification.md) for commands, trigger conditions,
database safety and cleanup requirements; dated CI results belong in the
release record for that run.

The protected `release:verify` command covers static, default packed starter,
platform tests and reference verification. It is not every optional profile,
provider or domain runtime proof. Preserve exact source, clean/dirty status,
tarball hashes, engine/configuration, results and cleanup for affected scopes.
A workflow edit passing actionlint is not proof that the hosted job passed.

Generated sites run `pnpm test:public` after the production build, using
installation-owned routes and decoded-byte budgets in `quality/public-site.json`.
The shared checker covers SSR headings, distinct search metadata, canonical paths,
locale alternates, indexability, anonymous private-data exclusion and assets
declared by SSR. It is not a complete hydrated waterfall, browser accessibility
test or field-performance result. Keep the desktop/mobile, locale, theme,
keyboard and disposable editor-save matrix in `quality/browser-scenarios.json`;
record actual execution separately. See the [creation guide](create-site.md)
and the [site upgrade guide](guides/upgrade-site.md).

## When to run what

Gates run at three points, and hosted CI, not a local run, is the full gate.
Each point proves something the earlier ones cannot, so none is skipped; the
expensive suites run once per push instead of once per edit.

| When | Run | Leave to CI |
| --- | --- | --- |
| While editing | Focused ESLint and Prettier on touched files, affected tests, `pnpm check` when types or imports change | Anything that packs or builds |
| Before committing a work package | `pnpm quality:static`, `pnpm test`, the package's own database test files on one engine, `pnpm browser:verify` for an interface change, the independent review | `reference:verify`, `packages:verify`, `starter:verify`, the second database engine |
| After pushing | Hosted CI on `main`: doctor, static, tests, `reference:verify`, packing, the default and full packed consumers, every database group on MariaDB 11.8 and MySQL 8.4 | |

Run the packed and reference verifiers locally as well when a package changes
what only they exercise: the CLI, the starter template or a recipe, package
exports or published files, build configuration or route mounting. Their loop
through CI is slow. Run them, too, to reproduce a CI failure. Packing replaces a
shared artifact directory, so packed consumers run sequentially.

`pnpm ci:local` runs the hosted CI jobs on this machine, with rootless
Podman providing the MariaDB and MySQL containers. While hosted CI is
unavailable, it is the full gate.

Push when a work package is committed, or several together; CI cancels a
superseded run on `main` and verifies the tip. Watch the run in the background
(`gh run watch <id> --exit-status`) and read its result before the next push. A
red `main` is fixed before anything else lands. A ledger entry names the gates
that ran locally; a CI failure after the push gets an entry of its own.

Publication runs static, tests, `starter:verify` and `reference:verify` again in
its own workflow. A release needs a green CI run on the commit it versions, not
a local repeat.

Do not mistake a file-only lint run for the graph-wide gate: typed diagnostics
can change when imports change. The shared lint cache hashes the
source/configuration input set. Knip and dependency-cruiser retain full graph
analysis at acceptance. The root Prettier run skips
`packages/cms-cli/template/**`, so format an edited template or overlay file with
`prettier --config packages/cms-cli/template/site/.prettierrc.json --ignore-path
/dev/null` before a starter verifier run; otherwise only the generated site's
format gate sees it. Do not add tests that merely restate trivial
implementation; test observable failure, invariant or lifecycle behavior.

## Staged targets

These are adoption milestones, not currently enforced CI claims:

| Concern | Target and adoption condition |
| --- | --- |
| Coverage | Vitest V8 with explicit product inclusion and measured baseline; unimported files count |
| Mutation | Stryker on selected critical branches after coverage baseline |
| Browser/accessibility | Enforced subset: the reference site's Chromium Playwright/axe suite (`pnpm browser:verify`, the `browser` job of `pnpm ci:local` and of the hosted workflow). Still staged: a reusable suite for generated sites and the Firefox/WebKit matrix |
| Performance | Production-build Lighthouse/bundle budgets plus real field measurements |
| Documentation | Markdown style, anchors and cached external links |
| Security | Production dependency audit, OSV/SBOM, one SAST lane and secret scanning |

After the first coverage cleanup milestone, initial floors remain 75% repository
lines/statements/functions, 65% branches, 90% changed-code lines/functions and
80% changed branches. Critical auth/permissions/projection/migration/media/operation
code starts at 90% lines/functions and 85% branches. Raise floors in reviewed
five-point steps toward 85%/80% global and 95%/90% critical; do not lower them to
merge. Only generated/declaration output, fixtures, immutable SQL with execution
proof, verified thin mounts or dated unreachable-code removal plans are excluded.

Focused fast-check invariants run at least 100 cases; scheduled critical runs
use 1,000. Retain seed/path on failure. Mutation adoption starts at 60%, ratcheting
toward 80%; surviving permission/redaction/migration/media-safety mutations need
review regardless of aggregate score.

## Browser and runtime acceptance

Changes affecting UI require actual parent-owned interaction checks: public,
auth/admin/editor, save/reload/conflict/lifecycle, keyboard/focus, 320px,
representative desktop, 200% zoom and declared themes. Check anonymous HTML and
SvelteKit data for editorial leakage, media fallback, and console/hydration errors.
Use focused visual comparisons, not blanket snapshots of dynamic sites.

The enforced suite (`apps/reference-site/tests/e2e/`, run by
`pnpm browser:verify` against a disposable MariaDB schema and the production
build) covers the editor main path on the reference site: temporary-password
sign-in, media upload, page creation, text and block editing, hero image
choice, translation edit, publishing both pages and reading them back
anonymously. It also runs axe on the sign-in page, dashboard, page list, page
editor, translation view, media library and a public page (serious and
critical violations fail, apart from the entries baselined in the spec with
rule id and reason), checks the block palette by keyboard, asserts no
horizontal page scroll at 320px on the dashboard and page editor, and smoke
tests the Polish interface. Known product defects it cannot yet pass are
marked `test.fixme` in the spec with a comment, not hidden.

Consent changes additionally exercise native no-JavaScript forms, exact notice
version/locale, necessary-only zero-state GET, immutable catalogue publication,
stale locks, no public/private leakage and provider-network gating. Guest/media
surfaces need entitlement, no-store and noindex checks. Provider metadata and fake
adapters do not establish real provider calls or delivered messages.

Performance targets are LCP <=2.5s, INP <=200ms and CLS <=0.1 at field p75. Lab
runs indicate regressions; they do not establish field percentiles. Measure route
JS/CSS/fonts/media and consequential database/worker changes with representative
workloads rather than empty fixtures.

## Publication and deployment

Package release retains packed artifact/consumer and scoped fresh/upgrade/
adoption/rollback evidence, immutable integrity/tag checks, and a separately
protected publication after the version commit lands.

Installation deployment requires its own doctor/check/test/build, target-bound
migration approval, restore-tested backup, all application/webhook/scheduler/worker
writers fenced through completion/recovery, browser smoke, service/queue health
and rollback receipt. A migration advisory lock does not fence application DML.
No local static, test, packing or preparation command authorizes live mutation.

## Primary references

- [Typed linting and project configuration](https://typescript-eslint.io/packages/parser/)
- [Supported tool versions](https://typescript-eslint.io/users/dependency-versions/)
- [Svelte lint](https://github.com/sveltejs/eslint-plugin-svelte)
- [Svelte formatting](https://github.com/sveltejs/prettier-plugin-svelte)
- [Knip entry points](https://knip.dev/explanations/entry-files)
- [Dependency rules](https://github.com/sverweij/dependency-cruiser/blob/v18.4.0/doc/rules-reference.md)
- [Vitest coverage](https://v4.vitest.dev/guide/coverage)
- [Playwright accessibility](https://playwright.dev/docs/accessibility-testing)
