---
'@carlinacms/sveltekit': patch
---

The hand-written framework MCP tools (discovery, media, maintenance, navigation, redirects, locales and site configuration) are now listed in `frameworkMcpTools` with a one-sentence reason each, and they are registered only through `registerFrameworkTool`, which rejects a tool name with no manifest entry. A new manifest test checks that every registered MCP tool is either the adapter of a registry operation or a listed framework tool, and that every listed framework tool is registered. Tool names, schemas, scopes and handlers are unchanged.

Migration: None.
