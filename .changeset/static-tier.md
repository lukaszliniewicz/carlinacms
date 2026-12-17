---
'@carlinacms/sveltekit': minor
'@carlinacms/media': minor
'@carlinacms/cli': minor
---

A simple site can be built into plain files for Cloudflare Pages or Netlify,
with no database or server: the static tier.

`carlinacms create --tier static` writes `"carlinacms": { "tier": "static" }`
into the site's `package.json` and refuses `--with` and `--preset`: the tier
serves core pages only. One codebase serves both tiers. `svelte.config.js`
reads the field and builds with `@sveltejs/adapter-static` (now a dev
dependency of every new site) or `adapter-node`. On the static tier the
public routes are prerendered, with `entries()` from the content files, and
`pnpm build` (now `scripts/build.mjs`) derives the images, prerenders with
no database and a one-off authentication secret, then writes `_headers` and
`_redirects` and fails if a published page is missing, a page or sitemap
entry is not a published page, server code or a server route is present, or
a file contains that secret, or a navigation link or redirect leads to an
address that was not built. Prerendering follows links between pages and
stops the build at a broken one; a link to a redirected address is allowed.
Assets load from absolute addresses, and `404.html` is a prerendered page
that offers each language's home page. `/` lists the languages and a small script sends
the visitor to the one they chose before or their browser prefers; without
scripts a refresh goes to the default. The language switcher now remembers
the choice in the locale cookie, which the full tier's `/` redirect reads
too, and it offers the site's other active language instead of assuming
English and Polish; a site with one language shows none. `scripts/static-server.mjs` serves a build as the hosts do, sending
`/en/` and `/en.html` on to `/en`, so `pnpm
test:public` checks it with its headers. The generated `docs/static-hosting.md`
covers both hosts, an nginx example, why GitHub Pages is not supported, and
the move to the full tier: remove the field and run `pnpm run setup`, which
seeds the database from the same content files.

`@carlinacms/sveltekit/server/security-headers` holds the public security
headers: `createSiteHandle` sends them as before, and `staticHostHeaders()`
writes the same values into `_headers`, so the tiers cannot drift apart.
`staticHostRedirects()` writes `_redirects`. `@carlinacms/media/server/derivative-rendering`
exports `renderMediaDerivative`, the media worker's encoder, which
`pnpm media:derive` uses for the static tier's images; their URLs come from
the engine's `projectResponsiveImageSource`. `carlinacms doctor` recognises
the static tier and does not ask it for a migration journal.

The starter's page loader no longer reads the query string while
prerendering, its public page renders the hero image, and its footer links
to the editor only on the full tier.

Existing sites are on the full tier and need no change: without the field a
site builds and runs exactly as before.

Migration: None.
