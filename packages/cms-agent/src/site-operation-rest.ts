import type { z } from 'zod';
import {
  getBrandProfileInputSchema,
  inviteUserBodySchema,
  restoreThemeRevisionBodySchema,
  updateBrandProfileBodySchema,
  updateSiteSeoBodySchema,
  updateThemeBodySchema,
  updateUserAccessBodySchema,
  validateThemeInputSchema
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

const resultResponse = (
  result: {
    ok: boolean;
    status: number;
    data?: unknown;
    message?: string;
    details?: unknown;
  },
  fallback: string
) =>
  result.ok
    ? Response.json(result.data, { status: result.status })
    : jsonError(
        result.status,
        result.status === 404
          ? 'not_found'
          : result.status === 409
            ? 'conflict'
            : result.status === 403
              ? 'forbidden'
              : result.status === 503
                ? 'unavailable'
                : 'invalid_request',
        result.message ?? fallback,
        result.details
      );

async function invokeQuery(
  event: RestEvent,
  registry: ServerOperationRegistry,
  operationId: string,
  input: unknown,
  fallback: string
) {
  const authorization = await authorizeRestOperation(
    event.request,
    event.getClientAddress(),
    operationId,
    registry
  );
  if (!authorization.ok) return authorization.response;
  const result = await registry.invoke<any>(
    operationId,
    input,
    operationContextFromCredential(authorization.credential, 'rest')
  );
  return resultResponse(result, fallback);
}

async function invokeCommand(
  event: RestEvent,
  registry: ServerOperationRegistry,
  operationId: string,
  schema: z.ZodType,
  mapInput: (body: Record<string, unknown>, event: RestEvent) => unknown,
  fallback: string
) {
  const authorization = await authorizeRestOperation(
    event.request,
    event.getClientAddress(),
    operationId,
    registry
  );
  if (!authorization.ok) return authorization.response;
  const rawBody = await event.request.text();
  const json = parseJsonObject(rawBody);
  if (!json.ok) return json.response;
  const parsed = schema.safeParse(json.value);
  if (!parsed.success) {
    return jsonError(
      400,
      'invalid_request',
      'The body does not match the operation contract.',
      parsed.error.flatten()
    );
  }
  return idempotentJson(
    event.request,
    authorization.credential,
    rawBody,
    async () => {
      const result = await registry.invoke<any>(
        operationId,
        mapInput(parsed.data as Record<string, unknown>, event),
        operationContextFromCredential(
          authorization.credential,
          'rest',
          event.request.headers.get('idempotency-key') ?? undefined
        )
      );
      return resultResponse(result, fallback);
    }
  );
}

export function handleSiteOverviewRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeQuery(
    event,
    registry,
    'site.overview',
    {},
    'Site overview could not be read.'
  );
}

export function handleReadBrandProfileRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  const parsed = getBrandProfileInputSchema.safeParse({
    locale: event.url.searchParams.get('locale') ?? undefined
  });
  if (!parsed.success) {
    return jsonError(
      400,
      'invalid_request',
      'The query does not match the brand-profile contract.',
      parsed.error.flatten()
    );
  }
  return invokeQuery(
    event,
    registry,
    'brand.read',
    parsed.data,
    'Brand profile could not be read.'
  );
}

export function handleUpdateBrandProfileRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeCommand(
    event,
    registry,
    'brand.update',
    updateBrandProfileBodySchema,
    (body) => body,
    'Brand profile could not be updated.'
  );
}

export function handleReadThemeRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeQuery(
    event,
    registry,
    'theme.read',
    {},
    'Theme could not be read.'
  );
}

export function handleValidateThemeRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return (async () => {
    const authorization = await authorizeRestOperation(
      event.request,
      event.getClientAddress(),
      'theme.validate',
      registry
    );
    if (!authorization.ok) return authorization.response;
    const json = parseJsonObject(await event.request.text());
    if (!json.ok) return json.response;
    const parsed = validateThemeInputSchema.safeParse(json.value);
    if (!parsed.success) {
      return jsonError(
        400,
        'invalid_request',
        'The body does not match the theme-preview contract.',
        parsed.error.flatten()
      );
    }
    const result = await registry.invoke(
      'theme.validate',
      parsed.data,
      operationContextFromCredential(authorization.credential, 'rest')
    );
    return Response.json(result);
  })();
}

export function handleUpdateThemeRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeCommand(
    event,
    registry,
    'theme.update',
    updateThemeBodySchema,
    (body) => body,
    'Theme could not be updated.'
  );
}

export function handleListThemeRevisionsRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeQuery(
    event,
    registry,
    'theme.list-revisions',
    {},
    'Theme revisions could not be listed.'
  );
}

export function handleRestoreThemeRevisionRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeCommand(
    event,
    registry,
    'theme.restore',
    restoreThemeRevisionBodySchema,
    (body, routeEvent) => ({
      ...body,
      revisionId: routeEvent.params.revisionId ?? ''
    }),
    'Theme revision could not be restored.'
  );
}

export function handleReadSiteSeoRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeQuery(
    event,
    registry,
    'site-seo.read',
    {},
    'Site SEO settings could not be read.'
  );
}

export function handleUpdateSiteSeoRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeCommand(
    event,
    registry,
    'site-seo.update',
    updateSiteSeoBodySchema,
    (body) => body,
    'Site SEO settings could not be updated.'
  );
}

export function handleListUsersRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeQuery(
    event,
    registry,
    'user.list',
    {},
    'Users could not be listed.'
  );
}

export function handleInviteUserRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeCommand(
    event,
    registry,
    'user.invite',
    inviteUserBodySchema,
    (body) => body,
    'User could not be invited.'
  );
}

export function handleUpdateUserAccessRest(
  event: RestEvent,
  registry: ServerOperationRegistry
) {
  return invokeCommand(
    event,
    registry,
    'user.update',
    updateUserAccessBodySchema,
    (body, routeEvent) => ({
      userId: routeEvent.params.id ?? '',
      input: body
    }),
    'User access could not be updated.'
  );
}
