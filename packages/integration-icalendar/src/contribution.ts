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

import { createICalendarChannelAdapter } from './channel-adapter';
import { iCalendarAvailabilityCmsModule } from './definition';
import { createICalendarFeedClient } from './feed-client';

function feedClient(input: CalendarChannelProviderInput) {
  const { channel, credential } = input;
  if (channel.provider !== 'icalendar' || credential.provider !== 'icalendar') {
    throw new Error('Configured Calendar channel credential is invalid.');
  }
  return createICalendarFeedClient({
    feedUrl: credential.feedUrl,
    allowedOrigins: credential.allowedOrigins,
    userAgent: 'CarlinaCMS/0.5.3 availability',
    ...(channel.eventSelection === undefined
      ? {}
      : { eventSelection: channel.eventSelection })
  });
}

/**
 * The iCalendar channel provider: inbound feed verification and
 * synchronisation for `icalendar` channels. A feed cannot publish outbound.
 */
export function createICalendarChannelProvider(): CalendarChannelProvider {
  const provider: CalendarChannelProvider = {
    provider: 'icalendar',
    providerKey: iCalendarAvailabilityCmsModule.id,
    label: 'iCalendar feed',

    async verifyChannel(input) {
      await feedClient(input).read();
      return input.providerCalendarKey;
    },

    createSyncAdapter(input) {
      return createICalendarChannelAdapter(feedClient(input));
    }
  };
  return Object.freeze(provider);
}

/** Registers the one iCalendar feed provider this integration offers. */
export function icalendarContribution(): SiteContribution<
  undefined,
  undefined
> {
  return defineContribution({
    id: '@carlinacms/integration-icalendar',
    moduleId: iCalendarAvailabilityCmsModule.id,
    adds: [calendarChannelProviderCollection],
    bind: () => ({
      entries: [
        entry(
          calendarChannelProviderCollection,
          createICalendarChannelProvider()
        )
      ]
    })
  });
}
