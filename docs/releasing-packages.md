# Releasing CarlinaCMS packages

CarlinaCMS packages are immutable public npm packages published under the
`@carlinacms` scope on npmjs (`https://registry.npmjs.org`). Ordinary pushes
and dependency installation never publish packages or change a production
database. Publication happens only through the manually dispatched
`Publish CarlinaCMS packages` workflow, which authenticates to npm by
trusted publishing (GitHub Actions OIDC): no registry token is stored in
the repository or in GitHub secrets, and provenance attestations are
generated automatically for packages published that way.

## One-time provisioning

Before the first release, a maintainer must:

1. confirm the maintainer's npm account owns the `@carlinacms` scope on
   npmjs, and that the public source repository is
   `lukaszliniewicz/carlinacms`;
2. create the GitHub `package-release` environment and add required reviewers
   where the repository plan supports them. The publish workflow runs in
   this environment, and each package's trusted publisher names it;
3. for each publishable package, configure npm trusted
   publishing on npmjs: open the package's settings, add a trusted
   publisher, choose GitHub Actions, and enter the GitHub owner
   `lukaszliniewicz`, the repository `carlinacms`, the workflow file
   `publish-packages.yml`, and the environment `package-release`. One
   trusted publisher entry is per package; configuring one package does
   not configure the others;
4. bootstrap the first public version of each package. Trusted publishing
   is configured per package, so a package that does not exist on npmjs
   yet must be created first: where npmjs offers trusted-publisher
   creation for a new package name, use that and let the first workflow
   run publish version 0.8.2; otherwise publish that first version once by
   hand from a maintainer's logged-in npm session
   (`npm publish <verified archive> --access=public`, outside CI, with the
   credential never written to the repository), then configure its
   trusted publisher. Every later version must come through the workflow;
   a hand-published later version would not carry the trusted-publishing
   provenance the release process relies on.

## Adding a package to the train

npm attaches a trusted publisher only to a package that already exists on the
registry, a new trusted publisher must complete a successful publish within
48 hours or it expires, and `npm trust` needs a maintainer's two-factor
confirmation, which no token can give. So the first release that contains a
new package needs a maintainer, once, shortly before the publish workflow is
dispatched:

1. Sign in on a machine with npm 11.15 or newer: `npm login`, then
   `npm whoami --registry=https://registry.npmjs.org`. Run the remaining
   commands from a directory whose `.npmrc` does not map `@carlinacms`.
2. Create the package on the registry without publishing its code. In an
   empty directory, write a `package.json` with only the package's `name`,
   `"version": "0.0.1-bootstrap"`, `"license": "MIT"` and
   `"publishConfig": { "access": "public" }`, then run
   `npm stage publish --tag stage --registry=https://registry.npmjs.org`
   (npm refuses a prerelease without a tag). For a package
   that does not exist yet, npm creates a public placeholder version
   `0.0.0-stage` and holds `0.0.1-bootstrap` for approval, unpublished.
   Reject it (`npm stage list <name>`, then `npm stage reject <id>`); the
   placeholder stays and is all the registry needs. Where staging is not
   available, set the version to `0.0.0-stage` and run
   `npm publish --tag stage --access public` instead.
3. Connect the package to the workflow:
   `npm trust github <name> --file publish-packages.yml --repo lukaszliniewicz/carlinacms --env package-release --allow-publish -y --registry=https://registry.npmjs.org`,
   and confirm with the passkey. `npm trust list <name>` must then show
   `publish-packages.yml`.
4. Dispatch the publish workflow within 48 hours of step 3, so its first
   publish validates the new trusted publisher. If the configuration expired
   first, revoke it (`npm trust revoke <name> --id <id>`) and repeat step 3.
   A run that fails on the new package has published the others already;
   rerunning it after the fix skips them because their integrity matches.
5. After the release, optionally deprecate the placeholder
   (`npm deprecate <name>@0.0.0-stage "Placeholder; install a release version."`)
   and set the package's publishing access to "Require two-factor
   authentication and disallow tokens", which leaves trusted publishing
   working.

The package's real versions all come from the workflow, with provenance.

No registry credential is committed or stored as a GitHub secret, and
readers install exact versions from the public registry anonymously.
Deployment credentials for installations stay in those installations' own
secret stores. If a trusted publisher is missing, `npm publish` in the
workflow fails closed and nothing is published.

## Prepare a release

Every publishable change includes:

```sh
pnpm changeset
```

The GitHub changelog adapter resolves commit and contributor metadata while
versioning and requires `GITHUB_TOKEN`, even though the source repository is
public. `pnpm release:version` stops before changing any file when the
variable is unset. With an authenticated GitHub CLI:

```powershell
$env:GITHUB_TOKEN = gh auth token
```

or in a POSIX shell:

```sh
export GITHUB_TOKEN="$(gh auth token)"
```

Do not print the token or write it to the repository. Remove the temporary
environment variable after versioning.

From an up-to-date, clean `main`, create a branch, run
`pnpm release:version`, review the result, run `pnpm release:verify`, and open
a pull request with the synchronized version change once the applicable scoped
gates below pass. The command requires at least one pending changeset:
Changesets 3 exits with status 1 when there is nothing to version. Merge the
version pull request after CI, then publish from `main`. The version command:

1. advances the complete fixed release train;
2. generates changelogs;
3. synchronizes exact internal and workspace versions;
4. updates module engine ranges and the runtime engine constant;
5. refreshes the lockfile.

Release notes must describe site source, configuration, environment, protocol,
and migration compatibility. Include `Migration: None` when applicable.

When the train is versioned, a package migration new to it has its
`introducedIn` set to the release version, because the distribution test
requires an entry absent from `tests/fixtures/released-migration-manifests.json`
to be introduced at its package's current version. After a train is published,
refresh that fixture from the new release tag with each schema owner's migration
ids, so the next train's entries are recognised as new; until then the recorded
ids stay at the previous release.

## Verify artifacts

Run:

```sh
pnpm release:verify
```

This packs every publishable package, inspects the tarball manifests and file
lists, and installs those tarballs into a clean generated starter outside the
pnpm workspace. It then runs CarlinaCMS doctor, migration drift validation,
type checks, tests, and production builds for the starter and generic
reference consumer. Each affected installation verifies the same candidate
through an isolated packed/prerelease dependency update before deployment.

This default command is not the complete optional-module release matrix.
Booking/Payments/Calendar changes additionally require their relevant generated
profiles and disposable MariaDB 11.8/MySQL 8.4 migration/runtime checks from
[quality gates](quality-gates.md). A fresh source run is mandatory; the current
publication workflow does not automatically enforce that entire matrix.
Record missing checks as blocked/not run instead of treating default-starter
success as proof of the booking stack.

Both starter verifiers repack into `artifacts/packages`, replacing previous
output. Run them sequentially and preserve any artifact set needed by another
consumer first. The manifest records per-package SHA-256 and `source.commit` /
`source.dirty`. A dirty build may support local development, but its commit does
not capture the uncommitted source. A release candidate must retain exact source
and artifacts; older manifests without source metadata have unknown provenance.
A local tarball's version label never proves equality with the published
release of the same version.

Run release-tag verification only for a published version commit after its
annotated tags have been created and pushed. Never move existing release tags
to an unreleased `HEAD` to satisfy that assertion.

Passing against workspace links alone is not a release gate.

### The archives are the release

An archive is a gzip file around a tar stream, and two Node versions can gzip
the same tar stream to different bytes. A repack is therefore a different
artifact even when every file inside it is identical, and an installation that
pins archive bytes cannot treat the registry's integrity hash as interchangeable
with the archive it verified. Publication consequently never packs: it uploads
the archive files that `pnpm packages:verify` and `pnpm starter:verify` proved.

`pnpm release:archives` checks an archive set without any registry request. It
rereads every file and fails unless:

- `manifest.json` records a clean working tree and the checkout's `HEAD`;
- the set is the complete current release train, all at the manifest's release;
- every archive's SHA-256 equals the manifest's, and its own `package.json`
  names the package and version the manifest claims;
- the directory holds no archive the manifest does not list.

It prints `archive-set-sha256=<digest>`, the SHA-256 of the `sha256sum` lines of
the set sorted by file name. For a directory of retained archives, the same
digest is `sha256sum *.tgz | sha256sum`. Pass `--expect-set-digest <digest>` to
fail unless the set matches, and `--directory <dir>` to check a retained set
elsewhere.

## Publish

After the verified version commit is present on `main`, a maintainer manually
dispatches the package publication workflow. The `package-release`
environment and typed `PUBLISH` input protect the operation. There is no
publisher token: the job requests an OIDC token (`id-token: write`), npm
exchanges it for short-lived publishing credentials under each package's
trusted-publisher configuration, and provenance is generated automatically.
Do not add a token secret or pass one to `npm publish`. Trusted publishing
needs npm CLI 11.5.1 or newer on Node 22.14 or newer; the job packs on
Node 24 and upgrades npm in the job when the runner's npm is older.

The workflow runs the same gates as `pnpm release:verify`, in order:
`quality:static`, `starter:verify`, `test` and `reference:verify`. `starter:verify`
packs the archives once, on Node 24, and installs those exact files into the
generated starter. The workflow then pins their digest, confirms it again after
the remaining gates, and runs
`scripts/publish-package-artifacts.mjs --expect-set-digest <pinned digest>`.
That script rereads and rechecks the set, and for each archive:

- skips it when the registry already holds the same integrity, so a rerun after
  a partial failure is safe;
- fails when the registry holds the version with different bytes, because
  published versions are never overwritten and a defective release is replaced
  by a new version;
- otherwise runs `npm publish <archive file>`, which uploads the file as it is,
  and then reads the registry's `dist.integrity` back and fails unless it equals
  the SHA-256-verified file's SHA-512.

The registry is passed on the command line (`https://registry.npmjs.org`),
and the packages declare `access: "public"` with no registry override, so a
local `.npmrc` cannot redirect a publish. Publication runs on Linux in the
workflow; the script is not supported from Windows.

The workflow's optional `retained_archive_digest` input takes the digest of
archives retained from an earlier local pack. The run fails before the remaining
gates unless the archives it packs on the runner have exactly that digest, so
the registry holds the retained bytes or nothing. A different digest means the
runner's Node produced different gzip bytes (the tar contents are then compared
by hand before accepting the runner's archives or repacking locally on the
matching Node); it never publishes silently.

After publication the workflow runs Changesets' idempotent tag pass
(`changeset git-tag`). This safely preserves tags that already exist while
creating any missing package tags.

GitHub Actions checks out a workflow-dispatch commit in detached-HEAD mode.
The workflow configures a dedicated local Git identity before Changesets
creates annotated tags; Changesets otherwise reports a tag attempt without
surfacing a missing-identity failure.
The workflow therefore pushes the complete local tag set with
`git push origin --tags`; `--follow-tags` without an explicit branch ref does
not reliably push newly created tags from that checkout. The final
`verify-release-tags.mjs` gate proves that every publishable package has an
annotated remote tag pointing to the exact release commit.

## Installation rollout

Dependabot opens one grouped `@carlinacms/*` update pull request in each site.
The site CI runs doctor, check, test, build, and applicable migration tests.
Merging that pull request still does not migrate or deploy production unless
the installation's separately authorized deployment workflow is invoked.
