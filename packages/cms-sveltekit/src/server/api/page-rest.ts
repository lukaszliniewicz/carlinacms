import type { z } from 'zod';
import {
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
  translationStatusInputSchema,
  updatePagePairBodySchema,
  updatePageRestBodySchema,
  validatePageBodySchema
} from '@carlinacms/sveltekit/server/api/contracts';
import { parseJsonObject } from '@carlinacms/sveltekit/server/api/auth';
import {
  authorizeRestOperation,
  invokePageOperation,
  operationContextFromCredential,
  pagePairOperationInput,
  type PageOperationContract,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';
import {
  invokeRestCommand,
  parseRestInput,
  restJsonError as jsonError,
  restResultError as resultError,
  type RestRouteEvent
} from '@carlinacms/sveltekit/server/api/rest-handler';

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
    (input, credential, idempotencyKey) =>
      invokePageOperation(
        operationId,
        input,
        operationContextFromCredential(credential, 'rest', idempotencyKey),
        registry
      ),
    'The page operation could not be completed.',
    { validateParams, mapResult }
  );
}

export async function handleListPagesRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  const authorization = await authorizeRestOperation(
    event.request,
    event.getClientAddress(),
    'page.list',
    registry
  );
  if (!authorization.ok) return authorization.response;
  const parsed = listPagesInputSchema.safeParse({
    locale: event.url.searchParams.get('locale') ?? undefined,
    status: event.url.searchParams.get('status') ?? undefined,
    translationStatus:
      event.url.searchParams.get('translationStatus') ?? undefined,
    limit: event.url.searchParams.get('limit') ?? undefined,
    cursor: event.url.searchParams.get('cursor') ?? undefined
  });
  if (!parsed.success) {
    return jsonError(
      400,
      'invalid_request',
      'The query does not match the page contract.',
      parsed.error.flatten()
    );
  }
  const result = await invokePageOperation(
    'page.list',
    { input: parsed.data },
    operationContextFromCredential(authorization.credential, 'rest'),
    registry
  );
  return result.ok
    ? Response.json({
        pages: result.pages,
        nextCursor: result.nextCursor
      })
    : resultError(result, 'Pages could not be listed.');
}

export async function handleReadPageRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  const authorization = await authorizeRestOperation(
    event.request,
    event.getClientAddress(),
    'page.read',
    registry
  );
  if (!authorization.ok) return authorization.response;
  const params = parsePageId(event);
  if (!params.ok) return params.response;
  const result = await invokePageOperation(
    'page.read',
    { pageId: params.data.id },
    operationContextFromCredential(authorization.credential, 'rest'),
    registry
  );
  return result.ok
    ? Response.json({ page: result.page })
    : resultError(result, 'The page could not be read.');
}

export async function handlePageTranslationStatusRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  const authorization = await authorizeRestOperation(
    event.request,
    event.getClientAddress(),
    'page.translation-status',
    registry
  );
  if (!authorization.ok) return authorization.response;
  const parsed = translationStatusInputSchema.safeParse({
    id: event.params.id ?? ''
  });
  if (!parsed.success) {
    return jsonError(
      400,
      'invalid_request',
      'The route parameters do not match the page contract.',
      parsed.error.flatten()
    );
  }
  const result = await invokePageOperation(
    'page.translation-status',
    { pageId: parsed.data.id },
    operationContextFromCredential(authorization.credential, 'rest'),
    registry
  );
  return result
    ? Response.json(result)
    : jsonError(404, 'not_found', 'Page not found.');
}

export async function handleListPageRevisionsRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  const authorization = await authorizeRestOperation(
    event.request,
    event.getClientAddress(),
    'page.list-revisions',
    registry
  );
  if (!authorization.ok) return authorization.response;
  const parsed = listPageRevisionsInputSchema.safeParse({
    pageId: event.params.id ?? ''
  });
  if (!parsed.success) {
    return jsonError(
      400,
      'invalid_request',
      'The route parameters do not match the page contract.',
      parsed.error.flatten()
    );
  }
  const result = await invokePageOperation(
    'page.list-revisions',
    parsed.data,
    operationContextFromCredential(authorization.credential, 'rest'),
    registry
  );
  return result.ok
    ? Response.json({ revisions: result.data }, { status: result.status })
    : resultError(result, 'Page revisions could not be listed.');
}

export async function handleReadPageRevisionRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  const authorization = await authorizeRestOperation(
    event.request,
    event.getClientAddress(),
    'page.read-revision',
    registry
  );
  if (!authorization.ok) return authorization.response;
  const params = parsePageRevisionParams(event);
  if (!params.ok) return params.response;
  const result = await invokePageOperation(
    'page.read-revision',
    params.data,
    operationContextFromCredential(authorization.credential, 'rest'),
    registry
  );
  return result.ok
    ? Response.json({ revision: result.data }, { status: result.status })
    : resultError(result, 'The page revision could not be read.');
}

export async function handlePreviewPageSeoRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  const authorization = await authorizeRestOperation(
    event.request,
    event.getClientAddress(),
    'page.preview-seo',
    registry
  );
  if (!authorization.ok) return authorization.response;
  const parsed = previewSeoInputSchema.safeParse({
    id: event.params.id ?? '',
    source: event.url.searchParams.get('source') ?? undefined
  });
  if (!parsed.success) {
    return jsonError(
      400,
      'invalid_request',
      'The route parameters do not match the page contract.',
      parsed.error.flatten()
    );
  }
  const result = await invokePageOperation(
    'page.preview-seo',
    { pageId: parsed.data.id, source: parsed.data.source },
    operationContextFromCredential(authorization.credential, 'rest'),
    registry
  );
  return result.ok
    ? Response.json({ preview: result.preview })
    : resultError(result, 'Page SEO could not be previewed.');
}

export async function handleValidatePageRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  const authorization = await authorizeRestOperation(
    event.request,
    event.getClientAddress(),
    'page.validate',
    registry
  );
  if (!authorization.ok) return authorization.response;
  const params = parsePageId(event);
  if (!params.ok) return params.response;
  const json = parseJsonObject(await event.request.text());
  if (!json.ok) return json.response;
  const parsedBody = validatePageBodySchema.safeParse(json.value);
  if (!parsedBody.success) {
    return jsonError(
      400,
      'invalid_request',
      'The body does not match the page contract.',
      parsedBody.error.flatten()
    );
  }
  const result = await invokePageOperation(
    'page.validate',
    { pageId: params.data.id, input: { ...parsedBody.data } },
    operationContextFromCredential(authorization.credential, 'rest'),
    registry
  );
  return result.ok
    ? Response.json(
        { validation: result.validation },
        { status: result.status }
      )
    : resultError(result, 'The page could not be validated.');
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
        ? Response.json({ page: result.page }, { status: result.status })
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

export function handleUpdatePageRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeCommand(
    event,
    registry,
    'page.update',
    updatePageRestBodySchema,
    (body, routeEvent) => ({
      pageId: routeEvent.params.id ?? '',
      input: { ...body },
      lockVersion: body.lockVersion
    }),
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
        reviewDecision: body.reviewDecision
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
        reviewDecision: body.reviewDecision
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
