import { eq, sql } from 'drizzle-orm';
import { bookingPaymentSchedules } from '@carlinacms/module-booking/server/db-schema';
import assert from 'node:assert/strict';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import type { PaymentsDatabase } from '@carlinacms/module-payments/server/database';
import { createBookingCancellationPreflight } from '@carlinacms/module-booking/server/cancellation-preflight';
import { createPaymentsCancellationInspectionProvider } from '@carlinacms/module-payments/server/cancellation-inspection';

/** Exercises the actual package boundary against the verifier's confirmed deposit fixture. */
export async function verifyBookingCancellationPreflight(options: {
  readonly bookingDatabase: BookingDatabase;
  readonly paymentsDatabase: PaymentsDatabase;
  readonly reservationId: string;
  readonly settledMinor: number;
}) {
  const payments = createPaymentsCancellationInspectionProvider({
    database: options.paymentsDatabase
  });
  const inspect = createBookingCancellationPreflight({
    database: options.bookingDatabase,
    payments
  });
  const input = {
    reservationId: options.reservationId,
    expectedVersion: 1,
    correlationId: 'runtime-cancellation-preflight'
  };
  const result = await inspect(input);
  assert.ok(
    result.ok,
    `joined cancellation preflight: ${JSON.stringify(result)}`
  );
  assert.equal(result.executionAvailable, false);
  assert.equal(
    result.payments.obligations.length,
    2,
    'deposit and still-unpaid balance are both inspected'
  );
  assert.equal(result.recordedSettledMinor, options.settledMinor);
  assert.equal(result.recordedRefundedMinor, 0);
  assert.equal(
    result.policy.policyRefundMinor,
    0,
    'immutable non-refundable policy'
  );
  assert.equal(result.indicatedAdditionalRefundMinor, 0);
  assert.equal(
    result.payments.obligations.filter((row) => row.state === 'open').length,
    1,
    'open balance is not cancelled by inspection'
  );
  assert.ok(
    result.payments.obligations.every((row) => row.unresolvedRefundCount === 0)
  );
  assert.deepEqual(await inspect({ ...input, expectedVersion: 2 }), {
    ok: false,
    code: 'unavailable'
  });
  const replay = await inspect(input);
  assert.ok(replay.ok);
  assert.deepEqual(
    replay.payments.obligations,
    result.payments.obligations,
    'preflight does not change Payments ledger versions or state'
  );
  assert.equal(
    replay.reservationVersion,
    1,
    'preflight leaves reservation confirmed at original version'
  );
  let calls = 0;
  const invalidProvider = createBookingCancellationPreflight({
    database: options.bookingDatabase,
    payments: {
      async inspectCancellation(request) {
        calls++;
        const response = await payments.inspectCancellation(request);
        if (!response.ok) return response;
        return {
          ...response,
          snapshot: {
            ...response.snapshot,
            obligations: response.snapshot.obligations.slice(1)
          }
        };
      }
    }
  });
  assert.deepEqual(
    await invalidProvider(input),
    { ok: false, code: 'unavailable' },
    'partial payment snapshot fails closed'
  );
  assert.equal(calls, 1);
  const wrongCorrelation = createBookingCancellationPreflight({
    database: options.bookingDatabase,
    payments: {
      async inspectCancellation(request) {
        return {
          ...(await payments.inspectCancellation(request)),
          correlationId: 'wrong-correlation'
        };
      }
    }
  });
  assert.deepEqual(await wrongCorrelation(input), {
    ok: false,
    code: 'unavailable'
  });
  const changingProvider = createBookingCancellationPreflight({
    database: options.bookingDatabase,
    payments: {
      async inspectCancellation(request) {
        const response = await payments.inspectCancellation(request);
        await options.bookingDatabase
          .update(bookingPaymentSchedules)
          .set({ lockVersion: sql`${bookingPaymentSchedules.lockVersion} + 1` })
          .where(eq(bookingPaymentSchedules.id, result.scheduleId));
        return response;
      }
    }
  });
  try {
    assert.deepEqual(
      await changingProvider(input),
      { ok: false, code: 'changed' },
      'concurrent Booking evidence change invalidates preflight'
    );
  } finally {
    await options.bookingDatabase
      .update(bookingPaymentSchedules)
      .set({ lockVersion: sql`${bookingPaymentSchedules.lockVersion} - 1` })
      .where(eq(bookingPaymentSchedules.id, result.scheduleId));
  }
  console.log(
    'Passed joined Booking cancellation preflight: closed schedule, full bindings, ledger/policy totals, stale version and malformed provider refusal; no execution.'
  );
}
