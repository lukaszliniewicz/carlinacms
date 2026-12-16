# ADR 0002: Declarative editability and the default platform profile

- Status: accepted
- Date: 2026-07-26
- Decision owners: platform maintainers

## Context

CarlinaCMS already owns generic media, page lifecycle, rich-text editing,
translation, SEO, authentication, administration primitives, and agent
operations. Operating installations prove the complete editing workflow, including a custom
homepage editor, and show that a branded implementation may use
several fixed custom layouts whose meaningful text does not fit naturally
inside one free-form `bodyHtml` field.

At the time of this decision, the generated starter installed many
foundations but did not mount a coherent baseline administration and
frontend-editing experience. Custom page components could also read
implementation-owned constants that generic page operations could not address.
Making every such component a generic block would move presentation into the
engine and create a visual page builder, which is outside the product
direction. The current starter mounts the accepted baseline profile through
thin site-owned routes; optional creation overlays such as CRM remain explicit
installation composition rather than runtime plugins.

Brand assets and presentation variables have the same issue. Logos,
colours, fonts, and shape choices may be legitimate user settings, but the
implementation must retain control over which values exist and how they
affect its CSS.

## Decision

### 1. Default product profile

Every generated CarlinaCMS installation will include and visibly mount a
default product profile consisting of:

- page draft, revision, publication, frontend editing, and translation;
- the built-in content-block kit;
- media library, picker, public routes, worker entry point, and agent tools;
- SEO fields and site-wide SEO defaults;
- authentication, users, security, and agent-access administration;
- locales, interface messages, navigation, redirects, and maintenance;
- a capability-driven administration shell.

For conventional pages, this is a complete prebuilt authoring experience:
edit the rendered page, insert and reorder items from a bounded registered
block palette, manage media and galleries, translate, revise, and publish. An
implementation selects the allowed palette and presentation; it does not
reimplement the lifecycle or shared editor mechanics.

These remain physically owned by their appropriate packages. “Core product”
does not collapse SvelteKit, media, agent, and framework-independent code into
one package.

### 2. Presentation remains implementation-owned

An implementation owns public components, layout, style, routes, and unusual
behavior. The engine never attempts to reproduce an arbitrary implementation
from stored layout configuration.

The implementation declares what content and presentation settings are
editable. Undeclared values remain code-owned.

Where visual context affects an editorial decision, frontend edit mode keeps
the real public renderer mounted and adds declared controls to it. The generic
structured editor remains a full-editor and fallback view; it is not the
preferred replacement for a meaningful custom composition.

### 3. Editable-content taxonomy

CarlinaCMS distinguishes:

- **fields** for individual typed values;
- **surfaces** for fields and collections inside a fixed custom layout;
- **block regions** for user-composable ordered page structure;
- **domain content** for independently managed records and business
  lifecycles.

A fixed card layout does not require a block merely because card text is
editable. A card collection becomes structurally editable only when its
declaration allows visibility, ordering, insertion, or removal.

Surface collections and composable blocks have separate structural contracts.
A surface independently declares value, visibility, order, and count; count
governs bounded add/remove. A block definition declares insertion, removal,
reorder, duplication, and child structure. Neither contract makes arbitrary
layout, CSS, geometry, hierarchy, or behavior editor-owned.

### 4. Declarative editable surfaces

An editable surface declaration contains:

- a stable ID and schema version;
- stable field paths and collection item IDs;
- value types, defaults, and validation;
- localized, shared, inherited, or code-owned classification;
- independently declared value, visibility, ordering, and count controls;
- role, scope, publication, and audit policy;
- media roles and translation guidance;
- UI and agent guidance.

Structured page content participates in the normal draft, revision,
publication, restoration, validation, translation, SEO, and optimistic-lock
lifecycle. The exact additive persistence design is implemented only after
the package-migration executor is proven.

A custom surface may deliberately be only partly editable. An absent
capability is code-owned by design, not an invitation to infer a control from
the DOM. The surface description, edit-mode guidance, and agent guidance name
both the values editors may change and the structure or behavior that requires
a repository-level code change.

### 5. Translation uses stable paths

Translation state is not restricted to a closed list of page fields.
Schema-derived field paths and stable collection item IDs identify structured
translation units. Source hashes, snapshots, outdated detection, review
state, and review policy apply consistently to core fields, structured
fields, and blocks.

### 6. Blocks remain explicit

Built-in and custom blocks have stable kinds and schema versions. Their
definitions include validation, localized fields, media roles, structure
capabilities, rendering/editing adapters, migration policy, and agent
guidance.

A custom block that editors fill in is a data block: a registered block with
a field schema in the editable-surface field kinds. It is stored in the page
HTML as one empty element whose attribute holds its values as JSON, edited
through a form generated from the schema, validated on the server against the
same schema, rendered by the site component its renderer adapter names, and
tracked for translation by block id. A page kind's editor profile may list the
block kinds its body allows; the palette, paste and server validation all
enforce that list. Built-in blocks declare their markup, from which the body
sanitiser's allowlist is derived, so the catalogue and the sanitiser cannot
drift apart.

Implementation status, 2026-12-16: data blocks and per-kind `allowedBlocks`
are implemented (P3.1). Data blocks are placed only in the page body; a
rich-text field inside a data block, or a data block inside a rich-text surface
field, is not yet supported.

The existing HTML representation remains supported. This decision does not
authorize a big-bang block-storage rewrite.

### 7. Brand assets use media roles

User-changeable logos and default social images use media IDs, localized
metadata where appropriate, and media-usage protection. Static assets remain
valid for decorative implementation assets and bootstrap fallbacks.

The immutable `SiteDefinition` retains deployment identity, namespaces, and
fallback brand data. Persisted brand settings override only declared public
presentation values.

### 8. Themes are constrained declarations

The platform defines a small base vocabulary for light/dark colours,
typography, and shape. Implementations declare:

- which base tokens they consume;
- which tokens users and agents may edit;
- defaults and constraints;
- allowed local font stacks;
- optional namespaced site tokens.

Stored theme values are validated data and resolve to CSS custom properties.
They cannot contain arbitrary CSS, JavaScript, imports, or remote font URLs.

Resolved semantic tokens are the default integration path, not a requirement
that every component share one visual treatment. A custom component may use
validated namespaced tokens or deliberate code-owned CSS. Only values exposed
for editor control must pass through the constrained theme declaration.

### 9. UI and agent parity

Equivalent UI, REST, and MCP actions invoke the same operation. Every
operation declares permissions, scopes, side effects, lock behavior,
idempotency, and audit metadata.

Anything writable through the baseline dashboard must have MCP coverage
unless it is explicitly classified as human-only with a documented reason.
MCP manages declared site content and configuration; changing undeclared
layout or behavior remains a repository-level development task.

### 10. Thin site mounts

SvelteKit filesystem routes remain site-owned and visible. Reusable packages
export components, load/action factories, and endpoint handlers; the starter
generates thin mounts. Implementations may replace public renderers and add
site-specific administration without copying engine source.

### 11. Contract-driven custom extensions

Custom presentation and domain behavior integrate through registered
contracts rather than a widget catalogue. A site or module may provide a
purpose-built renderer and data-management UI while declaring its stable
fields or records, localization, media roles, SEO/text extraction, structural
capabilities, validation, operations, migrations, editor adapters, and agent
guidance.

Translation state, media derivatives and delivery, drafts, revisions,
publication, permissions, locking, audit, REST, and MCP remain shared platform
services. A custom extension does not create a parallel content or
localization system.

Novel extensions begin in the implementation that needs them. They are
promoted to reusable modules only after their contract is stable or another
implementation proves real reuse. Module extraction must not be a prerequisite
for creative site work.

### 12. Framework and dependency boundary

Framework-independent declarations remain in `@carlinacms/core`. Public and
editor adapters use the supported Svelte/SvelteKit integration. Persisted
extension data joins the installation's composed Drizzle schema and immutable
migration history and is changed through repositories, services, and
registered operations rather than incidental production SQL.

Specialized external libraries belong to the site or module that owns the
feature. Adding one custom map does not add its mapping dependency to the
engine. Direct dependencies must be declared and reviewed for server-rendering
compatibility, licensing, security, accessibility, maintenance, and bundle
impact.

## Consequences

- Custom branded layouts remain straightforward Svelte code.
- Fixed card sections in a branded implementation can be editable and translatable without
  becoming generic blocks.
- An installation can retain a custom mosaic layout while reusing common lifecycle and
  administration primitives.
- The registry gains durable public concepts that require compatibility
  policy and package migration discipline.
- Structured content and theme declarations require new validation,
  diagnostics, fixtures, and agent capability output.
- The generated starter mounts the default profile through thin site-owned
  routes; future additions must remain capability-driven and explicit.
- Admin navigation must be capability-driven instead of assuming every route
  exists.
- Site authors must classify editability deliberately rather than leaving
  visible editorial copy only in component constants.

## Rejected alternatives

### Make every custom component a block

This confuses editable values with user-owned layout, encourages generic
presentation in the engine, and makes fixed branded pages unnecessarily
complex.

### Infer editable regions from rendered HTML

DOM inference is fragile across component changes, cannot express reliable
validation or permissions, and gives translation and agents unstable
identities.

### Store arbitrary CSS as a theme

Arbitrary CSS undermines validation, security, accessibility, performance,
and an implementation's design contract.

### Keep all custom-page copy in source code

Code-owned fallbacks are useful, but visible editorial content that users or
agents are expected to manage must have persisted stable identities.

### Move all default behavior into `@carlinacms/core`

This would violate the framework-independent boundary and mix browser, server,
SvelteKit, media-worker, and protocol concerns.

### Copy one installation's administration into every implementation

Copied screens and handlers would diverge. Proven generic behavior belongs in
reusable packages and is mounted through site-owned route wrappers.

## Delivery

Implementation rules are maintained in the
[implementation authoring guide](../../implementation-authoring.md).
