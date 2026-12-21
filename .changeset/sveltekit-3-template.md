---
'@carlinacms/cli': minor
'@carlinacms/sveltekit': patch
---

The CLI template builds on SvelteKit 3.5.3 with adapter-node 6.0.7 and
adapter-static 4: its configuration lives in `vite.config.ts`, its imports use
`#lib`, `PUBLIC_SITE_URL` comes from `$app/env/public` declared with
`defineEnvVars`, and it declares `@opentelemetry/api`. Its recipes and presets
follow. A packed starter still builds on SvelteKit 2.70.1 in a verifier
variant, so both majors in the peer range are proven.

`carlinacms upgrade` moves a SvelteKit 3 site's `svelte.config.js` options into
the `sveltekit({...})` call of `vite.config.ts` and removes the file. It
refuses a configuration it cannot move mechanically, and leaves a SvelteKit 2
site's configuration alone; it reads the major from a declared range only
when the range admits one major, and otherwise from the installed copy.
The profile mounts now import `#lib`, so `carlinacms profile sync` holds a
mount back until the site's `package.json` maps `#lib/*`, and checks that the
site modules it imports exist through either prefix. A mount that imports a
SvelteKit 3 module such as `$app/env/public` waits until the site runs
SvelteKit 3, and one that imports an environment variable waits until the
site's `src/env.ts` declares it. When `upgrade` both rewrites imports in `svelte.config.js` or
`vite.config.ts` and moves the configuration, the move keeps the rewrites.

`createSiteHandle` reads the query string only outside prerendering, so a
static tier build with a database configured prerenders instead of failing on
`event.url.searchParams`.

Site work: follow "SvelteKit 3 (0.14.0)" in `docs/guides/upgrade-site.md`.

Migration: None.
