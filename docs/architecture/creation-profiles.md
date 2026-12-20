# Recipes and creation profiles

The CLI builds a site's optional composition from recipes, one per module.
`carlinacms create --with <name>` and `--preset <name>` select recipes at
creation, and `carlinacms add <recipe>` applies the same recipes to an existing
site. Neither installs plugins at runtime, and neither touches a database:
`create` and `add` prepare files, `pnpm install` fetches packages, and the
site's own `pnpm db:generate` and the guarded migration workflow change the
schema. Generated files become installation-owned code.

A recipe is `packages/cms-cli/template/recipes/<id>/recipe.json` plus any route
or library files it ships. It declares the module's dependency, its registry
entry, its admin screens, its schema export, its contribution and its schema
adoption (`site-history`, with the module's migration ids). It may also name
files earlier releases wrote and it no longer does (`retiredFiles`), which
`add` and `upgrade` report without deleting them. The four
composition files a site lists modules in are rendered from the selected set:

| File | Rendered from |
| --- | --- |
| `src/lib/site/selected-modules.ts` | each recipe's registry entries |
| `src/lib/site/selected-admin-screens.ts` | each recipe's admin screen maps |
| `src/lib/site/server/selected-contributions.ts` | each recipe's contribution, in slot order |
| `src/lib/site/server/selected-schema.ts` | each recipe's schema exports |

Because the files are a function of the set, building a site by adding modules
one at a time, in any order, gives the same files as creating it directly. A
recipe may declare what it adds when another recipe is also present: Booking
with Consent adds ALTCHA, the public reservation routes and their settings,
and Payments adds the `payments` option to the Booking contribution.

| Recipe | Needs | Adds |
| --- | --- | --- |
| `crm` | | Private administrator directory |
| `consent` | `crm` | Exact legal and settings routes when configured; private catalogue |
| `booking` | `crm` | Private reservation administration; with `consent`, the guarded localized offer, review and confirmation flow and ALTCHA |
| `payments` | `consent`, `booking` | Provider-neutral payment composition |
| `stripe-checkout` | `payments` | Guarded Checkout, return and webhook adapters |
| `calendar` | `stripe-checkout` | Calendar, Google Calendar and iCalendar channels, installation-owned configuration and workers |

The `Needs` column records the compositions that have been verified. A
requirement comes with the recipe that needs it. News, People, Contact and
Documentation have no recipe: they are wired through site code rather than a
contribution, so a recipe cannot add them yet.

## Names

`--with` accepts recipe ids and the profile names the CLI shipped first, each a
fixed recipe set, separated by commas. A profile is only a name for a set.

| Profile | Recipes |
| --- | --- |
| `crm` | `crm` |
| `crm-consent` | `crm`, `consent` |
| `crm-booking` | `crm`, `booking` |
| `crm-consent-booking` | `crm`, `consent`, `booking` |
| `crm-consent-booking-payments` | above plus `payments` |
| `crm-consent-booking-payments-stripe-checkout` | above plus `stripe-checkout` |
| `crm-consent-booking-payments-stripe-checkout-calendar` | above plus `calendar` |

`--preset` names a creation set. `card` selects no recipes and runs the
site's queues inline, as section 7 describes. `content` selects no recipes and
writes a posts collection with public list and detail pages: a site-declared
collection, not a module. A preset may also set `workers`: `card` and
`content` write `inline` into `src/lib/site/server/workers.ts`, so their
queues run in the web process; every other creation writes `separate`. The
files a preset writes are site-owned scaffolding, like recipe output, and
`add` does not update them.

## Recording and checking

A site records its selection in `package.json` under `carlinacms.recipes`. The
earlier `carlinacms.features` record is read as the profile it names, and
`add` converts it. `carlinacms doctor` reads the record and checks, without an
installation of packages, that each recipe's dependency is at the site's
release train, that its schema owner and adopted migrations are recorded in
`package.json` and `carlinacms.schema.json`, that the registry entry, admin
screens, schema export and contribution are listed in the composition files,
and that its route files exist. A site that edits a composition file by hand
keeps passing; `add` refuses to replace a file that no longer matches what its
recorded recipes generated, and replaces it only with `--force`.

The environment, public routes, legal content and provider rules in
[verification](../verification.md) still apply: the Booking guest-flow
compositions require `ALTCHA_MASTER_SECRET` (32 to 512 bytes, read by
`altchaContribution()`) and `BOOKING_PUBLIC_ABUSE_FALLBACK_URLS_JSON`. The
starter and core reference remain CRM-free. Every composition retains
`site -> modules -> engine`; optional modules coordinate through versioned
capabilities wired by the installation, never imports from each other.

## Ownership and data boundaries

Recipes materialize dependency, registry, contribution list, screen map,
complete schema, migration adoption, environment examples and thin route files.
Installations own credentials, controller policy, legal content, rendering and
supervision. Configuring a provider does not prove external acceptance.

CRM, Booking, Payments and Calendar use explicit private projections and
redacted health. Private operations stay out of anonymous HTML, sitemap,
OpenAPI and MCP unless a matching authorized adapter is deliberately mounted.
Booking MCP uses dedicated read/write scopes. Staff and MCP stay transitions
require attestation and registry `lockVersion`; check-in uses database time in
the quote timezone, and early completion retains occupancy. These actions
neither collect payments nor issue refunds or send messages.

Public Booking uses shared origin and CSRF checks, durable limiting and
idempotency, server validation and one-shot challenges, with a manual
no-JavaScript fallback. Paid compositions cannot inherit the obsolete
no-payment submit action. Re-resolve Booking resume state before any domain or
provider write; obsolete actions must change no domain row counts.

## Consent and provider activation

Necessary-only GET creates no subject, cookie, CSRF token, claim or optional
evidence; POST is disabled. Exact legal URLs bind document code, version and
locale, with canonical trusted-ingress content, no locale or latest fallback,
noindex, generic missing 404s and no private identifiers. Published snapshots
are immutable.

Preference writes carry the exact rendered notice tuple. Resolve and lock the
current trusted snapshot before mutation; publication and retirement share that
lock. Replay uses recorded evidence after retirement. Purpose catalogue
metadata is not legal approval or provider activation.

Provider bindings are code-owned and empty in necessary-only mode. Optional
providers use installation-owned lazy loaders and server-confirmed gate IDs.
Browser-network proof establishes pre-grant absence, exact activation,
withdrawal and failure isolation; metadata readiness alone does not.

## Payment and channel composition

Booking owns quotes, holds, schedules, settlement consumption and inventory.
Payments owns its neutral ledger and reconciliation. Stripe is a schema-free
adapter; provider identifiers and SDK objects never enter Booking. Browser
returns remain provisional, no-store and noindex. Workers merge only
explicitly selected capabilities and preserve lease and idempotency evidence.

Calendar publishes sanitized availability and consumes external observations
through narrow Core ports. Intervals use exclusive ends. External feeds are
observations rather than inventory authority; loop suppression and exact
revision and evidence checks remain mandatory. Provider acceptance and
stale-feed limits need their own installation evidence.

## Verification and adding later

`pnpm starter:verify` creates every former profile directly and builds it again
by adding its recipes one at a time from the ordinary starter, compares the two
file trees byte for byte, and runs `carlinacms doctor`'s recipe checks on both.
The per-profile `starter:verify:crm*` commands still build each composition
against packed tarballs and a disposable database. Use packed tarballs, exact
adoption and real MariaDB/MySQL proof from [verification](../verification.md).
HTTP checks do not replace keyboard, responsive, focus or browser-network
acceptance.

After `carlinacms add`, review the composition, run `pnpm install` and
`pnpm db:generate`, review the generated migration, and apply it through the
guarded workflow with a backup. Localization, media, SEO, operation and browser
acceptance for the new feature remain the site's. Never rerun `create` over a
site, copy package schema into its historical journal, or infer deployment from
a successful local check.
