---
'@carlinacms/sveltekit': patch
---

Double-clicking a block on its lower half edits that block. Saving its form used
to leave the block as it was and write the result behind it: over the next block
if that has a form too, otherwise as a second copy, which shifted the block IDs.

Saving or reverting a source page without changing it leaves its translations
alone. A page without sections, and on MySQL every page with them, counted as
changed: its translations were marked as outdated, and publishing only the
translation from the side-by-side editor was refused. Translations already
marked this way keep the mark until they are published again.

Migration: None.
