# Static quality gates

Run `pnpm quality:static` before committing. It runs the zero-warning Svelte
check, supplemental TypeScript checking, typed ESLint with Svelte rules, Knip,
dependency-cruiser, Prettier, actionlint, ShellCheck and local Markdown file links. Existing tests, builds,
packed-consumer checks and database checks remain separate requirements.

Use Node 24.15 or newer within 24.x, or Node 26 or newer for the development
tools. CI uses Node 24.
Install dependencies with the frozen pnpm lockfile. On Linux x86_64,
`bash quality/install-tools.sh` installs checksum-pinned actionlint 1.7.12 and
ShellCheck 0.11.0 under `.temp/quality-tools`. Other platforms need those same
versions on PATH. CI invokes the installer explicitly. The JavaScript tools
are exact development dependencies; CMS package versions are independent.

## Scope and rules

- Svelte/TypeScript package and site checks fail on warnings. Supplemental
  TypeScript checking includes tests, verification scripts, configuration and
  `.well-known` routes, which TypeScript's ordinary glob expansion skips.
- ESLint checks JavaScript, CLI code, TypeScript and Svelte. Typed rules reject
  floating promises, misused promises and awaiting non-promises. Explicit `any`
  is not a blanket rollout prohibition: existing framework boundaries need
  separate review. JavaScript receives semantic lint and syntax checking;
  this rollout does not claim complete `checkJs` typing of legacy CLI code. Explicit
  environment rules reject browser-only globals in server paths and Node globals
  in components/editor/diagrams and Svelte source, including globalThis access.
- Knip treats published package exports as entry points. Do not delete a public
  API just because this workspace has no consumer. Site application, registry,
  operation-composition and auth-CLI modules are explicit integration entry points;
  their exported hooks are preserved for installation consumers. Knip ignores
  only dependencies a site must declare but never imports itself:
  `dependency-cruiser`, whose manifest-resolved CLI the shared runner invokes
  dynamically; Sharp, which must resolve its platform binary from the site's
  own install (without it the packed production OpenAPI endpoint returned
  500); `@opentelemetry/api`, which SvelteKit's adapter-node build imports as
  its optional peer; and, in a generated site, `@better-auth/oauth-provider`,
  `prosemirror-model` and `prosemirror-state`, which the server build compiles
  from the platform packages. Remove an entry when its requirement goes. The
  maintainer owns these exceptions, created 2026-09-23 and moved from the
  unused baseline to Knip's configuration on 2026-12-16; review due 2027-06-16.
- dependency-cruiser rejects runtime cycles. Type-only cycles are not runtime
  initialization cycles. Browser runtime imports of server/private modules and
  Node built-ins fail; erased type-only dependencies remain allowed. Platform manifests supply the package inventory;
  additional checks enforce declarations, public exports and package layers.
- Prettier and its Svelte plugin are the single formatter. Generated output,
  dependencies, immutable migration SQL/journals, CLI-owned schema manifests, profile receipts, lockfiles
  uninstantiated platform templates and Markdown documentation are excluded.
  Documentation formatting, anchors and external links remain staged. Relative
  Markdown file targets are checked without executing code or fetching URLs. Generated starters are
  checked as actual consumers. The platform owns template formatting.
- actionlint checks workflow expressions and embedded shell. ShellCheck also
  checks standalone `.sh` and shell-shebang files under scripts/ops/deploy/quality.
  These commands never execute deployment scripts or migrate a database.

## Historical findings

The line-scoped `no-control-regex` suppression on `CONTROL_CHARACTER` in
`packages/cms-core/src/mail-delivery.ts` is intentional header validation:
the expression rejects C0/DEL bytes to prevent header injection. Owner:
maintainer; created 2026-10-08; review due 2027-01-08. Remove it only when an
equally explicit, tested control-byte validator replaces that expression.
This does not suppress other expressions or accept new findings.

`quality/baselines/*.json` is reviewed historical debt, not a numerical allowance.
Each entry identifies the exact tool/rule/path/message and occurrence count.
Lint/type diagnostics include adjacent source context in their fingerprint;
unused dependency findings record their own exact manifest declaration, avoiding
changes from unrelated neighboring dependencies;
line numbers may move. Formatting compares and hashes the entire file with CRLF normalized to LF,
matching Git text checkout normalization. An edited file must be formatted. Tool failures, malformed output, new findings,
expired reviews and stale entries fail the gate. A review expires only while
its baseline still lists a finding: an empty baseline accepts nothing, so its
date never fails the gate. Tool upgrades require explicit baseline review
because each baseline records the exact tool versions.

Every baseline records an owner, creation/review dates, reason and removal
condition. Those fields apply to every listed exact finding. Extending a
review requires evidence and a reviewed commit.
No command automatically accepts new debt.

ESLint and dependency-cruiser must report the required quality runner source
sentinel. This rejects empty/narrowed analysis, but does not prove full file coverage.
Clean TypeScript stdout and empty Knip diagnostics remain valid.

Use `pnpm quality:report` to write diagnostics to ignored `.quality-reports/`.
This is diagnostic mode, still returning failure for unaccepted findings.
After correcting findings, run `pnpm quality:prune` to remove stale entries.
Pruning refuses to add findings, increase counts, change versions or bypass
expiry. Format touched files with `pnpm exec prettier --write <files>` and prune
again. Never regenerate a baseline merely to get a green check.

`pnpm lint`, `pnpm format:check` and `pnpm docs:check` provide focused gates. The pure baseline,
collector and inventory tests live in the platform repository. Gate adoption
also requires disposable real-tool negative probes; a passing baseline matcher
alone does not prove that the analyzers run or cover the intended files.

## Distribution

These small tooling files are vendored from the platform into installation
repositories and the generated starter. They are installation-owned after
creation. Updating them does not update installed CMS packages or deploy a site.
Keep each installation's baseline separate. New starter profiles must be checked
against packed packages; workspace links alone are not distribution evidence.
