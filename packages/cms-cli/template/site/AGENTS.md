# __SITE_NAME__ agent guidance

This repository is the __SITE_NAME__ implementation of CarlinaCMS. Reusable
framework and module development belongs in
`https://github.com/lukaszliniewicz/carlinacms`; this repository consumes one
exact, immutable `@carlinacms/*` release train, published on the public npm
registry.

Use the platform documentation for custom-component contracts, SSR/public
data, SEO, media, translation, frontend editing, themes,
Drizzle/migrations, modules, operations, security, and validation. The
platform quality standard is
`https://github.com/lukaszliniewicz/carlinacms/blob/main/docs/quality-gates.md`.
Adopt its zero-warning static gates, coverage ratchets, browser/accessibility
checks, and suppression policy without weakening implementation-specific
tests.

Use the platform's creation guide
(`https://github.com/lukaszliniewicz/carlinacms/blob/main/docs/create-site.md`)
and site upgrade guide
(`https://github.com/lukaszliniewicz/carlinacms/blob/main/docs/guides/upgrade-site.md`)
for create and upgrade sequences.
After a production build, run `pnpm test:public` with installation-owned routes
and budgets in `quality/public-site.json`. Record actual browser execution
against `quality/browser-scenarios.json`; the matrix itself is not a passing test.
Keep `FrontendEditorAssets` in the awaited edit-only view. Static editorial
images need library import and a running worker before responsive derivatives
can exist; `media:manifest` defaults to preview and requires an explicit active
administrator for apply.

## Repository workflow

- Follow this repository owner's workflow. For authorized work, validate the
  complete scoped change before committing it.
- Use a branch or pull request when this repository's policy calls for one,
  and keep changes scoped to the task.
- Fetch before pushing, never force-push or rewrite the default branch, and
  keep deployment as a separately authorized action.

## Ownership and dependency rules

- Preserve the dependency direction `site -> modules -> engine`.
- Keep implementation-specific behavior under `src/lib/site` or in thin
  SvelteKit routes that explicitly compose it.
- Do not copy engine or module source into this repository.
- Do not patch files under `node_modules`; change reusable behavior in the
  CarlinaCMS repository, release it, and upgrade this site.
- Do not move implementation-specific behavior into the engine merely to make
  it configurable.
- Keep every `@carlinacms/*` package version exact and synchronized.
- Review `carlinacms.schema.json` and the site-owned Drizzle journal whenever
  package versions or schemas change.
- Preserve production routes, persisted data, public URLs, MCP tool names,
  accessibility, SEO, and deployment contracts.
- Administration screens, REST, OpenAPI and MCP are served by the engine
  through `src/routes/admin/[...path]` and `src/routes/api/[...path]`, so a
  package upgrade brings new screens and endpoints. Do not add per-screen
  re-export route files. To replace one screen or endpoint, add a route file
  at its path: SvelteKit prefers it over the rest route, the site's file then
  owns that screen's loader and actions, and `carlinacms profile sync` keeps it
  as an override. Prefer an engine option, such as `pageEditor.dynamicBlock`,
  when one covers the change.

## Editable content rules

- Pages, navigation, settings, redirects and their images live in
  `content/*.json`; `docs/content.md` describes the files. Edit them, never
  `src/lib/site/content.ts`, and run `pnpm content:verify` after every edit.
  On the full tier they seed the database once; after that, editors change
  content in `/admin`, and the files do not follow. On the static tier
  (`"tier": "static"` in `package.json`) they are the site:
  `docs/static-hosting.md` describes the build, the hosts and the move to the
  full tier.

- Treat editorial copy that a user or agent is expected to change as declared,
  persisted content. Source constants may provide seed or fallback values, but
  they are not the long-term editing interface.
- Use typed fields or editable surfaces for fixed custom layouts. Use blocks
  only where editors may compose, add, remove, or reorder content. Use modules
  for domain records and workflows.
- Follow the platform frontend-editing guidance: conventional pages use the
  prebuilt bounded block workflow; distinctive components keep their real
  public renderer and bind only declared values and structural actions.
  Explain deliberately code-owned structure to editors and agents.
- Give every editable field a stable identifier and declare whether it is
  localized, shared, or structural, together with its validation constraints.
- Treat field read permissions as data-projection boundaries. Load public
  pages through CarlinaCMS repositories instead of serializing publication
  snapshots directly.
- Version every editable surface and align localized collection items by
  stable item ID. Expose value, visibility, ordering, and count capabilities
  explicitly; undeclared structure remains code-owned.
- Store user-changeable logos, brand images, and editorial media through media
  library references. Reserve bundled static assets for decorative or
  bootstrap fallbacks. Sanitized SVG is suitable for declared logo roles;
  keep default social preview cards raster and constrain logos within their
  implementation-owned layout boxes.
- Expose only declared, validated theme tokens. Do not use arbitrary CSS or
  remote font input as a general-purpose theme editor.
- Prefer resolved semantic theme variables in custom components, but allow
  deliberate code-owned styling where the design needs to stand apart. Put
  editor-adjustable additions behind constrained namespaced tokens.
- Declare a page-editor profile when a custom page kind does not render a
  canonical heading, introduction, body, hero, SEO, or structured-content
  field. Hidden controls retain stored values; they do not narrow the
  canonical page API.
- Render the resolved theme and its site-scoped preference key on public,
  authentication, admin, and frontend-editor surfaces. Use the shared admin
  semantic aliases and authentication shell instead of copying a site palette
  into engine presentation.
- Route dashboard, frontend editing, REST, and MCP mutations through the same
  application operations so validation, authorization, revisions, locking,
  publication, and audit behavior remain consistent.
- Keep public rendering implementation-owned. Mount reusable administration
  and platform capabilities through thin site adapters rather than copying
  framework source.
- Keep custom extension definitions framework-independent where practical,
  use Svelte/SvelteKit for public/editor adapters, compose persistence through
  the site Drizzle schema and immutable migrations, and declare specialized
  external libraries only in the owning site or module.
- Keep `/api/v1/openapi.json` filtered to the immutable operation-ID manifest
  for routes this implementation actually mounts. Extend the default manifest
  only when the corresponding REST route is present.

## Site composition

`src/lib/site/server/composition.ts` composes the server-only contributions
listed in `src/lib/site/server/selected-contributions.ts` with `composeSite`,
once, when it is imported. Their operations join the page operations in the
site's one operation registry, their runtimes join the application runtime,
and their administration screens mount through the `admin/[...path]` route,
which finds each screen's component in
`src/lib/site/selected-admin-screens.ts`. Keep that file browser-safe. List
contributions in their documented order: entries added to one collection,
such as data subject retention participants, run in list order.

The administration health screen's `site.health.composition` entry names a
contribution's missing setting or capability; the public readiness endpoint
only reports that the site is unavailable. `pnpm durable-work:worker` runs
every durable work handler the contributions add. Scale it by running more
copies of that worker, never by splitting handlers across different workers:
a worker claims any queued topic, including one it cannot handle.

`src/lib/site/server/workers.ts` lists the site's queues (media, scheduled
publication, durable work, and any a module adds) and whether they run as
separate processes or `inline` in the web process, which is only for a site
served by one instance. `docs/workers.md` has the limits and how to switch.
A queue added there must leave the database pool open (`closePool: false`).

## Creation-feature overlays

`carlinacms create --with crm`, `--with crm-consent`, `--with crm-booking`,
and `--with crm-consent-booking` (with equivalent `--with=<profile>` syntax)
are one-time whole-installation scaffolding choices, not a runtime plugin
manager. They materialize explicit, site-owned dependency, schema/adoption,
environment-example, and route files. The `crm` and `crm-consent` profiles
compose through contributions: they list them in `selected-contributions.ts`
and their screen components in `selected-admin-screens.ts`, and the packages
own the wiring, configuration readers, readiness probes and administration
screens, so a package upgrade reaches them. The Booking profiles do the same;
only their public routes and the helpers those routes use stay in site files.
An ordinary generated site remains CRM-free. The CRM-only profile remains a
private administrator-only surface with no public,
REST/OpenAPI/MCP, SEO, or frontend-editing exposure. Joined profiles may
deliberately add bounded public routes: `crm-consent` adds the necessary-only
legal/privacy surfaces, and `crm-consent-booking` additionally adds the
guarded localized Booking request form. Those routes must continue through
their shared public-protocol, legal-evidence, readiness, retention, and
privacy contracts; never expose the private administration operations as a
shortcut.

The joined `crm-consent` profile deliberately composes one database/schema,
the engine's retention coordinator, Consent's dependent retention participant,
and CRM's party and identity providers and finalizer, listed in that order. Consent stays optional-processing inert
until the installation supplies reviewed controller policy/content and
provider activation; the joined profile deliberately mounts its necessary-
only public routes and private catalogue administration surface.
Do not approximate this with arbitrary `--with crm --with consent` merging or
change participant/finalizer ordering casually.

Treat generated overlay output as application code. Do not expect a later
profile sync to update it. Any future feature change must be
an explicit, audited dependency/composition, Drizzle schema, immutable
migration/adoption, localization/media/SEO, operation, and acceptance change.
Keep real secrets out of the generated examples and configure the CRM server
values `CRM_DEFAULT_PHONE_COUNTRY`, `CRM_LOOKUP_ACTIVE_KEY_ID`,
`CRM_LOOKUP_KEYS_JSON`, and `CRM_RECTIFICATION_HMAC_KEY` per installation.
The joined profile also requires `CONSENT_LEGAL_HOLD_REASON_CODE`,
`CONSENT_SUBJECT_TOKEN_ACTIVE_KEY_ID`, and
`CONSENT_SUBJECT_TOKEN_KEYS_JSON`. Keep retiring subject-token keys configured
for at least the 180-day cookie lifetime plus deployment/cache skew so stored
subjects can be atomically re-protected. Every HMAC key must be independently
generated and cross-domain key reuse is rejected.

The Booking guest-flow profiles require
`ALTCHA_MASTER_SECRET` (32 to 512 bytes, read by `altchaContribution()`) and
`BOOKING_PUBLIC_ABUSE_FALLBACK_URLS_JSON`, a local fallback path per locale
that the guest form offers when the abuse challenge cannot run.

The `crm-consent-booking` profile also requires
`BOOKING_PUBLIC_RESUME_ACTIVE_KEY_ID`, `BOOKING_PUBLIC_RESUME_KEYS_JSON`, and
`BOOKING_PUBLIC_RESUME_TTL_SECONDS` (60–900 seconds) for the short-lived
offer/review/confirm flow. These keys protect a `HttpOnly`, `SameSite=Strict`
resume cookie and must be distinct from protocol, CSRF, CRM, Consent, and
intake key material. Rotate by retaining the old key alongside a new active
key for at least the maximum resume TTL plus deployment skew; never replace a
live key in place. Schedule server-side materialization of expired resume
flows and bounded terminal-flow pruning under the site retention policy. The
cookie is `Secure` and `__Host-` on HTTPS; the non-`__Host-` form is restricted
to explicit loopback HTTP development. Invalid, duplicate, stale, locale-
mismatched, or ambiguous cookies must fail closed and never be copied into a
URL, log, audit record, or client data projection.

The generated Booking form keeps manual postal-address entry canonical. The
platform's optional address-assistance contract is only a provider-neutral
boundary; no provider is configured by default. A site that adds one must keep
manual entry working, preserve the provider's attribution/session/billing/EEA
and cache rules, discard provider payloads outside their permitted lifetime,
and persist only the customer-confirmed address through the normal CRM path.

## Repository responsibilities

- `content`: the pages, navigation, settings, redirects and images that seed
  the site (`docs/content.md`).
- `src/lib/site`: __SITE_NAME__ identity, components, extensions, and
  application composition.
- `src/routes`: public, media, SEO, and worker mounting points, plus the two
  engine routes for administration and the API and any screen overrides.
- `drizzle`: the application's migration history.
- `scripts`: site-owned data, worker, validation, and deployment operations.
- `docs`: implementation, integration, upgrade, and production runbooks.

## Validation

Run `pnpm carlinacms:doctor`, `pnpm quality:static`, `pnpm test`, and `pnpm build`
after relevant changes. Run `pnpm db:generate` and review the complete schema
diff after dependency or schema changes; never apply production migrations as
an incidental development step. Package migrations require a reviewed plan,
matching approval digest, verified backup receipt, and a separately authorized
`carlinacms migrate execute` operation.

## Static analysis

Run `pnpm quality:static` before committing, alongside the existing scoped tests
and build. See [quality/README.md](quality/README.md) for the pinned tools and
exact historical baselines. New findings fail; baselines may only shrink. Use
`bash quality/install-tools.sh` to install the pinned shell/workflow analyzers
on Linux x86_64. Do not treat static checks as deployment or database validation.
