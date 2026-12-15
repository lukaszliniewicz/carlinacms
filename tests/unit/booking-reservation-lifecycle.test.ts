import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createBookingAdminService } from '@carlinacms/module-booking/server/service';
import type { BookingReservationDetail } from '@carlinacms/module-booking/types';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import type {
  BookingAdminActor,
  BookingRepository
} from '@carlinacms/module-booking/server/contracts';

const reservation: BookingReservationDetail = Object.freeze({
  id: 'reservation-1',
  resourceId: 'resource-1',
  holdId: 'hold-1',
  quoteId: 'quote-1',
  quoteSnapshotHash: 'a'.repeat(64),
  arrival: '2026-09-23',
  departure: '2026-09-25',
  state: 'confirmed',
  confirmedAt: '2026-09-01T12:00:00.000Z',
  createdAt: '2026-09-01T12:00:00.000Z',
  version: 1,
  updatedAt: '2026-09-01T12:00:00.000Z'
});

const actor: BookingAdminActor = Object.freeze({
  userId: 'staff-1',
  ipAddress: '127.0.0.1',
  surface: 'admin'
});
const fixedNow = new Date('2026-09-23T12:00:00.000Z');

type TransitionCall = Parameters<BookingRepository['transitionReservation']>;

function makeService() {
  const calls: TransitionCall[] = [];
  const repository = {
    async transitionReservation(...args: TransitionCall) {
      calls.push(args);
      return {
        kind: 'ok' as const,
        value: reservation,
        created: false,
        replayed: false
      };
    }
  } as unknown as BookingRepository;
  return {
    calls,
    service: createBookingAdminService({
      database: {} as BookingDatabase,
      repository,
      clock: { now: () => fixedNow }
    })
  };
}

function fingerprint(
  operationId: string,
  value: Readonly<Record<string, string | number>>
) {
  const encoded = JSON.stringify(
    Object.fromEntries(
      Object.entries(value).sort(([left], [right]) => left.localeCompare(right))
    )
  );
  return createHash('sha256')
    .update(`carlinacms.booking.command.v1\0${operationId}\0${encoded}`, 'utf8')
    .digest('hex');
}

describe('Booking reservation stay lifecycle service', () => {
  it('validates the admin command and fingerprints reservation, version, and target', async () => {
    const { service, calls } = makeService();
    const input = { reservationId: 'reservation-1', expectedVersion: 1 };

    const first = await service.checkInReservation(
      input,
      'stay-request-a',
      actor
    );
    const samePayload = await service.checkInReservation(
      input,
      'stay-request-b',
      actor
    );
    const otherReservation = await service.checkInReservation(
      { reservationId: 'reservation-2', expectedVersion: 1 },
      'stay-request-c',
      actor
    );
    const otherVersion = await service.checkInReservation(
      { reservationId: 'reservation-1', expectedVersion: 2 },
      'stay-request-d',
      actor
    );
    const otherTarget = await service.completeReservation(
      input,
      'stay-request-e',
      actor
    );

    expect(
      [first, samePayload, otherReservation, otherVersion, otherTarget].every(
        (result) => result.ok
      )
    ).toBe(true);
    expect(calls.map(([id, version, target]) => [id, version, target])).toEqual(
      [
        ['reservation-1', 1, 'checked-in'],
        ['reservation-1', 1, 'checked-in'],
        ['reservation-2', 1, 'checked-in'],
        ['reservation-1', 2, 'checked-in'],
        ['reservation-1', 1, 'completed']
      ]
    );

    const hashes = calls.map(([, , , command]) => command.requestHash);
    expect(hashes).toEqual([
      fingerprint('booking.reservation.check-in', {
        reservationId: 'reservation-1',
        expectedVersion: 1,
        target: 'checked-in'
      }),
      fingerprint('booking.reservation.check-in', {
        reservationId: 'reservation-1',
        expectedVersion: 1,
        target: 'checked-in'
      }),
      fingerprint('booking.reservation.check-in', {
        reservationId: 'reservation-2',
        expectedVersion: 1,
        target: 'checked-in'
      }),
      fingerprint('booking.reservation.check-in', {
        reservationId: 'reservation-1',
        expectedVersion: 2,
        target: 'checked-in'
      }),
      fingerprint('booking.reservation.complete', {
        reservationId: 'reservation-1',
        expectedVersion: 1,
        target: 'completed'
      })
    ]);
    expect(hashes[0]).toBe(hashes[1]);
    expect(new Set(hashes).size).toBe(4);
    expect(calls.map(([, , , command]) => command.requestId)).toEqual([
      'stay-request-a',
      'stay-request-b',
      'stay-request-c',
      'stay-request-d',
      'stay-request-e'
    ]);
    expect(
      calls.every(
        ([, , , command]) => command.actor === actor && command.now === fixedNow
      )
    ).toBe(true);
  });

  it('rejects malformed input, forged timestamps, invalid actor data, and missing request IDs', async () => {
    const { service, calls } = makeService();
    const validInput = { reservationId: 'reservation-1', expectedVersion: 1 };
    const malformedInputs = [
      { reservationId: 'x'.repeat(37), expectedVersion: 1 },
      { reservationId: 'reservation-1', expectedVersion: 0 },
      {
        reservationId: 'reservation-1',
        expectedVersion: Number.MAX_SAFE_INTEGER + 1
      },
      { ...validInput, checkedInAt: '2026-09-23T12:00:00.000Z' }
    ];

    for (const input of malformedInputs) {
      const result = await service.checkInReservation(
        input,
        'stay-invalid-input',
        actor
      );
      expect(result).toMatchObject({
        ok: false,
        status: 400,
        code: 'invalid-input'
      });
    }

    const missingRequestId = await service.completeReservation(
      validInput,
      '',
      actor
    );
    expect(missingRequestId).toMatchObject({
      ok: false,
      status: 400,
      code: 'invalid-input'
    });
    const malformedActor = await service.checkInReservation(
      validInput,
      'stay-invalid-actor',
      {
        ...actor,
        userId: 'x'.repeat(37)
      }
    );
    expect(malformedActor).toMatchObject({
      ok: false,
      status: 400,
      code: 'invalid-input'
    });
    const nonAdminActor = await service.completeReservation(
      validInput,
      'stay-non-admin',
      {
        ...actor,
        surface: 'system'
      } as unknown as BookingAdminActor
    );
    expect(nonAdminActor).toMatchObject({
      ok: false,
      status: 403,
      code: 'forbidden'
    });
    expect(calls).toHaveLength(0);
  });
});
