import type {
  AvailabilityConstraintConsumerContract,
  AvailabilityPublicationSourceContract
} from '@carlinacms/core/private-domain-capabilities';

import type { CalendarChannelPublicationAdapter } from './channel-publication';
import { createCalendarChannelPublicationCoordinator } from './channel-publication';
import type { CalendarChannelProvider } from './channel-providers';
import type { CalendarChannelAdapter } from './channel-sync';
import { createCalendarChannelSyncCoordinator } from './channel-sync';
import {
  configuredCalendarProviderKey,
  type CalendarConfiguration,
  type CalendarConfiguredChannel,
  type CalendarConfiguredCredential
} from './configuration';
import type {
  CalendarConnectionCreateInput,
  CalendarConnectionDetail,
  CalendarRepository
} from './contracts';
import type { CalendarProtectedValueCodec } from './protected-values';
import type { CalendarConfiguredChannelPresentation } from '../types';

// The presentation is browser-safe, so it lives with the module's types.
export type { CalendarConfiguredChannelPresentation } from '../types';

/** The inbound coordinator a configured channel resolves to. */
export type CalendarChannelSyncCoordinator = ReturnType<
  typeof createCalendarChannelSyncCoordinator
>;

/** The outbound coordinator a configured channel resolves to. */
export type CalendarChannelPublicationCoordinator = ReturnType<
  typeof createCalendarChannelPublicationCoordinator
>;

export interface CalendarConfiguredChannelService {
  /** Provider keys whose providers publish outbound, in provider order. */
  readonly publishingProviderKeys: readonly string[];
  listConfigured(): Promise<readonly CalendarConfiguredChannelPresentation[]>;
  prepare(code: string): Promise<CalendarConnectionCreateInput>;
  resolveSyncCoordinator(
    connectionId: string
  ): Promise<CalendarChannelSyncCoordinator | null>;
  resolvePublicationCoordinator(
    connectionId: string
  ): Promise<CalendarChannelPublicationCoordinator | null>;
}

export interface CalendarConfiguredChannelServiceOptions {
  readonly configuration: CalendarConfiguration;
  readonly repository: CalendarRepository;
  readonly protectedValues: CalendarProtectedValueCodec;
  readonly providers: readonly CalendarChannelProvider[];
  readonly constraintConsumer: AvailabilityConstraintConsumerContract;
  readonly publicationSource: AvailabilityPublicationSourceContract;
  readonly systemActorId: string;
}

function providerName(provider: unknown): string {
  // The name an invalid entry is reported under; "?" when it has none.
  return typeof provider === 'string' ? provider : '?';
}

/**
 * Check the contributed providers once, so a misconfigured collection fails
 * where it is read rather than on the first channel operation.
 */
function normaliseProviders(
  values: readonly CalendarChannelProvider[]
): readonly CalendarChannelProvider[] {
  const seenProviders = new Set<string>();
  const seenKeys = new Set<string>();
  const checked: CalendarChannelProvider[] = [];
  for (const value of values as readonly unknown[]) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error(
        `Calendar channel provider "${providerName(value)}" is invalid.`
      );
    }
    // The runtime checks below fix the contributed object's shape.
    const candidate = value as Partial<CalendarChannelProvider>;
    if (
      typeof candidate.provider !== 'string' ||
      candidate.provider.length === 0 ||
      typeof candidate.providerKey !== 'string' ||
      candidate.providerKey.length === 0 ||
      typeof candidate.label !== 'string' ||
      candidate.label.length === 0 ||
      typeof candidate.verifyChannel !== 'function' ||
      typeof candidate.createSyncAdapter !== 'function' ||
      (candidate.createPublicationAdapter !== undefined &&
        typeof candidate.createPublicationAdapter !== 'function')
    ) {
      throw new Error(
        `Calendar channel provider "${providerName(candidate.provider)}" is invalid.`
      );
    }
    if (
      seenProviders.has(candidate.provider) ||
      seenKeys.has(candidate.providerKey)
    ) {
      throw new Error(
        `Calendar channel provider "${candidate.provider}" is registered twice.`
      );
    }
    seenProviders.add(candidate.provider);
    seenKeys.add(candidate.providerKey);
    // The runtime checks above fix the contributed object's shape.
    checked.push(value as CalendarChannelProvider);
  }
  return Object.freeze(checked);
}

/**
 * The configured-channel service: the deployment's channels, resolved against
 * the providers their integrations contribute.
 */
export function createCalendarConfiguredChannelService(
  options: CalendarConfiguredChannelServiceOptions
): CalendarConfiguredChannelService {
  const configuration = options.configuration;
  const repository = options.repository;
  const protectedValues = options.protectedValues;
  const constraintConsumer = options.constraintConsumer;
  const publicationSource = options.publicationSource;
  const systemActorId = options.systemActorId;
  const providers = normaliseProviders(options.providers);
  const byProvider = new Map<string, CalendarChannelProvider>(
    providers.map((provider): [string, CalendarChannelProvider] => [
      provider.provider,
      provider
    ])
  );
  for (const channel of configuration.channels) {
    if (!byProvider.has(channel.provider)) {
      throw new Error(
        `Calendar channel "${channel.code}" uses provider "${channel.provider}", which no contribution provides.`
      );
    }
  }
  const publishingProviderKeys = Object.freeze(
    providers
      .filter((provider) => provider.createPublicationAdapter !== undefined)
      .map((provider) => provider.providerKey)
  );

  function entryFor(
    channel: CalendarConfiguredChannel
  ): CalendarChannelProvider {
    const provider = byProvider.get(channel.provider);
    if (!provider) {
      throw new Error(
        `Calendar channel "${channel.code}" uses provider "${channel.provider}", which no contribution provides.`
      );
    }
    return provider;
  }

  function providerKey(channel: CalendarConfiguredChannel): string {
    return entryFor(channel).providerKey;
  }

  function credentialFor(
    channel: CalendarConfiguredChannel
  ): CalendarConfiguredCredential {
    const credential = configuration.credentials.find(
      (candidate) => candidate.reference === channel.credentialReference
    );
    if (!credential || credential.provider !== channel.provider) {
      throw new Error('Configured Calendar credential is unavailable.');
    }
    return credential;
  }

  function exactConnection(
    connection: CalendarConnectionDetail,
    channel: CalendarConfiguredChannel
  ): boolean {
    return (
      connection.code === channel.code &&
      connection.providerKey === providerKey(channel) &&
      connection.credentialReference === channel.credentialReference &&
      connection.resourceReference === channel.resourceReference &&
      connection.direction === channel.direction &&
      connection.timezone === channel.timezone
    );
  }

  function findConfiguredConnection(
    connection: CalendarConnectionDetail
  ): CalendarConfiguredChannel | undefined {
    const channel = configuration.channels.find(
      (candidate) => candidate.code === connection.code
    );
    return channel && exactConnection(connection, channel)
      ? channel
      : undefined;
  }

  async function listConfigured() {
    const installed = new Set(
      (await repository.listConnections(200)).map((item) => item.code)
    );
    return Object.freeze(
      configuration.channels.map((channel) =>
        Object.freeze({
          code: channel.code,
          label: channel.label,
          provider: channel.provider,
          providerLabel: entryFor(channel).label,
          direction: channel.direction,
          timezone: channel.timezone,
          installed: installed.has(channel.code)
        })
      )
    );
  }

  async function prepare(code: string): Promise<CalendarConnectionCreateInput> {
    const channel = configuration.channels.find(
      (candidate) => candidate.code === code
    );
    if (!channel) throw new Error('Configured Calendar channel was not found.');
    const credential = credentialFor(channel);
    const provider = entryFor(channel);
    const providerCalendarKey = await provider.verifyChannel({
      channel,
      credential,
      configuration,
      providerCalendarKey: configuredCalendarProviderKey(channel, credential)
    });
    return Object.freeze({
      code: channel.code,
      label: channel.label,
      providerKey: provider.providerKey,
      providerCalendarKey,
      credentialReference: channel.credentialReference,
      resourceReference: channel.resourceReference,
      direction: channel.direction,
      timezone: channel.timezone,
      stalenessThresholdSeconds: channel.stalenessThresholdSeconds
    });
  }

  async function resolveSyncCoordinator(
    connectionId: string
  ): Promise<CalendarChannelSyncCoordinator | null> {
    const connection = await repository.readConnection(connectionId);
    if (
      !connection ||
      connection.state !== 'active' ||
      connection.direction === 'export'
    )
      return null;
    const channel = findConfiguredConnection(connection);
    if (!channel) return null;
    const credential = credentialFor(channel);
    const provider = entryFor(channel);
    const adapter: CalendarChannelAdapter = provider.createSyncAdapter({
      channel,
      credential,
      configuration
    });
    return createCalendarChannelSyncCoordinator({
      connectionId,
      repository,
      protectedValues,
      adapter,
      constraintConsumer,
      systemActorId
    });
  }

  async function resolvePublicationCoordinator(
    connectionId: string
  ): Promise<CalendarChannelPublicationCoordinator | null> {
    const connection = await repository.readConnection(connectionId);
    if (
      !connection ||
      connection.state !== 'active' ||
      connection.direction === 'import'
    )
      return null;
    const channel = findConfiguredConnection(connection);
    if (!channel) return null;
    const provider = entryFor(channel);
    if (!provider.createPublicationAdapter) return null;
    const credential = credentialFor(channel);
    const adapter: CalendarChannelPublicationAdapter =
      provider.createPublicationAdapter({ channel, credential, configuration });
    return createCalendarChannelPublicationCoordinator({
      connectionId,
      repository,
      protectedValues,
      publicationSource,
      adapter,
      systemActorId
    });
  }

  return Object.freeze({
    publishingProviderKeys,
    listConfigured,
    prepare,
    resolveSyncCoordinator,
    resolvePublicationCoordinator
  });
}
