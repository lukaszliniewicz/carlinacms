---
'@carlinacms/sveltekit': patch
---

A page whose heading, introduction and picture open for editing in place keeps
the site's own layout meanwhile. The editor's defaults for `.page-hero` and
`.page-content` weigh nothing now, and it no longer adds a frame, a background, a
shadow or space around the sections. The menu that picks a translation language
is as wide as its words.

Migration: None. A site that repeated its layout under `.inline-edit-mode` to
beat the old defaults can delete those rules.
