---
'@carlinacms/core': patch
'@carlinacms/domain-contracts': patch
'@carlinacms/sveltekit': minor
'@carlinacms/agent': patch
'@carlinacms/media': patch
'@carlinacms/cli': minor
'@carlinacms/integration-altcha': patch
'@carlinacms/integration-google-calendar': patch
'@carlinacms/integration-icalendar': patch
'@carlinacms/integration-stripe-checkout': patch
'@carlinacms/integration-turnstile': patch
'@carlinacms/module-booking': patch
'@carlinacms/module-calendar': patch
'@carlinacms/module-consent': patch
'@carlinacms/module-contact': patch
'@carlinacms/module-crm': patch
'@carlinacms/module-documentation': patch
'@carlinacms/module-news': patch
'@carlinacms/module-payments': patch
'@carlinacms/module-people': patch
---

A generated site's `/admin` now hydrates under `pnpm dev`.
`@carlinacms/sveltekit/vite` exports `carlinaCms()`, a Vite plugin that
excludes every `@carlinacms/*` dependency from dependency pre-bundling and
keeps the ProseMirror runtime in the server build. Vite cannot pre-bundle a
component whose imports are relative or whose state lives in a rune module,
so without the plugin the dependency scan fails and the admin chunks answer
504. The starter's `vite.config.ts` already uses the plugin; `ssr.noExternal`
is no longer written by hand. The other exports, `carlinaCmsCodeSplitting`
and `carlinaCmsSsrNoExternal`, are unchanged.

`carlinacms create --preset content` now writes a posts collection: a
site-declared `defineCollection` with no module, migration or admin screen of
its own, localized labels and copy, and public list and detail routes under
`/[locale]/posts`. The admin collection screens and the REST and MCP
operations come from the engine. The preset summary states this. The content
preset runs its queues inside the web process, like the card preset, so a
single-instance site stays one process.

`carlinacms add <recipe> --force` reports each file it replaces, grouped by
recipe, and warns to commit first before it writes. It also names files and
dependencies the refreshed recipes no longer use, without deleting them, and
says when no file differs. The site records the last recipe output in
`package.json` (`carlinacms.recipeOutput`) so a later train can name what it
retired.

`carlinacms upgrade` lists recorded recipe files that differ from the CLI's
recipe output and names the refresh command. Its applied plan is written to
`node_modules/.cache/carlinacms/carlinacms-upgrade-plan.json` and the path is
printed, so it no longer lands unformatted in the site root. The moved-import
check now matches only `require` and `vi.mock` family positions instead of any
string literal, so a package name in a test fixture no longer makes
`upgrade --apply` exit 1.

`carlinacms doctor` and `upgrade --apply` treat a missing migration journal
as a warning naming `pnpm run setup` when the site has generated no migrations
at all; SQL files without a journal remain an error.

Every published package now ships its `CHANGELOG.md`. The starter has a
`start` script, `node --env-file-if-exists=.env build`, so a production
server loads `.env` and `/healthz` can answer; the generated run instructions
and the starter README use `pnpm start`.

## Site work

Add `carlinaCms()` to the plugins in `vite.config.ts` once:

```ts
import { carlinaCms } from '@carlinacms/sveltekit/vite';

export default defineConfig({
  plugins: [sveltekit(), carlinaCms()]
});
```

The plugin sets the CMS dependency exclusion and the ProseMirror server list
itself, so the separate `ssr.noExternal: [...carlinaCmsSsrNoExternal]` line is
no longer needed. After this change, further Vite settings of this kind ship
with the package.

Sites created before 0.11.0 that still carry copied Booking, Payments or
Consent route files adopt the current package factories with
`carlinacms add <recipe> --force` after committing their work; the command
lists every file it replaces and the files and dependencies the refreshed
recipes no longer use. The upgrade guide describes this.

Migration: None.
