---
'@carlinacms/sveltekit': patch
---

Editing on the page no longer draws the block under the pointer again on every
frame, which kept the processor busy and could swallow a click. The classes
`is-active` and `is-drop-target` now stay on a block for as long as they apply.

The toolbar of a block hangs below the block where it would cover the words
being edited.
