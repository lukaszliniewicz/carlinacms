---
'@carlinacms/sveltekit': minor
'@carlinacms/core': minor
'@carlinacms/agent': minor
'@carlinacms/cli': minor
---

Saving a page now says which markup the clean-up removed, and "Revert to
published" restores the published blocks.

- A save, publish or pair save whose clean-up removes an element, a class or an
  attribute returns `removedMarkup`, one coded entry per block
  (`page.markup_removed` or `page.block_taken_apart`), and its result code says
  so (for example `page.draft_saved_markup_removed`). The editors, REST and MCP
  show it, and page validation reports it without saving.
- A save that would take apart a block already on the page is refused with 422
  `page.markup_removal_unacknowledged`. Send `acknowledgeRemovedMarkup: true` to
  save anyway; the editors offer a button for it. An integration that rewrites
  such blocks needs to send it. New pages and new blocks are never refused for
  this.
- A block that a save leaves unchanged keeps its layout, even when no registered
  block declares it. The visual editor writes blocks nobody touched back as they
  were loaded, and holds a block it has no editor for as a sealed block that can
  be moved and deleted. It used to flatten the one and drop classes from the
  other.
- Reverting to the published page and restoring a version bring back the blocks
  as they were published. When a version holds markup a draft may not hold, such
  as a script, the answer is `page.version_restored_without_markup` and names the
  blocks.
- The `markup` of blocks a site registers now counts in the clean-up. The
  registry refuses a declaration that names an element or attribute a page may
  not hold, such as `script` or `onclick`.
- Code blocks keep `data-content-block="code"`, as the block's guidance asks.
- New sites' `db:seed` prints seeded markup that an edit would remove. An
  existing site can add
  `reportSeededMarkup(pages, siteCmsRegistry)` from
  `@carlinacms/sveltekit/server/content/seed-markup` to its `scripts/seed.ts`.

Migration: None.
