import type { McpServer } from '@modelcontextprotocol/server';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import {
  mcpOperationToolName,
  registerMcpOperation
} from '@carlinacms/agent/mcp/core-operation-registration';
import {
  additiveAnnotations,
  failure,
  resultCode,
  idempotentTool,
  publishAnnotations,
  readableAnnotations,
  success,
  toolResult,
  updateAnnotations
} from '@carlinacms/agent/mcp/runtime';
import {
  operationContextFromCredential,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';
import { toolEnvelopeSchema } from '@carlinacms/sveltekit/server/api/contracts';
import type { PeopleOperationContract } from './operations';
import {
  createPersonInputSchema,
  createPersonTranslationInputSchema,
  deletePersonInputSchema,
  getPersonInputSchema,
  listPeopleInputSchema,
  publishPersonInputSchema,
  reorderPeopleInputSchema,
  updatePersonInputSchema
} from './contracts';

export type PeopleMcpRegistrationPhase =
  'read' | 'write' | 'translation' | 'publish';

export function registerPeopleMcpOperations(
  server: McpServer,
  credential: ApiCredential,
  siteDefinition: SiteDefinition,
  registry: ServerOperationRegistry,
  phase: PeopleMcpRegistrationPhase
) {
  const invoke = <TId extends keyof PeopleOperationContract>(
    id: TId,
    input: PeopleOperationContract[TId]['input'],
    idempotencyKey?: string
  ) =>
    registry.invoke<PeopleOperationContract[TId]['result']>(
      id,
      input,
      operationContextFromCredential(credential, 'mcp', idempotencyKey, {
        // registerMcpOperation refused the call unless it was attested.
        operatorAttested:
          registry.get(id)?.definition.policy.attestation === 'operator'
      })
    );
  const toolName = (id: keyof PeopleOperationContract) =>
    mcpOperationToolName(siteDefinition, id, registry);

  if (phase === 'read') {
    registerMcpOperation(
      server,
      credential,
      siteDefinition,
      registry,
      'people.list',
      {
        description:
          'List the people in the Team directory, optionally for one language, including draft state and lockVersion.',
        inputSchema: listPeopleInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: readableAnnotations
      },
      async ({ locale }) => {
        const result = await invoke('people.list', { locale });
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
      'people.read',
      {
        description:
          'Read one localized team member before editing or publishing it.',
        inputSchema: getPersonInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: readableAnnotations
      },
      async ({ id }) => {
        const result = await invoke('people.read', { id });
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
      'people.create',
      {
        description:
          'Add a person to the Team directory in the primary language as a draft. Publish separately after review.',
        inputSchema: createPersonInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: additiveAnnotations
      },
      async (args) =>
        idempotentTool(
          credential,
          toolName('people.create'),
          args,
          async () => {
            const { idempotencyKey, ...input } = args;
            const result = await invoke(
              'people.create',
              { input },
              idempotencyKey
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
      'people.update',
      {
        description:
          'Update a localized team biography, summary, portrait, alternative text, or homepage image treatment using optimistic locking.',
        inputSchema: updatePersonInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: updateAnnotations
      },
      async (args) =>
        idempotentTool(
          credential,
          toolName('people.update'),
          args,
          async () => {
            const { id, idempotencyKey, ...input } = args;
            const result = await invoke(
              'people.update',
              { id, input },
              idempotencyKey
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
      'people.reorder',
      {
        description:
          'Set the complete display order for one language. Read the list first and send every member with its lockVersion.',
        inputSchema: reorderPeopleInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: updateAnnotations
      },
      async (args) =>
        idempotentTool(
          credential,
          toolName('people.reorder'),
          args,
          async () => {
            const result = await invoke(
              'people.reorder',
              { locale: args.locale, items: args.items },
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

  if (phase === 'translation') {
    registerMcpOperation(
      server,
      credential,
      siteDefinition,
      registry,
      'people.translate',
      {
        description:
          'Create a linked localized team draft from a primary-language person. Read the source first and send its lockVersion.',
        inputSchema: createPersonTranslationInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: additiveAnnotations
      },
      async (args) =>
        idempotentTool(
          credential,
          toolName('people.translate'),
          args,
          async () => {
            const result = await invoke(
              'people.translate',
              {
                sourceId: args.sourceMemberId,
                input: {
                  locale: args.locale,
                  sourceLockVersion: args.sourceLockVersion
                }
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
      'people.publish',
      {
        description:
          'Publish the current localized team-member draft after explicit approval.',
        inputSchema: publishPersonInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: publishAnnotations
      },
      async (args) =>
        idempotentTool(
          credential,
          toolName('people.publish'),
          args,
          async () => {
            const result = await invoke(
              'people.publish',
              {
                id: args.id,
                input: {
                  lockVersion: args.lockVersion,
                  reviewDecision: args.reviewDecision
                }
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
      'people.remove',
      {
        description:
          'Permanently remove one localized team record after explicit confirmation. Primary records with translations cannot be removed first.',
        inputSchema: deletePersonInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: publishAnnotations
      },
      async (args) =>
        idempotentTool(
          credential,
          toolName('people.remove'),
          args,
          async () => {
            const result = await invoke(
              'people.remove',
              { id: args.id, lockVersion: args.lockVersion },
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
