# Upgrading a CarlinaCMS installation

CarlinaCMS upgrades are reviewed source-control changes. Package installation
does not deploy the site or mutate its database.

## Source preparation

Update all selected `@carlinacms/*` packages to one exact immutable train. Include
its lockfile, relevant release notes, site compatibility changes and migration
requirements in the reviewed source change. Follow the installation's repository
workflow; validate the change before merging or pushing it.

From a clean working tree:

```sh
pnpm exec carlinacms profile status
pnpm exec carlinacms upgrade --to <version>
pnpm exec carlinacms upgrade --to <version> --apply
pnpm exec carlinacms profile sync
pnpm exec carlinacms doctor
pnpm quality:static
pnpm test
pnpm build
```

`upgrade` previews changes by default. Its apply step updates package declarations
and installs the target train unless `--no-install` is selected. It never migrates
a database, commits, pushes or deploys. Review the reported schema requirements and
update both schema-owner targets and `carlinacms.schema.json` when required; retain
historical journals and adoption identities. A target schema version describes
what the application requires, not proof that the database has reached it.

Use packed tarballs in a disposable consumer to rehearse an unpublished release.
Production consumers must receive immutable registry packages; a rehearsal override
is not their final lockfile or evidence of registry publication.

## Moved imports

When a release moves a module between packages, `upgrade` rewrites the site's
imports. It reads every source file outside `node_modules`, build output and
directories whose name starts with a dot, and changes static `import` and
`export` declarations, `import('…').Name` type queries and dynamic imports
whose result is destructured or bound to a name used as `name.member`: an
import whose names all moved gets its new specifier, and one that mixes moved and unmoved
names is split in two. It matches text, not syntax, so a declaration quoted in
a comment or a string changes too. When a rewritten import needs a package the
site does not declare yet, `upgrade` adds it at the target version. The preview
lists every rewrite with its file and line; `--apply` writes them with the
package declarations and restores both if writing or installing fails.

Each move applies to targets from the release that made it. A CLI knows only
the moves up to its own release, so upgrading from an older CLI takes two runs:
the first `upgrade --apply` installs the new train, and running
`upgrade --to <version>` again uses the new CLI to preview its rewrites, then
`--apply` writes them. Run the site's formatter on the rewritten files.

What it cannot rewrite safely is reported as `! <file>:<line>` with the new
home: namespace imports whose members moved, a dynamic import that mixes moved
and unmoved names or whose names it cannot see, `vi.mock()` of a moved
specifier, default imports and a declaration with comments between
its braces. `--apply` then exits with status 1; a later run reports what still
names a moved specifier, but not a namespace import it has already pointed at
the new package, so change those before building.

The release that introduces `@carlinacms/domain-contracts` moves these:

| Old import                                                                   | New import                                                   |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `@carlinacms/core/private-domain-capabilities`, data-subject retention names | `@carlinacms/core/data-subject-retention`                    |
| `@carlinacms/core/private-domain-capabilities`, every other name             | `@carlinacms/domain-contracts`                               |
| `@carlinacms/core/calendar-channel-capabilities`                             | `@carlinacms/domain-contracts/calendar-channel-capabilities` |
| CRM, Booking, Payments and Calendar names from `@carlinacms/core`            | `@carlinacms/domain-contracts`                               |

## Thin-mount synchronization

Sites created before profile metadata existed should first run
`carlinacms profile adopt`, inspect the result, and then repeat it with
`--apply`. Adoption is deliberately conservative: an existing file that does
not match the installed starter is classified as customized. It is not
eligible for automatic replacement.

After installing a new release, run `carlinacms profile sync` and review the
preview. `--apply` copies only new mounts and mounts that still match their
recorded framework baseline. Customized or deleted mounts remain untouched.
Commit `.carlinacms-profile.json` with the implementation so later upgrades
can distinguish framework drift from intentional site behavior.

A site created before the social image route (`src/routes/media/[id]/social.jpg/+server.ts`)
shows it as `new`, and `--apply` copies it. A site that added its own copy
meanwhile, usually one that exports `serveOriginalMedia`, shows it as
`untracked`: delete the file and sync to take the template's, which serves the
1200 px JPEG.

The sync holds back a new or updated mount that imports a `$lib` or `#lib`
module the site lacks and the profile does not provide, and names the module;
doctor reports it as `profile-blocked`. Add the module, or keep the site's own
copy of the mount. A site created before the static tier receives
`src/lib/site/server/tier.ts` together with its `robots.txt` and
`sitemap.xml` mounts that import it, provided those mounts still match their
recorded baseline. A site that adopts its profile only after this upgrade has
the older mounts protected as customised: sync adds the helper, and the
`prerender` lines of the template's two mounts have to be merged by hand.

## Vite configuration

Add `carlinaCms()` to the plugins in `vite.config.ts` once:

```ts
import { carlinaCms } from '@carlinacms/sveltekit/vite';

export default defineConfig({
  plugins: [sveltekit(), carlinaCms()]
});
```

The plugin excludes the CMS packages from dependency pre-bundling, which the
admin interface needs under `pnpm dev`, and keeps the ProseMirror runtime in
the server build. It replaces the separate
`ssr.noExternal: [...carlinaCmsSsrNoExternal]` line; settings of this kind
then ship with the package rather than with the site.

The plugin also removes every `@carlinacms/*` package from Vite's
server-environment `ssr.external` list, whatever order the plugins are in.
vite-plugin-svelte adds the dependencies of a site's Svelte packages, such as
the CMS modules, to that list, and an explicitly listed external wins over
`ssr.noExternal`; because the CMS packages ship TypeScript, leaving one there
makes `vite dev` answer 500 with
`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`. A site that added
`ssr: { noExternal: [/^@carlinacms\//] }` to its `vite.config.ts` as a
workaround may remove it.

## Recipe route factories

`carlinacms profile sync` reconciles starter mounts only. Recipe files are
site-owned, so a site created before 0.11.0 keeps its copied Booking, Payments
and Consent route files even after the upgrade. `carlinacms upgrade` lists
the recorded recipe files that differ and the recipe files the current recipes
no longer write, and prints the refresh command with the site's own recipe ids.
From a clean tree, name every one of these recipes the site has; for a site
with all three:

```sh
pnpm exec carlinacms add booking consent payments --force
```

Naming a recipe the site does not have would add it, so leave out any it
lacks. The command replaces every recorded file of the named recipes and of
the recipes they depend on, prints each path grouped by recipe, and warns to
commit first. It also lists the files and dependencies the refreshed recipes no
longer use, without deleting them. Each listed file can be removed once the
site no longer imports it. Review the diff, remove what the list names
only after checking it, then run the site's install, check, test and build.

## Better Auth 1.7 (0.13.0)

0.13.0 moves the engine to better-auth 1.7.31 and
`@better-auth/oauth-provider` 1.7.31. The OAuth provider gains protected
resources and refresh-token rotation state. It adds `oauth_resource`,
`oauth_client_resource` and `oauth_client_assertion`, adds resource, replay and
logout columns to the token and consent tables, adds `alg` and `crv` to
`jwks`, and replaces `oauth_client.type` and `oauth_client.public` with
`application_type` and the client's registered `token_endpoint_auth_method`.

The auth tables belong to the site's own Drizzle history, so each site
generates and reviews this migration itself. Before changing anything, count
the registered agents:

```sql
SELECT COUNT(*) AS oauth_clients FROM oauth_client;
```

After `carlinacms upgrade --to 0.13.0 --apply`, regenerate the site's migration
from its composition schema:

```sh
pnpm db:generate
```

drizzle-kit asks whether each new `oauth_client` column is created or renamed
from an older one. Choose **create column** for every prompt; the backfill
below moves the data. Review the generated SQL. It creates the three new
tables, adds the new columns, and drops `public` and `type` at the end.

If the site's composition schema re-exports package schemas, and its last
Drizzle snapshot is older than the package migrations it has applied since,
the generated SQL also repeats those package changes: tables, columns and
indexes that `carlinacms migrate` already owns. Remove only those
package-owned statements, after checking that the database already has what
each one creates, and keep the generated snapshot as it is, so the site's next
`pnpm db:generate` reports no changes. Running them a second time would fail
on tables the database already has. Keep every auth statement and every
statement for the site's own tables: the snapshot records them as done, so a
site change removed here would not be generated again. The auth statements
match the reference site's migration
`apps/reference-site/drizzle/0011_dapper_captain_cross.sql`.

The migration makes the token and consent timestamps, and the access-token
value, `NOT NULL`. Better Auth 1.6 always fills them, but the 1.6 columns
allowed `NULL`, and MySQL cannot roll back a half-applied migration. Put this
guard before the first `MODIFY COLUMN` statement. It removes tokens that
cannot be used (1.6 already treats a token without an expiry as inactive) and
dates undated rows:

```sql
DELETE FROM oauth_refresh_token WHERE expires_at IS NULL;
DELETE FROM oauth_access_token WHERE token IS NULL OR expires_at IS NULL;
UPDATE oauth_refresh_token SET created_at = CURRENT_TIMESTAMP(3) WHERE created_at IS NULL;
UPDATE oauth_access_token SET created_at = CURRENT_TIMESTAMP(3) WHERE created_at IS NULL;
UPDATE oauth_consent SET created_at = COALESCE(updated_at, CURRENT_TIMESTAMP(3)) WHERE created_at IS NULL;
UPDATE oauth_consent SET updated_at = created_at WHERE updated_at IS NULL;
```

Separate the statements with `--> statement-breakpoint`, as in the rest of the
generated file. Then insert this backfill after the last
`ALTER TABLE oauth_client ADD` statement and before the first
`ALTER TABLE oauth_client DROP COLUMN` statement:

```sql
UPDATE oauth_client
SET application_type = CASE type
    WHEN 'web' THEN 'web'
    WHEN 'native' THEN 'native'
    WHEN 'user-agent-based' THEN 'native'
    ELSE NULL
  END
WHERE application_type IS NULL;

UPDATE oauth_client
SET token_endpoint_auth_method = 'none'
WHERE public = 1
  AND (
    token_endpoint_auth_method IS NULL
    OR token_endpoint_auth_method <> 'none'
  );

UPDATE oauth_client
SET client_credentials_scopes = '[]'
WHERE client_credentials_scopes IS NULL;
```

A client whose old `type` is neither `web`, `native` nor `user-agent-based`
keeps a null `application_type`. The engine does not register clients for the
`client_credentials` grant; a site that added one must assign its approved
machine scopes to `client_credentials_scopes` after the migration instead of
leaving the empty list.

Take the restore-checked backup immediately before applying the migration,
then apply it with the site's migration command (`pnpm db:migrate` for the
default starter). Confirm that the row count is unchanged and that every
client maps as intended:

```sql
SELECT client_id, application_type, token_endpoint_auth_method
FROM oauth_client
ORDER BY client_id;
```

The migration drops `oauth_client.public` and `oauth_client.type`, which 0.12
reads, so returning a migrated site to 0.12 means restoring the backup taken
before it, not reverting the code alone.

A site created from the 0.13.0 template already has the new shape in its
initial migration and needs no backfill.

Better Auth 1.7 binds an access token's audience to the resource the client
requests, and the engine now advertises `<origin>/api/mcp` as that resource.
MCP clients ask for it during authorisation and refresh, as the MCP
authorization specification requires. An agent holding a 1.6 refresh token
that does not send `resource` when it refreshes receives a token without an
audience, which the API refuses; let the agent reconnect and authorise again.
Existing clients need no new registration. The provider does not require a
per-client resource link, because a site migration cannot know its deployment
origin, and the engine issues tokens for this single resource.

## Svelte 5.62 deprecations (0.14.0)

The packages need Svelte 5.60.2 or later, and their own components compile on
Svelte 5.62 and later without warnings. Svelte 5.62 deprecates three forms a
site's own components may still use. The replacements compile on 5.60.2, so
move them before the site moves its `svelte` pin past 5.61:

- In a component that uses runes, `{@const x = y}` becomes
  `{const x = $derived(y)}`; `npx sv migrate const` rewrites them. A legacy
  component, one that still declares props with `export let`, keeps
  `{@const}` until it moves to `$props()`, since `$derived` does not compile
  there; Svelte 5.62 deprecates legacy mode as well.
- `class:active={condition}` becomes part of the `class` attribute:
  `class={['card', { active: condition }]}`, or `class={{ active: condition }}`
  when the element has no other class. Where an element also spreads props
  that may carry `class`, merge the two by hand, since the attribute after a
  spread replaces the spread's `class`.
- An action, `use:name={value}`, becomes an attachment. Wrap an existing action
  with `fromAction` from `svelte/attachments`:
  `{@attach fromAction(name, () => value)}`. For a form, use
  `{@attach enhanceForm(submit)}` from `@carlinacms/sveltekit/forms` in place
  of `use:enhance={submit}`; it takes the same callback.

`svelte-check` lists what remains once the site runs Svelte 5.62 or later.

## SvelteKit 3 (0.14.0)

The 0.14 packages accept SvelteKit 2.70.1 or 3 (`^2.70.1 || ^3`), and a site
created from the 0.14.0 template starts on SvelteKit 3.5.3 with adapter-node
6.0.7. From 0.15 the packages need SvelteKit 3, so a site makes this move on the
0.14 train. These are the steps in the order the template and the reference site
took them.

### 1. Declare SvelteKit 3

```sh
pnpm add -D @sveltejs/kit@3 @sveltejs/adapter-node@6
pnpm add -D @sveltejs/adapter-static@4   # a static tier site
pnpm add @opentelemetry/api
```

`sv migrate` refuses a project whose `@sveltejs/kit` is in `dependencies`, so
move it to `devDependencies` first. adapter-node 6 bundles devDependencies
into the server build and leaves only the site's `dependencies` external, so a
production install without devDependencies still runs the server; step 8
checks that. The server build imports `@opentelemetry/api`, an optional peer
of SvelteKit, so the site declares it in `dependencies`.

Remove a `cookie` override pinned to 0.6 or 0.7 from `pnpm-workspace.yaml` or
`package.json`. SvelteKit 3 needs `cookie` 2 and an override forces the older
version into the whole install. A dependency that still asks for an older
`cookie` gets its own copy under pnpm without one.

adapter-node 6 takes the request origin from `ORIGIN` as before, or from
`PROTOCOL_HEADER` and `HOST_HEADER` when `ORIGIN` is unset. A `paths.origin` in
the SvelteKit configuration takes precedence, and the adapter then ignores
`ORIGIN` with a warning. CarlinaCMS and Better Auth read `ORIGIN` too, so keep
the origin there rather than in `paths.origin`.

### 2. `carlinacms upgrade`

```sh
pnpm exec carlinacms upgrade --to <version>
pnpm exec carlinacms upgrade --to <version> --apply
```

The installed CLI does the work, and one older than 0.14 cannot move the
configuration. From an older train, let the first `--apply` install the new
packages and run the command again. On a site whose `@sveltejs/kit` is major 3
and that still has a `svelte.config.js`, `upgrade` moves the exported options into the
`sveltekit({...})` call of `vite.config.ts`, copies the imports they use, and
removes `svelte.config.js`. It refuses to move a configuration it cannot read
mechanically, such as one with a spread, a computed key or a value built by
local code, and names the reason: move that one by hand. On SvelteKit 2 it
leaves the configuration alone.

### 3. `sv migrate sveltekit-3`, one task at a time

```sh
npx sv@1.11.0 migrate sveltekit-3 --cwd . --no-git-check --no-install --confirm --tasks <task>
```

The migration acts on one `package.json`, has no workspace mode, and is not
idempotent: a second run on a migrated project fails in `package-json`. Run one
task per invocation and review its diff. `--no-git-check` skips the clean-tree
prompt; commit between tasks when the repository allows it.

| Task | What it does | What to review |
| --- | --- | --- |
| `package-json` | Moves Kit to `devDependencies` and adapter-node to 6, and runs `tsconfig` and `svelte-config` with them | A `svelte.config.js` with spread syntax stops it: move that configuration by hand first |
| `tsconfig` | Extends `$app/tsconfig`, sets `types: ["$app/types", "node"]` and an explicit include list | Keep the files the site checks, such as `scripts` and `tests`, in the include or in a quality tsconfig |
| `svelte-config` | Writes the config into `sveltekit({...})` and deletes `svelte.config.js` | Skip it when `carlinacms upgrade` moved the file |
| `environment` | Writes `src/env.ts` with `defineEnvVars` for the `$env/dynamic/public` variables, and `$app/environment` becomes `$app/env` | Without a schema a variable must be set, though an empty string passes; an optional one needs a schema that accepts `undefined` |
| `paths` | Rewrites `resolve('/x')` to a route ID | A computed path is not a route ID: see `cmsPath` below |
| `external-redirects` | Adds `{ external: true }` to `redirect()` calls with a literal external URL | It cannot see a URL built at runtime: review each redirect |
| `shallow-routing`, `params`, `imports`, `app-state` | Move `pushState`/`replaceState`, parameter matchers, moved SvelteKit APIs and `$app/stores` | Nothing to do when the site uses none of them |
| `lib-alias` | Adds the `#lib` imports map and rewrites `$lib` imports with file extensions | Run it after step 5's `profile sync`. It skips dot directories, so rewrite `.well-known` routes by hand, and it adds a bare `#lib` entry to remove when there is no `src/lib/index` |
| `collect-migration-instructions` | Writes `MIGRATION_TASKS.md` | Work through it and delete it |

The codemods reprint the code around what they change, so run the site's
Prettier after each task.

### 4. `#lib`

`$lib` still works through SvelteKit's alias, which SvelteKit 3 deprecates and
warns about on every command. The supported form is a subpath import in
`package.json`:

```json
"imports": { "#lib/*": "./src/lib/*" }
```

A subpath import carries the file extension: `#lib/site/auth.ts`,
`#lib/site/Component.svelte`. Add a bare `#lib` entry only if something imports
`src/lib/index`. Vite resolves the map under SvelteKit 2 as well, so a site can
make this move before the Kit one. A site still on SvelteKit 2 also sets
`"allowImportingTsExtensions": true` and `"noEmit": true` in its own
`tsconfig.json`: SvelteKit 3's generated configuration has both, SvelteKit 2's
does not, and the type check otherwise reports TS5097 for every `.ts`
specifier. The recipes and the profile mounts in this release import `#lib`, so
a site adds the map before it adds a recipe or runs `carlinacms profile sync`,
which holds back a `#lib` mount until the map is there. Mounts that import
SvelteKit 3 modules such as `$app/env/public` wait until the site runs
SvelteKit 3.

Add the map and `src/env.ts` (step 5), then run
`carlinacms profile sync --apply`, and only then the `lib-alias` task. The task
rewrites the engine's mounts too, and a mount it has changed counts as
customised, so later releases no longer update it.

### 5. `$app/env/public` and `defineEnvVars`

`$env/dynamic/public` is deprecated in SvelteKit 3. Declare each public
variable in `src/env.ts`:

```ts
import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
  PUBLIC_SITE_URL: {
    public: true,
    description: 'The public origin, such as https://example.com',
    schema: (input) => input
  }
});
```

and import it by name: `import { PUBLIC_SITE_URL } from '$app/env/public'`.
Without a schema a variable must be set when the server starts, though an
empty string passes. The schema above, which returns its input, makes
`PUBLIC_SITE_URL` optional, since the engine falls back to `ORIGIN` and then to
the request origin. A variable the site cannot run without needs a schema that
rejects `undefined` and the empty string. `$app/environment` is `$app/env` in
SvelteKit 3. A test configuration that aliases `$env/dynamic/public` to a stub
aliases `$app/env/public` instead.

### 6. Computed links: `cmsPath`

SvelteKit 3 types a path with a leading slash as a route ID and asks for its
parameters. A path built from content, a locale or a read model is not a route
ID, so use `cmsPath()` from `@carlinacms/sveltekit/kit-compat`, which 0.15 moves
to `@carlinacms/sveltekit/paths`:

```svelte
<script lang="ts">
  import { cmsPath } from '@carlinacms/sveltekit/kit-compat';
</script>

<a href={cmsPath(page.href)}>{page.title}</a>
```

Keep `resolve('/[locale]', { locale })` for a route ID whose parameters the
site knows. At runtime both majors return a concrete path unchanged, with the
configured base path. A file in `static` takes `asset('logo.svg')` from
`$app/paths`.

### 7. External redirects

A `redirect()` to another origin needs `{ external: true }` in SvelteKit 3; without
it the response is a 500. Add it to the site's own redirects to other origins,
or `{ external: ['https://provider.example'] }` to allow one origin. Engine routes
that redirect to a payment provider already do.

### 8. Server chunks

adapter-node 6 bundles devDependencies and Svelte libraries and leaves the
site's `dependencies` external. A bundled package can still leave one of its own
imports external, and that import resolves in a workspace checkout but not in a
production install. A site created before 0.14 has neither the check nor its
script: copy `scripts/verify-server-chunks.mjs` from
`node_modules/@carlinacms/cli/template/site/scripts/` and add
`"verify:server-chunks": "node scripts/verify-server-chunks.mjs"` to its
`package.json` scripts. After `pnpm build`:

```sh
pnpm verify:server-chunks
```

parses every server chunk and fails when a static import does not resolve from
the build, or when a bare package is not a production dependency. Declare the
missing package in `dependencies`, or bundle it through `carlinaCms()`.

### 9. `load` returns an object

SvelteKit 3 refuses a `load` that returns `null`, which SvelteKit 2 accepted.
Return `undefined` or an object, and check a value from a helper that may be
`null` with `if (value)` rather than `!== undefined` before returning it.

### 10. `enhanceForm`

`enhanceForm()` from `@carlinacms/sveltekit/forms` is an attachment that applies
each action result to the page the form was submitted from. SvelteKit 3
otherwise navigates to the action result's own location after a non-redirect
result, which drops the query string an editor panel or a language view is keyed
by. SvelteKit 2 applies the result in place. A form that uses its own
`use:enhance` callback keeps the navigation; use
`{@attach enhanceForm(submit)}` or return `navigate: false` from `update`.

## Cross-site requests and agent sign-in (0.14.1)

SvelteKit refuses a form request whose `Origin` is not the site's own, before
any hook runs. An OAuth client sends its token request as a form without an
`Origin`, so on every release before 0.14.1 an agent could register and get the
editor's consent but never receive a token. `createSiteHandle` now applies the
check itself, with two exceptions for requests that carry no cookies:

- `POST` to `/api/auth/oauth2/token` and `/api/auth/oauth2/revoke`;
- a request with an `Authorization: Bearer` credential, such as an agent's
  media upload.

SvelteKit's own check runs first, so switch it off in the SvelteKit options:

```ts
import { carlinaCmsCsrf } from '@carlinacms/sveltekit/vite';

sveltekit({
  // …
  csrf: carlinaCmsCsrf
});
```

On SvelteKit 2 it is `kit: { csrf: carlinaCmsCsrf }` in `svelte.config.js`.
Use it only with `createSiteHandle` in `src/hooks.server.ts`, and put that
handle first in a `sequence()`: a site with neither check accepts its forms
from any other site. `carlinacms doctor` reports that as an error. It warns when
it cannot tell that the site handle comes first, and while SvelteKit's check
still blocks agents.

Two differences to look for:

- A site that lists `csrf.trustedOrigins` moves the list to the
  `trustedOrigins` option of `createSiteHandle`.
- The check also runs in development and covers a `POST`, `PUT`, `PATCH` or
  `DELETE` without a content type, as SvelteKit 3 does and SvelteKit 2 does
  not. A script that sends one without a Bearer credential adds the site's
  `Origin` or a JSON content type.

Do not set `Referrer-Policy: no-referrer` on a page with a form. The browser
then sends `Origin: null` with it, and the check refuses the form, as
SvelteKit's own check does. `same-origin` also keeps the page's address from
other sites and lets the form through.

After deploying, a token request without an `Origin` should reach the auth
handler and answer 400, not 403:

```sh
curl -i -d grant_type=authorization_code -d code=x -d client_id=x \
  https://example.com/api/auth/oauth2/token
```

## SEO origin and package links (0.14.0)

The SEO helpers in `@carlinacms/sveltekit/seo` no longer read
`$env/dynamic/public`, so a site moving to SvelteKit 3 does not depend on that
module in the packages.

- `handleRobotsTxt` and `handleSitemapXml` take the origin as an argument and
  otherwise read `PUBLIC_SITE_URL`, or `ORIGIN`, from the process
  environment, which is where the server reads them in production. A static-tier site, or any build
  that keeps `PUBLIC_SITE_URL` only in a `.env` file, passes it, as the
  template does: `handleRobotsTxt(PUBLIC_SITE_URL)` and
  `handleSitemapXml(undefined, { siteUrl: PUBLIC_SITE_URL })`, since a
  build's process environment does not include `.env` values.
- `SeoHead` uses the request's origin when it is not given a `siteUrl`. A site
  whose `PUBLIC_SITE_URL` differs from the address it answers on, or that
  answers on several hosts, passes `siteUrl`, as the template's layout does,
  so its canonical URLs match its sitemap.

A site that calls `absoluteUrl`, `resolveSeo`,
`structuredData` or `resolveSeoPresentation` directly passes its origin, which
its type check will point out. A Booking `handoffTarget` must return a site
path starting with a single `/`.

## Public chrome labels (0.14.0)

The engine's interface messages now carry the labels a site's header, footer
and skip link need in every language, and a body rendered through
`EditableRichText` can take its media viewer, code and diagram labels from the
page. A site that still writes these labels in English changes four places.

1. Give the header and footer the page's messages, which the locale layout
   already loads, and read the labels from them:

   ```svelte
   <nav aria-label={messages.primaryNavigation}>…</nav>
   <nav aria-label={messages.languageMenu}>…</nav>
   <ThemeToggle storageKey={themeStorageKey} labels={themeToggleLabels(messages)} />
   <nav aria-label={messages.footerNavigation}>…</nav>
   ```

   `themeToggleLabels` comes from `@carlinacms/sveltekit/i18n/messages`.

2. Label the skip link from the page data in the root layout, which also
   serves pages without messages:

   ```svelte
   <script lang="ts">
     import { page } from '$app/state';
     const skipLabel = $derived(
       page.data.messages?.skipToContent ?? 'Skip to content'
     );
   </script>

   <a class="skip-link" href="#main-content">{skipLabel}</a>
   ```

3. In the locale layout, hand the messages to every `ContentRenderer` on the
   page:

   ```svelte
   <script lang="ts">
     import { setContentRendererMessages } from '@carlinacms/sveltekit/content/content-renderer-labels';
     const { data, children } = $props();
     setContentRendererMessages(() => data.messages);
   </script>
   ```

4. Run `pnpm db:seed` after deploying. It adds the new keys to each stored
   language with the built-in text, so editors find them among the language's
   messages in the admin. Until then the pages use the built-in text: a stored
   catalogue no longer fails a page over a key the engine added later.

The engine ships English and German text for the new keys. A site with other
languages translates them in the admin; until it does, they read in the
site's fallback language.

## Legacy News columns (0.14.0)

`@carlinacms/sveltekit:0010` drops `site_configuration.news_enabled` and
`site_configuration.news_slug`. The News module has kept both settings in
`news_configuration` since `@carlinacms/module-news:0002`, and `0003` copied
the site rows that existed when it ran. A row added later, such as the seed's
site row on a fresh schema, has no News row and reads as the defaults. 0.13.0
stopped writing the columns. A site without the News module loses two columns
nothing reads.

Site work: bump the SvelteKit schema version from 10 to 11 in
`carlinacms.schema.json` and in `package.json` (`carlinacms.schema.owners`).
An executor-applied installation applies the migration. A row without a News
row passes the preflight when it still holds the defaults; only non-default
values that never reached `news_configuration` are refused, and the message
names `@carlinacms/module-news:0003` when it is pending. Otherwise copy the
row's values into `news_configuration`, as `0003` does, then retry:

```sql
START TRANSACTION;
INSERT INTO news_configuration (id, enabled, slug)
SELECT id, news_enabled, news_slug FROM site_configuration
 WHERE id = 'site';
UPDATE site_configuration SET lock_version = lock_version + 1
 WHERE id = 'site';
COMMIT;
```

Use the refused row's `id` in place of `'site'`. Raising `lock_version`
makes a News settings form opened before the copy refuse to save, so it cannot
store the defaults it showed over the copied values. For the `site` row, entering
the two values in the News settings and saving does the same; saving there
without entering them stores the defaults the admin shows for a missing News
row, and the drop would then discard the legacy values. The preflight does not compare the
legacy values with the News row.

`0003` belongs to the upgrade to 0.12 and overwrites every News row with the
legacy columns, so it has to run before 0.13 does: 0.13 saves the News settings
to the News row alone. If it is still pending on a site that has run 0.13, stop
everything that writes to the site's database and copy the News rows back into
the columns first, so that `0003` changes none of them:

```sql
UPDATE site_configuration AS site
  JOIN news_configuration AS news ON news.id = site.id
   SET site.news_enabled = news.enabled, site.news_slug = news.slug;
```

A site-history installation applies its own drop, which skips the `0010`
preflight, so it makes the same check itself:

1. With the News module, confirm that `carlinacms_migrations` records
   `@carlinacms/module-news:0003`.
2. Run `pnpm db:generate` and review the two `DROP COLUMN` statements.
3. Stop everything that writes to the site's database, scripts included, and
   keep it stopped until the drop has run. With the News module, list the rows
   that would lose a non-default value:

   ```sql
   SELECT site.id, site.news_enabled, site.news_slug
     FROM site_configuration AS site
    WHERE NOT EXISTS (
            SELECT 1 FROM news_configuration AS news WHERE news.id = site.id
          )
      AND NOT (site.news_enabled = 1 AND site.news_slug = 'news');
   ```

   Copy each row it returns with the `INSERT` transaction above, until it
   returns none.
4. Apply the site's own migration and add `@carlinacms/sveltekit:0010` to
   `adoptedMigrations`.

The reference site's generated migration is `0012_glossy_sprite.sql`.

From 0.13, switch the running code to 0.14 first, check the site, and drop the
columns after that. 0.14 works with the columns present or absent. 0.13 selects
the whole `site_configuration` row for every public page and in the admin, so a
site that migrates while 0.13 runs fails until the new code is running, and
stays down if the deployment stops in between. A deployment that migrates a
running site before it switches needs the other order for this release; one that
stops the web process and the workers for both steps can keep its own. Coming
from an older release, upgrade to 0.13 first, or stop the site while all the
migrations run: the ones before `0010` have to run before the code that needs
them.

A site whose Drizzle snapshot is older than the package migrations its ledger
already applied sees the same two `DROP COLUMN` statements in
`pnpm db:generate`. The database lacks the columns after `carlinacms migrate
execute`, so remove those two statements and keep the generated snapshot, as
the [migration review](#migration-review) rule says for package-owned
statements.

To return a migrated site to 0.13.0 code, roll `@carlinacms/sveltekit:0010`
back through the guarded CLI before redeploying, or restore the backup taken
before it. Its rollback restores both columns with their original types and
defaults and copies `enabled` and `slug` from the News row. A process manager
or script that returns to the previous release by itself has to do the same.

A site-history installation that adopted `0010` and rolls it back also removes
`@carlinacms/sveltekit:0010` from `adoptedMigrations`. Otherwise the next plan
adopts it again, and its postflight refuses the restored columns. Its own drop
stays recorded in the site journal and does not run again, so when the site
returns to 0.14, `carlinacms migrate` applies `0010` itself, preflight
included.

## SvelteKit 2 support ends (0.15.0)

The packages need SvelteKit 3 (`^3`). A site still on SvelteKit 2 first
upgrades to the 0.14 train, which runs on both, and follows
[SvelteKit 3](#sveltekit-3-0140) there. `carlinacms upgrade` refuses a 0.15
target on a SvelteKit 2 site, and `carlinacms doctor` reports one as an error.

The compatibility modules are gone:

| Until 0.14 | Since 0.15 |
| --- | --- |
| `cmsPath` from `@carlinacms/sveltekit/kit-compat` | `cmsPath` from `@carlinacms/sveltekit/paths` |
| `Handle` from `@carlinacms/sveltekit/kit-compat` | `Handle` from `@sveltejs/kit/hooks` |
| `BeforeNavigate` from `@carlinacms/sveltekit/kit-compat` | `BeforeNavigate` from `$app/navigation` |
| `redirectExternal(status, location)` from `@carlinacms/sveltekit/server/kit-compat` | `redirect(status, location, { external: true })` from `@sveltejs/kit` |

`carlinacms upgrade` rewrites the `cmsPath` imports, in the second of the two
runs that [Moved imports](#moved-imports) describes. Change the others by hand;
the type check names them.

## Stripe API version `2026-12-16.endive` (0.15.0)

This section is for sites that take payments through
`@carlinacms/integration-stripe-checkout`. A site that has the package with
`enabled` set to false needs none of it.

The adapter now uses `stripe` 23.4.0 and API version `2026-12-16.endive`, and it
accepts webhook events in that version only. Stripe fixes an endpoint's version
when the endpoint is created, so the site needs a second endpoint. Both are on
during the switch: 0.14 accepts the events of the first and 0.15 those of the
second. Rehearse these steps in test mode first; test and live mode have
separate endpoints, secrets and payment method settings.

1. In the Stripe Dashboard, turn on every payment method the site lists in
   `paymentMethodTypes`. The list used to decide what Checkout offered. Stripe
   now offers only the listed methods that are also turned on in the Dashboard,
   and leaves out the others without an error.
2. Create a second webhook endpoint with API version `2026-12-16.endive` and
   the same four `checkout.session.*` events as the first. Use the site's
   webhook URL with `?version=2026-12-16.endive` added, which tells the two
   apart and which the route ignores. The Dashboard can only create an endpoint
   in Stripe's latest version. Once there is a newer one, use the Stripe API,
   which takes this version as `api_version`. Leave the first endpoint on. Until
   the new release runs, the site answers the second one with 400 and Stripe
   delivers those events again, for up to three days in live mode and three
   times over a few hours in test mode.
3. In the new release's environment, put the second endpoint's secret in
   `STRIPE_WEBHOOK_CURRENT_ENDPOINT_SECRET` and the first one's in
   `STRIPE_WEBHOOK_PREVIOUS_ENDPOINT_SECRET`.
4. Deploy at a quiet time. Checkout pages that are already open keep working,
   but a guest whose page is being created at that moment may have to start
   again when the payment hold ends. Then make a test payment with each method
   and check that the second endpoint's deliveries are answered with 200. Two
   kinds of delivery are answered with 400, and Stripe gives up on them in time:
   everything from the first endpoint, and the second endpoint's copy of an event
   that 0.14 had already handled.
5. Turn off the first endpoint once a return to 0.14 is no longer needed. Stripe
   does not deliver its refused events again after that. Remove
   `STRIPE_WEBHOOK_PREVIOUS_ENDPOINT_SECRET` with a later release.

To return to 0.14, restore its environment, with the first endpoint's secret as
the current one, while the first endpoint is still on. Stripe then delivers
again the events that 0.15 refused. After more than three days it has given up
on the older ones: if 0.15 did not handle such an event from the second endpoint
either, resend it to the first one. The Dashboard can resend an event for 15
days and the Stripe CLI for 30.

## Booking payment pages (0.15.0)

The payment, completion and cancellation pages get the site's copy as
`data.paymentPresentation`. It was `data.presentation`, which replaced the
layout's theme and brand of the same name on these pages. Rename it in the
three `+page.svelte` files under `src/routes/[locale]/booking/payment`, and in
any data that `siteCollectionView` or `decorate` returns for them. The
`presentation` option in the `+page.server.ts` files keeps its name. A page
that applies the layout's theme can now read it from `data.presentation`.

## Booking payment start notices (0.15.1)

When the payment start refuses or cannot start a payment, a guest's form post
now comes back to `/[locale]/booking/payment` with `?notice=…` in place of an
empty response. The page's load data carries `data.notice`:

| `data.notice` | What happened                                 | What the page offers |
| ------------- | --------------------------------------------- | -------------------- |
| `retry`       | A temporary failure, or a form gone stale     | The form, usually    |
| `pending`     | An earlier submission is still being handled  | The form, usually    |
| `refused`     | The start would not take this submission      | The form, usually    |
| `ended`       | Nothing is left to pay for in this session    | No form              |
| `null`        | No notice, or the payment's status says it all |                     |

The first three have no form while the payment is still `processing`, and
`pending` has none either before the payment exists: offer a link back to the
page instead. For `ended`, `data.paymentPresentation` is the `needs-assistance`
copy.

A page that does not read `data.notice` shows the form again wherever there is
one, without saying why. To add the notice to your own page, copy from the
Stripe Checkout recipe into `src/lib/site/booking-payment-presentation.ts` the
`BookingPaymentNoticeCode` type, the `englishNotices` and `polishNotices`
catalogues and the `bookingPaymentNotice` function, and copy the parts that use
them into `src/routes/[locale]/booking/payment/+page.svelte`. Say the dates are
held only where the page offers the form, and say no more about money than that
the attempt did not charge the guest: an earlier visit to the hosted page may
have been paid and not yet recorded.

A site that sends its own `handoffTarget` for a handoff is unchanged. A site
that collects by bank transfer needs that option, or a `siteCollectionView` that
shows the instructions: without either, the guest lands back on the payment
page with nothing new to read. Scripts and tests that post to the route without
a browser's `Sec-Fetch-Mode: navigate` get the same status codes as before.

## One `prosemirror-model` (0.15.1)

The rich-text editor needs exactly one copy of `prosemirror-model`. The site
template pinned it to 1.25.13, and `prosemirror-transform` 1.13.1 needs 1.26, so
a site created after that release, or one that updates its ProseMirror packages,
installs both. In `package.json`, declare the range the packages use:

```json
"prosemirror-model": "^1.25.13"
```

Then run `pnpm install` and `pnpm dedupe`. `pnpm why prosemirror-model` must
report a single version.

## Migration review

For a release with package migrations:

1. run `pnpm carlinacms migrate plan` against the target database;
2. inspect migration identities, dependencies, checksums, safety SQL,
   adoption-aggregate coverage and aggregate postflight artifacts where
   declared,
   database fingerprint, ledger fingerprint, and approval digest;
3. test both a fresh database and the supported upgrade fixture;
4. take a target-database backup and verify that it can be restored;
5. create the database-bound receipt with
   `pnpm carlinacms migrate backup-receipt`;
6. execute the separately controlled step with
   `pnpm carlinacms migrate execute --approve <reviewed-digest>`;
7. run application checks and the release's post-migration verification.

`migrate plan` is read-only. `migrate execute` is the only CLI command in this
workflow that mutates the database. It rejects a changed package artifact,
plan, target database, ledger, expired backup, missing restore verification,
or concurrent migration lock.

An installation whose site journal already created the package-owned shape
declares the exact identities in
`carlinacms.schema.json` as `adoptedMigrations`. Planning then selects
`adopt`; execution runs package postflight checks and records the ledger
without replaying the apply SQL. Do not add an adoption identity merely to
bypass a failing preflight.

An adoption aggregate is a reviewed replacement proof for a complete evolved
shape. It does not suppress ledger entries or permit a partial plan: every
covered migration must be selected or already recorded, and the runner checks
all ordinary and aggregate proof SQL before recording anything. If the
aggregate artifact, coverage, installed package, database, or ledger differs
from the reviewed plan, stop and regenerate the plan rather than editing it.

An existing site's Drizzle journal remains site-owned. Historical bootstrap
SQL and an empty package ledger do not prove adoption; package postflight checks
and the actual target ledger establish that evidence.

## Emergency overrides

A local package patch or packed artifact may be used temporarily to diagnose
an urgent issue. Record the override in source control and replace it with an
immutable published version promptly. Copying engine source into the
installation is not an upgrade mechanism.
