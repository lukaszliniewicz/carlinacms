import { defineCapability } from '@carlinacms/core/capabilities';
import {
  normalizePaymentCollectionStopRequest,
  type PaymentCollectionStopRequest
} from './payment-collection-stop';

export interface PaymentAttemptResolutionRequest {
  readonly attemptId: string;
  readonly obligationId: string;
  readonly providerKey: string;
  readonly providerAttemptReference: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly idempotencyKey: string;
  readonly correlationId: string;
}
export interface PaymentAttemptResolutionProof extends PaymentAttemptResolutionRequest {
  readonly outcome: 'closed' | 'settled';
  readonly providerSettlementReference: string | null;
}
export type PaymentAttemptResolutionResult =
  | { readonly ok: true; readonly proof: PaymentAttemptResolutionProof }
  | {
      readonly ok: false;
      readonly code: 'invalid-input' | 'conflict' | 'unavailable';
    };
/** Trusted installation adapter. A missing reference must never recreate collection. */
export interface PaymentAttemptResolutionContract {
  resolveAttempt(
    request: PaymentAttemptResolutionRequest
  ): Promise<PaymentAttemptResolutionResult>;
}
export interface PaymentCollectionResolutionProof extends PaymentCollectionStopRequest {
  readonly proofVersion: 'payment-collection-resolution-v1';
  readonly stoppedAt: string;
  readonly resolvedAt: string;
  readonly attemptsHash: string;
}
export type PaymentCollectionResolutionResult =
  | { readonly ok: true; readonly proof: PaymentCollectionResolutionProof }
  | {
      readonly ok: false;
      readonly code: 'invalid-input' | 'not-found' | 'conflict' | 'unavailable';
    };
/** Terminal provider and ledger evidence; never a refund or reservation cancellation receipt. */
export interface PaymentCollectionResolutionContract {
  resolveCollection(
    request: PaymentCollectionStopRequest
  ): Promise<PaymentCollectionResolutionResult>;
}
const requestKeys = [
  'attemptId',
  'obligationId',
  'providerKey',
  'providerAttemptReference',
  'amountMinor',
  'currency',
  'idempotencyKey',
  'correlationId'
] as const;
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const token = (value: unknown, max: number): value is string =>
  typeof value === 'string' &&
  value.length <= max &&
  /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(value);
function fields(
  value: unknown,
  keys: readonly string[]
): Record<string, unknown> | null {
  if (
    !value ||
    typeof value !== 'object' ||
    Object.getPrototypeOf(value) !== Object.prototype ||
    Reflect.ownKeys(value).length !== keys.length
  )
    return null;
  const result: Record<string, unknown> = {};
  for (const key of keys) {
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (!field?.enumerable || !Object.hasOwn(field, 'value')) return null;
    result[key] = field.value;
  }
  return result;
}
const instant = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(value) &&
  new Date(value).toISOString() === value;
export function normalizePaymentAttemptResolutionRequest(
  value: unknown
): PaymentAttemptResolutionRequest | null {
  try {
    const row = fields(value, requestKeys);
    if (
      !row ||
      typeof row.attemptId !== 'string' ||
      !uuid.test(row.attemptId) ||
      typeof row.obligationId !== 'string' ||
      !uuid.test(row.obligationId) ||
      !token(row.providerKey, 64) ||
      !token(row.providerAttemptReference, 191) ||
      !Number.isSafeInteger(row.amountMinor) ||
      (row.amountMinor as number) <= 0 ||
      typeof row.currency !== 'string' ||
      !/^[A-Z]{3}$/u.test(row.currency) ||
      !token(row.idempotencyKey, 128) ||
      !token(row.correlationId, 120)
    )
      return null;
    return Object.freeze(row as unknown as PaymentAttemptResolutionRequest);
  } catch {
    return null;
  }
}
export function normalizePaymentAttemptResolutionProof(
  value: unknown,
  expected: PaymentAttemptResolutionRequest
): PaymentAttemptResolutionProof | null {
  try {
    const row = fields(value, [
      ...requestKeys,
      'outcome',
      'providerSettlementReference'
    ]);
    const request = normalizePaymentAttemptResolutionRequest(expected);
    if (!row || !request) return null;
    const echo = Object.fromEntries(requestKeys.map((key) => [key, row[key]]));
    if (
      JSON.stringify(normalizePaymentAttemptResolutionRequest(echo)) !==
        JSON.stringify(request) ||
      (row.outcome !== 'closed' && row.outcome !== 'settled') ||
      (row.outcome === 'closed'
        ? row.providerSettlementReference !== null
        : !token(row.providerSettlementReference, 191))
    )
      return null;
    return Object.freeze({
      ...request,
      outcome: row.outcome,
      providerSettlementReference: row.providerSettlementReference as
        string | null
    });
  } catch {
    return null;
  }
}
export function normalizePaymentCollectionResolutionProof(
  value: unknown,
  expected: PaymentCollectionStopRequest
): PaymentCollectionResolutionProof | null {
  try {
    const row = fields(value, [
      'cancellationId',
      'bindings',
      'correlationId',
      'proofVersion',
      'stoppedAt',
      'resolvedAt',
      'attemptsHash'
    ]);
    const request = normalizePaymentCollectionStopRequest(expected);
    if (
      !row ||
      !request ||
      row.proofVersion !== 'payment-collection-resolution-v1' ||
      !instant(row.stoppedAt) ||
      !instant(row.resolvedAt) ||
      row.resolvedAt < row.stoppedAt ||
      typeof row.attemptsHash !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(row.attemptsHash)
    )
      return null;
    const echo = normalizePaymentCollectionStopRequest({
      cancellationId: row.cancellationId,
      bindings: row.bindings,
      correlationId: row.correlationId
    });
    if (JSON.stringify(echo) !== JSON.stringify(request)) return null;
    return Object.freeze({
      ...request,
      proofVersion: 'payment-collection-resolution-v1',
      stoppedAt: row.stoppedAt,
      resolvedAt: row.resolvedAt,
      attemptsHash: row.attemptsHash
    });
  } catch {
    return null;
  }
}
export const paymentAttemptResolutionCapability =
  defineCapability<PaymentAttemptResolutionContract>({
    id: 'payments.attempt-resolution',
    version: 1,
    description:
      'Resolve an existing referenced provider attempt without recreating collection.'
  });
export const paymentCollectionResolutionCapability =
  defineCapability<PaymentCollectionResolutionContract>({
    id: 'payments.collection-resolution',
    version: 1,
    description:
      'Durably resolve all attempts under a complete collection-stop manifest, without refund or reservation cancellation.'
  });
