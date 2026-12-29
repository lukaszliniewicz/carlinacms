import type { z } from 'zod';
import {
  changePageSlugBodySchema,
  createSourcePageBodySchema,
  createTranslationBodySchema,
  getPageInputSchema,
  getPageRevisionInputSchema,
  idSchema,
  listPageRevisionsInputSchema,
  listPagesInputSchema,
  pageLockBodySchema,
  previewSeoInputSchema,
  publishPageBodySchema,
  publishPagePairBodySchema,
  restorePageRevisionBodySchema,
  schedulePageBodySchema,
  cancelPageScheduleBodySchema,
  translationStatusInputSchema,
  updatePagePairBodySchema,
  updatePageRestBodySchema,
  validatePageBodySchema
} from '@carlinacms/sveltekit/server/api/contracts';
import {
  parseJsonObject,
  type ApiCredential
} from '@carlinacms/sveltekit/server/api/auth';
import {
  invokePageOperation,
  operationContextFromCredential,
  pagePairOperationInput,
  type PageOperationContract,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';
import {
  invokeRestCommand,
  invokeRestQuery,
  parseRestInput,
  restJsonError as jsonError,
  restResultError as resultError,
  type RestInvoke,
  type RestParsed,
  type RestRouteEvent
} from '@carlinacms/agent/rest-handler';

type RestEvent = RestRouteEvent;

const parsePageId = (event: RestEvent) =>
  parseRestInput(
    getPageInputSchema,
    { id: event.params.id ?? '' },
    'The route parameters do not match the page contract.'
  );

const invalidPageId = (event: RestEvent) => {
  const parsed = parsePageId(event);
  return parsed.ok ? undefined : parsed.response;
};

const parsePageRevisionParams = (event: RestEvent) =>
  parseRestInput(
    getPageRevisionInputSchema,
    {
      pageId: event.params.id ?? '',
      revisionId: event.params.revisionId ?? ''
    },
    'The route parameters do not match the page revision contract.'
  );

const invalidPageRevisionParams = (event: RestEvent) => {
  const parsed = parsePageRevisionParams(event);
  return parsed.ok ? undefined : parsed.response;
};

const invalidPageGroupId = (event: RestEvent) => {
  const parsed = idSchema.safeParse(event.params.pageGroupId ?? '');
  return parsed.success
    ? undefined
    : jsonError(
        400,
        'invalid_request',
        'The route parameters do not match the page-group contract.',
        parsed.error.flatten()
      );
};

function pageInvoke<TId extends keyof PageOperationContract>(
  registry: ServerOperationRegistry,
  operationId: TId
): RestInvoke<
  PageOperationContract[TId]['input'],
  PageOperationContract[TId]['result']
> {
  return (input, credential: ApiCredential, idempotencyKey) =>
    invokePageOperation(
      operationId,
      input,
      operationContextFromCredential(credential, 'rest', idempotencyKey),
      registry
    );
}

async function invokeCommand<TId extends keyof PageOperationContract, TBody>(
  event: RestEvent,
  registry: ServerOperationRegistry,
  operationId: TId,
  schema: z.ZodType<TBody>,
  mapInput: (
    body: TBody,
    event: RestEvent
  ) => PageOperationContract[TId]['input'],
  mapResult: (result: PageOperationContract[TId]['result']) => Response,
  validateParams?: (event: RestEvent) => Response | undefined
) {
  return invokeRestCommand(
    event,
    registry,
    operationId,
    schema,
    mapInput,
    pageInvoke(registry, operationId),
    'The page operation could not be completed.',
    { validateParams, mapResult }
  );
}

export function handleListPagesRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeRestQuery(
    event,
    registry,
    'page.list',
    (routeEvent) =>
      parseRestInput(
        listPagesInputSchema,
        {
          locale: routeEvent.url.searchParams.get('locale') ?? undefined,
          status: routeEvent.url.searchParams.get('status') ?? undefined,
          translationStatus:
            routeEvent.url.searchParams.get('translationStatus') ?? undefined,
          limit: routeEvent.url.searchParams.get('limit') ?? undefined,
          cursor: routeEvent.url.searchParams.get('cursor') ?? undefined
        },
        'The query does not match the page contract.'
      ),
    pageInvoke(registry, 'page.list'),
    'Pages could not be listed.',
    {
      mapInput: (data) => ({ input: data }),
      mapResult: (result) =>
        result.ok
          ? Response.json({
              pages: result.pages,
              nextCursor: result.nextCursor
            })
          : resultError(result, 'Pages could not be listed.')
    }
  );
}

export function handleReadPageRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeRestQuery(
    event,
    registry,
    'page.read',
    parsePageId,
    pageInvoke(registry, 'page.read'),
    'The page could not be read.',
    {
      mapInput: (data) => ({ pageId: data.id }),
      mapResult: (result) =>
        result.ok
          ? Response.json({ page: result.page })
          : resultError(result, 'The page could not be read.')
    }
  );
}

export function handlePageTranslationStatusRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeRestQuery(
    event,
    registry,
    'page.translation-status',
    (routeEvent) =>
      parseRestInput(
        translationStatusInputSchema,
        { id: routeEvent.params.id ?? '' },
        'The route parameters do not match the page contract.'
      ),
    pageInvoke(registry, 'page.translation-status'),
    'Page translation status could not be read.',
    {
      mapInput: (data) => ({ pageId: data.id }),
      mapResult: (result) =>
        result
          ? Response.json(result)
          : jsonError(404, 'not_found', 'Page not found.')
    }
  );
}

export function handleListPageRevisionsRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeRestQuery(
    event,
    registry,
    'page.list-revisions',
    (routeEvent) =>
      parseRestInput(
        listPageRevisionsInputSchema,
        { pageId: routeEvent.params.id ?? '' },
        'The route parameters do not match the page contract.'
      ),
    pageInvoke(registry, 'page.list-revisions'),
    'Page revisions could not be listed.',
    {
      mapResult: (result) =>
        result.ok
          ? Response.json({ revisions: result.data }, { status: result.status })
          : resultError(result, 'Page revisions could not be listed.')
    }
  );
}

export function handleReadPageRevisionRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeRestQuery(
    event,
    registry,
    'page.read-revision',
    parsePageRevisionParams,
    pageInvoke(registry, 'page.read-revision'),
    'The page revision could not be read.',
    {
      mapResult: (result) =>
        result.ok
          ? Response.json({ revision: result.data }, { status: result.status })
          : resultError(result, 'The page revision could not be read.')
    }
  );
}

export function handlePreviewPageSeoRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeRestQuery(
    event,
    registry,
    'page.preview-seo',
    (routeEvent) =>
      parseRestInput(
        previewSeoInputSchema,
        {
          id: routeEvent.params.id ?? '',
          source: routeEvent.url.searchParams.get('source') ?? undefined
        },
        'The route parameters do not match the page contract.'
      ),
    pageInvoke(registry, 'page.preview-seo'),
    'Page SEO could not be previewed.',
    {
      mapInput: (data) => ({ pageId: data.id, source: data.source }),
      mapResult: (result) =>
        result.ok
          ? Response.json({ preview: result.preview })
          : resultError(result, 'Page SEO could not be previewed.')
    }
  );
}

export function handleValidatePageRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeRestQuery(
    event,
    registry,
    'page.validate',
    async (
      routeEvent
    ): Promise<RestParsed<PageOperationContract['page.validate']['input']>> => {
      const params = parsePageId(routeEvent);
      if (!params.ok) return params;
      const json = parseJsonObject(await routeEvent.request.text());
      if (!json.ok) return { ok: false, response: json.response };
      const parsedBody = validatePageBodySchema.safeParse(json.value);
      if (!parsedBody.success) {
        return {
          ok: false,
          response: jsonError(
            400,
            'invalid_request',
            'The body does not match the page contract.',
            parsedBody.error.flatten()
          )
        };
      }
      return {
        ok: true,
        data: {
          pageId: params.data.id,
          input: { ...parsedBody.data }
        }
      };
    },
    pageInvoke(registry, 'page.validate'),
    'The page could not be validated.',
    {
      mapResult: (result) =>
        result.ok
          ? Response.json(
              { validation: result.validation },
              { status: result.status }
            )
          : resultError(result, 'The page could not be validated.')
    }
  );
}

export function handleCreatePageRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeCommand(
    event,
    registry,
    'page.create',
    createSourcePageBodySchema,
    (body) => ({ input: { ...body } }),
    (result) =>
      result.ok
        ? Response.json(
            {
              page: result.page,
              ...(result.removedMarkup
                ? { removedMarkup: result.removedMarkup }
                : {})
            },
            { status: result.status }
          )
        : resultError(result, 'The page could not be created.')
  );
}

export function handleCreateTranslationRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeCommand(
    event,
    registry,
    'page.translate',
    createTranslationBodySchema,
    (body, routeEvent) => ({
      pageId: routeEvent.params.id ?? '',
      input: { ...body }
    }),
    (result) =>
      result.ok
        ? Response.json({ page: result.page }, { status: result.status })
        : resultError(result, 'The translation could not be created.'),
    invalidPageId
  );
}

/**
 * Whether a page update asks only for validation. It reads a clone, so the
 * body stays unread for the handler that runs.
 */
async function requestsDryRun(request: Request): Promise<boolean> {
  const json = parseJsonObject(await request.clone().text());
  return json.ok && json.value.dryRun === true;
}

export async function handleUpdatePageRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  if (await requestsDryRun(event.request)) {
    // `dryRun: true` validates the draft without saving it. The route
    // authorises page.update, the operation it represents; the registry then
    // checks page.validate's own policy before that operation runs.
    return invokeRestQuery(
      event,
      registry,
      'page.update',
      async (
        routeEvent
      ): Promise<
        RestParsed<PageOperationContract['page.validate']['input']>
      > => {
        const params = parsePageId(routeEvent);
        if (!params.ok) return params;
        const json = parseJsonObject(await routeEvent.request.text());
        if (!json.ok) return { ok: false, response: json.response };
        const parsedBody = updatePageRestBodySchema.safeParse(json.value);
        if (!parsedBody.success) {
          return {
            ok: false,
            response: jsonError(
              400,
              'invalid_request',
              'The body does not match the page contract.',
              parsedBody.error.flatten()
            )
          };
        }
        const { dryRun: _dryRun, ...input } = parsedBody.data;
        return { ok: true, data: { pageId: params.data.id, input } };
      },
      pageInvoke(registry, 'page.validate'),
      'The page could not be validated.',
      {
        mapResult: (result) =>
          result.ok
            ? Response.json(
                { dryRun: true, validation: result.validation },
                { status: result.status }
              )
            : resultError(result, 'The page could not be validated.')
      }
    );
  }
  return invokeCommand(
    event,
    registry,
    'page.update',
    updatePageRestBodySchema,
    (body, routeEvent) => {
      const { dryRun: _dryRun, ...input } = body;
      return {
        pageId: routeEvent.params.id ?? '',
        input,
        lockVersion: body.lockVersion
      };
    },
    (result) =>
      result.ok
        ? Response.json(result.body, { status: result.status })
        : resultError(result, 'The page could not be updated.'),
    invalidPageId
  );
}

export function handleUpdatePagePairRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeCommand(
    event,
    registry,
    'page.update-pair',
    updatePagePairBodySchema,
    (body, routeEvent) =>
      pagePairOperationInput({
        pageGroupId: routeEvent.params.pageGroupId ?? '',
        source: { ...body.source },
        target: { ...body.target },
        intent: 'save',
        reviewDecision: body.reviewDecision,
        acknowledgeRemovedMarkup: body.acknowledgeRemovedMarkup
      }),
    (result) =>
      result.ok
        ? Response.json(result.body, { status: result.status })
        : resultError(result, 'The page pair could not be updated.'),
    invalidPageGroupId
  );
}

export function handlePublishPageRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeCommand(
    event,
    registry,
    'page.publish',
    publishPageBodySchema,
    (body, routeEvent) => ({
      pageId: routeEvent.params.id ?? '',
      input: { ...body },
      lockVersion: body.lockVersion
    }),
    (result) =>
      result.ok
        ? Response.json(result.body, { status: result.status })
        : resultError(result, 'The page could not be published.'),
    invalidPageId
  );
}

export function handlePublishPagePairRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeCommand(
    event,
    registry,
    'page.publish-pair',
    publishPagePairBodySchema,
    (body, routeEvent) =>
      pagePairOperationInput({
        pageGroupId: routeEvent.params.pageGroupId ?? '',
        source: { ...body.source },
        target: { ...body.target },
        intent: body.intent,
        reviewDecision: body.reviewDecision,
        acknowledgeRemovedMarkup: body.acknowledgeRemovedMarkup
      }),
    (result) =>
      result.ok
        ? Response.json(result.body, { status: result.status })
        : resultError(result, 'The page pair could not be published.'),
    invalidPageGroupId
  );
}

export function handleUnpublishPageRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeCommand(
    event,
    registry,
    'page.unpublish',
    pageLockBodySchema,
    (body, routeEvent) => ({
      pageId: routeEvent.params.id ?? '',
      lockVersion: body.lockVersion
    }),
    (result) =>
      result.ok
        ? Response.json(result.data, { status: result.status })
        : resultError(result, 'The page could not be unpublished.'),
    invalidPageId
  );
}

export function handleChangePageSlugRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeCommand(
    event,
    registry,
    'page.change-slug',
    changePageSlugBodySchema,
    (body, routeEvent) => ({
      pageId: routeEvent.params.id ?? '',
      slug: body.slug,
      lockVersion: body.lockVersion
    }),
    (result) =>
      result.ok
        ? Response.json(result.data, { status: result.status })
        : resultError(result, 'The page address could not be changed.'),
    invalidPageId
  );
}

export function handleSchedulePageRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeCommand(
    event,
    registry,
    'page.schedule',
    schedulePageBodySchema,
    (body, routeEvent) => ({
      pageId: routeEvent.params.id ?? '',
      publishAt: body.publishAt,
      lockVersion: body.lockVersion,
      scheduleVersion: body.scheduleVersion,
      ...(body.reviewDecision ? { reviewDecision: body.reviewDecision } : {})
    }),
    (result) =>
      result.ok
        ? Response.json(result.data, { status: result.status })
        : resultError(result, 'The page publication could not be scheduled.'),
    invalidPageId
  );
}

export function handleCancelPageScheduleRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeCommand(
    event,
    registry,
    'page.cancel-schedule',
    cancelPageScheduleBodySchema,
    (body, routeEvent) => ({
      pageId: routeEvent.params.id ?? '',
      lockVersion: body.lockVersion,
      scheduleVersion: body.scheduleVersion
    }),
    (result) =>
      result.ok
        ? Response.json(result.data, { status: result.status })
        : resultError(
            result,
            'The scheduled publication could not be cancelled.'
          ),
    invalidPageId
  );
}

export function handleDeletePageDraftRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeCommand(
    event,
    registry,
    'page.delete-draft',
    pageLockBodySchema,
    (body, routeEvent) => ({
      pageId: routeEvent.params.id ?? '',
      lockVersion: body.lockVersion
    }),
    (result) =>
      result.ok
        ? Response.json(result.data, { status: result.status })
        : resultError(result, 'The page draft could not be deleted.'),
    invalidPageId
  );
}

export function handleRestorePageRevisionRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeCommand(
    event,
    registry,
    'page.restore-revision',
    restorePageRevisionBodySchema,
    (body, routeEvent) => ({
      pageId: routeEvent.params.id ?? '',
      revisionId: routeEvent.params.revisionId ?? '',
      lockVersion: body.lockVersion
    }),
    (result) =>
      result.ok
        ? Response.json(result.data, { status: result.status })
        : resultError(result, 'The page revision could not be restored.'),
    invalidPageRevisionParams
  );
}

export function handleRevertPageRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeCommand(
    event,
    registry,
    'page.revert-to-published',
    pageLockBodySchema,
    (body, routeEvent) => ({
      pageId: routeEvent.params.id ?? '',
      lockVersion: body.lockVersion
    }),
    (result) =>
      result.ok
        ? Response.json(result.data, { status: result.status })
        : resultError(result, 'The page could not be reverted.'),
    invalidPageId
  );
}
