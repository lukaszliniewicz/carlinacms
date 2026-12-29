import { describe, expect, it, vi } from 'vitest';
import {
  loadAdminBookingReservations,
  createAdminBookingReservationActions
} from '@carlinacms/module-booking/server/admin-reservations';

const row = {
  id: 'reservation-01',
  resourceId: 'resource-01',
  quoteId: 'quote-01',
  holdId: 'private-hold',
  quoteSnapshotHash: 'private-quote-hash',
  intakeId: 'private-intake',
  intakeSnapshotHash: 'private-intake-hash',
  arrival: '2026-10-03',
  departure: '2026-10-06',
  confirmedAt: '2026-09-23T08:00:00.000Z',
  createdAt: '2026-09-23T08:00:00.000Z',
  updatedAt: '2026-09-23T08:00:00.000Z',
  state: 'confirmed',
  version: 1
};
const quote = {
  id: row.quoteId,
  resourceId: row.resourceId,
  snapshotHash: row.quoteSnapshotHash,
  arrival: row.arrival,
  departure: row.departure,
  resourceLabel: 'A booked house',
  resourceTimezone: 'Europe/Warsaw',
  resourceCurrency: 'PLN',
  adults: 2,
  children: 1,
  pets: 0,
  accommodationTotalMinor: 120000,
  mandatoryFeesTotalMinor: 15000,
  discountTotalMinor: 5000,
  grandTotalMinor: 130000,
  status: 'expired',
  snapshot: { pricingPlan: { rules: ['private-rule'] } }
};
const waiting = {
  intakeId: 'intake-waiting',
  resourceLabel: 'House',
  arrival: '2026-11-01',
  departure: '2026-11-03'
};
const ok = (data: unknown) => ({
  ok: true,
  status: 200,
  data,
  replayed: false
});
function event(query = '') {
  return {
    locals: {
      user: { id: 'admin-1', role: 'admin' },
      session: { id: 'session-1' }
    },
    getClientAddress: () => '127.0.0.1',
    url: new URL(`http://localhost/admin/booking/reservations${query}`),
    setHeaders: vi.fn()
  };
}
function registry(rows: unknown[] = [row]) {
  const invoke = vi.fn(async (id: string) => {
    if (id === 'booking.reservation.list') return ok(rows);
    if (id === 'booking.reservation.awaiting.list') return ok([waiting]);
    if (id === 'booking.reservation.read') return ok(row);
    if (id === 'booking.quote.read') return ok(quote);
    if (id === 'booking.reservation.price.read')
      return { ok: false, status: 503, code: 'unavailable', message: '' };
    throw new Error('unexpected operation');
  });
  return { invoke };
}

describe('a booking that waits for its first payment', () => {
  const load = (
    reply: ReturnType<typeof ok>,
    query = '?intakeId=intake-waiting'
  ) => {
    const operations = registry();
    const { getMockImplementation } = operations.invoke;
    const other = getMockImplementation()!;
    operations.invoke.mockImplementation(async (id: string) =>
      id === 'booking.reservation.price.read' ? reply : other(id)
    );
    return loadAdminBookingReservations(
      event(query) as never,
      operations as never
    );
  };

  it('is listed, and opens with its price', async () => {
    const price = { reservationId: null, intakeId: waiting.intakeId };
    expect(await load(ok(price))).toMatchObject({
      awaiting: [waiting],
      selectedAwaiting: waiting,
      currentPrice: price
    });
  });

  it('opens its reservation once it has been paid', async () => {
    const page = await load(
      ok({ reservationId: row.id, intakeId: waiting.intakeId })
    );
    expect(page.selected?.id).toBe(row.id);
    expect(page.selectedAwaiting).toBeUndefined();
  });

  it('says when it was not paid in time or does not exist', async () => {
    const gone = '?intakeId=intake-late';
    expect(
      await load(ok({ reservationId: null, blockedBy: 'expired' }), gone)
    ).toMatchObject({ error: 'expired' });
    // Beyond the bookings the list holds, or paid for a moment ago.
    expect(await load(ok({ reservationId: null }), gone)).toMatchObject({
      error: 'unavailable'
    });
    expect(
      await load({ ok: false, status: 404, code: 'not-found' } as never, gone)
    ).toMatchObject({ error: 'not-found' });
    expect(
      await load(ok({}), `?intakeId=a&reservationId=${row.id}`)
    ).toMatchObject({ error: 'invalid' });
  });
});

describe('Booking staff reservation projection', () => {
  it('authorizes before querying and prevents caching', async () => {
    const request = event();
    const operations = registry();
    const data = await loadAdminBookingReservations(
      request as never,
      operations as never
    );
    expect(request.setHeaders).toHaveBeenCalledWith({
      'cache-control': 'private, no-store',
      'x-robots-tag': 'noindex, nofollow'
    });
    expect(operations.invoke.mock.calls.map(([id]) => id)).toEqual([
      'booking.reservation.list',
      'booking.reservation.awaiting.list',
      'booking.reservation.read',
      'booking.quote.read',
      'booking.reservation.price.read'
    ]);
    expect(data.selected).toEqual({
      id: row.id,
      arrival: row.arrival,
      departure: row.departure,
      confirmedAt: row.confirmedAt,
      state: 'confirmed',
      version: 1
    });
    expect(data.price?.total).toBe(130000);
    for (const forbidden of [
      'private-hold',
      'private-intake',
      'private-quote-hash',
      'private-rule',
      'resource-01',
      'quote-01',
      'lockVersion'
    ]) {
      expect(JSON.stringify(data)).not.toContain(forbidden);
    }
    // Offer expiry must not label an already confirmed reservation expired.
    expect(data.error).toBeUndefined();
  });
  it.each([undefined, 'editor', 'guest'])(
    'rejects non-admin %s before any operation',
    async (role) => {
      const request = event();
      request.locals = role
        ? { user: { id: 'other', role }, session: { id: 'session' } }
        : ({} as never);
      const operations = registry();
      await expect(
        loadAdminBookingReservations(request as never, operations as never)
      ).rejects.toBeDefined();
      expect(operations.invoke).not.toHaveBeenCalled();
    }
  );
  it('uses a lookahead row without dropping the last visible record from the next cursor', async () => {
    const rows = Array.from({ length: 26 }, (_, i) => ({
      ...row,
      id: `reservation-${i}`
    }));
    const operations = registry(rows);
    const data = await loadAdminBookingReservations(
      event() as never,
      operations as never
    );
    expect(data.items).toHaveLength(25);
    expect(data.next).toEqual({
      createdAt: row.createdAt,
      id: 'reservation-24'
    });
    expect(operations.invoke).toHaveBeenCalledWith(
      'booking.reservation.list',
      { limit: 26 },
      expect.anything()
    );
  });
  it('passes a validated cursor and preserves exact-reference selection independently of the page', async () => {
    const operations = registry();
    await loadAdminBookingReservations(
      event(
        '?reservationId=other-id&beforeAt=2026-09-23T08%3A00%3A00.000Z&beforeId=last-id'
      ) as never,
      operations as never
    );
    expect(operations.invoke).toHaveBeenCalledWith(
      'booking.reservation.list',
      { limit: 26, before: { createdAt: row.createdAt, id: 'last-id' } },
      expect.anything()
    );
    expect(operations.invoke).toHaveBeenCalledWith(
      'booking.reservation.read',
      { reservationId: 'other-id' },
      expect.anything()
    );
  });
  it.each([
    '?beforeId=x',
    '?beforeAt=no',
    '?beforeAt=no&beforeId=x',
    '?beforeAt=2026-01-01&beforeId=x',
    '?reservationId=a&reservationId=b',
    '?reservationId=%3Cscript%3E'
  ])('rejects malformed input %s without querying', async (query) => {
    const operations = registry();
    const data = await loadAdminBookingReservations(
      event(query) as never,
      operations as never
    );
    expect(data.error).toBe('invalid');
    expect(operations.invoke).not.toHaveBeenCalled();
  });
  it('keeps missing and unavailable states separate from an empty collection', async () => {
    const empty = await loadAdminBookingReservations(
      event() as never,
      registry([]) as never
    );
    expect(empty.error).toBeUndefined();
    expect(empty.selected).toBeUndefined();
    const missing = registry();
    missing.invoke.mockImplementation(async (id) =>
      id === 'booking.reservation.list'
        ? ok([row])
        : ({ ok: false, code: 'not-found' } as never)
    );
    const data = await loadAdminBookingReservations(
      event('?reservationId=missing') as never,
      missing as never
    );
    expect(data.error).toBe('not-found');
    expect(data.selected).toBeUndefined();
    const broken = {
      invoke: vi
        .fn()
        .mockRejectedValue(new Error('SQL password private-failure'))
    };
    const unavailable = await loadAdminBookingReservations(
      event() as never,
      broken as never
    );
    expect(unavailable.error).toBe('unavailable');
    expect(JSON.stringify(unavailable)).not.toContain('private-failure');
  });
  it('fails closed if the quote does not match the reservation evidence', async () => {
    const operations = registry();
    operations.invoke.mockImplementation(async (id) =>
      id === 'booking.reservation.list'
        ? ok([row])
        : id === 'booking.reservation.read'
          ? ok(row)
          : ok({ ...quote, snapshotHash: 'wrong' })
    );
    const data = await loadAdminBookingReservations(
      event() as never,
      operations as never
    );
    expect(data.price).toBeUndefined();
    expect(data.error).toBe('unavailable');
  });
  it.each([
    ['2026-10-02T12:00:00Z', false],
    ['2026-10-02T23:00:00Z', true],
    ['2026-10-05T23:00:00Z', false]
  ])(
    'offers check-in using the booked time zone at %s',
    async (now, expected) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(now as string));
      try {
        const data = await loadAdminBookingReservations(
          event() as never,
          registry() as never
        );
        expect(data.canCheckIn).toBe(expected);
      } finally {
        vi.useRealTimers();
      }
    }
  );
  it('carries no interface text or content locale in the projection', async () => {
    const data = await loadAdminBookingReservations(
      event() as never,
      registry([]) as never
    );
    expect('messages' in data).toBe(false);
    expect('locale' in data).toBe(false);
    expect(data.error).toBeUndefined();
  });
});

const requestId = '0a37f58e-433e-4f94-933c-712088449a94';
function actionEvent(
  overrides: Record<string, string> = {},
  origin = 'http://localhost'
) {
  const values = new URLSearchParams({
    reservationId: row.id,
    expectedVersion: '1',
    requestId,
    confirmation: 'checkIn',
    ...overrides
  });
  return {
    ...event(),
    request: new Request(
      'http://localhost/admin/booking/reservations?/checkIn',
      {
        method: 'POST',
        headers: { origin },
        body: values
      }
    )
  };
}
describe('Booking native stay actions', () => {
  it('authorizes before reading a body or invoking an operation', async () => {
    const request = actionEvent();
    request.locals = {} as never;
    const ops = registry();
    await expect(
      createAdminBookingReservationActions(ops as never).checkIn(
        request as never
      )
    ).rejects.toBeDefined();
    expect(ops.invoke).not.toHaveBeenCalled();
  });
  it.each(['https://other.example', 'null', ''])(
    'rejects a non-site origin %s',
    async (origin) => {
      const ops = registry();
      const result = await createAdminBookingReservationActions(
        ops as never
      ).checkIn(actionEvent({}, origin) as never);
      expect(result.status).toBe(403);
      expect(ops.invoke).not.toHaveBeenCalled();
    }
  );
  it.each<Record<string, string>>([
    { confirmation: '' },
    { expectedVersion: '1e2' },
    { expectedVersion: '0' },
    { requestId: 'bad' },
    { reservationId: '<script>' }
  ])('rejects invalid action fields %j', async (overrides) => {
    const ops = registry();
    const result = await createAdminBookingReservationActions(
      ops as never
    ).checkIn(actionEvent(overrides) as never);
    expect(result.status).toBe(400);
    expect(ops.invoke).not.toHaveBeenCalled();
  });
  it('requires the correct human attestation and dispatches the selected operation', async () => {
    const ops = { invoke: vi.fn().mockResolvedValue(ok(row)) };
    await expect(
      createAdminBookingReservationActions(ops as never).checkIn(
        actionEvent() as never
      )
    ).rejects.toMatchObject({
      status: 303,
      location: expect.stringContaining('reservationId=reservation-01')
    });
    expect(ops.invoke).toHaveBeenCalledWith(
      'booking.reservation.check-in',
      { reservationId: row.id, lockVersion: 1, requestId },
      expect.anything()
    );
    ops.invoke.mockClear();
    await expect(
      createAdminBookingReservationActions(ops as never).complete(
        actionEvent({ confirmation: 'complete', expectedVersion: '2' }) as never
      )
    ).rejects.toMatchObject({ status: 303 });
    expect(ops.invoke).toHaveBeenCalledWith(
      'booking.reservation.complete',
      { reservationId: row.id, lockVersion: 2, requestId },
      expect.anything()
    );
  });
  it('preserves the exact command identity after an uncertain result and redacts exceptions', async () => {
    const ops = {
      invoke: vi.fn().mockRejectedValue(new Error('secret SQL failure'))
    };
    const result = await createAdminBookingReservationActions(
      ops as never
    ).checkIn(actionEvent() as never);
    expect(result.status).toBe(503);
    expect(result.data.retry).toEqual({
      action: 'checkIn',
      reservationId: row.id,
      expectedVersion: 1,
      requestId
    });
    expect(JSON.stringify(result)).not.toContain('secret');
  });
  it('reports a stale edit without reusing the failed command for a changed payload', async () => {
    const ops = {
      invoke: vi
        .fn()
        .mockResolvedValue({ ok: false, status: 409, code: 'conflict' })
    };
    const result = await createAdminBookingReservationActions(
      ops as never
    ).checkIn(actionEvent() as never);
    expect(result.status).toBe(409);
    expect(result.data).toEqual({ error: 'conflict' });
  });
});
