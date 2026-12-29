import type { BookingReservationState } from './types';

export interface BookingPriceParty {
  readonly adults: number;
  readonly children: number;
  readonly pets: number;
}

/** A booking: its reservation, or its intake while no payment has made one. */
export type BookingPriceTarget =
  | { readonly reservationId: string; readonly intakeId?: undefined }
  | { readonly intakeId: string; readonly reservationId?: undefined };

/** Which booking an answer is about. An intake keeps naming it later on. */
interface BookingPriceSubject {
  /** Null while the booking waits for its first payment. */
  readonly reservationId: string | null;
  /** Null for an old reservation that was taken without an intake. */
  readonly intakeId: string | null;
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

type BookingPriceAdjustmentState = 'pending' | 'applied' | 'rejected';
type BookingPriceRefundState = 'none' | 'pending' | 'paid' | 'failed';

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
  /** The booking was not paid in time, so it never became a reservation. */
  | 'expired'
  /** The guest's data is restricted or erased. */
  | 'privacy';

/** Why a price change was refused, for a surface that words it itself. */
export type BookingPriceRefusal =
  | BookingPriceBlock
  | 'below-zero'
  /** The guest has been asked for the first payment, so it cannot change. */
  | 'first-payment'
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
export interface BookingReservationPrice
  extends BookingPriceSubject, BookingPriceParty {
  readonly reservationState: BookingReservationState | 'awaiting-payment';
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

export interface BookingPriceAdjustmentPreview
  extends BookingPriceSubject, BookingPriceParty {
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

/** A booking that becomes a reservation once its first payment arrives. */
export interface BookingAwaitingPayment extends BookingPriceParty {
  readonly intakeId: string;
  readonly resourceLabel: string;
  readonly timezone: string;
  readonly arrival: string;
  readonly departure: string;
  readonly currency: string;
  readonly totalMinor: number;
  readonly paidMinor: number;
  /** What must still arrive by `payBy` for the booking to be confirmed. */
  readonly dueMinor: number;
  readonly payBy: string;
  readonly createdAt: string;
}
