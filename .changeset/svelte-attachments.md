---
'@carlinacms/sveltekit': minor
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
'@carlinacms/integration-altcha': minor
'@carlinacms/integration-turnstile': minor
---

The packages' components no longer use syntax that Svelte 5.62 deprecates, so
a site on Svelte 5.62 or later compiles them without warnings: `class:`
directives became `class` objects and arrays, `{@const}` tags became
declaration tags with `$derived`, and actions became attachments. The CLI
template and its recipes follow, and new sites start on Svelte 5.63.0.

`@carlinacms/sveltekit/forms` exports `enhanceForm`, SvelteKit's `enhance` as
an attachment: `<form method="POST" {@attach enhanceForm(submit)}>`, with the
same submit callback `use:enhance` takes. Every admin and module form uses it.

Site work: the packages need Svelte 5.60.2 or later (the peer range was
`^5.56.5`). A site's own components keep compiling on any Svelte 5 version
from 5.60.2; the upgrade guide says how to move them off the deprecated
syntax before the site moves to Svelte 5.62 or later.

Migration: None.
