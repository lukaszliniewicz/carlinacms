# Creating a CarlinaCMS application

This is the code-first workflow proven by the Northstar reference consumer in
`apps/reference-site` and automated by the site starter packaged with
`@carlinacms/cli`. It creates a branded SvelteKit application from CarlinaCMS
without installing News, People, or Contact.
An ordinary invocation also remains CRM-free; the private CRM directory is an
explicit creation-time option described below.

The incubation workspace uses exact `workspace:<version>` links. Separate
application repositories use the equivalent exact immutable registry
versions. No application copies CarlinaCMS engine or module source.

## 1. Generate the site-owned repository

With a registry reader credential configured and Docker running, four commands
take a new site from creation to a signed-in editor:

```sh
pnpm dlx @carlinacms/cli@<version> create my-site \
  --name "My Site" \
  --site-id my-site \
  --site-url https://www.example.com \
  --country-code GB \
  --mail-from website@example.com
cd my-site
```

<!-- first-run:start -->

```sh
pnpm install
pnpm run setup --email you@example.com
pnpm dev
```

<!-- first-run:end -->

`pnpm run setup` is the generated site's own script (`scripts/setup.mjs`); a
bare `pnpm setup` is pnpm's command for its own installation. It writes `.env`
(a random auth secret, the `compose.yaml` database and `./var/media`), starts
that database, generates the initial Drizzle migration, applies it, creates the
site baseline and seed content, and creates the first administrator, whose email
it never invents. A `DATABASE_URL` supplied in the environment is written to
`.env` as well, so a later `pnpm start` uses the same database; its value is
never printed. It prints a one-time password; sign in at `/admin/login` and
choose a new one. Every step can be repeated, and it refuses a database that is
not on this machine. Review and commit `drizzle/` before deploying: it is the
site's migration history. Then run `pnpm carlinacms:doctor`,
`bash quality/install-tools.sh`, `pnpm quality:static` and `pnpm test`.

A production build is `pnpm build`, started with `pnpm start`. The start script
loads `.env` when it exists, so the server sees its database and auth settings;
a plain `node build` does not load them.

The `@carlinacms/*` packages are published on the public npm registry, so
installation needs no registry credential and the generated site carries no
`.npmrc` registry mapping. Each production environment still keeps its own
deployment credentials outside the repository.

The command copies only the application seed stored under
`packages/cms-cli/template/site`. It does not copy platform source. Platform
maintainers also invoke the packaged CLI against freshly packed artifacts in
`starter:verify`.

The generated repository includes an `AGENTS.md` ownership contract, grouped
Dependabot updates, and a GitHub Actions workflow that diagnoses the release
train, checks migration drift, applies migrations to a disposable MariaDB
service, tests, and builds. No registry token secret is needed for Actions or
Dependabot.

Use the [implementation authoring guide](implementation-authoring.md) when
deciding how custom presentation exposes text, translations, media, theme
tokens, blocks, and agent operations. The public design remains
implementation-owned; editability is declared deliberately rather than
inferred from markup.
Use the
[frontend editing experience guide](frontend-editing-experience.md)
to choose between the prebuilt composable-document workflow and a
contract-driven custom surface, including deliberately code-owned boundaries.

### Optional recipes, profiles and presets

Each private-domain module is one recipe: its dependencies, registry entry,
schema export, migration adoption, environment example and routes. Use
`--with <profile-or-recipe>[,...]` or `--with=<...>` at creation to choose a
set, or `--preset card|content` for a named set (`card` runs the site's queues
inline, as section 7 describes; `content` adds a posts collection with public
list and detail pages and also runs the queues inline; neither selects a
module). To add a module to a site that
already exists, run `carlinacms add <recipe>...` from its root (`--dry-run`
previews, `carlinacms add --list` names the recipes). The command only writes
files and never migrates a database; `carlinacms doctor` verifies the result,
and the migration review and adoption workflow still applies afterwards. The
[recipe and creation-profile contract](architecture/creation-profiles.md)
lists modules, public/private boundaries, migrations and provider requirements.
Recipes are composition at the installation root, not a runtime installer or an
upgrade mechanism. A recipe set that is newer than the registry train requires
the matching packed CLI candidate; a version label alone does not identify that
candidate.

## 2. Define identity and localization

Create `src/lib/site/definition.ts` with a `SiteDefinition`. It is immutable,
code-owned deployment metadata:

- application and organization names;
- organization logo and country;
- primary, fallback, and active locales;
- stable navigation areas rendered by the implementation;
- editable brand roles and immutable media fallbacks;
- the consumed light/dark theme-token vocabulary and installed font stacks;
- global SEO editability policy;
- agent server name, tool prefix, resource scheme, and app-password header;
- authentication cookie names;
- default mail sender.

Identity must not be added to an engine package. Each installation uses its
own name, mark, colour system, agent prefix, and cookie namespace; the
in-repository Northstar reference application is one example, not an identity
to copy.

Each `navigation.areas` entry declares a stable persisted ID and an
editor-facing label. Optional `maxItems` and `allowExternal` constraints are
enforced consistently by administration and MCP. The site still owns where
and how each area is rendered. Creating a page and placing a published page
in navigation are deliberately separate actions.

## 3. Compose the registry

Start with only `coreCmsModule`:

```ts
export const registry = createCmsRegistry({
  engineVersion: CMS_ENGINE_VERSION,
  modules: [coreCmsModule, siteModule]
});
```

The site module may register site-owned content types, editable surfaces,
page-editor profiles, blocks, messages, and runtime contributions. Use a
page-editor profile when a custom page kind does not render one or more
canonical heading, introduction, body, hero, SEO, or structured-content
fields. Omitted declarations keep the complete regular-page editor; changing
applicability hides controls without deleting stored page values. Install an
optional module only when the application actually selects that feature. A
core-only registry still contains generic page, translation, publication,
media, SEO, and agent operation definitions.

Northstar registers `northstar.feature-cards` as an editable surface for its
fixed feature layout. The persisted card values and schema are visible to the
engine, while the renderer and visual design remain under
`apps/reference-site/src/lib/site`. A legacy `feature-grid` managed-block
definition remains registered only so older stored pages keep rendering.

## 4. Supply the content files

Pages, navigation, localized settings, redirects and the media manifest live
in `content/*.json`. The generated `src/lib/site/content.ts` parses them with
`parseSiteContent` from `@carlinacms/sveltekit/server/content/site-content`,
which derives ids, page groups, translation sources and navigation addresses
from page keys and reports every problem with its file and JSON path. The
result feeds the fallback provider in `src/lib/site/application.ts`:

```ts
configureCmsApplication({ site, registry });
configureContentFallbackProvider({
  pages: siteContent.pages,
  navigation: siteContent.navigation,
  settings: siteContent.settings,
  pageByKind,
  pageBySlug
});
```

The same files seed the database (`scripts/seed.ts`), and `pnpm
content:verify` checks them without a build or a database, including each
image against its SHA-256. A page's hero and social image name a key in
`content/media.json`, the format `pnpm media:manifest` imports; the seed
links the imported asset through its checksum and records the page's media
usage, and `pnpm run setup` imports the images and seeds again. The generated
`docs/content.md` describes the files for editors and agents; the package
ships their JSON Schemas in `@carlinacms/sveltekit/schemas/`.

The engine writes a page's social image as `/media/<id>/social.jpg`. The full
tier's starter mounts that address in
`src/routes/media/[id]/social.jpg/+server.ts`, next to the original
(`/media/<id>`) and variant (`/media/<id>/<width>.<ext>`) routes. It serves the
1200 px responsive JPEG, or the original while the worker has not derived one,
and the static tier writes the same `social.jpg` into its build. A site without
the mount answers 404 there, so previews on social networks have no image.

### The static tier

`carlinacms create --tier static` makes a site with no database or server:
`"carlinacms": { "tier": "static" }` in `package.json` switches the adapter
to `@sveltejs/adapter-static`, prerenders the public routes from the content
files and makes `pnpm build` write the hosts' `_headers` (from
`staticHostHeaders()` in `@carlinacms/sveltekit/server/security-headers`,
the same headers `createSiteHandle` sends) and `_redirects`. Cloudflare Pages
and Netlify are supported; GitHub Pages is not, because it cannot send the
security headers. The tier serves core pages only. Removing the field and
running `pnpm run setup` moves the site to the full tier, seeded from the same
files. The generated `docs/static-hosting.md` has the details.

Every server entry point must import this bootstrap before it calls services
that read the active application. Import it from hooks, workers, tests, CLI
scripts, and standalone request handlers.

Fallback content keeps local development and deliberate static deployments
usable without a database. Persistent production deployments should configure
`DATABASE_URL`, migrate the core schema, and seed or create their own content.
Scheduling runs some transactions at `READ COMMITTED`, which a server with
binary logging refuses under `binlog_format=STATEMENT`; keep the defaults
(`ROW` on MySQL 8.4, `MIXED` on MariaDB).

A database-backed site needs its baseline before the first page: the site
configuration, the declared languages and their interface messages.
`ensureSiteBaseline()` from `@carlinacms/sveltekit/server/site-baseline`
creates whatever is missing and never overwrites an existing row; the
generated `pnpm db:seed` calls it first. Fallback content can hide a missing
baseline in development, so the engine reads the database directly: until
the baseline exists, page creation returns `site_baseline_missing`, the
dashboard names the command, and `siteBaselineHealthRuntime` fails readiness.

## 5. Add application runtime behavior

Use `createApplicationRuntime` for behavior selected by this deployment:

- decorate pages or public layout data;
- resolve data for a managed block;
- add sitemap/public paths;
- report locale readiness;
- report media references;
- add health checks or administrative navigation.

Generated sites compose `siteBaselineHealthRuntime` from
`@carlinacms/sveltekit/server/site-baseline` so `/healthz` reports a missing
site baseline. Installations created before 0.7.14 add it to their
`createApplicationRuntime(...)` list.

Generated sites also compose capability contributions.
`src/lib/site/server/composition.ts` passes the contributions listed in
`selected-contributions.ts` to `composeSite`. Their operations join the site's
operation registry, their runtimes join the application runtime, and their
administration screens mount through `admin/[...path]`, which takes each
screen's component from the browser-safe `src/lib/site/selected-admin-screens.ts`.
Modules export these component maps, for example
`@carlinacms/module-crm/admin-screens`. The administration health screen's
`site.health.composition` entry names a contribution's missing setting or
capability, while `/healthz` stays terse. `pnpm durable-work:worker` runs every
durable work handler the contributions add; scale it by running more copies,
never by splitting handlers between workers. Every creation profile writes
these seams; the default starter's list is empty.

Call `setServerApplicationRuntime` with the composed runtime. Do not add a
site-kind conditional to an engine renderer. Northstar's feature layout is a
small example: the stored page carries a versioned surface payload, the site
runtime resolves it with code-owned fallback content, and the site component
decides how it looks. Its legacy managed-block marker remains a read-only
compatibility path rather than the new authoring model.

## 6. Compose persistence and authentication

The application's Drizzle schema is a composition root. A core-only
application can re-export:

```ts
export * from '@carlinacms/sveltekit/server/db/schema/core';
export * from '@carlinacms/sveltekit/server/db/auth-schema.generated';
```

Add schemas exported by selected modules only. Point the application's own
`drizzle.config.ts` at that composition file.

Create the runtime auth instance with `createCmsAuth(siteDefinition)` and
register it with `configureCmsAuth`. The site hook mounts the engine's
`createSiteHandle` with that auth instance and `building` from
`$app/env`. The shared handle refuses form requests from other sites,
validates runtime configuration, sets request locals, answers database redirects and an installation interceptor,
reads the editor session only when an editor may be signed in, applies the
temporary-password gate, routes through `svelteKitHandler`, invalidates the
server cache after successful admin writes, and sets the privacy and security
headers. It also registers the graceful database pool shutdown. A site may
supply its own `formActionSources`, `redirectLookup` and `intercept`, and add
exact `https` origins to `img-src` and `connect-src` through
`contentSecurityPolicy.imageSources` and `contentSecurityPolicy.connectSources`,
for example a map's tile origin.

The handle's cross-site check replaces SvelteKit's, which would refuse an
agent's OAuth token request, so the SvelteKit options carry
`csrf: carlinaCmsCsrf` from `@carlinacms/sveltekit/vite`. The two belong
together: without the handle, that option leaves the site's forms open to
submissions from any other site, and `carlinacms doctor` reports it. Origins
that may submit forms go in the handle's `trustedOrigins`.
See [requests from outside the browser](agent-access.md#requests-from-outside-the-browser).

The small public routes of the CRM, Consent, Booking and Stripe Checkout
recipes are calls to package factories: `createConsentPreferenceSubmit`,
`createConsentPreferencePage` and `createConsentDocumentPage`
(`@carlinacms/module-consent/server/public-routes`), `createBookingAbuseChallenge`,
`createBookingPaymentReturnPage`, `createBookingPaymentReturnRedirect`,
`createBookingPaymentStart` and `createBookingPaymentPage`
(`@carlinacms/module-booking/server/public-routes`), `createStripeWebhookRoute`
and `stripeFormActionSources` (`@carlinacms/integration-stripe-checkout/server`).
The route file passes the site's composition, policy and copy and re-exports the
handler, so a protocol fix arrives with the package. The Stripe webhook takes a
`gate` that runs before the body is read, the return redirect a `beforeReturn`,
the payment start `extraFields`, `collectionFor`, `handoffTarget` and
`beforeHostedRedirect`, the payment page `decorate`, `siteCollectionView` and its
`presentation`, and the form-action policy extra `formActionPaths`. A site that
needs more writes its own handler and does not call the factory.

When the payment start cannot send a guest to a payment, a browser's form post
goes back to the payment page with a notice code, and the page passes it on as
`data.notice`; the
[upgrade guide](guides/upgrade-site.md#booking-payment-start-notices-0151) lists
the codes. Other requests get a status code.

The guest booking page, `/[locale]/booking`, is `createBookingPublicPage`
(`@carlinacms/module-booking/server/public-routes`). It takes the site's
composition and Booking contribution, the database and operation registry
readers, a `legalDocuments` port that reads one published document (the
recipes wire it to Consent's `readPublishedDocumentVersion`), and the site's
`flow`. `extraFields`, `afterSuccess`, `decorate` and `availabilityHorizonDays`
are the points a site extends the page at; a site that leaves them out gets the
recipes' behaviour. The action table is typed as exactly the mounted flow's
actions, and `decorate`'s fields are part of the page's load type, so a site's
`+page.svelte` reads what its hook adds without a cast, provided TypeScript
infers the factory's type arguments. `afterSuccess` and the payment start's
`beforeHostedRedirect` are best effort: a hook that fails is logged without
guest data and never blocks the completed step's redirect. A `decorate` or
`siteCollectionView` that throws answers the page's 503; SvelteKit's `redirect`
and `error` thrown from one pass through, as from any `load`. On a retried
payment-details, confirmation or payment-start request, the factory checks for
an earlier committed attempt before it runs the site's `extraFields` parsers,
so a lookup that answers differently on the retry cannot refuse a step that
already happened. `collectionFor` answers `hosted`, `null` to refuse the request, or a selection
issued by `issueBookingPaymentCollectionSelection` or
`issueBookingPaymentCollectionSelectionForPolicy`.

The payment page's `decorate` receives the resolved review on its `prepared`
branch (its `review` context field), and `siteCollectionView`'s fields are part
of the page's load type too; a site shows the review's commercial terms there
without resolving the resume token a second time.

The engine's administration mount serves sign-in, two-factor verification,
password recovery, the temporary-password change and OAuth consent for MCP
clients. A site that wants its own version of one adds a route file at the
same path (section 7); do not leave the consent path unserved while
`createCmsAuth` advertises it. Authentication screens use the shared
`AdminAuthShell`; keep the admin layout's resolved `ThemeHead` outside the
route children so login and password flows receive the same implementation
theme and preference as the dashboard. Configure SMTP before relying on
password recovery in production. The administrator bootstrap records its
password as temporary; the shared request hook blocks editor and agent work
until the administrator changes it on `/admin/change-password`.

Provide a deployment-owned administrator bootstrap command that refuses to
invent an email or fixed password. Northstar's example is:

```sh
BOOTSTRAP_ADMIN_EMAIL=editor@example.org \
BOOTSTRAP_ADMIN_NAME="Site administrator" \
pnpm --filter @carlinacms/reference-site db:bootstrap-admin
```

After bootstrap, use the installation-owned maintenance CLI for recovery and
bounded account administration:

```sh
pnpm carlinacms users list
pnpm carlinacms users reset-password editor@example.org
pnpm carlinacms users help
```

The reset password is temporary, active sessions and OAuth tokens are revoked,
and the next sign-in is restricted to the password-change flow. Passwords are
generated or read from stdin; they are not command flags.

## 7. Mount public and agent surfaces

A generated application mounts the administration screens and the API
through two rest routes that the engine serves:

- `src/routes/admin/[...path]/+page.server.ts` composes
  `createAdminRouter` from `createEngineAdminScreens`,
  `createMediaAdminScreens` and `createAgentAccessAdminScreens`; its
  `+page.ts` resolves the screen's component with `createAdminScreenLoad` and
  its `+page.svelte` renders it. This serves the capability-driven dashboard,
  pages, full page editor with its translation view, revisions, media,
  brand, theme, SEO, navigation, languages, redirects, users, agent access,
  security and
  the authentication screens. Each screen's code is a separate chunk fetched
  when an editor opens it.
- `src/routes/api/[...path]/+server.ts` composes `createApiRouter` from
  `createEngineApiRoutes` and `createMediaApiRoutes`: the editor's JSON
  endpoints, the media picker, the core REST profile, its OpenAPI document and,
  given the site's MCP server, the authenticated `/api/mcp` endpoint.

A new engine screen or endpoint therefore arrives with a package upgrade.
See [agent access](agent-access.md) for credential administration through the
screen and MCP.
Mounted screens use named form actions; the router refuses SvelteKit's
`default` action, because SvelteKit cannot mix the two on one route. A module
screen names its registered `admin-screen` contribution, and the router takes
its path from the registry; pass the registry as `createAdminRouter`'s
`registry` option and the module's component to `createAdminScreenLoad`.

To replace one screen or endpoint, add a route file at its path, for example
`src/routes/admin/media/+page.svelte` with its own `+page.server.ts`.
SvelteKit prefers a more specific route over a rest parameter, so the site's
file wins and the engine keeps serving every other path. The site's file
then owns that screen's loader and actions. Options that only adjust an
engine screen, such as `pageEditor.dynamicBlock`, avoid an override.

The generated application also mounts immutable original and variant media
delivery, OAuth authorization-server and protected-resource discovery,
OpenCode discovery and the supervised media worker. The implementation may
replace a public renderer or intentionally omit an administration capability.
`carlinacms doctor` reports missing or drifted framework mounts, and
`carlinacms profile sync --apply` removes retired per-screen route files that
are still unchanged copies, which would otherwise shadow the engine's
screens.

A compact application also normally mounts:

- localized public routes backed by the generic content repository;
- its own header, footer, page composition, and CSS;
- `FrontendEditorLauncher` at the public page root so authenticated editors
  can enter the persistent frontend editor without editing the URL;
- `SeoHead` or the lower-level SEO helpers;
- immutable media delivery routes backed by `@carlinacms/media`;
- an authenticated `/api/mcp` handler;
- OAuth protected-resource metadata;
- generated OpenAPI discovery at `/api/v1/openapi.json`;
- an uncached `/healthz` readiness endpoint that validates production
  configuration and the configured database;
- `robots.txt` and sitemap routes.

The generated public layout reads site presentation alongside page content.
Render `ThemeHead` once near the localized page root, pass both its resolved
CSS and preference storage key, pass the resolved brand and site-SEO values to
`SeoHead`, and map implementation CSS to the declared `--cms-*` variables.
Use `presentation.editorTheme.cssText` while frontend edit mode is active,
pass the implementation header through the `RegularPage` header snippet, and
mount `handleSitemapXml` rather than copying its XML renderer.

Import the implementation stylesheet from `src/routes/[locale]/+layout.svelte`.
Keep the root layout presentation-neutral and the shared admin profile inside
`src/routes/admin/+layout.svelte`. The starter awaits its public or edit view in
universal load; mount `FrontendEditorAssets` only inside the selected edit view.
Do not import `editor-profile.css` from a public layout or rely on a dynamic
import alone to keep editor CSS out of anonymous delivery. Verify the production
build with `pnpm test:public`. These boundaries protect public styles and payloads
without removing the editor's save, revision and publication lifecycle.
Follow the reusable
[`frontend-editing-experience.md`](./frontend-editing-experience.md) contract
when composing implementation-owned edit sections. Media selection, search,
crop, and import belong in the shared modal workflows; implementation CSS
should adjust brand rhythm and documented variables without rebuilding
toolbar, dialog, or overflow behavior.
The matching
[`frontend-editing-experience.md`](./frontend-editing-experience.md)
guide covers real-composition editing, bounded collections, custom module
integration, and acceptance tests.
Use the same storage key for a public `ThemeToggle`; the generated admin
layout already consumes it. Give it `labels={themeToggleLabels(messages)}`
from `@carlinacms/sveltekit/i18n/messages` so its label follows the page's
language. The application still owns its markup and layout; the stored theme
cannot supply arbitrary selectors or CSS.

Build a core operation registry with `createPageOperationRegistrations`.
Passing it to `createCmsMcpHandler` activates generic read, draft, translation,
validation, publication, media, locale, navigation, and maintenance tools.
Module-specific tools are registered only by selected module adapters.

The generated profile also mounts editable-surface REST adapters:

- `GET /api/v1/editable-surfaces`;
- `GET|PATCH /api/v1/pages/{id}/editable-surfaces/{surfaceId}`;
- `POST /api/v1/pages/{id}/editable-surfaces/{surfaceId}/validate`;
- `GET /api/v1/pages/{id}/editable-surfaces/{surfaceId}/translation-status`.

These endpoints invoke the same registry definitions as the generic
frontend/admin surface editors and MCP tools. Keep their route parameters,
`Idempotency-Key`, `lockVersion`, and response contracts intact when a site
replaces one at its default path.

The generated profile also mounts the core page REST adapters:

- `GET /api/v1/pages` and `POST /api/v1/page-groups`;
- `GET|PATCH|DELETE /api/v1/pages/{id}`;
- `GET /api/v1/pages/{id}/translation-status` and
  `GET /api/v1/pages/{id}/seo-preview`;
- `POST /api/v1/pages/{id}/translations`, `/validate`, `/publish`,
  `/unpublish` and `/revert`;
- `GET /api/v1/pages/{id}/revisions`,
  `GET /api/v1/pages/{id}/revisions/{revisionId}` and
  `POST /api/v1/pages/{id}/revisions/{revisionId}/restore`;
- `PATCH /api/v1/page-groups/{pageGroupId}` and
  `POST /api/v1/page-groups/{pageGroupId}/publish`.

These endpoints invoke the same page operations as the editor and the MCP
tools, with the same scopes, optimistic locking and idempotency rules. Keep
their route parameters, `Idempotency-Key`, `lockVersion`, and response
contracts intact when a site replaces one at its default path.

The News, People and Documentation modules declare REST adapters of their
own, and no generated profile selects them. A site that selects one of these
modules mounts its routes explicitly, by passing the module factory bundle
in the `moduleRoutes` option of `createEngineApiRoutes` in its API route:

```ts
moduleRoutes: [
  createNewsApiRoutes({ registry }),
  createPeopleApiRoutes({ registry }),
  createDocumentationApiRoutes({ registry })
]
```

Each factory comes from the module's `server/rest` entry point, for example
`@carlinacms/module-news/server/rest`. The engine checks every declared
operation id against the registry and the routes given for it, mounts the
routes, and adds the ids to the OpenAPI manifest. Pass the same bundles as
`moduleRoutes` in the MCP application as well, so the capabilities endpoint
map derives its module ids from those bundles and advertises the module
routes too.

It also mounts the global presentation and user-administration adapters:

- `GET /api/v1/site`;
- `GET|PUT /api/v1/site/brand`;
- `GET|PUT /api/v1/site/theme` plus validation and revision routes;
- `GET|PUT /api/v1/site/seo`;
- `GET /api/v1/site/navigation`, `POST /api/v1/site/navigation/items`,
  `PATCH|DELETE /api/v1/site/navigation/items/{id}` and
  `PUT /api/v1/site/navigation/order`;
- `GET|POST /api/v1/site/locales`, `PATCH /api/v1/site/locales/{code}` and
  `GET|PUT /api/v1/site/locales/{code}/messages`;
- `GET|POST /api/v1/site/redirects` and
  `PATCH|DELETE /api/v1/site/redirects/{id}`;
- `GET /api/v1/media`, `GET|PATCH|DELETE /api/v1/media/{id}` and the
  Openverse search and import routes;
- `GET|POST /api/v1/users` and `PATCH /api/v1/users/{id}`.

The matching administrator screens live at `/admin/brand`, `/admin/theme`,
`/admin/seo`, `/admin/navigation`, `/admin/languages`, `/admin/redirects`
and `/admin/media`; the users screen uses the same provisioning operations.
These endpoints are engine mounts over the operation registry. Navigation,
language and redirect commands are administrator operations with
`site:write`, and deleting media is an administrator operation with
`content:delete` and an operator attestation. Their reads stay editor level
so an agent writing content can read the current configuration. Keep the
default paths or document equivalent mounts so diagnostics and agent
discovery remain accurate.

The generated OpenAPI handler uses
`DEFAULT_PROFILE_REST_OPERATION_IDS`, which exactly matches these default
REST mounts, the editable-surface routes and the page routes above. An
implementation that adds a mounted module REST adapter passes an extended
operation-ID manifest to
`handleOpenApiDocument`. A site that mounts its own REST operations passes
their ids as `createEngineApiRoutes`'s `siteRestOperationIds`, which the
engine appends to the default manifest. Module route bundles passed as
`moduleRoutes` are appended the same way, after the engine has checked each
id against the registry and the routes given for it. Registry metadata alone
is not proof that a route is reachable.

The generated `scripts/media-worker.ts` mounts the lease-safe worker exported
by `@carlinacms/media`. Persistent deployments run `pnpm media:worker` as a
separately supervised process alongside the web application. The installation
selects media recipes through its registry and owns the storage path and
process manager; it does not copy the derivative worker implementation.

Every generated site provides `scripts/durable-work-worker.ts` and
`pnpm durable-work:worker`, which run the durable work handlers its
contributions add: in the Booking profiles, Booking's communication delivery,
with CRM's metadata-only timeline. Run it as a separately supervised process
with the same private database and SMTP configuration as the web application.
It shuts down on `SIGINT`/`SIGTERM`, reconciles leases at startup and
shutdown, and lets fatal failures reach the process supervisor. Readiness
validates the configuration and schema and reports bounded dispatch and queue
state, but it does not pretend that queue activity proves a live worker. Scale
by running more copies of this one worker, never by splitting handlers across
workers: a worker claims any queued topic and fails a job it has no handler
for. The Calendar profile adds `pnpm calendar:scheduler`, a second supervised
process that queues channel publication and sync work.

Every generated site also provides `scripts/publication-worker.ts` and
`pnpm publication:worker`, which publish pages a publisher scheduled once
they fall due. Run it as a supervised process wherever pages are scheduled.
Several copies may run: each claims a due schedule under a lease. It skips
the kinds of a module's own content types; a site that selects News runs
`runNewsPublicationWorker` from `@carlinacms/module-news/server/publication-worker`
for articles. Each publication worker records a heartbeat on every poll, and
the maintenance status (`get_maintenance_status`, the admin
dashboard) reports `workers.publication.running`: false, with an issue, when
schedules are pending and no publication worker has polled for two minutes.

A site lists these queues in `src/lib/site/server/workers.ts` and chooses
where they run. In `separate` mode, the default, each runs as its own
supervised process as above. In `inline` mode, which `create --preset card`
and `create --preset content` write, `createSiteHandle` starts them all inside
the web process, so a single-instance site runs as one process and a database;
the worker scripts remain for switching back. `CARLINACMS_WORKERS=inline|separate`
overrides the
file at deploy time. A queue there must leave the database pool open
(`closePool: false`; a worker leaves it open anyway while inline workers
run): on `sveltekit:shutdown` the engine stops claiming, waits for the jobs in
hand and only then closes the pool, logging any still running after
`shutdownTimeoutMs` (25 seconds). The generated site's
[`docs/workers.md`](../packages/cms-cli/template/site/docs/workers.md) states
the limits: one instance, shutdown and leases, derivative memory and CPU, and
restarts. Custom servers that do not emit `sveltekit:shutdown` follow the
same order themselves with `@carlinacms/sveltekit/server/site-workers`: call
`stopInlineWorkers()`, then await `inlineWorkersSettled()`, since the stop
returns after its timeout even while jobs are still running, and only then
close the database pool.

The application may expose the same operations through REST or a custom admin
interface. Those are adapters over the shared operation registry, not separate
content rules.

## 8. Validate the consumer

Give the application independent commands:

```sh
pnpm --filter @carlinacms/reference-site check
pnpm --filter @carlinacms/reference-site test
pnpm --filter @carlinacms/reference-site build
```

Its contract tests should prove:

- the configured site and registry are deployment-owned;
- only intended modules are installed;
- linked locale variants load;
- fixed editable surfaces and custom blocks resolve through site runtime code;
- page translation and publication operations are active;
- media, SEO, auth, and MCP foundations are reachable;
- the migration schema contains only selected owner tables;
- application source never imports an omitted module.

Run the reference consumer in the platform CI commit, then prove a candidate
release through an ordinary grouped dependency update in each affected
installation. Together these checks catch engine changes that depend on
installation code or on an optional module.

Before releasing platform packages, `pnpm starter:verify` generates a fresh
site, forces all CarlinaCMS dependencies to packed tarballs, generates its
schema twice to prove drift-free output, and runs doctor, check, test, build,
and a production Node start that loads discovery, MCP, and media endpoints.
Workspace-link success alone is not considered distribution proof.

## Boundary checklist

Before calling a new application complete:

- [ ] `site -> modules -> engine` is the only dependency direction.
- [ ] Engine imports use declared package exports, never package source paths.
- [ ] Identity, assets, content, routes, layout, and CSS are application-owned.
- [ ] Only selected module schemas enter the migration composition.
- [ ] Authentication and agent metadata use a unique deployment namespace.
- [ ] At least two locale variants exercise canonical and `hreflang` output.
- [ ] A site-owned extension works without an engine modification.
- [ ] Platform fixtures pass, and the new application passes against the exact
      package train it pins.
- [ ] `carlinacms doctor` reports one exact compatible package train and
      matching schema ownership.
- [ ] The site's Dependabot configuration groups all `@carlinacms/*` updates.
