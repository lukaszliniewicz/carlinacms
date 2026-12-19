---
'@carlinacms/core': minor
'@carlinacms/sveltekit': minor
---

Editors see a site's own wording in their interface language. Editable
surfaces, their fields, collection items and enum options accept translations
beside their default wording (`labels`, `descriptions`, `itemLabels`, keyed by
language code), and the page editor, the in-place editor, the collection
editor and the structured field editor use them, including in the messages
that name a field. Registration refuses a translation that is blank or not
keyed by a language code. A surface's `agentGuidance` is no longer shown to
editors; agents still read it.

"Full editor" opens the page being edited. On a source page that has a
translation it opened the translation; it now does so only from the paired
translation view, where the page being edited is the translation.

Editor wording is plainer in English, German and Polish: an upload reports
"File uploaded." in the interface language, Openverse imports report their
result in it too, "managed" sections and the palette category are
"automatic", the block palette has no label above its title, and a data
block's preview names a choice by its label rather than its stored value. The
media picker's status line keeps the editor's colours instead of taking a
site's `.form-status` colour, and an error shows in the error colour only when
it is one.

Choosing a different image no longer keeps the previous image's description:
the new image brings its media-library description, or none, for the editor to
write. A publication error summary no longer rearranges the in-place toolbar
and takes less of the screen. History says when a published page has no
recorded versions because it was published before they were kept. Text edited
in place keeps the site's paragraph spacing, and every rich text editor sets
the white-space handling ProseMirror needs.

Site work: none required. To translate a site's editor wording, add `labels`
and `descriptions` to its surfaces as `docs/implementation-authoring.md`
shows.
