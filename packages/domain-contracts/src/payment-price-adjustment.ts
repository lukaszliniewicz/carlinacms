import type { PaymentCancellationInspectionBinding } from './payment-cancellation-inspection';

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
export type PaymentPriceAdjustmentRefundResult =
  | {
      readonly ok: true;
      readonly state: 'paid' | 'pending' | 'failed';
      readonly refundedMinor: number;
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
