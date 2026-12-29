import { describe, expect, it, vi } from 'vitest';
import type { BookingDatabase } from '../../packages/modules/booking/src/server/database';
import { bookingCancellationRequests } from '../../packages/modules/booking/src/server/db-schema';
import {
  auditEvents,
  durableOutboxJobs
} from '@carlinacms/sveltekit/server/db/schema/core';
import { normalizePaymentCancellationCompletionProof } from '@carlinacms/domain-contracts';
import {
  hash,
  type RequestRow
} from '../../packages/modules/booking/src/server/cancellation-request-model';
import { createBookingCancellationStatusReader } from '../../packages/modules/booking/src/server/cancellation-status';

const id = '11111111-1111-4111-8111-111111111111';
const reservationId = '22222222-2222-4222-8222-222222222222';
const scheduleId = '33333333-3333-4333-8333-333333333333';
const requestId = '44444444-4444-4444-8444-444444444444';
const now = new Date('2026-09-28T10:00:00.000Z');
const bindings = [
  {
    obligationId: '55555555-5555-4555-8555-555555555555',
    ownerReference: 'booking-test',
    amountMinor: 100,
    currency: 'EUR'
  }
];

function requestRow(overrides: Partial<RequestRow> = {}): RequestRow {
  const fields = {
    reservationId,
    expectedVersion: 1,
    requestId,
    correlationId: 'booking:test',
    actorReference: 'admin',
    bindingsHash: hash(bindings),
    quoteSnapshotHash: 'a'.repeat(64),
    scheduleSnapshotHash: 'b'.repeat(64)
  };
  return {
    id,
    reservationId,
    scheduleId,
    reservationVersion: 1,
    quoteSnapshotHash: fields.quoteSnapshotHash,
    scheduleSnapshotHash: fields.scheduleSnapshotHash,
    bindings,
    bindingsHash: fields.bindingsHash,
    requestId,
    requestHash: hash(fields),
    actorReference: 'admin',
    correlationId: 'booking:test',
    state: 'requested',
    lockVersion: 1,
    requestedAt: now,
    updatedAt: now,
    collectionStoppedAt: null,
    completedAt: null,
    financialProof: null,
    financialProofHash: null,
    resolution: null,
    ...overrides
  };
}

function database(
  rows: RequestRow[],
  jobs: unknown[],
  failedRefunds: unknown[] = []
) {
  const selected: unknown[] = [];
  const db = {
    select: vi.fn(() => ({
      from: (table: unknown) => {
        selected.push(table);
        if (table === auditEvents) return { where: async () => failedRefunds };
        return {
          leftJoin: (joined: unknown) => {
            selected.push(joined);
            return {
              where: () => ({
                limit: async () =>
                  rows
                    .flatMap((request) =>
                      jobs.length
                        ? jobs.map((job) => ({ request, job }))
                        : [{ request, job: null }]
                    )
                    .slice(0, 2)
              })
            };
          }
        };
      }
    }))
  };
  return {
    database: db as unknown as BookingDatabase,
    selected
  };
}

const job = (overrides: Record<string, unknown> = {}) => ({
  status: 'queued',
  attempts: 0,
  payload: { cancellationId: id },
  payloadRedactedAt: null,
  retentionExpiresAt: new Date('2099-01-01T00:00:00.000Z'),
  deadLetteredAt: null,
  completedAt: null,
  availableAt: now,
  updatedAt: now,
  ...overrides
});

const failure = (refundId: string) => ({
  action: 'booking.reservation.cancellation.refund-failed',
  payload: { refundId, amountMinor: 80, currency: 'EUR' }
});
const found = (refundId: string) => ({
  ...failure(refundId),
  action: 'booking.reservation.cancellation.refund-found'
});

describe('Booking cancellation status projection', () => {
  it('rejects invalid IDs and duplicate or corrupt request rows', async () => {
    const source = database([requestRow()], [job()]);
    const read = createBookingCancellationStatusReader(source);
    expect(await read('bad')).toEqual({ ok: false, code: 'invalid-input' });
    expect(source.selected).toHaveLength(0);
    expect(
      await createBookingCancellationStatusReader(
        database(
          [
            requestRow(),
            requestRow({ id: '66666666-6666-4666-8666-666666666666' })
          ],
          []
        )
      )(reservationId)
    ).toEqual({ ok: false, code: 'unavailable' });
    expect(
      await createBookingCancellationStatusReader(
        database([requestRow({ requestHash: 'bad' })], [])
      )(reservationId)
    ).toEqual({ ok: false, code: 'unavailable' });
  });

  it('returns only the safe summary and delivery state', async () => {
    for (const [outbox, expected] of [
      [job(), 'queued'],
      [job({ attempts: 2 }), 'retrying'],
      [job({ status: 'processing', attempts: 1 }), 'processing'],
      [job({ status: 'dead' }), 'attention'],
      [job({ status: 'completed' }), 'attention'],
      [job({ payloadRedactedAt: now }), 'attention'],
      [job({ retentionExpiresAt: new Date('2000-01-01') }), 'attention']
    ] as const) {
      const source = database([requestRow()], [outbox]);
      const result =
        await createBookingCancellationStatusReader(source)(reservationId);
      expect(result.ok).toBe(true);
      if (!result.ok || !result.value) throw new Error('Missing status');
      expect(result.value.delivery).toBe(expected);
      expect(Object.keys(result.value.request).sort()).toEqual(
        [
          'cancellationComplete',
          'collectionStoppedAt',
          'completedAt',
          'id',
          'requestedAt',
          'reservationId',
          'state',
          'version'
        ].sort()
      );
      expect(source.selected).toEqual([
        bookingCancellationRequests,
        durableOutboxJobs,
        auditEvents
      ]);
    }
  });

  it('tells a wait for the bank from an unstarted, retried or requeued job', async () => {
    const stopped = requestRow({
      state: 'collection-stopped',
      lockVersion: 2,
      collectionStoppedAt: now
    });
    const later = new Date(now.getTime() + 30_000);
    for (const [request, outbox, expected] of [
      [stopped, job({ availableAt: later }), 'refund-pending'],
      [stopped, job(), 'queued'],
      [stopped, job({ availableAt: later, attempts: 1 }), 'retrying'],
      [requestRow(), job({ availableAt: later }), 'queued']
    ] as const) {
      const result = await createBookingCancellationStatusReader(
        database([request], [outbox])
      )(reservationId);
      expect(result.ok && result.value?.delivery).toBe(expected);
    }
  });

  it('reports a refund that did not arrive beside the job state', async () => {
    for (const [outbox, delivery] of [
      [job({ attempts: 1 }), 'retrying'],
      [job({ status: 'dead' }), 'attention']
    ] as const) {
      const result = await createBookingCancellationStatusReader(
        database([requestRow()], [outbox], [failure('one'), failure('two')])
      )(reservationId);
      expect(result.ok && result.value).toMatchObject({
        delivery,
        failedRefund: { amountMinor: 160, currency: 'EUR' }
      });
    }
  });

  it('drops a failed refund once the provider turned out to have it', async () => {
    const read = async (events: unknown[]) => {
      const result = await createBookingCancellationStatusReader(
        database([requestRow()], [job()], events)
      )(reservationId);
      return result.ok ? result.value : null;
    };
    expect(await read([failure('one'), found('one')])).not.toHaveProperty(
      'failedRefund'
    );
    // The bank can still refuse the refund that was found.
    expect(
      await read([failure('one'), found('one'), failure('one')])
    ).toMatchObject({ failedRefund: { amountMinor: 80 } });
  });

  it('reports missing or duplicate jobs as attention and completed requests without a job', async () => {
    const read = createBookingCancellationStatusReader(
      database([requestRow()], [])
    );
    const missingResult = await read(reservationId);
    expect(missingResult.ok && missingResult.value?.delivery).toBe('attention');
    const duplicate = createBookingCancellationStatusReader(
      database([requestRow()], [job(), job()])
    );
    const duplicateResult = await duplicate(reservationId);
    expect(duplicateResult.ok && duplicateResult.value?.delivery).toBe(
      'attention'
    );
    const proofRequest = {
      cancellationId: id,
      bindings,
      correlationId: 'booking:test',
      refundBasisPoints: 8000,
      policyHash: 'c'.repeat(64),
      evaluatedAt: now.toISOString()
    };
    const proof = normalizePaymentCancellationCompletionProof(
      {
        ...proofRequest,
        proofVersion: 'payment-cancellation-completion-v1',
        collectionResolvedAt: now.toISOString(),
        completedAt: now.toISOString(),
        settledMinor: 100,
        refundedMinor: 80,
        policyRefundMinor: 80,
        refundsHash: 'd'.repeat(64)
      },
      proofRequest
    );
    if (!proof) throw new Error('Invalid test completion proof');
    const completed = requestRow({
      state: 'completed',
      lockVersion: 3,
      collectionStoppedAt: now,
      completedAt: now,
      updatedAt: now,
      financialProof: proof,
      financialProofHash: hash(proof)
    });
    const completedSource = database([completed], []);
    const completedResult = await createBookingCancellationStatusReader({
      database: completedSource.database
    })(reservationId);
    expect(completedResult.ok && completedResult.value?.delivery).toBe(
      'completed'
    );
    expect(completedSource.selected).toEqual([
      bookingCancellationRequests,
      durableOutboxJobs,
      auditEvents
    ]);
    const returned = await createBookingCancellationStatusReader(
      database([completed], [], [failure('one')])
    )(reservationId);
    expect(returned.ok && returned.value).toMatchObject({
      request: { state: 'completed' },
      delivery: 'refund-failed'
    });
    expect(
      await createBookingCancellationStatusReader({
        database: database([{ ...completed, financialProofHash: 'bad' }], [])
          .database
      })(reservationId)
    ).toEqual({ ok: false, code: 'unavailable' });
  });
});
