---
'@carlinacms/cli': patch
---

A new site installs one copy of `prosemirror-model` again. The template pinned
it to 1.25.13 exactly, while the current `prosemirror-transform` needs 1.26, so
a site got both and the rich-text editor had two sets of node classes. The
template now declares the same range as `@carlinacms/sveltekit`.

Migration: In a site's `package.json`, change `prosemirror-model` to `^1.25.13`,
then run `pnpm install` and `pnpm dedupe`, as the upgrade guide describes.
