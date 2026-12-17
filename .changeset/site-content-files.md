---
'@carlinacms/sveltekit': minor
'@carlinacms/cli': minor
---

A site's pages, navigation, settings, redirects and images can live in JSON
files that every part of the site reads.

`parseSiteContent` from `@carlinacms/sveltekit/server/content/site-content`
reads `pages.json`, `navigation.json`, `settings.json`, `redirects.json` and
`media.json` (the format `pnpm media:manifest` already imports) and returns
the engine's page and navigation records. It derives ids, page groups,
translation sources and navigation addresses from page keys, keeping ids
within 36 characters, and checks what types cannot: one slug per locale and
page, the home page, translations for every locale unless a page lists the
locale in `untranslated`, navigation targets, media keys, alt text for heroes,
raster social images, a file listed under two keys or at a path the media
import would refuse, ids that two keys derive alike, and redirects that start
at live page addresses or lead in a circle. Navigation items in several areas
get ids per area, and an item may link to a path of the site that is not a
page, such as a module's listing. It
throws one `SiteContentError` that lists every problem with its file and JSON
path. Media keys are single safe names, and redirect paths may not use the
hosts' pattern syntax (`*`, `/:name`). The package ships JSON Schemas for the
files in `schemas/`. `mediaManifestFormatProblem` from
`@carlinacms/sveltekit/server/media-manifest` reports, without reading files
or the database, why `importMediaManifest` would refuse a manifest's format.

New sites keep their content in `content/`, with `docs/content.md` for
editors and agents. `src/lib/site/content.ts` parses the files for the
fallback provider, and `pnpm content:verify` checks them, each image
against its SHA-256 and `media.json` against the media import's rules, without a build or a database; the generated CI runs it.
The seed reads the same files. It links a page's hero and social image to the
asset the media import stored with the same checksum, writes the page's media
usage rows, and seeds `redirects.json` into the redirect table without
touching an existing redirect, refusing one that starts at a page the
database serves or closes a loop with its redirects. On a later run it links media imported since
the first seed to pages nobody has edited, changing only their media: a page
someone unpublished stays unpublished. `pnpm run setup` imports the
images in `content/media.json` after creating the administrator and seeds
again, so one command takes the content files, images included, into a
database.

Existing sites keep their own `content.ts` and seed and need no change. A
site that wants the files copies `content/`, `src/lib/site/content.ts`,
`scripts/seed.ts`, `scripts/content-verify.ts` and the `content:verify`
script from the starter and moves its pages into `pages.json`. The derived
ids match those of the starter's own pages, so a database seeded from an
unchanged starter keeps its rows; a page a site added with its own id gets a
new one.

The content fallback no longer serves a draft page to a public read, which
matches what a database-backed site does.

Migration: None.
