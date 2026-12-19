import { z } from 'zod';
import { idempotencyKeySchema } from '@carlinacms/sveltekit/server/api/contracts';
import { opaqueString, tokenPattern } from '@carlinacms/agent/mcp/schemas';

const IANA_TIMEZONES = new Set(
  typeof Intl.supportedValuesOf === 'function'
    ? Intl.supportedValuesOf('timeZone')
    : ['UTC', 'Europe/Warsaw']
);

// The shared key format, narrowed to the token start the Calendar service
// requires of its request identities.
const idempotencyKey = idempotencyKeySchema.refine((value) =>
  /^[A-Za-z0-9]/u.test(value)
);

function token(maximum: number) {
  return z.string().min(1).max(maximum).regex(tokenPattern);
}

const timezone = opaqueString(64).refine(
  (value) =>
    IANA_TIMEZONES.has(value) &&
    Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions()
      .timeZone === value
);

const connectionId = token(36);
const lockVersion = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const listLimit = z.number().int().min(1).max(200);
const direction = z.enum(['import', 'export', 'bidirectional']);

export const calendarMcpInputSchemas = {
  'calendar.connection.list': z.strictObject({
    limit: listLimit.optional()
  }),
  'calendar.connection.read': z.strictObject({ connectionId }),
  'calendar.connection.create': z.strictObject({
    code: token(64),
    idempotencyKey
  }),
  'calendar.connection.update': z.strictObject({
    connectionId,
    label: opaqueString(255),
    direction,
    timezone,
    stalenessThresholdSeconds: z.number().int().min(300).max(2_592_000),
    lockVersion,
    idempotencyKey
  }),
  'calendar.connection.set-state': z.strictObject({
    connectionId,
    state: z.enum(['active', 'paused', 'revoked']),
    lockVersion,
    idempotencyKey,
    operatorAttested: z.literal(true)
  }),
  'calendar.connection.refresh': z.strictObject({
    connectionId,
    idempotencyKey
  }),
  'calendar.channel.list': z.strictObject({}),
  'calendar.event.list': z.strictObject({
    connectionId,
    limit: listLimit.optional()
  }),
  'calendar.publication.list': z.strictObject({
    connectionId,
    limit: listLimit.optional()
  })
} as const;

export type CalendarMcpOperationId = keyof typeof calendarMcpInputSchemas;
