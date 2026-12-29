/** A refund the site sent and that the payment provider never confirmed. */
export interface BookingUnconfirmedRefund {
  readonly refundId: string;
  readonly reservationId: string;
  readonly arrival: string;
  readonly departure: string;
  /** What the refund belongs to, and what waits for it to end. */
  readonly purpose: 'cancellation' | 'price-adjustment' | 'other';
  readonly amountMinor: number;
  readonly currency: string;
  readonly sentAt: string;
  readonly providerKey: string;
  /** The provider's reference of the guest's payment, to search for there. */
  readonly paymentReference: string;
}

/** Names one refund of one reservation. */
export interface BookingRefundSettlementInput {
  readonly reservationId: string;
  readonly refundId: string;
  readonly requestId: string;
}

/**
 * `absent`: the provider does not have the refund. `settled`: staff attested
 * that, and the refund ended as failed. The rest is the provider's own answer.
 */
export interface BookingRefundSettlement {
  readonly reservationId: string;
  readonly refundId: string;
  readonly state: 'absent' | 'settled' | 'pending' | 'paid' | 'failed';
  readonly amountMinor: number;
  readonly currency: string;
  /**
   * What the same cancellation or price change has yet to send to the guest.
   * The site sends it by itself once this refund has an outcome.
   */
  readonly unsentMinor: number;
}

export type BookingRefundSettlementRefusal =
  /** Sent less than a day ago, so the provider may still be processing it. */
  | 'too-early'
  /** Somebody else, or another request, has already ended it. */
  | 'already-settled'
  /** The payment records do not allow it. */
  | 'refused'
  /** The provider answered, but the site could not carry on with the answer. */
  | 'interrupted';
