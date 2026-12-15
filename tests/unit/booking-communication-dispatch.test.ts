import { describe, expect, it } from 'vitest';
import {
  normalizeBookingCommunicationDispatchConfiguration,
  planBookingCommunicationDispatches,
  planBookingCancellationCommunicationDispatches,
  resolveBookingCommunicationLocale
} from '@carlinacms/module-booking/server/communication';
import type { BookingGuestSnapshot } from '@carlinacms/module-booking/server/reservation-intake';
import { createBookingAdminService } from '@carlinacms/module-booking/server/service';

const NOW = new Date('2026-08-27T12:00:00.000Z');
const GUEST: BookingGuestSnapshot = {
  snapshotVersion: 'booking-guest-snapshot-v1',
  snapshotId: 'guest-snapshot-1',
  partyId: 'party-1',
  partyVersion: 1,
  preferredLocale: 'pl-PL',
  givenName: 'Alicja',
  familyName: 'Gość',
  email: 'guest@example.com',
  phone: '+48123456789',
  address: {
    streetAddress: 'ul. Testowa 1',
    postalCode: '00-001',
    locality: 'Warsaw',
    countryCode: 'PL'
  }
};

function configuration() {
  return normalizeBookingCommunicationDispatchConfiguration({
    internalRecipient: 'bookings@example.com',
    internalLocale: 'en',
    messageIdDomain: 'Mail.Example.com',
    retentionDays: 30
  })!;
}

describe('Booking atomic communication dispatch planning', () => {
  it('plans cancellation notices with distinct lifecycle keys and no financial promises', () => {
    const plans = planBookingCancellationCommunicationDispatches({
      reservationId: 'reservation-1',
      partyId: 'party-1',
      guest: GUEST,
      arrival: '2026-09-01',
      departure: '2026-09-05',
      resourceName: 'Fixture',
      guestCount: 2,
      now: NOW,
      dispatchIds: [
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222'
      ],
      configuration: configuration()
    });
    expect(plans.map((plan) => plan.topic)).toEqual([
      'reservation-cancellation',
      'reservation-cancellation-internal-notification'
    ]);
    expect(plans[0].renderedText).toContain(
      'Twoja rezerwacja została anulowana.'
    );
    expect(plans[1].renderedText).toContain(
      'The booking cancellation is complete.'
    );
    expect(plans[0].deduplicationKey).not.toBe(
      'booking:reservation-1:reservation-confirmation'
    );
    expect(plans[0].payload).toEqual({
      contractVersion: 'booking-communication-dispatch-v1',
      dispatchId: plans[0].id
    });
  });
  it('validates and normalizes explicit installation configuration', () => {
    const value = configuration();
    expect(value).toEqual({
      internalRecipient: 'bookings@example.com',
      internalLocale: 'en',
      messageIdDomain: 'mail.example.com',
      retentionDays: 30
    });
    expect(Object.isFrozen(value)).toBe(true);
    expect(() =>
      normalizeBookingCommunicationDispatchConfiguration({
        internalRecipient: 'bookings@example.com',
        internalLocale: 'en',
        messageIdDomain: 'mail.example.com',
        retentionDays: 0
      })
    ).toThrow(/retentionDays/u);
    expect(() =>
      normalizeBookingCommunicationDispatchConfiguration({
        internalRecipient: 'not-an-email',
        internalLocale: 'en',
        messageIdDomain: 'mail.example.com',
        retentionDays: 30
      })
    ).toThrow(/Recipient/u);
    expect(() =>
      normalizeBookingCommunicationDispatchConfiguration({
        internalRecipient: 'bookings@example.com',
        internalLocale: 'en',
        messageIdDomain: 'not a dns name',
        retentionDays: 30
      })
    ).toThrow(/Domain/u);
  });

  it('maps supported BCP47-like guest locales to the closed catalogue', () => {
    expect(resolveBookingCommunicationLocale('pl')).toBe('pl');
    expect(resolveBookingCommunicationLocale('pl-PL')).toBe('pl');
    expect(resolveBookingCommunicationLocale('en-US')).toBe('en');
    expect(resolveBookingCommunicationLocale('de-DE')).toBe('de');
    expect(() => resolveBookingCommunicationLocale('enochian')).toThrow(
      /supported/u
    );
    expect(() => resolveBookingCommunicationLocale('pluto')).toThrow(
      /supported/u
    );
  });

  it('plans exactly two immutable snapshots with minimal non-PII jobs', () => {
    const plans = planBookingCommunicationDispatches({
      reservationId: 'reservation-1',
      partyId: 'party-1',
      guest: GUEST,
      arrival: '2026-09-01',
      departure: '2026-09-05',
      resourceName: 'Seaside Villa',
      guestCount: 4,
      now: NOW,
      dispatchIds: [
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222'
      ],
      configuration: configuration()
    });
    const [guest, internal] = plans;

    expect(guest.topic).toBe('reservation-confirmation');
    expect(guest.recipientKind).toBe('guest');
    expect(guest.locale).toBe('pl');
    expect(internal.topic).toBe('reservation-internal-notification');
    expect(internal.recipientKind).toBe('internal');
    expect(internal.recipient).toBe('bookings@example.com');
    expect(guest.messageId).toBe(
      '<booking.11111111-1111-4111-8111-111111111111@mail.example.com>'
    );
    expect(internal.messageId).toBe(
      '<booking.22222222-2222-4222-8222-222222222222@mail.example.com>'
    );
    expect(guest.deduplicationKey).toBe(
      'booking:reservation-1:reservation-confirmation'
    );
    expect(internal.correlationId).toBe('booking:reservation-1');
    expect(guest.payload).toEqual({
      contractVersion: 'booking-communication-dispatch-v1',
      dispatchId: guest.id
    });
    expect(JSON.stringify(guest.payload)).not.toContain('guest@example.com');
    expect(JSON.stringify(guest.payload)).not.toContain('Alicja');
    expect(guest.retentionExpiresAt.toISOString()).toBe(
      '2026-09-26T12:00:00.000Z'
    );
    expect(Object.isFrozen(plans)).toBe(true);
    expect(Object.isFrozen(guest)).toBe(true);
    expect(Object.isFrozen(guest.payload)).toBe(true);
    expect(guest.renderedText).toContain('Alicja Gość');
    expect(internal.renderedText).toContain('guest@example.com');
  });

  it('renders the German catalogue and fails closed outside the supported locales', () => {
    const german = planBookingCommunicationDispatches({
      reservationId: 'reservation-1',
      partyId: 'party-1',
      guest: { ...GUEST, preferredLocale: 'de-DE' },
      arrival: '2026-09-01',
      departure: '2026-09-05',
      resourceName: 'Seaside Villa',
      guestCount: 4,
      now: NOW,
      dispatchIds: [
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222'
      ],
      configuration: configuration()
    });
    expect(german[0].locale).toBe('de');
    expect(german[0].renderedText).toContain('Guten Tag Alicja Gość');

    expect(() =>
      planBookingCommunicationDispatches({
        reservationId: 'reservation-1',
        partyId: 'party-1',
        guest: { ...GUEST, preferredLocale: 'fr-FR' },
        arrival: '2026-09-01',
        departure: '2026-09-05',
        resourceName: 'Seaside Villa',
        guestCount: 4,
        now: NOW,
        dispatchIds: [
          '11111111-1111-4111-8111-111111111111',
          '22222222-2222-4222-8222-222222222222'
        ],
        configuration: configuration()
      })
    ).toThrow(/supported/u);
  });

  it('rejects provider-incompatible email and impossible zero-guest plans', () => {
    const base = {
      reservationId: 'reservation-1',
      partyId: 'party-1',
      guest: GUEST,
      arrival: '2026-09-01',
      departure: '2026-09-05',
      resourceName: 'Seaside Villa',
      guestCount: 4,
      now: NOW,
      dispatchIds: [
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222'
      ] as const,
      configuration: configuration()
    };
    expect(() =>
      planBookingCommunicationDispatches({
        ...base,
        guest: { ...GUEST, email: 'guest..name@example.com' }
      })
    ).toThrow(/email/u);
    expect(() =>
      planBookingCommunicationDispatches({
        ...base,
        guestCount: 0
      })
    ).toThrow(/count/u);
  });

  it('does not silently ignore communication configuration on a custom repository', () => {
    expect(() =>
      createBookingAdminService({
        database: {} as never,
        repository: {} as never,
        communication: configuration()
      })
    ).toThrow(/custom repository/u);
  });
});
