import type { z } from 'zod';
import {
  deleteMediaRestBodySchema,
  getMediaInputSchema,
  importOpenverseBodySchema,
  listMediaInputSchema,
  searchOpenverseInputSchema,
  updateMediaBodySchema
} from '@carlinacms/sveltekit/server/api/contracts';
import {
  invokeRestCommand,
  invokeRestQuery,
  parseRestInput,
  restResultError,
  type RestInvoke,
  type RestRouteEvent
} from '@carlinacms/agent/rest-handler';
import {
  operationContextFromCredential,
  type MediaOperationContract,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';

type MediaOperation = keyof MediaOperationContract;

function mediaInvoke<TId extends MediaOperation>(
  registry: ServerOperationRegistry,
  operationId: TId
): RestInvoke<
  MediaOperationContract[TId]['input'],
  MediaOperationContract[TId]['result']
> {
  return (input, credential, idempotencyKey, contextOptions) =>
    registry.invoke<MediaOperationContract[TId]['result']>(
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

function command<TId extends MediaOperation, TBody>(
  event: RestRouteEvent,
  registry: ServerOperationRegistry,
  operationId: TId,
  schema: z.ZodType<TBody>,
  mapInput: (
    body: TBody,
    event: RestRouteEvent
  ) => MediaOperationContract[TId]['input'],
  fallback: string,
  options: {
    readonly contextOptions?: { readonly operatorAttested?: true };
    readonly mapResult?: (
      result: MediaOperationContract[TId]['result']
    ) => Response;
  } = {}
) {
  return invokeRestCommand(
    event,
    registry,
    operationId,
    schema,
    mapInput,
    mediaInvoke(registry, operationId),
    fallback,
    {
      ...(options.contextOptions
        ? { contextOptions: options.contextOptions }
        : {}),
      ...(options.mapResult ? { mapResult: options.mapResult } : {})
    }
  );
}

export function handleListMediaRest(
  event: RestRouteEvent,
  registry: ServerOperationRegistry
) {
  const mimeTypes = [
    ...event.url.searchParams.getAll('mime'),
    ...event.url.searchParams.getAll('mimeTypes')
  ];
  return invokeRestQuery(
    event,
    registry,
    'media.list',
    (routeEvent) =>
      parseRestInput(
        listMediaInputSchema,
        {
          limit: routeEvent.url.searchParams.get('limit') ?? undefined,
          cursor: routeEvent.url.searchParams.get('cursor') ?? undefined,
          query:
            routeEvent.url.searchParams.get('q') ??
            routeEvent.url.searchParams.get('query') ??
            undefined,
          ...(mimeTypes.length ? { mimeTypes } : {})
        },
        'The query does not match the media contract.'
      ),
    mediaInvoke(registry, 'media.list'),
    'Media could not be listed.',
    {
      mapResult: (result) =>
        result.ok
          ? Response.json(
              {
                data: result.assets,
                count: result.assets.length,
                nextCursor: result.nextCursor
              },
              { headers: { 'Cache-Control': 'no-store' } }
            )
          : restResultError(result, 'Media could not be listed.')
    }
  );
}

export function handleReadMediaRest(
  event: RestRouteEvent,
  registry: ServerOperationRegistry
) {
  return invokeRestQuery(
    event,
    registry,
    'media.read',
    (routeEvent) =>
      parseRestInput(
        getMediaInputSchema,
        { id: routeEvent.params.id ?? '' },
        'The route parameters do not match the media contract.'
      ),
    mediaInvoke(registry, 'media.read'),
    'The media asset could not be read.'
  );
}

export function handleUpdateMediaRest(
  event: RestRouteEvent,
  registry: ServerOperationRegistry
) {
  return command(
    event,
    registry,
    'media.update',
    updateMediaBodySchema,
    (body, routeEvent) => ({
      id: routeEvent.params.id ?? '',
      input: body
    }),
    'The media asset could not be updated.',
    {
      // The same asset shape the media read returns, with its new
      // lockVersion.
      mapResult: (result) =>
        result.ok
          ? Response.json(result.asset, { status: result.status })
          : restResultError(result, 'The media asset could not be updated.')
    }
  );
}

export function handleDeleteMediaRest(
  event: RestRouteEvent,
  registry: ServerOperationRegistry
) {
  return command(
    event,
    registry,
    'media.delete',
    deleteMediaRestBodySchema,
    (body, routeEvent) => ({
      id: routeEvent.params.id ?? '',
      lockVersion: body.lockVersion
    }),
    'The media asset could not be deleted.',
    { contextOptions: { operatorAttested: true } }
  );
}

export function handleSearchOpenverseRest(
  event: RestRouteEvent,
  registry: ServerOperationRegistry
) {
  return invokeRestQuery(
    event,
    registry,
    'media.openverse.search',
    (routeEvent) =>
      parseRestInput(
        searchOpenverseInputSchema,
        {
          query: routeEvent.url.searchParams.get('query') ?? undefined,
          page: routeEvent.url.searchParams.get('page') ?? undefined
        },
        'The query does not match the Openverse search contract.'
      ),
    mediaInvoke(registry, 'media.openverse.search'),
    'Openverse search failed.'
  );
}

export function handleImportOpenverseRest(
  event: RestRouteEvent,
  registry: ServerOperationRegistry
) {
  return command(
    event,
    registry,
    'media.openverse.import',
    importOpenverseBodySchema,
    (body) => ({ id: body.id }),
    'The Openverse image could not be imported.'
  );
}
