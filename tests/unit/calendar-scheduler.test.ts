import { createHash } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DurableWorkCollisionError,
  durablePayloadHash,
  type EnqueueDurableWorkInput
} from '@carlinacms/sveltekit/server/durable-work';

import {
  CALENDAR_PUBLICATION_DURABLE_TOPIC,
  CALENDAR_SYNC_DURABLE_TOPIC
} from '@carlinacms/module-calendar/server/channel-delivery';
import type { CalendarConnectionDetail } from '@carlinacms/module-calendar/server/contracts';
import type { CalendarConnectionSummary } from '@carlinacms/module-calendar/types';
import {
  createCalendarChannelScheduler,
  type CalendarChannelSchedulerOptions
} from '@carlinacms/module-calendar/server/scheduler';

const NOW = new Date('2099-08-30T10:00:00.000Z');
const NOW_ISO = NOW.toISOString();
const PUBLICATION_BUCKET = Math.floor(NOW.getTime() / (15 * 60_000));
const FIRST_ID = '00000000-0000-4000-8000-000000000001';
const SECOND_ID = '00000000-0000-4000-8000-000000000002';
const THIRD_ID = '00000000-0000-4000-8000-000000000003';

interface ConnectionOverrides {
  readonly id?: string;
  readonly providerKey?: string;
  readonly direction?: CalendarConnectionSummary['direction'];
  readonly state?: CalendarConnectionSummary['state'];
  readonly nextReconcileAt?: string;
}

function connection(
  overrides: ConnectionOverrides = {}
): CalendarConnectionDetail {
  const id = overrides.id ?? FIRST_ID;
  return {
    id,
    code: 'example',
    label: 'Example calendar',
    providerKey: overrides.providerKey ?? 'google-calendar',
    credentialReference: 'google-main',
    resourceReference: 'example-resource',
    direction: overrides.direction ?? 'bidirectional',
    timezone: 'Europe/Warsaw',
    state: overrides.state ?? 'active',
    stalenessThresholdSeconds: 3_600,
    version: 1,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    sync: {
      connectionId: id,
      status: 'never-synced',
      cursorPresent: false,
      consecutiveFailures: 0,
      version: 1,
      updatedAt: NOW_ISO,
      ...(overrides.nextReconcileAt === undefined
        ? {}
        : { nextReconcileAt: overrides.nextReconcileAt })
    }
  };
}

function stubRepository(connections: readonly CalendarConnectionDetail[]) {
  return {
    listConnections: vi.fn(
      async (): Promise<readonly CalendarConnectionSummary[]> => connections
    ),
    readConnection: vi.fn(
      async (id: string): Promise<CalendarConnectionDetail | null> =>
        connections.find((candidate) => candidate.id === id) ?? null
    )
  };
}

function schedulerFor(
  connections: readonly CalendarConnectionDetail[],
  publishingProviderKeys: readonly string[] = ['google-calendar']
) {
  const repository = stubRepository(connections);
  const enqueue = vi.fn<(input: EnqueueDurableWorkInput) => Promise<unknown>>(
    async () => undefined
  );
  const scheduler = createCalendarChannelScheduler({
    repository,
    publishingProviderKeys,
    enqueue
  });
  return { repository, enqueue, scheduler };
}

function manualCorrelation(
  kind: 'sync' | 'publish',
  connectionId: string,
  requestId: string
): string {
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        'calendar-manual-schedule-v1',
        kind,
        connectionId,
        requestId
      ]),
      'utf8'
    )
    .digest('hex');
  return `calendar-${kind}-manual:${digest}`;
}

const validRepository = {
  listConnections: async () => [],
  readConnection: async () => null
};

const invalidOptions: Array<[string, unknown]> = [
  ['missing repository', { publishingProviderKeys: [] }],
  [
    'repository without listConnections',
    {
      repository: { readConnection: async () => null },
      publishingProviderKeys: []
    }
  ],
  [
    'repository without readConnection',
    {
      repository: { listConnections: async () => [] },
      publishingProviderKeys: []
    }
  ],
  [
    'an unknown option',
    { repository: validRepository, publishingProviderKeys: [], retries: 1 }
  ],
  [
    'publishing keys that are not an array',
    { repository: validRepository, publishingProviderKeys: 'google-calendar' }
  ],
  [
    'more than sixteen publishing keys',
    {
      repository: validRepository,
      publishingProviderKeys: Array.from(
        { length: 17 },
        (_value, index) => `provider-${index}`
      )
    }
  ],
  [
    'an empty publishing key',
    { repository: validRepository, publishingProviderKeys: [''] }
  ],
  [
    'an overlong publishing key',
    { repository: validRepository, publishingProviderKeys: ['k'.repeat(121)] }
  ],
  [
    'an enqueue that is not a function',
    {
      repository: validRepository,
      publishingProviderKeys: [],
      enqueue: 'queue'
    }
  ]
];

describe('calendar channel scheduler factory', () => {
  it('freezes a scheduler built from valid options', () => {
    const scheduler = createCalendarChannelScheduler({
      repository: validRepository,
      publishingProviderKeys: ['google-calendar'],
      enqueue: async () => undefined
    });
    expect(Object.isFrozen(scheduler)).toBe(true);
    expect(scheduler.schedule).toBeTypeOf('function');
    expect(scheduler.run).toBeTypeOf('function');
  });

  it.each(invalidOptions)('rejects %s', (_label, options) => {
    expect(() =>
      createCalendarChannelScheduler(options as CalendarChannelSchedulerOptions)
    ).toThrow('Calendar scheduler configuration is invalid.');
  });
});

describe('calendar channel scheduling', () => {
  it('queues a publication job only for a listed provider key', async () => {
    const published = connection({
      id: FIRST_ID,
      providerKey: 'google-calendar',
      direction: 'export'
    });
    const unpublished = connection({
      id: SECOND_ID,
      providerKey: 'icalendar-availability',
      direction: 'export'
    });
    const { enqueue, scheduler } = schedulerFor([published, unpublished]);

    await expect(
      scheduler.schedule({ clock: { now: () => NOW } })
    ).resolves.toEqual({ syncJobs: 0, publicationJobs: 1 });
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue.mock.calls[0]?.[0]).toMatchObject({
      topic: CALENDAR_PUBLICATION_DURABLE_TOPIC,
      correlationId: `calendar-publish:${FIRST_ID}:${PUBLICATION_BUCKET}`
    });
  });

  it('skips inactive connections', async () => {
    const paused = connection({ state: 'paused' });
    const { repository, enqueue, scheduler } = schedulerFor([paused]);

    await expect(
      scheduler.schedule({ clock: { now: () => NOW } })
    ).resolves.toEqual({ syncJobs: 0, publicationJobs: 0 });
    expect(repository.readConnection).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('queues an unforced sync job only when it is due', async () => {
    const due = connection({
      id: FIRST_ID,
      direction: 'import',
      nextReconcileAt: '2099-08-30T09:00:00.000Z'
    });
    const scheduled = connection({
      id: SECOND_ID,
      direction: 'import',
      nextReconcileAt: '2099-08-30T11:00:00.000Z'
    });
    const initial = connection({ id: THIRD_ID, direction: 'import' });
    const { enqueue, scheduler } = schedulerFor([due, scheduled, initial]);

    await expect(
      scheduler.schedule({ clock: { now: () => NOW } })
    ).resolves.toEqual({ syncJobs: 2, publicationJobs: 0 });
    expect(enqueue.mock.calls.map(([input]) => input.topic)).toEqual([
      CALENDAR_SYNC_DURABLE_TOPIC,
      CALENDAR_SYNC_DURABLE_TOPIC
    ]);
    expect(enqueue.mock.calls.map(([input]) => input.correlationId)).toEqual([
      `calendar-sync:${FIRST_ID}:2099-08-30T09:00:00.000Z`,
      `calendar-sync:${THIRD_ID}:initial`
    ]);
  });

  it('derives a deterministic forced correlation per request id', async () => {
    const target = connection({ id: FIRST_ID, direction: 'import' });
    const { enqueue, scheduler } = schedulerFor([target]);
    const clock = { now: () => NOW };

    await scheduler.schedule({ force: true, requestId: 'request-one', clock });
    await scheduler.schedule({ force: true, requestId: 'request-one', clock });
    await scheduler.schedule({ force: true, requestId: 'request-two', clock });

    const correlations = enqueue.mock.calls.map(
      ([input]) => input.correlationId
    );
    expect(correlations[0]).toBe(
      manualCorrelation('sync', FIRST_ID, 'request-one')
    );
    expect(correlations[1]).toBe(correlations[0]);
    expect(correlations[2]).not.toBe(correlations[0]);
    expect(correlations[2]).toBe(
      manualCorrelation('sync', FIRST_ID, 'request-two')
    );
  });

  it('replays a forced publication retry across UTC midnight without failing on the changed range', async () => {
    const target = connection({ id: FIRST_ID, direction: 'bidirectional' });
    const jobs = new Map<string, EnqueueDurableWorkInput>();
    const enqueue = vi.fn(async (input: EnqueueDurableWorkInput) => {
      const existing = jobs.get(input.deduplicationKey);
      if (existing) {
        if (
          durablePayloadHash(existing.payload) !==
            durablePayloadHash(input.payload) ||
          existing.topic !== input.topic ||
          existing.payloadClassification !== input.payloadClassification
        ) {
          throw new DurableWorkCollisionError(
            'A durable-work deduplication key was reused with different work.'
          );
        }
        return { duplicate: true };
      }
      jobs.set(input.deduplicationKey, input);
      return { duplicate: false };
    });
    const scheduler = createCalendarChannelScheduler({
      repository: stubRepository([target]),
      publishingProviderKeys: ['google-calendar'],
      enqueue
    });
    const firstDay = { now: () => new Date('2099-08-30T23:59:00.000Z') };
    const nextDay = { now: () => new Date('2099-08-31T00:01:00.000Z') };
    const request = {
      force: true,
      connectionId: FIRST_ID,
      requestId: 'request-one'
    };

    await expect(
      scheduler.schedule({ ...request, clock: firstDay })
    ).resolves.toEqual({ syncJobs: 1, publicationJobs: 1 });
    // Same-day deduplication still replays the duplicate without a collision.
    await expect(
      scheduler.schedule({ ...request, clock: firstDay })
    ).resolves.toEqual({ syncJobs: 1, publicationJobs: 1 });
    await expect(
      scheduler.schedule({ ...request, clock: nextDay })
    ).resolves.toEqual({ syncJobs: 1, publicationJobs: 1 });

    expect(jobs.size).toBe(2);
    const publication = [...jobs.values()].find(
      (input) => input.topic === CALENDAR_PUBLICATION_DURABLE_TOPIC
    );
    expect(publication?.payload).toMatchObject({
      connectionId: FIRST_ID,
      rangeStartDate: '2099-08-29'
    });
  });

  it('still fails a durable collision outside a forced publication retry', async () => {
    const target = connection({ id: FIRST_ID, direction: 'import' });
    const enqueue = vi.fn(async () => {
      throw new DurableWorkCollisionError(
        'A durable-work deduplication key was reused with different work.'
      );
    });
    const scheduler = createCalendarChannelScheduler({
      repository: stubRepository([target]),
      publishingProviderKeys: ['google-calendar'],
      enqueue
    });

    await expect(
      scheduler.schedule({
        force: true,
        connectionId: FIRST_ID,
        requestId: 'request-one',
        clock: { now: () => NOW }
      })
    ).rejects.toThrow('deduplication key was reused');
  });

  it('rejects a request id without force and an unknown connection id', async () => {
    const { scheduler } = schedulerFor([connection()]);

    await expect(
      scheduler.schedule({ requestId: 'request-one' })
    ).rejects.toThrow('Calendar scheduler request id is invalid.');
    await expect(
      scheduler.schedule({ force: true, requestId: 'not a request id' })
    ).rejects.toThrow('Calendar scheduler request id is invalid.');
    await expect(
      scheduler.schedule({
        connectionId: '00000000-0000-4000-8000-0000000000ff'
      })
    ).rejects.toThrow('Calendar connection was not found.');
  });

  it.each([9_999, 3_600_001, 10_000.5])(
    'rejects the interval %s',
    async (intervalMilliseconds) => {
      const { repository, scheduler } = schedulerFor([]);
      await expect(scheduler.run({ intervalMilliseconds })).rejects.toThrow(
        'Calendar scheduler interval is invalid.'
      );
      expect(repository.listConnections).not.toHaveBeenCalled();
    }
  );
});

describe('calendar channel scheduler run shutdown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('does no work or timer setup when the signal is already aborted', async () => {
    const { repository, scheduler } = schedulerFor([]);
    const controller = new AbortController();
    controller.abort();

    await scheduler.run({
      signal: controller.signal,
      intervalMilliseconds: 10_000
    });

    expect(repository.listConnections).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears the idle timer and removes its abort listener', async () => {
    const { repository, scheduler } = schedulerFor([]);
    const controller = new AbortController();
    const addListener = vi.spyOn(controller.signal, 'addEventListener');
    const removeListener = vi.spyOn(controller.signal, 'removeEventListener');
    const invocation = scheduler.run({
      signal: controller.signal,
      intervalMilliseconds: 10_000
    });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(repository.listConnections).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(1);
    expect(addListener).toHaveBeenCalledWith('abort', expect.any(Function), {
      once: true
    });

    controller.abort();
    await invocation;

    expect(vi.getTimerCount()).toBe(0);
    expect(removeListener).toHaveBeenCalledWith('abort', expect.any(Function));
    expect(removeListener).toHaveBeenCalledOnce();
  });

  it('cleans up listeners across repeated intervals and stops after the current schedule', async () => {
    const { repository, scheduler } = schedulerFor([]);
    const controller = new AbortController();
    const addListener = vi.spyOn(controller.signal, 'addEventListener');
    const removeListener = vi.spyOn(controller.signal, 'removeEventListener');
    const invocation = scheduler.run({
      signal: controller.signal,
      intervalMilliseconds: 10_000
    });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    await vi.advanceTimersByTimeAsync(10_000);
    expect(repository.listConnections).toHaveBeenCalledTimes(2);
    expect(addListener).toHaveBeenCalledTimes(2);
    expect(removeListener).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(repository.listConnections).toHaveBeenCalledTimes(3);
    expect(addListener).toHaveBeenCalledTimes(3);
    expect(removeListener).toHaveBeenCalledTimes(2);

    controller.abort();
    await invocation;

    expect(repository.listConnections).toHaveBeenCalledTimes(3);
    expect(removeListener).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('drains an active schedule without starting another interval', async () => {
    const { repository, scheduler } = schedulerFor([]);
    const controller = new AbortController();
    let finish:
      ((connections: readonly CalendarConnectionDetail[]) => void) | undefined;
    repository.listConnections.mockReturnValueOnce(
      new Promise<readonly CalendarConnectionDetail[]>((resolve) => {
        finish = resolve;
      })
    );
    const invocation = scheduler.run({
      signal: controller.signal,
      intervalMilliseconds: 10_000
    });
    expect(repository.listConnections).toHaveBeenCalledOnce();

    controller.abort();
    finish?.([]);
    await invocation;

    expect(repository.listConnections).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});
