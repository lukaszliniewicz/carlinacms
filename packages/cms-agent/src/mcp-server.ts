import {
  createMcpHandler,
  McpServer,
  type AuthInfo
} from '@modelcontextprotocol/server';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import {
  explainSystemInputSchema,
  listAuditEventsInputSchema,
  listFailedJobsInputSchema,
  listBlockTypesInputSchema,
  repairPageMediaUsagesInputSchema,
  retryFailedJobInputSchema,
  setPrimaryLocaleInputSchema,
  updateSiteConfigurationInputSchema,
  maintenanceStatusInputSchema,
  auditContentLinksInputSchema
} from '@carlinacms/sveltekit/server/api/contracts';
import { toolEnvelopeSchema } from '@carlinacms/agent/mcp/tool-result';
import { getAgentCapabilities } from './capabilities';
import type { ModuleApiRoutes } from './routes';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations';
import type { DynamicBlockDefinition } from '@carlinacms/sveltekit/editor/block-catalog';
import type { AgentCapabilityContribution } from './capabilities';
import {
  auditContentLinks,
  getMaintenanceStatus,
  listAuditEvents,
  listFailedJobs,
  retryFailedJob,
  setPrimaryLocale,
  updateCoreSiteConfiguration
} from './mcp/module-operation-registration';
import { repairPageMediaUsages } from '@carlinacms/sveltekit/server/content/page-media-usage-repair';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import {
  agentResourceName,
  agentResourceUri,
  agentToolName,
  type SiteDefinition
} from '@carlinacms/core/site-definition';
import { registerCoreMcpOperations } from './mcp/core-operation-registration';
import { registerCollectionMcpOperations } from './collections/mcp';
import { registerMediaMcpOperations } from './mcp/media-registration';
import { registerSiteConfigurationMcpOperations } from './mcp/site-configuration-registration';
import { registerFrameworkTool } from './mcp/framework-tools';
import {
  actor,
  agentInstructions,
  blockCatalog,
  failure,
  resultCode,
  hasScope,
  idempotentTool,
  publishAnnotations,
  readableAnnotations,
  success,
  toolResult,
  updateAnnotations
} from './mcp/runtime';

export type CmsMcpModulePhase =
  | 'read'
  | 'write'
  | 'translation'
  | 'publish'
  | 'configuration'
  | 'site-read'
  | 'site-write'
  | 'domain';

export interface CmsMcpApplication {
  operationRegistry: ServerOperationRegistry;
  /**
   * The same module REST bundles the site passes to
   * `createEngineApiRoutes` as `moduleRoutes`. Their operation ids join
   * the capabilities endpoint map, whose paths are read from the registry
   * definitions for those ids.
   */
  moduleRoutes?: readonly ModuleApiRoutes[];
  blocks?: readonly DynamicBlockDefinition[];
  agentGuidance?: readonly string[];
  capabilityContribution?:
    | AgentCapabilityContribution
    | ((siteDefinition: SiteDefinition) => AgentCapabilityContribution);
  maintenance?: {
    additionalPublicPaths?(): Promise<readonly string[]>;
    resolvePagePath?(page: Record<string, unknown>): Promise<string>;
  };
  /**
   * Called once per phase the credential may reach: `publish` runs for
   * `content:publish` or `content:delete`. Register each tool through
   * `registerMcpOperation`, which offers it only when the credential holds
   * that operation's own scopes.
   */
  registerModuleOperations?(
    server: McpServer,
    credential: ApiCredential,
    siteDefinition: SiteDefinition,
    registry: ServerOperationRegistry,
    phase: CmsMcpModulePhase
  ): void;
}

export function createCmsMcpServer(
  credential: ApiCredential,
  siteDefinition: SiteDefinition,
  application: CmsMcpApplication
) {
  const tool = (operation: string) =>
    agentToolName(siteDefinition.agent, operation);
  const resourceName = (resource: string) =>
    agentResourceName(siteDefinition.agent, resource);
  const resourceUri = (path: string) =>
    agentResourceUri(siteDefinition.agent, path);
  const capabilityContribution =
    typeof application.capabilityContribution === 'function'
      ? application.capabilityContribution(siteDefinition)
      : application.capabilityContribution;
  const capabilityRestOperationIds = (application.moduleRoutes ?? []).flatMap(
    (bundle) => bundle.operationIds
  );
  const server = new McpServer(
    { name: siteDefinition.agent.serverName, version: '2.1.0' },
    {
      instructions: agentInstructions(siteDefinition, application.agentGuidance)
    }
  );
  const operationRegistry = application.operationRegistry;

  if (hasScope(credential, 'schema:read')) {
    registerFrameworkTool(
      server,
      siteDefinition.agent,
      'explain_system',
      {
        title: `Explain ${siteDefinition.agent.serverName}`,
        description:
          'Explain the content model, translations, publication rules, SEO behavior, authentication, and available endpoints.',
        inputSchema: explainSystemInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: readableAnnotations
      },
      async ({ topic, audience }) =>
        toolResult(
          success(
            await getAgentCapabilities(
              siteDefinition,
              operationRegistry,
              topic,
              audience,
              capabilityContribution,
              capabilityRestOperationIds
            )
          )
        )
    );

    server.registerResource(
      resourceName('system'),
      resourceUri('system'),
      {
        title: `${siteDefinition.agent.serverName} system guide`,
        mimeType: 'application/json',
        description:
          'Content model, translation workflow, SEO behavior, concurrency, idempotency, and API guidance.'
      },
      async (uri) => ({
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(
              await getAgentCapabilities(
                siteDefinition,
                operationRegistry,
                'overview',
                'agent',
                capabilityContribution,
                capabilityRestOperationIds
              ),
              null,
              2
            )
          }
        ]
      })
    );

    registerFrameworkTool(
      server,
      siteDefinition.agent,
      'list_block_types',
      {
        title: 'List page building blocks',
        description:
          'List supported page blocks with plain-language descriptions and valid example HTML for the selected language.',
        inputSchema: listBlockTypesInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: readableAnnotations
      },
      async ({ locale, pageKind }) => {
        const allowedBlocks = pageKind
          ? getConfiguredCmsRegistry().getPageEditorProfile('page', pageKind)
              .allowedBlocks
          : undefined;
        const blocks = blockCatalog(
          locale,
          tool,
          [...(application.blocks ?? [])],
          {
            ...(pageKind
              ? {
                  pageKind,
                  ...(allowedBlocks ? { allowedBlocks } : {})
                }
              : {})
          }
        );
        return toolResult(
          success({
            blocks,
            ...(pageKind ? { pageKind } : {}),
            rules: [
              'Keep each block ID stable when editing.',
              'Send exactly one top-level HTML element per block.',
              'Use H2 for sections and H3 only below an H2.',
              'Managed blocks are edited through their dedicated tools.',
              'Data blocks store their values as JSON; translate only the localized fields and keep shared fields and the JSON structure unchanged.'
            ]
          })
        );
      }
    );

    server.registerResource(
      resourceName('block-catalog'),
      resourceUri('block-catalog'),
      {
        title: `${siteDefinition.name} page block catalog`,
        mimeType: 'application/json',
        description: 'Supported reusable page structures and managed blocks.'
      },
      async (uri) => ({
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(
              blockCatalog('en', tool, [...(application.blocks ?? [])]),
              null,
              2
            )
          }
        ]
      })
    );
  }

  registerCoreMcpOperations(
    server,
    credential,
    siteDefinition,
    operationRegistry
  );
  registerMediaMcpOperations(
    server,
    credential,
    siteDefinition,
    operationRegistry
  );
  registerSiteConfigurationMcpOperations(
    server,
    credential,
    siteDefinition,
    operationRegistry
  );
  registerCollectionMcpOperations(
    server,
    credential,
    siteDefinition,
    operationRegistry
  );

  // Domain adapters enforce their own scopes; they must not require content access.
  application.registerModuleOperations?.(
    server,
    credential,
    siteDefinition,
    operationRegistry,
    'domain'
  );

  if (hasScope(credential, 'content:read')) {
    application.registerModuleOperations?.(
      server,
      credential,
      siteDefinition,
      operationRegistry,
      'read'
    );
  }

  if (hasScope(credential, 'content:write')) {
    application.registerModuleOperations?.(
      server,
      credential,
      siteDefinition,
      operationRegistry,
      'write'
    );
  }

  if (hasScope(credential, 'translations:write')) {
    application.registerModuleOperations?.(
      server,
      credential,
      siteDefinition,
      operationRegistry,
      'translation'
    );
  }

  // Removals register in the publish phase too, so a credential that may
  // delete but not publish reaches them. Each tool's own scopes still decide
  // whether it is offered.
  if (
    hasScope(credential, 'content:publish') ||
    hasScope(credential, 'content:delete')
  ) {
    application.registerModuleOperations?.(
      server,
      credential,
      siteDefinition,
      operationRegistry,
      'publish'
    );
  }

  if (hasScope(credential, 'site:read')) {
    registerFrameworkTool(
      server,
      siteDefinition.agent,
      'get_maintenance_status',
      {
        title: 'Get website maintenance status',
        description:
          'Inspect database reachability, page and translation state, worker queues, overdue publication work, media-credit warnings, locale readiness, and process-cache size.',
        inputSchema: maintenanceStatusInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: readableAnnotations
      },
      async (input) => {
        const result = await getMaintenanceStatus(input);
        return toolResult(
          result.ok
            ? success(result.data)
            : failure(
                result.status,
                result.message,
                result.details,
                resultCode(result)
              )
        );
      }
    );

    registerFrameworkTool(
      server,
      siteDefinition.agent,
      'list_failed_jobs',
      {
        title: 'List failed or stuck background jobs',
        description:
          'List failed media processing and errored or overdue publication jobs with the current updatedAt value needed for a controlled retry.',
        inputSchema: listFailedJobsInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: readableAnnotations
      },
      async (input) => {
        const result = await listFailedJobs(input);
        return toolResult(
          result.ok
            ? success(result.data)
            : failure(
                result.status,
                result.message,
                result.details,
                resultCode(result)
              )
        );
      }
    );

    registerFrameworkTool(
      server,
      siteDefinition.agent,
      'audit_content_links',
      {
        title: 'Audit website links',
        description:
          'Inventory page, navigation, redirect, and settings links and report malformed or unresolved internal destinations. External URLs are returned for selective client-side verification and are not fetched by the server.',
        inputSchema: auditContentLinksInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: readableAnnotations
      },
      async (input) => {
        const result = await auditContentLinks(input, {
          additionalPublicPaths:
            await application.maintenance?.additionalPublicPaths?.(),
          resolvePagePath: application.maintenance?.resolvePagePath
        });
        return toolResult(
          result.ok
            ? success(result.data)
            : failure(
                result.status,
                result.message,
                result.details,
                resultCode(result)
              )
        );
      }
    );

    if (credential.isAdmin) {
      registerFrameworkTool(
        server,
        siteDefinition.agent,
        'list_audit_events',
        {
          title: 'List CMS audit events',
          description:
            'Read recent CMS changes with cursor pagination and optional action or entity filters. Use this to explain what changed, when, and through which editing surface.',
          inputSchema: listAuditEventsInputSchema,
          outputSchema: toolEnvelopeSchema,
          annotations: readableAnnotations
        },
        async (input) => {
          const result = await listAuditEvents(input);
          return toolResult(
            result.ok
              ? success(result.data.events, {
                  nextCursor: result.data.nextCursor
                })
              : failure(
                  result.status,
                  result.message,
                  result.details,
                  resultCode(result)
                )
          );
        }
      );
    }

    application.registerModuleOperations?.(
      server,
      credential,
      siteDefinition,
      operationRegistry,
      'site-read'
    );
  }

  if (hasScope(credential, 'site:write')) {
    application.registerModuleOperations?.(
      server,
      credential,
      siteDefinition,
      operationRegistry,
      'site-write'
    );

    if (credential.isAdmin) {
      registerFrameworkTool(
        server,
        siteDefinition.agent,
        'retry_failed_job',
        {
          title: 'Retry failed background job',
          description: `Re-queue a failed media job or release an errored publication schedule after explicit approval. Read ${tool('list_failed_jobs')} first and send its exact updatedAt timestamp.`,
          inputSchema: retryFailedJobInputSchema,
          outputSchema: toolEnvelopeSchema,
          annotations: updateAnnotations
        },
        async (args) =>
          idempotentTool(
            credential,
            tool('retry_failed_job'),
            args,
            async () => {
              const result = await retryFailedJob(args, actor(credential));
              return {
                status: result.status,
                body: result.ok
                  ? success(result.data)
                  : failure(
                      result.status,
                      result.message,
                      result.details,
                      resultCode(result)
                    )
              };
            }
          )
      );

      registerFrameworkTool(
        server,
        siteDefinition.agent,
        'repair_page_media_usages',
        {
          title: 'Repair page media usage',
          description:
            'Recompute which media each page uses, counting both its draft and its live publication, so media still shown publicly cannot be deleted. Runs as a dry run unless dryRun is false; report the counts and any missing media before running it for real.',
          inputSchema: repairPageMediaUsagesInputSchema,
          outputSchema: toolEnvelopeSchema,
          annotations: updateAnnotations
        },
        async (args) =>
          idempotentTool(
            credential,
            tool('repair_page_media_usages'),
            args,
            async () => {
              const result = await repairPageMediaUsages(
                { dryRun: args.dryRun },
                actor(credential)
              );
              return {
                status: result.status,
                body: result.ok
                  ? success(result.data)
                  : failure(
                      result.status,
                      result.message,
                      undefined,
                      resultCode(result)
                    )
              };
            }
          )
      );

      registerFrameworkTool(
        server,
        siteDefinition.agent,
        'update_site_configuration',
        {
          title: 'Configure site workflow',
          description:
            'Update the global open, advisory, or required translation-review policy. Changes are immediately active.',
          inputSchema: updateSiteConfigurationInputSchema,
          outputSchema: toolEnvelopeSchema,
          annotations: publishAnnotations
        },
        async (args) =>
          idempotentTool(
            credential,
            tool('update_site_configuration'),
            args,
            async () => {
              const result = await updateCoreSiteConfiguration(
                args,
                actor(credential)
              );
              return {
                status: result.status,
                body: result.ok
                  ? success(result.data)
                  : failure(
                      result.status,
                      result.message,
                      result.details,
                      resultCode(result)
                    )
              };
            }
          )
      );

      application.registerModuleOperations?.(
        server,
        credential,
        siteDefinition,
        operationRegistry,
        'configuration'
      );

      registerFrameworkTool(
        server,
        siteDefinition.agent,
        'set_primary_locale',
        {
          title: 'Set primary language',
          description:
            'Set the website source language when the content model still permits that change.',
          inputSchema: setPrimaryLocaleInputSchema,
          outputSchema: toolEnvelopeSchema,
          annotations: publishAnnotations
        },
        async (args) =>
          idempotentTool(
            credential,
            tool('set_primary_locale'),
            args,
            async () => {
              const result = await setPrimaryLocale(
                args.code,
                args.lockVersion,
                actor(credential)
              );
              return {
                status: result.status,
                body: result.ok
                  ? success(result.data)
                  : failure(
                      result.status,
                      result.message,
                      result.details,
                      result.code
                    )
              };
            }
          )
      );
    }
  }

  return server;
}

function credentialFromAuthInfo(authInfo?: AuthInfo) {
  const credential = authInfo?.extra?.credential;
  if (!credential || typeof credential !== 'object')
    throw new Error('Authenticated MCP credential was not supplied.');
  return credential as ApiCredential;
}

export function createCmsMcpHandler(
  siteDefinition: SiteDefinition,
  application: CmsMcpApplication
) {
  return createMcpHandler(
    (context) =>
      createCmsMcpServer(
        credentialFromAuthInfo(context.authInfo),
        siteDefinition,
        application
      ),
    {
      legacy: 'stateless',
      onerror: (error) => console.error('MCP request failed.', error)
    }
  );
}
