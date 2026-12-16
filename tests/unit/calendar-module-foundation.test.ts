import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

import { calendarCmsModule } from '@carlinacms/module-calendar/definition';
import {
  calendarProtectedValueFingerprint,
  isValidCalendarProtectedValue,
  normalizeCalendarProtectedValue
} from '@carlinacms/module-calendar/server/protected-values';
import type { CalendarConfiguredChannel } from '@carlinacms/module-calendar/server/configuration';
import type {
  CalendarConnectionDetail,
  CalendarRepository
} from '@carlinacms/module-calendar/server/contracts';
import { createCalendarAdminService } from '@carlinacms/module-calendar/server/service';

const connection: CalendarConnectionDetail = {
  id: '00000000-0000-4000-8000-000000000001',
  code: 'villa-google',
  label: 'Villa property calendar',
  providerKey: 'google-calendar',
  credentialReference: 'google-villa-owner',
  resourceReference: 'seaside-villa',
  direction: 'bidirectional',
  timezone: 'Europe/Warsaw',
  state: 'active',
  stalenessThresholdSeconds: 10_800,
  version: 1,
  createdAt: '2026-08-30T08:00:00.000Z',
  updatedAt: '2026-08-30T08:00:00.000Z',
  sync: {
    connectionId: '00000000-0000-4000-8000-000000000001',
    status: 'never-synced',
    cursorPresent: false,
    consecutiveFailures: 0,
    version: 1,
    updatedAt: '2026-08-30T08:00:00.000Z'
  }
};

function repository(
  overrides: Partial<CalendarRepository> = {}
): CalendarRepository {
  const missing = async () => ({ kind: 'not-found' }) as const;
  return {
    listConnections: vi.fn(async () => [connection]),
    readConnection: vi.fn(async () => connection),
    createConnection: vi.fn(
      async () =>
        ({
          kind: 'ok',
          value: connection,
          created: true,
          replayed: false
        }) as const
    ),
    findCompletedConnectionCreate: vi.fn(async () => null),
    recordConnectionRefresh: vi.fn(
      async () =>
        ({
          kind: 'ok',
          value: { recorded: true as const },
          created: true,
          replayed: false
        }) as const
    ),
    updateConnection: vi.fn(
      async () =>
        ({
          kind: 'ok',
          value: { ...connection, version: 2 },
          created: false,
          replayed: false
        }) as const
    ),
    setConnectionState: vi.fn(
      async () =>
        ({
          kind: 'ok',
          value: { ...connection, state: 'paused' as const, version: 2 },
          created: false,
          replayed: false
        }) as const
    ),
    listEvents: vi.fn(async () => []),
    listPublications: vi.fn(async () => []),
    listActivePublicationsForSync: vi.fn(async () => []),
    readEventByProviderKey: vi.fn(async () => null),
    listActiveEventsForSync: vi.fn(async () => []),
    readSyncState: vi.fn(async () => null),
    beginSync: vi.fn(missing),
    completeSync: vi.fn(missing),
    failSync: vi.fn(missing),
    upsertEvent: vi.fn(missing),
    recordConstraintDelivery: vi.fn(missing),
    upsertPublication: vi.fn(missing),
    ...overrides
  };
}

const admin = { surface: 'admin', actorId: 'admin-1' } as const;
const configuredChannel = {
  code: connection.code,
  label: connection.label,
  provider: 'google',
  calendarId: 'calendar@example.test',
  permissionProfile: 'owned',
  publicationSummary: 'Reservation',
  credentialReference: connection.credentialReference,
  resourceReference: connection.resourceReference,
  direction: connection.direction,
  timezone: connection.timezone,
  stalenessThresholdSeconds: connection.stalenessThresholdSeconds
} as const satisfies CalendarConfiguredChannel;
const stalenessNow = new Date('2026-10-14T12:00:00.000Z');
const stalenessThresholdSeconds = 300;

function connectionWithSync(
  options: {
    state?: CalendarConnectionDetail['state'];
    status?: CalendarConnectionDetail['sync']['status'];
    lastSuccessAt?: string;
  } = {}
): CalendarConnectionDetail {
  return {
    ...connection,
    state: options.state ?? 'active',
    stalenessThresholdSeconds,
    sync: {
      ...connection.sync,
      status: options.status ?? 'healthy',
      ...(options.lastSuccessAt === undefined
        ? {}
        : { lastSuccessAt: options.lastSuccessAt })
    }
  };
}

function readHarness(value: CalendarConnectionDetail) {
  const store = repository({ readConnection: vi.fn(async () => value) });
  const clock = { now: vi.fn(() => new Date(stalenessNow)) };
  return {
    store,
    clock,
    service: createCalendarAdminService({ repository: store, clock })
  };
}

function expectNoRepositoryWrites(store: CalendarRepository) {
  expect(store.createConnection).not.toHaveBeenCalled();
  expect(store.updateConnection).not.toHaveBeenCalled();
  expect(store.setConnectionState).not.toHaveBeenCalled();
  expect(store.beginSync).not.toHaveBeenCalled();
  expect(store.completeSync).not.toHaveBeenCalled();
  expect(store.failSync).not.toHaveBeenCalled();
  expect(store.upsertEvent).not.toHaveBeenCalled();
  expect(store.recordConstraintDelivery).not.toHaveBeenCalled();
  expect(store.upsertPublication).not.toHaveBeenCalled();
}

describe('Calendar module foundation', () => {
  it('registers private administrator operations for admin and MCP and no provider route', () => {
    expect(calendarCmsModule.id).toBe('calendar');
    expect(calendarCmsModule.dependencies).toEqual([
      { id: 'core', version: '^1.0.0' }
    ]);
    expect(
      calendarCmsModule.operations.map((operation) => operation.id)
    ).toEqual([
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
    const expectedScopes: Readonly<Record<string, string>> = {
      'calendar.connection.list': 'calendar:read',
      'calendar.connection.read': 'calendar:read',
      'calendar.connection.create': 'calendar:write',
      'calendar.connection.update': 'calendar:write',
      'calendar.connection.set-state': 'calendar:write',
      'calendar.connection.refresh': 'calendar:write',
      'calendar.channel.list': 'calendar:read',
      'calendar.event.list': 'calendar:read',
      'calendar.publication.list': 'calendar:read'
    };
    for (const operation of calendarCmsModule.operations) {
      if (!operation.policy)
        throw new Error('Calendar operation policy is missing.');
      expect(operation.policy.audiences).toEqual(['staff', 'api']);
      expect(operation.policy.scopes).toEqual([expectedScopes[operation.id]]);
      expect(operation.policy.dataClassification).toBe('restricted');
      expect(operation.adapters).toHaveProperty('ui');
      expect(operation.adapters).toHaveProperty('mcp');
      expect(operation.adapters).not.toHaveProperty('rest');
      expect(operation.adapters?.omitted?.rest).toEqual(expect.any(String));
    }
    expect(
      calendarCmsModule.operations.find(
        (operation) => operation.id === 'calendar.connection.set-state'
      )?.policy
    ).toMatchObject({
      automation: 'human-confirmed',
      attestation: 'operator'
    });
    expect(
      calendarCmsModule.operations.find(
        (operation) => operation.id === 'calendar.connection.refresh'
      )?.policy
    ).toMatchObject({ automation: 'automatic' });
    const packageSource = readFileSync(
      'packages/modules/calendar/package.json',
      'utf8'
    );
    expect(packageSource).not.toContain('@carlinacms/module-booking');
    expect(packageSource).not.toContain('googleapis');
  });

  it('domain-separates fingerprints and freezes exact protected envelopes', () => {
    const event = calendarProtectedValueFingerprint(
      'provider-event-reference',
      'event-1'
    );
    const cursor = calendarProtectedValueFingerprint('sync-cursor', 'event-1');
    expect(event).toMatch(/^[a-f0-9]{64}$/u);
    expect(cursor).not.toBe(event);
    const envelope = {
      keyId: 'calendar-key-2026-01',
      ciphertext: 'v1.ABCD',
      fingerprint: event
    };
    expect(isValidCalendarProtectedValue(envelope)).toBe(true);
    const normalized = normalizeCalendarProtectedValue(envelope);
    expect(normalized).toEqual(envelope);
    expect(normalized).not.toBe(envelope);
    expect(Object.isFrozen(normalized)).toBe(true);
    expect(
      isValidCalendarProtectedValue({ ...envelope, plaintext: 'event-1' })
    ).toBe(false);
    expect(
      isValidCalendarProtectedValue({
        ...envelope,
        fingerprint: event.toUpperCase()
      })
    ).toBe(false);
  });

  it('projects a healthy active connection as stale exactly at its success threshold', async () => {
    const lastSuccessAt = new Date(
      stalenessNow.getTime() - stalenessThresholdSeconds * 1_000
    ).toISOString();
    const source = connectionWithSync({ lastSuccessAt });
    const original = { ...source, sync: { ...source.sync } };
    const harness = readHarness(source);
    const result = await harness.service.readConnection(
      { connectionId: connection.id },
      admin
    );

    expect(result).toMatchObject({
      ok: true,
      value: {
        state: 'active',
        sync: { status: 'stale', lastSuccessAt }
      }
    });
    if (!result.ok) throw new Error('Calendar connection was not found.');
    expect(result.value).not.toBe(source);
    expect(result.value.sync).not.toBe(source.sync);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.sync)).toBe(true);
    expect(source).toEqual(original);
    expect(harness.store.readConnection).toHaveBeenCalledOnce();
    expect(harness.clock.now).toHaveBeenCalledOnce();
    expectNoRepositoryWrites(harness.store);
  });

  it.each([
    {
      label: 'fresh',
      lastSuccessAt: new Date(
        stalenessNow.getTime() - stalenessThresholdSeconds * 1_000 + 1
      ).toISOString()
    },
    {
      label: 'future-dated',
      lastSuccessAt: new Date(stalenessNow.getTime() + 60_000).toISOString()
    }
  ])('keeps a $label healthy success healthy', async ({ lastSuccessAt }) => {
    const source = connectionWithSync({ lastSuccessAt });
    const harness = readHarness(source);
    const result = await harness.service.readConnection(
      { connectionId: connection.id },
      admin
    );

    expect(result).toMatchObject({
      ok: true,
      value: { sync: { status: 'healthy', lastSuccessAt } }
    });
    if (!result.ok) throw new Error('Calendar connection was not found.');
    expect(result.value).toBe(source);
    expect(result.value.sync).toBe(source.sync);
    expect(harness.clock.now).toHaveBeenCalledOnce();
    expectNoRepositoryWrites(harness.store);
  });

  it('projects an older healthy success as stale', async () => {
    const lastSuccessAt = new Date(
      stalenessNow.getTime() - stalenessThresholdSeconds * 1_000 - 1
    ).toISOString();
    const source = connectionWithSync({ lastSuccessAt });
    const harness = readHarness(source);
    const result = await harness.service.readConnection(
      { connectionId: connection.id },
      admin
    );

    expect(result).toMatchObject({
      ok: true,
      value: { sync: { status: 'stale', lastSuccessAt } }
    });
    expect(source.sync.status).toBe('healthy');
    expectNoRepositoryWrites(harness.store);
  });

  it.each([
    { label: 'missing', lastSuccessAt: undefined },
    { label: 'invalid', lastSuccessAt: 'not-a-date' }
  ])(
    'projects a $label success timestamp as stale',
    async ({ lastSuccessAt }) => {
      const source = connectionWithSync({ lastSuccessAt });
      const harness = readHarness(source);
      const result = await harness.service.readConnection(
        { connectionId: connection.id },
        admin
      );

      expect(result).toMatchObject({
        ok: true,
        value: { sync: { status: 'stale' } }
      });
      expect(source.sync.status).toBe('healthy');
      expectNoRepositoryWrites(harness.store);
    }
  );

  it.each(['never-synced', 'running', 'error', 'stale'] as const)(
    'preserves the stored %s status',
    async (status) => {
      const source = connectionWithSync({
        status,
        lastSuccessAt: 'not-a-date'
      });
      const harness = readHarness(source);
      const result = await harness.service.readConnection(
        { connectionId: connection.id },
        admin
      );

      expect(result).toMatchObject({ ok: true, value: { sync: { status } } });
      if (!result.ok) throw new Error('Calendar connection was not found.');
      expect(result.value).toBe(source);
      expect(harness.clock.now).not.toHaveBeenCalled();
      expectNoRepositoryWrites(harness.store);
    }
  );

  it.each(['paused', 'revoked'] as const)(
    'preserves a healthy status when the connection is %s',
    async (state) => {
      const source = connectionWithSync({
        state,
        lastSuccessAt: new Date(
          stalenessNow.getTime() - stalenessThresholdSeconds * 1_000 - 1
        ).toISOString()
      });
      const harness = readHarness(source);
      const result = await harness.service.readConnection(
        { connectionId: connection.id },
        admin
      );

      expect(result).toMatchObject({
        ok: true,
        value: { state, sync: { status: 'healthy' } }
      });
      if (!result.ok) throw new Error('Calendar connection was not found.');
      expect(result.value).toBe(source);
      expect(harness.clock.now).not.toHaveBeenCalled();
      expectNoRepositoryWrites(harness.store);
    }
  );

  it('refuses configured-connection direction and timezone changes that break channel resolution', async () => {
    const store = repository();
    const service = createCalendarAdminService({
      repository: store,
      configuredChannels: [configuredChannel]
    });
    const update = {
      connectionId: connection.id,
      label: connection.label,
      credentialReference: connection.credentialReference,
      direction: connection.direction,
      timezone: connection.timezone,
      stalenessThresholdSeconds: connection.stalenessThresholdSeconds,
      lockVersion: connection.version
    };

    await expect(
      service.updateConnection(
        { ...update, direction: 'export' },
        'configured-update-1',
        admin
      )
    ).resolves.toEqual({
      ok: false,
      error: {
        code: 'calendar.connection.configuration_mismatch',
        field: 'direction',
        status: 409
      }
    });
    await expect(
      service.updateConnection(
        { ...update, timezone: 'Europe/London' },
        'configured-update-2',
        admin
      )
    ).resolves.toEqual({
      ok: false,
      error: {
        code: 'calendar.connection.configuration_mismatch',
        field: 'timezone',
        status: 409
      }
    });
    expect(store.updateConnection).not.toHaveBeenCalled();

    await expect(
      service.updateConnection(update, 'configured-update-3', admin)
    ).resolves.toMatchObject({ ok: true, value: { version: 2 } });
    expect(store.updateConnection).toHaveBeenCalledOnce();
  });

  it('normalizes a connection command and derives PII-free idempotency evidence', async () => {
    const store = repository();
    const service = createCalendarAdminService({
      repository: store,
      clock: { now: () => new Date('2026-08-30T08:00:00.000Z') },
      idFactory: { next: () => connection.id }
    });
    const result = await service.createConnection(
      {
        code: 'villa-google',
        label: 'Villa property calendar',
        providerKey: 'google-calendar',
        providerCalendarKey: 'a'.repeat(64),
        credentialReference: 'google-villa-owner',
        resourceReference: 'seaside-villa',
        direction: 'bidirectional',
        timezone: 'Europe/Warsaw',
        stalenessThresholdSeconds: 10_800
      },
      'calendar-create-1',
      admin
    );
    expect(result).toMatchObject({ ok: true, value: connection });
    expect(store.createConnection).toHaveBeenCalledOnce();
    const [input, command] = vi.mocked(store.createConnection).mock.calls[0]!;
    expect(input).toEqual({
      code: 'villa-google',
      label: 'Villa property calendar',
      providerKey: 'google-calendar',
      providerCalendarKey: 'a'.repeat(64),
      credentialReference: 'google-villa-owner',
      resourceReference: 'seaside-villa',
      direction: 'bidirectional',
      timezone: 'Europe/Warsaw',
      stalenessThresholdSeconds: 10_800
    });
    expect(command).toMatchObject({
      requestId: 'calendar-create-1',
      correlationId: 'calendar-create-1',
      actor: admin,
      now: new Date('2026-08-30T08:00:00.000Z')
    });
    expect(command.requestHash).toMatch(/^[a-f0-9]{64}$/u);
    expect(JSON.stringify(command)).not.toContain('Villa property calendar');
  });

  it('rejects unknown fields, weak hashes, invalid timezones, and unsafe staleness', async () => {
    const store = repository();
    const service = createCalendarAdminService({ repository: store });
    const base = {
      code: 'villa-google',
      label: 'Villa property calendar',
      providerKey: 'google-calendar',
      providerCalendarKey: 'a'.repeat(64),
      credentialReference: 'google-villa-owner',
      resourceReference: 'seaside-villa',
      direction: 'bidirectional',
      timezone: 'Europe/Warsaw',
      stalenessThresholdSeconds: 10_800
    };
    await expect(
      service.createConnection(
        { ...base, providerCalendarKey: 'calendar@example.com' },
        'request-1',
        admin
      )
    ).resolves.toEqual({
      ok: false,
      error: { code: 'invalid-input', field: 'providerCalendarKey' }
    });
    await expect(
      service.createConnection(
        { ...base, timezone: 'GMT+1' },
        'request-2',
        admin
      )
    ).resolves.toEqual({
      ok: false,
      error: { code: 'invalid-input', field: 'timezone' }
    });
    await expect(
      service.createConnection(
        { ...base, stalenessThresholdSeconds: 60 },
        'request-3',
        admin
      )
    ).resolves.toEqual({
      ok: false,
      error: { code: 'invalid-input', field: 'stalenessThresholdSeconds' }
    });
    await expect(
      service.createConnection(
        { ...base, rawRefreshToken: 'secret' } as never,
        'request-4',
        admin
      )
    ).resolves.toEqual({
      ok: false,
      error: { code: 'invalid-input' }
    });
    expect(store.createConnection).not.toHaveBeenCalled();
  });

  it('enforces bounded list requests and maps absence without leaking repository detail', async () => {
    const store = repository({
      listEvents: vi.fn(async () => null)
    });
    const service = createCalendarAdminService({ repository: store });
    await expect(
      service.listConnections({ limit: 200 }, admin)
    ).resolves.toMatchObject({ ok: true });
    await expect(
      service.listConnections({ limit: 201 }, admin)
    ).resolves.toEqual({
      ok: false,
      error: { code: 'invalid-input', field: 'limit' }
    });
    await expect(
      service.listEvents({ connectionId: connection.id }, admin)
    ).resolves.toEqual({
      ok: false,
      error: { code: 'not-found' }
    });
  });
});
