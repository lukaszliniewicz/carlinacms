import { describe, expect, it, vi } from 'vitest';

import type {
  AvailabilityConstraintConsumerContract,
  AvailabilityPublicationSourceContract
} from '@carlinacms/core/private-domain-capabilities';
import type { CalendarChannelAdapter } from '@carlinacms/module-calendar/server/channel-sync';
import type { CalendarChannelPublicationAdapter } from '@carlinacms/module-calendar/server/channel-publication';
import type { CalendarChannelProvider } from '@carlinacms/module-calendar/server/channel-providers';
import {
  configuredCalendarProviderKey,
  readCalendarConfiguration
} from '@carlinacms/module-calendar/server/configuration';
import {
  createCalendarConfiguredChannelService,
  type CalendarConfiguredChannelServiceOptions
} from '@carlinacms/module-calendar/server/configured-channels';
import type {
  CalendarConnectionDetail,
  CalendarRepository
} from '@carlinacms/module-calendar/server/contracts';
import type { CalendarProtectedValueCodec } from '@carlinacms/module-calendar/server/protected-values';

const NOW = '2026-08-30T10:00:00.000Z';
const CONNECTION_ID = '00000000-0000-4000-8000-000000000001';

const googleChannel = {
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
};
const googleCredential = {
  provider: 'google',
  reference: 'google-main',
  refreshToken: 'test-refresh-token'
};
const feedChannel = {
  code: 'airbnb',
  credentialReference: 'feed-main',
  direction: 'import',
  label: 'Airbnb availability',
  provider: 'icalendar',
  resourceReference: 'example-stay',
  stalenessThresholdSeconds: 10_800,
  timezone: 'Europe/Warsaw'
};
const feedCredential = {
  allowedOrigins: ['https://calendar.example.test'],
  feedUrl: 'https://calendar.example.test/private.ics',
  provider: 'icalendar',
  reference: 'feed-main'
};

function environment(
  channels: readonly unknown[],
  credentials: readonly unknown[],
  google = false
): Record<string, string | undefined> {
  return {
    CALENDAR_CHANNELS_JSON: JSON.stringify(channels),
    CALENDAR_CREDENTIALS_JSON: JSON.stringify(credentials),
    CALENDAR_ICALENDAR_EXPORTS_JSON: '[]',
    ...(google
      ? {
          GOOGLE_CALENDAR_CLIENT_ID: 'test-client-id',
          GOOGLE_CALENDAR_CLIENT_SECRET: 'test-client-secret',
          GOOGLE_CALENDAR_REDIRECT_URI:
            'https://calendar.example.test/oauth/callback'
        }
      : {})
  };
}

function googleConfiguration() {
  return readCalendarConfiguration(
    environment([googleChannel], [googleCredential], true)
  );
}

function feedConfiguration() {
  return readCalendarConfiguration(
    environment([feedChannel], [feedCredential])
  );
}

const syncAdapter: CalendarChannelAdapter = { synchronize: vi.fn() };
const publicationAdapter: CalendarChannelPublicationAdapter = {
  publish: vi.fn(),
  cancel: vi.fn()
};

interface ProviderOverrides extends Partial<CalendarChannelProvider> {
  readonly verifyChannel?: CalendarChannelProvider['verifyChannel'];
}

function provider(overrides: ProviderOverrides = {}): CalendarChannelProvider {
  // The overrides replace whole members; the result is a complete provider.
  return {
    provider: 'google',
    providerKey: 'google-calendar',
    label: 'Google Calendar',
    verifyChannel: vi.fn(async () => 'verified-provider-key'),
    createSyncAdapter: vi.fn(() => syncAdapter),
    createPublicationAdapter: vi.fn(() => publicationAdapter),
    ...overrides
  } as CalendarChannelProvider;
}

const constraintConsumer: AvailabilityConstraintConsumerContract = {
  applyConstraint: vi.fn()
};
const publicationSource: AvailabilityPublicationSourceContract = {
  readAvailability: vi.fn()
};
const protectedValues: CalendarProtectedValueCodec = {
  protect: vi.fn(),
  unprotect: vi.fn()
};

function connection(
  overrides: Partial<CalendarConnectionDetail> = {}
): CalendarConnectionDetail {
  return {
    id: CONNECTION_ID,
    code: 'example',
    label: 'Example calendar',
    providerKey: 'google-calendar',
    credentialReference: 'google-main',
    resourceReference: 'example-resource',
    direction: 'bidirectional',
    timezone: 'Europe/Warsaw',
    state: 'active',
    stalenessThresholdSeconds: 3_600,
    version: 1,
    createdAt: NOW,
    updatedAt: NOW,
    sync: {
      connectionId: CONNECTION_ID,
      status: 'never-synced',
      cursorPresent: false,
      consecutiveFailures: 0,
      version: 1,
      updatedAt: NOW
    },
    ...overrides
  };
}

function stubRepository(items: readonly CalendarConnectionDetail[] = []) {
  // Only the members the configured-channel service and its coordinators read.
  return {
    listConnections: vi.fn(async () => items),
    readConnection: vi.fn(
      async (id: string) =>
        items.find((candidate) => candidate.id === id) ?? null
    ),
    readSyncState: vi.fn(async () => null),
    readEventByProviderKey: vi.fn(async () => null),
    listActivePublicationsForSync: vi.fn(async () => []),
    upsertPublication: vi.fn(async () => ({ kind: 'unavailable' }))
  } as unknown as CalendarRepository;
}

function options(
  overrides: Partial<CalendarConfiguredChannelServiceOptions> = {}
): CalendarConfiguredChannelServiceOptions {
  return {
    configuration: googleConfiguration(),
    repository: stubRepository(),
    protectedValues,
    providers: [provider()],
    constraintConsumer,
    publicationSource,
    systemActorId: 'calendar-channel-worker',
    ...overrides
  };
}

describe('Calendar configured channel service', () => {
  it('rejects a provider entry without the required members', () => {
    expect(() =>
      createCalendarConfiguredChannelService(
        options({
          configuration: feedConfiguration(),
          providers: [
            {
              provider: 'icalendar',
              providerKey: 'icalendar-availability',
              label: 'iCalendar feed',
              verifyChannel: vi.fn(),
              createSyncAdapter: 42
            } as unknown as CalendarChannelProvider
          ]
        })
      )
    ).toThrow('Calendar channel provider "icalendar" is invalid.');

    expect(() =>
      createCalendarConfiguredChannelService(
        options({
          configuration: feedConfiguration(),
          providers: [{} as unknown as CalendarChannelProvider]
        })
      )
    ).toThrow('Calendar channel provider "?" is invalid.');
  });

  it('rejects a duplicate provider and a duplicate provider key', () => {
    expect(() =>
      createCalendarConfiguredChannelService(
        options({
          configuration: feedConfiguration(),
          providers: [
            provider({ provider: 'icalendar', providerKey: 'one' }),
            provider({ provider: 'icalendar', providerKey: 'two' })
          ]
        })
      )
    ).toThrow('Calendar channel provider "icalendar" is registered twice.');

    expect(() =>
      createCalendarConfiguredChannelService(
        options({
          configuration: feedConfiguration(),
          providers: [
            provider({ provider: 'one', providerKey: 'shared' }),
            provider({ provider: 'two', providerKey: 'shared' })
          ]
        })
      )
    ).toThrow('Calendar channel provider "two" is registered twice.');
  });

  it('rejects a configured channel no contribution provides', () => {
    expect(() =>
      createCalendarConfiguredChannelService(
        options({ configuration: feedConfiguration() })
      )
    ).toThrow(
      'Calendar channel "airbnb" uses provider "icalendar", which no contribution provides.'
    );
  });

  it('lists the configured channels with their provider labels and installed state', async () => {
    const configuration = readCalendarConfiguration(
      environment(
        [googleChannel, feedChannel],
        [googleCredential, feedCredential],
        true
      )
    );
    const channels = createCalendarConfiguredChannelService(
      options({
        configuration,
        repository: stubRepository([connection()]),
        providers: [
          provider(),
          provider({
            provider: 'icalendar',
            providerKey: 'icalendar-availability',
            label: 'iCalendar feed',
            createPublicationAdapter: undefined
          })
        ]
      })
    );

    const listed = await channels.listConfigured();
    expect(Object.isFrozen(listed)).toBe(true);
    expect(listed).toEqual([
      {
        code: 'example',
        label: 'Example calendar',
        provider: 'google',
        providerLabel: 'Google Calendar',
        direction: 'bidirectional',
        timezone: 'Europe/Warsaw',
        installed: true
      },
      {
        code: 'airbnb',
        label: 'Airbnb availability',
        provider: 'icalendar',
        providerLabel: 'iCalendar feed',
        direction: 'import',
        timezone: 'Europe/Warsaw',
        installed: false
      }
    ]);
    expect(Object.isFrozen(listed[0])).toBe(true);
  });

  it('prepares the template input after the provider verifies the channel', async () => {
    const configuration = googleConfiguration();
    const channel = configuration.channels[0]!;
    const credential = configuration.credentials[0]!;
    const verified = provider();
    const channels = createCalendarConfiguredChannelService(
      options({ configuration, providers: [verified] })
    );

    await expect(channels.prepare('example')).resolves.toEqual({
      code: 'example',
      label: 'Example calendar',
      providerKey: 'google-calendar',
      providerCalendarKey: 'verified-provider-key',
      credentialReference: 'google-main',
      resourceReference: 'example-resource',
      direction: 'bidirectional',
      timezone: 'Europe/Warsaw',
      stalenessThresholdSeconds: 3_600
    });
    expect(verified.verifyChannel).toHaveBeenCalledWith({
      channel,
      credential,
      configuration,
      providerCalendarKey: configuredCalendarProviderKey(channel, credential)
    });
  });

  it('rejects an unknown configured channel code', async () => {
    const channels = createCalendarConfiguredChannelService(options());
    await expect(channels.prepare('missing')).rejects.toThrow(
      'Configured Calendar channel was not found.'
    );
  });

  it('resolves a sync coordinator only for an active, matching inbound connection', async () => {
    const matching = connection();
    const inactive = connection({ id: 'inactive', state: 'paused' });
    const exporting = connection({ id: 'exporting', direction: 'export' });
    const changed = connection({ id: 'changed', resourceReference: 'other' });
    const candidate = provider();
    const channels = createCalendarConfiguredChannelService(
      options({
        repository: stubRepository([matching, inactive, exporting, changed]),
        providers: [candidate]
      })
    );

    await expect(
      channels.resolveSyncCoordinator('missing')
    ).resolves.toBeNull();
    await expect(
      channels.resolveSyncCoordinator('inactive')
    ).resolves.toBeNull();
    await expect(
      channels.resolveSyncCoordinator('exporting')
    ).resolves.toBeNull();
    await expect(
      channels.resolveSyncCoordinator('changed')
    ).resolves.toBeNull();

    const coordinator = await channels.resolveSyncCoordinator(CONNECTION_ID);
    expect(coordinator).not.toBeNull();
    expect(Object.keys(coordinator ?? {})).toEqual(['synchronize']);
    expect(candidate.createSyncAdapter).toHaveBeenCalledWith({
      channel: googleConfiguration().channels[0],
      credential: googleConfiguration().credentials[0],
      configuration: googleConfiguration()
    });
  });

  it('resolves a publication coordinator only for an outbound publishing provider', async () => {
    const importOnly = connection({ id: 'inbound', direction: 'import' });
    const candidate = provider();
    const channels = createCalendarConfiguredChannelService(
      options({
        repository: stubRepository([connection(), importOnly]),
        providers: [candidate]
      })
    );

    await expect(
      channels.resolvePublicationCoordinator('inbound')
    ).resolves.toBeNull();
    const coordinator =
      await channels.resolvePublicationCoordinator(CONNECTION_ID);
    expect(coordinator).not.toBeNull();
    expect(Object.keys(coordinator ?? {})).toEqual(['publish']);
    expect(candidate.createPublicationAdapter).toHaveBeenCalledTimes(1);

    const inboundOnly = createCalendarConfiguredChannelService(
      options({
        repository: stubRepository([connection()]),
        providers: [
          provider({
            provider: 'icalendar',
            providerKey: 'icalendar-availability',
            createPublicationAdapter: undefined
          })
        ],
        configuration: feedConfiguration()
      })
    );
    await expect(
      inboundOnly.resolvePublicationCoordinator(CONNECTION_ID)
    ).resolves.toBeNull();
  });

  it('lists the provider keys that publish outbound, in provider order', () => {
    const channels = createCalendarConfiguredChannelService(
      options({
        configuration: readCalendarConfiguration(environment([], [])),
        providers: [
          provider({ provider: 'one', providerKey: 'publishing-one' }),
          provider({
            provider: 'two',
            providerKey: 'inbound-only',
            createPublicationAdapter: undefined
          }),
          provider({ provider: 'three', providerKey: 'publishing-three' })
        ]
      })
    );

    expect(channels.publishingProviderKeys).toEqual([
      'publishing-one',
      'publishing-three'
    ]);
    expect(Object.isFrozen(channels.publishingProviderKeys)).toBe(true);
  });
});
