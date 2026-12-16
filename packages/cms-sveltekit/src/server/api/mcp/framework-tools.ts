import type {
  McpServer,
  RegisteredTool,
  StandardSchemaWithJSON,
  ToolAnnotations,
  ToolCallback
} from '@modelcontextprotocol/server';
import {
  agentToolName,
  type SiteAgentDefinition
} from '@carlinacms/core/site-definition';

/**
 * Hand-written framework MCP tools that are not generated from a registry
 * operation. Every entry gives one honest sentence explaining why the tool
 * stays hand-written. Register these tools only through
 * {@link registerFrameworkTool}, which rejects an unlisted name, and keep
 * this list in step with registration: the manifest test checks that every
 * entry is registered and that every registered framework tool is listed.
 */
export const frameworkMcpTools = Object.freeze({
  // Discovery: these describe the system rather than acting on content.
  explain_system: {
    reason:
      'Discovery only: it describes the content model, workflow and endpoints instead of acting on content, so it has no registry operation behind it.'
  },
  list_block_types: {
    reason:
      'Discovery only: it describes the supported page blocks instead of acting on content, so it has no registry operation behind it.'
  },

  // Media reads.
  search_openverse_images: {
    reason:
      'It reads from the external Openverse service and changes nothing in the media library, so it has no registry operation behind it.'
  },
  list_media: {
    reason:
      'It is not yet a registry operation and only reads the media library through the media service.'
  },
  get_media: {
    reason:
      'It is not yet a registry operation and only reads one media asset through the media service.'
  },

  // Media writes, guarded by the media write scope and the services below.
  import_openverse_image: {
    reason:
      'It is not yet a registry operation; the handler passes the actor to the import service, which downloads and validates the file itself.'
  },
  upload_media: {
    reason:
      'It is not yet a registry operation; the handler passes the actor to the upload service, which validates the file itself.'
  },
  update_media: {
    reason:
      'It is not yet a registry operation; the media service checks the lock version itself.'
  },
  delete_media: {
    reason:
      'It is not yet a registry operation; registration requires an administrator credential and the service checks administrator rights and the lock version itself.'
  },

  // Maintenance and audit reads.
  get_maintenance_status: {
    reason:
      'It is not yet a registry operation and only reads maintenance state through the maintenance service.'
  },
  list_failed_jobs: {
    reason:
      'It is not yet a registry operation and only reads failed or stuck jobs through the maintenance service.'
  },
  audit_content_links: {
    reason:
      'It is not yet a registry operation and only reads stored links through the maintenance service.'
  },
  list_audit_events: {
    reason:
      'It is not yet a registry operation; registration requires an administrator credential and the service only reads audit events.'
  },

  // Site reads.
  list_navigation: {
    reason:
      'It is not yet a registry operation and only reads navigation through the navigation service.'
  },
  list_redirects: {
    reason:
      'It is not yet a registry operation and only reads redirects through the redirect service.'
  },
  list_locales: {
    reason:
      'It is not yet a registry operation and only reads languages and readiness through the locale administration service.'
  },
  get_locale_messages: {
    reason:
      'It is not yet a registry operation and only reads one language message catalog through the locale administration service.'
  },

  // Site writes. Registration requires the site write scope and an
  // administrator credential; the services below re-check rights as noted.
  retry_failed_job: {
    reason:
      'It is not yet a registry operation; the service checks administrator rights and matches the expected updatedAt timestamp itself.'
  },
  repair_page_media_usages: {
    reason:
      'It is not yet a registry operation; the service checks administrator rights itself and the handler defaults to a dry run.'
  },
  update_site_configuration: {
    reason:
      'It is not yet a registry operation; the service checks administrator rights and the lock version itself.'
  },
  add_navigation_item: {
    reason:
      'It is not yet a registry operation; the service checks administrator rights itself.'
  },
  update_navigation_item: {
    reason:
      'It is not yet a registry operation; the service checks administrator rights and the lock version itself.'
  },
  reorder_navigation: {
    reason:
      'It is not yet a registry operation; the service checks administrator rights and every item lock version itself.'
  },
  remove_navigation_item: {
    reason:
      'It is not yet a registry operation; the service checks administrator rights and the lock version itself.'
  },
  add_redirect: {
    reason:
      'It is not yet a registry operation; the service checks administrator rights itself.'
  },
  update_redirect: {
    reason:
      'It is not yet a registry operation; the service checks administrator rights and the lock version itself.'
  },
  remove_redirect: {
    reason:
      'It is not yet a registry operation; the service checks administrator rights and the lock version itself.'
  },
  add_locale: {
    reason:
      'It is not yet a registry operation; the service checks administrator rights and the configuration lock version itself.'
  },
  update_locale: {
    reason:
      'It is not yet a registry operation; the service checks administrator rights and the lock version itself.'
  },
  update_locale_messages: {
    reason:
      'It is not yet a registry operation; the service checks administrator rights and the lock version itself.'
  },
  set_primary_locale: {
    reason:
      'It is not yet a registry operation; the service checks administrator rights and the configuration lock version itself.'
  }
});

export type FrameworkMcpToolName = keyof typeof frameworkMcpTools;

interface FrameworkToolConfig<
  InputArgs extends StandardSchemaWithJSON | undefined,
  OutputArgs extends StandardSchemaWithJSON | undefined
> {
  title?: string;
  description?: string;
  inputSchema?: InputArgs;
  outputSchema?: OutputArgs;
  annotations?: ToolAnnotations;
}

/**
 * Registers one hand-written framework tool. The type checker refuses a name
 * with no entry in {@link frameworkMcpTools}, and so does this function at
 * run time, so a new hand-written tool cannot be added without a manifest
 * entry giving its reason.
 */
export function registerFrameworkTool<
  InputArgs extends StandardSchemaWithJSON | undefined = undefined,
  OutputArgs extends StandardSchemaWithJSON | undefined = undefined
>(
  server: McpServer,
  agent: SiteAgentDefinition,
  name: FrameworkMcpToolName,
  config: FrameworkToolConfig<InputArgs, OutputArgs>,
  handler: ToolCallback<InputArgs>
): RegisteredTool {
  if (!Object.hasOwn(frameworkMcpTools, name)) {
    throw new Error(
      `Framework MCP tool "${name}" is not listed in frameworkMcpTools. Add a manifest entry with a reason before registering it.`
    );
  }
  return server.registerTool(agentToolName(agent, name), config, handler);
}
