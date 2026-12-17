import { z } from 'zod';

export const toolErrorSchema = z
  .object({
    code: z.string(),
    message: z.string(),
    status: z.number().int(),
    retryable: z.boolean(),
    details: z.unknown().optional()
  })
  .strict();

export const toolEnvelopeSchema = z
  .object({
    ok: z.boolean(),
    data: z.unknown().optional(),
    error: toolErrorSchema.optional(),
    meta: z
      .object({
        replayed: z.boolean().optional(),
        nextCursor: z.string().nullable().optional()
      })
      .strict()
      .optional()
  })
  .strict();

export type ToolEnvelope = z.infer<typeof toolEnvelopeSchema>;

export const readableAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false
} as const;
export const additiveAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false
} as const;
export const updateAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
  openWorldHint: false
} as const;
export const publishAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
  openWorldHint: true
} as const;
export const externalReadableAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true
} as const;
export const externalAdditiveAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true
} as const;

function jsonValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function success(
  data: unknown,
  meta?: ToolEnvelope['meta']
): ToolEnvelope {
  return { ok: true, data: jsonValue(data), ...(meta ? { meta } : {}) };
}

/**
 * Whether a conflict can clear when the call is made again: the target
 * changed after the caller read it (a stale lock, schedule or configuration
 * version), so reading it again and resending, with a fresh idempotency key
 * as every write needs, can succeed. Such conflicts
 * carry a code whose last part ends in `changed` or `changed_elsewhere`.
 * Every other 409 is a refusal that repeats however often the call is sent:
 * an address or name already in use, a state that does not allow the
 * change, a reused idempotency key, or a bare `conflict` the server does not
 * tell apart. Busy and unavailable answers are 429 and 5xx, not 409.
 */
export function isTransientConflictCode(code: string) {
  const last = code.slice(code.lastIndexOf('.') + 1);
  return /(?:^|_)changed(?:_elsewhere)?$/u.test(last);
}

/** Whether an agent may make the same call again, after reading again for a changed target. */
export function retryableFailure(status: number, code: string) {
  if (status === 409) return isTransientConflictCode(code);
  // A workflow the installation has not enabled, or no database at all,
  // stays so until someone changes the installation.
  if (code === 'disabled' || code.endsWith('database_not_configured'))
    return false;
  return status === 429 || status >= 500;
}

/** The stable code a service result carries, at the top level or in its details. */
export function resultCode(result: unknown): string | undefined {
  if (!result || typeof result !== 'object') return undefined;
  if ('code' in result && typeof result.code === 'string') return result.code;
  const details = 'details' in result ? result.details : undefined;
  return details &&
    typeof details === 'object' &&
    'code' in details &&
    typeof details.code === 'string'
    ? details.code
    : undefined;
}

export function failure(
  status: number,
  message: string,
  details?: unknown,
  code?: string
): ToolEnvelope {
  const resolvedCode =
    code ??
    resultCode({ details }) ??
    (status === 404
      ? 'not_found'
      : status === 409
        ? 'conflict'
        : status === 403
          ? 'insufficient_scope'
          : status === 422
            ? 'validation_failed'
            : status >= 500
              ? 'server_error'
              : 'invalid_request');
  return {
    ok: false,
    error: {
      code: resolvedCode,
      message,
      status,
      retryable: retryableFailure(status, resolvedCode),
      ...(details === undefined ? {} : { details: jsonValue(details) })
    }
  };
}

export function toolResult(envelope: ToolEnvelope) {
  return {
    content: [
      { type: 'text' as const, text: JSON.stringify(envelope, null, 2) }
    ],
    structuredContent: envelope,
    ...(!envelope.ok ? { isError: true } : {})
  };
}

export function messageFrom(value: unknown, fallback: string) {
  if (
    value &&
    typeof value === 'object' &&
    'message' in value &&
    typeof value.message === 'string'
  )
    return value.message;
  return fallback;
}
