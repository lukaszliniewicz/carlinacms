import type {
  bookingPaymentSchedules,
  bookingPaymentScheduleItems
} from '../db-schema';
import type { BookingPaymentScheduleItemBindingInstruction } from '../payment-domain';
import {
  rehydrateBookingPaymentSchedule,
  type BookingPaymentScheduleDue,
  type BookingPaymentScheduleSnapshot
} from '../payment-schedule';

function opaque(value: unknown, maximum = 128): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    value.trim() === value &&
    Array.from(value).every(
      (character) =>
        character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127
    )
  );
}

/** The payment as it was first created; later price adjustments are left out. */
export function paymentItemInstruction(
  item: typeof bookingPaymentScheduleItems.$inferSelect
): BookingPaymentScheduleItemBindingInstruction {
  const basic = {
    id: item.id,
    position: item.position,
    ownerReference: item.ownerReference,
    kind: item.kind as BookingPaymentScheduleItemBindingInstruction['kind'],
    obligationCreateRequestId: item.obligationCreateRequestId,
    obligationCreateRequestHash: item.obligationCreateRequestHash,
    amountMinor: item.amountMinor - item.adjustedMinor,
    currency: '' as string,
    requiredToConfirm: item.requiredToConfirm
  };
  if (
    !opaque(basic.id, 36) ||
    !Number.isSafeInteger(basic.position) ||
    basic.position < 0 ||
    !opaque(basic.ownerReference, 191) ||
    !['full', 'deposit', 'balance'].includes(basic.kind) ||
    !opaque(basic.obligationCreateRequestId, 128) ||
    !/^[a-f0-9]{64}$/u.test(basic.obligationCreateRequestHash) ||
    !Number.isSafeInteger(basic.amountMinor) ||
    basic.amountMinor < 1
  ) {
    throw new TypeError('Booking payment schedule item evidence is invalid.');
  }
  if (
    item.dueKind === 'immediate' &&
    item.dueRule === null &&
    item.dueAt === null &&
    item.dueOffsetHours === null &&
    item.dueTimezone === null &&
    item.dueLocalDate === null &&
    item.dueUtcOffsetSeconds === null
  ) {
    return Object.freeze({
      ...basic,
      due: Object.freeze({ kind: 'immediate' as const })
    });
  }
  const dueOffsetHours = item.dueOffsetHours;
  if (
    item.dueKind === 'after-creation' &&
    item.dueRule === null &&
    item.dueAt === null &&
    typeof dueOffsetHours === 'number' &&
    Number.isSafeInteger(dueOffsetHours) &&
    dueOffsetHours >= 1 &&
    dueOffsetHours <= 8_760 &&
    item.dueTimezone === null &&
    item.dueLocalDate === null &&
    item.dueUtcOffsetSeconds === null
  ) {
    return Object.freeze({
      ...basic,
      due: Object.freeze({
        kind: 'after-creation' as const,
        hours: dueOffsetHours
      })
    });
  }
  const dueUtcOffsetSeconds = item.dueUtcOffsetSeconds;
  if (
    item.dueKind === 'local-date' &&
    (item.dueRule === 'on-arrival' || item.dueRule === 'days-before-arrival') &&
    item.dueAt instanceof Date &&
    Number.isFinite(item.dueAt.getTime()) &&
    opaque(item.dueTimezone, 64) &&
    opaque(item.dueLocalDate, 10) &&
    typeof dueUtcOffsetSeconds === 'number' &&
    Number.isSafeInteger(dueUtcOffsetSeconds) &&
    dueUtcOffsetSeconds >= -50_400 &&
    dueUtcOffsetSeconds <= 50_400 &&
    item.dueOffsetHours === null
  ) {
    return Object.freeze({
      ...basic,
      due: Object.freeze({
        kind: 'local-date' as const,
        rule: item.dueRule,
        date: item.dueLocalDate,
        timezone: item.dueTimezone,
        localTime: '12:00:00' as const,
        dueAt: item.dueAt.toISOString(),
        utcOffsetSeconds: dueUtcOffsetSeconds
      })
    });
  }
  throw new TypeError('Booking payment schedule item due evidence is invalid.');
}

function paymentDueMatches(
  stored: BookingPaymentScheduleDue,
  expected: BookingPaymentScheduleDue
): boolean {
  if (stored.kind !== expected.kind) return false;
  if (stored.kind === 'immediate' && expected.kind === 'immediate') return true;
  if (stored.kind === 'after-creation' && expected.kind === 'after-creation') {
    return stored.hours === expected.hours;
  }
  return (
    stored.kind === 'local-date' &&
    expected.kind === 'local-date' &&
    stored.rule === expected.rule &&
    stored.date === expected.date &&
    stored.timezone === expected.timezone &&
    stored.localTime === expected.localTime &&
    stored.dueAt === expected.dueAt &&
    stored.utcOffsetSeconds === expected.utcOffsetSeconds
  );
}

/**
 * Public payment reads must treat the immutable schedule snapshot and its
 * rows as one evidence set.  A partial or drifted projection is never turned
 * into a browser-visible payment status. Price adjustments move a row's amount
 * and account for the whole move in `adjustedMinor`.
 */
export function rehydratePaymentScheduleEvidence(
  schedule: typeof bookingPaymentSchedules.$inferSelect,
  items: readonly (typeof bookingPaymentScheduleItems.$inferSelect)[]
): BookingPaymentScheduleSnapshot | null {
  let snapshot: BookingPaymentScheduleSnapshot;
  try {
    snapshot = rehydrateBookingPaymentSchedule(schedule.snapshot, {
      snapshotVersion: schedule.snapshotVersion,
      quoteId: schedule.quoteId,
      quoteSnapshotVersion: schedule.quoteSnapshotVersion,
      quoteSnapshotHash: schedule.quoteSnapshotHash,
      resourceId: schedule.resourceId,
      resourceVersion: schedule.resourceVersion,
      resourceTimezone: schedule.resourceTimezone,
      pricingPlanId: schedule.pricingPlanId,
      pricingPlanVersion: schedule.pricingPlanVersion,
      reservationPolicyId: schedule.reservationPolicyId,
      reservationPolicyVersion: schedule.reservationPolicyVersion,
      reservationPolicyHash: schedule.reservationPolicyHash,
      currency: schedule.currency,
      arrival: schedule.arrival,
      departure: schedule.departure,
      scheduleMode: schedule.scheduleMode as 'full' | 'deposit',
      totalMinor: schedule.totalMinor,
      rounding: 'half-up',
      createdAt: schedule.createdAt.toISOString(),
      snapshotHash: schedule.snapshotHash
    });
  } catch {
    return null;
  }
  return items.length === snapshot.items.length &&
    !items.some((candidate, position) => {
      const expected = snapshot.items[position];
      if (
        !expected ||
        candidate.position !== position ||
        candidate.kind !== expected.kind ||
        candidate.amountMinor - candidate.adjustedMinor !==
          expected.amountMinor ||
        candidate.requiredToConfirm !== expected.requiredToConfirm
      )
        return true;
      try {
        return !paymentDueMatches(
          paymentItemInstruction(candidate).due,
          expected.due
        );
      } catch {
        return true;
      }
    })
    ? snapshot
    : null;
}

/**
 * Whether an item that had to be paid to confirm the reservation was paid. A
 * price raised afterwards reopens the item without undoing the confirmation,
 * so only the amount agreed at booking counts.
 */
export function confirmingAmountSettled(
  item: Pick<
    typeof bookingPaymentScheduleItems.$inferSelect,
    'amountMinor' | 'adjustedMinor' | 'settledAmountMinor'
  >
): boolean {
  return (
    item.settledAmountMinor >=
    item.amountMinor - Math.max(0, item.adjustedMinor)
  );
}
