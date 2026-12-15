# @carlinacms/core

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
