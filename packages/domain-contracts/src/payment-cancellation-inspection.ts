import { defineCapability } from '@carlinacms/core/capabilities';

export interface PaymentCancellationInspectionBinding {
  readonly obligationId: string;
  readonly ownerReference: string;
  readonly amountMinor: number;
  readonly currency: string;
}
export interface PaymentCancellationInspectionRequest {
  readonly bindings: readonly PaymentCancellationInspectionBinding[];
  readonly correlationId: string;
}
export interface PaymentCancellationInspectionObservation extends PaymentCancellationInspectionBinding {
  readonly lockVersion: number;
  readonly state: 'open' | 'partially-settled' | 'settled' | 'cancelled';
  readonly settledMinor: number;
  readonly refundedMinor: number;
  readonly unresolvedAttemptCount: number;
  readonly unresolvedRefundCount: number;
  readonly suspendedRefundCount: number;
  readonly openDisputeCount: number;
}
/** Recorded ledger facts only. This is neither a collection fence nor refund proof. */
export interface PaymentCancellationInspectionSnapshot {
  readonly observedAt: string;
  readonly obligations: readonly PaymentCancellationInspectionObservation[];
}
export type PaymentCancellationInspectionResult =
  | {
      readonly ok: true;
      readonly correlationId: string;
      readonly snapshot: PaymentCancellationInspectionSnapshot;
    }
  | {
      readonly ok: false;
      readonly correlationId: string;
      readonly code: 'invalid-input' | 'not-found' | 'conflict' | 'unavailable';
    };
export interface PaymentCancellationInspectionContract {
  inspectCancellation(
    request: PaymentCancellationInspectionRequest
  ): Promise<PaymentCancellationInspectionResult>;
}

const bindingKeys = [
  'obligationId',
  'ownerReference',
  'amountMinor',
  'currency'
];
const observationKeys = [
  ...bindingKeys,
  'lockVersion',
  'state',
  'settledMinor',
  'refundedMinor',
  'unresolvedAttemptCount',
  'unresolvedRefundCount',
  'suspendedRefundCount',
  'openDisputeCount'
];
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const token = (value: unknown, max: number): value is string =>
  typeof value === 'string' &&
  value.length <= max &&
  /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(value);
const integer = (
  value: unknown,
  minimum = 0,
  maximum = Number.MAX_SAFE_INTEGER
): value is number =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  value >= minimum &&
  value <= maximum;
function record(
  value: unknown,
  keys: readonly string[]
): Record<string, unknown> | null {
  if (
    !value ||
    typeof value !== 'object' ||
    Object.getPrototypeOf(value) !== Object.prototype
  )
    return null;
  const own = Reflect.ownKeys(value);
  if (
    own.length !== keys.length ||
    own.some((key) => typeof key !== 'string' || !keys.includes(key))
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
function dataArray(value: unknown, maximum: number): readonly unknown[] | null {
  if (
    !Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Array.prototype ||
    value.length > maximum
  )
    return null;
  if (Reflect.ownKeys(value).length !== value.length + 1) return null;
  const result: unknown[] = [];
  for (let index = 0; index < value.length; index++) {
    const field = Object.getOwnPropertyDescriptor(value, String(index));
    if (!field?.enumerable || !Object.hasOwn(field, 'value')) return null;
    result.push(field.value);
  }
  return result;
}
function binding(
  value: Record<string, unknown>
): PaymentCancellationInspectionBinding | null {
  if (
    typeof value.obligationId !== 'string' ||
    !uuid.test(value.obligationId) ||
    !token(value.ownerReference, 120) ||
    !integer(value.amountMinor, 1) ||
    typeof value.currency !== 'string' ||
    !/^[A-Z]{3}$/u.test(value.currency)
  )
    return null;
  return Object.freeze({
    obligationId: value.obligationId,
    ownerReference: value.ownerReference,
    amountMinor: value.amountMinor,
    currency: value.currency
  });
}
/** Detached strict input; stable order makes binding comparison deterministic. */
export function normalizePaymentCancellationInspectionRequest(
  value: unknown
): PaymentCancellationInspectionRequest | null {
  try {
    const input = record(value, ['bindings', 'correlationId']);
    const entries = input && dataArray(input.bindings, 16);
    if (
      !input ||
      !token(input.correlationId, 120) ||
      !entries ||
      entries.length < 1
    )
      return null;
    const bindings: PaymentCancellationInspectionBinding[] = [];
    for (const candidate of entries) {
      const fields = record(candidate, bindingKeys);
      const parsed = fields && binding(fields);
      if (
        !parsed ||
        bindings.some(
          (prior) =>
            prior.obligationId === parsed.obligationId ||
            prior.ownerReference === parsed.ownerReference ||
            prior.currency !== parsed.currency
        )
      )
        return null;
      bindings.push(parsed);
    }
    bindings.sort((a, b) => a.obligationId.localeCompare(b.obligationId, 'en'));
    return Object.freeze({
      bindings: Object.freeze(bindings),
      correlationId: input.correlationId
    });
  } catch {
    return null;
  }
}
export function normalizePaymentCancellationInspectionSnapshot(
  value: unknown,
  request: PaymentCancellationInspectionRequest
): PaymentCancellationInspectionSnapshot | null {
  try {
    const expected = normalizePaymentCancellationInspectionRequest(request);
    const input = record(value, ['observedAt', 'obligations']);
    const entries = input && dataArray(input.obligations, 16);
    if (
      !expected ||
      !input ||
      typeof input.observedAt !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(
        input.observedAt
      ) ||
      input.observedAt.slice(0, 4) < '1000' ||
      new Date(input.observedAt).toISOString() !== input.observedAt ||
      !entries ||
      entries.length !== expected.bindings.length
    )
      return null;
    const obligations: PaymentCancellationInspectionObservation[] = [];
    for (const [position, candidate] of entries.entries()) {
      const fields = record(candidate, observationKeys);
      const parsed = fields && binding(fields);
      const bound = expected.bindings[position];
      if (
        !fields ||
        !parsed ||
        !bound ||
        bindingKeys.some(
          (key) =>
            fields[key] !==
            bound[key as keyof PaymentCancellationInspectionBinding]
        ) ||
        !integer(fields.lockVersion, 1, 2147483647) ||
        !['open', 'partially-settled', 'settled', 'cancelled'].includes(
          fields.state as string
        ) ||
        !integer(fields.settledMinor, 0, parsed.amountMinor) ||
        !integer(fields.refundedMinor, 0, fields.settledMinor) ||
        !integer(fields.unresolvedAttemptCount, 0, 256) ||
        !integer(fields.unresolvedRefundCount, 0, 256) ||
        !integer(
          fields.suspendedRefundCount,
          0,
          fields.unresolvedRefundCount
        ) ||
        !integer(fields.openDisputeCount, 0, 256) ||
        (fields.state === 'open' && fields.settledMinor !== 0) ||
        (fields.state === 'partially-settled' &&
          (fields.settledMinor === 0 ||
            fields.settledMinor === parsed.amountMinor)) ||
        (fields.state === 'settled' &&
          fields.settledMinor !== parsed.amountMinor)
      )
        return null;
      obligations.push(
        Object.freeze(
          fields as unknown as PaymentCancellationInspectionObservation
        )
      );
    }
    return Object.freeze({
      observedAt: input.observedAt,
      obligations: Object.freeze(obligations)
    });
  } catch {
    return null;
  }
}
export const paymentCancellationInspectionCapability =
  defineCapability<PaymentCancellationInspectionContract>({
    id: 'payments.cancellation-inspection',
    version: 1,
    description:
      'Inspect exact bound obligations for cancellation planning; no collection stop, refund verification or cancellation authority.'
  });
