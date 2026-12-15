import { describe, expect, it, vi } from 'vitest';

import type { SiteDefinition } from '@carlinacms/core/site-definition';
import {
  legalReceiptCapability,
  outboundCommunicationTimelineCapability,
  partyDirectoryCapability
} from '@carlinacms/core/private-domain-capabilities';
import type { CapabilityContract } from '@carlinacms/core/capabilities';
import type { CapabilityProvider } from '@carlinacms/sveltekit/server/capabilities';
import {
  composeSite,
  defineContribution,
  provide
} from '@carlinacms/sveltekit/server/composition';
import {
  publicProtocolAbuseProofCapability,
  publicProtocolAbuseProofProtocolCollection
} from '@carlinacms/sveltekit/server/operations/abuse-proof';
import type { PublicProtocolDatabase } from '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure';
import {
  BOOKING_ABUSE_PROTOCOL_IDS,
  createBookingAbuseProtection
} from '@carlinacms/module-booking/server/public-abuse-protection';
import { bookingContribution } from '@carlinacms/module-booking/server/contribution';
import { readBookingPublicReservationConfiguration } from '@carlinacms/module-booking/server/public-reservation-configuration';

const guard = vi.hoisted(() => ({
  check: vi.fn(
    async () =>
      ({ allowed: true }) as {
        allowed: boolean;
        retryAfterSeconds?: number;
      }
  ),
  options: [] as Record<string, unknown>[]
}));

vi.mock(
  '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('@carlinacms/sveltekit/server/operations/public-protocol-infrastructure')
      >();
    return {
      ...actual,
      createDatabaseBackedPublicProtocolGuardPorts: (
        options: Parameters<
          typeof actual.createDatabaseBackedPublicProtocolGuardPorts
        >[0]
      ) => {
        guard.options.push(options as unknown as Record<string, unknown>);
        return {
          abuseLimiter: { check: guard.check }
        } as unknown as ReturnType<
          typeof actual.createDatabaseBackedPublicProtocolGuardPorts
        >;
      }
    };
  }
);

const testKey = (byte: number) => Buffer.alloc(32, byte).toString('base64url');

function publicEnvironment(
  overrides: Record<string, string | undefined> = {}
): Record<string, string | undefined> {
  return {
    BOOKING_LEGAL_HOLD_REASON_CODE: 'legal-hold',
    BOOKING_INTAKE_EVIDENCE_ACTIVE_KEY_ID: 'intake',
    BOOKING_INTAKE_EVIDENCE_KEYS_JSON: JSON.stringify([
      { id: 'intake', key: testKey(20) }
    ]),
    BOOKING_COMMUNICATION_INTERNAL_RECIPIENT: 'ops@example.test',
    BOOKING_COMMUNICATION_INTERNAL_LOCALE: 'en',
    BOOKING_COMMUNICATION_MESSAGE_ID_DOMAIN: 'example.test',
    BOOKING_COMMUNICATION_RETENTION_DAYS: '30',
    BOOKING_PUBLIC_RESERVATION_POLICY_VERSION: 'example-booking-v1',
    BOOKING_PUBLIC_RESERVATION_RESOURCE_ID:
      '11111111-1111-4111-8111-111111111111',
    BOOKING_PUBLIC_RESERVATION_SYSTEM_ACTOR_ID: 'booking-public-reservation-v1',
    BOOKING_PUBLIC_RESERVATION_PAYMENT_MODE: 'deposit',
    BOOKING_PUBLIC_RESERVATION_HOLD_DURATION_SECONDS: '120',
    BOOKING_PUBLIC_RESERVATION_TERMS_DOCUMENT_CODE: 'terms-and-conditions',
    BOOKING_PUBLIC_RESERVATION_TERMS_VERSION_LABEL: '2026-08-01',
    BOOKING_PUBLIC_RESERVATION_TERMS_LOCALE: 'en',
    BOOKING_PUBLIC_RESERVATION_PRIVACY_DOCUMENT_CODE: 'privacy-policy',
    BOOKING_PUBLIC_RESERVATION_PRIVACY_VERSION_LABEL: '2026-08-01',
    BOOKING_PUBLIC_RESERVATION_PRIVACY_LOCALE: 'en',
    BOOKING_PUBLIC_PROTOCOL_HMAC_KEY: testKey(21),
    BOOKING_PUBLIC_CSRF_ACTIVE_KEY_ID: 'booking-public-current',
    BOOKING_PUBLIC_CSRF_KEYS_JSON: JSON.stringify([
      { id: 'booking-public-current', key: testKey(22) }
    ]),
    BOOKING_PUBLIC_RESUME_ACTIVE_KEY_ID: 'booking-resume-current',
    BOOKING_PUBLIC_RESUME_KEYS_JSON: JSON.stringify([
      { id: 'booking-resume-current', key: testKey(24) }
    ]),
    BOOKING_PUBLIC_RESUME_TTL_SECONDS: '600',
    BOOKING_PUBLIC_ABUSE_FALLBACK_URLS_JSON: JSON.stringify({
      en: '/en/contact'
    }),
    ORIGIN: 'http://127.0.0.1:5173',
    ...overrides
  };
}

function configuration(
  overrides: Record<string, string | undefined> = {}
): ReturnType<typeof readBookingPublicReservationConfiguration> {
  return readBookingPublicReservationConfiguration(
    publicEnvironment(overrides)
  );
}

function provider() {
  const issueChallenge = vi.fn(
    async (input: { protocolId: string; partition: string }) =>
      new Response(JSON.stringify({ protocol: input.protocolId }), {
        status: 200
      })
  );
  const verifyProof = vi.fn(async () => ({ outcome: 'accepted' as const }));
  return { issueChallenge, verifyProof };
}

const database = { transaction: vi.fn(), select: vi.fn() };

function abuseProtection(
  providerValue = provider(),
  configurationValue = configuration()
) {
  return {
    provider: providerValue,
    protection: createBookingAbuseProtection({
      configuration: configurationValue,
      database: database as unknown as PublicProtocolDatabase,
      provider: providerValue
    })
  };
}

function challengeRequest(
  headers: Record<string, string> = {},
  method = 'GET'
): Request {
  return new Request('http://127.0.0.1:5173/en/booking/abuse-challenge', {
    method,
    headers
  });
}

describe('Booking abuse-protection fallback destinations', () => {
  it.each([
    ['missing value', undefined, /fallback URLs must be valid JSON/u],
    ['invalid JSON', '{', /fallback URLs must be valid JSON/u],
    ['an array', '[]', /fallback URLs must be an object/u],
    ['no locales', '{}', /fallback URLs must contain 1-16 locales/u],
    [
      'seventeen locales',
      JSON.stringify(
        Object.fromEntries(
          Array.from({ length: 17 }, (_, index) => [
            String.fromCharCode(97 + (index % 26)) +
              String.fromCharCode(97 + Math.floor(index / 26)),
            `/${index}`
          ])
        )
      ),
      /fallback URLs must contain 1-16 locales/u
    ],
    [
      'a bad locale',
      JSON.stringify({ '1x': '/contact' }),
      /fallback URL entry is invalid/u
    ],
    [
      'a protocol-relative path',
      JSON.stringify({ en: '//elsewhere.test/contact' }),
      /fallback URL entry is invalid/u
    ],
    [
      'a control character',
      `${JSON.stringify({ en: '/en/contact' })}\u0001`,
      /fallback URLs must be valid JSON/u
    ]
  ])('rejects %s', (_label, value, message) => {
    expect(() =>
      configuration({ BOOKING_PUBLIC_ABUSE_FALLBACK_URLS_JSON: value })
    ).toThrow(message);
  });

  it('serves a frozen null-prototype map of local paths', () => {
    const urls = configuration().abuseFallbackUrls;
    expect(urls).toEqual({ en: '/en/contact' });
    expect(Object.getPrototypeOf(urls)).toBeNull();
    expect(Object.isFrozen(urls)).toBe(true);
  });
});

describe('Booking abuse-protection routes', () => {
  it('formats the challenge URL for every registered protocol', () => {
    const { protection } = abuseProtection();
    for (const protocolId of BOOKING_ABUSE_PROTOCOL_IDS) {
      expect(protection.challengeUrl('en', protocolId)).toBe(
        `/en/booking/abuse-challenge?protocol=${encodeURIComponent(protocolId)}`
      );
      expect(protection.challengeUrl('pt-BR', protocolId)).toBe(
        `/pt-BR/booking/abuse-challenge?protocol=${encodeURIComponent(protocolId)}`
      );
    }
    expect(protection.isProtocolId(BOOKING_ABUSE_PROTOCOL_IDS[0])).toBe(true);
    expect(protection.isProtocolId('booking.public-reservation.unknown')).toBe(
      false
    );
    expect(protection.isProtocolId(undefined)).toBe(false);
  });

  it('rejects an invalid locale or an unregistered protocol', () => {
    const { protection } = abuseProtection();
    for (const locale of ['', 'en/us', 'en_US', '1x'])
      expect(() =>
        protection.challengeUrl(locale, BOOKING_ABUSE_PROTOCOL_IDS[0])
      ).toThrow('Booking abuse challenge request is invalid.');
    expect(() =>
      protection.challengeUrl('en', 'booking.public-reservation.unknown')
    ).toThrow('Booking abuse challenge request is invalid.');
  });

  it('answers the configured fallback and refuses a locale without one', () => {
    const { protection } = abuseProtection();
    expect(protection.fallbackHref('en')).toBe('/en/contact');
    expect(() => protection.fallbackHref('pl')).toThrow(
      'Booking abuse-protection fallback is not configured for this locale.'
    );
  });

  it('accepts only a same-origin browser navigation challenge request', () => {
    const { protection } = abuseProtection();
    const canonical = 'http://127.0.0.1:5173/en/booking';
    expect(
      protection.isChallengeRequest(
        challengeRequest({ 'sec-fetch-site': 'same-origin' }, 'POST')
      )
    ).toBe(false);
    expect(protection.isChallengeRequest(challengeRequest())).toBe(false);
    expect(
      protection.isChallengeRequest(
        challengeRequest({ 'sec-fetch-site': 'cross-site' })
      )
    ).toBe(false);
    expect(
      protection.isChallengeRequest(
        challengeRequest({
          'sec-fetch-site': 'same-origin',
          origin: 'https://elsewhere.test'
        })
      )
    ).toBe(false);
    expect(
      protection.isChallengeRequest(
        challengeRequest({ 'sec-fetch-site': 'same-origin' })
      )
    ).toBe(false);
    expect(
      protection.isChallengeRequest(
        challengeRequest({
          'sec-fetch-site': 'same-origin',
          referer: 'https://elsewhere.test/en/booking'
        })
      )
    ).toBe(false);
    expect(
      protection.isChallengeRequest(
        challengeRequest({
          'sec-fetch-site': 'same-origin',
          referer: 'not-a-url'
        })
      )
    ).toBe(false);
    expect(
      protection.isChallengeRequest(
        challengeRequest({
          'sec-fetch-site': 'same-origin',
          origin: 'http://127.0.0.1:5173',
          referer: canonical
        })
      )
    ).toBe(true);
    expect(
      protection.isChallengeRequest(
        challengeRequest({
          'sec-fetch-site': 'same-origin',
          referer: canonical
        })
      )
    ).toBe(true);
  });
});

describe('Booking abuse-protection challenge issuing', () => {
  it('returns the issued provider response after one shared rate-limit check', async () => {
    guard.check.mockClear();
    guard.options.length = 0;
    guard.check.mockResolvedValueOnce({ allowed: true });
    const { protection, provider: fake } = abuseProtection();
    const issued = await protection.issueChallenge({
      protocolId: 'booking.public-reservation.offer',
      partition: 'ip:203.0.113.10'
    });

    expect(issued.kind).toBe('issued');
    if (issued.kind !== 'issued') throw new Error('unreachable');
    expect(issued.response.status).toBe(200);
    await expect(issued.response.json()).resolves.toEqual({
      protocol: 'booking.public-reservation.offer'
    });
    expect(fake.issueChallenge).toHaveBeenCalledWith({
      protocolId: 'booking.public-reservation.offer',
      partition: 'ip:203.0.113.10'
    });
    expect(Object.isFrozen(issued)).toBe(true);
    expect(guard.check).toHaveBeenCalledTimes(1);
    expect(guard.check).toHaveBeenCalledWith({
      protocolId: 'booking.abuse-challenge.issue',
      partition: 'ip:203.0.113.10',
      correlationId: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
      )
    });

    // The limiter is built once and keeps its exact policy.
    await protection.issueChallenge({
      protocolId: 'booking.public-reservation.confirm',
      partition: 'ip:203.0.113.10'
    });
    expect(guard.options).toHaveLength(1);
    expect(guard.options[0]).toMatchObject({
      canonicalOrigin: 'http://127.0.0.1:5173',
      allowLoopbackHttpDevelopment: true,
      policies: {
        'booking.abuse-challenge.issue': {
          windowSeconds: 60,
          maxRequests: 60,
          idempotencyTtlSeconds: 60,
          maxRetryAfterSeconds: 60
        }
      }
    });
    expect(guard.check).toHaveBeenCalledTimes(2);
  });

  it('returns the bounded retry after a limited request without issuing', async () => {
    guard.check.mockClear();
    guard.check.mockResolvedValueOnce({
      allowed: false,
      retryAfterSeconds: 42
    });
    const limited = abuseProtection();
    const result = await limited.protection.issueChallenge({
      protocolId: 'booking.public-reservation.payment',
      partition: 'ip:203.0.113.11'
    });
    expect(result).toEqual({ kind: 'rate-limited', retryAfterSeconds: 42 });
    expect(Object.isFrozen(result)).toBe(true);
    expect(limited.provider.issueChallenge).not.toHaveBeenCalled();

    guard.check.mockResolvedValueOnce({ allowed: false });
    await expect(
      limited.protection.issueChallenge({
        protocolId: 'booking.public-reservation.payment',
        partition: 'ip:203.0.113.11'
      })
    ).resolves.toEqual({ kind: 'rate-limited', retryAfterSeconds: 60 });
  });
});

const site = {
  id: 'test-site',
  name: 'Test site',
  localization: {
    primaryLocale: 'en',
    fallbackLocale: 'en',
    locales: [
      {
        code: 'en',
        englishName: 'English',
        nativeName: 'English',
        direction: 'ltr',
        ogLocale: 'en_GB',
        status: 'active',
        sortOrder: 1
      }
    ]
  },
  mail: { defaultFrom: 'site@example.test' }
} as unknown as SiteDefinition;

/** A stub port value; these paths validate only the members named here. */
function portStub<TContract>(
  capability: CapabilityContract<TContract>,
  value: Record<string, unknown>
): CapabilityProvider<TContract> {
  return provide(capability, value as unknown as TContract);
}

function composeBooking(publicReservation: boolean) {
  const ports: CapabilityProvider[] = [
    portStub(outboundCommunicationTimelineCapability, {
      recordAccepted: vi.fn()
    })
  ];
  if (publicReservation) {
    ports.push(
      portStub(partyDirectoryCapability, { upsertBySourceKey: vi.fn() }),
      portStub(legalReceiptCapability, { recordReceipt: vi.fn() }),
      portStub(publicProtocolAbuseProofCapability, provider())
    );
  }
  const contribution = bookingContribution({ publicReservation });
  const composition = composeSite({
    site,
    registry: { hasModule: () => true },
    database: () => ({ transaction: vi.fn(), select: vi.fn() }),
    contributions: [
      contribution,
      defineContribution({
        id: 'test.ports',
        provides: ports.map((port) => port.capability),
        bind: () => ({ ports })
      })
    ],
    environment: () => publicEnvironment()
  });
  return {
    composition,
    contribution,
    services: composition.services(contribution)
  };
}

describe('Booking abuse-protection contribution wiring', () => {
  it('requires the port and registers five protocol entries only with the guest flow', () => {
    const guest = composeBooking(true);
    expect(
      guest.contribution.requires?.map((entry) => entry.capability.id)
    ).toContain(publicProtocolAbuseProofCapability.id);
    expect(guest.contribution.adds?.map((entry) => entry.id)).toContain(
      publicProtocolAbuseProofProtocolCollection.id
    );
    expect(
      guest.composition
        .collect(publicProtocolAbuseProofProtocolCollection)
        .map((entry) => entry.protocolId)
    ).toEqual([...BOOKING_ABUSE_PROTOCOL_IDS]);
    // Binding composes the abuse protection without calling the port.
    expect(guest.services.publicReservation?.abuse.fallbackHref('en')).toBe(
      '/en/contact'
    );
    expect(
      guest.services.publicReservation?.abuse.proofVerifier.verify
    ).toBeTypeOf('function');

    const base = composeBooking(false);
    expect(
      base.contribution.requires?.map((entry) => entry.capability.id)
    ).not.toContain(publicProtocolAbuseProofCapability.id);
    expect(base.contribution.adds?.map((entry) => entry.id)).not.toContain(
      publicProtocolAbuseProofProtocolCollection.id
    );
    expect(
      base.composition.collect(publicProtocolAbuseProofProtocolCollection)
    ).toEqual([]);
    expect(base.services.publicReservation).toBeUndefined();
  });
});
