import { z } from 'zod';
import type {
  ApiRoute,
  ApiRouteHandler
} from '@carlinacms/sveltekit/server/api/router';
import type { ModuleApiRoutes } from '@carlinacms/sveltekit/server/api/routes';
import {
  invokeRestCommand,
  invokeRestQuery,
  parseRestInput,
  type RestInvoke,
  type RestRouteEvent
} from '@carlinacms/sveltekit/server/api/rest-handler';
import {
  operationContextFromCredential,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';
import { idSchema } from '@carlinacms/sveltekit/server/api/contracts';
import type { PeopleOperationContract } from './operations';
import {
  createPersonBodySchema,
  createPersonTranslationBodySchema,
  deletePersonBodySchema,
  getPersonInputSchema,
  listPeopleInputSchema,
  publishPersonBodySchema,
  reorderPeopleBodySchema,
  updatePersonBodySchema
} from './contracts';

export interface PeopleApiRoutesOptions {
  readonly registry: ServerOperationRegistry;
}

const personIdParamsSchema = z.object({ id: idSchema }).strict();

const invalidPersonIdParams = (event: RestRouteEvent) => {
  const parsed = parseRestInput(
    personIdParamsSchema,
    { id: event.params.id ?? '' },
    'The route parameters do not match the person contract.'
  );
  return parsed.ok ? undefined : parsed.response;
};

/**
 * The People REST routes, invoking the same registered operations as the
 * editor and the MCP tools. A site mounts them by passing the returned
 * bundle as `moduleRoutes` to `createEngineApiRoutes`.
 */
export function createPeopleApiRoutes(
  options: PeopleApiRoutesOptions
): ModuleApiRoutes {
  const { registry } = options;
  const invokeFor =
    <TId extends keyof PeopleOperationContract>(
      operationId: TId
    ): RestInvoke<
      PeopleOperationContract[TId]['input'],
      PeopleOperationContract[TId]['result']
    > =>
    (input, credential, idempotencyKey) =>
      registry.invoke(
        operationId,
        input,
        operationContextFromCredential(credential, 'rest', idempotencyKey)
      );
  const handler = (
    route: (event: RestRouteEvent) => Promise<Response>
  ): ApiRouteHandler => route;

  const routes: ApiRoute[] = [
    {
      path: 'v1/team',
      methods: {
        GET: handler((event) =>
          invokeRestQuery(
            event,
            registry,
            'people.list',
            (routeEvent) =>
              parseRestInput(
                listPeopleInputSchema,
                {
                  locale: routeEvent.url.searchParams.get('locale') ?? undefined
                },
                'The query does not match the person contract.'
              ),
            invokeFor('people.list'),
            'People could not be listed.'
          )
        ),
        POST: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            'people.create',
            createPersonBodySchema,
            (body) => ({ input: { ...body } }),
            invokeFor('people.create'),
            'The person could not be created.'
          )
        )
      }
    },
    {
      path: 'v1/team/[id]',
      methods: {
        GET: handler((event) =>
          invokeRestQuery(
            event,
            registry,
            'people.read',
            (routeEvent) =>
              parseRestInput(
                getPersonInputSchema,
                { id: routeEvent.params.id ?? '' },
                'The route parameters do not match the person contract.'
              ),
            invokeFor('people.read'),
            'The person could not be read.'
          )
        ),
        PATCH: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            'people.update',
            updatePersonBodySchema,
            (body, routeEvent) => ({
              id: routeEvent.params.id ?? '',
              input: { ...body }
            }),
            invokeFor('people.update'),
            'The person could not be updated.',
            { validateParams: invalidPersonIdParams }
          )
        ),
        DELETE: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            'people.remove',
            deletePersonBodySchema,
            (body, routeEvent) => ({
              id: routeEvent.params.id ?? '',
              lockVersion: body.lockVersion
            }),
            invokeFor('people.remove'),
            'The person could not be removed.',
            { validateParams: invalidPersonIdParams }
          )
        )
      }
    },
    {
      path: 'v1/team/[id]/translations',
      methods: {
        POST: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            'people.translate',
            createPersonTranslationBodySchema,
            (body, routeEvent) => ({
              sourceId: routeEvent.params.id ?? '',
              input: {
                locale: body.locale,
                sourceLockVersion: body.sourceLockVersion
              }
            }),
            invokeFor('people.translate'),
            'The person translation could not be created.',
            { validateParams: invalidPersonIdParams }
          )
        )
      }
    },
    {
      path: 'v1/team/[id]/publish',
      methods: {
        POST: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            'people.publish',
            publishPersonBodySchema,
            (body, routeEvent) => ({
              id: routeEvent.params.id ?? '',
              input: {
                lockVersion: body.lockVersion,
                reviewDecision: body.reviewDecision
              }
            }),
            invokeFor('people.publish'),
            'The person could not be published.',
            { validateParams: invalidPersonIdParams }
          )
        )
      }
    },
    {
      path: 'v1/team/order',
      methods: {
        PUT: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            'people.reorder',
            reorderPeopleBodySchema,
            (body) => ({ locale: body.locale, items: body.items }),
            invokeFor('people.reorder'),
            'The people order could not be saved.'
          )
        )
      }
    }
  ];

  return {
    routes,
    operationIds: [
      'people.list',
      'people.read',
      'people.create',
      'people.translate',
      'people.update',
      'people.publish',
      'people.remove',
      'people.reorder'
    ]
  };
}
