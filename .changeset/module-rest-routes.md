---
'@carlinacms/sveltekit': minor
'@carlinacms/module-news': minor
'@carlinacms/module-people': minor
'@carlinacms/module-documentation': minor
---

The News, People and Documentation modules now export REST route factories
from their `server/rest` entry points: `createNewsApiRoutes`,
`createPeopleApiRoutes` and `createDocumentationApiRoutes`. Each declares the
routes and operation ids for the module's REST operations, invoking the same
registered operations as the editor and the MCP tools, with the schemas the
modules already use for MCP, optimistic locking in the body, and idempotency
on mutations. `news.article.unpublish` gained the REST adapter
`POST /api/v1/pages/{id}/unpublish-article` (`unpublishArticle`).

`createEngineApiRoutes` accepts the new `moduleRoutes` option, a list of
these bundles. The engine mounts their routes, checks every declared
operation id against the registry and the routes given for it (no repeated
id, no two ids on one method and path, no route that no declared id mounts,
and no id the engine profile already mounts), and adds the ids to the OpenAPI
manifest. A site selects a bundle only when it selects the module, so the
default profile and the reference site are unchanged. The capabilities
endpoint map stays limited to mounted routes: a site passes the same
bundles as `moduleRoutes` in the MCP application, and the advertised module
ids are derived from those bundles.

No operation policy, scope or stored data changes.

Migration: None.
