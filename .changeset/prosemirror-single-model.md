---
'@carlinacms/sveltekit': patch
---

The rich-text editor installs one copy of `prosemirror-model`. Two copies
break ProseMirror's `instanceof` checks and node identity, and a bundle
carrying both contains the error "Called contentMatchAt on a node with invalid
content" twice. The editor's schema now comes from an engine module instead of
`prosemirror-schema-basic`, whose caret range could resolve to a different
version than the engine's, and `@carlinacms/sveltekit` declares
`prosemirror-model` with the caret range the other ProseMirror packages use, so
they converge on one version.

Migration: None.
