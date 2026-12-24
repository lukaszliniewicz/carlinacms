# Frontend editing experience

Status: normative implementation guidance
Last reviewed: 2026-12-10

Frontend editing should feel like a careful extension of the public site, not
an administration screen pasted over it. The implementation continues to own
the page composition and brand; CarlinaCMS owns editor behavior, accessibility,
state, and the visual structure of reusable controls.

This guide is normative for CarlinaCMS implementations. It complements the
data and capability rules in
[`implementation-authoring.md`](./implementation-authoring.md).

## Implementation status

Checked against the code on 2026-12-10. Two parts of this guide describe
intent that the shared components do not yet deliver.

- A site that renders its public page with the engine's edit primitives is
  edited in that layout (in source on 2026-12-10). A site that has not
  adopted them still gets the generic `RegularPage` form in edit mode, and a
  paired translation view always does.
- An implementation-approved block set is declared through `allowedBlocks` but
  is not enforced yet; every built-in block is offered.
- "Crop" means a focal point and an aspect ratio. There is no pixel crop.

## Editing model

CarlinaCMS supports two deliberate authoring modes, not an unrestricted visual
page builder:

- **custom surfaces** keep implementation-owned components and expose only
  declared values and structural actions in their real public context;
- **composable documents** let editors insert and reorder a bounded,
  implementation-approved block set inside a declared page region.

Prefer editing the actual rendered value or item. A generic grouped form is a
valid full-editor or fallback experience, but it should not replace the public
composition when layout, crop, order, or surrounding content affects the
editor's decision.

Advanced components may be deliberately only partly editable. Explain the
boundary in edit mode and in agent guidance: name the copy, media, or bounded
actions that are editable, and name the hierarchy, geometry, layout, or
behavior that requires a code change. An absent control should be an
intentional contract, not an ambiguity.

## Interaction levels

Choose the least disruptive interaction that still gives the task enough
space:

1. **Inline control** for one short value, such as a heading, label, number, or
   visibility switch.
2. **Bounded section** for a related group of fields whose order follows the
   public page. A section may be collapsible, but its controls must stay within
   the site's content width.
3. **Modal task** for media selection, search, upload, crop/focus editing,
   document import, and other workflows with a grid, preview, or secondary
   navigation.
4. **Full editor** for translation review, large information architectures, or
   work that needs persistent navigation and comparison.

Do not render a media library, search result grid, or file-import workflow
directly in the document flow. Those tasks change the height and width of the
public composition, move the editor away from the field being changed, and
usually create mobile overflow.

`StructuredFieldControl` opens media fields in the shared
`MediaPickerDialog`. A custom implementation that needs an explicit chooser
may use it directly:

```svelte
<script lang="ts">
  import MediaPickerDialog from
    '@carlinacms/sveltekit/components/admin/MediaPickerDialog.svelte';

  let chooserOpen = $state(false);
</script>

<button
  type="button"
  aria-haspopup="dialog"
  onclick={() => chooserOpen = true}
>
  Change image
</button>

{#if chooserOpen}
  <MediaPickerDialog
    title="Choose the section image"
    selectedIds={mediaId ? [mediaId] : []}
    {sourceLocale}
    targetLocale={locale}
    {locales}
    onchoose={(asset) => mediaId = asset.id}
    onclose={() => chooserOpen = false}
  />
{/if}
```

Use `EditorDialog` for another focused editor task. It provides a native modal
dialog, Escape and backdrop dismissal, focus containment, focus restoration,
bounded scrolling, and shared responsive presentation. Do not reproduce those
mechanics in implementation code.

## Rich text

The rich-text editor has two deliberately different presentations:

- `variant="inline"` keeps the site-rendered document visible and presents
  contextual block and selection controls.
- `variant="translation"` keeps paired source and target blocks vertically
  aligned and presents compact contextual formatting/history controls at the
  active caret or selection. Common actions stay visible, less-used text
  actions live in the overflow menu, and non-text blocks retain a contextual
  settings action.
- `variant="compact"` or `variant="page"` presents a stable toolbar and a
  bounded editing surface for grouped and full-page forms.

Paired-page translation opens with both source and target editing enabled.
Focused target-only mode remains available, and its read-only source uses the
same position row and content frame so translators can compare corresponding
content without vertical drift.

Structured rich-text blocks such as media, galleries, callouts, and Mermaid
diagrams expose the same contextual settings action in inline and translation
views. Selecting or double-clicking an existing media block reopens the shared
picker, where an editor can upload or choose a replacement, set crop/focal
position, localized alternative text or video label, caption, aspect ratio,
and timed captions without leaving the page. Mermaid settings similarly keep
the editable definition, localized title, description, caption, and live
validation preview in one modal task.

Mount `FrontendEditorAssets` in the edit view. It styles the toolbar, the
ProseMirror surface, block handles, the element palette, dialogs and the media
grid, and protects those styles from the site's own: a rule such as
`.hero button` or `h2` leaves the controls inside the hero alone. The controls
are black and white in every site, light or dark, so an editor can tell them
from the page.

What a site can still change:

- where in-place controls sit, with ordinary rules on their classes, such as
  `.gallery-slide > .cms-edit-item-controls { inset-block-start: 2rem }`;
- the documented `--cms-editor-*` variables and the `--cms-admin-*` colours,
  radii and fonts.

A site's own editing panel gets the same clean start when its root element
carries `data-cms-ui`: the site's element rules stop applying inside it, its
text takes the editor's font and colour, and the panel's own classes style the
rest. Write those in the panel component's `<style>`. In a separate stylesheet,
begin their selectors with `[data-cms-ui]`, as in `[data-cms-ui].tile-panel`: the
clean start weighs as much as one class and may load last. The site's content inside a panel, in `.rendered-content` or a
ProseMirror surface, keeps the site's styles.

A control that shows only an icon says what it does on hover and on keyboard
focus. Give it the class `icon-action` and put its words in a `cms-tip` element
inside it, where a screen reader also finds them:

```svelte
<button type="button" class="icon-action" onclick={duplicate}>
  <Copy aria-hidden="true" /><span class="cms-tip">Duplicate</span>
</button>
```

A touch screen has no hover. The editor bar and the controls on the page write
the words there, apart from the cross that closes the editor.

An implementation must not:

- hide formatting controls that remain enabled in the editor profile;
- absolutely position individual toolbar buttons;
- give controls fixed pixel widths that prevent wrapping;
- show an icon alone without its `cms-tip`;
- make a rich-text surface wider than its containing editable section.

Keep the editor's typography close enough to the public reading experience to
make hierarchy meaningful, while retaining an unmistakable control boundary.
The shared profile keeps hit targets, focus states, wrapping, overflow and
disabled states.

## Media

Media selection and media details are separate tasks:

- The chooser selects or uploads an asset and returns its immutable media ID.
- The crop/detail action edits the shared focal point, localized alternative
  text, credit, and source information.
- The structured field stores the usage-specific alternative text,
  decorative state, and focal values declared by that field's contract.

The chooser must show the current selection, use thumbnails with stable aspect
ratios, truncate long filenames without changing card width, and keep crop
controls independently keyboard accessible. File inputs may be visually
hidden only when a visible, labelled upload control activates them.

Opening the chooser must not enlarge the page, move the bottom editing bar, or
introduce a document-level horizontal scrollbar.

## Implementation composition

Arrange editable sections in the same conceptual order as the public page.
Use plain-language section names and one sentence explaining what changes
there. Prefer the site's content rhythm over dashboard cards, dense tables,
and generic framework panels.

The shared layer owns:

- focus and modal behavior;
- minimum interactive target sizes;
- toolbar and palette wrapping;
- overflow containment and mobile fallback;
- loading, selected, disabled, error, and empty states;
- the controls' colours, type and spacing.

The implementation owns:

- section grouping and order;
- public preview composition;
- typography, spacing rhythm, and restrained brand treatment;
- the documented editor variables;
- localized explanatory copy around its site-owned groups.

Load the editor's styles only with the edit view. The starter mounts
`FrontendEditorAssets` inside its selected edit component, so anonymous
visitors never download them. `editor-profile.css` is the same stylesheet
without the protection, for the administration's own pages; do not import it
from a public layout. Render `presentation.editorTheme.cssText` in edit mode as
well: it carries the controls' light and dark colours.

## Saving

The administration page editor and the frontend editor save through one draft
session, `createDraftSession` from
`@carlinacms/sveltekit/editor/draft-session.svelte`:

- A draft saves itself 1.4 seconds after the last change to its content.
  Moving the cursor or clicking into a field changes nothing and saves
  nothing. Only one request is sent at a time; a change made meanwhile is
  saved straight after it.
- Save and Publish stay available while a draft save is in flight and wait
  for it. A publish or unpublish in flight, or a save conflict, blocks them.
  A publish chosen for a page pair stays a page-pair publication even when an
  earlier save has stored the source by the time it is sent. "Publish" for
  one page never publishes its source: if the source is edited while it
  waits, the server asks for the source to be published first.
- The status names the request in flight. A request that fails because the
  connection or the sign-in was lost, or because the server failed, keeps the
  edits and offers "Try again", which also sends a publish that was waiting
  for it. A request the server refused is not offered again: changing the
  page is the way forward. An unpublish is never sent again without a fresh
  confirmation.
- Leaving asks for confirmation only while the server has not accepted every
  edit. A refused publish or a failed unpublish of saved edits loses nothing,
  so it neither prompts nor blocks unpublishing. A confirmed navigation is
  let through once; if the page stays, leaving asks again.
- Once the administration editor runs, its form skips native browser
  validation: the server's draft rules decide every save, and their issues
  appear as described below. Before then, and without JavaScript, the browser
  checks required fields, and the editor shows the result of a form submitted
  that way when the page loads again.
- In the administration translation view, a save of the translation alone
  sends every translated value the editor holds, including those in
  collapsed or filtered sections.

## Refused saves and conflicts

The shared editors handle a refused save the same way in the administration
page editor and the frontend editor:

- A save refused because another session saved first never adopts the
  server's version. The editor keeps its changes, pauses automatic saving and
  shows a notice with "Load the newer version" and "Overwrite with mine". Only
  the second writes over the newer draft. An unpublish refused this way
  changed nothing and offers only "Load the newer version", which asks first
  only when there are unsaved edits.
- Every blocker is listed in one summary. A blocker that belongs to a field is
  a link that moves focus to that field; a field that cannot be edited on the
  current screen links to the full editor instead.
- Messages appear beside their field, and the invalid control carries
  `aria-invalid` and `aria-describedby`. Draft errors clear when a later save
  is accepted, including those that stopped a publish attempt before its
  checks ran. Publication blockers stay until the next publish attempt checks
  them again.

An editor built for a structured field marks its wrapper with
`data-editor-field` set to `structuredFieldAnchor(...)` from
`@carlinacms/sveltekit/editor/editor-issues`, and uses `placeIssues` to show
each issue at its field. The summary can then move focus to it. Page-pair
translation views list their blockers with the page each belongs to; placing
them beside paired fields is not implemented yet.

## Accessibility and responsive requirements

Every frontend editor implementation must meet all of these conditions:

- The complete workflow is keyboard operable.
- Modal tasks close with Escape unless a write is in progress.
- Focus returns to the control that opened a modal.
- Dialog content scrolls inside the viewport; the page behind it does not.
- Visible focus is never removed without an equivalent replacement.
- Controls remain usable at 320 CSS pixels without horizontal page scrolling.
- Toolbar groups wrap. An icon alone has its words in a `cms-tip`.
- Touch targets are at least 42 by 42 CSS pixels.
- Light and dark editor themes remain legible.
- Zoom at 200% does not hide the save, close, or publish paths.
- The fixed editing bar has explicit desktop and mobile page clearance.
- Public, non-edit rendering is unchanged by editor-only CSS.

## Review checklist

Before shipping a custom frontend editor, verify:

- [ ] Each editable value maps to a declared field and one canonical write
  path.
- [ ] The region is deliberately classified as a custom surface or a
  composable document.
- [ ] Code-owned structure is explained in edit mode and agent guidance.
- [ ] Edit mode retains the real public composition wherever visual context
  affects the edit.
- [ ] Media libraries, search, crop, and import open as modal tasks.
- [ ] The rich-text toolbar uses the shared DOM and stylesheet contract.
- [ ] Empty, loading, selected, error, disabled, dirty, saving, and saved
  states are visually distinct.
- [ ] The opening trigger, dialog close control, and fixed save bar are
  keyboard reachable in a sensible order.
- [ ] Desktop, narrow mobile, 200% zoom, and every implementation-declared
  color mode have been inspected in a real browser.
- [ ] No edit-mode route creates horizontal document overflow.
- [ ] Leaving with unsaved changes is guarded.
- [ ] A refused save shows each issue beside its field, and a custom
  structured editor marks its fields with `data-editor-field`.
- [ ] The same capability declaration drives frontend, administration, REST,
  MCP, validation, and translation behavior.

## Common failure modes

Avoid these implementation patterns:

- putting a complete media grid under every media field;
- rendering only the public theme and leaving out the editor theme;
- targeting obsolete or guessed component class names;
- placing the editor in a container with a fixed desktop width;
- hiding the overflow of a decorated container instead of clipping it:
  `overflow: hidden` makes the container scrollable, so focusing a field
  inside scrolls its decoration into view and clips the heading beside it;
  `overflow: clip` keeps the decoration contained without creating a
  scroll container;
- making modal content itself the document scroll container;
- duplicating CarlinaCMS components in the site to change their appearance;
- patching installed package files instead of improving the shared package.
