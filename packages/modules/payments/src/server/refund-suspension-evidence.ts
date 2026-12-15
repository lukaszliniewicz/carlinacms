import { createHash } from 'node:crypto';

import type { PaymentsSuspendRefundInput } from './contracts';
import {
  PAYMENTS_MAX_CORRELATION_ID,
  PAYMENTS_MAX_IDEMPOTENCY_KEY,
  PAYMENTS_MAX_MINOR,
  PAYMENTS_MAX_PROVIDER_REFERENCE
} from './contracts';

export const PAYMENTS_REFUND_SUSPENSION_ACTION = 'payments.refund.suspend';

export interface NormalizedPaymentsRefundSuspension {
  readonly refundId: string;
  readonly settlementId: string;
  readonly providerKey: string;
  readonly providerRefundReference: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly observedState: 'pending' | 'action-required';
  readonly evidenceHash: string;
  readonly completionRequestId: string;
  readonly completionEvidenceHash: string;
  readonly requestId: string;
  readonly correlationId: string;
}

export type PaymentsRefundSuspensionEvidence = Omit<
  NormalizedPaymentsRefundSuspension,
  'requestId' | 'correlationId'
>;

const FIELDS = [
  'refundId',
  'settlementId',
  'providerKey',
  'providerRefundReference',
  'amountMinor',
  'currency',
  'observedState',
  'evidenceHash',
  'completionRequestId',
  'completionEvidenceHash',
  'requestId',
  'correlationId'
] as const;
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const SHA256 = /^[0-9a-f]{64}$/u;

function token(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(value)
  );
}

/** Reject inherited, accessor, symbol, missing, and surplus command fields. */
export function normalizePaymentsRefundSuspensionInput(
  input: PaymentsSuspendRefundInput | unknown
): NormalizedPaymentsRefundSuspension | null {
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
    ) as unknown as NormalizedPaymentsRefundSuspension;
    if (
      typeof value.refundId !== 'string' ||
      !UUID_V4.test(value.refundId) ||
      typeof value.settlementId !== 'string' ||
      !UUID_V4.test(value.settlementId) ||
      !token(value.providerKey, 64) ||
      !token(value.providerRefundReference, PAYMENTS_MAX_PROVIDER_REFERENCE) ||
      typeof value.amountMinor !== 'number' ||
      !Number.isSafeInteger(value.amountMinor) ||
      value.amountMinor <= 0 ||
      value.amountMinor > PAYMENTS_MAX_MINOR ||
      typeof value.currency !== 'string' ||
      !/^[A-Z]{3}$/u.test(value.currency) ||
      (value.observedState !== 'pending' &&
        value.observedState !== 'action-required') ||
      typeof value.evidenceHash !== 'string' ||
      !SHA256.test(value.evidenceHash) ||
      !token(value.completionRequestId, PAYMENTS_MAX_IDEMPOTENCY_KEY) ||
      typeof value.completionEvidenceHash !== 'string' ||
      !SHA256.test(value.completionEvidenceHash) ||
      !token(value.requestId, PAYMENTS_MAX_IDEMPOTENCY_KEY) ||
      value.completionRequestId === value.requestId ||
      !token(value.correlationId, PAYMENTS_MAX_CORRELATION_ID)
    )
      return null;
    return Object.freeze(value);
  } catch {
    return null;
  }
}

/** Commits to the observed state and original completion receipt claim. */
export function createPaymentsRefundSuspensionFingerprint(
  evidence: PaymentsRefundSuspensionEvidence
): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        PAYMENTS_REFUND_SUSPENSION_ACTION,
        evidence.refundId,
        evidence.settlementId,
        evidence.providerKey,
        evidence.providerRefundReference,
        evidence.amountMinor,
        evidence.currency,
        evidence.observedState,
        evidence.evidenceHash,
        evidence.completionRequestId,
        evidence.completionEvidenceHash
      ]),
      'utf8'
    )
    .digest('hex');
}
