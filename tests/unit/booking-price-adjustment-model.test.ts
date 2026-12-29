import { describe, expect, it } from 'vitest';
import { evaluateBookingPricing } from '@carlinacms/module-booking/pricing';
import {
  bookingPricePlanTouchesFirstPayment,
  calculateBookingPriceChange,
  normalizeBookingPriceAdjustment,
  normalizeBookingPriceTarget,
  planBookingPriceChange,
  type BookingPriceItem
} from '../../packages/modules/booking/src/server/price-adjustment-model';
import { parseBookingAmount } from '../../packages/modules/booking/src/server/admin-price-adjustments';
import type { BookingQuoteSnapshotAny } from '../../packages/modules/booking/src/server/quote-snapshot';

const plan = {
  id: 'plan-1',
  resourceId: 'house',
  version: 1,
  currency: 'PLN',
  rules: [
    {
      id: 'nightly',
      version: 1,
      priority: 0,
      kind: 'nightly-base' as const,
      rateMinor: 30_000
    },
    {
      id: 'extra-guest',
      version: 1,
      priority: 0,
      kind: 'occupancy-surcharge' as const,
      includedGuests: 2,
      amountMinor: 5_000,
      basis: 'per-night' as const
    }
  ]
};
const evaluation = evaluateBookingPricing(plan, {
  resourceId: 'house',
  timezone: 'Europe/Warsaw',
  currency: 'PLN',
  arrival: '2027-03-01',
  departure: '2027-03-04',
  adults: 2,
  children: 0,
  pets: 0,
  payment: 'full'
});

function snapshot(): BookingQuoteSnapshotAny {
  if (!evaluation.ok) throw new Error(evaluation.message);
  return {
    pricingPlan: { ...plan, label: 'Plan' },
    evaluation: evaluation.value
  } as never;
}
const booked = { adults: 2, children: 0, pets: 0, totalMinor: 90_000 };

describe('what a price change does to the price', () => {
  it('takes an amount or a rounded share of the present price', () => {
    expect(
      calculateBookingPriceChange(
        { kind: 'discount', amountMinor: 10_000 },
        booked,
        snapshot()
      )
    ).toMatchObject({ ok: true, deltaMinor: -10_000, totalMinor: 80_000 });
    expect(
      calculateBookingPriceChange(
        { kind: 'discount', basisPoints: 1_250 },
        { ...booked, totalMinor: 99_996 },
        snapshot()
      )
    ).toMatchObject({ ok: true, deltaMinor: -12_500, totalMinor: 87_496 });
    expect(
      calculateBookingPriceChange(
        { kind: 'charge', amountMinor: 4_000 },
        booked,
        snapshot()
      )
    ).toMatchObject({ ok: true, deltaMinor: 4_000, totalMinor: 94_000 });
  });

  it('prices a new party by the booked rules and keeps an earlier discount', () => {
    const discounted = { ...booked, totalMinor: 80_000 };
    expect(
      calculateBookingPriceChange(
        { kind: 'guests', adults: 4, children: 0, pets: 0 },
        discounted,
        snapshot()
      )
    ).toEqual({
      ok: true,
      deltaMinor: 30_000,
      totalMinor: 110_000,
      party: { adults: 4, children: 0, pets: 0 }
    });
    // And back again, for the same amount.
    expect(
      calculateBookingPriceChange(
        { kind: 'guests', adults: 2, children: 0, pets: 0 },
        { adults: 4, children: 0, pets: 0, totalMinor: 110_000 },
        snapshot()
      )
    ).toMatchObject({ ok: true, deltaMinor: -30_000, totalMinor: 80_000 });
  });

  it('takes a party the rules do not cover only with a price of its own', () => {
    const large = { kind: 'guests', adults: 9, children: 0, pets: 3 } as const;
    expect(calculateBookingPriceChange(large, booked, snapshot())).toEqual({
      ok: false,
      code: 'party-not-priced'
    });
    expect(
      calculateBookingPriceChange(
        { ...large, priceChangeMinor: 0 },
        booked,
        snapshot()
      )
    ).toMatchObject({ ok: true, deltaMinor: 0, party: { adults: 9 } });
  });

  it('refuses a price below zero and a change without effect', () => {
    expect(
      calculateBookingPriceChange(
        { kind: 'discount', amountMinor: 90_001 },
        booked,
        snapshot()
      )
    ).toEqual({ ok: false, code: 'below-zero' });
    for (const change of [
      { kind: 'guests', adults: 2, children: 0, pets: 0 },
      { kind: 'discount', basisPoints: 1 }
    ] as const)
      expect(
        calculateBookingPriceChange(
          change,
          { ...booked, totalMinor: 100 },
          snapshot()
        )
      ).toEqual({ ok: false, code: 'no-change' });
  });
});

describe('where a price change lands', () => {
  const deposit: BookingPriceItem = {
    id: 'deposit',
    position: 0,
    amountMinor: 20_000,
    settledAmountMinor: 20_000,
    requiredToConfirm: true,
    state: 'settled'
  };
  const balance: BookingPriceItem = {
    id: 'balance',
    position: 1,
    amountMinor: 70_000,
    settledAmountMinor: 0,
    requiredToConfirm: false,
    state: 'bound'
  };
  const plan = (
    delta: number,
    last: Partial<BookingPriceItem> = {},
    items = [deposit, { ...balance, ...last }]
  ) => planBookingPriceChange(delta, items);

  it('lowers what is still owed before returning anything', () => {
    expect(plan(-10_000)).toEqual({
      scheduleItemId: 'balance',
      itemDeltaMinor: -10_000,
      itemReleased: false,
      refundMinor: 0
    });
  });

  it('releases an unpaid balance and returns the rest from the deposit', () => {
    expect(plan(-70_000)).toMatchObject({ itemReleased: true, refundMinor: 0 });
    expect(plan(-75_000)).toEqual({
      scheduleItemId: 'balance',
      itemDeltaMinor: -70_000,
      itemReleased: true,
      refundMinor: 5_000
    });
  });

  it('keeps the paid part of a balance and returns the rest', () => {
    expect(
      plan(-30_000, { settledAmountMinor: 50_000, state: 'partial' })
    ).toEqual({
      scheduleItemId: 'balance',
      itemDeltaMinor: -20_000,
      itemReleased: false,
      refundMinor: 10_000
    });
  });

  it('returns everything when nothing is owed any more', () => {
    for (const last of [
      { settledAmountMinor: 70_000, state: 'settled' },
      { state: 'bound-expired' }
    ])
      expect(plan(-10_000, last)).toEqual({
        scheduleItemId: null,
        itemDeltaMinor: 0,
        itemReleased: false,
        refundMinor: 10_000
      });
  });

  it('adds an increase to the last payment, also after it was paid', () => {
    expect(
      plan(5_000, { settledAmountMinor: 70_000, state: 'settled' })
    ).toMatchObject({ scheduleItemId: 'balance', itemDeltaMinor: 5_000 });
    expect(plan(5_000, {}, [deposit])).toMatchObject({
      scheduleItemId: 'deposit',
      itemDeltaMinor: 5_000
    });
    expect(plan(5_000, { state: 'bound-expired' })).toBeNull();
  });

  it('leaves the first payment alone until it has arrived', () => {
    const first = { ...deposit, settledAmountMinor: 0, state: 'bound' };
    const touches = (delta: number, items: BookingPriceItem[]) =>
      bookingPricePlanTouchesFirstPayment(
        planBookingPriceChange(delta, items)!,
        items
      );
    expect(touches(-70_000, [first, balance])).toBe(false);
    expect(touches(5_000, [first, balance])).toBe(false);
    expect(touches(-70_001, [first, balance])).toBe(true);
    // Everything is due at once.
    expect(touches(-1, [first])).toBe(true);
    expect(touches(1, [first])).toBe(true);
    expect(touches(0, [first])).toBe(false);
  });

  it('plans nothing without payments or without a price effect', () => {
    for (const result of [plan(-10_000, {}, []), plan(0)])
      expect(result).toEqual({
        scheduleItemId: null,
        itemDeltaMinor: 0,
        itemReleased: false,
        refundMinor: 0
      });
  });
});

describe('price adjustment input', () => {
  const input = {
    reservationId: '00000000-0000-4000-8000-000000000001',
    change: { kind: 'discount', basisPoints: 1_000 },
    reason: '  Late check-in \n agreed by phone ',
    reviewedTotalMinor: 81_000,
    reviewedRefundMinor: 0,
    requestId: '00000000-0000-4000-8000-000000000002'
  };

  it('trims the reason and keeps nothing it does not know', () => {
    expect(normalizeBookingPriceAdjustment(input)?.reason).toBe(
      'Late check-in \n agreed by phone'
    );
    for (const change of [
      { ...input, lockVersion: 1 },
      { ...input, reason: '  ' },
      { ...input, reason: 'bell\u0007' },
      { ...input, reviewedTotalMinor: -1 },
      { ...input, change: { kind: 'discount' } },
      {
        ...input,
        change: { kind: 'discount', amountMinor: 1, basisPoints: 1 }
      },
      { ...input, change: { kind: 'discount', basisPoints: 10_001 } },
      { ...input, change: { kind: 'charge', amountMinor: 0 } },
      { ...input, change: { kind: 'guests', adults: 0, children: 2, pets: 0 } }
    ])
      expect(normalizeBookingPriceAdjustment(change)).toBeNull();
  });

  it('takes exactly one name for a booking', () => {
    const { reservationId, ...rest } = input;
    const intakeId = '00000000-0000-4000-8000-000000000003';
    expect(normalizeBookingPriceTarget({ intakeId })).toEqual({ intakeId });
    expect(
      normalizeBookingPriceAdjustment({ ...rest, intakeId })
    ).toMatchObject({ intakeId, requestId: input.requestId });
    for (const target of [
      {},
      { intakeId: 'intake-1' },
      { intakeId, reservationId },
      { intakeId, limit: 1 }
    ]) {
      expect(normalizeBookingPriceTarget(target)).toBeNull();
      expect(
        normalizeBookingPriceAdjustment({ ...rest, ...target })
      ).toBeNull();
    }
  });

  it('reads amounts the way staff type them', () => {
    expect(parseBookingAmount('1 234,5', 2)).toBe(123_450);
    expect(parseBookingAmount('1\u202f234.50', 2)).toBe(123_450);
    expect(parseBookingAmount('-20', 2)).toBe(-2_000);
    expect(parseBookingAmount('\u221220', 2)).toBe(-2_000);
    expect(parseBookingAmount('500', 0)).toBe(500);
    for (const text of ['', 'ten', '1.234,50', '1,234.50', '5,125', '1.5.0'])
      expect(parseBookingAmount(text, 2)).toBeNull();
    expect(parseBookingAmount('5.5', 0)).toBeNull();
  });
});
