# __SITE_NAME__

This repository contains site-owned code for a CarlinaCMS installation.
Engine and reusable module source stay in the CarlinaCMS platform repository
and are consumed as exact package versions.

## Start

The `@carlinacms/*` packages are published on the public npm registry, so
`pnpm install` needs no registry credential. Docker is needed for the local
database.

<!-- first-run:start -->

```sh
pnpm install
pnpm run setup --email you@example.com
pnpm dev
```

<!-- first-run:end -->

`pnpm run setup` is this site's own script; a bare `pnpm setup` is pnpm's
command for its own installation. It writes `.env` (a random auth secret, the
`compose.yaml` database and `./var/media`), starts that database, generates the
initial Drizzle migration, applies it, creates the site baseline and seed
content, and creates the first administrator, whose email it never invents. It
prints a one-time password; sign in at `/admin/login` and choose a new one. Every
step can be repeated, and it refuses a database that is not on this machine.
Review and commit `drizzle/` before you deploy: it is this site's migration
history. Package installation and CarlinaCMS tooling never mutate a
production database automatically.

Before the first commit, also run `pnpm carlinacms:doctor`,
`bash quality/install-tools.sh`, `pnpm quality:static` and `pnpm test`.

On the full tier, build and run the production server with:

```sh
pnpm build
pnpm start
```

`pnpm start` loads `.env` when it exists, so the database and auth settings
are present and `/healthz` can report readiness. A plain `node build` does not
load `.env`. A static-tier site has no server to start; `docs/static-hosting.md`
describes where its build goes.

Pages, navigation, settings, redirects and images live in `content/*.json`
(see `docs/content.md`); check them with `pnpm content:verify`. A site created
with `--tier static` builds them into plain files for a static host, with no
database or server (see `docs/static-hosting.md`); `pnpm run setup` is for the
full tier.

The development example intentionally uses that content as a fallback,
loopback URLs, and no database until `pnpm run setup` has run. Start production
configuration from `.env.production.example` instead, write it to the untracked
`.env`, and replace every placeholder. The `--site-url`, `--country-code`, and
`--mail-from` generation options populate production identity; they do not
make local development cookies point at the public hostname.

Customize `src/lib/site`, `src/routes`, `src/app.css`, and `static`. Add
reusable modules as exact `@carlinacms/module-*` dependencies and register
them explicitly in `src/lib/site/registry.ts`. List a private module's server
contribution in `src/lib/site/server/selected-contributions.ts` and its screen
components in `src/lib/site/selected-admin-screens.ts`. Keep
`src/hooks.server.ts` as the thin `createSiteHandle` mount; runtime request
behaviour belongs to the engine package. It also refuses forms sent from other
sites, in place of SvelteKit's own check, which `csrf: carlinaCmsCsrf` in
`vite.config.ts` switches off: never remove one without the other.

A feature that exists only for this product—such as a calculator,
recommendation wizard, configurator, or integration with the product's own
catalogue—belongs in `src/lib/site` and a thin route. Promote it to a reusable
module only after another implementation needs the same domain model,
administrative workflow, persistence, and agent operations.

## Production contract

Before the first deployment:

- replace the generated identity, locales, `content/` files, visual system,
  and assets;
- configure a persistent MariaDB database and commit the reviewed initial
  migration;
- run `pnpm db:migrate` and then the guarded, site-owned `pnpm db:seed`
  command to install locales, interface messages, settings, navigation, and
  initial publications; review `scripts/seed.ts` first and use `--force` only
  when existing records have been inspected. Its baseline step only adds a
  missing site configuration, language or message catalog, so rerunning the
  seed repairs a missing baseline without `--force`. Until the baseline
  exists, `/healthz` reports `503`, the dashboard names the command, and page
  creation is refused with `site_baseline_missing`;
- generate a unique `BETTER_AUTH_SECRET`, adopt versioned
  `BETTER_AUTH_SECRETS` before future rotation, and configure the public
  HTTPS `ORIGIN` and `PUBLIC_SITE_URL`; follow
  [`docs/authentication-operations.md`](docs/authentication-operations.md)
  rather than replacing a live secret in place;
- configure durable media storage and SMTP delivery;
- decide where the queues run, as [`docs/workers.md`](docs/workers.md)
  explains: in `separate` mode, run `pnpm media:worker` (responsive image
  derivatives), `pnpm publication:worker` (scheduled pages) and
  `pnpm durable-work:worker` as supervised processes beside the web process;
  in `inline` mode, set in `src/lib/site/server/workers.ts`, the web process
  runs them and the site must run as one instance;
- set `MCP_ALLOWED_ORIGINS` only when an additional trusted web origin must
  call the MCP endpoint;
- bootstrap the first administrator through `pnpm db:bootstrap-admin`, then
  remove the bootstrap password from the environment; the generated
  temporary password must be changed before the editor becomes available;
- use `pnpm carlinacms users list` and the audited `users invite`,
  `reset-password`, `set-role`, `suspend`, and `unsuspend` commands for
  installation maintenance; passwords are generated or read with
  `--password-stdin`, never passed as flags;
- run `pnpm carlinacms:doctor`, `pnpm quality:static`, `pnpm test`, `pnpm build`
  and then `pnpm verify:server-chunks`, which checks that every server chunk's
  static import resolves from a production install;
- deploy the Node adapter behind an HTTPS reverse proxy and verify login,
  password recovery, temporary-password replacement, two-factor enrollment,
  OAuth consent, `/api/mcp`, media, robots, sitemap, canonical URLs, every
  active locale, and the uncached `/healthz` database and OAuth-signing
  readiness endpoint.

`ALLOW_CONTENT_FALLBACK=true` is useful for local development and deliberate
static operation. Persistent production sites should set it to `false` so a
missing database fails closed rather than serving seed content.

Set `STAGING_NOINDEX=true` on every non-production public hostname. The shared
site request hook then emits `X-Robots-Tag: noindex, nofollow`, and `robots.txt`
disallows crawling. Production must explicitly keep it `false`.

## Static analysis

Run `pnpm quality:static` before committing. See [the static quality guide](quality/README.md)
for tool installation, existing findings and safe baseline pruning. The tooling
update does not change the installed CMS release or deploy this site.
