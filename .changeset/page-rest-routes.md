---
'@carlinacms/core': patch
'@carlinacms/sveltekit': patch
---

The core page operations are now mounted under `/api/v1`. Page lists, reads,
translation status, revision reads, SEO preview, validation, creation,
translation creation, updates, page-pair updates and publication, single-page
publication and unpublication, draft deletion, revision restore and reverting
to the published version all answer through the engine REST routes, and the
default OpenAPI manifest includes them. `page.validate` and
`page.revert-to-published` gained REST adapters, and `page.update-pair` and
`page.publish-pair` gained REST and MCP adapters with the
`update_page_pair` and `publish_page_pair` tools. No operation policy,
scope, or stored data changes, and no migration is required.

The capabilities endpoint map is now derived from the mounted REST manifest,
so it lists only routes the engine actually mounts. It no longer advertises
media, navigation, redirects, locales, or articles endpoints.
