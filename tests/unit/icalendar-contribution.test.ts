import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  feedClient: vi.fn(),
  syncAdapter: vi.fn()
}));

// The provider builds its feed client and adapter through these package
// modules; mock them so no test reads the network.
vi.mock('../../packages/integration-icalendar/src/feed-client', () => ({
  createICalendarFeedClient: mocks.feedClient
}));
vi.mock('../../packages/integration-icalendar/src/channel-adapter', () => ({
  createICalendarChannelAdapter: mocks.syncAdapter
}));

import type { SiteDefinition } from '@carlinacms/core/site-definition';
import { composeSite } from '@carlinacms/sveltekit/server/composition';
import {
  calendarChannelProviderCollection,
  type CalendarChannelProvider
} from '@carlinacms/module-calendar/server/channel-providers';
import type {
  CalendarConfiguration,
  CalendarConfiguredChannel,
  CalendarConfiguredCredential
} from '@carlinacms/module-calendar/server/configuration';

import {
  createICalendarChannelProvider,
  icalendarContribution
} from '../../packages/integration-icalendar/src/contribution';
import { iCalendarAvailabilityCmsModule } from '../../packages/integration-icalendar/src/definition';

const site = {
  id: 'test-site',
  name: 'Test site',
  localization: {
    primaryLocale: 'en',
    fallbackLocale: 'en',
    locales: []
  }
} as unknown as SiteDefinition;

const channel: CalendarConfiguredChannel = {
  code: 'airbnb',
  credentialReference: 'feed-main',
  direction: 'import',
  label: 'Airbnb availability',
  provider: 'icalendar',
  resourceReference: 'example-stay',
  stalenessThresholdSeconds: 10_800,
  timezone: 'Europe/Warsaw'
};

const credential: CalendarConfiguredCredential = {
  allowedOrigins: ['https://calendar.example.test'],
  feedUrl: 'https://calendar.example.test/private.ics',
  provider: 'icalendar',
  reference: 'feed-main'
};

const configuration: CalendarConfiguration = {
  channels: [channel],
  credentials: [credential],
  iCalendarExports: []
};

const feed = { read: vi.fn() };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.feedClient.mockReturnValue(feed);
  mocks.syncAdapter.mockReturnValue({ synchronize: vi.fn() });
});

function input(
  changes: Partial<Parameters<CalendarChannelProvider['verifyChannel']>[0]> = {}
) {
  return {
    channel,
    credential,
    configuration,
    providerCalendarKey: 'configured-provider-key',
    ...changes
  };
}

function singleEntry(): CalendarChannelProvider {
  const contribution = icalendarContribution();
  const composition = composeSite({
    site,
    registry: { hasModule: () => true },
    database: () => ({}),
    contributions: [contribution]
  });
  const entries = composition.collect(calendarChannelProviderCollection);
  expect(entries).toHaveLength(1);
  return entries[0]!;
}

describe('iCalendar contribution', () => {
  it('declares one inbound provider entry', () => {
    const contribution = icalendarContribution();
    expect(contribution.id).toBe('@carlinacms/integration-icalendar');
    expect(contribution.moduleId).toBe(iCalendarAvailabilityCmsModule.id);
    expect((contribution.adds ?? []).map((item) => item.id)).toEqual([
      'calendar.channel-providers'
    ]);
    expect(contribution.configure).toBeUndefined();

    const provider = singleEntry();
    expect(provider.provider).toBe('icalendar');
    expect(provider.providerKey).toBe('icalendar-availability');
    expect(provider.label).toBe('iCalendar feed');
    expect(provider.createPublicationAdapter).toBeUndefined();
    expect(Object.isFrozen(provider)).toBe(true);
  });

  it('verifies the feed and keeps the configured provider key', async () => {
    const provider = createICalendarChannelProvider();
    await expect(provider.verifyChannel(input())).resolves.toBe(
      'configured-provider-key'
    );

    expect(feed.read).toHaveBeenCalledTimes(1);
    expect(mocks.feedClient).toHaveBeenCalledWith({
      feedUrl: 'https://calendar.example.test/private.ics',
      allowedOrigins: ['https://calendar.example.test'],
      userAgent: 'CarlinaCMS/0.5.3 availability'
    });
    expect(mocks.feedClient.mock.calls[0]?.[0]).not.toHaveProperty(
      'eventSelection'
    );
  });

  it('passes an event selection only when the channel has one', async () => {
    const provider = createICalendarChannelProvider();
    await expect(
      provider.verifyChannel(
        input({
          channel: { ...channel, eventSelection: 'airbnb-reservations' }
        })
      )
    ).resolves.toBe('configured-provider-key');

    expect(mocks.feedClient).toHaveBeenCalledWith({
      feedUrl: 'https://calendar.example.test/private.ics',
      allowedOrigins: ['https://calendar.example.test'],
      userAgent: 'CarlinaCMS/0.5.3 availability',
      eventSelection: 'airbnb-reservations'
    });
  });

  it('builds the inbound adapter from the feed client', () => {
    const provider = createICalendarChannelProvider();
    provider.createSyncAdapter(input());

    expect(mocks.syncAdapter).toHaveBeenCalledWith(feed);
  });

  it('refuses a channel or credential that is not an iCalendar feed', async () => {
    const provider = createICalendarChannelProvider();
    const googleCredential: CalendarConfiguredCredential = {
      provider: 'google',
      reference: 'feed-main',
      refreshToken: 'test-refresh-token'
    };

    await expect(
      provider.verifyChannel(input({ credential: googleCredential }))
    ).rejects.toThrow('Configured Calendar channel credential is invalid.');
    expect(() =>
      provider.createSyncAdapter(input({ credential: googleCredential }))
    ).toThrow('Configured Calendar channel credential is invalid.');
    expect(mocks.feedClient).not.toHaveBeenCalled();
  });
});
