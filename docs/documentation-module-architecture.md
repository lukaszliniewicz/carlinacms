# Documentation module architecture

Status: accepted for the first reusable implementation

## Purpose

`@carlinacms/module-documentation` adds structured, multilingual product
documentation to a CarlinaCMS application. The package owns documentation
semantics, persistence, operations, agent guidance, neutral administration
components, and headless public data. Each installation continues to own its
public components, copy, and CSS.

The module is intentionally part of the normal CarlinaCMS application. It does
not introduce a second MCP server, authentication boundary, media library, page
store, translation system, or publication workflow.

## Architectural boundaries

The implementation preserves the platform dependency direction:

```text
site implementation -> documentation module -> CarlinaCMS engine packages
```

The documentation module:

- depends only on public CarlinaCMS package exports;
- reuses core page groups, localized pages, revisions, publication snapshots,
  translation metadata, media assets, and audit events;
- owns only shared documentation configuration and hierarchy metadata;
- exposes headless route data and semantic, replaceable administration UI;
- supplies MCP registrations to the site's existing Carlina MCP handler; and
- contains no installation-specific names, colors, markup, or content.

The consuming site:

- selects the module and mounts its SvelteKit routes;
- renders the public index and document layouts;
- owns responsive navigation, typography, and theme-token values;
- supplies or imports documentation content; and
- chooses when a validated draft is published.

## Content and persistence model

A documentation node is a core page group plus one localized core page per
available translation. The page kind is `documentation`. This deliberately
reuses existing draft, revision, translation, SEO, validation, and publication
contracts.

The module adds two tables:

### `documentation_configuration`

One singleton record controls whether public documentation is enabled and the
localized-route section slug. It has an optimistic `lock_version` and normal
timestamps. The v1 slug is shared between locales, matching the current News
configuration contract; localized document slugs remain first-class.

### `documentation_entries`

One record per page group stores:

- `page_group_id`, the primary key and core page-group foreign key;
- `parent_page_group_id`, nullable for a top-level node;
- `sort_order`, stable among siblings;
- `navigation_hidden`, for landing or supporting pages that should not appear
  in the tree;
- `audiences`, optional presentation/search metadata;
- `minimum_version`, optional presentation/search metadata;
- `lock_version` and timestamps.

Hierarchy is shared across languages so translations cannot silently drift into
different information architectures. Titles and slugs come from the localized
pages. A missing or unpublished translation is represented explicitly in
readiness data and never substituted into a public URL.

Moves reject missing parents, self-parenting, descendant cycles, excessive
depth, and stale lock versions. Sibling order is deterministic by
`sort_order`, localized title, then stable ID.

## Public paths and route data

The default section slug is `docs`.

- Index: `/[locale]/[documentationSlug]`
- Document: `/[locale]/[documentationSlug]/[ancestorSlug]/[documentSlug]`

Route resolution verifies every ancestry segment, publication state, locale,
and current module configuration. A document cannot be reached through an
ambiguous or stale hierarchy path.

The runtime returns headless data for:

- the visible localized tree;
- breadcrumbs;
- an H2/H3 table of contents with stable fragment identifiers;
- previous and next visible documents in reading order;
- last-updated information;
- translation availability and localized alternate paths;
- audience and minimum-version metadata; and
- an in-memory public search index over title, introduction, body text, and
  hierarchy labels.

The runtime decorates document SEO with a canonical path, localized
alternates, breadcrumb metadata, and `TechArticle` structured data. Public
paths and published documents contribute to maintenance checks and the
sitemap. Search excludes drafts and pages marked `excludeFromSearch`.
Installations calling `loadDocumentationIndexRoute`, `loadDocumentationPageRoute`, or the runtime's `resolvePublicIndex` pass `interfaceLanguage: event.locals.interfaceLanguage` when a user is signed in, so the edit view's chrome follows the editor's interface language; anonymous loads carry no such key.

## Authoring and translation

Creation produces a primary-locale draft and its hierarchy record in one
transaction. Normal core page operations then edit, validate, revise,
translate, review, publish, and unpublish it. This avoids a parallel editor and
keeps side-by-side translation behavior identical to other localized content.

The module administration screen provides:

- a keyboard-usable hierarchy view;
- draft creation;
- move, reorder, navigation visibility, audience, and minimum-version editing;
- direct links into the core page and side-by-side translation editors;
- per-locale draft/publication status and coverage; and
- module configuration.

Translation readiness reports missing pages, stale or unreviewed translations,
and unpublished localized variants. Agents receive the same information
through read operations.

## Documentation operations, REST and MCP

The module declares and registers these operations:

- `documentation.page.list`: hierarchy, localized variants, state, and paths;
- `documentation.page.read`: one localized node with route and navigation data;
- `documentation.search`: published documentation search for a locale;
- `documentation.page.create`: create a primary-locale draft;
- `documentation.page.update-metadata`: move/reorder/hide and edit shared
  metadata with optimistic locking; and
- `documentation.configuration.update`: enable/disable and change the section
  slug with optimistic locking.

The site's existing MCP handler registers corresponding site-prefixed tools.

A site that selects the module also mounts its REST routes explicitly, by
passing `createDocumentationApiRoutes({ registry })` from
`@carlinacms/module-documentation/server/rest` as a `moduleRoutes` entry to
`createEngineApiRoutes` in its API route. The engine checks each declared
operation id against the registry and the routes given for it, mounts the
routes, and adds the ids to the OpenAPI manifest. Passing the bundle's
`operationIds` as `restOperationIds` in the MCP application makes the
capabilities endpoint map advertise the documentation routes too.

Agent guidance makes the safe workflow explicit:

1. inspect the documentation tree and translation coverage;
2. create or select a draft;
3. upload media through the existing `upload_media` tool;
4. set accurate alternative text and focal position;
5. update the page with structured figure, gallery, Mermaid, code, table, or
   callout blocks;
6. create and review translations side by side;
7. validate content and links; and
8. publish only after the user's explicit approval.

Media remains globally reusable and discoverable. Screenshot upload is tested
through the general MCP handler, not a documentation-only transport.

## Rich media and lightbox contract

The shared rich-text figure supports image and video assets. Its persisted
attributes include media ID, source, media kind, alternative text or accessible
label, caption, focal point, intrinsic dimensions when available, and one of a
small set of aspect-ratio presets. The presentation reserves the selected
aspect before the asset loads, uses cover cropping with the stored focal point,
and preserves an explicit uncropped option.

Public figures and gallery items opt into the shared lightbox using semantic
data attributes. The reusable lightbox supports:

- images and controls-enabled video;
- a real modal focus boundary with focus restoration;
- Escape, previous/next keyboard navigation, and announced position;
- image and diagram zoom in/out/reset, with cursor-anchored wheel zoom;
- mouse/pen drag panning and arrow-key panning in the focused media region;
- native touch scrolling and browser pinch zoom, without intercepting video controls;
- captions and accessible names;
- reduced-motion preferences; and
- a no-JavaScript link to the original asset.

The component owns behavior and stable class hooks. Wheel zoom is bounded to
100–400%; Shift-wheel and horizontal scrolling retain their native behavior.
Plus/minus zoom and zero resets. Arrow keys navigate the gallery unless the
zoomed media region has focus, where they pan the visible content instead.
Switching items resets zoom and scroll position.

The installation owns colors, spacing, breakpoints, and visual treatment. Its
`.lightbox-media-stage` must have a bounded size and `overflow: auto` or
`overflow: scroll`. The component fits image dimensions to that viewport,
preserves their intrinsic aspect ratio and grows their actual layout box when
zooming. This keeps the painted image and scroll area consistent on a fresh
page. Zoom waits until image and viewport dimensions are available. Diagram SVGs
must fill their `.lightbox-diagram-svg` wrapper without a conflicting inline
maximum width. The component disables size transitions while zooming so
scroll anchoring uses the rendered geometry. Full-viewport presentation is an
installation choice: a fixed dialog with `inset: 0`, zero margin, uncapped
dimensions and space for the controls and safe areas.

Ensure containment does not exclude media from the stage's scrollable overflow.
Reserving scrollbar tracks prevents the fit box
from changing size when an enlarged image first needs scrolling.

## Mermaid diagram contract

Mermaid is a presentation-neutral built-in block rather than a
documentation-only extension. Persistence keeps the editable definition,
localized accessible title and description, optional visible caption, and
stable block ID in semantic HTML. Generated SVG is never persisted. The
source, accessibility fields, caption, and visible node labels participate in
the normal side-by-side translation workflow.

The editor validates syntax in a live preview. Publication repeats validation
on the server, limits source length and edge count, and rejects Mermaid
initialization directives or frontmatter configuration. The framework fixes
strict Mermaid security while implementations own diagram colors through the
documented `--cms-diagram-*` variables.

Public rendering dynamically imports Mermaid only when a page contains a
diagram and renders each diagram as it approaches the viewport. Framework
post-processing removes active SVG content, supplies the localized SVG title
and description, and prevents external references. A diagram can be opened in
the shared modal viewer; the cloned SVG receives unique internal IDs, keyboard
zoom controls, a scrollable enlarged stage, focus containment, and focus
restoration. If rendering fails, the source remains visible as a readable
fallback.

Video imports initially accept MP4 and WebM originals. Import validates file
signatures rather than trusting extensions, records the real MIME type, and
serves byte ranges so browser seeking works. V1 does not transcode video; sites
must upload a browser-compatible source and may add a derivative provider
later.

## Documentation-specific authoring features

The shared block catalog includes accessible code and Mermaid blocks because
both are basic documentation primitives. Code blocks preserve plain code text
and an optional safe language label; public enhancement supplies a copy
control without making copying a requirement. H2/H3 headings receive
deterministic public IDs for tables of contents and shareable fragment links.
Existing tables, lists, callouts, links, figures, and galleries remain
available.

## Accessibility and security requirements

- One page-level H1; document body headings use ordered H2/H3 levels.
- Navigation landmarks, current-page state, breadcrumbs, and table-of-contents
  labels are exposed to assistive technology.
- Navigation drawers and lightboxes trap modal focus and restore it on close.
- Images require meaningful alternative text unless deliberately decorative;
  video requires an accessible label and captions are strongly prompted.
- Touch targets, contrast, zoom, reflow, reduced motion, and forced colors are
  verified in the implementation site.
- Persisted HTML is sanitized. Media URLs must be local asset routes. Video
  signature and size checks happen before persistence.
- MCP tools follow the existing scopes, idempotency, optimistic-lock, audit,
  validation, and explicit-publication policies.

## Versioning and adoption

The module participates in the exact synchronized CarlinaCMS release train and
ships a package-owned, reversible migration manifest. Package publication is a
separate protected release action. A consuming site updates all
`@carlinacms/*` packages together, applies the package migration through the
guarded Carlina CLI workflow (or adopts only an audited equivalent pre-existing
schema), regenerates its composed schema, and keeps its own Drizzle journal
unchanged unless site-owned schema also changes.

Production deployment is likewise separate from implementation, validation,
versioning, and publication authorization.
