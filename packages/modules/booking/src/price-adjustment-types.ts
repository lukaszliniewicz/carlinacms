import type { BookingReservationState } from './types';

export interface BookingPriceParty {
  readonly adults: number;
  readonly children: number;
  readonly pets: number;
}

export type BookingPriceAdjustmentChange =
  | { readonly kind: 'discount'; readonly amountMinor: number }
  /** A share of the present price, in hundredths of a per cent. */
  | { readonly kind: 'discount'; readonly basisPoints: number }
  | { readonly kind: 'charge'; readonly amountMinor: number }
  | ({
      readonly kind: 'guests';
      /** Replaces the difference the booking's own price rules give. */
      readonly priceChangeMinor?: number;
    } & BookingPriceParty);

export type BookingPriceAdjustmentState = 'pending' | 'applied' | 'rejected';
export type BookingPriceRefundState = 'none' | 'pending' | 'paid' | 'failed';

export interface BookingPriceAdjustment extends BookingPriceParty {
  readonly id: string;
  readonly sequence: number;
  readonly kind: BookingPriceAdjustmentChange['kind'];
  readonly basisPoints?: number;
  readonly deltaMinor: number;
  /** The whole price from this adjustment on. */
  readonly totalMinor: number;
  readonly reason?: string;
  readonly state: BookingPriceAdjustmentState;
  readonly rejectionCode?: string;
  /** How far the adjustment moved what the guest still has to pay. */
  readonly balanceChangeMinor: number;
  readonly refundMinor: number;
  readonly refundState: BookingPriceRefundState;
  readonly refundedMinor: number;
  readonly createdAt: string;
  readonly appliedAt?: string;
}

export type BookingPriceBlock =
  /** An earlier adjustment has not been carried out yet. */
  | 'adjustment-pending'
  /** The reservation is cancelled or its cancellation has begun. */
  | 'cancelled'
  /** The guest's data is restricted or erased. */
  | 'privacy';

/** Why a price change was refused, for a surface that words it itself. */
export type BookingPriceRefusal =
  | BookingPriceBlock
  | 'below-zero'
  | 'party-not-priced'
  | 'no-change'
  /** The last payment was released, so nothing more can be collected on it. */
  | 'payment-released'
  /** The outcome is no longer the one that was previewed. */
  | 'preview-outdated'
  | 'request-reused'
  | 'payment-in-progress'
  | 'payments-refused';

/** A reservation's present price and party, and how it got there. */
export interface BookingReservationPrice extends BookingPriceParty {
  readonly reservationId: string;
  readonly reservationState: BookingReservationState;
  readonly currency: string;
  /** The price of the accepted quote. */
  readonly quotedTotalMinor: number;
  readonly totalMinor: number;
  /** Null for a reservation taken without payments through the site. */
  readonly payments: {
    readonly paidMinor: number;
    /** Returned through price adjustments; cancellations are separate. */
    readonly refundedMinor: number;
    readonly outstandingMinor: number;
  } | null;
  readonly adjustments: readonly BookingPriceAdjustment[];
  readonly blockedBy?: BookingPriceBlock;
}

export interface BookingPriceAdjustmentPreview extends BookingPriceParty {
  readonly reservationId: string;
  readonly currency: string;
  readonly previousTotalMinor: number;
  readonly deltaMinor: number;
  readonly totalMinor: number;
  /** Null for a reservation taken without payments through the site. */
  readonly payments: {
    readonly balanceChangeMinor: number;
    readonly outstandingMinor: number;
    readonly refundMinor: number;
  } | null;
}
