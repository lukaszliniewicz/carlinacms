---
'@carlinacms/cli': patch
---

The generated site's seed now records a first revision for every page it
publishes, alongside the publication, so History shows the seeded version
instead of explaining that the page has none. An existing revision is kept, and
a repeated seed does not add another. The reference site's seed does the same.

Site work: none required. A site that has already applied its seed keeps its
records; a fresh seed records the revisions.

Migration: None.
