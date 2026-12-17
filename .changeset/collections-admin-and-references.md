---
'@carlinacms/core': minor
'@carlinacms/sveltekit': minor
---

Collections get admin screens: a sidebar entry per collection, a list of one
language's records with their state and manual ordering, and an editor that
creates a record on its first save and then saves, publishes, translates,
unpublishes and removes it through the collection operations. The editor's
save covers both `collection.create` and `collection.update`.

A new `reference` field kind names one page or collection record, declared
with its `targets`. It works in collections, page surfaces and data blocks;
every write path refuses a missing target with `reference_not_found`, and the
editor offers a picker fed by `GET /api/admin/reference-targets`. Public
reads resolve references in the reading language into
`PublicCollectionRecord.references`, `PageContent.references` and a data
block component's `references` prop, keyed by `referenceKey`; an unpublished
target resolves to `null`. Data block components now always receive
`references`; a site passes the page's references to `setDataBlockRendering`.

`@carlinacms/sveltekit/server/collections/public` and
`@carlinacms/sveltekit/server/collections/route` are narrow entry points for
site code; `loadCollectionRoute` serves a routed collection's detail page with
page-shaped SEO data. See `docs/collections.md`.

Migration: None.
