---
'@carlinacms/sveltekit': patch
'@carlinacms/module-news': patch
'@carlinacms/module-people': patch
'@carlinacms/module-documentation': patch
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
operation id against the registry and the routes given for it (no duplicates,
and no id the engine profile already mounts), and adds the ids to the OpenAPI
manifest. A site selects a bundle only when it selects the module, so the
default profile and the reference site are unchanged. The capabilities
endpoint map stays limited to mounted routes: a site passes its bundles'
operation ids as `restOperationIds` in the MCP application for the module
endpoints to be advertised there as well.

No operation policy, scope or stored data changes, and no migration is
required.
