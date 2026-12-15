import { createHash } from 'node:crypto';

import type { PaymentsClaimRefundDispatchInput } from './contracts';
import {
  PAYMENTS_MAX_CORRELATION_ID,
  PAYMENTS_MAX_IDEMPOTENCY_KEY
} from './contracts';

export const PAYMENTS_REFUND_DISPATCH_ACTION = 'payments.refund.dispatch';

export interface NormalizedPaymentsRefundDispatch {
  readonly refundId: string;
  readonly settlementId: string;
  readonly providerKey: string;
  readonly executionScope: string;
  readonly requestId: string;
  readonly correlationId: string;
}

export type PaymentsRefundDispatchEvidence = Omit<
  NormalizedPaymentsRefundDispatch,
  'requestId' | 'correlationId'
>;

const FIELDS = [
  'refundId',
  'settlementId',
  'providerKey',
  'executionScope',
  'requestId',
  'correlationId'
] as const;
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

function token(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(value)
  );
}

/** Reject inherited, accessor, symbol, missing, and surplus command fields. */
export function normalizePaymentsRefundDispatchInput(
  input: PaymentsClaimRefundDispatchInput | unknown
): NormalizedPaymentsRefundDispatch | null {
  try {
    if (
      input === null ||
      typeof input !== 'object' ||
      (Object.getPrototypeOf(input) !== Object.prototype &&
        Object.getPrototypeOf(input) !== null)
    )
      return null;
    const keys = Reflect.ownKeys(input);
    if (
      keys.length !== FIELDS.length ||
      keys.some((key) => !FIELDS.includes(key as (typeof FIELDS)[number]))
    )
      return null;
    const fields = Object.getOwnPropertyDescriptors(input) as Record<
      string,
      PropertyDescriptor | undefined
    >;
    if (
      FIELDS.some(
        (key) => !fields[key]?.enumerable || !('value' in fields[key])
      )
    )
      return null;
    const value = Object.fromEntries(
      FIELDS.map((key) => [key, fields[key]!.value])
    ) as unknown as NormalizedPaymentsRefundDispatch;
    if (
      typeof value.refundId !== 'string' ||
      !UUID_V4.test(value.refundId) ||
      typeof value.settlementId !== 'string' ||
      !UUID_V4.test(value.settlementId) ||
      !token(value.providerKey, 64) ||
      !token(value.executionScope, 64) ||
      !token(value.requestId, PAYMENTS_MAX_IDEMPOTENCY_KEY) ||
      !token(value.correlationId, PAYMENTS_MAX_CORRELATION_ID)
    )
      return null;
    return Object.freeze(value);
  } catch {
    return null;
  }
}

/** Commits to the dispatch identity and adapter execution scope. */
export function createPaymentsRefundDispatchFingerprint(
  evidence: PaymentsRefundDispatchEvidence
): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        PAYMENTS_REFUND_DISPATCH_ACTION,
        evidence.refundId,
        evidence.settlementId,
        evidence.providerKey,
        evidence.executionScope
      ]),
      'utf8'
    )
    .digest('hex');
}
