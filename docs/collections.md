# Collections

Status: current guide
Last reviewed: 2026-12-16

A collection is a record type that a site or module declares in code and
editors fill in: blog posts, FAQs, testimonials, events. It needs no module
code, no site migration and no site-written admin screen. Records live in two
engine tables, `collection_records` and `collection_publications`
(`@carlinacms/sveltekit:0008`), on the localized record store, so drafts,
publication, revisions, translation state, media usages and audit work as
they do for People.

Collections are a fixed query surface. Records are listed by locale and
status, ordered manually, by first publication or by title, and filtered by
one tag. Anything that needs relations, joins, richer queries, workflow
beyond draft and publish, per-record permissions, personal data or
validation beyond the field schema remains a module.

## Declaring a collection

```ts
import { defineCollection } from '@carlinacms/core/collections';

export const posts = defineCollection({
  id: 'posts',
  moduleId: 'site',
  label: 'Posts',
  itemLabel: 'Post',
  title: 'title',
  ordering: 'newest',
  tags: true,
  fields: [titleField, summaryField, bodyField, coverField],
  route: { segment: 'blog', seo: { description: 'summary', image: 'cover' } }
});
```

List it in the `collections` of the module that declares it (the site module
for a site). Fields use the editable-surface field kinds and keep their stable
paths: each collection validates through a synthetic surface
`collection.<id>`, so rich text is sanitised and translations are checked as
for pages, including a rich-text field's allowed blocks. Field paths are
flat (no dots), since a record's values are one object keyed by path.
Required fields are required in drafts too.

| Option | Default | Meaning |
| --- | --- | --- |
| `id` | | Stable identifier, lower-case words joined by hyphens, at most 48 characters |
| `title` | | A required, publicly readable single-line text field that names each record |
| `localized` | `true` | `false` keeps records in the primary locale and serves them in every locale |
| `ordering` | `'manual'` | `'manual'` (reorderable), `'newest'` (first publication) or `'title'` |
| `tags` | `false` | Free tags, normalised to lower case, at most 20 per record |
| `route` | none | `/{locale}/{segment}/{slug}` detail route; records then need a slug to publish |
| `schemaVersion` | `1` | Stored with every record's values |

The registry refuses a duplicate id, two collections with one route segment,
a reserved segment (`admin`, `api`, `media` and the site's root files), a
title that is not a required text field, SEO paths of the wrong kind and
fields that expose visibility.

## Slugs

A routed collection derives a record's slug from its title unless one is
given. A slug is unique per collection and locale among drafts and among
publications: a draft may rename its slug while the publication keeps the old
one until it is published again, and neither can be taken by another record.
A taken slug answers 409 with `details.field = 'slug'`, including one derived
from a title another record already uses; the caller then sends its own slug.
A translation copies
its source's slug unless the target language already uses it, in which case
the translator chooses one before publishing. Changing a published slug
changes the record's URL; no redirect is recorded yet.

## Operations, REST and MCP

One fixed set of core operations serves every collection, each taking the
collection id:

| Operation | Role | REST | MCP tool |
| --- | --- | --- | --- |
| `collection.catalogue` | editor | `GET /api/v1/collections` | `list_collections` |
| `collection.list` | editor | `GET /api/v1/collections/{collection}/records` | `list_collection_records` |
| `collection.read` | editor | `GET …/records/{id}` | `get_collection_record` |
| `collection.create` | editor | `POST …/records` | `create_collection_record` |
| `collection.translate` | editor | `POST …/records/{id}/translations` | `create_collection_translation` |
| `collection.update` | editor | `PATCH …/records/{id}` | `update_collection_record` |
| `collection.reorder` | editor | `PUT /api/v1/collections/{collection}/order` | `reorder_collection_records` |
| `collection.publish` | publisher | `POST …/records/{id}/publish` | `publish_collection_record` |
| `collection.unpublish` | publisher | `POST …/records/{id}/unpublish` | `unpublish_collection_record` |
| `collection.remove` | administrator, operator attestation | `DELETE …/records/{id}` | `remove_collection_record` |

The engine mounts the REST routes and lists them in OpenAPI. The MCP tools are
registered only on a site that declares a collection. A write sends `values`
keyed by field path; an update replaces the fields it sends and keeps the
others, and `null` clears an optional field. Publication may save changes in
the same call. The translation-review policy applies as it does for pages.
The manual order is a property of the list, not of a record's content, so a
reorder takes effect on the public site at once, without publication. It
sends the whole order of one language, so a manually ordered collection
holds at most 2,000 records per language. Withdrawing a record and
publishing it again starts its first-publication date afresh. A REST
removal sends `operatorAttested: true` with the lock version, as the MCP
tool does. Every answer carries only the field values the caller's role
may read.

## Admin screens

Every collection gets an entry in the admin sidebar (editors and above) and
two screens. `/admin/collections/<id>` lists the records of one language with
their state (draft, live, live with unpublished changes), the languages each
exists in, and up and down controls for a manually ordered collection.
**New** (in the primary language, where records start) opens an empty
editor at `/admin/collections/<id>/new`; the record is
created by its first save, with every field at once, so required fields
never block creating one. `/admin/collections/<id>/<record>` edits the
fields through the same structured field controls as page sections, plus the
slug and tags, and offers publishing, translation into the missing
languages, unpublishing and, for administrators, removal. Each action calls
the operation REST and MCP call, with the same roles.

## Reference fields

A `reference` field names one page or one record. Declare its `targets`, any
of `{ type: 'page' }` and `{ type: 'record', collection: '<id>' }`; the
registry refuses a target collection no module declares. The stored value is
`{ type: 'page', id: <page group id> }` or
`{ type: 'record', collection, id: <translation group id> }`, so one value
means the same target in every language, and a reference is `shared` across
languages unless declared otherwise. Reference fields work in collections,
page surfaces and data blocks.

Every write path, and the page dry run, refuses a reference it adds to a
page or record that does not exist, with `reference_not_found` and the
field's path. References the content already held are not checked again: a
target removed later, or one not published yet, stays stored and resolves
to `null`, so the site renders nothing for it and saving the content that
names it still works. The check is a plain read, so it catches mistakes
rather than guaranteeing integrity against a concurrent removal.

A page reference can name pages the engine routes at `/<locale>/<slug>`.
Pages of a module content type with its own route (a news article, say) are
not offered and resolve to `null`, since only that module knows their path.
The editor offers the pages and records of the language being edited,
drafts included and marked.

Public reads resolve references in the reading language:
`PublicCollectionRecord.references`, `PageContent.references` and the
`references` prop of a data block component map `referenceKey(value)` from
`@carlinacms/core/editable-surfaces` to `{ type, title, href }` or `null`. A
record of an unrouted collection resolves with an empty `href`.

```ts
const value = record.values['read-next'];
const target = isStructuredReferenceValue(value)
  ? record.references[referenceKey(value)]
  : null; // render target.title linked to target.href when it is set
```

A site that renders data blocks passes the page's references to
`setDataBlockRendering` as `references: () => data.page?.references`.

## Public reads

`@carlinacms/sveltekit/server/collections/public` exports:

- `loadCollectionList(id, locale, { tag, page, pageSize })`: one page (at most
  100) of published records in the collection's order;
- `loadCollectionRecord(id, locale, slug)`: one published record with its
  alternates in the other active languages and its canonical path;
- `createCollectionsRuntime()`: an application runtime that adds published
  records of routed collections to the sitemap and the public path list. Add
  it to the site's `createApplicationRuntime` list.

`@carlinacms/sveltekit/server/collections/route` exports
`loadCollectionRoute(id, locale, slug)`, which a site's detail route calls:
it answers 404 for a collection without a route or a slug with no
publication, and returns the record with page-shaped SEO data (title,
description and image from the route's `seo` field paths, canonical path and
alternates) for `SeoHead`. Site code imports these two narrow entry points
rather than `@carlinacms/sveltekit/server/collections`, which also carries
the REST routes and operation registrations.

Both loaders read publications only and return an explicit public shape:
public-readable values with media decorated by their responsive `source`, the
title, slug, tags, detail path and publication dates, and none of the
editorial state (lock versions, review flags, source snapshots).
