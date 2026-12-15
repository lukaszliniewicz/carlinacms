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

export function failure(
  status: number,
  message: string,
  details?: unknown,
  code?: string
): ToolEnvelope {
  const resolvedCode =
    code ??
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
      retryable:
        resolvedCode !== 'idempotency_conflict' &&
        (status === 409 || status === 429 || status >= 500),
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
