import { defineCapabilityCollection } from '@carlinacms/core/capabilities';

import type { CalendarChannelPublicationAdapter } from './channel-publication';
import type { CalendarChannelAdapter } from './channel-sync';
import type {
  CalendarConfiguration,
  CalendarConfiguredChannel,
  CalendarConfiguredCredential
} from './configuration';

/** What a provider receives about one configured channel. */
export interface CalendarChannelProviderInput {
  readonly channel: CalendarConfiguredChannel;
  readonly credential: CalendarConfiguredCredential;
  readonly configuration: CalendarConfiguration;
}

export interface CalendarChannelProvider {
  /** The `provider` value of the channels and credentials it serves. */
  readonly provider: string;
  /** The provider key stored on the connections it serves. */
  readonly providerKey: string;
  /** The name administrators see, for example "Google Calendar". */
  readonly label: string;
  /**
   * Check the provider's view of a configured channel before its connection
   * is created, and resolve with the verified provider calendar key.
   */
  verifyChannel(
    input: CalendarChannelProviderInput & {
      readonly providerCalendarKey: string;
    }
  ): Promise<string>;
  /** Build the inbound adapter for an import or two-way connection. */
  createSyncAdapter(
    input: CalendarChannelProviderInput
  ): CalendarChannelAdapter;
  /** Build the outbound adapter; absent when the provider cannot publish. */
  createPublicationAdapter?(
    input: CalendarChannelProviderInput
  ): CalendarChannelPublicationAdapter;
}

export const calendarChannelProviderCollection =
  defineCapabilityCollection<CalendarChannelProvider>({
    id: 'calendar.channel-providers',
    version: 1,
    description:
      'Register the Calendar channel providers an installation offers.'
  });
