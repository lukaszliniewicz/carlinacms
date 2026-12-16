---
'@carlinacms/cli': patch
---

A site created with `carlinacms create` now starts on TypeScript 6.0.3,
knip 6.55.0, svelte 5.60.2, drizzle-orm 0.45.4 and better-auth with
`@better-auth/oauth-provider` 1.6.35, and its types and unused-code
baselines record the new TypeScript and knip versions. Existing sites are
unaffected. A site that moves to these versions updates the version recorded
in `quality/baselines/types.json` and `quality/baselines/unused.json` with
the pins and re-runs its quality gate, since each baseline accepts findings
only from the exact tool version that recorded it.

Migration: None.
