---
'@carlinacms/media': patch
'@carlinacms/cli': patch
---

The full tier now serves `/media/<id>/social.jpg`, the address the engine writes as a page's social image. It previously answered 404, so social previews had no image. `serveSocialImage` in `@carlinacms/media/server/routes` returns the 1200 px responsive JPEG, as the static tier's `social.jpg` is, and falls back to the original while the worker has not derived one. Caches revalidate the address hourly. The starter mounts it in `src/routes/media/[id]/social.jpg/+server.ts`; `carlinacms profile sync` adds the file to an existing site.
