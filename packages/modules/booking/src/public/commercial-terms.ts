/** Browser-safe display data from an accepted quote; never authorization. */
export interface BookingPublicCommercialTerms {
  readonly kind: 'booking-commercial-terms-v1';
  readonly currency: string;
  readonly timezone: string;
  readonly payment: 'deposit' | 'full';
  readonly totalMinor: number;
  readonly depositMinor: number;
  readonly confirmationPaymentMinor: number;
  readonly balanceMinor: number;
  readonly depositDueWithinHours?: number;
  readonly balanceDue:
    | Readonly<{ mode: 'on-arrival' | 'on-confirmation' }>
    | Readonly<{ mode: 'days-before-arrival'; daysBeforeArrival: number }>;
  readonly cancellation:
    | Readonly<{ mode: 'retain-confirmation-deposit' | 'non-refundable' }>
    | Readonly<{
        mode: 'tiered';
        refundBasis: 'amount-paid';
        tiers: readonly Readonly<{
          minimumDaysBeforeArrival: number;
          refundBasisPoints: number;
        }>[];
      }>;
}

function data(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return (
    (prototype === Object.prototype || prototype === null) &&
    Reflect.ownKeys(value).every((key) => {
      if (typeof key !== 'string') return false;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return (
        descriptor?.enumerable === true && Object.hasOwn(descriptor, 'value')
      );
    })
  );
}

function exact(
  value: Record<string, unknown>,
  keys: readonly string[]
): boolean {
  const names = Object.keys(value);
  return (
    names.length === keys.length && names.every((key) => keys.includes(key))
  );
}

function integer(
  value: unknown,
  minimum = 0,
  maximum = Number.MAX_SAFE_INTEGER
): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= minimum &&
    value <= maximum
  );
}

function timezone(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    value.length > 64 ||
    !/^(?:UTC|[A-Za-z][A-Za-z0-9._+-]*(?:\/[A-Za-z0-9._+-]+)+)$/u.test(value)
  )
    return false;
  try {
    return (
      new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions()
        .timeZone === value
    );
  } catch {
    return false;
  }
}

function balanceDue(value: unknown): boolean {
  if (!data(value)) return false;
  if (value.mode === 'on-arrival' || value.mode === 'on-confirmation')
    return exact(value, ['mode']);
  return (
    value.mode === 'days-before-arrival' &&
    exact(value, ['mode', 'daysBeforeArrival']) &&
    integer(value.daysBeforeArrival, 0, 3_660)
  );
}

function cancellation(value: unknown): boolean {
  if (!data(value)) return false;
  if (
    value.mode === 'retain-confirmation-deposit' ||
    value.mode === 'non-refundable'
  )
    return exact(value, ['mode']);
  if (
    value.mode !== 'tiered' ||
    !exact(value, ['mode', 'refundBasis', 'tiers']) ||
    value.refundBasis !== 'amount-paid'
  )
    return false;
  const tiers = value.tiers;
  if (
    !Array.isArray(tiers) ||
    Object.getPrototypeOf(tiers) !== Array.prototype ||
    tiers.length < 1 ||
    tiers.length > 32
  )
    return false;
  const names = Reflect.ownKeys(tiers);
  if (
    names.length !== tiers.length + 1 ||
    !names.every((key) => {
      if (
        typeof key !== 'string' ||
        (key !== 'length' && !/^(?:0|[1-9][0-9]*)$/u.test(key))
      )
        return false;
      const descriptor = Object.getOwnPropertyDescriptor(tiers, key);
      return (
        descriptor !== undefined &&
        Object.hasOwn(descriptor, 'value') &&
        (key === 'length' || descriptor.enumerable === true)
      );
    })
  )
    return false;
  let previousDays = Infinity;
  let previousRefund = 10_000;
  for (const tier of tiers) {
    if (
      !data(tier) ||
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

/** Strict, side-effect-free validation of the closed public display projection. */
export function isBookingPublicCommercialTerms(
  value: unknown
): value is BookingPublicCommercialTerms {
  if (!data(value)) return false;
  const hasHours = Object.hasOwn(value, 'depositDueWithinHours');
  if (
    !exact(value, [
      'kind',
      'currency',
      'timezone',
      'payment',
      'totalMinor',
      'depositMinor',
      'confirmationPaymentMinor',
      'balanceMinor',
      'balanceDue',
      'cancellation',
      ...(hasHours ? ['depositDueWithinHours'] : [])
    ]) ||
    value.kind !== 'booking-commercial-terms-v1' ||
    typeof value.currency !== 'string' ||
    !/^[A-Z]{3}$/u.test(value.currency) ||
    !timezone(value.timezone) ||
    (value.payment !== 'deposit' && value.payment !== 'full') ||
    !integer(value.totalMinor) ||
    !integer(value.depositMinor) ||
    !integer(value.confirmationPaymentMinor) ||
    !integer(value.balanceMinor) ||
    !balanceDue(value.balanceDue) ||
    !cancellation(value.cancellation)
  )
    return false;
  if (
    value.depositMinor > value.totalMinor ||
    BigInt(value.confirmationPaymentMinor) + BigInt(value.balanceMinor) !==
      BigInt(value.totalMinor)
  )
    return false;
  if (value.depositMinor === 0)
    return (
      !hasHours &&
      (value.payment === 'full'
        ? value.confirmationPaymentMinor === value.totalMinor &&
          value.balanceMinor === 0
        : value.confirmationPaymentMinor === 0 &&
          value.balanceMinor === value.totalMinor)
    );
  if (!hasHours || !integer(value.depositDueWithinHours, 1, 8_760))
    return false;
  const due = value.balanceDue as Record<string, unknown>;
  return value.payment === 'full' || due.mode === 'on-confirmation'
    ? value.confirmationPaymentMinor === value.totalMinor &&
        value.balanceMinor === 0
    : value.confirmationPaymentMinor === value.depositMinor &&
        value.balanceMinor === value.totalMinor - value.depositMinor;
}
