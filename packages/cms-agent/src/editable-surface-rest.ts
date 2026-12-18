import {
  editableSurfaceMutationBodySchema,
  getEditableSurfaceInputSchema,
  listEditableSurfacesInputSchema
} from '@carlinacms/sveltekit/server/api/contracts';
import { idempotentJson } from '@carlinacms/agent/rest-handler';
import { parseJsonObject } from '@carlinacms/sveltekit/server/api/auth';
import { authorizeRestOperation } from '@carlinacms/agent/operations';
import {
  operationContextFromCredential,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';

type RestEvent = {
  request: Request;
  url: URL;
  params: Record<string, string | undefined>;
  getClientAddress(): string;
};

const jsonError = (
  status: number,
  code: string,
  message: string,
  details?: unknown
) =>
  Response.json(
    {
      error: {
        code,
        message,
        ...(details === undefined ? {} : { details })
      }
    },
    { status }
  );

const resultError = (
  result: {
    status: number;
    message?: string;
    details?: unknown;
    body?: unknown;
  },
  fallback: string
) => {
  const body = result.body;
  const message =
    result.message ??
    (body &&
    typeof body === 'object' &&
    'message' in body &&
    typeof body.message === 'string'
      ? body.message
      : fallback);
  return jsonError(
    result.status,
    result.status === 404
      ? 'not_found'
      : result.status === 409
        ? 'conflict'
        : result.status === 422
          ? 'validation_failed'
          : 'invalid_request',
    message,
    result.details ?? body
  );
};

const surfaceParams = (event: RestEvent) => ({
  pageId: String(event.params.id ?? ''),
  surfaceId: String(event.params.surfaceId ?? '')
});

const parseSurfaceParams = (event: RestEvent) => {
  const parsed = getEditableSurfaceInputSchema.safeParse(surfaceParams(event));
  return parsed.success
    ? { ok: true as const, data: parsed.data }
    : {
        ok: false as const,
        response: jsonError(
          400,
          'invalid_request',
          'The route parameters do not match the editable-surface contract.',
          parsed.error.flatten()
        )
      };
};

export async function handleListEditableSurfacesRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  const authorization = await authorizeRestOperation(
    event.request,
    event.getClientAddress(),
    'editable-surface.list',
    registry
  );
  if (!authorization.ok) return authorization.response;
  const parsed = listEditableSurfacesInputSchema.safeParse({
    pageId: event.url.searchParams.get('pageId') ?? undefined
  });
  if (!parsed.success) {
    return jsonError(
      400,
      'invalid_request',
      'The query does not match the editable-surface contract.',
      parsed.error.flatten()
    );
  }
  const result = await registry.invoke<any>(
    'editable-surface.list',
    parsed.data,
    operationContextFromCredential(authorization.credential, 'rest')
  );
  return result.ok
    ? Response.json({
        ...(result.page ? { page: result.page } : {}),
        surfaces: result.surfaces
      })
    : resultError(result, 'Editable surfaces could not be listed.');
}

async function authorizeSurfaceQuery(
  event: RestEvent,
  registry: ServerOperationRegistry,
  operationId: 'editable-surface.read' | 'editable-surface.translation-status'
) {
  const authorization = await authorizeRestOperation(
    event.request,
    event.getClientAddress(),
    operationId,
    registry
  );
  if (!authorization.ok) return authorization;
  const params = parseSurfaceParams(event);
  if (!params.ok) return params;
  const result = await registry.invoke<any>(
    operationId,
    params.data,
    operationContextFromCredential(authorization.credential, 'rest')
  );
  return { ok: true as const, result };
}

export async function handleReadEditableSurfaceRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  const invocation = await authorizeSurfaceQuery(
    event,
    registry,
    'editable-surface.read'
  );
  if (!invocation.ok) return invocation.response;
  return invocation.result.ok
    ? Response.json({
        page: invocation.result.page,
        surface: invocation.result.surface,
        content: invocation.result.content
      })
    : resultError(invocation.result, 'The editable surface could not be read.');
}

export async function handleEditableSurfaceTranslationStatusRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  const invocation = await authorizeSurfaceQuery(
    event,
    registry,
    'editable-surface.translation-status'
  );
  if (!invocation.ok) return invocation.response;
  return invocation.result.ok
    ? Response.json({
        page: invocation.result.page,
        surface: invocation.result.surface,
        translation: invocation.result.translation
      })
    : resultError(
        invocation.result,
        'Editable-surface translation status could not be read.'
      );
}

async function parseSurfaceMutation(event: RestEvent) {
  const rawBody = await event.request.text();
  const json = parseJsonObject(rawBody);
  if (!json.ok) return json;
  const parsed = editableSurfaceMutationBodySchema.safeParse(json.value);
  if (!parsed.success) {
    return {
      ok: false as const,
      response: jsonError(
        400,
        'invalid_request',
        'The body does not match the editable-surface contract.',
        parsed.error.flatten()
      )
    };
  }
  const params = parseSurfaceParams(event);
  if (!params.ok) return params;
  return {
    ok: true as const,
    rawBody,
    input: {
      ...params.data,
      ...parsed.data
    }
  };
}

export async function handleValidateEditableSurfaceRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  const authorization = await authorizeRestOperation(
    event.request,
    event.getClientAddress(),
    'editable-surface.validate',
    registry
  );
  if (!authorization.ok) return authorization.response;
  const parsed = await parseSurfaceMutation(event);
  if (!parsed.ok) return parsed.response;
  const result = await registry.invoke<any>(
    'editable-surface.validate',
    parsed.input,
    operationContextFromCredential(authorization.credential, 'rest')
  );
  return result.ok
    ? Response.json(
        {
          surfaceId: result.surfaceId,
          validation: result.validation
        },
        { status: result.status }
      )
    : resultError(result, 'The editable surface could not be validated.');
}

export async function handleUpdateEditableSurfaceRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  const authorization = await authorizeRestOperation(
    event.request,
    event.getClientAddress(),
    'editable-surface.update',
    registry
  );
  if (!authorization.ok) return authorization.response;
  const parsed = await parseSurfaceMutation(event);
  if (!parsed.ok) return parsed.response;
  return idempotentJson(
    event.request,
    authorization.credential,
    parsed.rawBody,
    async () => {
      const result = await registry.invoke<any>(
        'editable-surface.update',
        parsed.input,
        operationContextFromCredential(
          authorization.credential,
          'rest',
          event.request.headers.get('idempotency-key') ?? undefined
        )
      );
      return result.ok
        ? Response.json(result.body, {
            status: result.status
          })
        : resultError(result, 'The editable surface could not be updated.');
    }
  );
}
