---
'@carlinacms/sveltekit': patch
---

Keep every `@carlinacms/*` package in the SSR bundle under `vite dev`.
vite-plugin-svelte lists the dependencies of a site's Svelte packages, such as
the Calendar and CRM modules, as SSR externals before any other plugin's config
runs, and Vite gives an exactly listed external precedence over `noExternal`
without checking its file type. A site with those modules (the full starter
profile, for example) therefore answered 500 on `/admin/login` under
`vite dev`, with `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING` for
`@carlinacms/domain-contracts`, which ships TypeScript. `carlinaCms()` now
removes every CMS package from each server environment's external list once
all `config` hooks have run, whatever order the plugins are in. Production
builds were not affected.

Site work: a site that added `ssr: { noExternal: [/^@carlinacms\//] }` to its
`vite.config.ts` to work around this may remove it.

Migration: None.
