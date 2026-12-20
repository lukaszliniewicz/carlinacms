---
'@carlinacms/module-news': patch
'@carlinacms/sveltekit': patch
---

Saving the News settings no longer writes the legacy
`site_configuration.news_enabled` and `news_slug` columns. Since 0.12.0 every
release reads the setting from `news_configuration`, so the columns are stale
from now on; the core schema still declares them so that a site's next
`drizzle-kit generate` does not drop them, and 0.14.0 drops them with a package
migration.

Site work: none required. After this release, returning to code older than
0.12.0, or rolling back and re-applying News migrations `0002` and `0003`,
would bring back the last setting an older release saved, so restore the
pre-upgrade backup instead.

Migration: None.
