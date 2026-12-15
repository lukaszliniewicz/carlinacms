/** ISO 4217-style canonical money; floating-point values are never accepted. */
export interface PaymentsMoney {
  readonly amountMinor: number;
  readonly currency: string;
}

export type PaymentsObligationState =
  'open' | 'partially-settled' | 'settled' | 'cancelled' | 'expired';
export type PaymentsAttemptState =
  'created' | 'processing' | 'authorized' | 'settled' | 'failed' | 'cancelled';
export type PaymentsProviderEventState = 'received' | 'reconciled' | 'rejected';
export type PaymentsRefundState =
  'requested' | 'processing' | 'succeeded' | 'failed' | 'cancelled';
export type PaymentsDisputeState = 'open' | 'won' | 'lost' | 'withdrawn';

export interface PaymentsObligationSummary extends PaymentsMoney {
  readonly id: string;
  readonly ownerReference: string;
  readonly kind: 'deposit' | 'balance' | 'custom';
  readonly settledMinor: number;
  readonly refundedMinor: number;
  readonly state: PaymentsObligationState;
  readonly dueAt?: string;
  readonly expiresAt?: string;
  readonly version: number;
}
