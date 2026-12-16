import { randomBytes } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import type { SiteDefinition } from '@carlinacms/core/site-definition';
import {
  availabilityConstraintConsumerCapability,
  availabilityPublicationSourceCapability,
  type AvailabilityConstraintConsumerContract,
  type AvailabilityPublicationSourceContract
} from '@carlinacms/core/private-domain-capabilities';
import type { CapabilityProvider } from '@carlinacms/sveltekit/server/capabilities';
import {
  composeSite,
  defineContribution,
  entry,
  provide,
  type SiteComposition,
  type SiteContribution
} from '@carlinacms/sveltekit/server/composition';
import { durableWorkHandlerCollection } from '@carlinacms/sveltekit/server/durable-work';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import {
  createServerOperationRegistry,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations/registry';
import {
  CALENDAR_PUBLICATION_DURABLE_KEY,
  CALENDAR_SYNC_DURABLE_KEY
} from '@carlinacms/module-calendar/server/channel-delivery';
import {
  calendarChannelProviderCollection,
  type CalendarChannelProvider
} from '@carlinacms/module-calendar/server/channel-providers';
import { calendarContribution } from '@carlinacms/module-calendar/server/contribution';
import {
  calendarConnections,
  calendarSyncStates
} from '@carlinacms/module-calendar/server/db-schema';
import { calendarCmsModule } from '@carlinacms/module-calendar/definition';

const NOW = new Date('2026-08-30T10:00:00.000Z');
const CONNECTION_ID = '00000000-0000-4000-8000-000000000001';
const TOKEN_HASH = 'a'.repeat(64);

// The engine reads none of the site fields beyond ids and localization.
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
  }
} as unknown as SiteDefinition;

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

function key(): string {
  return randomBytes(32).toString('base64url');
}

function configuredEnvironment(
  channels: readonly unknown[] = [feedChannel],
  credentials: readonly unknown[] = [feedCredential]
): Record<string, string | undefined> {
  return {
    CALENDAR_CHANNELS_JSON: JSON.stringify(channels),
    CALENDAR_CREDENTIALS_JSON: JSON.stringify(credentials),
    CALENDAR_ICALENDAR_EXPORTS_JSON: JSON.stringify([
      {
        tokenHash: TOKEN_HASH,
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
      { id: 'current', key: key() }
    ])
  };
}

const constraintConsumer: AvailabilityConstraintConsumerContract = {
  applyConstraint: vi.fn()
};
const publicationSource: AvailabilityPublicationSourceContract = {
  readAvailability: vi.fn()
};
const ports: readonly CapabilityProvider[] = [
  provide(availabilityConstraintConsumerCapability, constraintConsumer),
  provide(availabilityPublicationSourceCapability, publicationSource)
];

function connectionRow(overrides: Record<string, unknown> = {}) {
  return {
    id: CONNECTION_ID,
    code: 'airbnb',
    label: 'Airbnb availability',
    providerKey: 'icalendar-availability',
    credentialReference: 'feed-main',
    resourceReference: 'example-stay',
    direction: 'export',
    timezone: 'Europe/Warsaw',
    state: 'active',
    stalenessThresholdSeconds: 10_800,
    lockVersion: 1,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides
  };
}

function syncRow(overrides: Record<string, unknown> = {}) {
  return {
    connectionId: CONNECTION_ID,
    status: 'never-synced',
    consecutiveFailures: 0,
    cursorKeyId: null,
    cursorCiphertext: null,
    cursorFingerprint: null,
    lockVersion: 1,
    updatedAt: NOW,
    ...overrides
  };
}

/** A database stub whose two Calendar queries answer from fixed rows. */
function stubDatabase(
  rows: {
    readonly connections?: readonly unknown[];
    readonly syncStates?: readonly unknown[];
  } = {}
) {
  const rowsFor = (table: unknown): readonly unknown[] => {
    if (table === calendarSyncStates) return rows.syncStates ?? [];
    if (table === calendarConnections) return rows.connections ?? [];
    return [];
  };
  const limit = (table: unknown) => async () => rowsFor(table);
  const from = vi.fn((table: unknown) => ({
    orderBy: () => ({ limit: limit(table) }),
    where: () => ({ limit: limit(table) })
  }));
  const inserted: Array<{ readonly table: unknown; readonly value: unknown }> =
    [];
  const insert = vi.fn((table: unknown) => ({
    values(value: unknown) {
      inserted.push({ table, value });
      return Promise.resolve();
    }
  }));
  return { select: vi.fn(() => ({ from })), insert, inserted };
}

function feedProvider(): CalendarChannelProvider {
  return {
    provider: 'icalendar',
    providerKey: 'icalendar-availability',
    label: 'iCalendar feed',
    verifyChannel: vi.fn(async () => 'verified-provider-key'),
    createSyncAdapter: vi.fn(() => ({ synchronize: vi.fn() }))
  };
}

function publishingProvider(): CalendarChannelProvider {
  return {
    provider: 'google',
    providerKey: 'google-calendar',
    label: 'Google Calendar',
    verifyChannel: vi.fn(async () => 'verified-provider-key'),
    createSyncAdapter: vi.fn(() => ({ synchronize: vi.fn() })),
    createPublicationAdapter: vi.fn(() => ({
      publish: vi.fn(),
      cancel: vi.fn()
    }))
  };
}

function providerContribution(
  ...providers: readonly CalendarChannelProvider[]
): SiteContribution<undefined, undefined> {
  const entries = (providers.length === 0 ? [feedProvider()] : providers).map(
    (provider) => entry(calendarChannelProviderCollection, provider)
  );
  return defineContribution({
    id: 'test.calendar-provider',
    adds: [calendarChannelProviderCollection],
    bind: () => ({ entries })
  });
}

interface ComposeOptions {
  readonly contributions?: readonly SiteContribution<unknown, unknown>[];
  readonly database?: () => unknown;
  readonly environment?: () => Record<string, string | undefined>;
  readonly operationRegistry?: () => ServerOperationRegistry;
}

function compose(options: ComposeOptions = {}): SiteComposition {
  return composeSite({
    site,
    registry: { hasModule: () => true },
    database: options.database ?? (() => stubDatabase()),
    contributions: options.contributions ?? [
      calendarContribution(),
      providerContribution()
    ],
    ports,
    environment: options.environment ?? (() => configuredEnvironment()),
    ...(options.operationRegistry
      ? { operationRegistry: options.operationRegistry }
      : {})
  });
}

function stubRegistry(
  invoke: ServerOperationRegistry['invoke'] = async <TResult>() =>
    undefined as TResult
): ServerOperationRegistry {
  return {
    cmsRegistry: {} as ServerOperationRegistry['cmsRegistry'],
    operations: [],
    has: () => false,
    get: () => undefined,
    invoke
  };
}

function realCalendarRegistry(
  composition: SiteComposition
): ServerOperationRegistry {
  const cmsRegistry = createCmsRegistry({
    engineVersion: CMS_ENGINE_VERSION,
    modules: [{ ...coreCmsModule, operations: [] }, calendarCmsModule]
  });
  return createServerOperationRegistry(cmsRegistry, composition.operations);
}

const adminLocals = {
  user: { id: 'admin-1', role: 'admin' },
  session: { id: 'session-1' }
};

function formRequest(fields: Readonly<Record<string, string>>): Request {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return new Request('https://example.test/admin/calendar', {
    method: 'POST',
    body: form
  });
}

function actionEvent(fields: Readonly<Record<string, string>>) {
  return {
    locals: adminLocals,
    request: formRequest(fields),
    getClientAddress: () => '127.0.0.1',
    url: new URL('https://example.test/admin/calendar')
  };
}

describe('Calendar contribution declarations', () => {
  it('requires the availability ports, collects providers and adds the worker entries', () => {
    const contribution = calendarContribution();
    expect(contribution.id).toBe('@carlinacms/module-calendar');
    expect(contribution.moduleId).toBe(calendarCmsModule.id);
    expect(
      (contribution.requires ?? []).map((item) => item.capability.id)
    ).toEqual([
      availabilityConstraintConsumerCapability.id,
      availabilityPublicationSourceCapability.id
    ]);
    expect((contribution.collects ?? []).map((item) => item.id)).toEqual([
      calendarChannelProviderCollection.id
    ]);
    expect((contribution.adds ?? []).map((item) => item.id)).toEqual([
      durableWorkHandlerCollection.id
    ]);
    expect(contribution.provides ?? []).toEqual([]);
  });

  it('registers the navigation runtime and both administration screens', () => {
    expect(calendarCmsModule.contributions.map((item) => item.id)).toEqual([
      'calendar.admin.navigation',
      'calendar.admin.screen',
      'calendar.admin.setup.screen'
    ]);
  });

  it('rejects an invalid system actor id when the contribution is created', () => {
    expect(() => calendarContribution({ systemActorId: '' })).toThrow(
      'Calendar contribution system actor id is invalid.'
    );
    expect(() =>
      calendarContribution({ systemActorId: 'a'.repeat(129) })
    ).toThrow('Calendar contribution system actor id is invalid.');
    expect(() =>
      calendarContribution({ systemActorId: 'invalid actor' })
    ).toThrow('Calendar contribution system actor id is invalid.');
    expect(
      calendarContribution({ systemActorId: 'calendar-channel-worker-2' })
    ).toBeDefined();
  });
});

describe('Calendar contribution composition', () => {
  it('composes without binding or reading the environment', () => {
    const database = vi.fn(() => stubDatabase());
    const environment = vi.fn(() => configuredEnvironment());
    const operationRegistry = vi.fn(() => stubRegistry());
    const composition = compose({ database, environment, operationRegistry });

    expect(composition.operations.map((operation) => operation.id)).toContain(
      'calendar.connection.create'
    );
    expect(composition.runtimes).toHaveLength(1);
    expect(composition.adminScreens).toHaveLength(2);
    expect(database).not.toHaveBeenCalled();
    expect(environment).not.toHaveBeenCalled();
    expect(operationRegistry).not.toHaveBeenCalled();
  });

  it('claims its protected-value key material under calendar.protected-values', () => {
    const rival = defineContribution({
      id: 'test.rival',
      configure: (context) => {
        context.claimKeys('calendar.protected-values', [randomBytes(32)]);
        return undefined;
      },
      bind: () => ({})
    });
    const composition = compose({
      contributions: [calendarContribution(), providerContribution(), rival]
    });

    expect(() => composition.configure()).toThrow(
      'Key domain "calendar.protected-values" is already claimed by "@carlinacms/module-calendar".'
    );
  });

  it('binds one repository into the services and the worker entries', async () => {
    const database = vi.fn(() => stubDatabase());
    const contribution = calendarContribution();
    const composition = compose({
      database,
      contributions: [contribution, providerContribution()]
    });
    const services = composition.services(contribution);

    expect(database).toHaveBeenCalledTimes(1);
    expect(Object.isFrozen(services)).toBe(true);
    expect(services.channels.publishingProviderKeys).toEqual([]);
    await expect(services.repository.listConnections(200)).resolves.toEqual([]);
    await expect(services.scheduler.schedule()).resolves.toEqual({
      syncJobs: 0,
      publicationJobs: 0
    });
    expect(services.feeds.find(TOKEN_HASH)).toMatchObject({
      tokenHash: TOKEN_HASH,
      sourceCode: 'airbnb-export'
    });
    expect(services.feeds.find('b'.repeat(64))).toBeUndefined();

    const request = {
      resourceReference: 'example-stay',
      rangeStartDate: '2026-09-01',
      rangeEndDate: '2026-09-02',
      correlationId: 'run-1'
    };
    await services.feeds.readAvailability(request);
    expect(publicationSource.readAvailability).toHaveBeenCalledWith(request);

    const entries = composition.collect(durableWorkHandlerCollection);
    expect(entries).toHaveLength(1);
    expect(Object.keys(entries[0] ?? {})).toEqual([
      CALENDAR_SYNC_DURABLE_KEY,
      CALENDAR_PUBLICATION_DURABLE_KEY
    ]);
  });

  it('gives the scheduler only the provider keys that publish outbound', () => {
    const contribution = calendarContribution();
    const outboundOnly = compose({
      contributions: [contribution, providerContribution(feedProvider())]
    });
    expect(
      outboundOnly.services(contribution).channels.publishingProviderKeys
    ).toEqual([]);

    const publishing = compose({
      contributions: [
        contribution,
        providerContribution(feedProvider(), publishingProvider())
      ]
    });
    expect(
      publishing.services(contribution).channels.publishingProviderKeys
    ).toEqual(['google-calendar']);
  });

  it('wires configured channels into the admin service update guard', async () => {
    const contribution = calendarContribution();
    const composition = compose({
      database: () =>
        stubDatabase({
          connections: [connectionRow({ direction: 'import' })],
          syncStates: [syncRow()]
        }),
      contributions: [contribution, providerContribution()]
    });
    const admin = composition.services(contribution).admin;

    await expect(
      admin.updateConnection(
        {
          connectionId: CONNECTION_ID,
          label: 'Airbnb availability',
          credentialReference: 'feed-main',
          direction: 'export',
          timezone: 'Europe/Warsaw',
          stalenessThresholdSeconds: 10_800,
          lockVersion: 1
        },
        'contribution-update-1',
        { surface: 'admin', actorId: 'admin-1' }
      )
    ).resolves.toEqual({
      ok: false,
      error: {
        code: 'calendar.connection.configuration_mismatch',
        field: 'direction',
        status: 409
      }
    });
  });

  it('fails at bind when a configured channel has no provider contribution', () => {
    const contribution = calendarContribution();
    const composition = compose({ contributions: [contribution] });

    expect(() => composition.services(contribution)).toThrow(
      'Calendar channel "airbnb" uses provider "icalendar", which no contribution provides.'
    );
  });

  it('registers the nine connection and channel operations', () => {
    const composition = compose();
    const ids = composition.operations.map((operation) => operation.id);
    expect(ids).toEqual([
      'calendar.connection.list',
      'calendar.connection.read',
      'calendar.connection.create',
      'calendar.connection.update',
      'calendar.connection.set-state',
      'calendar.connection.refresh',
      'calendar.channel.list',
      'calendar.event.list',
      'calendar.publication.list'
    ]);
  });

  it('contributes the Calendar navigation entry', async () => {
    const composition = compose();
    const runtime = composition.runtimes[0];
    expect(runtime?.moduleId).toBe('calendar');
    await expect(runtime?.adminNavigation?.()).resolves.toEqual([
      {
        id: 'calendar.admin.navigation',
        moduleId: 'calendar',
        label: 'Calendar',
        labels: { pl: 'Kalendarz', de: 'Kalender' },
        href: '/admin/calendar',
        icon: 'calendar',
        role: 'admin'
      }
    ]);
  });
});

describe('Calendar administration screens', () => {
  it('exposes the connection screen load and actions', async () => {
    const invoked: string[] = [];
    const registry = stubRegistry(async <TResult>(id: string) => {
      invoked.push(id);
      return { ok: false, error: { code: 'unavailable' } } as TResult;
    });
    const composition = compose({ operationRegistry: () => registry });
    const screen = composition.adminScreens.find(
      (candidate) => candidate.contribution === 'calendar.admin.screen'
    );

    expect(screen).toBeDefined();
    expect(Object.keys(screen?.actions ?? {})).toEqual([
      'update',
      'pause',
      'resume',
      'revoke',
      'refresh'
    ]);
    const data = (await screen?.load?.({
      ...actionEvent({}),
      url: new URL('https://example.test/admin/calendar')
    } as never)) as {
      readonly providerActions: readonly { readonly href: string }[];
      readonly error: string | undefined;
    };

    expect(invoked).toEqual(['calendar.connection.list']);
    expect(data.error).toBe('Calendar storage is temporarily unavailable.');
    expect(data.providerActions[0]?.href).toBe('/admin/calendar/setup');
  });

  it('validates the refresh request before scheduling', async () => {
    const composition = compose();
    const refresh = composition.adminScreens.find(
      (candidate) => candidate.contribution === 'calendar.admin.screen'
    )?.actions?.refresh;

    await expect(
      refresh?.(
        actionEvent({ connectionId: 'bad id', requestId: 'r' }) as never
      )
    ).resolves.toMatchObject({
      status: 400,
      data: { success: false, message: 'The refresh request is invalid.' }
    });
  });

  it('schedules a forced refresh through the registry and redirects to the connection', async () => {
    const stub = stubDatabase({
      connections: [connectionRow()],
      syncStates: [syncRow()]
    });
    const database = vi.fn(() => stub);
    const contribution = calendarContribution();
    const registryRef: { current?: ServerOperationRegistry } = {};
    const composition = compose({
      database,
      contributions: [contribution, providerContribution()],
      operationRegistry: () => registryRef.current!
    });
    registryRef.current = realCalendarRegistry(composition);
    const refresh = composition.adminScreens.find(
      (candidate) => candidate.contribution === 'calendar.admin.screen'
    )?.actions?.refresh;

    await expect(
      refresh?.(
        actionEvent({
          connectionId: CONNECTION_ID,
          requestId: 'refresh-1'
        }) as never
      )
    ).rejects.toMatchObject({
      status: 303,
      location: `/admin/calendar?connectionId=${CONNECTION_ID}`
    });
    expect(database).toHaveBeenCalledTimes(1);
    // The scheduler listed the connections and read the export one, so the
    // forced refresh reached it and queued no job for a non-publishing export.
    expect(stub.select.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(stub.insert).toHaveBeenCalledOnce();
  });

  it('lists the configured channels through the registry on the setup screen without binding early', async () => {
    const registryRef: { current?: ServerOperationRegistry } = {};
    const composition = compose({
      operationRegistry: () => registryRef.current!
    });
    registryRef.current = realCalendarRegistry(composition);
    const screen = composition.adminScreens.find(
      (candidate) => candidate.contribution === 'calendar.admin.setup.screen'
    );
    const data = (await screen?.load?.(actionEvent({}) as never)) as {
      readonly channels: readonly { readonly code: string }[];
      readonly requestId: string;
    };

    expect(data.channels.map((channel) => channel.code)).toEqual(['airbnb']);
    expect(data.requestId).toMatch(/^[a-f0-9-]{36}$/u);
    expect(Object.keys(screen?.actions ?? {})).toEqual(['create']);
  });

  it('validates the setup request before verifying the provider', async () => {
    const composition = compose();
    const create = composition.adminScreens.find(
      (candidate) => candidate.contribution === 'calendar.admin.setup.screen'
    )?.actions?.create;

    await expect(
      create?.(actionEvent({ code: 'bad code', requestId: 'r' }) as never)
    ).resolves.toMatchObject({
      status: 400,
      data: { success: false, message: 'Choose a configured channel.' }
    });
  });

  it('creates the connection through the registry with the configured channel code', async () => {
    const invocations: unknown[] = [];
    const registry = stubRegistry(
      async <TResult>(id: string, input: unknown, context: unknown) => {
        invocations.push({ id, input, context });
        return { ok: true, value: { id: CONNECTION_ID } } as TResult;
      }
    );
    const provider = feedProvider();
    const composition = compose({
      contributions: [calendarContribution(), providerContribution(provider)],
      operationRegistry: () => registry
    });
    const create = composition.adminScreens.find(
      (candidate) => candidate.contribution === 'calendar.admin.setup.screen'
    )?.actions?.create;

    await expect(
      create?.(actionEvent({ code: 'airbnb', requestId: 'setup-1' }) as never)
    ).rejects.toMatchObject({
      status: 303,
      location: `/admin/calendar?connectionId=${CONNECTION_ID}`
    });

    // Preparing (verifying) the channel is now the create handler's job;
    // the admin action only sends the configured channel code.
    expect(provider.verifyChannel).not.toHaveBeenCalled();
    expect(invocations).toHaveLength(1);
    expect(invocations[0]).toMatchObject({
      id: 'calendar.connection.create',
      input: {
        code: 'airbnb'
      },
      context: {
        idempotencyKey: 'setup-1',
        surface: 'admin',
        principal: { userId: 'admin-1', isAdmin: true }
      }
    });
  });

  it('reports a failed creation with the conflict status', async () => {
    const registry = stubRegistry(
      async <TResult>() =>
        ({ ok: false, error: { code: 'conflict' } }) as TResult
    );
    const composition = compose({ operationRegistry: () => registry });
    const create = composition.adminScreens.find(
      (candidate) => candidate.contribution === 'calendar.admin.setup.screen'
    )?.actions?.create;

    await expect(
      create?.(actionEvent({ code: 'airbnb', requestId: 'setup-2' }) as never)
    ).resolves.toMatchObject({
      status: 409,
      data: {
        success: false,
        message:
          'This channel is already connected or changed during verification.'
      }
    });
  });
});
