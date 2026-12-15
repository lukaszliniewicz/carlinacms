import { describe, expect, it } from 'vitest';
import { createBookingOperationRegistrations } from '@carlinacms/module-booking/server/operations';
import { createBookingAdminService } from '@carlinacms/module-booking/server/service';
import type { BookingRepository } from '@carlinacms/module-booking/server/contracts';
import { operationContextFromEditor } from '@carlinacms/sveltekit/server/operations';

const replaceInput = {
  policyId: 'policy-1',
  label: 'Direct booking',
  deposit: {
    mode: 'basis-points',
    basisPoints: 3000,
    dueWithinHours: 24
  },
  balanceDue: { mode: 'days-before-arrival', daysBeforeArrival: 7 },
  cancellation: {
    mode: 'tiered',
    refundBasis: 'amount-paid',
    tiers: [
      { minimumDaysBeforeArrival: 30, refundBasisPoints: 10000 },
      { minimumDaysBeforeArrival: 0, refundBasisPoints: 0 }
    ]
  },
  lockVersion: 4
};

function fixture() {
  const calls: Array<
    Parameters<BookingRepository['replaceReservationPolicy']>
  > = [];
  const repository = {
    async replaceReservationPolicy(
      ...args: Parameters<BookingRepository['replaceReservationPolicy']>
    ) {
      calls.push(args);
      return { kind: 'conflict' } as const;
    }
  } as unknown as BookingRepository;
  const service = createBookingAdminService({
    database: {} as never,
    repository,
    clock: { now: () => new Date('2026-08-25T12:00:00.000Z') }
  });
  const registration = createBookingOperationRegistrations(service).find(
    ({ id }) => id === 'booking.reservation-policy.replace'
  );
  if (!registration)
    throw new Error('Reservation policy replacement is not registered.');
  const context = operationContextFromEditor(
    { user: { id: 'admin-1' }, isAdmin: true },
    '127.0.0.1'
  );

  return { calls, context, registration };
}

describe('booking reservation policy replacement operation input', () => {
  it('separates requestId from domain input and preserves audit and lock data', async () => {
    const { calls, context, registration } = fixture();

    const result = await registration.handler(
      { ...replaceInput, requestId: 'policy-replace-1' },
      context
    );

    expect(result).toMatchObject({ ok: false, status: 409, code: 'conflict' });
    expect(calls).toHaveLength(1);
    const [policyId, input, expectedVersion, command] = calls[0]!;
    expect(policyId).toBe('policy-1');
    expect(input).toEqual({
      label: 'Direct booking',
      deposit: {
        mode: 'basis-points',
        basisPoints: 3000,
        dueWithinHours: 24
      },
      balanceDue: { mode: 'days-before-arrival', daysBeforeArrival: 7 },
      cancellation: {
        mode: 'tiered',
        refundBasis: 'amount-paid',
        tiers: [
          { minimumDaysBeforeArrival: 30, refundBasisPoints: 10000 },
          { minimumDaysBeforeArrival: 0, refundBasisPoints: 0 }
        ]
      }
    });
    expect(expectedVersion).toBe(4);
    expect(command).toMatchObject({
      operationId: 'booking.reservation-policy.replace',
      requestId: 'policy-replace-1',
      actor: {
        userId: 'admin-1',
        ipAddress: '127.0.0.1',
        surface: 'admin'
      }
    });
  });

  it('continues rejecting unexpected reservation policy domain fields', async () => {
    const { calls, context, registration } = fixture();

    const result = await registration.handler(
      {
        ...replaceInput,
        requestId: 'policy-replace-2',
        unexpectedField: 'must be rejected'
      },
      context
    );

    expect(result).toMatchObject({
      ok: false,
      status: 400,
      code: 'invalid-input'
    });
    expect(calls).toHaveLength(0);
  });
});
