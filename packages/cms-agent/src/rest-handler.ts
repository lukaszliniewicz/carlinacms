import type { z } from 'zod';
import {
  parseJsonObject,
  runIdempotentOperation,
  type ApiCredential
} from '@carlinacms/sveltekit/server/api/auth';
import { authorizeRestOperation } from '@carlinacms/agent/operations';
import {
  OperationInvocationError,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';
/**
 * The slice of a SvelteKit request event the REST adapters read. The API
 * router's event carries these fields plus SvelteKit's own, so a handler
 * written against this shape mounts directly on an `ApiRoute`.
 */
export type RestRouteEvent = {
  request: Request;
  url: URL;
  params: Record<string, string | undefined>;
  getClientAddress(): string;
};

/** The result shape the module operation handlers return. */
export type RestOperationResult = {
  ok: boolean;
  status: number;
  data?: unknown;
  body?: unknown;
  message?: string;
  details?: unknown;
};

export type RestParsed<T> =
  { ok: true; data: T } | { ok: false; response: Response };

/**
 * Invoke one registered operation as the authorised credential. Module
 * factories supply this from their own operation contract, in the same way
 * their MCP registration supplies its invoke function.
 */
export type RestInvoke<TInput, TResult> = (
  input: TInput,
  credential: ApiCredential,
  idempotencyKey?: string,
  contextOptions?: { readonly operatorAttested?: true }
) => Promise<TResult>;

export const restJsonError = (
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

/**
 * Runs a REST mutation under its `Idempotency-Key`: the stored answer is
 * replayed for a repeat of the same request, and a different request that
 * reuses the key is refused.
 */
export async function idempotentJson(
  request: Request,
  credential: ApiCredential,
  rawBody: string,
  perform: () => Promise<Response>
) {
  const key = request.headers.get('idempotency-key') ?? undefined;
  if (!key)
    return restJsonError(
      400,
      'missing_idempotency_key',
      'Send an Idempotency-Key header for every mutation.'
    );
  const result = await runIdempotentOperation(
    credential,
    key,
    `${request.method}\n${new URL(request.url).pathname}\n${rawBody}`,
    async () => {
      const response = await perform();
      const body = await response
        .clone()
        .json()
        .catch(() => ({
          error: {
            code: 'invalid_response',
            message: 'Operation returned a non-JSON response.'
          }
        }));
      return { status: response.status, body };
    },
    request.signal
  );
  if (!result.ok)
    return restJsonError(result.status, result.code, result.message);
  return Response.json(result.body, {
    status: result.status,
    headers: result.replayed ? { 'Idempotency-Replayed': 'true' } : undefined
  });
}

export const restResultError = (
  result: RestOperationResult,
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
  return restJsonError(
    result.status,
    result.status === 404
      ? 'not_found'
      : result.status === 409
        ? 'conflict'
        : result.status === 422
          ? 'validation_failed'
          : result.status === 403
            ? 'forbidden'
            : 'invalid_request',
    message,
    result.details ?? body
  );
};

function isRestOperationResult(value: unknown): value is RestOperationResult {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return typeof record.ok === 'boolean' && typeof record.status === 'number';
}

function defaultRestResultResponse(result: unknown, fallback: string) {
  if (!isRestOperationResult(result)) {
    return restJsonError(
      500,
      'operation_failed',
      'The operation returned an unexpected result.'
    );
  }
  return result.ok
    ? Response.json(result.data ?? result.body ?? {}, {
        status: result.status
      })
    : restResultError(result, fallback);
}

function operationErrorResponse(error: OperationInvocationError) {
  return restJsonError(error.status, error.code, error.message);
}

/** Validate route parameters or query values against an input schema. */
export function parseRestInput<T>(
  schema: z.ZodType<T>,
  values: Record<string, unknown>,
  message: string
): RestParsed<T> {
  const parsed = schema.safeParse(values);
  return parsed.success
    ? { ok: true, data: parsed.data }
    : {
        ok: false,
        response: restJsonError(
          400,
          'invalid_request',
          message,
          parsed.error.flatten()
        )
      };
}

async function parseRestBody<T>(
  event: RestRouteEvent,
  schema: z.ZodType<T>,
  message: string
): Promise<
  { ok: true; rawBody: string; data: T } | { ok: false; response: Response }
> {
  const rawBody = await event.request.text();
  const json = parseJsonObject(rawBody);
  if (!json.ok) return json;
  const parsed = schema.safeParse(json.value);
  if (!parsed.success) {
    return {
      ok: false,
      response: restJsonError(
        400,
        'invalid_request',
        message,
        parsed.error.flatten()
      )
    };
  }
  return { ok: true, rawBody, data: parsed.data };
}

/**
 * Authorise, parse the route or query input, invoke the operation and map
 * its result to a response. Authorisation runs first, so an unauthenticated
 * or under-scoped request is refused before its input is read.
 */
export async function invokeRestQuery<TParsed, TInput, TResult>(
  event: RestRouteEvent,
  registry: ServerOperationRegistry,
  operationId: string,
  parseInput: (
    event: RestRouteEvent
  ) => RestParsed<TParsed> | Promise<RestParsed<TParsed>>,
  invoke: RestInvoke<TInput, TResult>,
  fallback: string,
  options: {
    readonly mapInput?: (parsed: TParsed, event: RestRouteEvent) => TInput;
    readonly mapResult?: (result: TResult) => Response;
  } = {}
): Promise<Response> {
  const authorization = await authorizeRestOperation(
    event.request,
    event.getClientAddress(),
    operationId,
    registry
  );
  if (!authorization.ok) return authorization.response;
  const parsed = await parseInput(event);
  if (!parsed.ok) return parsed.response;
  try {
    const input = options.mapInput
      ? options.mapInput(parsed.data, event)
      : (parsed.data as unknown as TInput);
    const result = await invoke(input, authorization.credential, undefined);
    return options.mapResult
      ? options.mapResult(result)
      : defaultRestResultResponse(result, fallback);
  } catch (cause) {
    if (cause instanceof OperationInvocationError) {
      return operationErrorResponse(cause);
    }
    throw cause;
  }
}

/**
 * Authorise, validate the route parameters, parse and validate the body,
 * then invoke the operation inside the idempotency envelope. The
 * `Idempotency-Key` header travels in the operation context, and
 * `lockVersion` stays in the mapped input, where the operation reads it.
 */
export async function invokeRestCommand<TBody, TInput, TResult>(
  event: RestRouteEvent,
  registry: ServerOperationRegistry,
  operationId: string,
  schema: z.ZodType<TBody>,
  mapInput: (body: TBody, event: RestRouteEvent) => TInput,
  invoke: RestInvoke<TInput, TResult>,
  fallback: string,
  options: {
    readonly validateParams?: (event: RestRouteEvent) => Response | undefined;
    readonly mapResult?: (result: TResult) => Response;
    /** Context facts the adapter established before invoking, such as attestation. */
    readonly contextOptions?: { readonly operatorAttested?: true };
  } = {}
): Promise<Response> {
  const authorization = await authorizeRestOperation(
    event.request,
    event.getClientAddress(),
    operationId,
    registry
  );
  if (!authorization.ok) return authorization.response;
  const invalidParams = options.validateParams?.(event);
  if (invalidParams) return invalidParams;
  const parsed = await parseRestBody(
    event,
    schema,
    'The body does not match the operation contract.'
  );
  if (!parsed.ok) return parsed.response;
  return idempotentJson(
    event.request,
    authorization.credential,
    parsed.rawBody,
    async () => {
      try {
        const result = await invoke(
          mapInput(parsed.data, event),
          authorization.credential,
          event.request.headers.get('idempotency-key') ?? undefined,
          options.contextOptions
        );
        return options.mapResult
          ? options.mapResult(result)
          : defaultRestResultResponse(result, fallback);
      } catch (cause) {
        if (cause instanceof OperationInvocationError) {
          return operationErrorResponse(cause);
        }
        throw cause;
      }
    }
  );
}
