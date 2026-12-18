import type { McpServer } from '@modelcontextprotocol/server';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import {
  mcpOperationToolName,
  registerMcpOperation
} from '@carlinacms/agent/mcp/core-operation-registration';
import {
  failure,
  idempotentTool,
  publishAnnotations,
  readableAnnotations,
  resultCode,
  success,
  toolResult,
  updateAnnotations,
  additiveAnnotations
} from '@carlinacms/agent/mcp/runtime';
import {
  operationContextFromCredential,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';
import type { NewsOperationContract } from './operations';
import {
  archiveArticleInputSchema,
  articlePageLockInputSchema,
  cancelArticleScheduleInputSchema,
  createArticleInputSchema,
  listArticlesInputSchema,
  listNewsAuthorsInputSchema,
  saveNewsAuthorProfileInputSchema,
  scheduleArticleInputSchema,
  updateNewsConfigurationInputSchema,
  updateArticleMetadataInputSchema
} from './contracts';
import { toolEnvelopeSchema } from '@carlinacms/sveltekit/server/api/contracts';

export type NewsMcpRegistrationPhase =
  'read' | 'write' | 'publish' | 'configuration';

export function registerNewsMcpOperations(
  server: McpServer,
  credential: ApiCredential,
  siteDefinition: SiteDefinition,
  registry: ServerOperationRegistry,
  phase: NewsMcpRegistrationPhase
) {
  const invoke = <TId extends keyof NewsOperationContract>(
    id: TId,
    input: NewsOperationContract[TId]['input'],
    idempotencyKey?: string
  ) =>
    registry.invoke<NewsOperationContract[TId]['result']>(
      id,
      input,
      operationContextFromCredential(credential, 'mcp', idempotencyKey)
    );
  const toolName = (id: keyof NewsOperationContract) =>
    mcpOperationToolName(siteDefinition, id, registry);

  if (phase === 'read') {
    registerMcpOperation(
      server,
      credential,
      siteDefinition,
      registry,
      'news.article.list',
      {
        description:
          'List localized article drafts, shared author/featured/archive metadata, publication state, and schedules.',
        inputSchema: listArticlesInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: readableAnnotations
      },
      async () => {
        const result = await invoke('news.article.list', {});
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
      'news.author.list',
      {
        description:
          'List localized News author profiles. Auth user identifiers are not returned.',
        inputSchema: listNewsAuthorsInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: readableAnnotations
      },
      async (args) => {
        const result = await invoke('news.author.list', {
          locale: args.locale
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
  }

  if (phase === 'write') {
    registerMcpOperation(
      server,
      credential,
      siteDefinition,
      registry,
      'news.article.create',
      {
        description:
          'Create a primary-language news article draft. Use normal page and translation tools to edit and translate its content.',
        inputSchema: createArticleInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: additiveAnnotations
      },
      async (args) =>
        idempotentTool(
          credential,
          toolName('news.article.create'),
          args,
          async () => {
            const result = await invoke(
              'news.article.create',
              { input: args },
              args.idempotencyKey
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
      'news.author.save',
      {
        description:
          'Create or update a localized author profile owned by the current user. Administrators may update another profile by ID.',
        inputSchema: saveNewsAuthorProfileInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: updateAnnotations
      },
      async (args) =>
        idempotentTool(
          credential,
          toolName('news.author.save'),
          args,
          async () => {
            const result = await invoke(
              'news.author.save',
              {
                input: args
              },
              args.idempotencyKey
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
      'news.article.update-metadata',
      {
        description:
          'Update shared author and featured status for every language version of an article using optimistic locking.',
        inputSchema: updateArticleMetadataInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: updateAnnotations
      },
      async (args) =>
        idempotentTool(
          credential,
          toolName('news.article.update-metadata'),
          args,
          async () => {
            const result = await invoke(
              'news.article.update-metadata',
              {
                pageGroupId: args.pageGroupId,
                input: args,
                lockVersion: args.lockVersion
              },
              args.idempotencyKey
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
  }

  if (phase === 'publish') {
    registerMcpOperation(
      server,
      credential,
      siteDefinition,
      registry,
      'news.article.archive',
      {
        description:
          'Archive an article group or restore it to the news archive using its shared metadata lockVersion.',
        inputSchema: archiveArticleInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: publishAnnotations
      },
      async (args) =>
        idempotentTool(
          credential,
          toolName('news.article.archive'),
          args,
          async () => {
            const result = await invoke(
              'news.article.archive',
              {
                pageGroupId: args.pageGroupId,
                input: args,
                lockVersion: args.lockVersion
              },
              args.idempotencyKey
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
      'news.article.unpublish',
      {
        description:
          'Remove one localized article from the public site and return it to draft after explicit approval.',
        inputSchema: articlePageLockInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: publishAnnotations
      },
      async (args) =>
        idempotentTool(
          credential,
          toolName('news.article.unpublish'),
          args,
          async () => {
            const result = await invoke(
              'news.article.unpublish',
              {
                pageId: args.pageId,
                lockVersion: args.lockVersion
              },
              args.idempotencyKey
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
      'news.article.schedule',
      {
        description:
          'Validate and schedule an immutable localized article snapshot for a future RFC 3339 time. Pass scheduleVersion as the article list reports it; a schedule changed since is refused with page.schedule_changed_elsewhere.',
        inputSchema: scheduleArticleInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: publishAnnotations
      },
      async (args) =>
        idempotentTool(
          credential,
          toolName('news.article.schedule'),
          args,
          async () => {
            const result = await invoke(
              'news.article.schedule',
              {
                pageId: args.pageId,
                input: args,
                lockVersion: args.lockVersion
              },
              args.idempotencyKey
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
      'news.article.cancel-schedule',
      {
        description:
          'Cancel a pending article publication using the current page lockVersion. Pass scheduleVersion as the article list reports it; a schedule changed since is refused with page.schedule_changed_elsewhere.',
        inputSchema: cancelArticleScheduleInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: publishAnnotations
      },
      async (args) =>
        idempotentTool(
          credential,
          toolName('news.article.cancel-schedule'),
          args,
          async () => {
            const result = await invoke(
              'news.article.cancel-schedule',
              {
                pageId: args.pageId,
                lockVersion: args.lockVersion,
                scheduleVersion: args.scheduleVersion
              },
              args.idempotencyKey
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
  }

  if (phase === 'configuration') {
    registerMcpOperation(
      server,
      credential,
      siteDefinition,
      registry,
      'news.configuration.update',
      {
        description:
          'Compatibility tool for enabling or disabling the public news module and setting its URL slug.',
        inputSchema: updateNewsConfigurationInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: publishAnnotations
      },
      async (args) =>
        idempotentTool(
          credential,
          toolName('news.configuration.update'),
          args,
          async () => {
            const result = await invoke(
              'news.configuration.update',
              {
                input: args,
                lockVersion: args.lockVersion
              },
              args.idempotencyKey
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
  }
}
