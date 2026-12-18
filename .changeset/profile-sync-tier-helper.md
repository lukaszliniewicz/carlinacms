---
'@carlinacms/cli': patch
---

`carlinacms profile sync` now brings `src/lib/site/server/tier.ts` along
with the static tier's `robots.txt` and `sitemap.xml` mounts. A site created
before the static tier was offered those mounts as safe updates without the
helper they import, so applying them broke its build. The helper is now a
profile file: the sync adds it as a new mount, and doctor counts it among the
default mounts until it is there.

The sync also holds back any new or updated mount that imports a `$lib`
module the site lacks and the profile does not provide, instead of writing a
file the site cannot build. `profile sync` names each held-back mount and the
modules it needs, and doctor reports them as `profile-blocked`.

To take the fix, run `carlinacms profile sync`, review the preview, and run
it again with `--apply`. A site whose robots and sitemap mounts are unchanged
receives the helper and both mounts; a site that customised them keeps its
own.

Migration: None.
