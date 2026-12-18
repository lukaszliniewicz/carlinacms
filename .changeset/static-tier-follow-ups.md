---
'@carlinacms/sveltekit': patch
'@carlinacms/cli': patch
---

Follow up on the static tier and the media library.

Pages outside a locale route (the root, the not-found page and error pages)
now take the site's default locale for `lang` and `dir`, where they carried
`lang="en"`. The generated site's error page and the reference site's link home
to `/`, which sends visitors to their saved or preferred language and falls
back to the default locale, where they linked to `/en`. An existing site
keeps its own `src/routes/+error.svelte` and changes the link the same way.

Deleting a media asset repeats its in-use check after taking the asset lock. A
page save that committed its usage row between the first check and the lock is
now seen, and the deletion answers `media.in_use` instead of removing an asset
a page still shows.

Importing a file whose checksum matches an existing asset writes the original
back when the stored file is gone, where it reported the asset as imported
while it could not be served. This covers the media manifest import that
`pnpm run setup` runs, and an ordinary upload of the same file.

Migration: None.
