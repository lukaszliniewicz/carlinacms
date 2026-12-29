import { describe, expect, it, vi } from 'vitest';
import { createAdminBookingPriceActions } from '@carlinacms/module-booking/server/admin-price-adjustments';

const reservationId = '00000000-0000-4000-8000-000000000001';
const requestId = '00000000-0000-4000-8000-000000000002';

function event(
  fields: Record<string, string>,
  { origin = 'http://localhost', role = 'admin' } = {}
) {
  const body = new FormData();
  for (const [key, value] of Object.entries({ reservationId, ...fields }))
    body.set(key, value);
  return {
    locals: { user: { id: 'admin-1', role }, session: { id: 'session-1' } },
    getClientAddress: () => '127.0.0.1',
    url: new URL('http://localhost/admin/booking/reservations'),
    request: new Request('http://localhost/admin/booking/reservations', {
      method: 'POST',
      headers: { origin },
      body
    })
  } as never;
}

const preview = {
  reservationId,
  currency: 'PLN',
  previousTotalMinor: 50_000,
  deltaMinor: -5_000,
  totalMinor: 45_000,
  adults: 2,
  children: 0,
  pets: 0,
  payments: {
    balanceChangeMinor: -5_000,
    outstandingMinor: 25_000,
    refundMinor: 0
  }
};
const ok = (data: unknown) => ({
  ok: true,
  status: 200,
  data,
  replayed: false
});
const discount = {
  kind: 'discount',
  currency: 'PLN',
  amount: '12,5',
  unit: 'percent',
  reason: ' Loyal guest '
};
const confirmed = {
  change: JSON.stringify({ kind: 'discount', basisPoints: 1_250 }),
  reason: 'Loyal guest',
  reviewedTotalMinor: '45000',
  reviewedRefundMinor: '0',
  requestId,
  confirmation: 'adjust'
};

describe('staff price forms', () => {
  it.each([
    [discount, { kind: 'discount', basisPoints: 1_250 }],
    [
      { ...discount, unit: 'amount', amount: '1 050,40' },
      { kind: 'discount', amountMinor: 105_040 }
    ],
    [
      { ...discount, kind: 'charge', amount: '40' },
      { kind: 'charge', amountMinor: 4_000 }
    ],
    [
      { ...discount, kind: 'guests', adults: '3', children: '1', pets: '0' },
      { kind: 'guests', adults: 3, children: 1, pets: 0 }
    ],
    [
      {
        ...discount,
        kind: 'guests',
        adults: '3',
        children: '0',
        pets: '0',
        priceChange: '-10'
      },
      {
        kind: 'guests',
        adults: 3,
        children: 0,
        pets: 0,
        priceChangeMinor: -1_000
      }
    ]
  ])('previews what was typed: %j', async (fields, change) => {
    const invoke = vi.fn().mockResolvedValue(ok(preview));
    const result = await createAdminBookingPriceActions({
      invoke
    } as never).previewPrice(event(fields as Record<string, string>));
    expect(invoke).toHaveBeenCalledExactlyOnceWith(
      'booking.reservation.price.preview',
      { reservationId, change },
      expect.anything()
    );
    expect(result).toMatchObject({
      pricePreview: { change, reason: 'Loyal guest', result: preview }
    });
  });

  it('keeps what was typed when it cannot be used', async () => {
    const invoke = vi.fn();
    const actions = createAdminBookingPriceActions({ invoke } as never);
    for (const fields of [
      { ...discount, amount: 'ten' },
      { ...discount, amount: '101' },
      { ...discount, reason: ' ' },
      { ...discount, currency: 'zloty' },
      { ...discount, kind: 'guests', adults: '', children: '0', pets: '0' }
    ])
      expect(await actions.previewPrice(event(fields))).toMatchObject({
        status: 400,
        data: {
          priceDraft: {
            error: 'invalid',
            values: { amount: fields.amount, reason: fields.reason }
          }
        }
      });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('says why the price cannot change', async () => {
    const invoke = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      code: 'conflict',
      reason: 'below-zero',
      message: 'The reduction is larger than the price.'
    });
    expect(
      await createAdminBookingPriceActions({ invoke } as never).previewPrice(
        event(discount)
      )
    ).toMatchObject({
      status: 409,
      data: { priceDraft: { kind: 'discount', error: 'below-zero' } }
    });
  });

  it('makes exactly the reviewed change and returns to the reservation', async () => {
    const invoke = vi.fn().mockResolvedValue(ok({}));
    await expect(
      createAdminBookingPriceActions({ invoke } as never).adjustPrice(
        event(confirmed)
      )
    ).rejects.toMatchObject({
      status: 303,
      location: `/admin/booking/reservations?reservationId=${reservationId}#price-changes`
    });
    expect(invoke).toHaveBeenCalledExactlyOnceWith(
      'booking.reservation.price.adjust',
      {
        reservationId,
        change: { kind: 'discount', basisPoints: 1_250 },
        reason: 'Loyal guest',
        reviewedTotalMinor: 45_000,
        reviewedRefundMinor: 0,
        requestId
      },
      expect.anything()
    );
  });

  it('changes nothing without the confirmation, from another site or for an editor', async () => {
    const invoke = vi.fn();
    const actions = createAdminBookingPriceActions({ invoke } as never);
    for (const fields of [
      { ...confirmed, confirmation: '' },
      { ...confirmed, change: '{' },
      { ...confirmed, reviewedTotalMinor: '' }
    ])
      expect(await actions.adjustPrice(event(fields))).toMatchObject({
        status: 400,
        data: { error: 'invalid-action' }
      });
    for (const action of [actions.previewPrice, actions.adjustPrice]) {
      expect(
        await action(event(confirmed, { origin: 'https://elsewhere.test' }))
      ).toMatchObject({ status: 403, data: { error: 'forbidden' } });
      await expect(
        action(event(confirmed, { role: 'editor' }))
      ).rejects.toBeDefined();
    }
    expect(invoke).not.toHaveBeenCalled();
  });
});
