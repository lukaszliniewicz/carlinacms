import { describe, expect, it } from 'vitest';
import { createStarterProfile } from '../../scripts/verification/crm-starter/profile.mjs';

const profiles = [
  'crm',
  'crm-consent',
  'crm-booking',
  'crm-consent-booking',
  'crm-consent-booking-payments',
  'crm-consent-booking-payments-stripe-checkout',
  'crm-consent-booking-payments-stripe-checkout-calendar'
];

describe('CRM starter expectation profiles', () => {
  it('accepts exactly the supported creation profiles', () => {
    for (const profile of profiles) {
      expect(() => createStarterProfile(profile)).not.toThrow();
    }
    expect(() => createStarterProfile('booking')).toThrow(
      'CRM starter verification received an unsupported creation profile.'
    );
    expect(() => createStarterProfile('')).toThrow(
      'CRM starter verification received an unsupported creation profile.'
    );
  });

  it('composes adoption and inventories for representative profiles', () => {
    const crm = createStarterProfile();
    const booking = createStarterProfile('crm-booking');
    const payments = createStarterProfile('crm-consent-booking-payments');
    const calendar = createStarterProfile(
      'crm-consent-booking-payments-stripe-checkout-calendar'
    );
    for (const profile of [
      booking,
      createStarterProfile('crm-consent-booking'),
      payments,
      createStarterProfile('crm-consent-booking-payments-stripe-checkout'),
      calendar
    ]) {
      expect(profile.installedBookingSchemaVersion).toBe(23);
      expect(profile.adoptedBookingSchemaVersion).toBe(23);
    }

    expect(crm.expectedAdoptionMigrationCount).toBe(15);
    expect(crm.includesBooking).toBe(false);
    // Every profile composes through contributions and keeps no wiring files.
    for (const profile of [
      crm,
      createStarterProfile('crm-consent'),
      booking,
      createStarterProfile('crm-consent-booking'),
      payments,
      createStarterProfile('crm-consent-booking-payments-stripe-checkout'),
      calendar
    ]) {
      expect(profile.expectedCrmSourceFiles).toContain(
        'src/lib/site/server/selected-contributions.ts'
      );
      expect(
        profile.expectedCrmSourceFiles.filter((file) =>
          /^quality\/|-(?:config|composition|database|worker)\.ts$|selected-(?:application|capability|operation)-|routes\/admin\//u.test(
            file
          )
        )
      ).toEqual([]);
    }
    expect(booking.expectedAdoptionMigrationCount).toBe(38);
    expect(booking.includesBooking).toBe(true);
    expect(booking.includesPayments).toBe(false);
    expect(payments.expectedAdoptionMigrationCount).toBe(50);
    expect(payments.includesPayments).toBe(true);
    expect(payments.isStripeCheckout).toBe(false);
    expect(calendar.expectedAdoptionMigrationCount).toBe(52);
    expect(calendar.includesCalendar).toBe(true);
    expect(calendar.isStripeCheckout).toBe(true);
    expect(calendar.expectedCrmSourceFiles).toContain(
      'src/routes/api/stripe/webhook/+server.ts'
    );
    expect(payments.expectedCrmSourceFiles).not.toContain(
      'src/routes/api/stripe/webhook/+server.ts'
    );
    expect(calendar.forbiddenClientIdentifiers).toContain(
      'CALENDAR_CREDENTIALS_JSON'
    );
    expect(payments.forbiddenClientIdentifiers).not.toContain(
      'CALENDAR_CREDENTIALS_JSON'
    );
    // The Booking oracle is complete in every profile; assertions are profile-gated.
    expect(booking.expectedBookingTables).toEqual(
      payments.expectedBookingTables
    );
    expect(booking.expectedBookingTables).toContain('booking_payment_holds');
    const cancellationRequestColumns = booking.expectedBookingColumns.find(
      ([tableName]) => tableName === 'booking_cancellation_requests'
    )?.[1];
    expect(cancellationRequestColumns?.split(',')).toHaveLength(21);
    expect(
      cancellationRequestColumns?.endsWith(',financial_proof_hash,resolution')
    ).toBe(true);
    expect(booking.expectedBookingChecks).toContain(
      'booking_cancellation_requests_resolution_ck'
    );
    expect(
      booking.expectedBookingChecks.filter((name) => name === 'resolution')
    ).toHaveLength(1);
  });

  it('returns independent mutable oracle data on every call', () => {
    const untouched = createStarterProfile('crm-consent-booking-payments');
    const first = createStarterProfile('crm-consent-booking-payments');
    const expected = structuredClone({
      bookingColumn: untouched.expectedBookingColumnsV9[0],
      bookingIndex: untouched.expectedBookingIndexes[0],
      paymentColumn: untouched.expectedPaymentsColumns.payments_obligations,
      sourceFiles: untouched.expectedCrmSourceFiles,
      forbidden: untouched.forbiddenClientIdentifiers
    });

    first.expectedBookingColumnsV9[0][0] = 'changed';
    first.expectedBookingIndexes[0][1] = 'changed';
    first.expectedPaymentsColumns.payments_obligations[0] = 'changed';
    first.expectedCrmSourceFiles.push('changed');
    first.forbiddenClientIdentifiers.push('changed');

    const next = createStarterProfile('crm-consent-booking-payments');
    expect(next.expectedBookingColumnsV9[0]).toEqual(expected.bookingColumn);
    expect(next.expectedBookingIndexes[0]).toEqual(expected.bookingIndex);
    expect(next.expectedPaymentsColumns.payments_obligations).toEqual(
      expected.paymentColumn
    );
    expect(next.expectedCrmSourceFiles).toEqual(expected.sourceFiles);
    expect(next.forbiddenClientIdentifiers).toEqual(expected.forbidden);
  });
});
