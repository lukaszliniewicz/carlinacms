---
'@carlinacms/cli': patch
---

A new site's quality gate no longer fails once its baselines pass their review
date. An empty baseline accepts no finding, so its review date never expires;
a baseline that still lists findings expires as before. The starter's four
unused-dependency entries (`@better-auth/oauth-provider`, `prosemirror-model`,
`prosemirror-state` and `sharp`) are declarations the site needs but never
imports, so they move from the baseline to the site's Knip configuration and
every starter baseline is empty. Sites created from 0.8.2 should make the
same change by hand before 22 December 2026, copying no file: apply the
expiry rule in `quality/baseline.mjs`, add the names the site still declares
to `ignoreDependencies` in its `knip.json`, and remove only the matching
entries from `quality/baselines/unused.json`. Copying the template's files
would drop entries the site added itself.
