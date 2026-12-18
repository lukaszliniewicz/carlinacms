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
import {
  idSchema,
  pageLockBodySchema
} from '@carlinacms/sveltekit/server/api/contracts';
import type { NewsOperationContract } from './operations';
import {
  archiveArticleBodySchema,
  cancelArticleScheduleBodySchema,
  createArticleBodySchema,
  listArticlesInputSchema,
  listNewsAuthorsInputSchema,
  saveNewsAuthorProfileBodySchema,
  scheduleArticleBodySchema,
  updateArticleMetadataBodySchema,
  updateNewsConfigurationBodySchema
} from './contracts';

export interface NewsApiRoutesOptions {
  readonly registry: ServerOperationRegistry;
}

const pageIdParamsSchema = z.object({ id: idSchema }).strict();
const pageGroupIdParamsSchema = z.object({ pageGroupId: idSchema }).strict();

const invalidPageIdParams = (event: RestRouteEvent) => {
  const parsed = parseRestInput(
    pageIdParamsSchema,
    { id: event.params.id ?? '' },
    'The route parameters do not match the article contract.'
  );
  return parsed.ok ? undefined : parsed.response;
};

const invalidPageGroupIdParams = (event: RestRouteEvent) => {
  const parsed = parseRestInput(
    pageGroupIdParamsSchema,
    { pageGroupId: event.params.pageGroupId ?? '' },
    'The route parameters do not match the article contract.'
  );
  return parsed.ok ? undefined : parsed.response;
};

/**
 * The News REST routes, invoking the same registered operations as the
 * editor and the MCP tools. A site mounts them by passing the returned
 * bundle as `moduleRoutes` to `createEngineApiRoutes`.
 */
export function createNewsApiRoutes(
  options: NewsApiRoutesOptions
): ModuleApiRoutes {
  const { registry } = options;
  const invokeFor =
    <TId extends keyof NewsOperationContract>(
      operationId: TId
    ): RestInvoke<
      NewsOperationContract[TId]['input'],
      NewsOperationContract[TId]['result']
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
      path: 'v1/articles',
      methods: {
        GET: handler((event) =>
          invokeRestQuery(
            event,
            registry,
            'news.article.list',
            () =>
              parseRestInput(
                listArticlesInputSchema,
                {},
                'The query does not match the article contract.'
              ),
            invokeFor('news.article.list'),
            'News articles could not be listed.'
          )
        ),
        POST: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            'news.article.create',
            createArticleBodySchema,
            (body) => ({ input: { ...body } }),
            invokeFor('news.article.create'),
            'The article could not be created.'
          )
        )
      }
    },
    {
      path: 'v1/news-authors',
      methods: {
        GET: handler((event) =>
          invokeRestQuery(
            event,
            registry,
            'news.author.list',
            (routeEvent) =>
              parseRestInput(
                listNewsAuthorsInputSchema,
                {
                  locale: routeEvent.url.searchParams.get('locale') ?? undefined
                },
                'The query does not match the news author contract.'
              ),
            invokeFor('news.author.list'),
            'News authors could not be listed.'
          )
        ),
        PUT: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            'news.author.save',
            saveNewsAuthorProfileBodySchema,
            (body) => ({ input: { ...body } }),
            invokeFor('news.author.save'),
            'The news author could not be saved.'
          )
        )
      }
    },
    {
      path: 'v1/articles/[pageGroupId]',
      methods: {
        PATCH: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            'news.article.update-metadata',
            updateArticleMetadataBodySchema,
            (body, routeEvent) => ({
              pageGroupId: routeEvent.params.pageGroupId ?? '',
              input: { ...body },
              lockVersion: body.lockVersion
            }),
            invokeFor('news.article.update-metadata'),
            'The article metadata could not be updated.',
            { validateParams: invalidPageGroupIdParams }
          )
        )
      }
    },
    {
      path: 'v1/articles/[pageGroupId]/archive',
      methods: {
        POST: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            'news.article.archive',
            archiveArticleBodySchema,
            (body, routeEvent) => ({
              pageGroupId: routeEvent.params.pageGroupId ?? '',
              input: { ...body },
              lockVersion: body.lockVersion
            }),
            invokeFor('news.article.archive'),
            'The article could not be archived.',
            { validateParams: invalidPageGroupIdParams }
          )
        )
      }
    },
    {
      path: 'v1/pages/[id]/unpublish-article',
      methods: {
        POST: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            'news.article.unpublish',
            pageLockBodySchema,
            (body, routeEvent) => ({
              pageId: routeEvent.params.id ?? '',
              lockVersion: body.lockVersion
            }),
            invokeFor('news.article.unpublish'),
            'The article could not be unpublished.',
            { validateParams: invalidPageIdParams }
          )
        )
      }
    },
    {
      path: 'v1/pages/[id]/schedule',
      methods: {
        PUT: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            'news.article.schedule',
            scheduleArticleBodySchema,
            (body, routeEvent) => ({
              pageId: routeEvent.params.id ?? '',
              input: { ...body },
              lockVersion: body.lockVersion
            }),
            invokeFor('news.article.schedule'),
            'The article could not be scheduled.',
            { validateParams: invalidPageIdParams }
          )
        ),
        DELETE: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            'news.article.cancel-schedule',
            cancelArticleScheduleBodySchema,
            (body, routeEvent) => ({
              pageId: routeEvent.params.id ?? '',
              lockVersion: body.lockVersion,
              scheduleVersion: body.scheduleVersion
            }),
            invokeFor('news.article.cancel-schedule'),
            'The article schedule could not be cancelled.',
            { validateParams: invalidPageIdParams }
          )
        )
      }
    },
    {
      path: 'v1/site-configuration',
      methods: {
        PATCH: handler((event) =>
          invokeRestCommand(
            event,
            registry,
            'news.configuration.update',
            updateNewsConfigurationBodySchema,
            (body) => ({
              input: { ...body },
              lockVersion: body.lockVersion
            }),
            invokeFor('news.configuration.update'),
            'The news configuration could not be updated.'
          )
        )
      }
    }
  ];

  return {
    routes,
    operationIds: [
      'news.article.list',
      'news.author.list',
      'news.author.save',
      'news.article.create',
      'news.article.update-metadata',
      'news.article.archive',
      'news.article.unpublish',
      'news.article.schedule',
      'news.article.cancel-schedule',
      'news.configuration.update'
    ]
  };
}
