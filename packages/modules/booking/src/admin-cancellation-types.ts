/** Deliberately bounded staff projection: no payment or provider identifiers. */
export interface BookingAdminCancellationPreview {
  readonly reservationId: string;
  readonly expectedVersion: number;
  readonly requestId: string;
  readonly refundBasisPoints: number | null;
  readonly retainedMinor?: number;
  readonly resolution?:
    | {
        readonly mode: 'policy';
      }
    | {
        readonly mode: 'return-all';
        readonly reason:
          | 'mutual-agreement'
          | 'neither-party-responsible'
          | 'operator-non-performance';
        readonly evidenceReference: string;
      };
  readonly currency: string;
  readonly settledMinor: number;
  readonly refundedMinor: number;
  /** Failed refunds of price changes, which staff return another way. */
  readonly failedPriceRefundMinor: number;
  readonly additionalRefundMinor: number | null;
  readonly evaluatedAt: string;
}
export interface BookingAdminCancellation {
  readonly available: boolean;
  readonly error?: boolean;
  readonly progress?: {
    readonly state: 'requested' | 'collection-stopped' | 'completed';
    readonly delivery:
      | 'queued'
      | 'processing'
      | 'retrying'
      | 'refund-pending'
      | 'refund-failed'
      | 'attention'
      | 'completed';
    /** The money that did not reach the guest, with `refund-failed`. */
    readonly failedRefund?: {
      readonly amountMinor: number;
      readonly currency: string;
    };
    readonly requestedAt: string;
    readonly completedAt: string | null;
  };
}
