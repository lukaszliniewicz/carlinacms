---
'@carlinacms/sveltekit': minor
'@carlinacms/agent': minor
'@carlinacms/media': minor
'@carlinacms/cli': minor
'@carlinacms/module-booking': minor
'@carlinacms/module-calendar': minor
'@carlinacms/module-consent': minor
'@carlinacms/module-contact': minor
'@carlinacms/module-crm': minor
'@carlinacms/module-documentation': minor
'@carlinacms/module-news': minor
'@carlinacms/module-payments': minor
'@carlinacms/module-people': minor
---

The packages need SvelteKit 3: the peer range is `^3` and no longer accepts
SvelteKit 2.70. A site on SvelteKit 2 upgrades to the 0.14 train first, which
runs on both, and moves to SvelteKit 3 there. `carlinacms upgrade` refuses a
0.15 target on a SvelteKit 2 site, and `carlinacms doctor` reports one as an
error.

`cmsPath` moves from `@carlinacms/sveltekit/kit-compat` to
`@carlinacms/sveltekit/paths`. The rest of the compatibility modules is gone:
`Handle` comes from `@sveltejs/kit/hooks`, `BeforeNavigate` from
`$app/navigation`, and `redirectExternal(status, location)` is
`redirect(status, location, { external: true })`.

Site work: run `carlinacms upgrade` twice, since the new CLI rewrites the
`cmsPath` imports in the second run. Change imports of the other names by hand.

Migration: None.
