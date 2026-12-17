import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';
import type { AvailabilityPublicationEntry } from '@carlinacms/domain-contracts/calendar-channel-capabilities';

import {
  createCalendarChannelPublicationCoordinator,
  type CalendarChannelPublicationAdapter
} from '@carlinacms/module-calendar/server/channel-publication';
import type {
  CalendarConnectionDetail,
  CalendarNormalizedPublicationRecord,
  CalendarRepository,
  CalendarSyncStateRecord
} from '@carlinacms/module-calendar/server/contracts';
import {
  calendarProtectedValueFingerprint,
  type CalendarProtectedValue,
  type CalendarProtectedValueCodec,
  type CalendarProtectedValuePurpose
} from '@carlinacms/module-calendar/server/protected-values';

const now = new Date('2026-08-30T10:00:00.000Z');
const connectionId = 'calendar-connection-1';

function hash(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function protectedValue(
  purpose: CalendarProtectedValuePurpose,
  plaintext: string
): CalendarProtectedValue {
  return Object.freeze({
    keyId: 'test-key',
    ciphertext: Buffer.from(plaintext, 'utf8').toString('base64url'),
    fingerprint: calendarProtectedValueFingerprint(purpose, plaintext)
  });
}

const codec: CalendarProtectedValueCodec = {
  async protect(purpose, plaintext) {
    return protectedValue(purpose, plaintext);
  },
  async unprotect(_purpose, value) {
    return Buffer.from(value.ciphertext, 'base64url').toString('utf8');
  }
};

const sync: CalendarSyncStateRecord = Object.freeze({
  connectionId,
  status: 'healthy',
  cursorPresent: true,
  consecutiveFailures: 0,
  version: 2,
  updatedAt: now.toISOString()
});

const connection: CalendarConnectionDetail = Object.freeze({
  id: connectionId,
  code: 'villa-google',
  label: 'Villa Google Calendar',
  providerKey: 'google-calendar',
  credentialReference: 'google-owner',
  resourceReference: 'seaside-villa',
  direction: 'bidirectional',
  timezone: 'Europe/Warsaw',
  state: 'active',
  stalenessThresholdSeconds: 900,
  version: 1,
  createdAt: now.toISOString(),
  updatedAt: now.toISOString(),
  sync
});

function publicationRecord(
  publicationKeyHash: string,
  providerReference: string,
  sourceRevision = 1,
  range?: { readonly startDate: string; readonly endDate: string }
): CalendarNormalizedPublicationRecord {
  return Object.freeze({
    id: `publication-${sourceRevision}`,
    connectionId,
    publicationKeyHash,
    sourceRevision,
    state: 'active',
    evidenceHash: 'b'.repeat(64),
    ...(range === undefined
      ? { startDate: '2026-09-01', endDate: '2026-09-02' }
      : range),
    lastPublishedAt: now.toISOString(),
    version: 1,
    updatedAt: now.toISOString(),
    providerEventReference: protectedValue(
      'provider-event-reference',
      providerReference
    ),
    providerEtag: protectedValue('provider-etag', '"old-etag"')
  });
}

function repositoryHarness(
  existingRows: readonly CalendarNormalizedPublicationRecord[],
  filterRange = true
) {
  const writes: Array<Parameters<CalendarRepository['upsertPublication']>[0]> =
    [];
  const commands: Array<
    Parameters<CalendarRepository['upsertPublication']>[1]
  > = [];
  const requestedRanges: Array<readonly [string, string]> = [];
  const repository = {
    async readConnection(id: string) {
      return id === connectionId ? connection : null;
    },
    async listActivePublicationsForSync(
      id: string,
      startDate: string,
      endDate: string
    ) {
      requestedRanges.push([startDate, endDate]);
      return id === connectionId
        ? filterRange
          ? existingRows.filter(
              (row) =>
                row.startDate &&
                row.endDate &&
                row.startDate < endDate &&
                row.endDate > startDate
            )
          : existingRows
        : null;
    },
    async upsertPublication(
      input: Parameters<CalendarRepository['upsertPublication']>[0],
      command: Parameters<CalendarRepository['upsertPublication']>[1]
    ) {
      writes.push(input);
      commands.push(command);
      const prior = existingRows.find(
        (row) => row.publicationKeyHash === input.publicationKeyHash
      );
      return {
        kind: 'ok' as const,
        created: prior === undefined,
        replayed: false,
        value: Object.freeze({
          id: prior?.id ?? 'publication-new',
          connectionId,
          publicationKeyHash: input.publicationKeyHash,
          sourceRevision: input.sourceRevision,
          state: input.state,
          evidenceHash: input.evidenceHash,
          startDate: input.startDate,
          endDate: input.endDate,
          lastPublishedAt: now.toISOString(),
          version: (prior?.version ?? 0) + 1,
          updatedAt: now.toISOString(),
          ...(input.providerEventReference
            ? { providerEventReference: input.providerEventReference }
            : {}),
          ...(input.providerEtag ? { providerEtag: input.providerEtag } : {})
        })
      };
    }
  } as unknown as CalendarRepository;
  return { repository, writes, commands, requestedRanges };
}

function emptySnapshotCoordinator(
  repository: CalendarRepository,
  cancelled: string[],
  entries: readonly AvailabilityPublicationEntry[] = []
) {
  return createCalendarChannelPublicationCoordinator({
    connectionId,
    repository,
    protectedValues: codec,
    publicationSource: {
      async readAvailability(request) {
        return {
          ok: true as const,
          value: {
            snapshotVersion: 'availability-publication-snapshot-v1' as const,
            snapshotHash: 'a'.repeat(64),
            generatedAt: now.toISOString(),
            ...request,
            entries
          }
        };
      }
    },
    adapter: {
      async publish() {
        throw new Error('no publication expected');
      },
      async cancel(input) {
        cancelled.push(input.publicationKeyHash);
        return {
          providerEventReference: input.providerEventReference,
          evidenceHash: 'd'.repeat(64)
        };
      }
    },
    systemActorId: 'calendar-publication-worker',
    clock: { now: () => now },
    idFactory: { next: () => 'publication-new' }
  });
}

describe('Calendar channel publication coordinator', () => {
  it('publishes a complete PII-free snapshot, suppresses its own provenance, and cancels stale rows', async () => {
    const oldKeyHash = hash('old-publication');
    const harness = repositoryHarness([
      publicationRecord(oldKeyHash, 'cc-old-provider-event', 4)
    ]);
    const adapterCalls: string[] = [];
    const adapter: CalendarChannelPublicationAdapter = {
      async publish(input, context) {
        await context.checkpoint();
        adapterCalls.push(`publish:${input.publicationKey}`);
        return {
          providerEventReference: 'cc-new-provider-event',
          providerEtag: '"new-etag"',
          evidenceHash: 'c'.repeat(64)
        };
      },
      async cancel(input, context) {
        await context.checkpoint();
        adapterCalls.push(
          `cancel:${input.providerEventReference}:${input.sourceRevision}`
        );
        expect(input).toEqual({
          publicationKeyHash: oldKeyHash,
          sourceRevision: 5,
          providerEventReference: 'cc-old-provider-event',
          providerEtag: '"old-etag"'
        });
        return {
          providerEventReference: input.providerEventReference,
          evidenceHash: 'd'.repeat(64)
        };
      }
    };
    let checkpoints = 0;
    const coordinator = createCalendarChannelPublicationCoordinator({
      connectionId,
      repository: harness.repository,
      protectedValues: codec,
      publicationSource: {
        async readAvailability(request) {
          return {
            ok: true as const,
            value: {
              snapshotVersion: 'availability-publication-snapshot-v1' as const,
              snapshotHash: 'a'.repeat(64),
              generatedAt: now.toISOString(),
              ...request,
              entries: [
                {
                  publicationKey: 'new-publication',
                  startDate: '2026-09-10',
                  endDate: '2026-09-12',
                  revision: 2,
                  updatedAt: now.toISOString(),
                  origin: 'internal' as const
                },
                {
                  publicationKey: 'round-trip-publication',
                  startDate: '2026-09-15',
                  endDate: '2026-09-16',
                  revision: 1,
                  updatedAt: now.toISOString(),
                  origin: 'external' as const,
                  provenanceSource: 'villa-google'
                }
              ]
            }
          };
        }
      },
      adapter,
      systemActorId: 'calendar-publication-worker',
      clock: { now: () => now },
      idFactory: { next: () => 'publication-new' }
    });
    const result = await coordinator.publish({
      runId: 'publication-run-1',
      rangeStartDate: '2026-08-30',
      rangeEndDate: '2028-08-30',
      context: {
        async checkpoint() {
          checkpoints += 1;
        }
      }
    });
    expect(result).toEqual({
      snapshotHash: 'a'.repeat(64),
      published: 1,
      cancelled: 1,
      suppressed: 1
    });
    expect(adapterCalls).toEqual([
      'publish:new-publication',
      'cancel:cc-old-provider-event:5'
    ]);
    expect(checkpoints).toBeGreaterThanOrEqual(5);
    expect(harness.writes).toEqual([
      expect.objectContaining({
        publicationKeyHash: hash('new-publication'),
        sourceRevision: 2,
        state: 'active',
        startDate: '2026-09-10',
        endDate: '2026-09-12',
        providerEventReference: expect.objectContaining({
          fingerprint: calendarProtectedValueFingerprint(
            'provider-event-reference',
            'cc-new-provider-event'
          )
        })
      }),
      expect.objectContaining({
        publicationKeyHash: oldKeyHash,
        sourceRevision: 5,
        state: 'cancelled',
        startDate: '2026-09-01',
        endDate: '2026-09-02'
      })
    ]);
    expect(harness.requestedRanges).toEqual([['2026-08-30', '2028-08-30']]);
    expect(harness.commands.map((entry) => entry.requestHash)).toEqual([
      hash(
        JSON.stringify([
          'publish',
          hash('new-publication'),
          2,
          'c'.repeat(64),
          '2026-09-10',
          '2026-09-12'
        ])
      ),
      hash(
        JSON.stringify([
          'cancel',
          oldKeyHash,
          5,
          'd'.repeat(64),
          '2026-09-01',
          '2026-09-02'
        ])
      )
    ]);
    expect(JSON.stringify(harness.writes)).not.toMatch(
      /guest|reservation|email|phone/u
    );
  });

  it('fails closed when the source proof does not match the requested resource', async () => {
    const harness = repositoryHarness([]);
    const coordinator = createCalendarChannelPublicationCoordinator({
      connectionId,
      repository: harness.repository,
      protectedValues: codec,
      publicationSource: {
        async readAvailability(request) {
          return {
            ok: true as const,
            value: {
              snapshotVersion: 'availability-publication-snapshot-v1' as const,
              snapshotHash: 'a'.repeat(64),
              generatedAt: now.toISOString(),
              ...request,
              resourceReference: 'another-property',
              entries: []
            }
          };
        }
      },
      adapter: {
        async publish() {
          throw new Error('must not publish');
        },
        async cancel() {
          throw new Error('must not cancel');
        }
      },
      systemActorId: 'calendar-publication-worker',
      clock: { now: () => now }
    });
    await expect(
      coordinator.publish({
        runId: 'publication-run-2',
        rangeStartDate: '2026-08-30',
        rangeEndDate: '2028-08-30',
        context: { async checkpoint() {} }
      })
    ).rejects.toThrow(/mismatched evidence/u);
    expect(harness.writes).toHaveLength(0);
  });

  it('keeps a disjoint publication B when reconciling A', async () => {
    const b = publicationRecord(hash('B'), 'provider-B', 2, {
      startDate: '2026-10-01',
      endDate: '2026-10-03'
    });
    const harness = repositoryHarness([b]);
    const cancelled: string[] = [];
    const result = await emptySnapshotCoordinator(
      harness.repository,
      cancelled
    ).publish({
      runId: 'range-A',
      rangeStartDate: '2026-09-01',
      rangeEndDate: '2026-09-08',
      context: { async checkpoint() {} }
    });
    expect(result.cancelled).toBe(0);
    expect(cancelled).toEqual([]);
    expect(harness.writes).toEqual([]);
    expect(harness.requestedRanges).toEqual([['2026-09-01', '2026-09-08']]);
  });

  it('refuses unknown, disjoint, and exclusive-edge rows even if a repository returns them', async () => {
    const known = publicationRecord(hash('known'), 'provider-known', 2);
    const { startDate: _startDate, endDate: _endDate, ...legacy } = known;
    const harness = repositoryHarness(
      [
        legacy,
        publicationRecord(hash('before'), 'provider-before', 2, {
          startDate: '2026-08-30',
          endDate: '2026-09-01'
        }),
        publicationRecord(hash('after'), 'provider-after', 2, {
          startDate: '2026-09-08',
          endDate: '2026-09-09'
        }),
        publicationRecord(hash('overlap'), 'provider-overlap', 2, {
          startDate: '2026-08-31',
          endDate: '2026-09-02'
        })
      ],
      false
    );
    const cancelled: string[] = [];
    const result = await emptySnapshotCoordinator(
      harness.repository,
      cancelled
    ).publish({
      runId: 'range-A',
      rangeStartDate: '2026-09-01',
      rangeEndDate: '2026-09-08',
      context: { async checkpoint() {} }
    });
    expect(result.cancelled).toBe(1);
    expect(cancelled).toEqual([hash('overlap')]);
    expect(harness.writes).toEqual([
      expect.objectContaining({
        publicationKeyHash: hash('overlap'),
        startDate: '2026-08-31',
        endDate: '2026-09-02',
        state: 'cancelled'
      })
    ]);
  });

  it('rejects source dates outside the SQL DATE range before provider mutation', async () => {
    const harness = repositoryHarness([]);
    let providerCalls = 0;
    const coordinator = createCalendarChannelPublicationCoordinator({
      connectionId,
      repository: harness.repository,
      protectedValues: codec,
      publicationSource: {
        async readAvailability(request) {
          return {
            ok: true as const,
            value: {
              snapshotVersion: 'availability-publication-snapshot-v1' as const,
              snapshotHash: 'a'.repeat(64),
              generatedAt: now.toISOString(),
              ...request,
              entries: [
                {
                  publicationKey: 'early-year',
                  startDate: '0500-01-01',
                  endDate: '0500-01-02',
                  revision: 1,
                  updatedAt: now.toISOString(),
                  origin: 'internal' as const
                }
              ]
            }
          };
        }
      },
      adapter: {
        async publish() {
          providerCalls += 1;
          throw new Error('must not publish');
        },
        async cancel() {
          providerCalls += 1;
          throw new Error('must not cancel');
        }
      },
      systemActorId: 'calendar-publication-worker',
      clock: { now: () => now }
    });
    await expect(
      coordinator.publish({
        runId: 'invalid-source-year',
        rangeStartDate: '2026-09-01',
        rangeEndDate: '2026-09-08',
        context: { async checkpoint() {} }
      })
    ).rejects.toThrow(/invalid SQL date range/u);
    expect(providerCalls).toBe(0);
    expect(harness.writes).toHaveLength(0);
  });

  it.each([
    ['2026-08-30', '2026-09-01'],
    ['2026-09-08', '2026-09-09'],
    ['2026-10-01', '2026-10-02']
  ])(
    'rejects a disjoint source entry before any provider write (%s to %s)',
    async (startDate, endDate) => {
      const harness = repositoryHarness([]);
      const cancelled: string[] = [];
      const entry = (
        key: string,
        start: string,
        end: string
      ): AvailabilityPublicationEntry => ({
        publicationKey: key,
        startDate: start,
        endDate: end,
        revision: 1,
        updatedAt: now.toISOString(),
        origin: 'internal'
      });
      await expect(
        emptySnapshotCoordinator(harness.repository, cancelled, [
          entry('first-valid', '2026-09-02', '2026-09-03'),
          entry('outside-window', startDate, endDate)
        ]).publish({
          runId: 'invalid-snapshot',
          rangeStartDate: '2026-09-01',
          rangeEndDate: '2026-09-08',
          context: { async checkpoint() {} }
        })
      ).rejects.toThrow(/out-of-window/u);
      expect(harness.writes).toEqual([]);
      expect(cancelled).toEqual([]);
    }
  );
});
