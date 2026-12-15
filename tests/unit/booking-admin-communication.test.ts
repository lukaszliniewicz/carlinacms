import { describe, expect, it, vi } from 'vitest';
import { loadAdminBookingCommunication } from '@carlinacms/module-booking/server/admin-communication';
import { loadAdminBookingReservations } from '@carlinacms/module-booking/server/admin-reservations';

function event(role = 'admin') {
  return {
    locals: { user: { id: 'staff', role }, session: { id: 'session' } },
    getClientAddress: () => '127.0.0.1',
    url: new URL('http://localhost/admin/booking/reservations'),
    setHeaders: vi.fn()
  };
}

describe('private Booking communication administration', () => {
  it('rejects non-administrators before reading', async () => {
    const registry = { invoke: vi.fn() };
    await expect(
      loadAdminBookingCommunication(event('editor') as never, registry as never)
    ).rejects.toBeDefined();
    expect(registry.invoke).not.toHaveBeenCalled();
  });
  it('uses the shared bounded operation without owning response headers', async () => {
    const request = event();
    const item = {
      dispatchId: 'id',
      reservationId: 'booking',
      topic: 'reservation-confirmation',
      state: 'uncertain',
      needsReview: true
    };
    const registry = {
      invoke: vi
        .fn()
        .mockResolvedValue({ ok: true, available: true, value: [item] })
    };
    const result = await loadAdminBookingCommunication(
      request as never,
      registry as never
    );
    expect(result).toEqual({ items: [item], unavailable: false });
    expect(registry.invoke).toHaveBeenCalledWith(
      'booking.communication.status.list',
      { limit: 25 },
      expect.objectContaining({ surface: 'admin' })
    );
    expect(request.setHeaders).not.toHaveBeenCalled();
  });
  it('composes with Reservations without setting a header twice', async () => {
    const request = event();
    const headers = new Map<string, string>();
    request.setHeaders.mockImplementation((values: Record<string, string>) => {
      for (const [name, value] of Object.entries(values)) {
        if (headers.has(name)) throw new Error(`Duplicate header: ${name}`);
        headers.set(name, value);
      }
    });
    const registry = {
      invoke: vi.fn(async (id: string) =>
        id === 'booking.reservation.list'
          ? { ok: true, data: [] }
          : { ok: true, available: true, value: [] }
      )
    };
    const result = await Promise.all([
      loadAdminBookingReservations(request as never, registry as never),
      loadAdminBookingCommunication(request as never, registry as never)
    ]);
    expect(result[0].error).toBeUndefined();
    expect(result[1]).toEqual({ items: [], unavailable: false });
    expect(request.setHeaders).toHaveBeenCalledTimes(1);
    expect(Object.fromEntries(headers)).toEqual({
      'cache-control': 'private, no-store',
      'x-robots-tag': 'noindex, nofollow'
    });
  });
  it('shows an unavailable result when the status read fails', async () => {
    const registry = {
      invoke: vi.fn().mockRejectedValue(new Error('private data'))
    };
    expect(
      await loadAdminBookingCommunication(event() as never, registry as never)
    ).toEqual({ items: [], unavailable: true });
  });
});
