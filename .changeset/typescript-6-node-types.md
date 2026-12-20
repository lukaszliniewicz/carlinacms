---
'@carlinacms/cli': patch
---

The starter template declares `"types": ["node"]` in its tsconfig and checks
with svelte-check 4.8.1. TypeScript 7 defaults `types` to an empty list, so the
explicit entry keeps the site's server globals when the compiler moves.
TypeScript itself stays on 6.0.

Site work: move to TypeScript 6.0 and add `"types": ["node"]` to the site's
tsconfig, then run svelte-check 4.8.1.

Migration: None.
