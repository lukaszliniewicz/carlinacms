# @carlinacms/core

## 0.10.0

## 0.9.0

### Minor Changes

- [#23](https://github.com/lukaszliniewicz/carlinacms/pull/23) [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Agent credentials are now registry operations with MCP tools. Listing app
  passwords and OAuth grants, creating an app password, revoking an app password
  and revoking an OAuth grant with its tokens are the `credential.list`,
  `credential.create`, `credential.revoke` and `credential.oauth-grant.revoke`
  operations, behind the administrator-only `credentials:manage` scope and
  registered with the other core operation tools as `list_agent_credentials`,
  `create_app_password`, `revoke_app_password` and `revoke_oauth_grant`. They
  declare no REST adapter; the administration screen and MCP are the surfaces.
  Creating a credential is human-confirmed with an operator attestation, its
  token is returned once and never stored or logged (a replayed request says the
  token cannot be shown again, since not even the idempotency record keeps it),
  a credential created
  through MCP can never hold `credentials:manage`, and its scopes must be a
  subset of the calling credential's scopes and pass the role filter for the
  user it belongs to. Revoking the calling credential works and the result says
  so. Through MCP, a credential and its audit event commit in the same
  transaction as the idempotency record, so an interrupted call cannot leave a
  credential minted without a record that stops a retry minting another, and a
  revocation records the credential that made it. The agent-access
  administration screen now invokes these operations
  through the registry it is handed instead of writing the database itself.

  Site work: pass the operation registry as the second argument when mounting
  the screen, as the generated starter and reference site now do:
  `createAgentAccessAdminScreens(siteDefinition, getOperationRegistry())`.

  The `list_media` tool and REST media list now accept the media picker's
  filters: `query` searches original filenames and `mimeTypes` restricts the
  list to those MIME types (repeated `mime` or `mimeTypes` parameters and `q`
  on the REST list).

  Migration: None.

- [#29](https://github.com/lukaszliniewicz/carlinacms/pull/29) [`fecd03d`](https://github.com/lukaszliniewicz/carlinacms/commit/fecd03d4c3914ae98ecc3f0ef4d17c079431a6dd) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Collections get admin screens: a sidebar entry per collection, a list of one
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

- [#27](https://github.com/lukaszliniewicz/carlinacms/pull/27) [`d474a36`](https://github.com/lukaszliniewicz/carlinacms/commit/d474a36f3861df6a60ff4a54f6fd4b051d555265) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Collections: record types a site or module declares with `defineCollection`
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

- [#26](https://github.com/lukaszliniewicz/carlinacms/pull/26) [`7c4b670`](https://github.com/lukaszliniewicz/carlinacms/commit/7c4b6705203756f5bd62fae904c430ac06e74552) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Editors can now place custom blocks that a site declares. A data block is a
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

- [#22](https://github.com/lukaszliniewicz/carlinacms/pull/22) [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Every operation must now declare its `policy`: the type requires it and
  `createCmsRegistry` rejects an operation without one. Before, an operation
  without a policy was skipped by the server registry. Every first-party
  operation already declares one. Site work: an installation operation without
  a `policy` must gain one, or be removed if it is unused, before the upgrade;
  the registry refuses to start otherwise.

  An operation may now say why it leaves out REST or MCP with
  `adapters.omitted` (`omitted: { rest: '…' }`). The registry rejects an empty
  reason, a reason beside the adapter it explains, and a reason on a
  public-protocol or human-only operation, whose policy already rules both
  transports out. `findOperationTransportGaps` from
  `@carlinacms/core/cms-registry` lists each transport an operation neither
  declares nor explains. A declared adapter is not by itself a mounted
  REST route or a registered MCP tool.

  Migration: None.

- [#23](https://github.com/lukaszliniewicz/carlinacms/pull/23) [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - High-impact operations can now require an operator attestation through MCP.
  An operation declares `policy.attestation: 'operator'` (only on a
  human-confirmed command), and `registerMcpOperation` refuses its tool without
  `operatorAttested: true` before the tool's handler runs and says so in the
  tool description. The server cannot verify the attestation; the credential's
  scope remains the control.

  `registerModuleMcpOperations` from
  `@carlinacms/sveltekit/server/api/mcp/module-operations` registers a module's
  operations as MCP tools from one map of input schemas, through the registry,
  and strips the attestation and the idempotency key before the operation runs.
  Its `storeResults` option keeps each command's result under its
  idempotency key, for a module whose services keep no replay record; a
  module whose database shares the engine's connection pool can run its writes
  in that record's transaction through `ambientTransaction()` from
  `@carlinacms/sveltekit/server/db/ambient-transaction`, as Consent does, so the
  change and its result commit together. A failure keeps the status a module gives it in `{ error: { code, status } }`. Booking
  now uses it; its tools, schemas and results are unchanged, and its
  four attested commands (cancellation request, reservation policy publication,
  check-in and completion) declare the attestation in their policy.

  New administrator-only scopes, in no preset: `content:delete`,
  `payments:read`, `payments:write`, `payments:refund`, `consent:read`,
  `consent:write`, `consent:publish`, `calendar:read`, `calendar:write` and
  `credentials:manage`. Access tokens carrying `content:delete`, the payments
  scopes, `consent:publish` or `credentials:manage` last 15 minutes, as the
  CRM and publishing scopes already do; one exported table,
  `SHORT_LIVED_API_SCOPE_EXPIRATIONS`, now sets these lifetimes everywhere. The
  OAuth consent screen labels every scope, Booking's included, and marks every
  scope beyond everyday content work.

  Permanent deletions now need both: `page.delete-draft` and `people.remove`
  require the `content:delete` scope instead of `content:publish`, and their
  MCP tools require `operatorAttested: true`. Their audit events record the
  attestation. The MCP server now runs an application's `publish` module phase
  for a credential holding `content:delete` as well as `content:publish`, so a
  credential that may delete but not publish reaches the removal tools; each
  tool is still offered only when the credential holds its own scopes. Site
  work: an agent credential that deletes page drafts or team records needs
  `content:delete` added.

  Migration: None.

- [#28](https://github.com/lukaszliniewicz/carlinacms/pull/28) [`deeaf21`](https://github.com/lukaszliniewicz/carlinacms/commit/deeaf211018d859803a399ff8936174a69926574) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Pages gain the editorial controls they lacked.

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

- [#22](https://github.com/lukaszliniewicz/carlinacms/pull/22) [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The core page operations are now mounted under `/api/v1`. Page lists, reads,
  translation status, revision reads, SEO preview, validation, creation,
  translation creation, updates, page-pair updates and publication, single-page
  publication and unpublication, draft deletion, revision restore and reverting
  to the published version all answer through the engine REST routes, and the
  default OpenAPI manifest includes them. `page.validate` and
  `page.revert-to-published` gained REST adapters, and `page.update-pair` and
  `page.publish-pair` gained REST and MCP adapters with the
  `update_page_pair` and `publish_page_pair` tools. `PATCH
/api/v1/pages/{id}` with `dryRun: true` validates the draft through
  `page.validate` without saving it. No operation policy, scope, or stored data
  changes.

  A site that already serves its own routes at these paths keeps them:
  SvelteKit prefers a specific route to the engine's catch-all, so the engine
  routes answer only where the site has none.

  The capabilities endpoint map is now derived from the mounted REST manifest,
  so it lists only routes the engine actually mounts. It no longer advertises
  media, navigation, redirects, locales, or articles endpoints. A site that
  serves such routes itself adds them through its capabilities contribution's
  `endpoints`.

  Migration: None.

Versions before 0.8.2 were released privately.

## 0.8.2

### Patch Changes

- Editor fixes. The block palette closes on Escape and returns focus
  to the button that opened it. An empty body shows a placeholder ("Start
  writing"). The inline text toolbar stays next to the selection when a page
  element above it has a CSS transform. The page's eyebrow, the line above the
  heading, is editable in the frontend editor under More fields; `eyebrow`
  joins the page editor's field ids. Fields in editor dialogs keep readable
  colours on a dark site theme, and a focused field's character counter no
  longer covers the text below it.

  Accessibility: each field in the translation workspace is named by its
  heading, hidden state fields are removed from the accessibility tree, the
  media library's edit button is named starting with its visible text, and
  status pills and paired-action links on the dashboard and page list meet
  WCAG AA contrast, using the admin theme's own colours.

  Environment: None.

  Migration: None.

- Messages from the server now reach editors in their interface language.
  Responses that editors see carry a stable `code` and, where the wording needs
  values, `params`, beside the English `message`: page saves, publication
  checks and field errors, unpublishing and restoring versions, brand, design,
  search engines, users and invitations, menus, redirects, the media library,
  agent access and the password change. The interface translates by code and
  shows the server's English whenever a code is unknown or a value is missing.
  Sign-in, password reset, two-factor and agent consent errors from Better Auth
  are translated by the library's own codes.

  Default labels that come from the engine are translated by id: design
  tokens and their descriptions, the five brand roles, the primary and footer
  menus, and the changes listed in page history. A label the site has changed
  is shown as the site wrote it.

  Some of those English defaults change wording: "Organisation logo", "Default
  sharing image", "Sharing" in page history, "Decorative hero image", the main
  menu's description, and design token descriptions such as "The base type
  size, within the allowed range." A site test that pins the old English needs
  the new words.

  REST and MCP keep every existing code and English message. New codes are
  additive: in REST bodies, in form results, and in `details` where MCP allows
  it. The issue types of editable content, brand, theme and site SEO gain an
  optional `params`. Publication validation keeps its string lists and adds
  coded ones (`codedErrors`, `codedWarnings`, `codedFieldErrors`). The
  brand, design and search-engine loaders keep `error` as the English string
  and add `errorCode` and `errorParams`.

  Environment: None.

  Migration: None.

- Links are chosen in a dialog instead of a browser prompt. `LinkDialog`
  offers the published pages of the page's language or a web, email or phone
  address, completes a bare email address, phone number or domain, and keeps
  to a link field's `allowedSchemes`. In rich text, Ctrl or Cmd+K and the
  toolbar button open it: it links the selected words, edits or removes the
  whole link around the caret, and inserts a link with its own text where
  nothing is selected. Link fields use the same dialog.

  The page list comes from a new editor-only endpoint,
  `GET /api/admin/link-targets?locale=<code>`, mounted with the engine's API
  routes. `@carlinacms/core/editable-surfaces` exports `linkScheme`, the rule
  link fields were already validated with.

  Clicking a link in rich text being edited no longer follows it: before,
  the router took an internal link, leaving the page and its editor.

  Medium editor dialogs, such as the link and media dialogs, now fit their
  content instead of filling the viewport's height; long content still scrolls
  inside the dialog under its title.

  Environment: None.

  Migration: None.

- Hero, search and sharing fields are edited with one set of panels in the
  admin editor, the frontend editor and the legacy `RegularPage` editor. The
  admin editor gains an image picker for the hero, both editors can choose
  the image a page shares (before, only the API could set it), and the
  frontend editor edits search and sharing under More fields instead of
  resending the values it loaded. The panels speak plainly ("Title in search
  results" for "SEO title") and say what an empty field falls back to.

  Core adds `@carlinacms/core/page-fields`, the one definition of these
  fields' labels, limits and fallbacks; the server's validation reads its
  limits. `SeoFields` gains `socialMediaId`. The admin save action accepts
  `heroMediaId` and `socialMediaId`, and the page-pair save now honours
  `socialMediaId` on both pages: absent keeps the image, empty removes it.
  A form inside an admin dialog, such as the media library's search, no
  longer saves the page it sits in or marks it changed.

  Environment: None.

  Migration: None.

- A third role, publisher, sits between editor and administrator. A publisher
  may do everything an editor may, and publish and unpublish pages and page
  pairs, News articles (including scheduling and archiving) and People. Users,
  design, brand, menus, site settings, deleting drafts, restoring old
  versions, removing People and the Consent and Booking configuration stay
  with administrators, and so do administrator-only fields and SVG uploads.

  The users screen can invite a publisher and change a role to publisher.
  Publishing controls in the page editor, the page list, the frontend
  editing toolbar, News and People appear for publishers; they take a new
  `canPublish` prop or load field, which falls back to `isAdmin`, so
  installations that pass only `isAdmin` behave as before. `AdminShell` takes
  `canPublish` for navigation items with the `publisher` role.

  `requireEditor` admits publishers and returns `canPublish`; the new
  `requirePublisher` refuses everyone else. The operation registry and MCP
  compare roles by rank, and `OperationRole` gains `'publisher'`. API keys and
  OAuth grants of a publisher keep `content:publish` and no other
  administrator scope. The agent credential preset formerly called
  `publisher`, which also granted user management, is now `full-content` and
  is labelled "Full access".

  Environment: None.

  Migration: None. Roles are stored as text.

- Frontend editing gains safety nets. Preview, in the toolbar or from
  `?preview=1`, shows the draft as visitors will see it without leaving the
  editor, and the full editor's Preview link now opens it. History lists a
  page's published versions with author, time and what changed; any version
  can be read, an administrator can restore one into the draft, and an editor
  can revert the draft to the published page. Both ask first. Removing a
  collection item, an image, a link or a rich-text block offers Undo instead
  of asking, and the admin revisions screen shows the same detail and asks
  before restoring. A revert leaves the page with no unpublished changes, and
  a stored version is sanitised again when it is read, against the current
  field definitions.

  Core adds the `page.revert-to-published` operation (editor role,
  optimistic lock, MCP tool `revert_page_to_published`) and UI actions for
  the frontend history on the revision operations. The engine's API routes
  add `GET /api/admin/pages/<id>/revisions`, `GET …/revisions/<revisionId>`,
  `POST …/revisions/<revisionId>/restore` and `POST …/revert`. Revision lists
  from `page.list-revisions` carry `createdByName` and `changes`.

  Environment: None.

  Migration: None.
