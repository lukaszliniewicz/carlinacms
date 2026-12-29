import { defineCapability } from '@carlinacms/core/capabilities';
import {
  normalizePaymentCancellationInspectionRequest,
  type PaymentCancellationInspectionBinding
} from './payment-cancellation-inspection';

/**
 * One change to what an owner's confirmed obligations ask for. The owner plans
 * it against the amounts it has recorded; Payments applies exactly that plan or
 * refuses it. Money already paid is only ever returned through `refundMinor`.
 */
export interface PaymentPriceAdjustmentRequest {
  readonly adjustmentId: string;
  /** Every obligation of the owner, with the amount it asks for now. */
  readonly bindings: readonly PaymentCancellationInspectionBinding[];
  /**
   * The one obligation whose amount changes. `nextAmountMinor` is its new
   * amount, never below what is already settled on it; null releases an
   * obligation on which nothing was paid. Null when only a refund is due.
   */
  readonly change: {
    readonly obligationId: string;
    readonly nextAmountMinor: number | null;
  } | null;
  /** Settled money to return, newest settlement first. */
  readonly refundMinor: number;
  readonly correlationId: string;
}

/** Echoes the applied request; Payments' ledger is the authority behind it. */
export type PaymentPriceAdjustmentProof = PaymentPriceAdjustmentRequest & {
  readonly proofVersion: 'payment-price-adjustment-v1';
  readonly appliedAt: string;
};

/**
 * `payment-in-progress`: the guest or an operator has an unfinished collection
 * attempt on the obligation. `conflict`: the ledger no longer matches the plan,
 * collection was stopped for a cancellation, or the money cannot be returned.
 * Both are final for this adjustment; only `unavailable` is worth repeating.
 */
export type PaymentPriceAdjustmentErrorCode =
  | 'invalid-input'
  | 'not-found'
  | 'conflict'
  | 'payment-in-progress'
  | 'unavailable';

export type PaymentPriceAdjustmentResult =
  | { readonly ok: true; readonly proof: PaymentPriceAdjustmentProof }
  | { readonly ok: false; readonly code: PaymentPriceAdjustmentErrorCode };

/**
 * Where the refunds of one applied adjustment stand. `failed` means none is
 * still under way and at least one ended without paying the guest; no
 * replacement refund is ever created.
 */
/** One of the refunds that an adjustment reserved, as the ledger has it now. */
export interface PaymentPriceAdjustmentRefund {
  readonly refundId: string;
  readonly amountMinor: number;
  readonly state: 'paid' | 'pending' | 'failed';
  /** It had been attested absent before the provider turned out to have it. */
  readonly attestedAbsentBefore: boolean;
}

export type PaymentPriceAdjustmentRefundResult =
  | {
      readonly ok: true;
      readonly state: 'paid' | 'pending' | 'failed';
      readonly refundedMinor: number;
      /** Every refund on its own: one can fail while another is found. */
      readonly refunds: readonly PaymentPriceAdjustmentRefund[];
      /**
       * With `pending`: since when a refund has been sent that the provider
       * says it does not have. It may still turn up.
       */
      readonly absentSince?: string;
      /**
       * When a person last attested that one of the refunds does not exist at
       * the provider. Ask again for a while; it may still turn up.
       */
      readonly attestedAbsentAt?: string;
    }
  | { readonly ok: false; readonly code: 'invalid-input' | 'unavailable' };

/** Trusted server port. The owner authorizes the operator before calling it. */
export interface PaymentPriceAdjustmentContract {
  /** Atomic and replay-safe: the same request returns the original proof. */
  applyPriceAdjustment(
    request: PaymentPriceAdjustmentRequest
  ): Promise<PaymentPriceAdjustmentResult>;
  /** Starts or re-checks the refunds the applied adjustment reserved. */
  advanceRefunds(
    request: PaymentPriceAdjustmentRequest
  ): Promise<PaymentPriceAdjustmentRefundResult>;
}

const requestKeys = [
  'adjustmentId',
  'bindings',
  'change',
  'refundMinor',
  'correlationId'
] as const;
const changeKeys = ['obligationId', 'nextAmountMinor'] as const;
const proofKeys = [...requestKeys, 'proofVersion', 'appliedAt'] as const;
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const instant = /^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;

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

/** Detached strict input with bindings in inspection order. */
export function normalizePaymentPriceAdjustmentRequest(
  value: unknown
): PaymentPriceAdjustmentRequest | null {
  try {
    const input = record(value, requestKeys);
    if (
      !input ||
      typeof input.adjustmentId !== 'string' ||
      !uuid.test(input.adjustmentId) ||
      typeof input.refundMinor !== 'number' ||
      !Number.isSafeInteger(input.refundMinor) ||
      input.refundMinor < 0
    )
      return null;
    const inspection = normalizePaymentCancellationInspectionRequest({
      bindings: input.bindings,
      correlationId: input.correlationId
    });
    if (!inspection) return null;
    let change: PaymentPriceAdjustmentRequest['change'] = null;
    if (input.change !== null) {
      const fields = record(input.change, changeKeys);
      if (!fields || typeof fields.obligationId !== 'string') return null;
      const binding = inspection.bindings.find(
        (item) => item.obligationId === fields.obligationId
      );
      if (!binding) return null;
      const next = fields.nextAmountMinor;
      if (next !== null) {
        if (
          typeof next !== 'number' ||
          !Number.isSafeInteger(next) ||
          next < 1 ||
          next === binding.amountMinor
        )
          return null;
        if (input.refundMinor > 0 && next > binding.amountMinor) return null;
      }
      change = Object.freeze({
        obligationId: fields.obligationId,
        nextAmountMinor: next as number | null
      });
    }
    if (change === null && input.refundMinor === 0) return null;
    return Object.freeze({
      adjustmentId: input.adjustmentId,
      bindings: inspection.bindings,
      change,
      refundMinor: input.refundMinor,
      correlationId: inspection.correlationId
    });
  } catch {
    return null;
  }
}

/** Validate a proof against the exact request it claims to echo. */
export function normalizePaymentPriceAdjustmentProof(
  value: unknown,
  request: PaymentPriceAdjustmentRequest
): PaymentPriceAdjustmentProof | null {
  try {
    const expected = normalizePaymentPriceAdjustmentRequest(request);
    const input = record(value, proofKeys);
    if (
      !expected ||
      !input ||
      input.proofVersion !== 'payment-price-adjustment-v1' ||
      typeof input.appliedAt !== 'string' ||
      !instant.test(input.appliedAt) ||
      new Date(input.appliedAt).toISOString() !== input.appliedAt
    )
      return null;
    const echo = normalizePaymentPriceAdjustmentRequest({
      adjustmentId: input.adjustmentId,
      bindings: input.bindings,
      change: input.change,
      refundMinor: input.refundMinor,
      correlationId: input.correlationId
    });
    if (!echo || JSON.stringify(echo) !== JSON.stringify(expected)) return null;
    return Object.freeze({
      ...echo,
      proofVersion: 'payment-price-adjustment-v1',
      appliedAt: input.appliedAt
    });
  } catch {
    return null;
  }
}

export const paymentPriceAdjustmentCapability =
  defineCapability<PaymentPriceAdjustmentContract>({
    id: 'payments.price-adjustment',
    version: 1,
    description:
      'Apply atomic owner-wide price and release adjustments and reserve their refunds for exact bound obligations.'
  });
