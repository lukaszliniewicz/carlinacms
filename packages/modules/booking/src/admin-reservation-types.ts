import type {
  BookingAdminCancellation,
  BookingAdminCancellationPreview
} from './admin-cancellation-types';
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
  readonly selected?: BookingAdminReservation;
  readonly price?: BookingAdminReservationPrice;
  readonly error?: 'invalid' | 'not-found' | 'unavailable';
  readonly canCheckIn?: boolean;
  readonly cancellation?: BookingAdminCancellation;
  readonly mutationRequestId: string;
  readonly reference: string;
  readonly before?: { readonly createdAt: string; readonly id: string };
  readonly next?: { readonly createdAt: string; readonly id: string };
}

export interface BookingAdminReservationActionData {
  readonly cancellationPreview?: BookingAdminCancellationPreview;
  readonly error?:
    | 'invalid-action'
    | 'conflict'
    | 'action-unavailable'
    | 'forbidden'
    | 'cancellation-unavailable'
    | 'cancellation-changed';
  readonly retry?: {
    readonly action: 'checkIn' | 'complete';
    readonly reservationId: string;
    readonly expectedVersion: number;
    readonly requestId: string;
  };
}
