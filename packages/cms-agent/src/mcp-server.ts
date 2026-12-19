import {
  createMcpHandler,
  McpServer,
  type AuthInfo
} from '@modelcontextprotocol/server';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import {
  createNavigationInputSchema,
  createRedirectInputSchema,
  createLocaleInputSchema,
  explainSystemInputSchema,
  deleteNavigationInputSchema,
  deleteRedirectInputSchema,
  deleteMediaInputSchema,
  getMediaInputSchema,
  getLocaleMessagesInputSchema,
  importOpenverseInputSchema,
  listMediaInputSchema,
  listAuditEventsInputSchema,
  listFailedJobsInputSchema,
  listNavigationInputSchema,
  listLocalesInputSchema,
  listBlockTypesInputSchema,
  listRedirectsInputSchema,
  reorderNavigationInputSchema,
  repairPageMediaUsagesInputSchema,
  retryFailedJobInputSchema,
  setPrimaryLocaleInputSchema,
  updateMediaInputSchema,
  updateNavigationInputSchema,
  updateLocaleInputSchema,
  updateLocaleMessagesInputSchema,
  updateSiteConfigurationInputSchema,
  updateRedirectInputSchema,
  uploadMediaInputSchema,
  searchOpenverseInputSchema,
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
  OpenverseApiError,
  auditContentLinks,
  createLocale,
  createNavigationItem,
  createRedirect,
  deleteMediaAsset,
  deleteNavigationItem,
  deleteRedirect,
  getLocaleMessages,
  getMaintenanceStatus,
  getMediaAsset,
  importOpenverseMedia,
  listApiMedia,
  listAuditEvents,
  listFailedJobs,
  listLocaleAdministration,
  listNavigation,
  listRedirects,
  reorderNavigation,
  retryFailedJob,
  searchOpenverseImages,
  setPrimaryLocale,
  updateApiMedia,
  updateLocale,
  updateLocaleMessages,
  updateNavigationItem,
  updateRedirect,
  updateCoreSiteConfiguration,
  uploadApiMedia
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
import { registerFrameworkTool } from './mcp/framework-tools';
import {
  actor,
  additiveAnnotations,
  agentInstructions,
  blockCatalog,
  externalAdditiveAnnotations,
  externalReadableAnnotations,
  failure,
  resultCode,
  hasScope,
  idempotentTool,
  messageFrom,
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

  if (hasScope(credential, 'media:read')) {
    registerFrameworkTool(
      server,
      siteDefinition.agent,
      'search_openverse_images',
      {
        title: 'Search openly licensed images',
        description:
          'Search Openverse for non-mature images and return creator, licence, attribution, source, dimensions, and preview metadata. This reads an external service but does not change the media library.',
        inputSchema: searchOpenverseInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: externalReadableAnnotations
      },
      async ({ query, page }) => {
        try {
          return toolResult(success(await searchOpenverseImages(query, page)));
        } catch (cause) {
          const status =
            cause instanceof OpenverseApiError && cause.status === 429
              ? 429
              : cause instanceof OpenverseApiError
                ? 502
                : 400;
          return toolResult(
            failure(
              status,
              messageFrom(cause, 'Openverse search failed.'),
              undefined,
              status === 429 ? 'openverse.rate_limited' : 'openverse.failed'
            )
          );
        }
      }
    );

    registerFrameworkTool(
      server,
      siteDefinition.agent,
      'list_media',
      {
        title: 'List media',
        description:
          'List media assets and generated variants using cursor pagination. Optionally search original filenames with query and filter by mimeTypes, as the media picker does.',
        inputSchema: listMediaInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: readableAnnotations
      },
      async (input) => {
        const result = await listApiMedia(input);
        return toolResult(
          result.ok
            ? success(result.assets, { nextCursor: result.nextCursor })
            : failure(
                result.status,
                result.message,
                undefined,
                resultCode(result)
              )
        );
      }
    );

    registerFrameworkTool(
      server,
      siteDefinition.agent,
      'get_media',
      {
        title: 'Get media asset',
        description:
          'Read one asset with localized alternative text, generated variants, recorded usages, and lockVersion.',
        inputSchema: getMediaInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: readableAnnotations
      },
      async ({ id }) => {
        const result = await getMediaAsset(id);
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
  }

  if (hasScope(credential, 'media:write')) {
    registerFrameworkTool(
      server,
      siteDefinition.agent,
      'import_openverse_image',
      {
        title: 'Import an Openverse image',
        description: `Import a user-selected Openverse result into the private media library with its source and attribution. Search first, preserve the licence context, then add localized alt text with ${tool('update_media')} before using the asset.`,
        inputSchema: importOpenverseInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: externalAdditiveAnnotations
      },
      async (args) =>
        idempotentTool(
          credential,
          tool('import_openverse_image'),
          args,
          async () => {
            const result = await importOpenverseMedia(
              args.id,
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
      'upload_media',
      {
        title: 'Upload media',
        description:
          'Upload a Base64-encoded raster image, browser-compatible MP4/WebM video, WebVTT captions, or PDF to the shared media library, up to 20 MiB decoded. Administrator credentials may also upload sanitized SVG branding.',
        inputSchema: uploadMediaInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: additiveAnnotations
      },
      async (input) =>
        idempotentTool(credential, tool('upload_media'), input, async () => {
          const result = await uploadApiMedia(input, actor(credential));
          const body = result.ok
            ? success(result.asset)
            : failure(
                result.status,
                result.message,
                undefined,
                resultCode(result)
              );
          return { status: result.status, body };
        })
    );

    registerFrameworkTool(
      server,
      siteDefinition.agent,
      'update_media',
      {
        title: 'Update media metadata',
        description:
          'Update alt text, credit, credit review state, and focal point for a media asset.',
        inputSchema: updateMediaInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: updateAnnotations
      },
      async (args) => {
        const { id, ...input } = args;
        return idempotentTool(
          credential,
          tool('update_media'),
          args,
          async () => {
            const result = await updateApiMedia(id, input, actor(credential));
            const body = result.ok
              ? success(result.asset)
              : failure(
                  result.status,
                  result.message,
                  undefined,
                  resultCode(result)
                );
            return { status: result.status, body };
          }
        );
      }
    );

    if (credential.isAdmin) {
      registerFrameworkTool(
        server,
        siteDefinition.agent,
        'delete_media',
        {
          title: 'Delete unused media',
          description:
            'Permanently delete an unused media asset and its generated files after explicit confirmation. Referenced assets are protected.',
          inputSchema: deleteMediaInputSchema,
          outputSchema: toolEnvelopeSchema,
          annotations: publishAnnotations
        },
        async (args) =>
          idempotentTool(credential, tool('delete_media'), args, async () => {
            const result = await deleteMediaAsset(
              args.id,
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
                    resultCode(result)
                  )
            };
          })
      );
    }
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

    registerFrameworkTool(
      server,
      siteDefinition.agent,
      'list_navigation',
      {
        title: 'List website navigation',
        description:
          'List links in an implementation-declared menu area, optionally for one language, with their display order and lockVersion. Get the available areas from the website overview.',
        inputSchema: listNavigationInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: readableAnnotations
      },
      async ({ locale, area }) => {
        const result = await listNavigation(locale, area);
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
      'list_redirects',
      {
        title: 'List redirects',
        description:
          'List internal website redirects, including active state, permanent status code, and lockVersion.',
        inputSchema: listRedirectsInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: readableAnnotations
      },
      async () => {
        const result = await listRedirects();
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
      'list_locales',
      {
        title: 'List languages and readiness',
        description:
          'Read all configured languages, activation readiness, message-catalog versions, and primary-language configuration.',
        inputSchema: listLocalesInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: readableAnnotations
      },
      async () => {
        const result = await listLocaleAdministration();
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
      'get_locale_messages',
      {
        title: 'Get interface messages',
        description:
          'Read the complete editable interface-message catalog and lockVersion for one language.',
        inputSchema: getLocaleMessagesInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: readableAnnotations
      },
      async ({ locale }) => {
        const result = await getLocaleMessages(locale);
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
        'add_navigation_item',
        {
          title: 'Add navigation link',
          description:
            'Add an immediately visible localized link to an implementation-declared menu area. Page creation and menu placement are separate actions.',
          inputSchema: createNavigationInputSchema,
          outputSchema: toolEnvelopeSchema,
          annotations: publishAnnotations
        },
        async (args) =>
          idempotentTool(
            credential,
            tool('add_navigation_item'),
            args,
            async () => {
              const result = await createNavigationItem(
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

      registerFrameworkTool(
        server,
        siteDefinition.agent,
        'update_navigation_item',
        {
          title: 'Update navigation link',
          description:
            'Change a navigation label or destination. The change is immediately public; read first and send lockVersion.',
          inputSchema: updateNavigationInputSchema,
          outputSchema: toolEnvelopeSchema,
          annotations: publishAnnotations
        },
        async (args) =>
          idempotentTool(
            credential,
            tool('update_navigation_item'),
            args,
            async () => {
              const result = await updateNavigationItem(
                args.id,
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

      registerFrameworkTool(
        server,
        siteDefinition.agent,
        'reorder_navigation',
        {
          title: 'Reorder navigation links',
          description:
            'Set the complete order for one language and menu area. Read the menu first and send every item with lockVersion.',
          inputSchema: reorderNavigationInputSchema,
          outputSchema: toolEnvelopeSchema,
          annotations: publishAnnotations
        },
        async (args) =>
          idempotentTool(
            credential,
            tool('reorder_navigation'),
            args,
            async () => {
              const result = await reorderNavigation(
                args.locale,
                args.area,
                args.items,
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

      registerFrameworkTool(
        server,
        siteDefinition.agent,
        'remove_navigation_item',
        {
          title: 'Remove navigation link',
          description:
            'Permanently remove a navigation link after explicit user confirmation.',
          inputSchema: deleteNavigationInputSchema,
          outputSchema: toolEnvelopeSchema,
          annotations: publishAnnotations
        },
        async (args) =>
          idempotentTool(
            credential,
            tool('remove_navigation_item'),
            args,
            async () => {
              const result = await deleteNavigationItem(
                args.id,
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
                      resultCode(result)
                    )
              };
            }
          )
      );

      registerFrameworkTool(
        server,
        siteDefinition.agent,
        'add_redirect',
        {
          title: 'Add redirect',
          description:
            'Create an immediately active internal permanent redirect after checking for conflicts and redirect loops.',
          inputSchema: createRedirectInputSchema,
          outputSchema: toolEnvelopeSchema,
          annotations: publishAnnotations
        },
        async (args) =>
          idempotentTool(credential, tool('add_redirect'), args, async () => {
            const result = await createRedirect(args, actor(credential));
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
          })
      );

      registerFrameworkTool(
        server,
        siteDefinition.agent,
        'update_redirect',
        {
          title: 'Update redirect',
          description:
            'Change, activate, or deactivate an internal redirect using optimistic locking and loop validation.',
          inputSchema: updateRedirectInputSchema,
          outputSchema: toolEnvelopeSchema,
          annotations: publishAnnotations
        },
        async (args) =>
          idempotentTool(
            credential,
            tool('update_redirect'),
            args,
            async () => {
              const result = await updateRedirect(
                args.id,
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
                      result.code
                    )
              };
            }
          )
      );

      registerFrameworkTool(
        server,
        siteDefinition.agent,
        'remove_redirect',
        {
          title: 'Remove redirect',
          description:
            'Permanently remove a redirect after explicit user confirmation.',
          inputSchema: deleteRedirectInputSchema,
          outputSchema: toolEnvelopeSchema,
          annotations: publishAnnotations
        },
        async (args) =>
          idempotentTool(
            credential,
            tool('remove_redirect'),
            args,
            async () => {
              const result = await deleteRedirect(
                args.id,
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

      registerFrameworkTool(
        server,
        siteDefinition.agent,
        'add_locale',
        {
          title: 'Add website language',
          description:
            'Add a configured draft language, clone source settings, and create an empty interface-message catalog.',
          inputSchema: createLocaleInputSchema,
          outputSchema: toolEnvelopeSchema,
          annotations: additiveAnnotations
        },
        async (args) =>
          idempotentTool(credential, tool('add_locale'), args, async () => {
            const result = await createLocale(args, actor(credential));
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
          })
      );

      registerFrameworkTool(
        server,
        siteDefinition.agent,
        'update_locale',
        {
          title: 'Update or activate language',
          description:
            'Update language labels, direction, metadata, order, or activation state. Activation is blocked until readiness checks pass.',
          inputSchema: updateLocaleInputSchema,
          outputSchema: toolEnvelopeSchema,
          annotations: publishAnnotations
        },
        async (args) =>
          idempotentTool(credential, tool('update_locale'), args, async () => {
            const result = await updateLocale(
              args.code,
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
                    result.code
                  )
            };
          })
      );

      registerFrameworkTool(
        server,
        siteDefinition.agent,
        'update_locale_messages',
        {
          title: 'Update interface messages',
          description:
            'Patch interface labels for one language using optimistic locking. Active languages must remain complete.',
          inputSchema: updateLocaleMessagesInputSchema,
          outputSchema: toolEnvelopeSchema,
          annotations: publishAnnotations
        },
        async (args) =>
          idempotentTool(
            credential,
            tool('update_locale_messages'),
            args,
            async () => {
              const result = await updateLocaleMessages(
                args.locale,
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
                      result.code
                    )
              };
            }
          )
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
