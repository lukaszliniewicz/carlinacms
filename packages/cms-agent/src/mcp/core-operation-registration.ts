import { ResourceTemplate, type McpServer } from '@modelcontextprotocol/server';
import {
  agentResourceName,
  agentResourceUri,
  type SiteDefinition
} from '@carlinacms/core/site-definition';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import {
  changePageSlugInputSchema,
  createAppPasswordInputSchema,
  createSourcePageInputSchema,
  createTranslationInputSchema,
  getBrandProfileInputSchema,
  getEditableSurfaceInputSchema,
  getPageInputSchema,
  getPageRevisionInputSchema,
  getSiteOverviewInputSchema,
  getSiteSeoInputSchema,
  getThemeInputSchema,
  inviteUserInputSchema,
  listAgentCredentialsInputSchema,
  listThemeRevisionsInputSchema,
  listPageRevisionsInputSchema,
  listEditableSurfacesInputSchema,
  listPagesInputSchema,
  listUsersInputSchema,
  pageLockInputSchema,
  previewSeoInputSchema,
  publishPageInputSchema,
  publishPagePairInputSchema,
  restorePageRevisionInputSchema,
  restoreThemeRevisionInputSchema,
  revokeAppPasswordInputSchema,
  schedulePageInputSchema,
  cancelPageScheduleInputSchema,
  revokeOAuthGrantInputSchema,
  translationStatusInputSchema,
  updateEditableSurfaceInputSchema,
  updateBrandProfileInputSchema,
  updatePageInputSchema,
  deletePageDraftInputSchema,
  updatePagePairInputSchema,
  updateSiteSeoInputSchema,
  updateThemeInputSchema,
  updateUserAccessInputSchema,
  validateEditableSurfaceInputSchema,
  validateThemeInputSchema,
  validatePageInputSchema
} from '@carlinacms/sveltekit/server/api/contracts';
import { toolEnvelopeSchema } from '@carlinacms/agent/mcp/tool-result';
import {
  invokePageOperation,
  invokeSiteOperation,
  operationContextFromCredential,
  pagePairOperationInput,
  type CredentialOperationContract,
  type PageOperationContract,
  type SiteOperationContract
} from '@carlinacms/sveltekit/server/operations';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations';
import {
  additiveAnnotations,
  failure,
  resultCode,
  idempotentTool,
  messageFrom,
  publishAnnotations,
  readableAnnotations,
  success,
  toolResult,
  updateAnnotations
} from './runtime';

import {
  mcpOperationAvailable,
  mcpOperationToolName,
  registerMcpOperation
} from './operation-registration';
export {
  mcpOperationAvailable,
  mcpOperationToolName,
  registerMcpOperation
} from './operation-registration';

export function registerCoreMcpOperations(
  server: McpServer,
  credential: ApiCredential,
  siteDefinition: SiteDefinition,
  registry: ServerOperationRegistry
) {
  const invoke = <TId extends keyof PageOperationContract>(
    id: TId,
    input: PageOperationContract[TId]['input'],
    context: Parameters<typeof invokePageOperation>[2]
  ) => invokePageOperation(id, input, context, registry);
  const invokeSite = <TId extends keyof SiteOperationContract>(
    id: TId,
    input: SiteOperationContract[TId]['input'],
    context: Parameters<typeof invokeSiteOperation>[2]
  ) => invokeSiteOperation(id, input, context, registry);
  const invokeCredential = <TId extends keyof CredentialOperationContract>(
    id: TId,
    input: CredentialOperationContract[TId]['input'],
    context: Parameters<typeof invokeSiteOperation>[2]
  ) =>
    registry.invoke<CredentialOperationContract[TId]['result']>(
      id,
      input,
      context
    );
  const operationToolName = (id: string) =>
    mcpOperationToolName(siteDefinition, id, registry);
  const readTool = registry.has('page.read')
    ? operationToolName('page.read')
    : 'the page read tool';

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'site.overview',
    {
      inputSchema: getSiteOverviewInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async () => {
      const result = await invokeSite(
        'site.overview',
        {},
        operationContextFromCredential(credential, 'mcp')
      );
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

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'brand.read',
    {
      inputSchema: getBrandProfileInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async (input) => {
      const result = await invokeSite(
        'brand.read',
        input,
        operationContextFromCredential(credential, 'mcp')
      );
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

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'brand.update',
    {
      inputSchema: updateBrandProfileInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: updateAnnotations
    },
    async (args) =>
      idempotentTool(
        credential,
        operationToolName('brand.update'),
        args,
        async () => {
          const result = await invokeSite(
            'brand.update',
            {
              payload: args.payload,
              lockVersion: args.lockVersion
            },
            operationContextFromCredential(
              credential,
              'mcp',
              args.idempotencyKey
            )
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

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'theme.read',
    {
      inputSchema: getThemeInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async () => {
      const result = await invokeSite(
        'theme.read',
        {},
        operationContextFromCredential(credential, 'mcp')
      );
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

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'theme.validate',
    {
      inputSchema: validateThemeInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async ({ payload }) => {
      const result = await invokeSite(
        'theme.validate',
        { payload },
        operationContextFromCredential(credential, 'mcp')
      );
      return toolResult(success(result));
    }
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'theme.update',
    {
      inputSchema: updateThemeInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: updateAnnotations
    },
    async (args) =>
      idempotentTool(
        credential,
        operationToolName('theme.update'),
        args,
        async () => {
          const result = await invokeSite(
            'theme.update',
            {
              payload: args.payload,
              lockVersion: args.lockVersion
            },
            operationContextFromCredential(
              credential,
              'mcp',
              args.idempotencyKey
            )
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

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'theme.list-revisions',
    {
      inputSchema: listThemeRevisionsInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async () => {
      const result = await invokeSite(
        'theme.list-revisions',
        {},
        operationContextFromCredential(credential, 'mcp')
      );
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

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'theme.restore',
    {
      inputSchema: restoreThemeRevisionInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: updateAnnotations
    },
    async (args) =>
      idempotentTool(
        credential,
        operationToolName('theme.restore'),
        args,
        async () => {
          const result = await invokeSite(
            'theme.restore',
            {
              revisionId: args.revisionId,
              lockVersion: args.lockVersion
            },
            operationContextFromCredential(
              credential,
              'mcp',
              args.idempotencyKey
            )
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

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'site-seo.read',
    {
      inputSchema: getSiteSeoInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async () => {
      const result = await invokeSite(
        'site-seo.read',
        {},
        operationContextFromCredential(credential, 'mcp')
      );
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

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'site-seo.update',
    {
      inputSchema: updateSiteSeoInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: updateAnnotations
    },
    async (args) =>
      idempotentTool(
        credential,
        operationToolName('site-seo.update'),
        args,
        async () => {
          const result = await invokeSite(
            'site-seo.update',
            {
              payload: args.payload,
              lockVersion: args.lockVersion
            },
            operationContextFromCredential(
              credential,
              'mcp',
              args.idempotencyKey
            )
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

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'user.list',
    {
      inputSchema: listUsersInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async () => {
      const result = await invokeSite(
        'user.list',
        {},
        operationContextFromCredential(credential, 'mcp')
      );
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

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'user.invite',
    {
      inputSchema: inviteUserInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: additiveAnnotations
    },
    async (args) =>
      idempotentTool(
        credential,
        operationToolName('user.invite'),
        args,
        async () => {
          const result = await invokeSite(
            'user.invite',
            {
              name: args.name,
              email: args.email,
              role: args.role,
              provisioningMethod: args.provisioningMethod
            },
            operationContextFromCredential(
              credential,
              'mcp',
              args.idempotencyKey
            )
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

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'user.update',
    {
      inputSchema: updateUserAccessInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: updateAnnotations
    },
    async (args) =>
      idempotentTool(
        credential,
        operationToolName('user.update'),
        args,
        async () => {
          const { id, idempotencyKey: _idempotencyKey, ...input } = args;
          const result = await invokeSite(
            'user.update',
            { userId: id, input },
            operationContextFromCredential(
              credential,
              'mcp',
              args.idempotencyKey
            )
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
  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'credential.list',
    {
      inputSchema: listAgentCredentialsInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async () => {
      const result = await invokeCredential(
        'credential.list',
        {},
        operationContextFromCredential(credential, 'mcp')
      );
      return toolResult(
        result.ok
          ? success(result.data)
          : failure(
              result.status,
              result.message,
              undefined,
              resultCode(result)
            )
      );
    }
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'credential.create',
    {
      inputSchema: createAppPasswordInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: additiveAnnotations
    },
    async (args) => {
      // The token reaches this caller once and is never stored: the
      // idempotency record keeps the result without it, so a replay says the
      // token cannot be shown again instead of returning it from the
      // database.
      let issuedToken: string | undefined;
      const response = await idempotentTool(
        credential,
        operationToolName('credential.create'),
        args,
        async () => {
          const {
            operatorAttested: _operatorAttested,
            idempotencyKey,
            ...input
          } = args;
          const result = await invokeCredential(
            'credential.create',
            {
              name: input.name,
              scopes: input.scopes,
              expiresInDays: input.expiresInDays,
              rateLimitPerMinute: input.rateLimitPerMinute
            },
            operationContextFromCredential(credential, 'mcp', idempotencyKey, {
              operatorAttested: true
            })
          );
          if (!result.ok) {
            return {
              status: result.status,
              body: failure(
                result.status,
                result.message,
                undefined,
                result.code
              )
            };
          }
          const { appPassword, ...created } = result.data;
          issuedToken = appPassword;
          return {
            status: result.status,
            body: success({
              ...created,
              appPassword: null,
              appPasswordNotice:
                'The token was returned once, to the first call, and is never stored. If it was lost, revoke this credential and create another.'
            })
          };
        }
      );
      const envelope = response.structuredContent;
      if (issuedToken === undefined || !envelope.ok) return response;
      const data = (envelope.data ?? {}) as Record<string, unknown>;
      const { appPasswordNotice: _notice, ...created } = data;
      return toolResult({
        ...envelope,
        data: { ...created, appPassword: issuedToken }
      });
    }
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'credential.revoke',
    {
      inputSchema: revokeAppPasswordInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: updateAnnotations
    },
    async (args) =>
      idempotentTool(
        credential,
        operationToolName('credential.revoke'),
        args,
        async () => {
          const result = await invokeCredential(
            'credential.revoke',
            { id: args.id },
            operationContextFromCredential(
              credential,
              'mcp',
              args.idempotencyKey
            )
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

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'credential.oauth-grant.revoke',
    {
      inputSchema: revokeOAuthGrantInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: updateAnnotations
    },
    async (args) =>
      idempotentTool(
        credential,
        operationToolName('credential.oauth-grant.revoke'),
        args,
        async () => {
          const result = await invokeCredential(
            'credential.oauth-grant.revoke',
            { id: args.id },
            operationContextFromCredential(
              credential,
              'mcp',
              args.idempotencyKey
            )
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

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'page.list',
    {
      description: `List concise localized page summaries using cursor pagination. Use ${readTool} for full content.`,
      inputSchema: listPagesInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async (input) => {
      const result = await invoke(
        'page.list',
        { input },
        operationContextFromCredential(credential, 'mcp')
      );
      return toolResult(
        result.ok
          ? success(result.pages, { nextCursor: result.nextCursor })
          : failure(
              result.status,
              result.message,
              undefined,
              resultCode(result)
            )
      );
    }
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'page.read',
    {
      description:
        'Read one localized page, including stable structured blocks and its current lockVersion.',
      inputSchema: getPageInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async ({ id }) => {
      const result = await invoke(
        'page.read',
        { pageId: id },
        operationContextFromCredential(credential, 'mcp')
      );
      return toolResult(
        result.ok
          ? success(result.page)
          : failure(
              result.status,
              result.message,
              undefined,
              resultCode(result)
            )
      );
    }
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'page.translation-status',
    {
      description:
        'Read source revision, translated revision, field state, and per-block translation state.',
      inputSchema: translationStatusInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async ({ id }) => {
      const result = await invoke(
        'page.translation-status',
        { pageId: id },
        operationContextFromCredential(credential, 'mcp')
      );
      return toolResult(
        result ? success(result) : failure(404, 'Page not found.')
      );
    }
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'page.list-revisions',
    {
      description:
        'List published revision summaries for a page without returning every full snapshot.',
      inputSchema: listPageRevisionsInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async ({ pageId }) => {
      const result = await invoke(
        'page.list-revisions',
        { pageId },
        operationContextFromCredential(credential, 'mcp')
      );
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

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'page.read-revision',
    {
      description:
        'Read one immutable published page snapshot before deciding whether to restore it.',
      inputSchema: getPageRevisionInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async ({ pageId, revisionId }) => {
      const result = await invoke(
        'page.read-revision',
        { pageId, revisionId },
        operationContextFromCredential(credential, 'mcp')
      );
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

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'page.validate',
    {
      description:
        'Validate a proposed page update and publication checks without changing the draft.',
      inputSchema: validatePageInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async ({ id, ...input }) => {
      const result = await invoke(
        'page.validate',
        { pageId: id, input },
        operationContextFromCredential(credential, 'mcp')
      );
      return toolResult(
        result.ok
          ? success(result.validation)
          : failure(
              result.status,
              result.message,
              result.details,
              resultCode(result)
            )
      );
    }
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'editable-surface.list',
    {
      description:
        'List registered structured editing surfaces, optionally narrowed to one page, with writable fields and structural limits.',
      inputSchema: listEditableSurfacesInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async (input) => {
      const result = await invoke(
        'editable-surface.list',
        input,
        operationContextFromCredential(credential, 'mcp')
      );
      return toolResult(
        result.ok
          ? success({
              ...(result.page ? { page: result.page } : {}),
              surfaces: result.surfaces
            })
          : failure(
              result.status,
              result.message,
              undefined,
              resultCode(result)
            )
      );
    }
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'editable-surface.read',
    {
      description:
        'Read one page surface, its current content, stable schema, permissions, and structural limits before editing it.',
      inputSchema: getEditableSurfaceInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async (input) => {
      const result = await invoke(
        'editable-surface.read',
        input,
        operationContextFromCredential(credential, 'mcp')
      );
      return toolResult(
        result.ok
          ? success({
              page: result.page,
              surface: result.surface,
              content: result.content
            })
          : failure(
              result.status,
              result.message,
              undefined,
              resultCode(result)
            )
      );
    }
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'editable-surface.translation-status',
    {
      description:
        'Read schema-derived translation units for one structured surface, including per-field status and review counts.',
      inputSchema: getEditableSurfaceInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async (input) => {
      const result = await invoke(
        'editable-surface.translation-status',
        input,
        operationContextFromCredential(credential, 'mcp')
      );
      return toolResult(
        result.ok
          ? success({
              page: result.page,
              surface: result.surface,
              translation: result.translation
            })
          : failure(
              result.status,
              result.message,
              undefined,
              resultCode(result)
            )
      );
    }
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'editable-surface.validate',
    {
      description:
        'Validate one proposed structured surface through the same page, media, translation, and publication checks used by the UI. Nothing is saved.',
      inputSchema: validateEditableSurfaceInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async (input) => {
      const result = await invoke(
        'editable-surface.validate',
        input,
        operationContextFromCredential(credential, 'mcp')
      );
      return toolResult(
        result.ok
          ? success({
              surfaceId: result.surfaceId,
              validation: result.validation
            })
          : failure(
              result.status,
              result.message,
              'details' in result ? result.details : undefined,
              resultCode(result)
            )
      );
    }
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'editable-surface.update',
    {
      description:
        'Update one validated surface as a page draft with optimistic locking. The implementation-owned layout is not replaced and publishing is never implicit.',
      inputSchema: updateEditableSurfaceInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: updateAnnotations
    },
    async (args) =>
      idempotentTool(
        credential,
        operationToolName('editable-surface.update'),
        args,
        async () => {
          const result = await invoke(
            'editable-surface.update',
            args,
            operationContextFromCredential(
              credential,
              'mcp',
              args.idempotencyKey
            )
          );
          const body = 'body' in result ? result.body : result;
          return {
            status: result.status,
            body: result.ok
              ? success(body)
              : failure(
                  result.status,
                  messageFrom(
                    body,
                    'The editable surface could not be updated.'
                  ),
                  body,
                  resultCode(body) ?? resultCode(result)
                )
          };
        }
      )
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'page.preview-seo',
    {
      description:
        'Resolve a selected draft or current publication through the same title, description, canonical, hreflang, robots, social-card, image-fallback, and structured-data projection used by the public page.',
      inputSchema: previewSeoInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async ({ id, source }) => {
      const result = await invoke(
        'page.preview-seo',
        { pageId: id, source },
        operationContextFromCredential(credential, 'mcp')
      );
      return toolResult(
        result.ok
          ? success(result.preview)
          : failure(
              result.status,
              result.message,
              undefined,
              resultCode(result)
            )
      );
    }
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'page.create',
    {
      description:
        'Create a new source page as a draft in the configured primary locale. Publishing is never implicit.',
      inputSchema: createSourcePageInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: additiveAnnotations
    },
    async (input) =>
      idempotentTool(
        credential,
        operationToolName('page.create'),
        input,
        async () => {
          const result = await invoke(
            'page.create',
            { input },
            operationContextFromCredential(
              credential,
              'mcp',
              input.idempotencyKey
            )
          );
          return {
            status: result.status,
            body: result.ok
              ? success(
                  result.removedMarkup
                    ? { ...result.page, removedMarkup: result.removedMarkup }
                    : result.page
                )
              : failure(
                  result.status,
                  result.message,
                  'details' in result ? result.details : undefined,
                  'code' in result
                    ? result.code
                    : 'details' in result &&
                        typeof result.details?.code === 'string'
                      ? result.details.code
                      : undefined
                )
          };
        }
      )
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'page.update',
    {
      description:
        'Update a draft using optimistic locking. Read and validate first; publishing is never implicit. Blocks sent back unchanged keep their layout. A save that would take apart a block already on the page is refused and lists the markup; any other markup removed is listed in removedMarkup.',
      inputSchema: updatePageInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: updateAnnotations
    },
    async (args) => {
      const { id, ...input } = args;
      return idempotentTool(
        credential,
        operationToolName('page.update'),
        args,
        async () => {
          const result = await invoke(
            'page.update',
            {
              pageId: id,
              input,
              lockVersion: input.lockVersion
            },
            operationContextFromCredential(
              credential,
              'mcp',
              args.idempotencyKey
            )
          );
          return {
            status: result.status,
            body: result.ok
              ? success(result.body)
              : failure(
                  result.status,
                  messageFrom(result.body, 'The page could not be updated.'),
                  result.body,
                  resultCode(result.body)
                )
          };
        }
      );
    }
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'page.update-pair',
    {
      description:
        'Update a linked source and translation draft atomically. Each draft carries its own lockVersion; publishing is never implicit.',
      inputSchema: updatePagePairInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: updateAnnotations
    },
    async (args) =>
      idempotentTool(
        credential,
        operationToolName('page.update-pair'),
        args,
        async () => {
          const result = await invoke(
            'page.update-pair',
            pagePairOperationInput({
              pageGroupId: args.pageGroupId,
              source: args.source,
              target: args.target,
              intent: 'save',
              reviewDecision: args.reviewDecision,
              acknowledgeRemovedMarkup: args.acknowledgeRemovedMarkup
            }),
            operationContextFromCredential(
              credential,
              'mcp',
              args.idempotencyKey
            )
          );
          return {
            status: result.status,
            body: result.ok
              ? success(result.body)
              : failure(
                  result.status,
                  messageFrom(
                    result.body,
                    'The page pair could not be updated.'
                  ),
                  result.body,
                  resultCode(result.body)
                )
          };
        }
      )
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'page.restore-revision',
    {
      description:
        'Restore a reviewed revision into the current draft using optimistic locking. The live page is not changed.',
      inputSchema: restorePageRevisionInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: updateAnnotations
    },
    async (args) =>
      idempotentTool(
        credential,
        operationToolName('page.restore-revision'),
        args,
        async () => {
          const result = await invoke(
            'page.restore-revision',
            {
              pageId: args.pageId,
              revisionId: args.revisionId,
              lockVersion: args.lockVersion
            },
            operationContextFromCredential(
              credential,
              'mcp',
              args.idempotencyKey
            )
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

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'page.revert-to-published',
    {
      description:
        'Revert the current draft to the published page using optimistic locking. The live page is not changed. removedMarkup lists what could not come back, if anything.',
      inputSchema: pageLockInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: updateAnnotations
    },
    async (args) =>
      idempotentTool(
        credential,
        operationToolName('page.revert-to-published'),
        args,
        async () => {
          const result = await invoke(
            'page.revert-to-published',
            {
              pageId: args.pageId,
              lockVersion: args.lockVersion
            },
            operationContextFromCredential(
              credential,
              'mcp',
              args.idempotencyKey
            )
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

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'page.translate',
    {
      description:
        'Clone a primary source page into a linked translation draft while preserving block relationships.',
      inputSchema: createTranslationInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: additiveAnnotations
    },
    async (args) => {
      const { sourcePageId, ...input } = args;
      return idempotentTool(
        credential,
        operationToolName('page.translate'),
        args,
        async () => {
          const result = await invoke(
            'page.translate',
            {
              pageId: sourcePageId,
              input
            },
            operationContextFromCredential(
              credential,
              'mcp',
              args.idempotencyKey
            )
          );
          return {
            status: result.status,
            body: result.ok
              ? success(result.page)
              : failure(
                  result.status,
                  result.message,
                  undefined,
                  resultCode(result)
                )
          };
        }
      );
    }
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'page.publish',
    {
      description:
        'Publish a validated draft at its current lockVersion. Use only after explicit user approval.',
      inputSchema: publishPageInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: publishAnnotations
    },
    async (args) => {
      const { id, ...input } = args;
      return idempotentTool(
        credential,
        operationToolName('page.publish'),
        args,
        async () => {
          const result = await invoke(
            'page.publish',
            {
              pageId: id,
              input,
              lockVersion: input.lockVersion
            },
            operationContextFromCredential(
              credential,
              'mcp',
              args.idempotencyKey
            )
          );
          return {
            status: result.status,
            body: result.ok
              ? success(result.body)
              : failure(
                  result.status,
                  messageFrom(result.body, 'The page could not be published.'),
                  result.body,
                  resultCode(result.body)
                )
          };
        }
      );
    }
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'page.publish-pair',
    {
      description:
        'Publish the source page, the translation, or both pages in a linked pair at their current lockVersions. Use only after explicit user approval.',
      inputSchema: publishPagePairInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: publishAnnotations
    },
    async (args) =>
      idempotentTool(
        credential,
        operationToolName('page.publish-pair'),
        args,
        async () => {
          const result = await invoke(
            'page.publish-pair',
            pagePairOperationInput({
              pageGroupId: args.pageGroupId,
              source: args.source,
              target: args.target,
              intent: args.intent,
              reviewDecision: args.reviewDecision,
              acknowledgeRemovedMarkup: args.acknowledgeRemovedMarkup
            }),
            operationContextFromCredential(
              credential,
              'mcp',
              args.idempotencyKey
            )
          );
          return {
            status: result.status,
            body: result.ok
              ? success(result.body)
              : failure(
                  result.status,
                  messageFrom(
                    result.body,
                    'The page pair could not be published.'
                  ),
                  result.body,
                  resultCode(result.body)
                )
          };
        }
      )
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'page.unpublish',
    {
      description:
        'Remove one localized page from the public site and preserve its content as a draft after explicit approval.',
      inputSchema: pageLockInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: publishAnnotations
    },
    async (args) =>
      idempotentTool(
        credential,
        operationToolName('page.unpublish'),
        args,
        async () => {
          const result = await invoke(
            'page.unpublish',
            {
              pageId: args.pageId,
              lockVersion: args.lockVersion
            },
            operationContextFromCredential(
              credential,
              'mcp',
              args.idempotencyKey
            )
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

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'page.change-slug',
    {
      description:
        'Move one localized page to a new address after explicit approval. A live page keeps working at the old address through a permanent redirect; redirects and navigation links to the old address follow it. Other languages keep their addresses. The home page cannot move.',
      inputSchema: changePageSlugInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: publishAnnotations
    },
    async (args) =>
      idempotentTool(
        credential,
        operationToolName('page.change-slug'),
        args,
        async () => {
          const result = await invoke(
            'page.change-slug',
            {
              pageId: args.pageId,
              slug: args.slug,
              lockVersion: args.lockVersion
            },
            operationContextFromCredential(
              credential,
              'mcp',
              args.idempotencyKey
            )
          );
          return {
            status: result.status,
            body: result.ok
              ? success(result.data)
              : failure(
                  result.status,
                  result.message,
                  result.details,
                  'code' in result ? result.code : undefined
                )
          };
        }
      )
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'page.schedule',
    {
      description:
        'After explicit approval, schedule the saved draft of one localized page for publication at publishAt (ISO 8601 with offset, at least one minute and at most two years ahead). The draft is validated now and published as it is now; later edits are not included unless it is scheduled again. Pass scheduleVersion as get_page reports it; a schedule changed since is refused with page.schedule_changed_elsewhere. Publishing or unpublishing the page by hand cancels the schedule.',
      inputSchema: schedulePageInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: publishAnnotations
    },
    async (args) =>
      idempotentTool(
        credential,
        operationToolName('page.schedule'),
        args,
        async () => {
          const result = await invoke(
            'page.schedule',
            {
              pageId: args.pageId,
              publishAt: args.publishAt,
              lockVersion: args.lockVersion,
              scheduleVersion: args.scheduleVersion,
              ...(args.reviewDecision
                ? { reviewDecision: args.reviewDecision }
                : {})
            },
            operationContextFromCredential(
              credential,
              'mcp',
              args.idempotencyKey
            )
          );
          return {
            status: result.status,
            body: result.ok
              ? success(result.data)
              : failure(
                  result.status,
                  result.message,
                  result.details,
                  'code' in result ? result.code : undefined
                )
          };
        }
      )
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'page.cancel-schedule',
    {
      description:
        'Cancel the pending scheduled publication of one localized page after explicit approval. Pass scheduleVersion as get_page reports it; a schedule changed since is refused with page.schedule_changed_elsewhere. The draft and any live publication stay as they are.',
      inputSchema: cancelPageScheduleInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: publishAnnotations
    },
    async (args) =>
      idempotentTool(
        credential,
        operationToolName('page.cancel-schedule'),
        args,
        async () => {
          const result = await invoke(
            'page.cancel-schedule',
            {
              pageId: args.pageId,
              lockVersion: args.lockVersion,
              scheduleVersion: args.scheduleVersion
            },
            operationContextFromCredential(
              credential,
              'mcp',
              args.idempotencyKey
            )
          );
          return {
            status: result.status,
            body: result.ok
              ? success(result.data)
              : failure(
                  result.status,
                  result.message,
                  result.details,
                  'code' in result ? result.code : undefined
                )
          };
        }
      )
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'page.delete-draft',
    {
      description:
        'Permanently delete an unpublished custom page draft after explicit confirmation. Seeded pages, kinds editors cannot create and sources with translations are protected.',
      inputSchema: deletePageDraftInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: publishAnnotations
    },
    async (args) =>
      idempotentTool(
        credential,
        operationToolName('page.delete-draft'),
        args,
        async () => {
          const result = await invoke(
            'page.delete-draft',
            {
              pageId: args.pageId,
              lockVersion: args.lockVersion
            },
            operationContextFromCredential(
              credential,
              'mcp',
              args.idempotencyKey,
              { operatorAttested: true }
            )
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

  if (mcpOperationAvailable(credential, 'page.read', registry)) {
    const resourceName = (resource: string) =>
      agentResourceName(siteDefinition.agent, resource);
    const resourceUri = (path: string) =>
      agentResourceUri(siteDefinition.agent, path);
    server.registerResource(
      resourceName('page'),
      new ResourceTemplate(resourceUri('pages/{id}'), { list: undefined }),
      {
        title: `${siteDefinition.name} page`,
        mimeType: 'application/json',
        description: 'A localized page addressed by its stable page ID.'
      },
      async (uri, variables) => {
        const result = await invoke(
          'page.read',
          { pageId: String(variables.id) },
          operationContextFromCredential(credential, 'mcp')
        );
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: 'application/json',
              text: JSON.stringify(
                result.ok ? result.page : { error: result.message },
                null,
                2
              )
            }
          ]
        };
      }
    );
  }
}
