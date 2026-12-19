import { describe, expect, it } from 'vitest';

import { createBookingPaymentRepository } from '../../packages/modules/booking/src/server/payment-repository';
import { issueBookingPublicReservationResumeCarrier } from '@carlinacms/module-booking/server/public-reservation-resume';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';

/**
 * Pins the Booking payment repository's own clock read: it accepts a string
 * value through its lenient parser (an ISO suffix is already complete) and
 * throws its own message for anything unparseable. The transaction stops at
 * the next locked read, so the test observes only the clock's outcome.
 */

const flowId = '11111111-1111-4111-8111-111111111111';
const resourceId = '22222222-2222-4222-8222-222222222222';
const quoteId = '33333333-3333-4333-8333-333333333333';
const holdId = '44444444-4444-4444-8444-444444444444';
const intakeId = '55555555-5555-4555-8555-555555555555';
const dealtAt = new Date('2026-08-28T12:00:00.123Z');

const carrier = issueBookingPublicReservationResumeCarrier({
  flowId,
  resourceId,
  quoteId,
  quoteSnapshotHash: 'a'.repeat(64),
  holdId,
  intakeId,
  correlationId: 'public-payment-correlation',
  locale: 'en',
  lockVersion: 1
});

const request = {
  carrier,
  detailsCorrelationId: 'details-correlation-1',
  partyId: 'party-1',
  partyVersion: 1,
  legalReceipts: [{ documentCode: 'privacy-notice', locale: 'en' }]
};

function databaseReturning(now: unknown) {
  const rows = [[{ resourceId }], [{ id: resourceId }], [], [], [], [], [], []];
  const tx = {
    select() {
      const chain: Record<string, unknown> = {};
      for (const method of ['from', 'where', 'limit', 'for', 'orderBy']) {
        chain[method] = () => chain;
      }
      chain.then = (
        resolve: (value: unknown[]) => unknown,
        reject?: (reason: unknown) => unknown
      ) => Promise.resolve(rows.shift() ?? []).then(resolve, reject);
      return chain;
    },
    execute: async () => [[{ now }], []]
  };
  return {
    transaction: async (work: (value: typeof tx) => unknown) => work(tx)
  } as unknown as BookingDatabase;
}

function prepare(now: unknown) {
  return createBookingPaymentRepository(databaseReturning(now), {
    nextId: () => flowId
  }).preparePublicPaymentDetails(request as never);
}

describe('Booking payment database clock', () => {
  it('accepts a space-separated DATETIME and a complete ISO string', async () => {
    await expect(prepare('2026-08-28 12:00:00.123456')).resolves.toMatchObject({
      kind: 'not-found'
    });
    await expect(prepare('2026-08-28T12:00:00.123Z')).resolves.toMatchObject({
      kind: 'not-found'
    });
    await expect(prepare(dealtAt)).resolves.toMatchObject({
      kind: 'not-found'
    });
  });

  it('throws its own message for an unparseable value', async () => {
    for (const value of ['not a timestamp', null, undefined]) {
      await expect(prepare(value)).rejects.toThrow(
        'Booking payment database time is invalid.'
      );
    }
  });
});
