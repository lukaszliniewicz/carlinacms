import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookingDatabase } from '../../packages/modules/booking/src/server/database';
import { bookingCancellationRequests } from '../../packages/modules/booking/src/server/db-schema';
import {
  hash,
  normalize,
  normalizeBookingCancellationResolution,
  bookingCancellationResolutionPolicyHash,
  stopRequest,
  summary,
  type RequestRow
} from '../../packages/modules/booking/src/server/cancellation-request-model';

const mocks = vi.hoisted(() => ({
  evidence: vi.fn(),
  policy: vi.fn(),
  enqueue: vi.fn(),
  retry: vi.fn((work: () => Promise<unknown>) => work())
}));
vi.mock(
  '../../packages/modules/booking/src/server/repository-internals/cancellation-evidence',
  () => ({
    readBookingCancellationEvidenceInTransaction: mocks.evidence
  })
);
vi.mock(
  '../../packages/modules/booking/src/server/cancellation-policy',
  () => ({
    assessBookingCancellationPolicy: mocks.policy
  })
);
vi.mock('@carlinacms/sveltekit/server/durable-work', () => ({
  enqueueDurableWorkInTransaction: mocks.enqueue
}));
vi.mock('../../packages/modules/booking/src/server/repository', () => ({
  retryBookingTransaction: mocks.retry
}));

import { cancellationFinancialRequest } from '../../packages/modules/booking/src/server/cancellation-finalization';
import { createBookingCancellationService } from '../../packages/modules/booking/src/server/cancellation-requests';

const reservationId = '22222222-2222-4222-8222-222222222222';
const requestId = '44444444-4444-4444-8444-444444444444';
const input = {
  reservationId,
  expectedVersion: 1,
  requestId,
  correlationId: 'booking:test'
};
const actor = {
  userId: 'admin',
  ipAddress: '127.0.0.1',
  surface: 'admin' as const
};
const requestedAt = new Date('2026-09-20T10:00:00.000Z');
const readAt = '2026-09-28T10:00:00.000Z';
const bindings = [
  {
    obligationId: '55555555-5555-4555-8555-555555555555',
    ownerReference: 'booking-test',
    amountMinor: 100,
    currency: 'EUR'
  }
];
const evidence = {
  request: { bindings },
  quote: {
    snapshot: {},
    snapshotHash: 'a'.repeat(64),
    resourceCurrency: 'EUR'
  },
  scheduleSnapshotHash: 'b'.repeat(64),
  scheduleId: '33333333-3333-4333-8333-333333333333',
  reservation: { state: 'confirmed' },
  recordedSettledMinor: 100,
  priceRefunds: { agreedMinor: 0, failedMinor: 0 },
  readAt
};

function row(): RequestRow {
  const fingerprint = {
    ...input,
    actorReference: actor.userId,
    bindingsHash: hash(bindings),
    quoteSnapshotHash: evidence.quote.snapshotHash,
    scheduleSnapshotHash: evidence.scheduleSnapshotHash
  };
  return {
    id: '11111111-1111-4111-8111-111111111111',
    reservationId,
    scheduleId: evidence.scheduleId,
    reservationVersion: 1,
    quoteSnapshotHash: fingerprint.quoteSnapshotHash,
    scheduleSnapshotHash: fingerprint.scheduleSnapshotHash,
    bindings,
    bindingsHash: fingerprint.bindingsHash,
    requestId,
    requestHash: hash(fingerprint),
    actorReference: actor.userId,
    correlationId: input.correlationId,
    state: 'requested',
    lockVersion: 1,
    requestedAt,
    updatedAt: requestedAt,
    collectionStoppedAt: null,
    completedAt: null,
    financialProof: null,
    financialProofHash: null,
    resolution: null
  };
}

function fakeDatabase(existing: RequestRow[] = []) {
  const writes: string[] = [];
  let rows = existing;
  const tx = {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: (_count: number) => ({
            for: async () => rows,
            then: (resolve: (value: RequestRow[]) => unknown) =>
              Promise.resolve(rows).then(resolve)
          })
        })
      })
    }),
    insert: (table: unknown) => ({
      values: async (value: Record<string, unknown>) => {
        writes.push(
          table === bookingCancellationRequests ? 'request' : 'audit'
        );
        if (table === bookingCancellationRequests) rows = [value as RequestRow];
      }
    })
  };
  return {
    database: {
      transaction: (work: (transaction: typeof tx) => Promise<unknown>) =>
        work(tx)
    } as unknown as BookingDatabase,
    writes
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.evidence.mockResolvedValue(evidence);
  mocks.policy.mockImplementation(
    ({ evaluatedAt }: { evaluatedAt: string }) => ({
      ok: true,
      value: { refundBasisPoints: evaluatedAt === readAt ? 5000 : 8000 }
    })
  );
});

describe('Booking cancellation policy review guard', () => {
  it('strictly normalizes only a data-property guard in range and keeps omitted shape', () => {
    expect(normalize(input)).toEqual(input);
    expect(Object.keys(normalize(input)!)).toEqual(Object.keys(input));
    for (const value of [0, 10000])
      expect(
        normalize({ ...input, reviewedRefundBasisPoints: value })
          ?.reviewedRefundBasisPoints
      ).toBe(value);
    for (const value of [-1, 10001, 1.5, NaN, undefined, '5000'])
      expect(
        normalize({ ...input, reviewedRefundBasisPoints: value })
      ).toBeNull();
    expect(normalize({ ...input, unknown: 1 })).toBeNull();
    const accessor = { ...input };
    Object.defineProperty(accessor, 'reviewedRefundBasisPoints', {
      enumerable: true,
      get: () => 5000
    });
    expect(normalize(accessor)).toBeNull();
  });

  it('rejects a changed new-request policy before any write and accepts a match', async () => {
    const rejected = fakeDatabase();
    const service = createBookingCancellationService({
      database: rejected.database,
      collectionStop: { stopCollection: vi.fn() }
    });
    expect(
      await service.requestCancellation(
        { ...input, reviewedRefundBasisPoints: 8000 },
        actor
      )
    ).toEqual({ ok: false, code: 'conflict' });
    expect(rejected.writes).toEqual([]);
    expect(mocks.enqueue).not.toHaveBeenCalled();

    const accepted = fakeDatabase();
    const acceptedService = createBookingCancellationService({
      database: accepted.database,
      collectionStop: { stopCollection: vi.fn() }
    });
    const result = await acceptedService.requestCancellation(
      { ...input, reviewedRefundBasisPoints: 5000 },
      actor
    );
    expect(result.ok).toBe(true);
    expect(accepted.writes).toEqual(['request', 'audit']);
    expect(mocks.enqueue).toHaveBeenCalledOnce();
  });

  it('replays at the persisted assessment time after the current policy cutoff', async () => {
    const source = fakeDatabase([row()]);
    const service = createBookingCancellationService({
      database: source.database,
      collectionStop: { stopCollection: vi.fn() }
    });
    expect(
      (
        await service.requestCancellation(
          { ...input, reviewedRefundBasisPoints: 8000 },
          actor
        )
      ).ok
    ).toBe(true);
    expect(
      await service.requestCancellation(
        { ...input, reviewedRefundBasisPoints: 5000 },
        actor
      )
    ).toEqual({ ok: false, code: 'conflict' });
    expect(source.writes).toEqual([]);
    expect(mocks.policy.mock.calls.map(([value]) => value.evaluatedAt)).toEqual(
      [requestedAt.toISOString(), requestedAt.toISOString()]
    );
  });
});

describe('Booking explicit retained deposit resolution', () => {
  const policyResolution = { mode: 'policy' as const };
  const returnAll = {
    mode: 'return-all' as const,
    reason: 'mutual-agreement' as const,
    evidenceReference: 'case:1234'
  };
  function retainedPolicy() {
    mocks.policy.mockReturnValue({
      ok: true,
      value: {
        refundBasisPoints: null,
        refundRule: { mode: 'retain-fixed-minor', amountMinor: 20 },
        policyHash: 'a'.repeat(64)
      }
    });
  }
  function withResolution(
    resolution = policyResolution as typeof policyResolution | typeof returnAll
  ) {
    const value = row();
    value.resolution = resolution;
    value.requestHash = hash({
      ...input,
      actorReference: actor.userId,
      bindingsHash: value.bindingsHash,
      quoteSnapshotHash: value.quoteSnapshotHash,
      scheduleSnapshotHash: value.scheduleSnapshotHash,
      resolution
    });
    return value;
  }
  it('normalizes strict bounded resolutions and rejects hybrid/accessor review data', () => {
    expect(
      normalize({ ...input, reviewedRetentionMinor: 0, resolution: returnAll })
    ).toEqual({ ...input, reviewedRetentionMinor: 0, resolution: returnAll });
    for (const invalid of [
      { ...input, reviewedRetentionMinor: 20, reviewedRefundBasisPoints: 0 },
      { ...input, reviewedRetentionMinor: -1 },
      { ...input, reviewedRetentionMinor: Number.MAX_SAFE_INTEGER + 1 },
      {
        ...input,
        resolution: { ...returnAll, evidenceReference: 'pii with spaces' }
      },
      { ...input, resolution: { ...returnAll, evidenceReference: 'abc' } },
      { ...input, resolution: { ...returnAll, reason: 'unknown' } },
      { ...input, resolution: { mode: 'policy', extra: 1 } },
      { ...input, resolution: { ...returnAll, [Symbol('extra')]: 1 } }
    ])
      expect(normalize(invalid)).toBeNull();
    const getter = vi.fn(() => 'case:1234');
    const resolution = Object.defineProperty(
      { ...returnAll },
      'evidenceReference',
      { enumerable: true, get: getter }
    );
    expect(normalizeBookingCancellationResolution(resolution)).toBeNull();
    expect(getter).not.toHaveBeenCalled();
  });
  it.each([
    {},
    { reviewedRefundBasisPoints: 0 },
    { reviewedRetentionMinor: 20 },
    { resolution: policyResolution },
    { resolution: policyResolution, reviewedRetentionMinor: 19 },
    { resolution: returnAll, reviewedRetentionMinor: 20 }
  ])(
    'rejects missing or changed explicit retention review before writes: %j',
    async (patch) => {
      retainedPolicy();
      const source = fakeDatabase();
      const service = createBookingCancellationService({
        database: source.database,
        collectionStop: { stopCollection: vi.fn() }
      });
      expect(
        await service.requestCancellation({ ...input, ...patch }, actor)
      ).toEqual({ ok: false, code: 'conflict' });
      expect(source.writes).toEqual([]);
    }
  );
  it.each([
    [policyResolution, 20],
    [returnAll, 0]
  ] as const)(
    'persists the exact accepted resolution %j with mandatory review',
    async (resolution, reviewedRetentionMinor) => {
      retainedPolicy();
      const source = fakeDatabase();
      const service = createBookingCancellationService({
        database: source.database,
        collectionStop: { stopCollection: vi.fn() }
      });
      expect(
        (
          await service.requestCancellation(
            { ...input, resolution, reviewedRetentionMinor },
            actor
          )
        ).ok
      ).toBe(true);
      expect(source.writes).toEqual(['request', 'audit']);
    }
  );
  it('rechecks review and resolution on replay, protecting the persisted fingerprint', async () => {
    retainedPolicy();
    const source = fakeDatabase([withResolution()]);
    const service = createBookingCancellationService({
      database: source.database,
      collectionStop: { stopCollection: vi.fn() }
    });
    expect(
      (
        await service.requestCancellation(
          {
            ...input,
            resolution: policyResolution,
            reviewedRetentionMinor: 20
          },
          actor
        )
      ).ok
    ).toBe(true);
    for (const patch of [
      {},
      { resolution: policyResolution, reviewedRetentionMinor: 19 },
      { resolution: returnAll, reviewedRetentionMinor: 0 }
    ])
      expect(
        await service.requestCancellation({ ...input, ...patch }, actor)
      ).toEqual({ ok: false, code: 'conflict' });
    const tampered = withResolution();
    tampered.resolution = returnAll;
    expect(() => stopRequest(tampered)).toThrow('fingerprint mismatch');
    expect(source.writes).toEqual([]);
  });
  it.each([
    [policyResolution, 20],
    [returnAll, 0]
  ] as const)(
    'derives exact worker rule and resolution-bound hash for %j',
    async (resolution, amountMinor) => {
      retainedPolicy();
      const persisted = withResolution(resolution);
      persisted.state = 'collection-stopped';
      persisted.lockVersion = 2;
      persisted.collectionStoppedAt = new Date(requestedAt.getTime() + 1000);
      persisted.updatedAt = persisted.collectionStoppedAt;
      const source = fakeDatabase([persisted]);
      const request = await cancellationFinancialRequest(
        source.database,
        persisted
      );
      expect(request).toEqual({
        cancellationId: persisted.id,
        bindings,
        correlationId: input.correlationId,
        refundRule: { mode: 'retain-fixed-minor', amountMinor },
        policyHash: bookingCancellationResolutionPolicyHash(
          'a'.repeat(64),
          resolution
        ),
        evaluatedAt: requestedAt.toISOString()
      });
      const proof = {
        ...request,
        proofVersion: 'payment-cancellation-completion-v2',
        collectionResolvedAt: persisted.collectionStoppedAt.toISOString(),
        completedAt: new Date(requestedAt.getTime() + 2000).toISOString(),
        settledMinor: 100,
        refundedMinor: 100 - amountMinor,
        policyRefundMinor: 100 - amountMinor,
        refundsHash: 'c'.repeat(64)
      };
      persisted.state = 'completed';
      persisted.lockVersion = 3;
      persisted.completedAt = new Date(proof.completedAt);
      persisted.updatedAt = persisted.completedAt;
      persisted.financialProof = proof;
      persisted.financialProofHash = hash(proof);
      expect(summary(persisted).cancellationComplete).toBe(true);
      persisted.financialProof = { ...proof, refundBasisPoints: 0 };
      expect(() => summary(persisted)).toThrow('lifecycle');
    }
  );
  it.each([
    [policyResolution, 25],
    [returnAll, 5]
  ] as const)(
    'keeps a failed price refund, which staff return, back from %j',
    async (resolution, amountMinor) => {
      retainedPolicy();
      mocks.evidence.mockResolvedValue({
        ...evidence,
        priceRefunds: { agreedMinor: 15, failedMinor: 5 }
      });
      const persisted = withResolution(resolution);
      persisted.state = 'collection-stopped';
      persisted.lockVersion = 2;
      persisted.collectionStoppedAt = new Date(requestedAt.getTime() + 1000);
      persisted.updatedAt = persisted.collectionStoppedAt;
      expect(
        await cancellationFinancialRequest(
          fakeDatabase([persisted]).database,
          persisted
        )
      ).toMatchObject({
        refundRule: { mode: 'retain-fixed-minor', amountMinor }
      });
    }
  );
  it('rejects new resolutions on legacy policies and domain-binds exception evidence', async () => {
    const source = fakeDatabase();
    const service = createBookingCancellationService({
      database: source.database,
      collectionStop: { stopCollection: vi.fn() }
    });
    expect(
      await service.requestCancellation(
        { ...input, resolution: returnAll, reviewedRetentionMinor: 0 },
        actor
      )
    ).toEqual({ ok: false, code: 'conflict' });
    const ordinary = bookingCancellationResolutionPolicyHash(
      'a'.repeat(64),
      policyResolution
    );
    const exception = bookingCancellationResolutionPolicyHash(
      'a'.repeat(64),
      returnAll
    );
    expect(ordinary).not.toBe(exception);
    expect(exception).not.toBe(
      bookingCancellationResolutionPolicyHash('a'.repeat(64), {
        ...returnAll,
        evidenceReference: 'case:5678'
      })
    );
  });
});
