import { defineCapability } from '@carlinacms/core/capabilities';
import {
  normalizePaymentCancellationInspectionRequest,
  type PaymentCancellationInspectionBinding
} from './payment-cancellation-inspection';

export interface PaymentCollectionStopRequest {
  readonly cancellationId: string;
  readonly bindings: readonly PaymentCancellationInspectionBinding[];
  readonly correlationId: string;
}
export interface PaymentCollectionStopProof extends PaymentCollectionStopRequest {
  readonly proofVersion: 'payment-collection-stop-v1';
  readonly stoppedAt: string;
}
export type PaymentCollectionStopResult =
  | { readonly ok: true; readonly proof: PaymentCollectionStopProof }
  | {
      readonly ok: false;
      readonly code: 'invalid-input' | 'not-found' | 'conflict' | 'unavailable';
    };
export interface PaymentCollectionStopContract {
  stopCollection(
    request: PaymentCollectionStopRequest
  ): Promise<PaymentCollectionStopResult>;
}
function fields(
  value: unknown,
  keys: readonly string[]
): Record<string, unknown> | null {
  if (
    !value ||
    typeof value !== 'object' ||
    Object.getPrototypeOf(value) !== Object.prototype
  )
    return null;
  if (Reflect.ownKeys(value).length !== keys.length) return null;
  const result: Record<string, unknown> = {};
  for (const key of keys) {
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (!field?.enumerable || !Object.hasOwn(field, 'value')) return null;
    result[key] = field.value;
  }
  return result;
}
export function normalizePaymentCollectionStopRequest(
  value: unknown
): PaymentCollectionStopRequest | null {
  try {
    const input = fields(value, [
      'cancellationId',
      'bindings',
      'correlationId'
    ]);
    if (
      !input ||
      typeof input.cancellationId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
        input.cancellationId
      )
    )
      return null;
    const inspection = normalizePaymentCancellationInspectionRequest({
      bindings: input.bindings,
      correlationId: input.correlationId
    });
    return inspection
      ? Object.freeze({ cancellationId: input.cancellationId, ...inspection })
      : null;
  } catch {
    return null;
  }
}
/** A collection-stop receipt is not proof of settled attempts, completed refunds or cancellation. */
export function normalizePaymentCollectionStopProof(
  value: unknown,
  expected: PaymentCollectionStopRequest
): PaymentCollectionStopProof | null {
  try {
    const input = fields(value, [
      'cancellationId',
      'bindings',
      'correlationId',
      'proofVersion',
      'stoppedAt'
    ]);
    const request = normalizePaymentCollectionStopRequest(expected);
    if (
      !input ||
      !request ||
      input.proofVersion !== 'payment-collection-stop-v1' ||
      typeof input.stoppedAt !== 'string' ||
      !/^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(
        input.stoppedAt
      ) ||
      new Date(input.stoppedAt).toISOString() !== input.stoppedAt
    )
      return null;
    const echo = normalizePaymentCollectionStopRequest({
      cancellationId: input.cancellationId,
      bindings: input.bindings,
      correlationId: input.correlationId
    });
    if (!echo || JSON.stringify(echo) !== JSON.stringify(request)) return null;
    return Object.freeze({
      ...request,
      proofVersion: 'payment-collection-stop-v1',
      stoppedAt: input.stoppedAt
    });
  } catch {
    return null;
  }
}
export const paymentCollectionStopCapability =
  defineCapability<PaymentCollectionStopContract>({
    id: 'payments.collection-stop',
    version: 1,
    description:
      'Durably stop new collection authorization for exact bound obligations while preserving reconciliation of in-flight attempts. Not cancellation or refund completion.'
  });
