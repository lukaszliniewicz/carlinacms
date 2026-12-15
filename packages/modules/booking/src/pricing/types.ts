/**
 * Browser-safe, installation-independent inputs and outputs for the first
 * booking pricing contract.  This file deliberately contains no framework or
 * persistence types.
 */

export const BOOKING_PRICING_EVALUATOR_VERSION = 'booking-pricing-v1' as const;

export type BookingPricingPayment = 'deposit' | 'full';
export type BookingPricingBasis = 'per-stay' | 'per-night';
export type BookingPricingRuleKind =
  | 'nightly-base'
  | 'nightly-season'
  | 'nightly-date-override'
  | 'minimum-stay'
  | 'cleaning-fee'
  | 'occupancy-surcharge'
  | 'pet-surcharge'
  | 'full-payment-discount'
  | 'length-of-stay-discount'
  | 'stay-discount-exclusion';

export interface BookingPricingRuleIdentity {
  readonly id: string;
  readonly version: number;
  readonly priority: number;
}

export interface BookingPricingNightlyBaseRule extends BookingPricingRuleIdentity {
  readonly kind: 'nightly-base';
  readonly rateMinor: number;
  /** ISO weekday numbers: Monday = 1 ... Sunday = 7. Omit for fallback. */
  readonly weekdays?: readonly number[];
}

export interface BookingPricingNightlySeasonRule extends BookingPricingRuleIdentity {
  readonly kind: 'nightly-season';
  readonly startDate: string;
  /** The end date is exclusive. */
  readonly endDate: string;
  readonly rateMinor: number;
  readonly weekdays?: readonly number[];
}

export interface BookingPricingNightlyDateOverrideRule extends BookingPricingRuleIdentity {
  readonly kind: 'nightly-date-override';
  readonly date: string;
  readonly rateMinor: number;
}

export interface BookingPricingMinimumStayRule extends BookingPricingRuleIdentity {
  readonly kind: 'minimum-stay';
  readonly dateMatch?: 'arrival' | 'any-night';
  readonly minimumNights: number;
  readonly startDate?: string;
  readonly endDate?: string;
  readonly weekdays?: readonly number[];
}

export interface BookingPricingOccupancyBand {
  readonly minGuests: number;
  readonly maxGuests?: number;
}

export interface BookingPricingCleaningFeeRule extends BookingPricingRuleIdentity {
  readonly kind: 'cleaning-fee';
  readonly basis: BookingPricingBasis;
  readonly amountMinor: number;
  readonly occupancyBand?: BookingPricingOccupancyBand;
}

export interface BookingPricingOccupancySurchargeRule extends BookingPricingRuleIdentity {
  readonly kind: 'occupancy-surcharge';
  readonly basis: BookingPricingBasis;
  /** Guests at or below this count are included in the accommodation rate. */
  readonly includedGuests: number;
  /** Amount charged for each guest above includedGuests. */
  readonly amountMinor: number;
}

export interface BookingPricingPetSurchargeRule extends BookingPricingRuleIdentity {
  readonly kind: 'pet-surcharge';
  readonly basis: BookingPricingBasis;
  /** Amount charged for each pet. The evaluator accepts 0, 1, or 2 pets. */
  readonly amountMinor: number;
}

export interface BookingPricingFullPaymentDiscountRule extends BookingPricingRuleIdentity {
  readonly kind: 'full-payment-discount';
  readonly mode: 'fixed-minor' | 'basis-points';
  /** Used only for fixed-minor discounts. */
  readonly amountMinor?: number;
  /** 1 basis point = 0.01%; maximum 10000. */
  readonly basisPoints?: number;
}

export interface BookingPricingLengthOfStayDiscountRule extends BookingPricingRuleIdentity {
  readonly kind: 'length-of-stay-discount';
  readonly minimumNights: number;
  readonly basisPoints: number;
}

export interface BookingPricingStayDiscountExclusionRule extends BookingPricingRuleIdentity {
  readonly kind: 'stay-discount-exclusion';
  readonly startDate: string;
  /** The end date is exclusive. */
  readonly endDate: string;
}

export type BookingPricingRule =
  | BookingPricingNightlyBaseRule
  | BookingPricingNightlySeasonRule
  | BookingPricingNightlyDateOverrideRule
  | BookingPricingMinimumStayRule
  | BookingPricingCleaningFeeRule
  | BookingPricingOccupancySurchargeRule
  | BookingPricingPetSurchargeRule
  | BookingPricingFullPaymentDiscountRule
  | BookingPricingLengthOfStayDiscountRule
  | BookingPricingStayDiscountExclusionRule;

export interface BookingPricingPlan {
  readonly id: string;
  readonly resourceId: string;
  readonly version: number;
  readonly currency: string;
  readonly rules: readonly BookingPricingRule[];
}

export interface BookingPricingRequest {
  readonly resourceId: string;
  readonly timezone: string;
  readonly currency: string;
  readonly arrival: string;
  readonly departure: string;
  readonly adults: number;
  readonly children: number;
  readonly pets: number;
  readonly payment: BookingPricingPayment;
}

export interface BookingPricingRequestFacts extends BookingPricingRequest {
  readonly guests: number;
  readonly nights: number;
}

/**
 * Bounded input for projecting accommodation-only nightly rates. This is a
 * pricing-domain result, not a quote: occupancy, cleaning, pets, discounts,
 * availability, and minimum-stay rules are deliberately outside its meaning.
 */
export interface BookingNightlyRateRequest {
  readonly resourceId: string;
  readonly currency: string;
  /** Inclusive civil date. */
  readonly rangeStartDate: string;
  /** Exclusive civil date. */
  readonly rangeEndDate: string;
}

export interface BookingNightlyRate {
  readonly date: string;
  readonly amountMinor: number;
}

export interface BookingNightlyRateEvaluation {
  readonly evaluatorVersion: typeof BOOKING_PRICING_EVALUATOR_VERSION;
  readonly planId: string;
  readonly planVersion: number;
  readonly resourceId: string;
  readonly currency: string;
  readonly rangeStartDate: string;
  readonly rangeEndDate: string;
  readonly rates: readonly BookingNightlyRate[];
}

export type BookingPricingTraceCategory =
  | 'accommodation'
  | 'minimum-stay'
  | 'cleaning-fee'
  | 'occupancy-surcharge'
  | 'pet-surcharge'
  | 'full-payment-discount'
  | 'length-of-stay-discount'
  | 'stay-discount-exclusion';

export type BookingPricingFact = string | number | boolean;

export interface BookingPricingRuleTrace {
  readonly category: BookingPricingTraceCategory;
  readonly ruleId: string;
  readonly ruleVersion: number;
  readonly date?: string;
  readonly facts: Readonly<Record<string, BookingPricingFact>>;
}

export interface BookingPricingLineItem {
  readonly category: 'accommodation' | 'mandatory-fee' | 'discount';
  readonly code: string;
  readonly date?: string;
  readonly quantity: number;
  readonly unitMinor: number;
  readonly amountMinor: number;
  readonly ruleId: string;
  readonly ruleVersion: number;
}

export interface BookingPricingEvaluation {
  readonly evaluatorVersion: typeof BOOKING_PRICING_EVALUATOR_VERSION;
  readonly planId: string;
  readonly planVersion: number;
  readonly currency: string;
  readonly request: BookingPricingRequestFacts;
  readonly lineItems: readonly BookingPricingLineItem[];
  readonly traces: readonly BookingPricingRuleTrace[];
  readonly accommodationTotalMinor: number;
  readonly mandatoryFeesTotalMinor: number;
  readonly discountTotalMinor: number;
  readonly grandTotalMinor: number;
  readonly rounding: 'half-up';
}

export type BookingPricingFailureCode =
  | 'invalid-input'
  | 'no-nightly-rate'
  | 'minimum-stay'
  | 'currency-mismatch'
  | 'resource-mismatch'
  | 'ambiguous-rule'
  | 'unsupported-pet-count'
  | 'overflow';

export interface BookingPricingFailure {
  readonly ok: false;
  readonly code: BookingPricingFailureCode;
  readonly message: string;
  readonly path?: string;
  readonly ruleIds?: readonly string[];
}

export interface BookingPricingSuccess {
  readonly ok: true;
  readonly value: BookingPricingEvaluation;
}

export type BookingPricingResult =
  BookingPricingSuccess | BookingPricingFailure;

export type BookingNightlyRateResult =
  | { readonly ok: true; readonly value: BookingNightlyRateEvaluation }
  | BookingPricingFailure;
