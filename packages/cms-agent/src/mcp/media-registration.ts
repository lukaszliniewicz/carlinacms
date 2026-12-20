import type { McpServer } from '@modelcontextprotocol/server';
import {
  agentToolName,
  type SiteDefinition
} from '@carlinacms/core/site-definition';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import {
  deleteMediaInputSchema,
  getMediaInputSchema,
  importOpenverseInputSchema,
  listMediaInputSchema,
  searchOpenverseInputSchema,
  updateMediaInputSchema,
  uploadMediaInputSchema
} from '@carlinacms/sveltekit/server/api/contracts';
import {
  operationContextFromCredential,
  type MediaOperationContract,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';
import { toolEnvelopeSchema } from '@carlinacms/agent/mcp/tool-result';
import {
  additiveAnnotations,
  externalAdditiveAnnotations,
  externalReadableAnnotations,
  failure,
  idempotentTool,
  publishAnnotations,
  readableAnnotations,
  resultCode,
  success,
  toolResult,
  updateAnnotations
} from './runtime';
import {
  mcpOperationToolName,
  registerMcpOperation
} from './operation-registration';

type Invoke = <TId extends keyof MediaOperationContract>(
  id: TId,
  input: MediaOperationContract[TId]['input'],
  idempotencyKey?: string,
  options?: { readonly operatorAttested?: boolean }
) => Promise<MediaOperationContract[TId]['result']>;

function createInvoke(
  credential: ApiCredential,
  registry: ServerOperationRegistry
): Invoke {
  return <TId extends keyof MediaOperationContract>(
    id: TId,
    input: MediaOperationContract[TId]['input'],
    idempotencyKey?: string,
    options: { readonly operatorAttested?: boolean } = {}
  ) =>
    registry.invoke<MediaOperationContract[TId]['result']>(
      id,
      input,
      operationContextFromCredential(credential, 'mcp', idempotencyKey, options)
    );
}

/**
 * The media tools keep the names and input shapes agents already use. Each one
 * invokes the registry operation; the registry enforces the role and scope.
 */
export function registerMediaMcpOperations(
  server: McpServer,
  credential: ApiCredential,
  siteDefinition: SiteDefinition,
  registry: ServerOperationRegistry
) {
  const invoke = createInvoke(credential, registry);
  const toolName = (id: keyof MediaOperationContract) =>
    mcpOperationToolName(siteDefinition, id, registry);

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'media.list',
    {
      title: 'List media',
      description:
        'List media assets and generated variants using cursor pagination. Optionally search original filenames with query and filter by mimeTypes, as the media picker does.',
      inputSchema: listMediaInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async (input) => {
      const result = await invoke('media.list', input);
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

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'media.read',
    {
      title: 'Get media asset',
      description:
        'Read one asset with localized alternative text, generated variants, recorded usages, and lockVersion.',
      inputSchema: getMediaInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async ({ id }) => {
      const result = await invoke('media.read', { id });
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
    'media.openverse.search',
    {
      title: 'Search openly licensed images',
      description:
        'Search Openverse for non-mature images and return creator, licence, attribution, source, dimensions, and preview metadata. This reads an external service but does not change the media library.',
      inputSchema: searchOpenverseInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: externalReadableAnnotations
    },
    async ({ query, page }) => {
      const result = await invoke('media.openverse.search', { query, page });
      return toolResult(
        result.ok
          ? success(result.data)
          : failure(
              result.status,
              result.message,
              undefined,
              typeof result.code === 'string' ? result.code : undefined
            )
      );
    }
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'media.openverse.import',
    {
      title: 'Import an Openverse image',
      description: `Import a user-selected Openverse result into the private media library with its source and attribution. Search first, preserve the licence context, then add localized alt text with ${agentToolName(siteDefinition.agent, 'update_media')} before using the asset.`,
      inputSchema: importOpenverseInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: externalAdditiveAnnotations
    },
    async (args) =>
      idempotentTool(
        credential,
        toolName('media.openverse.import'),
        args,
        async () => {
          const result = await invoke(
            'media.openverse.import',
            { id: args.id },
            args.idempotencyKey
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
    'media.upload',
    {
      title: 'Upload media',
      description:
        'Upload a Base64-encoded raster image, browser-compatible MP4/WebM video, WebVTT captions, or PDF to the shared media library, up to 20 MiB decoded. Administrator credentials may also upload sanitized SVG branding.',
      inputSchema: uploadMediaInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: additiveAnnotations
    },
    async (input) =>
      idempotentTool(credential, toolName('media.upload'), input, async () => {
        const result = await invoke(
          'media.upload',
          {
            filename: input.filename,
            mimeType: input.mimeType,
            dataBase64: input.dataBase64
          },
          input.idempotencyKey
        );
        return {
          status: result.status,
          body: result.ok
            ? success(result.data)
            : failure(
                result.status,
                typeof result.message === 'string' ? result.message : '',
                undefined,
                undefined
              )
        };
      })
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'media.update',
    {
      title: 'Update media metadata',
      description:
        'Update alt text, credit, credit review state, and focal point for a media asset.',
      inputSchema: updateMediaInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: updateAnnotations
    },
    async (args) => {
      const { id, idempotencyKey, ...input } = args;
      return idempotentTool(
        credential,
        toolName('media.update'),
        args,
        async () => {
          const result = await invoke(
            'media.update',
            { id, input },
            idempotencyKey
          );
          return {
            status: result.status,
            body: result.ok
              ? success(result.asset)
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
    'media.delete',
    {
      title: 'Delete unused media',
      description:
        'Permanently delete an unused media asset and its generated files after explicit operator confirmation. Referenced assets are protected.',
      inputSchema: deleteMediaInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: publishAnnotations
    },
    async (args) =>
      idempotentTool(credential, toolName('media.delete'), args, async () => {
        const result = await invoke(
          'media.delete',
          { id: args.id, lockVersion: args.lockVersion },
          args.idempotencyKey,
          { operatorAttested: true }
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
