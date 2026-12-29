import type {
  BookingAdminCancellation,
  BookingAdminCancellationPreview
} from './admin-cancellation-types';
import type {
  BookingAwaitingPayment,
  BookingPriceAdjustmentChange,
  BookingPriceAdjustmentPreview,
  BookingPriceRefusal,
  BookingReservationPrice
} from './price-adjustment-types';
import type {
  BookingRefundSettlement,
  BookingRefundSettlementRefusal,
  BookingUnconfirmedRefund
} from './refund-settlement-types';
import type { BookingReservationState } from './types';

export interface BookingAdminReservation {
  readonly id: string;
  readonly arrival: string;
  readonly departure: string;
  readonly confirmedAt: string;
  readonly state: BookingReservationState;
  readonly version: number;
  readonly checkedInAt?: string;
  readonly completedAt?: string;
  readonly cancelledAt?: string;
}
export interface BookingAdminReservationPrice {
  readonly resourceLabel: string;
  readonly timezone: string;
  readonly currency: string;
  readonly adults: number;
  readonly children: number;
  readonly pets: number;
  readonly accommodation: number;
  readonly fees: number;
  readonly discount: number;
  readonly total: number;
}
export interface BookingAdminReservationPage {
  readonly items: readonly BookingAdminReservation[];
  /** Bookings still to be paid for; null when they could not be read. */
  readonly awaiting?: readonly BookingAwaitingPayment[] | null;
  /** Refunds nobody has confirmed; null when they could not be read. */
  readonly unconfirmedRefunds?: readonly BookingUnconfirmedRefund[] | null;
  readonly selectedAwaiting?: BookingAwaitingPayment;
  readonly selected?: BookingAdminReservation;
  readonly price?: BookingAdminReservationPrice;
  /** The present price; null when it could not be read. */
  readonly currentPrice?: BookingReservationPrice | null;
  readonly error?: 'invalid' | 'not-found' | 'expired' | 'unavailable';
  readonly canCheckIn?: boolean;
  readonly cancellation?: BookingAdminCancellation;
  readonly mutationRequestId: string;
  readonly reference: string;
  readonly before?: { readonly createdAt: string; readonly id: string };
  readonly next?: { readonly createdAt: string; readonly id: string };
}

/** A checked price change, waiting for the operator's confirmation. */
interface BookingAdminPricePreview {
  readonly change: BookingPriceAdjustmentChange;
  readonly reason: string;
  readonly requestId: string;
  readonly result: BookingPriceAdjustmentPreview;
}

/** What the operator typed, returned so that a refusal does not clear it. */
export interface BookingAdminPriceDraft {
  /** The reservation or intake that the form named. */
  readonly bookingId: string;
  readonly kind: BookingPriceAdjustmentChange['kind'];
  readonly values: Readonly<Record<string, string>>;
  readonly error: BookingPriceRefusal | 'invalid' | 'unavailable';
}

/** What came of looking a refund up or of marking it as failed. */
interface BookingAdminRefundSettlement {
  readonly reservationId: string;
  readonly refundId: string;
  readonly requestId?: string;
  readonly result?: BookingRefundSettlement;
  readonly error?: BookingRefundSettlementRefusal | 'unavailable';
}

export interface BookingAdminReservationActionData {
  readonly refundSettlement?: BookingAdminRefundSettlement;
  readonly pricePreview?: BookingAdminPricePreview;
  readonly priceDraft?: BookingAdminPriceDraft;
  readonly cancellationPreview?: BookingAdminCancellationPreview;
  readonly error?:
    | 'invalid-action'
    | 'conflict'
    | 'action-unavailable'
    | 'forbidden'
    | 'cancellation-unavailable'
    | 'cancellation-price-pending'
    | 'cancellation-changed';
  readonly retry?: {
    readonly action: 'checkIn' | 'complete';
    readonly reservationId: string;
    readonly expectedVersion: number;
    readonly requestId: string;
  };
}
