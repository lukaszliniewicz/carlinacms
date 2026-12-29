import {
  isBookingPublicCommercialTerms,
  type BookingPublicCommercialTerms
} from '../public/commercial-terms';
import { bookingPaymentScheduleDepositAmount } from './payment-schedule';
import {
  BOOKING_QUOTE_SNAPSHOT_VERSION,
  serializeBookingQuoteSnapshotV2,
  type BookingQuoteSnapshotAny
} from './quote-snapshot';

/** A valid immutable quote has amounts unsuitable for this display contract. */
export class BookingQuoteCommercialTermsError extends Error {
  readonly code = 'unschedulable-payment-amounts' as const;

  constructor() {
    super('Invalid booking commercial payment amounts.');
    this.name = 'BookingQuoteCommercialTermsError';
  }
}

/** Derive display terms solely from immutable validated quote evidence. */
export function projectBookingQuoteCommercialTerms(
  snapshot: BookingQuoteSnapshotAny
): BookingPublicCommercialTerms | undefined {
  if (snapshot.snapshotVersion === BOOKING_QUOTE_SNAPSHOT_VERSION)
    return undefined;
  serializeBookingQuoteSnapshotV2(snapshot);
  const policy = snapshot.reservationPolicy;
  const totalMinor = snapshot.evaluation.grandTotalMinor;
  const payment = snapshot.evaluation.request.payment;
  const depositMinor =
    policy.deposit.mode === 'none'
      ? 0
      : bookingPaymentScheduleDepositAmount(totalMinor, policy);
  if (
    policy.deposit.mode !== 'none' &&
    (!Number.isSafeInteger(depositMinor) ||
      depositMinor <= 0 ||
      depositMinor > totalMinor)
  )
    throw new BookingQuoteCommercialTermsError();
  const confirmationPaymentMinor =
    payment === 'full'
      ? totalMinor
      : policy.deposit.mode === 'none'
        ? 0
        : policy.balanceDue.mode === 'on-confirmation'
          ? totalMinor
          : depositMinor;
  const cancellation =
    policy.cancellation.mode === 'tiered'
      ? Object.freeze({
          mode: policy.cancellation.mode,
          refundBasis: policy.cancellation.refundBasis,
          tiers: Object.freeze(
            policy.cancellation.tiers.map((tier) =>
              Object.freeze({
                minimumDaysBeforeArrival: tier.minimumDaysBeforeArrival,
                refundBasisPoints: tier.refundBasisPoints
              })
            )
          )
        })
      : Object.freeze({ mode: policy.cancellation.mode });
  const result = Object.freeze({
    kind: 'booking-commercial-terms-v1' as const,
    currency: snapshot.resource.currency,
    timezone: snapshot.resource.timezone,
    payment,
    totalMinor,
    depositMinor,
    confirmationPaymentMinor,
    balanceMinor: totalMinor - confirmationPaymentMinor,
    ...(policy.deposit.mode === 'none'
      ? {}
      : { depositDueWithinHours: policy.deposit.dueWithinHours }),
    balanceDue: Object.freeze({ ...policy.balanceDue }),
    cancellation
  });
  if (!isBookingPublicCommercialTerms(result))
    throw new Error('Invalid booking commercial terms.');
  return result;
}

/**
 * Omit only incompatible unused deposit display rules on historical full
 * quotes. `agreedTotalMinor` is the price staff changed before the first
 * payment; such a change moves the balance and never the first payment.
 */
export function projectBookingQuoteCommercialTermsForDisplay(
  snapshot: BookingQuoteSnapshotAny,
  agreedTotalMinor?: number
): BookingPublicCommercialTerms | undefined {
  try {
    const terms = projectBookingQuoteCommercialTerms(snapshot);
    if (!terms || agreedTotalMinor === undefined) return terms;
    const agreed = Object.freeze({
      ...terms,
      totalMinor: agreedTotalMinor,
      balanceMinor: agreedTotalMinor - terms.confirmationPaymentMinor
    });
    if (!isBookingPublicCommercialTerms(agreed))
      throw new Error('Invalid booking commercial terms.');
    return agreed;
  } catch (error) {
    if (
      error instanceof BookingQuoteCommercialTermsError &&
      error.code === 'unschedulable-payment-amounts' &&
      snapshot.evaluation.request.payment === 'full'
    )
      return undefined;
    throw error;
  }
}
