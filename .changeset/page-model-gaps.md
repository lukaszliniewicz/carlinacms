---
'@carlinacms/core': minor
'@carlinacms/sveltekit': minor
'@carlinacms/module-news': patch
'@carlinacms/cli': minor
---

Pages gain the editorial controls they lacked.

An editor creating a page now chooses its kind: the standard page, or a kind
a page-editor profile for the `page` content type names for that choice with
`creation: { label, description }`; `initialStructuredContent` there gives a
new page of the kind its starting structured content, such as fixed
collection items editors cannot add. Kinds offered this way must be
hyphenated identifiers of at most 32 characters, as the creation API takes
them. Existing profiles offer nothing new until they add `creation`. `page.create` (`create_source_page`,
`POST /api/v1/page-groups`) accepts the chosen `kind`, and the site overview
lists the choices as `creatablePageKinds`. A custom draft of an offered kind
can be deleted, not only a standard page.

A publisher can move a page to a new address in its language with
`page.change-slug` (`change_page_slug`, `PUT /api/v1/pages/{id}/slug`, the
"Page address" panel of the page editor). A live page's publication moves
with it and a permanent redirect leads from the old address; redirects that
led to the old address are pointed at the new one and menu links follow, so
old links take one hop. Undoing a move removes the reverse redirect rather
than creating a loop. An address held by another page, or by an active
redirect, is refused with `page.slug_taken` or `page.slug_redirected`;
creating a page or a translation at a redirected address is refused the same
way, since the redirect would hide it. Other languages keep their addresses,
and the home page's cannot change. Database redirects are now sent with
`Cache-Control: no-store`, so no browser or cache keeps a redirect that a
page moved back to an earlier address would turn into a loop.

A publisher can schedule the saved draft of a page for publication with
`page.schedule` (`schedule_page_publication`,
`PUT /api/v1/pages/{id}/publication-schedule`) and cancel it with
`page.cancel-schedule` (`cancel_page_publication_schedule`, `DELETE` on the
same path), or from the "Scheduled publication" panel of the page editor. The
draft is validated when it is scheduled and published as it was then. The
time must carry an explicit offset; the editor sends the publisher's own.
Publishing or unpublishing by hand cancels a pending schedule, and media the
scheduled version shows stays protected from deletion until it is published
or cancelled. Generated sites gain `scripts/publication-worker.ts` and
`pnpm publication:worker`, which runs `runPagePublicationWorker` from
`@carlinacms/sveltekit/server/page-publication-worker`; run it as a
supervised process. It publishes at the page's current address. Kinds of a
content type that a module routes itself (News articles) are left to the
module; a module kind served at the page address, such as a contact page, is
scheduled and moved like any page.

The News publication worker now claims only article schedules and locks the
article before its schedule, as every page writer does, and the News
lifecycle cancels only a pending schedule, keeping completed ones as history.
Deploy the web process and both workers from the same release: an older News
worker would claim core page schedules it cannot publish.

Administrators manage website languages on a new Languages screen
(`/admin/languages`, the `languages` admin capability): add a language as a
draft, follow its checklist, edit its interface messages beside the primary
language's, make it live or return it to draft, and edit its names. The
locale administration service now returns a `locales.…` code with each
refusal.

Migration: None.
