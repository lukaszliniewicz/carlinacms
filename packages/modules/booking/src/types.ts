/** Private booking-resource module types. Public reservations are deliberately out of scope. */
export type BookingResourceState = 'active' | 'archived';
export type BookingBlockOrigin = 'manual' | 'external';
export type BookingBlockState = 'active' | 'released';
export type BookingHoldStoredState = 'active' | 'released' | 'confirmed';
export type BookingHoldState = BookingHoldStoredState | 'expired';
export type BookingReservationState =
  'confirmed' | 'checked-in' | 'completed' | 'cancelled';

export interface BookingResourceSummary {
  readonly id: string;
  readonly code: string;
  readonly label: string;
  readonly timezone: string;
  readonly currency: string;
  readonly state: BookingResourceState;
  readonly version: number;
  readonly updatedAt: string;
}

export interface BookingAvailabilityBlockSummary {
  readonly id: string;
  readonly resourceId: string;
  readonly origin: BookingBlockOrigin;
  /** Bounded provider namespace and stable source key used for idempotent sync. */
  readonly sourceCode: string;
  readonly sourceKey: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly state: BookingBlockState;
  readonly version: number;
  readonly releasedAt?: string;
  readonly updatedAt: string;
}

/** Private hold projection. `expired` is derived from database UTC time. */
export interface BookingHoldSummary {
  readonly id: string;
  readonly resourceId: string;
  readonly quoteId: string;
  readonly quoteSnapshotHash: string;
  readonly arrival: string;
  readonly departure: string;
  readonly state: BookingHoldState;
  readonly expiresAt: string;
  readonly releasedAt?: string;
  readonly confirmedAt?: string;
  readonly createdAt: string;
  readonly version: number;
  readonly updatedAt: string;
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- Public type extension point retained for declaration merging.
export interface BookingHoldDetail extends BookingHoldSummary {}

export interface BookingReservationSummary {
  readonly id: string;
  readonly resourceId: string;
  readonly holdId: string;
  readonly quoteId: string;
  readonly quoteSnapshotHash: string;
  readonly arrival: string;
  readonly departure: string;
  /** Present only for reservations confirmed through trusted intake evidence. */
  readonly intakeId?: string;
  /** Opaque evidence linkage; it is not guest or legal-content data. */
  readonly intakeSnapshotHash?: string;
  readonly state: BookingReservationState;
  readonly confirmedAt: string;
  readonly checkedInAt?: string;
  readonly completedAt?: string;
  readonly cancelledAt?: string;
  readonly createdAt: string;
  readonly version: number;
  readonly updatedAt: string;
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- Public type extension point retained for declaration merging.
export interface BookingReservationDetail extends BookingReservationSummary {}

// Browser-safe contracts for installations that provide their own reservation UI.
export type {
  BookingAdminReservation,
  BookingAdminReservationPrice,
  BookingAdminReservationPage,
  BookingAdminReservationActionData
} from './admin-reservation-types';
export type {
  BookingAwaitingPayment,
  BookingPriceAdjustment,
  BookingPriceAdjustmentChange,
  BookingPriceAdjustmentPreview,
  BookingPriceTarget,
  BookingReservationPrice
} from './price-adjustment-types';
