import type { McpServer } from '@modelcontextprotocol/server';
import type { z } from 'zod';
import {
  collectionOperationIds,
  type CollectionOperationId
} from '@carlinacms/core/collection-operations';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import {
  mcpOperationToolName,
  registerMcpOperation
} from '../mcp/operation-registration';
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
} from '../mcp/runtime';
import { toolEnvelopeSchema } from '../mcp/tool-result';
import {
  operationContextFromCredential,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';
import type { LocalizedRecordResult } from '@carlinacms/sveltekit/server/records/types';
import {
  createCollectionRecordInputSchema,
  createCollectionTranslationInputSchema,
  getCollectionRecordInputSchema,
  listCollectionRecordsInputSchema,
  listCollectionsInputSchema,
  publishCollectionRecordInputSchema,
  removeCollectionRecordInputSchema,
  reorderCollectionRecordsInputSchema,
  unpublishCollectionRecordInputSchema,
  updateCollectionRecordInputSchema
} from '@carlinacms/sveltekit/server/collections/contracts';

type Args = Record<string, unknown>;

interface CollectionTool {
  readonly id: CollectionOperationId;
  readonly description: string;
  readonly inputSchema: z.ZodObject;
  readonly annotations: Record<string, boolean>;
  /** Commands run through the idempotency envelope; queries do not. */
  readonly command: boolean;
  /** Map the tool arguments to the operation input. */
  readonly input: (args: Args) => unknown;
}

const recordKey = (args: Args) => ({
  collection: args.collection,
  id: args.id
});

const contentInput = (args: Args) => {
  const input: Args = {};
  for (const [key, value] of Object.entries(args)) {
    if (
      key !== 'collection' &&
      key !== 'id' &&
      key !== 'idempotencyKey' &&
      key !== 'operatorAttested'
    )
      input[key] = value;
  }
  return input;
};

const tools = (listCollections: string): readonly CollectionTool[] => [
  {
    id: collectionOperationIds.catalogue,
    description:
      'List the collections this site declares (record types such as posts or FAQs) with their fields, title field, ordering, tags and detail route. Read this before writing records: values are keyed by field path and must match each field’s kind.',
    inputSchema: listCollectionsInputSchema,
    annotations: readableAnnotations,
    command: false,
    input: () => ({})
  },
  {
    id: collectionOperationIds.list,
    description: `List the records of one collection, optionally for one language, including drafts, slug, tags, translation state and lockVersion. Call ${listCollections} first for the collection ids.`,
    inputSchema: listCollectionRecordsInputSchema,
    annotations: readableAnnotations,
    command: false,
    input: (args) => ({ collection: args.collection, locale: args.locale })
  },
  {
    id: collectionOperationIds.read,
    description:
      'Read one collection record with its values and lockVersion before editing, translating or publishing it.',
    inputSchema: getCollectionRecordInputSchema,
    annotations: readableAnnotations,
    command: false,
    input: recordKey
  },
  {
    id: collectionOperationIds.create,
    description:
      'Create a collection record as a draft in the primary language. Send values keyed by field path; the title field is required. A routed collection derives the slug from the title unless you send one. Publish separately after review.',
    inputSchema: createCollectionRecordInputSchema,
    annotations: additiveAnnotations,
    command: true,
    input: (args) => ({
      collection: args.collection,
      input: contentInput(args)
    })
  },
  {
    id: collectionOperationIds.translate,
    description:
      'Create a linked translation draft of a primary-language record in another configured language. It starts as a copy marked for review; edit its values, then mark it reviewed.',
    inputSchema: createCollectionTranslationInputSchema,
    annotations: additiveAnnotations,
    command: true,
    input: (args) => ({
      ...recordKey(args),
      input: { locale: args.locale, sourceLockVersion: args.sourceLockVersion }
    })
  },
  {
    id: collectionOperationIds.update,
    description:
      'Update a collection record draft with optimistic locking. Values replace the fields you send and keep the others; send null to clear an optional field. Send markTranslationReviewed after reviewing a translation.',
    inputSchema: updateCollectionRecordInputSchema,
    annotations: updateAnnotations,
    command: true,
    input: (args) => ({ ...recordKey(args), input: contentInput(args) })
  },
  {
    id: collectionOperationIds.reorder,
    description:
      'Set the complete order of a manually ordered collection in one language. Read the list first and send every record with its lockVersion.',
    inputSchema: reorderCollectionRecordsInputSchema,
    annotations: updateAnnotations,
    command: true,
    input: (args) => ({
      collection: args.collection,
      locale: args.locale,
      items: args.items
    })
  },
  {
    id: collectionOperationIds.publish,
    description:
      'Publish a collection record after the user approves it, optionally saving changes in the same step. A routed record needs a slug. The translation-review policy applies.',
    inputSchema: publishCollectionRecordInputSchema,
    annotations: publishAnnotations,
    command: true,
    input: (args) => ({ ...recordKey(args), input: contentInput(args) })
  },
  {
    id: collectionOperationIds.unpublish,
    description:
      'Withdraw a published collection record after the user approves it. The draft stays and can be published again.',
    inputSchema: unpublishCollectionRecordInputSchema,
    annotations: publishAnnotations,
    command: true,
    input: (args) => ({ ...recordKey(args), lockVersion: args.lockVersion })
  },
  {
    id: collectionOperationIds.remove,
    description:
      'Permanently remove a collection record after the operator confirms it. Remove a record’s translations before the primary-language record.',
    inputSchema: removeCollectionRecordInputSchema,
    annotations: publishAnnotations,
    command: true,
    input: (args) => ({ ...recordKey(args), lockVersion: args.lockVersion })
  }
];

/**
 * Register the collection tools. A site that declares no collection gets
 * none; each tool is offered only to a credential that holds its role and
 * scopes, through `registerMcpOperation`.
 */
export function registerCollectionMcpOperations(
  server: McpServer,
  credential: ApiCredential,
  siteDefinition: SiteDefinition,
  registry: ServerOperationRegistry
) {
  if (!registry.cmsRegistry.collections.length) return;
  const toolName = (id: CollectionOperationId) =>
    mcpOperationToolName(siteDefinition, id, registry);
  const invoke = (
    id: CollectionOperationId,
    input: unknown,
    idempotencyKey?: string
  ) =>
    registry.invoke<LocalizedRecordResult<unknown>>(
      id,
      input,
      operationContextFromCredential(credential, 'mcp', idempotencyKey, {
        // registerMcpOperation refused the call unless it was attested.
        operatorAttested:
          registry.get(id)?.definition.policy.attestation === 'operator'
      })
    );
  const envelope = (result: LocalizedRecordResult<unknown>) =>
    result.ok
      ? success(result.data)
      : failure(
          result.status,
          result.message,
          result.details,
          resultCode(result)
        );

  for (const tool of tools(toolName(collectionOperationIds.catalogue))) {
    registerMcpOperation(
      server,
      credential,
      siteDefinition,
      registry,
      tool.id,
      {
        description: tool.description,
        inputSchema: tool.inputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: tool.annotations
      },
      async (args: Args) => {
        if (!tool.command)
          return toolResult(envelope(await invoke(tool.id, tool.input(args))));
        return idempotentTool(
          credential,
          toolName(tool.id),
          args as { idempotencyKey: string } & Args,
          async () => {
            const result = await invoke(
              tool.id,
              tool.input(args),
              String(args.idempotencyKey)
            );
            return { status: result.status, body: envelope(result) };
          }
        );
      }
    );
  }
}
