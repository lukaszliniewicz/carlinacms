import { z } from 'zod';
import {
  collectionOperationIds,
  type CollectionOperationId
} from '@carlinacms/core/collection-operations';
import type { ApiRoute, ApiRouteHandler } from '../router';
import {
  invokeRestCommand,
  invokeRestQuery,
  parseRestInput,
  type RestInvoke,
  type RestRouteEvent
} from '../rest-handler';
import { idSchema } from '@carlinacms/sveltekit/server/api/contracts';
import {
  operationContextFromCredential,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';
import {
  collectionIdSchema,
  createCollectionRecordBodySchema,
  createCollectionTranslationBodySchema,
  getCollectionRecordInputSchema,
  listCollectionRecordsInputSchema,
  listCollectionsInputSchema,
  lockedCollectionRecordBodySchema,
  publishCollectionRecordBodySchema,
  removeCollectionRecordBodySchema,
  reorderCollectionRecordsBodySchema,
  updateCollectionRecordBodySchema
} from '@carlinacms/sveltekit/server/collections/contracts';

const recordParamsSchema = z
  .object({ collection: collectionIdSchema, id: idSchema })
  .strict();
const collectionParamsSchema = z
  .object({ collection: collectionIdSchema })
  .strict();

const invalidParams =
  (schema: z.ZodType) =>
  (event: RestRouteEvent): Response | undefined => {
    const parsed = parseRestInput(
      schema,
      { ...event.params },
      'The route parameters do not match the collection contract.'
    );
    return parsed.ok ? undefined : parsed.response;
  };
const invalidRecordParams = invalidParams(recordParamsSchema);
const invalidCollectionParams = invalidParams(collectionParamsSchema);

/**
 * The collection REST routes under `/api/v1/collections`, invoking the same
 * registered operations as the admin screens and the MCP tools.
 */
export function createCollectionApiRoutes(
  registry: ServerOperationRegistry
): ApiRoute[] {
  const invokeFor =
    <TInput, TResult>(
      operationId: CollectionOperationId
    ): RestInvoke<TInput, TResult> =>
    (input, credential, idempotencyKey) =>
      registry.invoke<TResult>(
        operationId,
        input,
        operationContextFromCredential(credential, 'rest', idempotencyKey)
      );
  const handler = (
    route: (event: RestRouteEvent) => Promise<Response>
  ): ApiRouteHandler => route;
  const params = (event: RestRouteEvent) => ({
    collection: event.params.collection ?? '',
    id: event.params.id ?? ''
  });

  return [
    {
      path: 'v1/collections',
      methods: {
        GET: handler((event) =>
          invokeRestQuery(
            event,
            registry,
            collectionOperationIds.catalogue,
            () =>
              parseRestInput(
                listCollectionsInputSchema,
                {},
                'The query does not match the collection contract.'
              ),
            invokeFor(collectionOperationIds.catalogue),
            'The collections could not be listed.'
          )
        )
      }
    },
    {
      path: 'v1/collections/[collection]/records',
      methods: {
        GET: handler((event) =>
          invokeRestQuery(
            event,
            registry,
            collectionOperationIds.list,
            (routeEvent) =>
              parseRestInput(
                listCollectionRecordsInputSchema,
                {
                  collection: routeEvent.params.collection ?? '',
                  locale: routeEvent.url.searchParams.get('locale') ?? undefined
                },
                'The query does not match the collection contract.'
              ),
            invokeFor(collectionOperationIds.list),
            'The collection records could not be listed.'
          )
        ),
        POST: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            collectionOperationIds.create,
            createCollectionRecordBodySchema,
            (body, routeEvent) => ({
              collection: routeEvent.params.collection ?? '',
              input: { ...body }
            }),
            invokeFor(collectionOperationIds.create),
            'The collection record could not be created.',
            { validateParams: invalidCollectionParams }
          )
        )
      }
    },
    {
      path: 'v1/collections/[collection]/records/[id]',
      methods: {
        GET: handler((event) =>
          invokeRestQuery(
            event,
            registry,
            collectionOperationIds.read,
            (routeEvent) =>
              parseRestInput(
                getCollectionRecordInputSchema,
                params(routeEvent),
                'The route parameters do not match the collection contract.'
              ),
            invokeFor(collectionOperationIds.read),
            'The collection record could not be read.'
          )
        ),
        PATCH: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            collectionOperationIds.update,
            updateCollectionRecordBodySchema,
            (body, routeEvent) => ({
              ...params(routeEvent),
              input: { ...body }
            }),
            invokeFor(collectionOperationIds.update),
            'The collection record could not be updated.',
            { validateParams: invalidRecordParams }
          )
        ),
        DELETE: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            collectionOperationIds.remove,
            removeCollectionRecordBodySchema,
            (body, routeEvent) => ({
              ...params(routeEvent),
              lockVersion: body.lockVersion
            }),
            (input, credential, idempotencyKey) =>
              registry.invoke(
                collectionOperationIds.remove,
                input,
                operationContextFromCredential(
                  credential,
                  'rest',
                  idempotencyKey,
                  { operatorAttested: true }
                )
              ),
            'The collection record could not be removed.',
            { validateParams: invalidRecordParams }
          )
        )
      }
    },
    {
      path: 'v1/collections/[collection]/records/[id]/translations',
      methods: {
        POST: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            collectionOperationIds.translate,
            createCollectionTranslationBodySchema,
            (body, routeEvent) => ({
              ...params(routeEvent),
              input: {
                locale: body.locale,
                sourceLockVersion: body.sourceLockVersion
              }
            }),
            invokeFor(collectionOperationIds.translate),
            'The collection record translation could not be created.',
            { validateParams: invalidRecordParams }
          )
        )
      }
    },
    {
      path: 'v1/collections/[collection]/records/[id]/publish',
      methods: {
        POST: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            collectionOperationIds.publish,
            publishCollectionRecordBodySchema,
            (body, routeEvent) => ({
              ...params(routeEvent),
              input: { ...body }
            }),
            invokeFor(collectionOperationIds.publish),
            'The collection record could not be published.',
            { validateParams: invalidRecordParams }
          )
        )
      }
    },
    {
      path: 'v1/collections/[collection]/records/[id]/unpublish',
      methods: {
        POST: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            collectionOperationIds.unpublish,
            lockedCollectionRecordBodySchema,
            (body, routeEvent) => ({
              ...params(routeEvent),
              lockVersion: body.lockVersion
            }),
            invokeFor(collectionOperationIds.unpublish),
            'The collection record could not be unpublished.',
            { validateParams: invalidRecordParams }
          )
        )
      }
    },
    {
      path: 'v1/collections/[collection]/order',
      methods: {
        PUT: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            collectionOperationIds.reorder,
            reorderCollectionRecordsBodySchema,
            (body, routeEvent) => ({
              collection: routeEvent.params.collection ?? '',
              locale: body.locale,
              items: body.items
            }),
            invokeFor(collectionOperationIds.reorder),
            'The collection order could not be saved.',
            { validateParams: invalidCollectionParams }
          )
        )
      }
    }
  ];
}
