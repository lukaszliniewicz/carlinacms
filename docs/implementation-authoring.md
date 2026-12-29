# Customizing a CarlinaCMS installation

Status: current authoring guide
Last reviewed: 2026-10-12

Start with the generated default site, then replace only the installation-owned
presentation and domain composition you need. Keep editing, translation, media,
SEO, authentication, operation policy, revisions and publication on their shared
platform paths. [Creation](create-site.md) covers setup and route mounts, and
the [quality gates](quality-gates.md) cover validation.

## Choose the extension point

| Requirement | Declaration or export | Installation work |
| --- | --- | --- |
| Conventional pages | `coreCmsModule`, `RegularPage`, built-in block kit | Public styles, selected content and thin mounts |
| Fixed custom layout with editable copy/media | `EditableSurfaceDefinition`, structured-content helpers | Own renderer, stable field paths and declared editing controls |
| Page kind omits standard fields | `PageEditorProfileDefinition` | Select visible fields separately for frontend/admin editing; retain canonical stored values |
| Editor-composable content | `defineDataBlock` for a section editors place and fill in; built-in and managed block contracts | A field schema, one public component mapped to its renderer adapter, and `allowedBlocks` on the page kind's profile where the palette should be narrower |
| Records editors list and fill in (posts, FAQs, testimonials) | `defineCollection` in a module's `collections` ([guide](collections.md)) | Declaration, public rendering and, for a detail route, a thin mount |
| Independently managed records with relations or domain rules | Site domain or proven reusable module | Repository/service/operations, schema, projection and thin mounts |
| Editable presentation | `createBaseThemeDefinition`, namespaced theme tokens | Defaults, consumed/editable vocabulary, CSS and accessibility |
| Reusable integration | Versioned Core capability plus server provider | Explicit composition, provider configuration and supervised effects |
| Agent/API behavior | Operation policy and explicit MCP/REST adapters | Namespace, scopes, mounted routes and lifecycle parity |

Use exported `@carlinacms/*` subpaths. Browser code imports browser-safe contracts;
server scripts use precise `server/*` subpaths. For standalone operation context,
use `server/operation-context` rather than a barrel that can initialize SvelteKit
`$env` or route state. The agent/media facades are stable supported boundaries
within the synchronized train; their current physical implementation locations
are not an invitation to import private files.

## Simple site

Keep `coreCmsModule` and the generated `siteModule` in the registry, the generated
site definition/runtime, complete server schema and thin mounts. Supply site
identity, active locales, fallback content, brand media roles, theme vocabulary,
SEO and authentication/agent namespaces. Optional [profiles](architecture/creation-profiles.md)
are explicit initial composition; they do not upgrade existing installations.

A published package update changes reusable behavior. Site-owned files and copied
quality tooling remain installation-owned; review them separately. Pin one exact
train and verify a real packed consumer before relying on new exports.

## Fixed custom page

A heading, card collection or house plan can retain a custom renderer while
exposing only meaningful editorial leaves. A minimal surface is:

```ts
import type { EditableSurfaceDefinition } from '@carlinacms/core/editable-surfaces';

export const homeCopy = {
  id: 'example.home-copy',
  moduleId: 'example',
  schemaVersion: 1,
  label: 'Home copy',
  labels: { de: 'Text der Startseite' },
  description: 'Editable copy rendered by the site-owned home page.',
  appliesTo: { contentTypeId: 'page', pageKinds: ['home'] },
  fields: [{
    path: 'heading', kind: 'text', label: 'Heading', required: true,
    labels: { de: 'Überschrift', pl: 'Nagłówek' },
    maxLength: 140, localization: 'localized',
    capabilities: { value: true, visibility: false, order: false, count: false },
    permissions: { read: 'public', write: 'editor' }
  }]
} satisfies EditableSurfaceDefinition;
```

Editors read `label` and `description`; agents read them too, together with
`agentGuidance`, which the editor never shows. To give editors the site's
wording in another interface language, add translations beside the default, as
`labels` does above: `labels` and `descriptions` on the surface and on each
field, `itemLabels` on a collection field and `labels` on an enum option, each
keyed by language code. The editor uses the translation for its interface
language, then the one for the language without its region (`de` for `de-AT`),
then the default. Validation and agent responses keep the default wording.

Register it in the owning module's `editableSurfaces`. Read canonical
`structuredContent` with the exported helpers and provide a code-owned fallback
for an older page without the payload. Use shared field/surface editor controls
in the real renderer. Do not infer content from DOM text or send view-model
media/theme projections back as canonical values.

Collections use stable item IDs across reorder and translations. Value,
visibility, order and count are independent permissions; declare bounds and new
item fields. The normal page operation owns validation, lockVersion, draft,
revision, translation, audit and publication. Custom presentation does not create
a second save system. Private leaves are projected out before anonymous output.

Frontend editing keeps the actual composition mounted when visual context matters.
Page-editor profiles hide inapplicable controls; they do not erase stored fields
or narrow the canonical API. Browser acceptance still covers save/reload,
translations, conflict, keyboard/focus, narrow layouts, themes and dirty-leave.
Key `PageEditor` by the canonical `page.id` when a route or host can load a
different record. Its local draft intentionally snapshots a loaded page; SvelteKit
can reuse route components across parameter changes. The generated route provides
this identity boundary and cancels the previous editor's pending work on teardown.

## Predefined and custom blocks

The default editor has an explicit built-in ProseMirror kit: text/headings/lists,
quotation/code/table, feature cards, media/gallery and diagrams. Registered
metadata carries identity, version, localized fields, media roles, structural
capabilities and authoring guidance; the built-ins' `markup` also produces the
body sanitiser's allowlist. Managed blocks place domain content whose records
are edited through their own operations.

### Markup a page body keeps

A save cleans the submitted body. Scripts, event handlers, unsafe addresses and
free styling always go. Beyond that, a body keeps the markup that registered
blocks declare: the built-in kit and any block of the site's own modules, through
its `markup` (the wrapping `tag`, its `classes`, and the inner `tags` with their
attributes and classes). A declaration may name layout, text, links and local
media only; the registry refuses to start with anything else.

A seed or an import can write markup no block declares. Such a block stays as it
is while nobody changes it: other blocks can be edited around it, it can be moved
or copied, and reverting or restoring a version brings it back whole. In the
visual editor it is a sealed block that can be moved and deleted. When a save
does change it, the clean-up applies and the result says what went:

- `removedMarkup` lists each affected block with a code (`page.markup_removed` or
  `page.block_taken_apart`), its `blockId` and the markup, in the admin, REST and
  MCP alike. In a page pair it has a `source` and a `target` list.
- A save that would take apart a block already on the page is refused with 422
  `page.markup_removal_unacknowledged` and changes nothing. Send it again with
  `acknowledgeRemovedMarkup: true` to accept the loss. New content is never
  refused for this; its loss is only reported.

`pnpm db:seed` prints seeded blocks whose markup an edit would remove
(`reportSeededMarkup` from `@carlinacms/sveltekit/server/content/seed-markup`).
Declare that markup on a registered block, or make the section a data block.

A **data block** is the way to give editors a custom section they can place
anywhere in a body. Declare it with `defineDataBlock` from
`@carlinacms/core/data-blocks`, using the editable-surface field kinds (text,
link, media, number, boolean, enum and collections of those; rich text inside a
block is not supported yet):

```ts
import { defineDataBlock } from '@carlinacms/core/data-blocks';

export const callToActionBlock = defineDataBlock({
  id: 'example.call-to-action',
  moduleId: 'example',
  kind: 'call-to-action',
  schemaVersion: 1,
  label: 'Call to action',
  description: 'A heading, a sentence and one link.',
  renderer: 'example.call-to-action',
  fields: [
    {
      path: 'heading',
      kind: 'text',
      label: 'Heading',
      required: true,
      maxLength: 90,
      localization: 'localized',
      capabilities: { value: true, visibility: false, order: false, count: false },
      permissions: { read: 'public', write: 'editor' }
    }
  ],
  agentGuidance: 'Keep the heading short.'
});
```

List it in the module's `blocks`. The page HTML stores it as one empty
`section.data-content-block` whose `data-block-data` attribute holds the values
as JSON; `serializeDataBlock` writes one. Editors fill it in through a form
generated from the fields, the server validates the values with the surface
validator on every write path (UI, REST and MCP), and translation tracks it by
block id like any other block. Render it by mapping the renderer adapter to a
component in a layout that wraps the public page and the edit view:

```svelte
<script lang="ts">
  import { setDataBlockRendering } from '@carlinacms/sveltekit/content/data-block-rendering';
  import CallToActionBlock from './CallToActionBlock.svelte';

  const { data } = $props();
  setDataBlockRendering({
    blocks: [callToActionBlock],
    components: { 'example.call-to-action': CallToActionBlock },
    media: () => data.page?.blockMedia
  });
</script>
```

The component receives `values`, `kind`, `blockId`, `media` (responsive image
sources by media ID; `dataBlockImage` turns a media value into
`ResponsiveImage` props) and `preview`, which is true inside the editor, where
the same component previews the block inertly. The reference site's call to
action (`apps/reference-site/src/lib/site/blocks.ts`) is a worked example.

`allowedBlocks` on a `PageEditorProfileDefinition` lists the persisted block
kinds a page kind's body may contain, and must include `paragraph`. The editor
palette, its toolbar, paste and import offer only those, and the server rejects
any other block with `page.blocks_invalid`. Blocks a page already had before
its kind was restricted stay accepted, up to the number it holds, so an
existing page can still be saved. A rich-text surface field's `allowedBlocks`
is enforced the same way.

A profile for the `page` content type offers its page kinds when an editor
creates a page, after the standard page, once it names them with
`creation: { label, labels, description }`, and gives a new page its starting
structured content with `initialStructuredContent`, which a kind with fixed
collection items needs. `labels` translates the choice into the interface
languages the site declares, by code, like the labels of a surface or a field.
A kind offered this way must be a hyphenated
identifier of at most 32 characters, which profile validation enforces, since
`create_source_page` takes it that way. Without `creation` a kind stays out of
the choice, as for one the site seeds or creates only in code; the home page
and module content types are never offered. A custom draft of an offered kind
can be deleted like a standard one. Agents find the same list as `creatablePageKinds` in the site
overview and pass the chosen `kind` to `create_source_page`.

A data block's values are published in the page HTML, so each field is
readable publicly and writable by editors (or code-owned); the registry refuses
other field roles.

Data blocks belong in the page body. The editor offers them where its caller
passes `dataBlocks` (the page editor, the translation workspace and the
frontend body editor do), and a rich-text surface field may neither list nor
hold one. A site that edits pages in place returns
`dataBlocks: registry.blocks.filter(isDataBlock)` from its public page load
for signed-in users, as the starter does.

Fixed custom sections usually fit surfaces more easily than a block. Preserve
stable block/item IDs and the existing HTML storage contract; do not introduce a
new page-builder format for one custom section.

See [frontend editing interaction and accessibility](frontend-editing-experience.md)
for palettes, focus return, media dialogs and narrow-layout acceptance.

## Themes and brand

Choose the vocabulary actually consumed by the site:

```ts
import { createBaseThemeDefinition } from '@carlinacms/core/theme';
import { createHuePalette } from '@carlinacms/core/theme-palette';

export const theme = createBaseThemeDefinition({
  siteId: 'example',
  include: ['color.background', 'color.text', 'color.primary', 'shape.radius-medium'],
  editable: ['color.primary', 'shape.radius-medium'],
  defaults: {
    ...createHuePalette(145),
    'color.primary': { light: '#1d5c2e', dark: '#9fd8a8' }
  }
});
```

`createHuePalette` makes a complete light and dark palette from one hue in
degrees: 25 is red, 95 yellow, 145 green and 258 blue. Text stays readable on
its background at every hue. It returns ordinary colour values, so a site can
replace any of them, as `color.primary` above, or write its own palette instead.

Editors get the same palette from a slider on the Theme screen, wherever
`color.primary` is editable. It sets the editable base colours except success,
warning and danger, and leaves a site's own namespaced colours alone. Lock
`color.primary` to keep a brand's palette out of reach of the slider.

Consume resolved `--cms-*` tokens for shared controls and add validated namespaced
site tokens for distinct public design. Keep unused or locked tokens out of
meaningless controls. Fonts select installed local stacks; stored settings never
contain CSS, JavaScript, imports or remote font URLs. Keep the same site-scoped
theme preference on public/auth/admin/editor surfaces and test every declared
mode for contrast, focus, reduced motion and 200% zoom.

User-changeable logos/social images use media IDs, localized alternative text,
role validation and protected usages. Static assets are decorative/bootstrap
fallbacks. Constrain logo geometry in site CSS. Default social previews remain
raster; privileged sanitized SVG logos keep restrictive delivery. Responsive
sources advertise only recorded complete variants with the original fallback.

## MCP, REST and operations

Every operation supplies policy: audiences, role/scopes or entitlements, data
and automation classification, side effects, locks, idempotency and audit; the
type and the registry both reject an operation without one. Dashboard, frontend
editor, REST and MCP invoke that same registered authority. A metadata label
does not authorize access.

An operation declares a REST and an MCP adapter, or names in
`adapters.omitted` why it leaves one out (`omitted: { rest: '…' }`).
Public-protocol and human-only operations need no reason, since their policy
rules both transports out. The registry rejects an empty reason, a reason
beside the adapter it explains, and a reason on an operation whose policy
already rules the transport out. `findOperationTransportGaps` lists what is
neither declared nor explained, and the platform's parity test holds
first-party modules to a list of known gaps that may only shrink. A module
may state one reason for all its operations when it is true for each, and an
operation with a further constraint, such as a required operator attestation,
names that in its own reason. A declared
adapter is not yet a reachable route or tool; see below.

Preserve site namespaces and existing tool names. Everything a role can do in
the dashboard is available through MCP to a credential of that role, so a new
first-party operation is not `human-only`. The one exception is
`credential.oauth-grant.update`: an agent that could change what a connected app
may do could widen its own access. `human-confirmed` alone is guidance
metadata. A high-impact command (a refund, merge, anonymization, permanent
deletion or legal-document publication) also declares
`policy.attestation: 'operator'` and its own administrator scope:
`registerMcpOperation` then refuses the tool without `operatorAttested: true`
before its handler runs, and its input schema declares that field as
`z.literal(true)`. The server cannot verify the attestation; the scope on the
credential is the control. A module registers its tools through
`registerModuleMcpOperations` (`@carlinacms/agent/mcp/module-operations`),
which strips the attestation and the idempotency key before the operation
runs; Booking's `server/mcp.ts` is the worked example. Two tests hold the
platform to this: `tests/unit/operation-transport-parity.test.ts` refuses any
other human-only first-party operation, an admin-run operation without MCP, and a
permanent deletion or merge without the attestation, and
`tests/unit/admin-mcp-parity.test.ts` maps every load, form action and admin
JSON route the reference site mounts to the MCP tools a credential of the
same role can use, or to the reason it needs the person's own browser.
Public/guest actions
use their own principals and guarded contracts. Server providers resolve
capability versions and readiness explicitly.

Hand-written MCP tools that are not registry operations are listed in
`frameworkMcpTools` in
`packages/cms-agent/src/mcp/framework-tools.ts`, each with a
one-sentence reason, and are registered only through `registerFrameworkTool`,
which rejects a name with no manifest entry. The manifest test
(`tests/unit/mcp-tool-manifest.test.ts`) checks that every registered tool
is either a registry MCP adapter or a listed framework tool, and that every
listed framework tool is registered. Prefer a registry operation for new
behaviour; a hand-written framework tool is for behaviour that has no
registry operation behind it yet.

### A worked operation definition

This is the complete shape of one operation, copied from the engine's
`brand.read` and `site-seo.update` declarations. A site module declares its
own operations the same way, with its own module id and paths.

```ts
// notes/src/definition.ts
import { CMS_ENGINE_VERSION, type CmsModule } from '@carlinacms/core/cms-registry';

export const notesCmsModule = {
  id: 'notes',
  label: 'Notes',
  version: '1.0.0',
  engineVersion: '^' + CMS_ENGINE_VERSION,
  operations: [
    {
      id: 'notes.read',
      moduleId: 'notes',
      kind: 'query',
      description: 'Read one note and its current lock version.',
      policy: {
        audiences: ['staff', 'api'],
        role: 'editor',
        scopes: ['content:read'],
        sideEffect: 'none',
        idempotency: 'none',
        optimisticLock: false,
        dataClassification: 'internal',
        automation: 'automatic'
      },
      adapters: {
        rest: {
          method: 'GET',
          path: '/api/v1/notes/{id}',
          operationId: 'getNote'
        },
        mcp: { name: 'get_note', title: 'Get note' },
        ui: { actions: ['admin.page-editor#load'] }
      }
    },
    {
      id: 'notes.create',
      moduleId: 'notes',
      kind: 'command',
      description: 'Create a note draft with optimistic locking.',
      policy: {
        audiences: ['staff', 'api'],
        role: 'editor',
        scopes: ['content:write'],
        sideEffect: 'draft',
        idempotency: 'required',
        optimisticLock: false,
        dataClassification: 'internal',
        automation: 'automatic',
        audit: { action: 'note.create', entityType: 'note' }
      },
      adapters: {
        rest: {
          method: 'POST',
          path: '/api/v1/notes',
          operationId: 'createNote'
        },
        mcp: { name: 'create_note', title: 'Create note' }
      }
    }
  ]
} satisfies CmsModule;
```

The REST and MCP adapters validate with the same shared schemas, and the
handler's return type is the output contract:

```ts
// notes/src/contracts.ts
import { z } from 'zod';
import { idSchema } from '@carlinacms/sveltekit/server/api/contracts';

export const noteIdInputSchema = z.object({ id: idSchema }).strict();
export const createNoteBodySchema = z
  .object({ title: z.string().min(1).max(200) })
  .strict();

export type NotesOperationContract = {
  'notes.read': {
    input: z.infer<typeof noteIdInputSchema>;
    result: { ok: true; status: 200; data: Note } | NoteFailure;
  };
  'notes.create': {
    input: z.infer<typeof createNoteBodySchema>;
    result: { ok: true; status: 201; data: Note } | NoteFailure;
  };
};
```

Bind each operation id to one handler. The handler receives the validated
input and the operation context, which carries the authenticated principal
and the surface; map that to the actor your service expects.

```ts
// notes/src/server/operations.ts
import type { OperationRegistration } from '@carlinacms/sveltekit/server/operations';
import { operationActor } from '@carlinacms/sveltekit/server/operations';

export const notesOperationHandlers: OperationRegistration[] = [
  {
    id: 'notes.read',
    handler: ({ id }) => readNote(id)
  },
  {
    id: 'notes.create',
    handler: async (input, context) => {
      const actor = operationActor(context);
      return createNote(input, {
        userId: actor.userId,
        isAdmin: actor.isAdmin,
        ipAddress: actor.ipAddress,
        surface: context.surface === 'mcp' ? 'mcp' : 'rest'
      });
    }
  }
];
```

Register the module and its handlers once, in the site's operation registry.
A module contribution returns the same registrations from its `operations`
hook, which `composeSite` adds to the site registry:

```ts
const cmsRegistry = createCmsRegistry({
  engineVersion: CMS_ENGINE_VERSION,
  modules: [coreCmsModule, notesCmsModule]
});

export const operationRegistry = createServerOperationRegistry(cmsRegistry, [
  ...createPageOperationRegistrations(
    undefined,
    decoratePage,
    loadSeoContext,
    cmsRegistry
  ),
  ...notesOperationHandlers
]);
```

Mount the REST route from the site's API route with the engine's adapter
helpers, or return it from the module's REST factory and pass it as
`moduleRoutes`; mount the MCP tool through `registerMcpOperation`, which
checks the policy again before the tool is offered. The engine's
`createEngineApiRoutes` mounts the core adapters and adds their operation ids
to the OpenAPI manifest.

When a transport cannot carry the operation, give it a specific reason
instead of inventing a route. `media.upload` is the worked example: the v1
REST profile has no convention for a binary body, so it names the existing
administration media route and leaves agents on MCP.

```ts
adapters: {
  mcp: { name: 'upload_media', title: 'Upload media' },
  omitted: {
    rest: 'The v1 REST profile has no convention for a binary body; editors upload through the existing administration media route (POST admin/media), and agents upload through MCP.'
  }
}
```

An operation that permanently deletes or merges adds
`policy.attestation: 'operator'`, `automation: 'human-confirmed'` and a
reason. Its MCP input schema declares `operatorAttested: z.literal(true)`;
its REST body does the same and passes `{ operatorAttested: true }` in the
operation context. `media.delete` and
`packages/cms-sveltekit/src/server/operations/media-operations.ts` show the
whole path.

OpenAPI lists mounted REST adapters only. Extend
`DEFAULT_PROFILE_REST_OPERATION_IDS` when corresponding routes are actually
mounted. The core page operations are mounted under `/api/v1` by the default
profile, covering page reads, validation, creation, translation, updates,
page-pair updates and publication, revisions, SEO preview, publication
changes, draft deletion, revision restore and reverting to the published
version. A module with REST adapters mounts them the same way: its factory
returns a route bundle, and the site passes that bundle as `moduleRoutes` to
`createEngineApiRoutes`. The engine then mounts the routes and adds their
operation ids to the manifest, after checking each id against the registry
and the routes given for it. For the engine profile, the capabilities
endpoint map is derived from the mounted manifest. Module endpoints appear in
it from the bundles the site passes as `moduleRoutes` in its MCP
application, not from the router, so the map stays true only while both
compositions receive the same bundles: define them once as one constant and
pass it to both. Endpoints a site adds or overrides through its
capabilities contribution are the site's to keep true.

## Persistence and acceptance

Compose all schema only in the installation server root. Packages own their
immutable migration bundles; sites own their historical journal and migration
ledger. Installation, doctor and upgrade preparation never mutate a database.
Use the [verification guide](verification.md) for packed, native database and
runtime evidence, and [quality policy](quality-gates.md) for static/browser gates.

Novel domain work starts in the installation that needs it. Promote it only when
the contract is stable or a second consumer demonstrates reuse. Decompose large
files by distinct responsibilities and tested boundaries, preserving transactions;
file length alone is not a refactor requirement.
