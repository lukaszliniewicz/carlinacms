import type { BookingQuoteDetail, BookingQuoteSummary } from '../contracts';
import type { bookingQuotes, bookingReservations } from '../db-schema';
import {
  BOOKING_QUOTE_SNAPSHOT_V2_VERSION,
  rehydrateBookingQuoteSnapshot,
  rehydrateBookingQuoteSnapshotV2,
  type BookingQuoteSnapshotV2Header
} from '../quote-snapshot';

function quoteStatus(
  row: typeof bookingQuotes.$inferSelect,
  now: Date
): 'offered' | 'expired' {
  return row.offerExpiresAt && row.offerExpiresAt.getTime() <= now.getTime()
    ? 'expired'
    : 'offered';
}

function storedPayment(value: unknown): 'deposit' | 'full' {
  if (value !== 'deposit' && value !== 'full')
    throw new Error('corrupt quote payment');
  return value;
}

export function quoteSummary(
  row: typeof bookingQuotes.$inferSelect,
  now: Date
): BookingQuoteSummary {
  const payment = storedPayment(row.payment);
  return Object.freeze({
    id: row.id,
    resourceId: row.resourceId,
    resourceVersion: row.resourceVersion,
    resourceCode: row.resourceCode,
    resourceLabel: row.resourceLabel,
    resourceTimezone: row.resourceTimezone,
    resourceCurrency: row.resourceCurrency,
    pricingPlanId: row.pricingPlanId,
    pricingPlanVersion: row.pricingPlanVersion,
    ...(row.reservationPolicyId
      ? { reservationPolicyId: row.reservationPolicyId }
      : {}),
    ...(row.reservationPolicyVersion !== null
      ? { reservationPolicyVersion: row.reservationPolicyVersion }
      : {}),
    ...(row.reservationPolicyHash
      ? { reservationPolicyHash: row.reservationPolicyHash }
      : {}),
    evaluatorVersion: row.evaluatorVersion,
    snapshotVersion: row.snapshotVersion,
    snapshotHash: row.snapshotHash,
    arrival: row.arrival,
    departure: row.departure,
    adults: row.adults,
    children: row.children,
    pets: row.pets,
    payment,
    accommodationTotalMinor: row.accommodationTotalMinor,
    mandatoryFeesTotalMinor: row.mandatoryFeesTotalMinor,
    discountTotalMinor: row.discountTotalMinor,
    grandTotalMinor: row.grandTotalMinor,
    issuedAt: row.issuedAt.toISOString(),
    ...(row.offerExpiresAt
      ? { offerExpiresAt: row.offerExpiresAt.toISOString() }
      : {}),
    status: quoteStatus(row, now)
  });
}

function quoteHeader(row: typeof bookingQuotes.$inferSelect) {
  const payment = storedPayment(row.payment);
  return {
    resourceId: row.resourceId,
    resourceVersion: row.resourceVersion,
    resourceCode: row.resourceCode,
    resourceLabel: row.resourceLabel,
    resourceTimezone: row.resourceTimezone,
    resourceCurrency: row.resourceCurrency,
    pricingPlanId: row.pricingPlanId,
    pricingPlanVersion: row.pricingPlanVersion,
    evaluatorVersion: row.evaluatorVersion,
    snapshotVersion: row.snapshotVersion,
    snapshotHash: row.snapshotHash,
    arrival: row.arrival,
    departure: row.departure,
    adults: row.adults,
    children: row.children,
    pets: row.pets,
    payment,
    accommodationTotalMinor: row.accommodationTotalMinor,
    mandatoryFeesTotalMinor: row.mandatoryFeesTotalMinor,
    discountTotalMinor: row.discountTotalMinor,
    grandTotalMinor: row.grandTotalMinor
  };
}

function quoteHeaderV2(
  row: typeof bookingQuotes.$inferSelect
): BookingQuoteSnapshotV2Header {
  if (
    !row.reservationPolicyId ||
    row.reservationPolicyVersion === null ||
    !row.reservationPolicyHash
  )
    throw new Error('Stored v2 quote has no policy header.');
  return {
    ...quoteHeader(row),
    reservationPolicyId: row.reservationPolicyId,
    reservationPolicyVersion: row.reservationPolicyVersion,
    reservationPolicyHash: row.reservationPolicyHash
  };
}

export function quoteDetail(
  row: typeof bookingQuotes.$inferSelect,
  now: Date
): BookingQuoteDetail {
  const summary = quoteSummary(row, now);
  const snapshot =
    row.snapshotVersion === BOOKING_QUOTE_SNAPSHOT_V2_VERSION
      ? rehydrateBookingQuoteSnapshotV2(row.snapshot, quoteHeaderV2(row))
      : rehydrateBookingQuoteSnapshot(row.snapshot, quoteHeader(row));
  return Object.freeze({ ...summary, snapshot });
}

export function verifiedReservationQuote(
  reservation: Pick<
    typeof bookingReservations.$inferSelect,
    'quoteId' | 'resourceId' | 'quoteSnapshotHash' | 'arrival' | 'departure'
  >,
  quote: typeof bookingQuotes.$inferSelect,
  now: Date
): BookingQuoteDetail {
  if (
    quote.id !== reservation.quoteId ||
    quote.resourceId !== reservation.resourceId ||
    quote.snapshotHash !== reservation.quoteSnapshotHash ||
    quote.arrival !== reservation.arrival ||
    quote.departure !== reservation.departure
  ) {
    throw new Error('corrupt booking reservation quote linkage');
  }
  const detail = quoteDetail(quote, now);
  if (
    detail.id !== reservation.quoteId ||
    detail.resourceId !== reservation.resourceId ||
    detail.snapshotHash !== reservation.quoteSnapshotHash ||
    detail.arrival !== reservation.arrival ||
    detail.departure !== reservation.departure ||
    detail.resourceTimezone !== detail.snapshot.resource.timezone
  ) {
    throw new Error('corrupt booking reservation quote snapshot');
  }
  return detail;
}
