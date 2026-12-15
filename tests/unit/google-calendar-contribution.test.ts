import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  oauth: vi.fn(),
  apiClient: vi.fn(),
  syncAdapter: vi.fn(),
  publicationAdapter: vi.fn()
}));

// The provider builds its clients through these package modules; mock them so
// no test reads Google's network or a real credential.
vi.mock('../../packages/integration-google-calendar/src/oauth', () => ({
  createGoogleCalendarOAuthClient: mocks.oauth
}));
vi.mock('../../packages/integration-google-calendar/src/api-client', () => ({
  createGoogleCalendarApiClient: mocks.apiClient
}));
vi.mock(
  '../../packages/integration-google-calendar/src/channel-adapter',
  () => ({
    createGoogleCalendarChannelAdapter: mocks.syncAdapter,
    createGoogleCalendarPublicationAdapter: mocks.publicationAdapter
  })
);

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
  createGoogleCalendarChannelProvider,
  googleCalendarContribution
} from '../../packages/integration-google-calendar/src/contribution';
import { googleCalendarCmsModule } from '../../packages/integration-google-calendar/src/definition';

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

const credential: CalendarConfiguredCredential = {
  provider: 'google',
  reference: 'google-main',
  refreshToken: 'test-refresh-token'
};

const configuration: CalendarConfiguration = {
  channels: [channel],
  credentials: [credential],
  iCalendarExports: [],
  google: {
    clientId: 'test-client-id',
    clientSecret: 'test-client-secret',
    redirectUri: 'https://calendar.example.test/oauth/callback'
  }
};

const accessTokenProvider = Object.freeze({
  async getAccessToken() {
    return 'access-token';
  }
});
const target = {
  providerCalendarKey: 'verified-provider-key',
  accessRole: 'owner',
  timezone: 'Europe/Warsaw'
};

let client: { readonly verifyTarget: () => Promise<typeof target> };

beforeEach(() => {
  vi.clearAllMocks();
  client = { verifyTarget: vi.fn(async () => target) };
  mocks.oauth.mockReturnValue({
    createAccessTokenProvider: vi.fn(() => accessTokenProvider)
  });
  mocks.apiClient.mockReturnValue(client);
  mocks.syncAdapter.mockReturnValue({ synchronize: vi.fn() });
  mocks.publicationAdapter.mockReturnValue({
    publish: vi.fn(),
    cancel: vi.fn()
  });
});

function input(
  changes: Partial<Parameters<CalendarChannelProvider['verifyChannel']>[0]> = {}
) {
  return {
    channel,
    credential,
    configuration,
    providerCalendarKey: target.providerCalendarKey,
    ...changes
  };
}

function singleEntry(): CalendarChannelProvider {
  const contribution = googleCalendarContribution();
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

describe('Google Calendar contribution', () => {
  it('declares one provider entry for Google channels', () => {
    const contribution = googleCalendarContribution();
    expect(contribution.id).toBe('@carlinacms/integration-google-calendar');
    expect(contribution.moduleId).toBe(googleCalendarCmsModule.id);
    expect((contribution.adds ?? []).map((item) => item.id)).toEqual([
      'calendar.channel-providers'
    ]);
    expect(contribution.configure).toBeUndefined();
    expect(contribution.provides ?? []).toEqual([]);

    const provider = singleEntry();
    expect(provider.provider).toBe('google');
    expect(provider.providerKey).toBe('google-calendar');
    expect(provider.label).toBe('Google Calendar');
    expect(Object.isFrozen(provider)).toBe(true);
  });

  it('builds the template OAuth and API clients for the channel', async () => {
    const provider = createGoogleCalendarChannelProvider();
    await expect(provider.verifyChannel(input())).resolves.toBe(
      'verified-provider-key'
    );

    expect(mocks.oauth).toHaveBeenCalledWith({
      clientId: 'test-client-id',
      clientSecret: 'test-client-secret',
      redirectUri: 'https://calendar.example.test/oauth/callback',
      permissionProfile: 'owned'
    });
    expect(mocks.apiClient).toHaveBeenCalledWith({
      calendarId: 'calendar@example.test',
      permissionProfile: 'owned',
      accessTokenProvider,
      publicationSummary: 'Reservation'
    });
    expect(client.verifyTarget).toHaveBeenCalledTimes(1);
  });

  it('rejects a target whose key or timezone does not match the configuration', async () => {
    const provider = createGoogleCalendarChannelProvider();

    client = {
      verifyTarget: vi.fn(async () => ({
        ...target,
        providerCalendarKey: 'other-key'
      }))
    };
    mocks.apiClient.mockReturnValue(client);
    await expect(provider.verifyChannel(input())).rejects.toThrow(
      'Configured Google Calendar target does not match its verified authority metadata.'
    );

    client = {
      verifyTarget: vi.fn(async () => ({ ...target, timezone: 'Europe/Paris' }))
    };
    mocks.apiClient.mockReturnValue(client);
    await expect(provider.verifyChannel(input())).rejects.toThrow(
      'Configured Google Calendar target does not match its verified authority metadata.'
    );
  });

  it('builds the inbound and outbound adapters from the same client', () => {
    const provider = createGoogleCalendarChannelProvider();
    provider.createSyncAdapter(input());
    provider.createPublicationAdapter?.(input());

    expect(mocks.syncAdapter).toHaveBeenCalledWith({ client });
    expect(mocks.publicationAdapter).toHaveBeenCalledWith(client);
  });

  it('refuses a channel or credential that is not Google', async () => {
    const provider = createGoogleCalendarChannelProvider();
    const icalendarChannel: CalendarConfiguredChannel = {
      code: 'airbnb',
      credentialReference: 'feed-main',
      direction: 'import',
      label: 'Airbnb availability',
      provider: 'icalendar',
      resourceReference: 'example-stay',
      stalenessThresholdSeconds: 10_800,
      timezone: 'Europe/Warsaw'
    };
    const icalendarCredential: CalendarConfiguredCredential = {
      allowedOrigins: ['https://calendar.example.test'],
      feedUrl: 'https://calendar.example.test/private.ics',
      provider: 'icalendar',
      reference: 'google-main'
    };

    await expect(
      provider.verifyChannel(input({ credential: icalendarCredential }))
    ).rejects.toThrow('Configured Calendar channel credential is invalid.');
    await expect(
      provider.verifyChannel(
        input({ channel: icalendarChannel, credential: icalendarCredential })
      )
    ).rejects.toThrow('Configured Calendar channel credential is invalid.');
    expect(() =>
      provider.createSyncAdapter(input({ channel: icalendarChannel }))
    ).toThrow('Configured Calendar channel credential is invalid.');
  });

  it('requires the deployment Google configuration for a Google channel', async () => {
    const provider = createGoogleCalendarChannelProvider();
    await expect(
      provider.verifyChannel(
        input({
          configuration: {
            channels: [channel],
            credentials: [credential],
            iCalendarExports: []
          }
        })
      )
    ).rejects.toThrow('Google Calendar configuration is unavailable.');
  });
});
