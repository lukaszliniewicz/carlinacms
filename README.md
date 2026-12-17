# CarlinaCMS

CarlinaCMS is a code-first content management system for SvelteKit. It
provides a reusable engine for editable pages, localisation, SEO, media,
authentication and agent operations (REST, OpenAPI and MCP). A site keeps its
own design, routes, content and business rules in its own repository and
consumes the platform as exact, immutable npm packages under the
`@carlinacms` scope. It is not a visual page builder: public presentation
stays in code owned by the site.

## Status

Current release: 0.8.2. CarlinaCMS is pre-1.0, so minor releases may change
APIs and package contracts. Install exact versions from one release train
and review the changelog before upgrading.

CarlinaCMS runs several production sites. This repository holds the
reusable packages, the site generator and a reference site with fictional
branding (`apps/reference-site`) that exercises a core-only installation.

## Packages

- `@carlinacms/core`: framework-independent contracts and composition
  primitives shared by every other package.
- `@carlinacms/sveltekit`: the SvelteKit application foundation, with the editor and
  admin UI, content lifecycle, localisation, SEO, authentication,
  persistence and server services.
- `@carlinacms/agent`: REST, OpenAPI, MCP, scopes and shared operation
  adapters.
- `@carlinacms/media`: media storage, localisation, derivatives and the
  media library.
- `@carlinacms/cli`: creates sites, diagnoses installations and prepares
  guarded upgrades. It never migrates a database as a side effect of
  installation or diagnosis.
- Modules: `@carlinacms/module-news`, `@carlinacms/module-people`,
  `@carlinacms/module-contact`, `@carlinacms/module-documentation`,
  `@carlinacms/module-crm`, `@carlinacms/module-consent`,
  `@carlinacms/module-booking`, `@carlinacms/module-payments` and
  `@carlinacms/module-calendar`.
- Domain contracts: `@carlinacms/domain-contracts`, installed with the CRM,
  Consent, Booking, Payments and Calendar modules and their integrations.
- Integrations: `@carlinacms/integration-stripe-checkout`,
  `@carlinacms/integration-google-calendar`,
  `@carlinacms/integration-icalendar`,
  `@carlinacms/integration-altcha` and
  `@carlinacms/integration-turnstile`.

The dependency direction is always `site -> modules -> engine`. Engine
packages never import modules, the domain contracts or application code, and
modules depend only on declared engine packages and
`@carlinacms/domain-contracts`, which depends only on `@carlinacms/core`.

## Create a site

```sh
pnpm dlx @carlinacms/cli@0.8.2 create my-site \
  --name "My Site" \
  --site-id my-site \
  --site-url https://www.example.com \
  --country-code GB \
  --mail-from website@example.com
cd my-site
pnpm install
pnpm run setup --email you@example.com
pnpm dev
```

`create` generates a site-owned SvelteKit application with exact package
versions, a complete editor sign-in flow, CI and Dependabot templates. No
registry credential is needed: the packages are public on npmjs. See
[Creating a CarlinaCMS application](docs/create-site.md) for profiles,
recipes and the full first-run sequence, and
[Customizing a CarlinaCMS installation](docs/implementation-authoring.md)
for how a site exposes its own content and components to the editor.

## Documentation

- [Architecture overview](docs/architecture/overview.md) and the
  [package boundaries](docs/workspace-packages.md)
- [Compatibility policy](docs/architecture/compatibility-policy.md) and
  [persistence and migrations](docs/architecture/persistence-and-migrations.md)
- [Development](docs/development.md) and
  [quality gates](docs/quality-gates.md)
- Module guides: [News](docs/news-module.md), [People](docs/people-module.md),
  [Contact](docs/contact-module.md) and
  [documentation module](docs/documentation-module-architecture.md)
- [Releasing packages](docs/releasing-packages.md) for maintainers

## Development

```sh
pnpm install --frozen-lockfile
pnpm quality:static
pnpm test
pnpm reference:verify
pnpm packages:verify
pnpm starter:verify
```

## Licence

MIT. See [LICENSE](LICENSE).
