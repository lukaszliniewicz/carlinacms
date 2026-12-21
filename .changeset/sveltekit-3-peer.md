---
'@carlinacms/agent': minor
'@carlinacms/media': minor
'@carlinacms/sveltekit': minor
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

The packages support SvelteKit 2.70.1 and SvelteKit 3. Each peer dependency on
`@sveltejs/kit` reads `^2.70.1 || ^3`, so a site on either major installs
without a peer warning and runs the same package source. The reference site
builds and verifies on SvelteKit 3.5.3 with adapter-node 6.0.7, which exercises
the upper bound in this repository; the CLI template still scaffolds a
SvelteKit 2 site.

Forms that use `enhanceForm` apply the action result to the page they were
submitted from, so a panel or language view stays open when the page address
carries the state it shows. SvelteKit 3 otherwise navigates to the action
result's own address after a save.

Site work: None. A site moves to SvelteKit 3 when it chooses; the steps follow
in the upgrade guide.

Migration: None.
