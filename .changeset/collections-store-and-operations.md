---
'@carlinacms/core': minor
'@carlinacms/sveltekit': minor
'@carlinacms/cli': patch
---

Collections: record types a site or module declares with `defineCollection`
from `@carlinacms/core/collections` and lists in a module's `collections`.
Records live in two new engine tables on the localized record store, with
per-locale slugs that are unique among drafts and among publications, a
fixed set of filter and sort columns and optional tags. The core operations
`collection.catalogue`, `collection.list`, `collection.read`,
`collection.create`, `collection.translate`, `collection.update`,
`collection.reorder`, `collection.publish`, `collection.unpublish` and
`collection.remove` take the collection id, follow the localized record
policy (editors draft, publishers publish and unpublish, administrators
remove with operator attestation), are mounted under `/api/v1/collections`
and listed in OpenAPI, and have MCP tools on sites that declare a collection.
`@carlinacms/sveltekit/server/collections` exports the public list and detail
loaders and `createCollectionsRuntime()`, which adds routed records to the
sitemap. See `docs/collections.md`.

The localized record store gains optional, generic support used by
collections: a scope that restricts a store to part of shared tables, slug
uniqueness across drafts and publications, a publication projection,
`unpublish`, the acting user's id on creation, and the write intent, actor
and translation source in the input-validation context. Modules that do not
use them are unchanged. Every localized record store now writes inside the
API idempotency envelope's transaction when called through REST or MCP, so a
record and its stored replay commit or roll back together.

Migration: apply `@carlinacms/sveltekit:0008` to move the SvelteKit schema
from version 8 to 9; it creates `collection_records` and
`collection_publications`. A site-history installation generates the same
tables from its Drizzle schema (`drizzle-kit generate`), applies its own
migration, and adds `@carlinacms/sveltekit:0008` to `adoptedMigrations` in
`carlinacms.schema.json` with schema version 9 there and in `package.json`.
Rollback is refused while any collection record, publication or collection
media usage remains.
