import type { McpServer } from '@modelcontextprotocol/server';
import {
  agentToolName,
  type SiteDefinition
} from '@carlinacms/core/site-definition';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import {
  createLocaleInputSchema,
  createNavigationInputSchema,
  createRedirectInputSchema,
  deleteNavigationInputSchema,
  deleteRedirectInputSchema,
  getLocaleMessagesInputSchema,
  listLocalesInputSchema,
  listNavigationInputSchema,
  listRedirectsInputSchema,
  reorderNavigationInputSchema,
  updateLocaleInputSchema,
  updateLocaleMessagesInputSchema,
  updateNavigationInputSchema,
  updateRedirectInputSchema
} from '@carlinacms/sveltekit/server/api/contracts';
import {
  operationContextFromCredential,
  type ServerOperationRegistry,
  type SiteOperationContract
} from '@carlinacms/sveltekit/server/operations';
import { toolEnvelopeSchema } from '@carlinacms/agent/mcp/tool-result';
import {
  failure,
  idempotentTool,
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

type Invoke = <TId extends keyof SiteOperationContract>(
  id: TId,
  input: SiteOperationContract[TId]['input'],
  idempotencyKey?: string
) => Promise<SiteOperationContract[TId]['result']>;

function createInvoke(
  credential: ApiCredential,
  registry: ServerOperationRegistry
): Invoke {
  return <TId extends keyof SiteOperationContract>(
    id: TId,
    input: SiteOperationContract[TId]['input'],
    idempotencyKey?: string
  ) =>
    registry.invoke<SiteOperationContract[TId]['result']>(
      id,
      input,
      operationContextFromCredential(credential, 'mcp', idempotencyKey)
    );
}

function resultEnvelope(result: {
  ok: boolean;
  status: number;
  data?: unknown;
  message?: string;
  details?: unknown;
  code?: string;
}) {
  return result.ok
    ? success(result.data)
    : failure(result.status, result.message ?? '', result.details, result.code);
}

/**
 * Navigation, language and redirect tools keep their existing names and input
 * shapes. Each one invokes the registry operation, which enforces the
 * administrator role and the site scope.
 */
export function registerSiteConfigurationMcpOperations(
  server: McpServer,
  credential: ApiCredential,
  siteDefinition: SiteDefinition,
  registry: ServerOperationRegistry
) {
  const invoke = createInvoke(credential, registry);
  type EnvelopedResult = {
    ok: boolean;
    status: number;
    data?: unknown;
    message?: string;
    details?: unknown;
    code?: string;
  };
  const idempotent = (
    id: keyof SiteOperationContract,
    args: Record<string, unknown> & { idempotencyKey: string },
    input: unknown
  ) =>
    idempotentTool(
      credential,
      mcpOperationToolName(siteDefinition, id, registry),
      args,
      async () => {
        const result = await registry.invoke<EnvelopedResult>(
          id,
          input,
          operationContextFromCredential(credential, 'mcp', args.idempotencyKey)
        );
        return { status: result.status, body: resultEnvelope(result) };
      }
    );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'navigation.read',
    {
      title: 'List website navigation',
      description:
        'List links in an implementation-declared menu area, optionally for one language, with their display order and lockVersion. Get the available areas from the website overview.',
      inputSchema: listNavigationInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async ({ locale, area }) => {
      const result = await invoke('navigation.read', {
        ...(locale ? { locale } : {}),
        ...(area ? { area } : {})
      });
      return toolResult(resultEnvelope(result));
    }
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'navigation.item.add',
    {
      title: 'Add navigation link',
      description:
        'Add an immediately visible localized link to an implementation-declared menu area. Page creation and menu placement are separate actions.',
      inputSchema: createNavigationInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: updateAnnotations
    },
    async (args) => {
      const { idempotencyKey: _key, ...input } = args;
      return idempotent('navigation.item.add', args, input);
    }
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'navigation.item.update',
    {
      title: 'Update navigation link',
      description:
        'Change a navigation label or destination. The change is immediately public; read first and send lockVersion.',
      inputSchema: updateNavigationInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: updateAnnotations
    },
    async (args) =>
      idempotent('navigation.item.update', args, {
        id: args.id,
        input: {
          lockVersion: args.lockVersion,
          ...(args.label !== undefined ? { label: args.label } : {}),
          ...(args.href !== undefined ? { href: args.href } : {})
        }
      })
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'navigation.item.move',
    {
      title: 'Reorder navigation links',
      description:
        'Set the complete order for one language and menu area. Read the menu first and send every item with lockVersion.',
      inputSchema: reorderNavigationInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: updateAnnotations
    },
    async (args) =>
      idempotent('navigation.item.move', args, {
        locale: args.locale,
        area: args.area,
        items: args.items
      })
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'navigation.item.remove',
    {
      title: 'Remove navigation link',
      description:
        'Permanently remove a navigation link after explicit user confirmation.',
      inputSchema: deleteNavigationInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: updateAnnotations
    },
    async (args) =>
      idempotent('navigation.item.remove', args, {
        id: args.id,
        lockVersion: args.lockVersion
      })
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'redirect.list',
    {
      title: 'List redirects',
      description:
        'List internal website redirects, including active state, permanent status code, and lockVersion.',
      inputSchema: listRedirectsInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async () => toolResult(resultEnvelope(await invoke('redirect.list', {})))
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'redirect.save',
    {
      title: 'Add redirect',
      description:
        'Create an immediately active internal permanent redirect after checking for conflicts and redirect loops.',
      inputSchema: createRedirectInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: updateAnnotations
    },
    async (args) =>
      idempotent('redirect.save', args, {
        input: {
          fromPath: args.fromPath,
          toPath: args.toPath,
          statusCode: args.statusCode,
          active: args.active
        }
      })
  );

  // The second existing tool name for redirect.save. The operation has one
  // adapter name, so this alias invokes the same operation and is offered
  // under the same role and scope.
  if (mcpOperationAvailable(credential, 'redirect.save', registry)) {
    const name = agentToolName(siteDefinition.agent, 'update_redirect');
    server.registerTool(
      name,
      {
        title: 'Update redirect',
        description:
          'Change, activate, or deactivate an internal redirect using optimistic locking and loop validation.',
        inputSchema: updateRedirectInputSchema,
        outputSchema: toolEnvelopeSchema,
        annotations: updateAnnotations
      },
      async (args) =>
        idempotentTool(credential, name, args, async () => {
          const result = await invoke(
            'redirect.save',
            {
              id: args.id,
              input: {
                lockVersion: args.lockVersion,
                ...(args.fromPath !== undefined
                  ? { fromPath: args.fromPath }
                  : {}),
                ...(args.toPath !== undefined ? { toPath: args.toPath } : {}),
                ...(args.statusCode !== undefined
                  ? { statusCode: args.statusCode }
                  : {}),
                ...(args.active !== undefined ? { active: args.active } : {})
              }
            },
            args.idempotencyKey
          );
          return { status: result.status, body: resultEnvelope(result) };
        })
    );
  }

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'redirect.remove',
    {
      title: 'Remove redirect',
      description:
        'Permanently remove a redirect after explicit user confirmation.',
      inputSchema: deleteRedirectInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: updateAnnotations
    },
    async (args) =>
      idempotent('redirect.remove', args, {
        id: args.id,
        lockVersion: args.lockVersion
      })
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'locale.list',
    {
      title: 'List languages and readiness',
      description:
        'Read all configured languages, activation readiness, message-catalog versions, and primary-language configuration.',
      inputSchema: listLocalesInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async () => toolResult(resultEnvelope(await invoke('locale.list', {})))
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'locale.messages.read',
    {
      title: 'Get interface messages',
      description:
        'Read the complete editable interface-message catalog and lockVersion for one language.',
      inputSchema: getLocaleMessagesInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: readableAnnotations
    },
    async ({ locale }) =>
      toolResult(
        resultEnvelope(await invoke('locale.messages.read', { locale }))
      )
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'locale.create',
    {
      title: 'Add website language',
      description:
        'Add a configured draft language, clone source settings, and create an empty interface-message catalog.',
      inputSchema: createLocaleInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: updateAnnotations
    },
    async (args) => {
      const { idempotencyKey: _key, ...input } = args;
      return idempotent('locale.create', args, input);
    }
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'locale.update',
    {
      title: 'Update or activate language',
      description:
        'Update language labels, direction, metadata, order, or activation state. Activation is blocked until readiness checks pass.',
      inputSchema: updateLocaleInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: updateAnnotations
    },
    async (args) =>
      idempotent('locale.update', args, {
        code: args.code,
        input: {
          lockVersion: args.lockVersion,
          ...(args.englishName !== undefined
            ? { englishName: args.englishName }
            : {}),
          ...(args.nativeName !== undefined
            ? { nativeName: args.nativeName }
            : {}),
          ...(args.direction !== undefined
            ? { direction: args.direction }
            : {}),
          ...(args.ogLocale !== undefined ? { ogLocale: args.ogLocale } : {}),
          status: args.status,
          ...(args.sortOrder !== undefined ? { sortOrder: args.sortOrder } : {})
        }
      })
  );

  registerMcpOperation(
    server,
    credential,
    siteDefinition,
    registry,
    'locale.messages.update',
    {
      title: 'Update interface messages',
      description:
        'Patch interface labels for one language using optimistic locking. Active languages must remain complete.',
      inputSchema: updateLocaleMessagesInputSchema,
      outputSchema: toolEnvelopeSchema,
      annotations: updateAnnotations
    },
    async (args) =>
      idempotent('locale.messages.update', args, {
        locale: args.locale,
        input: {
          lockVersion: args.lockVersion,
          messages: args.messages
        }
      })
  );
}
