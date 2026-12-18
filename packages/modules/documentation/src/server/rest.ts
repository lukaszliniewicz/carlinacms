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
import type { DocumentationOperationContract } from './operations';
import {
  createDocumentationBodySchema,
  listDocumentationInputSchema,
  readDocumentationInputSchema,
  searchDocumentationInputSchema,
  updateDocumentationConfigurationBodySchema,
  updateDocumentationMetadataBodySchema
} from './contracts';

export interface DocumentationApiRoutesOptions {
  readonly registry: ServerOperationRegistry;
}

const pageGroupIdParamsSchema = z.object({ pageGroupId: idSchema }).strict();

const invalidPageGroupIdParams = (event: RestRouteEvent) => {
  const parsed = parseRestInput(
    pageGroupIdParamsSchema,
    { pageGroupId: event.params.pageGroupId ?? '' },
    'The route parameters do not match the documentation contract.'
  );
  return parsed.ok ? undefined : parsed.response;
};

/**
 * The Documentation REST routes, invoking the same registered operations
 * as the editor and the MCP tools. A site mounts them by passing the
 * returned bundle as `moduleRoutes` to `createEngineApiRoutes`.
 */
export function createDocumentationApiRoutes(
  options: DocumentationApiRoutesOptions
): ModuleApiRoutes {
  const { registry } = options;
  const invokeFor =
    <TId extends keyof DocumentationOperationContract>(
      operationId: TId
    ): RestInvoke<
      DocumentationOperationContract[TId]['input'],
      DocumentationOperationContract[TId]['result']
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
      path: 'v1/documentation',
      methods: {
        GET: handler((event) =>
          invokeRestQuery(
            event,
            registry,
            'documentation.page.list',
            (routeEvent) =>
              parseRestInput(
                listDocumentationInputSchema,
                {
                  locale: routeEvent.url.searchParams.get('locale') ?? undefined
                },
                'The query does not match the documentation contract.'
              ),
            invokeFor('documentation.page.list'),
            'Documentation could not be listed.'
          )
        ),
        POST: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            'documentation.page.create',
            createDocumentationBodySchema,
            (body) => ({ input: { ...body } }),
            invokeFor('documentation.page.create'),
            'The documentation page could not be created.'
          )
        )
      }
    },
    {
      path: 'v1/documentation/[pageGroupId]',
      methods: {
        GET: handler((event) =>
          invokeRestQuery(
            event,
            registry,
            'documentation.page.read',
            (routeEvent) =>
              parseRestInput(
                readDocumentationInputSchema,
                {
                  pageGroupId: routeEvent.params.pageGroupId ?? '',
                  locale: routeEvent.url.searchParams.get('locale') ?? undefined
                },
                'The route parameters do not match the documentation contract.'
              ),
            invokeFor('documentation.page.read'),
            'The documentation page could not be read.'
          )
        ),
        PATCH: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            'documentation.page.update-metadata',
            updateDocumentationMetadataBodySchema,
            (body, routeEvent) => ({
              pageGroupId: routeEvent.params.pageGroupId ?? '',
              input: { ...body },
              lockVersion: body.lockVersion
            }),
            invokeFor('documentation.page.update-metadata'),
            'The documentation metadata could not be updated.',
            { validateParams: invalidPageGroupIdParams }
          )
        )
      }
    },
    {
      path: 'v1/documentation/search',
      methods: {
        GET: handler((event) =>
          invokeRestQuery(
            event,
            registry,
            'documentation.search',
            (routeEvent) =>
              parseRestInput(
                searchDocumentationInputSchema,
                {
                  locale:
                    routeEvent.url.searchParams.get('locale') ?? undefined,
                  query: routeEvent.url.searchParams.get('query') ?? undefined,
                  limit: routeEvent.url.searchParams.get('limit') ?? undefined
                },
                'The query does not match the documentation contract.'
              ),
            invokeFor('documentation.search'),
            'Documentation could not be searched.'
          )
        )
      }
    },
    {
      path: 'v1/documentation/configuration',
      methods: {
        PATCH: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            'documentation.configuration.update',
            updateDocumentationConfigurationBodySchema,
            (body) => ({
              input: { ...body },
              lockVersion: body.lockVersion
            }),
            invokeFor('documentation.configuration.update'),
            'The documentation configuration could not be updated.'
          )
        )
      }
    }
  ];

  return {
    routes,
    operationIds: [
      'documentation.page.list',
      'documentation.page.read',
      'documentation.search',
      'documentation.page.create',
      'documentation.page.update-metadata',
      'documentation.configuration.update'
    ]
  };
}
