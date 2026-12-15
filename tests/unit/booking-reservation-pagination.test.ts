import { describe, expect, it, vi } from 'vitest';
import { createBookingAdminService } from '@carlinacms/module-booking/server/service';
import type {
  BookingNormalizedReservationCursor,
  BookingRepository
} from '@carlinacms/module-booking/server/contracts';

const actor = {
  userId: 'staff-1',
  ipAddress: '127.0.0.1',
  surface: 'admin' as const
};

function serviceWithReservationList() {
  const listReservations = vi.fn(
    async (
      _resourceId: string | undefined,
      _limit: number,
      _before?: BookingNormalizedReservationCursor
    ) => ({ kind: 'ok' as const, value: [] as const })
  );
  const service = createBookingAdminService({
    database: {} as never,
    repository: { listReservations } as unknown as BookingRepository
  });
  return { listReservations, service };
}

describe('booking reservation list pagination', () => {
  it('preserves the default limit and forwards a normalized exclusive cursor', async () => {
    const { listReservations, service } = serviceWithReservationList();

    await expect(
      service.listReservations({ resourceId: 'resource-1' }, actor)
    ).resolves.toMatchObject({ ok: true, status: 200, data: [] });
    expect(listReservations).toHaveBeenLastCalledWith(
      'resource-1',
      100,
      undefined
    );

    const createdAt = '2026-08-26T10:20:30.123Z';
    await expect(
      service.listReservations(
        {
          resourceId: 'resource-1',
          limit: 25,
          before: { createdAt, id: 'reservation-123' }
        },
        actor
      )
    ).resolves.toMatchObject({ ok: true, status: 200, data: [] });
    expect(listReservations).toHaveBeenLastCalledWith('resource-1', 25, {
      createdAt: new Date(createdAt),
      id: 'reservation-123'
    });
  });

  it('rejects malformed cursors before reaching the repository', async () => {
    const { listReservations, service } = serviceWithReservationList();
    const valid = {
      createdAt: '2026-08-26T10:20:30.123Z',
      id: 'reservation-123'
    };
    const invalid: readonly unknown[] = [
      null,
      [],
      {},
      { createdAt: valid.createdAt },
      { id: valid.id },
      { ...valid, extra: true },
      { ...valid, [Symbol('extra')]: true },
      new (class Cursor {
        createdAt = valid.createdAt;
        id = valid.id;
      })(),
      { ...valid, id: '' },
      { ...valid, id: 'x'.repeat(37) },
      { ...valid, createdAt: '2026-08-26T10:20:30.123+00:00' },
      { ...valid, createdAt: '2026-08-26T10:20:30.12Z' },
      { ...valid, createdAt: '2026-02-30T10:20:30.123Z' },
      { ...valid, createdAt: 'not-a-date' }
    ];

    for (const before of invalid) {
      await expect(
        service.listReservations({ before }, actor)
      ).resolves.toMatchObject({
        ok: false,
        status: 400,
        code: 'invalid-input'
      });
    }

    expect(listReservations).not.toHaveBeenCalled();
  });
});
