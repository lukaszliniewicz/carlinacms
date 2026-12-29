import { createHash } from 'node:crypto';
import { evaluateBookingPricing } from '../pricing/evaluate';
import type {
  BookingPriceAdjustmentChange,
  BookingPriceParty,
  BookingPriceTarget
} from '../price-adjustment-types';
import type { BookingQuoteSnapshotAny } from './quote-snapshot';

const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const MAX_GUESTS = 1_000;
const MAX_PETS = 2;
const MAX_REASON = 500;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
// Line breaks and tabs are fine in a note; other control characters are not.
const CONTROL = /[^\P{Cc}\t\n]/u;

export type BookingPriceAdjustmentPreviewInput = BookingPriceTarget & {
  readonly change: BookingPriceAdjustmentChange;
};

export type BookingPriceAdjustmentInput = BookingPriceAdjustmentPreviewInput & {
  readonly reason: string;
  /** The new whole price the operator saw in the preview. */
  readonly reviewedTotalMinor: number;
  /** The money to return that the operator saw in the preview. */
  readonly reviewedRefundMinor: number;
  readonly requestId: string;
};

export function bookingPriceId(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

function record(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null
    ? (value as Record<string, unknown>)
    : null;
}

function only(
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = []
): boolean {
  return (
    required.every((key) => value[key] !== undefined) &&
    Object.keys(value).every(
      (key) => required.includes(key) || optional.includes(key)
    )
  );
}

function integer(
  value: unknown,
  minimum: number,
  maximum: number
): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= minimum &&
    value <= maximum
  );
}

function change(value: unknown): BookingPriceAdjustmentChange | null {
  const input = record(value);
  if (!input) return null;
  if (input.kind === 'discount' && only(input, ['kind', 'amountMinor']))
    return integer(input.amountMinor, 1, MAX_SAFE)
      ? { kind: 'discount', amountMinor: input.amountMinor }
      : null;
  if (input.kind === 'discount' && only(input, ['kind', 'basisPoints']))
    return integer(input.basisPoints, 1, 10_000)
      ? { kind: 'discount', basisPoints: input.basisPoints }
      : null;
  if (input.kind === 'charge' && only(input, ['kind', 'amountMinor']))
    return integer(input.amountMinor, 1, MAX_SAFE)
      ? { kind: 'charge', amountMinor: input.amountMinor }
      : null;
  if (
    input.kind === 'guests' &&
    only(input, ['kind', 'adults', 'children', 'pets'], ['priceChangeMinor']) &&
    integer(input.adults, 1, MAX_GUESTS) &&
    integer(input.children, 0, MAX_GUESTS) &&
    input.adults + input.children <= MAX_GUESTS &&
    integer(input.pets, 0, MAX_PETS) &&
    (input.priceChangeMinor === undefined ||
      integer(input.priceChangeMinor, -MAX_SAFE, MAX_SAFE))
  )
    return {
      kind: 'guests',
      adults: input.adults,
      children: input.children,
      pets: input.pets,
      ...(input.priceChangeMinor === undefined
        ? {}
        : { priceChangeMinor: input.priceChangeMinor })
    };
  return null;
}

const TARGET = ['reservationId', 'intakeId'] as const;

/** Exactly one of the two ways to name a booking. */
function target(value: Record<string, unknown>): BookingPriceTarget | null {
  const { intakeId, reservationId } = value;
  if (intakeId === undefined)
    return bookingPriceId(reservationId) ? { reservationId } : null;
  return reservationId === undefined && bookingPriceId(intakeId)
    ? { intakeId }
    : null;
}

export function normalizeBookingPriceTarget(
  value: unknown
): BookingPriceTarget | null {
  const input = record(value);
  return input && only(input, [], TARGET) ? target(input) : null;
}

export function normalizeBookingPricePreview(
  value: unknown
): BookingPriceAdjustmentPreviewInput | null {
  const input = record(value);
  if (!input || !only(input, ['change'], TARGET)) return null;
  const booking = target(input);
  const parsed = change(input.change);
  return booking && parsed ? { ...booking, change: parsed } : null;
}

export function normalizeBookingPriceAdjustment(
  value: unknown
): BookingPriceAdjustmentInput | null {
  const input = record(value);
  if (
    !input ||
    !only(
      input,
      [
        'change',
        'reason',
        'reviewedTotalMinor',
        'reviewedRefundMinor',
        'requestId'
      ],
      TARGET
    )
  )
    return null;
  const booking = target(input);
  const parsed = change(input.change);
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (
    !booking ||
    !parsed ||
    reason.length === 0 ||
    reason.length > MAX_REASON ||
    CONTROL.test(reason) ||
    !integer(input.reviewedTotalMinor, 0, MAX_SAFE) ||
    !integer(input.reviewedRefundMinor, 0, MAX_SAFE) ||
    typeof input.requestId !== 'string' ||
    input.requestId.length > 128 ||
    !TOKEN.test(input.requestId)
  )
    return null;
  return {
    ...booking,
    change: parsed,
    reason,
    reviewedTotalMinor: input.reviewedTotalMinor,
    reviewedRefundMinor: input.reviewedRefundMinor,
    requestId: input.requestId
  };
}

export function bookingPriceAdjustmentHash(
  input: BookingPriceAdjustmentInput,
  actorReference: string
): string {
  return createHash('sha256')
    .update(JSON.stringify({ ...input, actorReference }))
    .digest('hex');
}

function rulesTotal(
  snapshot: BookingQuoteSnapshotAny,
  party: BookingPriceParty
): number | null {
  const { request } = snapshot.evaluation;
  const { label: _label, ...plan } = snapshot.pricingPlan;
  const result = evaluateBookingPricing(plan, {
    resourceId: request.resourceId,
    timezone: request.timezone,
    currency: request.currency,
    arrival: request.arrival,
    departure: request.departure,
    payment: request.payment,
    adults: party.adults,
    children: party.children,
    pets: party.pets
  });
  return result.ok ? result.value.grandTotalMinor : null;
}

export type BookingPriceChange =
  | {
      readonly ok: true;
      readonly deltaMinor: number;
      readonly totalMinor: number;
      readonly party: BookingPriceParty;
    }
  | {
      readonly ok: false;
      readonly code: 'below-zero' | 'party-not-priced' | 'no-change';
    };

/**
 * What a change does to the price. A new party costs the difference between
 * the two parties under the rules the guest booked with, so earlier discounts
 * and charges keep their amounts.
 */
export function calculateBookingPriceChange(
  input: BookingPriceAdjustmentChange,
  current: BookingPriceParty & { readonly totalMinor: number },
  snapshot: BookingQuoteSnapshotAny
): BookingPriceChange {
  let party: BookingPriceParty = {
    adults: current.adults,
    children: current.children,
    pets: current.pets
  };
  let deltaMinor: number;
  if (input.kind === 'charge') deltaMinor = input.amountMinor;
  else if (input.kind === 'discount')
    deltaMinor = -('amountMinor' in input
      ? input.amountMinor
      : Number(
          (BigInt(current.totalMinor) * BigInt(input.basisPoints) + 5_000n) /
            10_000n
        ));
  else {
    const next = {
      adults: input.adults,
      children: input.children,
      pets: input.pets
    };
    if (
      next.adults === party.adults &&
      next.children === party.children &&
      next.pets === party.pets
    )
      return { ok: false, code: 'no-change' };
    if (input.priceChangeMinor === undefined) {
      const before = rulesTotal(snapshot, party);
      const after = rulesTotal(snapshot, next);
      if (before === null || after === null)
        return { ok: false, code: 'party-not-priced' };
      deltaMinor = after - before;
    } else deltaMinor = input.priceChangeMinor;
    party = next;
  }
  // A small percentage of a small price can round to nothing.
  if (deltaMinor === 0 && input.kind !== 'guests')
    return { ok: false, code: 'no-change' };
  const totalMinor = current.totalMinor + deltaMinor;
  return totalMinor < 0 || !Number.isSafeInteger(totalMinor)
    ? { ok: false, code: 'below-zero' }
    : { ok: true, deltaMinor: deltaMinor || 0, totalMinor, party };
}

export interface BookingPriceItem {
  readonly id: string;
  readonly position: number;
  readonly amountMinor: number;
  readonly settledAmountMinor: number;
  readonly requiredToConfirm: boolean;
  readonly state: string;
}

export interface BookingPricePlan {
  readonly scheduleItemId: string | null;
  readonly itemDeltaMinor: number;
  readonly itemReleased: boolean;
  readonly refundMinor: number;
}

/** What is still to be paid on an item; nothing once it is released. */
export function bookingPriceItemOutstanding(
  item: Pick<BookingPriceItem, 'amountMinor' | 'settledAmountMinor' | 'state'>
): number {
  return item.state === 'bound-expired'
    ? 0
    : item.amountMinor - item.settledAmountMinor;
}

/**
 * Where a change lands. The last item of the schedule carries it: a reduction
 * first lowers what the guest still owes and returns paid money only for the
 * rest; an increase is added to what the guest owes, also after everything was
 * paid. Null when the last payment was released and cannot be raised again.
 */
export function planBookingPriceChange(
  deltaMinor: number,
  items: readonly BookingPriceItem[]
): BookingPricePlan | null {
  const item = items.reduce<BookingPriceItem | undefined>(
    (last, candidate) =>
      !last || candidate.position > last.position ? candidate : last,
    undefined
  );
  if (deltaMinor === 0 || !item)
    return {
      scheduleItemId: null,
      itemDeltaMinor: 0,
      itemReleased: false,
      refundMinor: 0
    };
  if (deltaMinor > 0)
    return item.state === 'bound-expired' ||
      !Number.isSafeInteger(item.amountMinor + deltaMinor)
      ? null
      : {
          scheduleItemId: item.id,
          itemDeltaMinor: deltaMinor,
          itemReleased: false,
          refundMinor: 0
        };
  const reduction = -deltaMinor;
  const lowered = Math.min(reduction, bookingPriceItemOutstanding(item));
  return {
    scheduleItemId: lowered > 0 ? item.id : null,
    itemDeltaMinor: lowered > 0 ? -lowered : 0,
    // Payments has no obligation of zero, so an unpaid one is released whole.
    itemReleased: lowered > 0 && lowered === item.amountMinor,
    refundMinor: reduction - lowered
  };
}

/**
 * Whether a plan changes money the guest has already been asked for. Until the
 * first payment arrives they hold its amount, in a reminder or a bank order
 * under way, so only what is due later can change.
 */
export function bookingPricePlanTouchesFirstPayment(
  plan: BookingPricePlan,
  items: readonly BookingPriceItem[]
): boolean {
  return (
    plan.refundMinor > 0 ||
    items.some(
      (item) => item.id === plan.scheduleItemId && item.requiredToConfirm
    )
  );
}
