---
'@carlinacms/sveltekit': patch
---

The inline formatting toolbar now sits by the selected text when a selection
starts at the end of one block, or ends at the start of another. It used to
measure the selection's raw ends, so a selection from the end of a paragraph
into the next one lifted the toolbar a line or more above the highlighted
text. The new `@carlinacms/sveltekit/editor/selected-text` helper returns the
part of a selection that holds text.

Migration: None.
