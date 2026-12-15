import {
  defineContribution,
  entry,
  type SiteContribution
} from '@carlinacms/sveltekit/server/composition';
import {
  calendarChannelProviderCollection,
  type CalendarChannelProvider,
  type CalendarChannelProviderInput
} from '@carlinacms/module-calendar/server/channel-providers';

import { createGoogleCalendarApiClient } from './api-client';
import {
  createGoogleCalendarChannelAdapter,
  createGoogleCalendarPublicationAdapter
} from './channel-adapter';
import { googleCalendarCmsModule } from './definition';
import { createGoogleCalendarOAuthClient } from './oauth';

function client(input: CalendarChannelProviderInput) {
  const { channel, credential, configuration } = input;
  if (channel.provider !== 'google' || credential.provider !== 'google') {
    throw new Error('Configured Calendar channel credential is invalid.');
  }
  if (!configuration.google)
    throw new Error('Google Calendar configuration is unavailable.');
  const oauth = createGoogleCalendarOAuthClient({
    ...configuration.google,
    permissionProfile: channel.permissionProfile
  });
  return createGoogleCalendarApiClient({
    calendarId: channel.calendarId,
    permissionProfile: channel.permissionProfile,
    accessTokenProvider: oauth.createAccessTokenProvider(
      credential.refreshToken
    ),
    publicationSummary: channel.publicationSummary
  });
}

/**
 * The Google Calendar channel provider: target verification, inbound
 * synchronisation, and outbound publication for `google` channels.
 */
export function createGoogleCalendarChannelProvider(): CalendarChannelProvider {
  const provider: CalendarChannelProvider = {
    provider: 'google',
    providerKey: googleCalendarCmsModule.id,
    label: 'Google Calendar',

    async verifyChannel(input) {
      const target = await client(input).verifyTarget();
      if (
        target.providerCalendarKey !== input.providerCalendarKey ||
        target.timezone !== input.channel.timezone
      ) {
        throw new Error(
          'Configured Google Calendar target does not match its verified authority metadata.'
        );
      }
      return target.providerCalendarKey;
    },

    createSyncAdapter(input) {
      return createGoogleCalendarChannelAdapter({ client: client(input) });
    },

    createPublicationAdapter(input) {
      return createGoogleCalendarPublicationAdapter(client(input));
    }
  };
  return Object.freeze(provider);
}

/** Registers the one Google Calendar provider this integration offers. */
export function googleCalendarContribution(): SiteContribution<
  undefined,
  undefined
> {
  return defineContribution({
    id: '@carlinacms/integration-google-calendar',
    moduleId: googleCalendarCmsModule.id,
    adds: [calendarChannelProviderCollection],
    bind: () => ({
      entries: [
        entry(
          calendarChannelProviderCollection,
          createGoogleCalendarChannelProvider()
        )
      ]
    })
  });
}
