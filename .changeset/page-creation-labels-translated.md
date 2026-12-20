---
'@carlinacms/core': patch
'@carlinacms/sveltekit': patch
---

A page-editor profile's creation label now takes translations. `creation.labels`
accepts interface language codes beside `creation.label`, the same way a
surface, field, enum option, collection or data block does, and the new-page
chooser shows the label for the editor's interface language. The reference site
declares German and Polish for its feature-overview choice.

Site work: none required. A site that wants a translated choice adds `labels`
to the profile's `creation` entry.

Migration: None.
