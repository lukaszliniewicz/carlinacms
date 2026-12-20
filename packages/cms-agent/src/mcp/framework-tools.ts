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

  // The second existing tool name for redirect.save, whose adapter has one
  // name; both tools invoke that operation.
  update_redirect: {
    reason:
      'It is the second existing tool name of the redirect.save operation, which has one adapter name, and it invokes the same operation.'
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

  // Site writes that have no administration screen of their own.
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
