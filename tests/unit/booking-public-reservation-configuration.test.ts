import { describe, expect, it, vi } from 'vitest';
import { readBookingPublicReservationConfiguration } from '@carlinacms/module-booking/server/public-reservation-configuration';

const testKey = (byte: number) => Buffer.alloc(32, byte).toString('base64url');

function publicEnvironment(
  overrides: Record<string, string | undefined> = {}
): Record<string, string | undefined> {
  return {
    BOOKING_PUBLIC_RESERVATION_POLICY_VERSION: 'example-booking-v1',
    BOOKING_PUBLIC_RESERVATION_RESOURCE_ID:
      '11111111-1111-4111-8111-111111111111',
    BOOKING_PUBLIC_RESERVATION_SYSTEM_ACTOR_ID: 'booking-public-reservation-v1',
    BOOKING_PUBLIC_RESERVATION_PAYMENT_MODE: 'deposit',
    BOOKING_PUBLIC_RESERVATION_HOLD_DURATION_SECONDS: '120',
    BOOKING_PUBLIC_RESERVATION_TERMS_DOCUMENT_CODE: 'terms-and-conditions',
    BOOKING_PUBLIC_RESERVATION_TERMS_VERSION_LABEL: '2026-08-01',
    BOOKING_PUBLIC_RESERVATION_TERMS_LOCALE: 'pl',
    BOOKING_PUBLIC_RESERVATION_PRIVACY_DOCUMENT_CODE: 'privacy-policy',
    BOOKING_PUBLIC_RESERVATION_PRIVACY_VERSION_LABEL: '2026-08-01',
    BOOKING_PUBLIC_RESERVATION_PRIVACY_LOCALE: 'pl',
    BOOKING_PUBLIC_PROTOCOL_HMAC_KEY: testKey(21),
    BOOKING_PUBLIC_CSRF_ACTIVE_KEY_ID: 'booking-public-current',
    BOOKING_PUBLIC_CSRF_KEYS_JSON: JSON.stringify([
      { id: 'booking-public-current', key: testKey(22) },
      { id: 'booking-public-retiring', key: testKey(23) }
    ]),
    BOOKING_PUBLIC_RESUME_ACTIVE_KEY_ID: 'booking-resume-current',
    BOOKING_PUBLIC_RESUME_KEYS_JSON: JSON.stringify([
      { id: 'booking-resume-current', key: testKey(24) },
      { id: 'booking-resume-retiring', key: testKey(25) }
    ]),
    BOOKING_PUBLIC_RESUME_TTL_SECONDS: '600',
    BOOKING_PUBLIC_ABUSE_FALLBACK_URLS_JSON: JSON.stringify({
      en: '/en/contact'
    }),
    ORIGIN: 'http://127.0.0.1:5173',
    ...overrides
  };
}

describe('Booking public reservation configuration', () => {
  it('keeps public Booking profile activation lazy and controller-owned', () => {
    const configuration =
      readBookingPublicReservationConfiguration(publicEnvironment());
    expect(configuration.resourceResolver.resolveResourceId()).toBe(
      '11111111-1111-4111-8111-111111111111'
    );
    expect(
      configuration.policy.requiredLegalDocuments.map(
        (entry) => entry.requirementCode
      )
    ).toEqual(['terms', 'privacy']);
    expect(configuration.systemActor).toEqual({
      surface: 'system',
      systemActorId: 'booking-public-reservation-v1'
    });
    expect(configuration.publicCanonicalOrigin).toBe('http://127.0.0.1:5173');
    expect(configuration.publicAllowsLoopbackHttpDevelopment).toBe(true);
    expect(configuration.abuseFallbackUrls).toEqual({ en: '/en/contact' });
    expect(Object.getPrototypeOf(configuration.abuseFallbackUrls)).toBeNull();
    expect(configuration.publicCsrfProtector.cookieOptions()).toEqual({
      name: 'carlinacms_booking_csrf',
      path: '/',
      secure: false,
      httpOnly: true,
      sameSite: 'strict',
      maxAge: 3600
    });
    expect(configuration.publicResume.cookie).toEqual({
      name: 'carlinacms_booking_resume',
      path: '/',
      secure: false,
      httpOnly: true,
      sameSite: 'strict',
      maxAge: 600
    });
    const resume = configuration.publicResume.issue(
      'booking-public-correlation-1'
    );
    expect(resume).toMatchObject({ keyId: 'booking-resume-current' });
    expect(resume.token).toMatch(
      /^booking-resume-current\.[A-Za-z0-9_-]{43}$/u
    );
    expect(resume.hash).toMatch(/^[a-f0-9]{64}$/u);
    expect(configuration.publicResume.protect(resume.token)).toEqual({
      keyId: resume.keyId,
      hash: resume.hash
    });
    const replayCandidates = configuration.publicResume.candidates(
      'booking-public-correlation-1'
    );
    expect(replayCandidates.map((candidate) => candidate.keyId)).toEqual([
      'booking-resume-current',
      'booking-resume-retiring'
    ]);
    expect(replayCandidates).toContainEqual(resume);
    expect(
      configuration.publicResume.protect(
        replayCandidates.find(
          (candidate) => candidate.keyId === 'booking-resume-retiring'
        )!.token
      )
    ).toEqual({
      keyId: 'booking-resume-retiring',
      hash: replayCandidates.find(
        (candidate) => candidate.keyId === 'booking-resume-retiring'
      )!.hash
    });
    expect(
      configuration.publicResume.protect('booking-resume-current.invalid')
    ).toBeUndefined();
    expect(JSON.stringify(configuration)).not.toContain(testKey(24));
    const token = configuration.publicCsrfProtector.issue();
    expect(configuration.publicCsrfProtector.validate(token, token)).toBe(true);
    expect(
      configuration.publicProtocolKeyedProtector.digest(
        'probe',
        'public-protocol.partition'
      )
    ).toMatch(/^[a-f0-9]{64}$/u);
  });

  it('rejects public Booking credentials reused across the three public key domains', () => {
    expect(() =>
      readBookingPublicReservationConfiguration(
        publicEnvironment({
          BOOKING_PUBLIC_CSRF_KEYS_JSON: JSON.stringify([
            { id: 'booking-public-current', key: testKey(21) }
          ])
        })
      )
    ).toThrow(/Booking public reservation configuration is invalid/u);
  });

  it.each([
    [
      'missing active key id',
      { BOOKING_PUBLIC_RESUME_ACTIVE_KEY_ID: undefined }
    ],
    ['invalid key ring', { BOOKING_PUBLIC_RESUME_KEYS_JSON: 'not-json' }],
    ['active key absent', { BOOKING_PUBLIC_RESUME_ACTIVE_KEY_ID: 'missing' }],
    ['ttl below bound', { BOOKING_PUBLIC_RESUME_TTL_SECONDS: '59' }],
    ['ttl above bound', { BOOKING_PUBLIC_RESUME_TTL_SECONDS: '901' }]
  ])('rejects %s public resume configuration', (_label, overrides) => {
    expect(() =>
      readBookingPublicReservationConfiguration(
        publicEnvironment({ ORIGIN: 'https://example.test', ...overrides })
      )
    ).toThrow(/Booking public reservation configuration is invalid/u);
  });

  it('defaults the resume cookie to strict and honours an explicit lax policy', () => {
    const strict =
      readBookingPublicReservationConfiguration(publicEnvironment());
    expect(strict.publicResume.cookie.sameSite).toBe('strict');
    const explicit = readBookingPublicReservationConfiguration(
      publicEnvironment(),
      undefined,
      { resumeCookieSameSite: 'strict' }
    );
    expect(explicit.publicResume.cookie.sameSite).toBe('strict');
    const lax = readBookingPublicReservationConfiguration(
      publicEnvironment(),
      undefined,
      { resumeCookieSameSite: 'lax' }
    );
    expect(lax.publicResume.cookie.sameSite).toBe('lax');
  });

  it('rejects an invalid resume cookie SameSite policy', () => {
    expect(() =>
      readBookingPublicReservationConfiguration(
        publicEnvironment(),
        undefined,
        { resumeCookieSameSite: 'none' } as never
      )
    ).toThrow(/The resume cookie SameSite policy is invalid/u);
  });

  it('claims the three Booking public key domains with their configured bytes', () => {
    const claimKeys = vi.fn();
    readBookingPublicReservationConfiguration(publicEnvironment(), claimKeys);
    expect(claimKeys).toHaveBeenCalledTimes(3);
    expect(claimKeys).toHaveBeenNthCalledWith(1, 'booking.public-protocol', [
      Buffer.from(testKey(21), 'base64url')
    ]);
    expect(claimKeys).toHaveBeenNthCalledWith(2, 'booking.public-csrf', [
      Buffer.from(testKey(22), 'base64url'),
      Buffer.from(testKey(23), 'base64url')
    ]);
    expect(claimKeys).toHaveBeenNthCalledWith(3, 'booking.public-resume', [
      Buffer.from(testKey(24), 'base64url'),
      Buffer.from(testKey(25), 'base64url')
    ]);
  });

  it('serves the base policy to every locale when no locale list is configured', () => {
    const configuration =
      readBookingPublicReservationConfiguration(publicEnvironment());
    expect(configuration.configuredLocales).toEqual(['pl']);
    expect(Object.isFrozen(configuration.configuredLocales)).toBe(true);
    expect(configuration.policyForLocale('pl')).toBe(configuration.policy);
    // Without the locale list the documents stay in their legal locale.
    expect(configuration.policyForLocale('de')).toBe(configuration.policy);
    expect(
      configuration
        .policyForLocale('de')
        ?.requiredLegalDocuments.map((document) => document.locale)
    ).toEqual(['pl', 'pl']);
  });

  it('copies the legal documents for every configured locale', () => {
    const configuration = readBookingPublicReservationConfiguration(
      publicEnvironment({
        BOOKING_PUBLIC_RESERVATION_LOCALES: 'pl,de'
      })
    );
    expect(configuration.configuredLocales).toEqual(['pl', 'de']);
    const german = configuration.policyForLocale('de');
    expect(german).toEqual({
      policyVersion: 'example-booking-v1',
      requiredLegalDocuments: [
        {
          requirementCode: 'terms',
          documentCode: 'terms-and-conditions',
          versionLabel: '2026-08-01',
          locale: 'de',
          kind: 'acknowledged'
        },
        {
          requirementCode: 'privacy',
          documentCode: 'privacy-policy',
          versionLabel: '2026-08-01',
          locale: 'de',
          kind: 'presented'
        }
      ]
    });
    expect(german?.policyVersion).toBe(configuration.policy.policyVersion);
    expect(
      german?.requiredLegalDocuments.map((entry) => entry.versionLabel)
    ).toEqual(
      configuration.policy.requiredLegalDocuments.map(
        (entry) => entry.versionLabel
      )
    );
    expect(Object.isFrozen(german)).toBe(true);
    expect(configuration.policyForLocale('pl')).toEqual(configuration.policy);
  });

  it('returns no policy for a locale outside the configured list', () => {
    const configuration = readBookingPublicReservationConfiguration(
      publicEnvironment({
        BOOKING_PUBLIC_RESERVATION_LOCALES: 'pl,de'
      })
    );
    expect(configuration.policyForLocale('fr')).toBeUndefined();
  });

  it.each([
    ['empty list', '', /BOOKING_PUBLIC_RESERVATION_LOCALES is invalid/u],
    [
      'untrimmed entry',
      'pl, de',
      /must be a unique comma-separated locale list/u
    ],
    [
      'more than twelve locales',
      'pl,de,en,fr,es,it,nl,pt,sv,da,no,fi,cs',
      /must be a unique comma-separated locale list/u
    ],
    [
      'invalid locale',
      'pl,1x',
      /must be a unique comma-separated locale list/u
    ],
    [
      'duplicate locale',
      'pl,pl',
      /must be a unique comma-separated locale list/u
    ],
    [
      'legal locale missing',
      'en,de',
      /must be a unique comma-separated locale list/u
    ]
  ])('rejects a %s', (_label, locales, message) => {
    expect(() =>
      readBookingPublicReservationConfiguration(
        publicEnvironment({
          BOOKING_PUBLIC_RESERVATION_LOCALES: locales
        })
      )
    ).toThrow(message);
  });
});
