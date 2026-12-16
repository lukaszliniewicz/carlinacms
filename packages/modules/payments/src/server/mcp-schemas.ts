import { z } from 'zod';
import {
  PAYMENTS_MAX_CORRELATION_ID,
  PAYMENTS_MAX_IDEMPOTENCY_KEY,
  PAYMENTS_MAX_MINOR,
  PAYMENTS_MAX_OWNER_REFERENCE,
  PAYMENTS_MAX_PROVIDER_REFERENCE
} from './contracts';

// Mirrors the service validators in service.ts: UUIDv4 ids, the token
// grammar and length caps, positive safe-integer minor amounts and
// three-letter currency codes.
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const UTC_TIMESTAMP =
  /^(?:[1-9]\d{3})-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?Z$/u;

function token(maximum: number) {
  return z.string().min(1).max(maximum).regex(TOKEN);
}

const id = z.string().regex(UUID_V4);
const requestId = token(PAYMENTS_MAX_IDEMPOTENCY_KEY);
const correlationId = token(PAYMENTS_MAX_CORRELATION_ID);
const providerKey = token(64);
// The pattern allows 31 days in every month; the date must also exist, or
// 31 February would become 3 March on conversion.
const utcTimestamp = z
  .string()
  .regex(UTC_TIMESTAMP)
  .refine((value) => {
    const parsed = new Date(value);
    return (
      Number.isFinite(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === value.slice(0, 10)
    );
  }, 'The date does not exist.');

const money = {
  amountMinor: z.number().int().min(1).max(PAYMENTS_MAX_MINOR),
  currency: z.string().regex(/^[A-Z]{3}$/u)
};

export const paymentsMcpInputSchemas = {
  'payments.obligation.read': z.strictObject({
    obligationId: id
  }),
  'payments.obligation.create': z
    .strictObject({
      ownerReference: token(PAYMENTS_MAX_OWNER_REFERENCE),
      kind: z.enum(['deposit', 'balance', 'custom']),
      ...money,
      // Capability-backed provisioning evidence; the service requires the
      // deadline exactly when the owner request hash is present.
      ownerRequestHash: z
        .string()
        .regex(/^[0-9a-f]{64}$/u)
        .optional(),
      provisioningDeadlineAt: utcTimestamp.optional(),
      dueAt: utcTimestamp.optional(),
      expiresAt: utcTimestamp.optional(),
      requestId,
      correlationId
    })
    .refine(
      (value) =>
        (value.ownerRequestHash === undefined) ===
          (value.provisioningDeadlineAt === undefined) &&
        (value.dueAt === undefined ||
          value.expiresAt === undefined ||
          Date.parse(value.dueAt) <= Date.parse(value.expiresAt))
    ),
  'payments.collection-attempt.begin': z.strictObject({
    obligationId: id,
    providerKey,
    // The provider idempotency key is domain evidence the service hashes;
    // it stays in the input. The invocation key is `requestId`.
    idempotencyKey: token(PAYMENTS_MAX_IDEMPOTENCY_KEY),
    ...money,
    requestId,
    correlationId
  }),
  'payments.refund.request': z.strictObject({
    settlementId: id,
    ...money,
    providerRefundReference: token(PAYMENTS_MAX_PROVIDER_REFERENCE).optional(),
    requestId,
    correlationId,
    operatorAttested: z.literal(true)
  }),
  'payments.dispute.record': z.strictObject({
    settlementId: id,
    providerKey,
    providerDisputeReference: token(PAYMENTS_MAX_PROVIDER_REFERENCE),
    state: z.enum(['open', 'won', 'lost', 'withdrawn']),
    ...money,
    requestId,
    correlationId
  }),
  'payments.obligation.cancel': z.strictObject({
    obligationId: id,
    ownerReference: token(PAYMENTS_MAX_OWNER_REFERENCE),
    // The service rejects lock versions beyond signed 32-bit storage.
    lockVersion: z.number().int().min(1).max(2_147_483_646),
    requestId,
    correlationId
  })
} as const;

export type PaymentsMcpOperationId = keyof typeof paymentsMcpInputSchemas;
