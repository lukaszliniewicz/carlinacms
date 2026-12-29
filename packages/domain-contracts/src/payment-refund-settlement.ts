import { defineCapability } from '@carlinacms/core/capabilities';

/**
 * A refund the site handed to a provider and has not seen confirmed since. The
 * provider may still be working on it, or may never have received it.
 */
export interface PaymentUnconfirmedRefund {
  readonly refundId: string;
  /** The obligation whose payment is being returned; its owner knows it by this. */
  readonly obligationId: string;
  readonly providerKey: string;
  /** The provider's own reference of the payment, to look it up there. */
  readonly paymentReference: string;
  readonly amountMinor: number;
  readonly currency: string;
  /** When the site claimed its only attempt to send the refund. */
  readonly sentAt: string;
  /** What asked for the refund, so that its owner can carry on afterwards. */
  readonly purpose:
    | { readonly kind: 'cancellation'; readonly cancellationId: string }
    | { readonly kind: 'price-adjustment'; readonly adjustmentId: string }
    | { readonly kind: 'other' };
}

/**
 * `absent`: the provider answered in full and has no such refund. `settled`: a
 * person attested that, and the refund ended as failed. The other states are
 * the provider's own.
 */
export type PaymentRefundSettlementState =
  'absent' | 'settled' | 'pending' | 'paid' | 'failed';

export type PaymentRefundSettlementResult =
  | {
      readonly ok: true;
      readonly state: PaymentRefundSettlementState;
      readonly refund: PaymentUnconfirmedRefund;
      /**
       * What the same cancellation or price change has yet to send. Its owner
       * sends that when it carries on, so the operator has to know.
       */
      readonly unsentMinor: number;
      readonly replayed: boolean;
    }
  | {
      readonly ok: false;
      /**
       * `too-early`: the refund was sent too recently to be given up.
       * `already-settled`: another person or request has ended it.
       * `unavailable`: the provider could not be asked, so nothing changed.
       */
      readonly code:
        | 'invalid-input'
        | 'not-found'
        | 'too-early'
        | 'already-settled'
        | 'conflict'
        | 'unavailable';
    };

export type PaymentUnconfirmedRefundListResult =
  | {
      readonly ok: true;
      readonly refunds: readonly PaymentUnconfirmedRefund[];
    }
  | { readonly ok: false; readonly code: 'invalid-input' | 'unavailable' };

interface PaymentRefundSettlementTarget {
  readonly refundId: string;
  /**
   * The caller's own obligations. A refund of any other is not found, so that
   * an owner cannot reach into another owner's money.
   */
  readonly obligationIds: readonly string[];
}

/**
 * Ends refunds whose outcome was lost. Nothing here sends money. The owner
 * authorizes the operator before calling it.
 */
export interface PaymentRefundSettlementContract {
  /** Refunds unconfirmed for longer than a provider remembers a request, oldest first. */
  listUnconfirmedRefunds(input: {
    readonly limit: number;
    /** What the caller's owner references begin with, such as `booking:`. */
    readonly ownerPrefix: string;
  }): Promise<PaymentUnconfirmedRefundListResult>;
  /** Asks the provider again and records what it says. */
  checkRefund(
    input: PaymentRefundSettlementTarget
  ): Promise<PaymentRefundSettlementResult>;
  /**
   * Asks the provider once more. If it still has no such refund, records the
   * operator's attestation and ends the refund as failed; otherwise the
   * provider's answer stands.
   */
  settleAbsentRefund(
    input: PaymentRefundSettlementTarget & {
      readonly requestId: string;
      /** The authenticated person who looked at the provider's dashboard. */
      readonly actorId: string;
    }
  ): Promise<PaymentRefundSettlementResult>;
}

export const paymentRefundSettlementCapability =
  defineCapability<PaymentRefundSettlementContract>({
    id: 'payments.refund-settlement',
    version: 1,
    description:
      'List refunds a provider never confirmed, look them up again and end one that a person attests does not exist.'
  });
