import type { z } from 'zod';
import {
  createLocaleBodySchema,
  createNavigationBodySchema,
  createRedirectBodySchema,
  deleteNavigationBodySchema,
  deleteRedirectBodySchema,
  getLocaleMessagesInputSchema,
  listNavigationInputSchema,
  reorderNavigationBodySchema,
  updateLocaleBodySchema,
  updateLocaleMessagesBodySchema,
  updateNavigationBodySchema,
  updateRedirectBodySchema
} from '@carlinacms/sveltekit/server/api/contracts';
import {
  invokeRestCommand,
  invokeRestQuery,
  parseRestInput,
  type RestInvoke,
  type RestRouteEvent
} from '@carlinacms/agent/rest-handler';
import {
  operationContextFromCredential,
  type ServerOperationRegistry,
  type SiteOperationContract
} from '@carlinacms/sveltekit/server/operations';

type SiteConfigurationOperation = keyof Pick<
  SiteOperationContract,
  | 'navigation.read'
  | 'navigation.item.add'
  | 'navigation.item.update'
  | 'navigation.item.move'
  | 'navigation.item.remove'
  | 'locale.list'
  | 'locale.messages.read'
  | 'locale.create'
  | 'locale.update'
  | 'locale.messages.update'
  | 'redirect.list'
  | 'redirect.create'
  | 'redirect.update'
  | 'redirect.remove'
>;

function siteInvoke<TId extends SiteConfigurationOperation>(
  registry: ServerOperationRegistry,
  operationId: TId
): RestInvoke<
  SiteOperationContract[TId]['input'],
  SiteOperationContract[TId]['result']
> {
  return (input, credential, idempotencyKey, contextOptions) =>
    registry.invoke<SiteOperationContract[TId]['result']>(
      operationId,
      input,
      operationContextFromCredential(
        credential,
        'rest',
        idempotencyKey,
        contextOptions
      )
    );
}

function command<TId extends SiteConfigurationOperation, TBody>(
  event: RestRouteEvent,
  registry: ServerOperationRegistry,
  operationId: TId,
  schema: z.ZodType<TBody>,
  mapInput: (
    body: TBody,
    event: RestRouteEvent
  ) => SiteOperationContract[TId]['input'],
  fallback: string
) {
  return invokeRestCommand(
    event,
    registry,
    operationId,
    schema,
    mapInput,
    siteInvoke(registry, operationId),
    fallback
  );
}

export function handleListNavigationRest(
  event: RestRouteEvent,
  registry: ServerOperationRegistry
) {
  return invokeRestQuery(
    event,
    registry,
    'navigation.read',
    (routeEvent) =>
      parseRestInput(
        listNavigationInputSchema,
        {
          locale: routeEvent.url.searchParams.get('locale') ?? undefined,
          area: routeEvent.url.searchParams.get('area') ?? undefined
        },
        'The query does not match the navigation contract.'
      ),
    siteInvoke(registry, 'navigation.read'),
    'Navigation could not be read.'
  );
}

export function handleCreateNavigationItemRest(
  event: RestRouteEvent,
  registry: ServerOperationRegistry
) {
  return command(
    event,
    registry,
    'navigation.item.add',
    createNavigationBodySchema,
    (body) => body,
    'The navigation link could not be added.'
  );
}

export function handleUpdateNavigationItemRest(
  event: RestRouteEvent,
  registry: ServerOperationRegistry
) {
  return command(
    event,
    registry,
    'navigation.item.update',
    updateNavigationBodySchema,
    (body, routeEvent) => ({
      id: routeEvent.params.id ?? '',
      input: body
    }),
    'The navigation link could not be updated.'
  );
}

export function handleReorderNavigationRest(
  event: RestRouteEvent,
  registry: ServerOperationRegistry
) {
  return command(
    event,
    registry,
    'navigation.item.move',
    reorderNavigationBodySchema,
    (body) => body,
    'The navigation could not be reordered.'
  );
}

export function handleRemoveNavigationItemRest(
  event: RestRouteEvent,
  registry: ServerOperationRegistry
) {
  return command(
    event,
    registry,
    'navigation.item.remove',
    deleteNavigationBodySchema,
    (body, routeEvent) => ({
      id: routeEvent.params.id ?? '',
      lockVersion: body.lockVersion
    }),
    'The navigation link could not be removed.'
  );
}

export function handleListLocalesRest(
  event: RestRouteEvent,
  registry: ServerOperationRegistry
) {
  return invokeRestQuery(
    event,
    registry,
    'locale.list',
    () => ({ ok: true, data: {} }),
    siteInvoke(registry, 'locale.list'),
    'Languages could not be listed.'
  );
}

export function handleGetLocaleMessagesRest(
  event: RestRouteEvent,
  registry: ServerOperationRegistry
) {
  return invokeRestQuery(
    event,
    registry,
    'locale.messages.read',
    (routeEvent) =>
      parseRestInput(
        getLocaleMessagesInputSchema,
        { locale: routeEvent.params.code ?? '' },
        'The route parameters do not match the language contract.'
      ),
    siteInvoke(registry, 'locale.messages.read'),
    'The interface messages could not be read.',
    {
      mapInput: ({ locale }) => ({ locale })
    }
  );
}

export function handleCreateLocaleRest(
  event: RestRouteEvent,
  registry: ServerOperationRegistry
) {
  return command(
    event,
    registry,
    'locale.create',
    createLocaleBodySchema,
    (body) => body,
    'The language could not be added.'
  );
}

export function handleUpdateLocaleRest(
  event: RestRouteEvent,
  registry: ServerOperationRegistry
) {
  return command(
    event,
    registry,
    'locale.update',
    updateLocaleBodySchema,
    (body, routeEvent) => ({
      code: routeEvent.params.code ?? '',
      input: body
    }),
    'The language could not be updated.'
  );
}

export function handleUpdateLocaleMessagesRest(
  event: RestRouteEvent,
  registry: ServerOperationRegistry
) {
  return command(
    event,
    registry,
    'locale.messages.update',
    updateLocaleMessagesBodySchema,
    (body, routeEvent) => ({
      locale: routeEvent.params.code ?? '',
      input: body
    }),
    'The interface messages could not be updated.'
  );
}

export function handleListRedirectsRest(
  event: RestRouteEvent,
  registry: ServerOperationRegistry
) {
  return invokeRestQuery(
    event,
    registry,
    'redirect.list',
    () => ({ ok: true, data: {} }),
    siteInvoke(registry, 'redirect.list'),
    'Redirects could not be listed.'
  );
}

export function handleCreateRedirectRest(
  event: RestRouteEvent,
  registry: ServerOperationRegistry
) {
  return command(
    event,
    registry,
    'redirect.create',
    createRedirectBodySchema,
    (body) => body,
    'The redirect could not be created.'
  );
}

export function handleUpdateRedirectRest(
  event: RestRouteEvent,
  registry: ServerOperationRegistry
) {
  return command(
    event,
    registry,
    'redirect.update',
    updateRedirectBodySchema,
    (body, routeEvent) => ({
      id: routeEvent.params.id ?? '',
      input: body
    }),
    'The redirect could not be updated.'
  );
}

export function handleRemoveRedirectRest(
  event: RestRouteEvent,
  registry: ServerOperationRegistry
) {
  return command(
    event,
    registry,
    'redirect.remove',
    deleteRedirectBodySchema,
    (body, routeEvent) => ({
      id: routeEvent.params.id ?? '',
      lockVersion: body.lockVersion
    }),
    'The redirect could not be removed.'
  );
}
