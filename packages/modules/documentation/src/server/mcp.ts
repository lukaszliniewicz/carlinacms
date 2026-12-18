import type { McpServer } from '@modelcontextprotocol/server';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import { toolEnvelopeSchema } from '@carlinacms/sveltekit/server/api/contracts';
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
import {
  createDocumentationInputSchema,
  listDocumentationInputSchema,
  readDocumentationInputSchema,
  searchDocumentationInputSchema,
  updateDocumentationConfigurationInputSchema,
  updateDocumentationMetadataInputSchema
} from './contracts';
import type { DocumentationOperationContract } from './operations';

export type DocumentationMcpRegistrationPhase =
  'read' | 'write' | 'configuration';

export const documentationAgentGuidance = [
  'Documentation uses core page drafts, revisions, validation, translations, and publication; do not bypass those operations.',
  'Read the documentation tree before creating or moving a page so parent IDs, localized paths, and lock versions remain current.',
  'For screenshots or other media, call the general upload_media tool, update accurate localized alternative text and focal position, then reference the returned /media/{id} asset in the page.',
  'For video, also upload a localized WebVTT file with the general upload_media tool and attach it as the captions track before validation.',
  'For a Mermaid diagram, add the registered mermaid page block with editable source, a localized accessible title and description, an optional caption, and a stable block ID. Do not persist generated SVG or configuration directives.',
  'Keep one H1 in page metadata and use H2 followed by H3 in the body so the public table of contents remains accessible.',
  'Create translations with the core translation tool and review them side by side; hierarchy is shared but titles, slugs, bodies, and publication states are localized.',
  'Validate the documentation draft and its media before saving, and publish only after explicit user approval.'
] as const;

export function registerDocumentationMcpOperations(
  server: McpServer,
  credential: ApiCredential,
  siteDefinition: SiteDefinition,
  registry: ServerOperationRegistry,
  phase: DocumentationMcpRegistrationPhase
) {
  const invoke = <TId extends keyof DocumentationOperationContract>(
    id: TId,
    input: DocumentationOperationContract[TId]['input'],
    idempotencyKey?: string
  ) =>
    registry.invoke<DocumentationOperationContract[TId]['result']>(
      id,
      input,
      operationContextFromCredential(credential, 'mcp', idempotencyKey)
    );
  const toolName = (id: keyof DocumentationOperationContract) =>
    mcpOperationToolName(siteDefinition, id, registry);

  if (phase === 'read') {
    registerMcpOperation(
      server,
      credential,
      siteDefinition,
      registry,
      'documentation.page.list',
      {
        description:
          'List the shared documentation hierarchy, localized draft/publication state, metadata, paths, and translation coverage.',
        inputSchema: listDocumentationInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: readableAnnotations
      },
      async (args) => {
        const result = await invoke('documentation.page.list', {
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

    registerMcpOperation(
      server,
      credential,
      siteDefinition,
      registry,
      'documentation.page.read',
      {
        description:
          'Read one localized documentation page with its body, hierarchy metadata, breadcrumbs, H2/H3 outline, neighbors, and translation variants.',
        inputSchema: readDocumentationInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: readableAnnotations
      },
      async (args) => {
        const result = await invoke('documentation.page.read', {
          pageGroupId: args.pageGroupId,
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

    registerMcpOperation(
      server,
      credential,
      siteDefinition,
      registry,
      'documentation.search',
      {
        description:
          'Search the currently published documentation in one locale. Draft text is deliberately excluded.',
        inputSchema: searchDocumentationInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: readableAnnotations
      },
      async (args) => {
        const result = await invoke('documentation.search', {
          locale: args.locale,
          query: args.query,
          limit: args.limit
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
      'documentation.page.create',
      {
        description:
          'Create a primary-language documentation draft. Upload media first when needed, then use core page and translation tools to author, validate, translate, and publish it.',
        inputSchema: createDocumentationInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: additiveAnnotations
      },
      async (args) =>
        idempotentTool(
          credential,
          toolName('documentation.page.create'),
          args,
          async () => {
            const result = await invoke(
              'documentation.page.create',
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
      'documentation.page.update-metadata',
      {
        description:
          'Move, order, classify, or hide a documentation node with the latest shared hierarchy lockVersion. This does not edit or publish localized page content.',
        inputSchema: updateDocumentationMetadataInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: updateAnnotations
      },
      async (args) =>
        idempotentTool(
          credential,
          toolName('documentation.page.update-metadata'),
          args,
          async () => {
            const result = await invoke(
              'documentation.page.update-metadata',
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

  if (phase === 'configuration') {
    registerMcpOperation(
      server,
      credential,
      siteDefinition,
      registry,
      'documentation.configuration.update',
      {
        description:
          'Enable or disable the public Documentation module and set its route section with the current configuration lockVersion.',
        inputSchema: updateDocumentationConfigurationInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: publishAnnotations
      },
      async (args) =>
        idempotentTool(
          credential,
          toolName('documentation.configuration.update'),
          args,
          async () => {
            const result = await invoke(
              'documentation.configuration.update',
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
