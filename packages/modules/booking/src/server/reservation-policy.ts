import { createHash } from 'node:crypto';

/** The closed, machine-readable policy contract captured by each quote. */
export const BOOKING_RESERVATION_POLICY_SNAPSHOT_VERSION =
  'booking-reservation-policy-v1' as const;
export const BOOKING_RESERVATION_POLICY_HASH_DOMAIN =
  'carlinacms.booking.reservation.policy.snapshot.v1\u0000';
export const BOOKING_RESERVATION_POLICY_SNAPSHOT_V2_VERSION =
  'booking-reservation-policy-v2' as const;
export const BOOKING_RESERVATION_POLICY_V2_HASH_DOMAIN =
  'carlinacms.booking.reservation.policy.snapshot.v2\u0000';

export const BOOKING_RESERVATION_POLICY_SNAPSHOT_V3_VERSION =
  'booking-reservation-policy-v3' as const;
export const BOOKING_RESERVATION_POLICY_V3_HASH_DOMAIN =
  'carlinacms.booking.reservation.policy.snapshot.v3\u0000';

// eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
const CONTROL = /[\u0000-\u001f\u007f]/u;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const MAX_ID = 128;
const MAX_LABEL = 255;

export type BookingReservationDeposit =
  | { readonly mode: 'none' }
  | {
      readonly mode: 'fixed-minor';
      readonly amountMinor: number;
      readonly dueWithinHours: number;
    }
  | {
      readonly mode: 'basis-points';
      readonly basisPoints: number;
      readonly dueWithinHours: number;
    };

export type BookingReservationBalanceDue =
  | { readonly mode: 'on-arrival' }
  | { readonly mode: 'on-confirmation' }
  | {
      readonly mode: 'days-before-arrival';
      readonly daysBeforeArrival: number;
    };

export type BookingReservationCancellation =
  | { readonly mode: 'retain-confirmation-deposit' }
  | { readonly mode: 'non-refundable' }
  | {
      readonly mode: 'tiered';
      readonly refundBasis: 'amount-paid';
      readonly tiers: readonly BookingReservationCancellationTier[];
    };

export interface BookingReservationCancellationTier {
  readonly minimumDaysBeforeArrival: number;
  readonly refundBasisPoints: number;
}

export type BookingReservationSecurityDeposit =
  | { readonly mode: 'none' }
  | {
      readonly mode: 'fixed-minor';
      readonly amountMinor: number;
      readonly collection: 'manual-on-arrival';
      readonly returnWithinDays: number;
    };

export interface BookingReservationPolicySnapshotV1 {
  readonly snapshotVersion: typeof BOOKING_RESERVATION_POLICY_SNAPSHOT_VERSION;
  readonly id: string;
  readonly resourceId: string;
  readonly version: number;
  readonly label: string;
  readonly deposit: BookingReservationDeposit;
  readonly balanceDue: BookingReservationBalanceDue;
  readonly cancellation: Exclude<
    BookingReservationCancellation,
    { readonly mode: 'retain-confirmation-deposit' }
  >;
}

export interface BookingReservationPolicySnapshotV2 extends Omit<
  BookingReservationPolicySnapshotV1,
  'snapshotVersion'
> {
  readonly snapshotVersion: typeof BOOKING_RESERVATION_POLICY_SNAPSHOT_V2_VERSION;
  readonly securityDeposit: BookingReservationSecurityDeposit;
}

export interface BookingReservationPolicySnapshotV3 extends Omit<
  BookingReservationPolicySnapshotV2,
  'snapshotVersion' | 'cancellation'
> {
  readonly snapshotVersion: typeof BOOKING_RESERVATION_POLICY_SNAPSHOT_V3_VERSION;
  readonly cancellation: { readonly mode: 'retain-confirmation-deposit' };
}

export type BookingReservationPolicySnapshot =
  | BookingReservationPolicySnapshotV1
  | BookingReservationPolicySnapshotV2
  | BookingReservationPolicySnapshotV3;

function plain(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exact(
  value: Record<string, unknown>,
  keys: readonly string[]
): boolean {
  const expected = new Set(keys);
  return Object.keys(value).every((key) => expected.has(key));
}

function exactData(
  value: Record<string, unknown>,
  keys: readonly string[]
): boolean {
  const ownKeys = Reflect.ownKeys(value);
  return (
    ownKeys.length === keys.length &&
    ownKeys.every(
      (key) =>
        typeof key === 'string' &&
        keys.includes(key) &&
        Object.getOwnPropertyDescriptor(value, key)?.enumerable === true &&
        Object.hasOwn(Object.getOwnPropertyDescriptor(value, key)!, 'value')
    )
  );
}

function text(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= maximum &&
    value.trim() === value &&
    !CONTROL.test(value)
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

function deposit(value: unknown): value is BookingReservationDeposit {
  if (!plain(value) || typeof value.mode !== 'string') return false;
  if (value.mode === 'none') return exact(value, ['mode']);
  if (
    !exact(value, [
      'mode',
      value.mode === 'fixed-minor' ? 'amountMinor' : 'basisPoints',
      'dueWithinHours'
    ])
  )
    return false;
  if (!integer(value.dueWithinHours, 1, 8_760)) return false;
  if (value.mode === 'fixed-minor')
    return integer(value.amountMinor, 0, MAX_SAFE);
  return value.mode === 'basis-points' && integer(value.basisPoints, 0, 10_000);
}

function balanceDue(value: unknown): value is BookingReservationBalanceDue {
  if (!plain(value) || typeof value.mode !== 'string') return false;
  if (value.mode === 'on-arrival' || value.mode === 'on-confirmation')
    return exact(value, ['mode']);
  return (
    value.mode === 'days-before-arrival' &&
    exact(value, ['mode', 'daysBeforeArrival']) &&
    integer(value.daysBeforeArrival, 0, 3_660)
  );
}

function cancellation(value: unknown): value is BookingReservationCancellation {
  if (!plain(value) || typeof value.mode !== 'string') return false;
  if (value.mode === 'non-refundable') return exact(value, ['mode']);
  if (
    value.mode !== 'tiered' ||
    !exact(value, ['mode', 'refundBasis', 'tiers']) ||
    value.refundBasis !== 'amount-paid'
  )
    return false;
  if (
    !Array.isArray(value.tiers) ||
    value.tiers.length < 1 ||
    value.tiers.length > 32
  )
    return false;
  let previousDays = Number.POSITIVE_INFINITY;
  let previousRefund = 10_000;
  for (const tier of value.tiers) {
    if (
      !plain(tier) ||
      !exact(tier, ['minimumDaysBeforeArrival', 'refundBasisPoints']) ||
      !integer(tier.minimumDaysBeforeArrival, 0, 3_660) ||
      !integer(tier.refundBasisPoints, 0, 10_000) ||
      tier.minimumDaysBeforeArrival >= previousDays ||
      tier.refundBasisPoints > previousRefund
    )
      return false;
    previousDays = tier.minimumDaysBeforeArrival;
    previousRefund = tier.refundBasisPoints;
  }
  return previousDays === 0;
}

function isBookingReservationPolicySnapshotV1(
  value: unknown
): value is BookingReservationPolicySnapshotV1 {
  return (
    plain(value) &&
    exact(value, [
      'snapshotVersion',
      'id',
      'resourceId',
      'version',
      'label',
      'deposit',
      'balanceDue',
      'cancellation'
    ]) &&
    value.snapshotVersion === BOOKING_RESERVATION_POLICY_SNAPSHOT_VERSION &&
    text(value.id, MAX_ID) &&
    text(value.resourceId, MAX_ID) &&
    integer(value.version, 1, 2_147_483_647) &&
    text(value.label, MAX_LABEL) &&
    deposit(value.deposit) &&
    balanceDue(value.balanceDue) &&
    cancellation(value.cancellation)
  );
}

export function isBookingReservationSecurityDeposit(
  value: unknown
): value is BookingReservationSecurityDeposit {
  if (!plain(value) || typeof value.mode !== 'string') return false;
  if (value.mode === 'none') return exact(value, ['mode']);
  return (
    value.mode === 'fixed-minor' &&
    exact(value, ['mode', 'amountMinor', 'collection', 'returnWithinDays']) &&
    integer(value.amountMinor, 1, MAX_SAFE) &&
    value.collection === 'manual-on-arrival' &&
    integer(value.returnWithinDays, 1, 30)
  );
}

export function isBookingReservationPolicySnapshot(
  value: unknown
): value is BookingReservationPolicySnapshot {
  if (isBookingReservationPolicySnapshotV1(value)) return true;
  if (
    plain(value) &&
    value.snapshotVersion === BOOKING_RESERVATION_POLICY_SNAPSHOT_V3_VERSION
  ) {
    if (
      !exactData(value, [
        'snapshotVersion',
        'id',
        'resourceId',
        'version',
        'label',
        'deposit',
        'balanceDue',
        'cancellation',
        'securityDeposit'
      ]) ||
      !isBookingReservationSecurityDeposit(value.securityDeposit) ||
      !plain(value.cancellation) ||
      !exactData(value.cancellation, ['mode']) ||
      value.cancellation.mode !== 'retain-confirmation-deposit' ||
      !deposit(value.deposit) ||
      value.deposit.mode === 'none' ||
      (value.deposit.mode === 'fixed-minor'
        ? value.deposit.amountMinor
        : value.deposit.basisPoints) <= 0
    )
      return false;
    const { securityDeposit: _securityDeposit, ...legacyShape } = value;
    return isBookingReservationPolicySnapshotV1({
      ...legacyShape,
      snapshotVersion: BOOKING_RESERVATION_POLICY_SNAPSHOT_VERSION,
      cancellation: { mode: 'non-refundable' }
    });
  }
  if (
    !plain(value) ||
    value.snapshotVersion !== BOOKING_RESERVATION_POLICY_SNAPSHOT_V2_VERSION ||
    !exact(value, [
      'snapshotVersion',
      'id',
      'resourceId',
      'version',
      'label',
      'deposit',
      'balanceDue',
      'cancellation',
      'securityDeposit'
    ]) ||
    !isBookingReservationSecurityDeposit(value.securityDeposit)
  )
    return false;
  const { securityDeposit: _securityDeposit, ...legacyShape } = value;
  return isBookingReservationPolicySnapshotV1({
    ...legacyShape,
    snapshotVersion: BOOKING_RESERVATION_POLICY_SNAPSHOT_VERSION
  });
}

function canonicalize(value: unknown): string {
  const seen = new WeakSet<object>();
  const encode = (current: unknown): string => {
    if (current === null) return 'null';
    if (typeof current === 'string') return JSON.stringify(current);
    if (typeof current === 'boolean') return current ? 'true' : 'false';
    if (typeof current === 'number') {
      if (!Number.isFinite(current))
        throw new Error('unsupported policy value');
      return JSON.stringify(current);
    }
    if (!plain(current) && !Array.isArray(current))
      throw new Error('unsupported policy value');
    if (seen.has(current)) throw new Error('cyclic policy value');
    seen.add(current);
    const result = Array.isArray(current)
      ? `[${current.map(encode).join(',')}]`
      : `{${Object.keys(current)
          .sort()
          .map((key) => `${JSON.stringify(key)}:${encode(current[key])}`)
          .join(',')}}`;
    seen.delete(current);
    return result;
  };
  return encode(value);
}

function freezeDeep<T>(value: T, seen = new WeakSet<object>()): T {
  if (value && typeof value === 'object') {
    if (seen.has(value)) return value;
    seen.add(value);
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>))
      freezeDeep(child, seen);
  }
  return value;
}

export function canonicalizeBookingReservationPolicySnapshot(
  value: unknown
): string {
  if (!isBookingReservationPolicySnapshot(value))
    throw new Error('invalid reservation policy snapshot');
  return canonicalize(value);
}

export function bookingReservationPolicySnapshotHash(
  value: BookingReservationPolicySnapshot
): string {
  return createHash('sha256')
    .update(
      value.snapshotVersion === BOOKING_RESERVATION_POLICY_SNAPSHOT_VERSION
        ? BOOKING_RESERVATION_POLICY_HASH_DOMAIN
        : value.snapshotVersion ===
            BOOKING_RESERVATION_POLICY_SNAPSHOT_V2_VERSION
          ? BOOKING_RESERVATION_POLICY_V2_HASH_DOMAIN
          : BOOKING_RESERVATION_POLICY_V3_HASH_DOMAIN,
      'utf8'
    )
    .update(canonicalizeBookingReservationPolicySnapshot(value), 'utf8')
    .digest('hex');
}

export function createBookingReservationPolicySnapshot(
  input: Omit<
    BookingReservationPolicySnapshotV1,
    'snapshotVersion' | 'cancellation'
  > & {
    readonly cancellation: BookingReservationCancellation;
    readonly securityDeposit?: BookingReservationSecurityDeposit;
  }
): BookingReservationPolicySnapshot {
  const snapshot = {
    snapshotVersion:
      input.cancellation.mode === 'retain-confirmation-deposit'
        ? BOOKING_RESERVATION_POLICY_SNAPSHOT_V3_VERSION
        : Object.hasOwn(input, 'securityDeposit')
          ? BOOKING_RESERVATION_POLICY_SNAPSHOT_V2_VERSION
          : BOOKING_RESERVATION_POLICY_SNAPSHOT_VERSION,
    ...input
  };
  if (!isBookingReservationPolicySnapshot(snapshot))
    throw new Error('invalid reservation policy snapshot');
  canonicalizeBookingReservationPolicySnapshot(snapshot);
  return freezeDeep(snapshot as BookingReservationPolicySnapshot);
}

export function serializeBookingReservationPolicySnapshot(
  snapshot: BookingReservationPolicySnapshot
): { readonly json: string; readonly hash: string } {
  const json = canonicalizeBookingReservationPolicySnapshot(snapshot);
  return Object.freeze({
    json,
    hash: createHash('sha256')
      .update(
        snapshot.snapshotVersion === BOOKING_RESERVATION_POLICY_SNAPSHOT_VERSION
          ? BOOKING_RESERVATION_POLICY_HASH_DOMAIN
          : snapshot.snapshotVersion ===
              BOOKING_RESERVATION_POLICY_SNAPSHOT_V2_VERSION
            ? BOOKING_RESERVATION_POLICY_V2_HASH_DOMAIN
            : BOOKING_RESERVATION_POLICY_V3_HASH_DOMAIN,
        'utf8'
      )
      .update(json, 'utf8')
      .digest('hex')
  });
}

export function rehydrateBookingReservationPolicySnapshot(
  raw: unknown,
  expectedHash: string
): BookingReservationPolicySnapshot {
  if (
    !isBookingReservationPolicySnapshot(raw) ||
    !/^[0-9a-f]{64}$/u.test(expectedHash)
  )
    throw new Error('corrupt reservation policy snapshot');
  const serialized = serializeBookingReservationPolicySnapshot(raw);
  if (serialized.hash !== expectedHash)
    throw new Error('reservation policy snapshot hash mismatch');
  return freezeDeep(raw);
}
