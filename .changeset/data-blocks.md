---
'@carlinacms/core': minor
'@carlinacms/sveltekit': minor
---

Editors can now place custom blocks that a site declares. A data block is a
`BlockDefinition` with `fields` in the editable-surface field kinds, declared
with `defineDataBlock` from `@carlinacms/core/data-blocks`. The page HTML
stores it as one empty `section.data-content-block` carrying its kind, schema
version and values as JSON (`serializeDataBlock`, `splitDataBlocks`).
Editors place it from the palette and fill it in through a generated form;
every page write path (admin, frontend editor, REST and MCP) validates its
values against the schema, and `list_block_types` describes its fields. The
site renders it by calling `setDataBlockRendering` from
`@carlinacms/sveltekit/content/data-block-rendering` with a component for
each renderer adapter; `ContentRenderer` and the editor preview both use it.
Image values arrive resolved as `page.blockMedia`. A data block's values are
published in the page HTML, so every field must be readable publicly and
either writable by editors or code-owned; the registry refuses any other
field at start.

A page kind's `PageEditorProfileDefinition` may now list `allowedBlocks`
(persisted block kinds, including `paragraph`). The palette, toolbar, paste,
import and the server enforce it; the server answers a disallowed or invalid
block with `page.blocks_invalid` and `blockIssues`. Blocks a page already
holds stay accepted, so restricting a page kind never blocks saving an
existing page. A rich-text surface field's existing `allowedBlocks` is now
enforced the same way and must name registered blocks other than data
blocks, which the registry checks at start; data blocks belong in the page
body, and the server rejects one in a rich-text surface field with
`data_block_not_supported`.

Block ids and the managed section split now read tag attributes through a
tokeniser (`readTagAttributes`, `setTagAttribute` in
`@carlinacms/core/block-markup`), so text inside an attribute value is never
taken for an attribute.

Built-in blocks declare their `markup`, and the body sanitiser derives its
allowlist from it; the allowlist is unchanged apart from the data block
attributes. The page editor load returns `dataBlocks`, and `EditShellData`
accepts it. `StructuredValueControl` is the structured field control without
rich text.

Site work: none required for existing pages. To offer a data block, declare it
in a module's `blocks`, map its renderer adapter with `setDataBlockRendering`
in a layout that wraps the page, and, for in-place editing, return
`dataBlocks: registry.blocks.filter(isDataBlock)` from the public page load
for signed-in users, as the starter's `load-public-page.ts` now does. An image
field's value renders through `dataBlockImage` and `page.blockMedia`.

An unset optional number now shows blank and stays unset, and removing an
optional image clears the field instead of storing an empty reference; this
applies to surface fields too.

Downgrade: an earlier release renders a data block as an empty section and
drops its attributes when it saves the page, so take a database backup before
adopting data blocks and restore it rather than downgrading.

Migration: None.
