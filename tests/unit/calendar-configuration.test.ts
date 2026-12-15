import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  configuredCalendarProviderKey,
  hashCalendarBearerToken,
  readCalendarConfiguration
} from '@carlinacms/module-calendar/server/configuration';

function testKey(byte: number): string {
  return Buffer.alloc(32, byte).toString('base64url');
}

function icalendarEnvironment(): Record<string, string | undefined> {
  const feedUrl = 'https://calendar.example.test/private/export.ics';
  return {
    CALENDAR_CHANNELS_JSON: JSON.stringify([
      {
        code: 'airbnb-import',
        label: 'Airbnb availability',
        provider: 'icalendar',
        credentialReference: 'airbnb-feed',
        resourceReference: 'example-stay',
        direction: 'import',
        timezone: 'Europe/Warsaw',
        stalenessThresholdSeconds: 10_800
      }
    ]),
    CALENDAR_CREDENTIALS_JSON: JSON.stringify([
      {
        reference: 'airbnb-feed',
        provider: 'icalendar',
        feedUrl,
        allowedOrigins: ['https://calendar.example.test']
      }
    ]),
    CALENDAR_ICALENDAR_EXPORTS_JSON: JSON.stringify([
      {
        tokenHash: 'a'.repeat(64),
        resourceReference: 'example-stay',
        sourceCode: 'airbnb-export',
        productId: '-//Example//CarlinaCMS Availability//EN',
        uidDomain: 'calendar.example.test',
        summary: 'Unavailable',
        rangePastDays: 30,
        rangeFutureDays: 548
      }
    ]),
    CALENDAR_PROTECTED_ACTIVE_KEY_ID: 'current',
    CALENDAR_PROTECTED_KEYS_JSON: JSON.stringify([
      {
        id: 'current',
        key: testKey(7)
      }
    ])
  };
}

function googleEnvironment(
  redirectUri: string
): Record<string, string | undefined> {
  return {
    CALENDAR_CHANNELS_JSON: JSON.stringify([
      {
        calendarId: 'calendar@example.test',
        code: 'example',
        credentialReference: 'google-main',
        direction: 'bidirectional',
        label: 'Example calendar',
        permissionProfile: 'owned',
        provider: 'google',
        publicationSummary: 'Reservation',
        resourceReference: 'example-resource',
        stalenessThresholdSeconds: 3_600,
        timezone: 'Europe/Warsaw'
      }
    ]),
    CALENDAR_CREDENTIALS_JSON: JSON.stringify([
      {
        provider: 'google',
        reference: 'google-main',
        refreshToken: 'test-refresh-token'
      }
    ]),
    CALENDAR_ICALENDAR_EXPORTS_JSON: '[]',
    GOOGLE_CALENDAR_CLIENT_ID: 'test-client-id',
    GOOGLE_CALENDAR_CLIENT_SECRET: 'test-client-secret',
    GOOGLE_CALENDAR_REDIRECT_URI: redirectUri
  };
}

function eventSelectionEnvironment(
  eventSelection?: unknown
): Record<string, string | undefined> {
  return {
    CALENDAR_CHANNELS_JSON: JSON.stringify([
      {
        code: 'airbnb-ical',
        credentialReference: 'feed-main',
        direction: 'import',
        label: 'Airbnb',
        provider: 'icalendar',
        resourceReference: 'example-stay',
        stalenessThresholdSeconds: 3_600,
        timezone: 'Europe/Warsaw',
        ...(eventSelection === undefined ? {} : { eventSelection })
      }
    ]),
    CALENDAR_CREDENTIALS_JSON: JSON.stringify([
      {
        allowedOrigins: ['https://calendar.example.test'],
        feedUrl: 'https://calendar.example.test/private.ics',
        provider: 'icalendar',
        reference: 'feed-main'
      }
    ]),
    CALENDAR_ICALENDAR_EXPORTS_JSON: '[]'
  };
}

describe('Calendar server configuration', () => {
  it('normalizes bounded channel authority and derives the provider key', () => {
    const configuration = readCalendarConfiguration(icalendarEnvironment());
    expect(configuration.channels).toHaveLength(1);
    expect(Object.isFrozen(configuration)).toBe(true);
    expect(configuration.google).toBeUndefined();
    const channel = configuration.channels[0]!;
    const credential = configuration.credentials[0]!;
    expect(Object.isFrozen(channel)).toBe(true);
    expect(configuredCalendarProviderKey(channel, credential)).toBe(
      createHash('sha256')
        .update(
          'icalendar-feed\0https://calendar.example.test/private/export.ics',
          'utf8'
        )
        .digest('hex')
    );
    expect(hashCalendarBearerToken('a'.repeat(43))).toMatch(/^[a-f0-9]{64}$/u);
  });

  it('rejects an outbound bearer token that is not 43-128 base64url characters', () => {
    expect(hashCalendarBearerToken('')).toBe('');
    expect(hashCalendarBearerToken('a'.repeat(42))).toBe('');
    expect(hashCalendarBearerToken('a'.repeat(129))).toBe('');
    expect(hashCalendarBearerToken(`${'a'.repeat(42)}!`)).toBe('');
  });

  it('reads no Google variable without a Google channel', () => {
    const environment = new Proxy(icalendarEnvironment(), {
      get(target, property, receiver) {
        if (
          typeof property === 'string' &&
          property.startsWith('GOOGLE_CALENDAR_')
        ) {
          throw new Error(`${property} was read without a Google channel.`);
        }
        return Reflect.get(target, property, receiver);
      }
    });
    expect(readCalendarConfiguration(environment).google).toBeUndefined();
  });

  it('rejects a channel without a matching provider credential', () => {
    const environment = icalendarEnvironment();
    environment.CALENDAR_CREDENTIALS_JSON = JSON.stringify([
      {
        reference: 'other-feed',
        provider: 'icalendar',
        feedUrl: 'https://calendar.example.test/other.ics',
        allowedOrigins: ['https://calendar.example.test']
      }
    ]);
    expect(() => readCalendarConfiguration(environment)).toThrow(
      /Channel airbnb-import has no matching provider credential\./u
    );
  });

  it('rejects duplicate channel codes', () => {
    const environment = icalendarEnvironment();
    const channel = JSON.parse(environment.CALENDAR_CHANNELS_JSON!);
    environment.CALENDAR_CHANNELS_JSON = JSON.stringify([
      channel[0],
      channel[0]
    ]);
    expect(() => readCalendarConfiguration(environment)).toThrow(
      /CALENDAR_CHANNELS_JSON contains duplicate codes\./u
    );
  });

  it('rejects duplicate credential references', () => {
    const environment = icalendarEnvironment();
    const credential = JSON.parse(environment.CALENDAR_CREDENTIALS_JSON!);
    environment.CALENDAR_CREDENTIALS_JSON = JSON.stringify([
      credential[0],
      credential[0]
    ]);
    expect(() => readCalendarConfiguration(environment)).toThrow(
      /CALENDAR_CREDENTIALS_JSON contains duplicate references\./u
    );
  });

  it('rejects duplicate export token hashes', () => {
    const environment = icalendarEnvironment();
    const feed = JSON.parse(environment.CALENDAR_ICALENDAR_EXPORTS_JSON!);
    environment.CALENDAR_ICALENDAR_EXPORTS_JSON = JSON.stringify([
      feed[0],
      feed[0]
    ]);
    expect(() => readCalendarConfiguration(environment)).toThrow(
      /CALENDAR_ICALENDAR_EXPORTS_JSON contains duplicate token hashes\./u
    );
  });

  it('rejects an iCalendar channel that is not inbound', () => {
    const environment = icalendarEnvironment();
    const channel = JSON.parse(environment.CALENDAR_CHANNELS_JSON!);
    channel[0].direction = 'export';
    environment.CALENDAR_CHANNELS_JSON = JSON.stringify(channel);
    expect(() => readCalendarConfiguration(environment)).toThrow(
      /iCalendar feed connections are inbound; configure outbound feeds separately\./u
    );
  });
});

describe('readCalendarConfiguration Google OAuth redirect URI', () => {
  it.each([
    'http://localhost:5173/oauth/callback',
    'http://127.0.0.1:5173/oauth/callback',
    'http://[::1]:5173/oauth/callback',
    'https://calendar.example.test/oauth/callback'
  ])('accepts %s', (redirectUri) => {
    expect(
      readCalendarConfiguration(googleEnvironment(redirectUri)).google
        ?.redirectUri
    ).toBe(new URL(redirectUri).href);
  });

  it.each([
    'http://calendar.example.test/oauth/callback',
    'http://localhost:5173/oauth/\u0001callback',
    'http://localhost:5173/oauth/\u007fcallback',
    'http://localhost.evil.test/oauth/callback',
    'http://user:password@localhost:5173/oauth/callback',
    'http://@localhost:5173/oauth/callback',
    'http://localhost:5173/oauth/callback#state',
    'http://localhost:5173/oauth/callback#',
    'https://user:password@calendar.example.test/oauth/callback',
    'https://calendar.example.test/oauth/callback#state'
  ])('rejects %s', (redirectUri) => {
    expect(() =>
      readCalendarConfiguration(googleEnvironment(redirectUri))
    ).toThrow(/GOOGLE_CALENDAR_REDIRECT_URI/u);
  });
});

describe('readCalendarConfiguration iCalendar URL restrictions', () => {
  it('rejects an HTTP loopback feed URL', () => {
    const environment: Record<string, string | undefined> = {
      CALENDAR_CHANNELS_JSON: JSON.stringify([
        {
          code: 'feed',
          credentialReference: 'feed-main',
          direction: 'import',
          label: 'Example feed',
          provider: 'icalendar',
          resourceReference: 'example-resource',
          stalenessThresholdSeconds: 3_600,
          timezone: 'Europe/Warsaw'
        }
      ]),
      CALENDAR_CREDENTIALS_JSON: JSON.stringify([
        {
          allowedOrigins: ['https://calendar.example.test'],
          feedUrl: 'http://localhost:5173/calendar.ics',
          provider: 'icalendar',
          reference: 'feed-main'
        }
      ]),
      CALENDAR_ICALENDAR_EXPORTS_JSON: '[]'
    };

    expect(() => readCalendarConfiguration(environment)).toThrow(/feedUrl/u);
  });
});

describe('iCalendar event-selection policy', () => {
  it('preserves the default and requires an explicit reservations-only selection', () => {
    const legacy = readCalendarConfiguration(eventSelectionEnvironment())
      .channels[0];
    expect(legacy).not.toHaveProperty('eventSelection');
    for (const selection of ['all-events', 'airbnb-reservations']) {
      const channel = readCalendarConfiguration(
        eventSelectionEnvironment(selection)
      ).channels[0];
      expect(channel).toHaveProperty('eventSelection', selection);
    }
  });

  it.each(['reserved', 'airbnb', null, true, 1])(
    'rejects an unsupported selection: %s',
    (selection) => {
      expect(() =>
        readCalendarConfiguration(eventSelectionEnvironment(selection))
      ).toThrow(/eventSelection/u);
    }
  );
});
