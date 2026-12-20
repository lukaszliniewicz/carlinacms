---
'@carlinacms/core': minor
'@carlinacms/sveltekit': minor
'@carlinacms/agent': minor
'@carlinacms/media': minor
'@carlinacms/cli': minor
'@carlinacms/module-news': minor
'@carlinacms/module-documentation': minor
---

Navigation, languages, redirects and media now change through registry
operations, so their screens, REST routes and MCP tools share one policy and
one validation path. The operations are `navigation.read`,
`navigation.item.add`, `navigation.item.update`, `navigation.item.move`,
`navigation.item.remove`, `locale.list`, `locale.messages.read`,
`locale.create`, `locale.update`, `locale.messages.update`, `redirect.list`,
`redirect.save`, `redirect.remove`, `media.list`, `media.read`,
`media.upload`, `media.update`, `media.delete`, `media.openverse.search` and
`media.openverse.import`.

Every media, navigation, language and redirect MCP tool keeps its name and
input shape, and now also has a REST route under `/api/v1/site` or
`/api/v1/media`. Upload stays MCP-only and the administration route, because
the v1 REST profile has no binary-body convention; its omission reason names
that route. Navigation, language and redirect commands are administrator
operations with `site:write`; their reads stay editor level, as the existing
read tools were. Media reads are editor operations with `media:read`, media
writes editor operations with `media:write`, and Openverse search now asks for
`media:write` because it feeds an import.

Deleting media is an administrator operation with the `content:delete` scope
and an operator attestation. MCP and REST both refuse it without
`operatorAttested: true`, and the audit record keeps that statement. An
existing administrator credential made from the `editor` or `full-content`
preset loses `delete_media` until `content:delete` is granted. The
media screen's delete action checks the administrator at its outer guard, and
the collection publish, unpublish and removal actions check publisher or
administrator directly. The revisions screen now lets an editor read a page's
history; restoring a revision remains administrator. The News archive,
unpublish, schedule and cancel-schedule actions check publisher, and the
Documentation configuration action checks administrator.

An editor credential holding every scope is offered exactly the operations
whose role is editor, and the control panel map now records operations rather
than tool names. A new dependency rule keeps the administration screen and
media route modules from importing the mutating services again, and the
mapped UI action names are checked against the actions the router mounts.

Site work: pass the operation registry to `createMediaAdminScreens` and
`createMediaApiRoutes`; generated sites already call
`createMediaAdminScreens(getOperationRegistry())` and
`createMediaApiRoutes(getOperationRegistry())`, so a copied mount file needs
the same change. A caller that deletes media must send `operatorAttested:
true`, and a REST caller sends it in the `DELETE /api/v1/media/{id}` body.
Credentials that should search or import Openverse need `media:write`; a
reader-only credential keeps `list_media` and `get_media` and loses
`search_openverse_images`. `content:delete` stays out of every default
preset and must be selected deliberately for an administrator credential.
The new REST routes join the default OpenAPI manifest; a site that copies the
manifest adds the operation ids it mounts.

Migration: None.
