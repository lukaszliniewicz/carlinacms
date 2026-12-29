import { describe, expect, it, vi } from 'vitest';
import { createAdminBookingRefundActions } from '@carlinacms/module-booking/server/admin-refund-settlement';

const reservationId = '00000000-0000-4000-8000-000000000001';
const refundId = '00000000-0000-4000-8000-000000000002';
const requestId = '00000000-0000-4000-8000-000000000003';

function event(
  fields: Record<string, string> = {},
  { origin = 'http://localhost', duplicate = false } = {}
) {
  const body = new FormData();
  for (const [key, value] of Object.entries({
    reservationId,
    refundId,
    requestId,
    ...fields
  }))
    body.set(key, value);
  if (duplicate) body.append('refundId', refundId);
  return {
    locals: {
      user: { id: 'admin-1', role: 'admin' },
      session: { id: 'session-1' }
    },
    getClientAddress: () => '127.0.0.1',
    url: new URL('http://localhost/admin/booking/reservations'),
    request: new Request('http://localhost/admin/booking/reservations', {
      method: 'POST',
      headers: { origin },
      body
    })
  } as never;
}

function actions(answer: unknown) {
  const invoke = vi.fn(async () => answer);
  return {
    invoke,
    ...createAdminBookingRefundActions({ invoke } as never)
  };
}
const answer = (state: string) => ({
  ok: true,
  status: 200,
  replayed: false,
  data: {
    reservationId,
    refundId,
    state,
    amountMinor: 12_500,
    currency: 'PLN',
    unsentMinor: 0
  }
});

describe('staff refund forms', () => {
  it('looks a refund up and keeps the request for the attestation', async () => {
    const { checkRefund, invoke } = actions(answer('absent'));
    expect(await checkRefund(event())).toEqual({
      refundSettlement: {
        reservationId,
        refundId,
        requestId,
        result: answer('absent').data
      }
    });
    expect(invoke).toHaveBeenCalledExactlyOnceWith(
      'booking.reservation.refund.check',
      { reservationId, refundId, requestId },
      expect.anything()
    );
  });

  it('marks a refund as failed only with the confirmation', async () => {
    const { settleRefund, invoke } = actions(answer('settled'));
    for (const fields of [{}, { confirmation: 'yes' }] as Record<
      string,
      string
    >[])
      expect(await settleRefund(event(fields))).toMatchObject({
        status: 400,
        data: { error: 'invalid-action' }
      });
    expect(invoke).not.toHaveBeenCalled();
    expect(await settleRefund(event({ confirmation: 'absent' }))).toMatchObject(
      { refundSettlement: { result: { state: 'settled' } } }
    );
    expect(invoke).toHaveBeenCalledExactlyOnceWith(
      'booking.reservation.refund.settle',
      { reservationId, refundId, requestId },
      expect.anything()
    );
  });

  it('refuses other sites and malformed forms', async () => {
    const { checkRefund, invoke } = actions(answer('absent'));
    expect(
      await checkRefund(event({}, { origin: 'https://elsewhere.test' }))
    ).toMatchObject({ status: 403, data: { error: 'forbidden' } });
    for (const input of [
      event({ refundId: 'one' }),
      event({}, { duplicate: true })
    ])
      expect(await checkRefund(input)).toMatchObject({ status: 400 });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('says why nothing changed', async () => {
    const refused = (status: number, reason?: string) => ({
      ok: false,
      status,
      code: 'conflict',
      message: 'Refused.',
      ...(reason ? { reason } : {})
    });
    for (const [result, status, error] of [
      [refused(409, 'too-early'), 409, 'too-early'],
      [refused(409, 'already-settled'), 409, 'already-settled'],
      [refused(404), 404, 'refused'],
      [refused(503), 503, 'unavailable'],
      [refused(503, 'interrupted'), 503, 'interrupted']
    ] as const)
      expect(await actions(result).checkRefund(event())).toMatchObject({
        status,
        data: { refundSettlement: { reservationId, refundId, error } }
      });
    const broken = createAdminBookingRefundActions({
      invoke: vi.fn().mockRejectedValue(new Error('private detail'))
    } as never);
    expect(await broken.checkRefund(event())).toMatchObject({
      status: 503,
      data: { refundSettlement: { error: 'unavailable' } }
    });
  });
});
