---
'@carlinacms/cli': patch
---

`pnpm run setup` now records a `DATABASE_URL` supplied in the environment in
the site's `.env`, so a later `pnpm start` uses the same database instead of
starting without one. A value already written in `.env` is replaced by the
supplied one, because it is the database this run prepares. The value is never
printed, and it is written nowhere except `.env`.

Site work: none required for a new site. An existing site keeps its own
`scripts/setup.mjs` and may copy the updated one from the current template.

Migration: None.
