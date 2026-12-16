import { randomUUID } from 'node:crypto';

import { defineCapabilityRequirement } from '@carlinacms/core/capabilities';
import {
  availabilityConstraintConsumerCapability,
  availabilityPublicationSourceCapability,
  type AvailabilityPublicationSourceContract
} from '@carlinacms/core/private-domain-capabilities';
import { fail, redirect } from '@sveltejs/kit';
import type { AdminContributedScreen } from '@carlinacms/sveltekit/server/admin/router';
import {
  defineContribution,
  entry,
  type SiteContribution
} from '@carlinacms/sveltekit/server/composition';
import { durableWorkHandlerCollection } from '@carlinacms/sveltekit/server/durable-work';
import { operationContextFromEditor } from '@carlinacms/sveltekit/server/operation-context';
import { requireAdmin } from '@carlinacms/sveltekit/server/permissions';

import { calendarCmsModule } from '../definition';
import type {
  CalendarChannelSetupScreenData,
  CalendarConfiguredChannelPresentation
} from '../types';
import { createCalendarAdminActions, loadAdminCalendar } from './admin';
import { createCalendarChannelDeliveryHandlerRegistry } from './channel-delivery';
import { calendarChannelProviderCollection } from './channel-providers';
import {
  createCalendarConfiguredChannelService,
  type CalendarConfiguredChannelService
} from './configured-channels';
import {
  readCalendarConfiguration,
  type CalendarConfiguration,
  type CalendarICalendarExport
} from './configuration';
import type {
  CalendarAdminService,
  CalendarConnectionDetail,
  CalendarRepository,
  CalendarResult
} from './contracts';
import type { CalendarDatabase } from './database';
import { createCalendarOperationRegistrations } from './operations';
import { registerCalendarMcpOperations, type CalendarMcpOptions } from './mcp';
import { createCalendarProtectedValueCodec } from './protected-value-codec';
import type { CalendarProtectedValueCodec } from './protected-values';
import { createCalendarRepository } from './repository';
import { calendarApplicationRuntime } from './runtime';
import {
  createCalendarChannelScheduler,
  type CalendarChannelScheduler
} from './scheduler';
import { createCalendarAdminService } from './service';

const DEFAULT_SYSTEM_ACTOR_ID = 'calendar-channel-worker';
// The pattern and bound the channel coordinators accept for a system actor.
const SYSTEM_ACTOR_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const MAXIMUM_SYSTEM_ACTOR_ID_CHARACTERS = 128;

export interface CalendarContributionOptions {
  /** Actor recorded for channel work; defaults to 'calendar-channel-worker'. */
  readonly systemActorId?: string;
  /**
   * Options for the module's MCP tools, such as an installation's
   * `beforeInvoke` constraint, which its other administrative adapters apply
   * too.
   */
  readonly mcp?: CalendarMcpOptions;
}

export interface CalendarContributionConfiguration {
  readonly calendar: CalendarConfiguration;
  readonly protectedValues: CalendarProtectedValueCodec;
}

export interface CalendarFeedService {
  find(tokenHash: string): CalendarICalendarExport | undefined;
  readAvailability: AvailabilityPublicationSourceContract['readAvailability'];
}

export interface CalendarServices {
  readonly repository: CalendarRepository;
  readonly admin: CalendarAdminService;
  readonly channels: CalendarConfiguredChannelService;
  readonly scheduler: CalendarChannelScheduler;
  readonly feeds: CalendarFeedService;
}

function systemActorIdOf(options?: CalendarContributionOptions): string {
  const systemActorId = options?.systemActorId ?? DEFAULT_SYSTEM_ACTOR_ID;
  if (
    typeof systemActorId !== 'string' ||
    systemActorId.length > MAXIMUM_SYSTEM_ACTOR_ID_CHARACTERS ||
    !SYSTEM_ACTOR_ID.test(systemActorId)
  ) {
    throw new Error('Calendar contribution system actor id is invalid.');
  }
  return systemActorId;
}

/**
 * The Calendar module: connections, availability synchronisation, publication,
 * and the private administration screens. Channel providers are contributed by
 * the integrations an installation selects; the availability consumer and
 * publication source come from the owner module that supplies them.
 */
export function calendarContribution(
  options?: CalendarContributionOptions
): SiteContribution<CalendarContributionConfiguration, CalendarServices> {
  // An invalid actor would only surface inside a worker; reject it at import.
  const systemActorId = systemActorIdOf(options);
  return defineContribution<
    CalendarContributionConfiguration,
    CalendarServices
  >({
    id: '@carlinacms/module-calendar',
    moduleId: calendarCmsModule.id,
    requires: [
      defineCapabilityRequirement(availabilityConstraintConsumerCapability),
      defineCapabilityRequirement(availabilityPublicationSourceCapability)
    ],
    collects: [calendarChannelProviderCollection],
    adds: [durableWorkHandlerCollection],
    configure: (context) =>
      Object.freeze({
        calendar: readCalendarConfiguration(context.environment),
        protectedValues: createCalendarProtectedValueCodec(
          context.environment,
          context.claimKeys
        )
      }),
    bind: (context) => {
      const configuration = context.configuration;
      const database = context.database<CalendarDatabase>();
      const repository = createCalendarRepository({ database });
      const admin = createCalendarAdminService({
        repository,
        configuredChannels: configuration.calendar.channels
      });
      const publicationSource = context.port(
        availabilityPublicationSourceCapability
      );
      const channels = createCalendarConfiguredChannelService({
        configuration: configuration.calendar,
        repository,
        protectedValues: configuration.protectedValues,
        providers: context.collect(calendarChannelProviderCollection),
        constraintConsumer: context.port(
          availabilityConstraintConsumerCapability
        ),
        publicationSource,
        systemActorId
      });
      const scheduler = createCalendarChannelScheduler({
        repository,
        publishingProviderKeys: channels.publishingProviderKeys
      });
      const feeds: CalendarFeedService = {
        find(tokenHash: string) {
          return configuration.calendar.iCalendarExports.find(
            (candidate) => candidate.tokenHash === tokenHash
          );
        },
        readAvailability: (request) =>
          publicationSource.readAvailability(request)
      };
      return {
        services: Object.freeze({
          repository,
          admin,
          channels,
          scheduler,
          feeds: Object.freeze(feeds)
        }),
        entries: [
          entry(
            durableWorkHandlerCollection,
            createCalendarChannelDeliveryHandlerRegistry({
              resolveSyncCoordinator: channels.resolveSyncCoordinator,
              resolvePublicationCoordinator:
                channels.resolvePublicationCoordinator
            })
          )
        ]
      };
    },
    operations: (lazy) =>
      createCalendarOperationRegistrations({
        service: lazy.services.admin,
        channels: lazy.services.channels,
        scheduler: lazy.services.scheduler
      }),
    runtimes: () => [calendarApplicationRuntime],
    // Every action the admin screens offer is reachable through MCP for the
    // same role; each tool still needs its operation's own scopes.
    mcpOperations: () => (server, credential, site, registry) =>
      registerCalendarMcpOperations(
        server,
        credential,
        site,
        registry,
        options?.mcp
      ),
    adminScreens: (lazy): readonly AdminContributedScreen[] => {
      const baseActions = createCalendarAdminActions(lazy.operationRegistry);
      return [
        {
          contribution: 'calendar.admin.screen',
          load: async (event) =>
            loadAdminCalendar(event, lazy.operationRegistry, {
              manualRefresh: true,
              providerActions: [
                {
                  id: 'configured-channel',
                  label: 'Add a configured channel',
                  description:
                    'Verify a deployment-owned Google Calendar or iCalendar feed before connecting it.',
                  href: '/admin/calendar/setup',
                  primary: true
                }
              ]
            }),
          actions: {
            ...baseActions,
            refresh: async (event) => {
              const editor = requireAdmin(event.locals);
              const form = await event.request.formData();
              const connectionId = form.get('connectionId');
              const requestId = form.get('requestId');
              if (
                typeof connectionId !== 'string' ||
                !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,35}$/u.test(connectionId) ||
                typeof requestId !== 'string' ||
                !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(requestId)
              ) {
                return fail(400, {
                  success: false,
                  message: 'The refresh request is invalid.'
                });
              }
              const context = {
                ...operationContextFromEditor(
                  editor,
                  event.getClientAddress(),
                  'admin'
                ),
                idempotencyKey: requestId
              };
              let result: CalendarResult<unknown>;
              try {
                result = await lazy.operationRegistry.invoke<
                  CalendarResult<unknown>
                >('calendar.connection.refresh', { connectionId }, context);
              } catch {
                return fail(503, {
                  success: false,
                  message:
                    'The refresh could not be queued. Check Calendar configuration and storage.'
                });
              }
              if (!result.ok) {
                return fail(503, {
                  success: false,
                  message:
                    'The refresh could not be queued. Check Calendar configuration and storage.'
                });
              }
              redirect(
                303,
                `/admin/calendar?connectionId=${encodeURIComponent(connectionId)}`
              );
            }
          }
        },
        {
          contribution: 'calendar.admin.setup.screen',
          load: async (event): Promise<CalendarChannelSetupScreenData> => {
            const editor = requireAdmin(event.locals);
            const context = operationContextFromEditor(
              editor,
              event.getClientAddress(),
              'admin'
            );
            const result = await lazy.operationRegistry.invoke<
              CalendarResult<readonly CalendarConfiguredChannelPresentation[]>
            >('calendar.channel.list', {}, context);
            if (!result.ok) {
              throw new Error('Calendar channels are temporarily unavailable.');
            }
            return { channels: result.value, requestId: randomUUID() };
          },
          actions: {
            create: async (event) => {
              const editor = requireAdmin(event.locals);
              const form = await event.request.formData();
              const code = form.get('code');
              const requestId = form.get('requestId');
              if (
                typeof code !== 'string' ||
                !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/u.test(code) ||
                typeof requestId !== 'string' ||
                !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(requestId)
              ) {
                return fail(400, {
                  success: false,
                  message: 'Choose a configured channel.'
                });
              }
              let result: CalendarResult<CalendarConnectionDetail>;
              try {
                const context = {
                  ...operationContextFromEditor(
                    editor,
                    event.getClientAddress(),
                    'admin'
                  ),
                  idempotencyKey: requestId
                };
                result = await lazy.operationRegistry.invoke<
                  CalendarResult<CalendarConnectionDetail>
                >('calendar.connection.create', { code }, context);
              } catch {
                return fail(503, {
                  success: false,
                  message:
                    'The provider could not be verified. Check its deployment-owned credentials and target configuration.'
                });
              }
              if (!result.ok) {
                if (result.error.code === 'unavailable') {
                  return fail(503, {
                    success: false,
                    message:
                      'The provider could not be verified. Check its deployment-owned credentials and target configuration.'
                  });
                }
                return fail(result.error.code === 'conflict' ? 409 : 400, {
                  success: false,
                  message:
                    result.error.code === 'conflict'
                      ? 'This channel is already connected or changed during verification.'
                      : 'The configured channel could not be added.'
                });
              }
              // SvelteKit redirects by throwing; keep this outside the provider/storage
              // exception boundary so a successful creation cannot become a false 503.
              redirect(
                303,
                `/admin/calendar?connectionId=${encodeURIComponent(result.value.id)}`
              );
            }
          }
        }
      ];
    }
  });
}
