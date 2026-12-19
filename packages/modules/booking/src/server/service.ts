import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createBookingRepository } from './repository';
import { BOOKING_PUBLIC_RESERVATION_PREPARATION_OPERATION_ID } from './contracts';
import type {
  BookingAdminActor,
  BookingAdminService,
  BookingActor,
  BookingBlockCreateInput,
  BookingHoldCreateInput,
  BookingHoldExtendInput,
  BookingHoldListInput,
  BookingHoldMutationInput,
  BookingHoldReadInput,
  BookingCommandContext,
  BookingMutation,
  BookingNormalizedPricingFacts,
  BookingNormalizedPricingPlanCreateInput,
  BookingNormalizedPricingRule,
  BookingNormalizedBlockInput,
  BookingNormalizedHoldCreateInput,
  BookingNormalizedHoldExtendInput,
  BookingNormalizedPublicReservationPreparationInput,
  BookingNormalizedResourceInput,
  BookingPricingPlanCreateInput,
  BookingPricingPlanListInput,
  BookingPricingPlanMutationInput,
  BookingPricingPlanPreviewInput,
  BookingPricingPlanReadInput,
  BookingPricingPlanReplaceRulesInput,
  BookingPricingFactsInput,
  BookingQuery,
  BookingQuoteIssueInput,
  BookingNormalizedQuoteIssueInput,
  BookingQuoteIssueData,
  BookingReservationListInput,
  BookingNormalizedReservationCursor,
  BookingReservationMutationInput,
  BookingReservationReadInput,
  BookingReservationIntakeBeginInput,
  BookingReservationIntakeConfirmInput,
  BookingReservationIntakePrepareInput,
  BookingPublicReservationConfirmInput,
  BookingPublicReservationPreparationInput,
  BookingPublicReservationPreparationService,
  BookingPublicReservationResumePreparationInput,
  BookingPublicReservationResumeService,
  BookingPublicReservationPreparationServiceOptions,
  BookingPublicReservationPricingPaymentMode,
  BookingPublicReservationHandoffVerificationInput,
  BookingPublicReservationResumeHandoffVerificationInput,
  BookingReservationIntakeService,
  BookingReservationIntakeServiceOptions,
  BookingSystemActor,
  BookingResourceCreateInput,
  BookingResourceUpdateInput,
  BookingResult,
  BookingNormalizedReservationPolicyInput,
  BookingReservationPolicyCreateInput,
  BookingReservationPolicyMutationInput,
  BookingReservationPolicyReplaceInput,
  BookingServiceOptions
} from './contracts';
import {
  normalizeBookingPublicReservationResumeLocale,
  normalizeBookingPublicReservationResumeTokenMaterial,
  isBookingPublicReservationResumeCarrier
} from './public-reservation-resume';
import {
  BOOKING_RESERVATION_POLICY_SNAPSHOT_VERSION,
  BOOKING_RESERVATION_POLICY_SNAPSHOT_V2_VERSION,
  BOOKING_RESERVATION_POLICY_SNAPSHOT_V3_VERSION,
  isBookingReservationPolicySnapshot
} from './reservation-policy';
import {
  canonicalizeBookingReservationIntakeValue,
  createBookingGuestSnapshot,
  isBookingGuestIntakeInput,
  isBookingLegalReceiptSnapshot,
  normalizeBookingSpecialWishes,
  rehydrateBookingLegalReceiptSnapshot,
  serializeBookingLegalReceiptSnapshot
} from './reservation-intake';
import {
  BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID
} from '../public/contracts';

const clock = { now: () => new Date() };
const ids = { next: randomUUID };
// eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
const CONTROL = /[\u0000-\u001f\u007f]/u;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/u;
const OFFSET_TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.(\d{1,3}))?(Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/u;
const CODE = /^[A-Za-z][A-Za-z0-9._:-]{0,127}$/u;
const SHA256 = /^[0-9a-f]{64}$/u;
const PUBLIC_CORRELATION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u;
const ISO_CURRENCIES = new Set(
  typeof Intl.supportedValuesOf === 'function'
    ? Intl.supportedValuesOf('currency')
    : ['EUR', 'USD', 'GBP', 'PLN']
);
const IANA_TIMEZONES = new Set(
  typeof Intl.supportedValuesOf === 'function'
    ? Intl.supportedValuesOf('timeZone')
    : ['UTC', 'Europe/Warsaw']
);
const DB_MIN_TIMESTAMP = Date.UTC(1000, 0, 1);
const DB_MAX_TIMESTAMP = Date.UTC(10000, 0, 1) - 1;

function opaque(value: unknown, max: number): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > max ||
    value.trim() !== value ||
    CONTROL.test(value)
  ) {
    throw new Error('invalid');
  }
  return value;
}

function reservationCursor(
  value: unknown
): BookingNormalizedReservationCursor | undefined {
  if (value === undefined) return undefined;
  try {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new Error('invalid');
    }
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype) throw new Error('invalid');
    const keys = Reflect.ownKeys(value);
    if (
      keys.length !== 2 ||
      !Object.hasOwn(value, 'createdAt') ||
      !Object.hasOwn(value, 'id')
    ) {
      throw new Error('invalid');
    }
    const input = value as Record<string, unknown>;
    if (typeof input.createdAt !== 'string') throw new Error('invalid');
    const createdAt = new Date(input.createdAt);
    if (
      !Number.isFinite(createdAt.getTime()) ||
      createdAt.toISOString() !== input.createdAt
    ) {
      throw new Error('invalid');
    }
    return Object.freeze({ createdAt, id: opaque(input.id, 36) });
  } catch {
    throw new Error('invalid');
  }
}

function inputRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('invalid');
  }
  return value as Record<string, unknown>;
}

function inputWithoutId(value: unknown): Record<string, unknown> {
  const input = inputRecord(value);
  if (Object.prototype.hasOwnProperty.call(input, 'id')) {
    throw new Error('invalid');
  }
  return input;
}

function positive(value: unknown): number {
  if (!Number.isSafeInteger(value) || Number(value) < 1) {
    throw new Error('invalid');
  }
  return Number(value);
}

function validActor(actor: BookingAdminActor): void {
  if (!actor || (actor.surface !== 'admin' && actor.surface !== 'mcp')) {
    throw new Error('forbidden');
  }
  opaque(actor.userId, 36);
  opaque(actor.ipAddress, 64);
}

function validSystemActor(actor: BookingSystemActor): BookingSystemActor {
  const value = inputRecord(actor);
  onlyKeys(value, ['surface', 'systemActorId']);
  if (value.surface !== 'system') throw new Error('forbidden');
  // audit_events.actor_id is the platform's opaque 36-character actor slot.
  return Object.freeze({
    surface: 'system' as const,
    systemActorId: opaque(value.systemActorId, 36)
  });
}

function validNow(value: Date): Date {
  if (
    !(value instanceof Date) ||
    !Number.isFinite(value.getTime()) ||
    value.getTime() < DB_MIN_TIMESTAMP ||
    value.getTime() > DB_MAX_TIMESTAMP
  ) {
    throw new Error('invalid');
  }
  return value;
}

function date(value: unknown): string {
  if (typeof value !== 'string') {
    throw new Error('invalid');
  }
  const match = DATE.exec(value);
  if (!match) {
    throw new Error('invalid');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1000 || year > 9999) throw new Error('invalid');
  const parsed = new Date(0);
  parsed.setUTCHours(0, 0, 0, 0);
  parsed.setUTCFullYear(year, month - 1, day);
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() + 1 !== month ||
    parsed.getUTCDate() !== day
  ) {
    throw new Error('invalid');
  }
  return value;
}

function resource(
  value: BookingResourceCreateInput | BookingResourceUpdateInput
): BookingNormalizedResourceInput {
  const input = inputWithoutId(value);
  const code = opaque(input.code, 128);
  if (!CODE.test(code)) {
    throw new Error('invalid');
  }
  const label = opaque(input.label, 255);
  const timezone = opaque(input.timezone, 64);
  if (
    !IANA_TIMEZONES.has(timezone) ||
    Intl.DateTimeFormat('en', { timeZone: timezone }).resolvedOptions()
      .timeZone !== timezone
  ) {
    throw new Error('invalid');
  }
  return { code, label, timezone, currency: currencyValue(input.currency) };
}

function currencyValue(value: unknown): string {
  const currency = opaque(value, 3);
  if (!/^[A-Z]{3}$/u.test(currency) || !ISO_CURRENCIES.has(currency))
    throw new Error('invalid');
  return currency;
}

function block(value: BookingBlockCreateInput): BookingNormalizedBlockInput {
  const input = inputWithoutId(value);
  const startDate = date(input.startDate);
  const endDate = date(input.endDate);
  if (endDate <= startDate) {
    throw new Error('invalid');
  }
  // Provider-backed external constraints enter through the private Calendar
  // capability, which supplies monotonic revision and evidence. The ordinary
  // admin surface creates manual blocks only.
  const origin =
    input.origin === 'manual'
      ? input.origin
      : (() => {
          throw new Error('invalid');
        })();
  return {
    resourceId: opaque(input.resourceId, 36),
    origin,
    sourceCode: opaque(input.sourceCode, 128),
    sourceKey: opaque(input.sourceKey, 256),
    startDate,
    endDate
  };
}

const MAX_PRICING_RULES = 4_096;
const MAX_PRICING_GUESTS = 1_000;
const MAX_PRICING_NIGHTS = 3_660;
const MAX_DB_INT = 2_147_483_647;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;

function onlyKeys(
  value: Record<string, unknown>,
  keys: readonly string[]
): void {
  const allowed = new Set(keys);
  if (Object.keys(value).some((key) => !allowed.has(key)))
    throw new Error('invalid');
}

function integer(value: unknown, minimum: number, maximum: number): number {
  if (
    !Number.isSafeInteger(value) ||
    Number(value) < minimum ||
    Number(value) > maximum
  ) {
    throw new Error('invalid');
  }
  return Number(value);
}

function amount(value: unknown): number {
  return integer(value, 0, MAX_SAFE);
}

function weekdays(value: unknown): readonly number[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length === 0 || value.length > 7)
    throw new Error('invalid');
  const days = value.map((item) => integer(item, 1, 7));
  if (new Set(days).size !== days.length) throw new Error('invalid');
  return Object.freeze([...days].sort((left, right) => left - right));
}

function pricingDate(value: unknown): string {
  return date(value);
}

function offerExpiry(value: unknown): Date {
  const raw = opaque(value, 64);
  const match = OFFSET_TIMESTAMP.exec(raw);
  if (!match) throw new Error('invalid');
  date(`${match[1]}-${match[2]}-${match[3]}`);
  const parsed = new Date(raw);
  if (
    !Number.isFinite(parsed.getTime()) ||
    parsed.getTime() < DB_MIN_TIMESTAMP ||
    parsed.getTime() > DB_MAX_TIMESTAMP
  ) {
    throw new Error('invalid');
  }
  return parsed;
}

function normalizePricingRule(value: unknown): BookingNormalizedPricingRule {
  const input = inputRecord(value);
  if (
    Object.prototype.hasOwnProperty.call(input, 'id') ||
    Object.prototype.hasOwnProperty.call(input, 'version')
  ) {
    throw new Error('invalid');
  }
  const priority = integer(input.priority, -2_147_483_648, MAX_DB_INT);
  switch (input.kind) {
    case 'nightly-base': {
      onlyKeys(input, ['kind', 'priority', 'rateMinor', 'weekdays']);
      const days = weekdays(input.weekdays);
      return {
        kind: input.kind,
        priority,
        rateMinor: amount(input.rateMinor),
        ...(days ? { weekdays: days } : {})
      };
    }
    case 'nightly-season': {
      onlyKeys(input, [
        'kind',
        'priority',
        'startDate',
        'endDate',
        'rateMinor',
        'weekdays'
      ]);
      const startDate = pricingDate(input.startDate);
      const endDate = pricingDate(input.endDate);
      if (endDate <= startDate) throw new Error('invalid');
      const days = weekdays(input.weekdays);
      return {
        kind: input.kind,
        priority,
        startDate,
        endDate,
        rateMinor: amount(input.rateMinor),
        ...(days ? { weekdays: days } : {})
      };
    }
    case 'nightly-date-override': {
      onlyKeys(input, ['kind', 'priority', 'date', 'rateMinor']);
      return {
        kind: input.kind,
        priority,
        overrideDate: pricingDate(input.date),
        rateMinor: amount(input.rateMinor)
      };
    }
    case 'minimum-stay': {
      onlyKeys(input, [
        'kind',
        'priority',
        'minimumNights',
        'dateMatch',
        'startDate',
        'endDate',
        'weekdays'
      ]);
      if (
        input.dateMatch !== undefined &&
        input.dateMatch !== 'arrival' &&
        input.dateMatch !== 'any-night'
      )
        throw new Error('invalid');
      const hasStart = input.startDate !== undefined;
      const hasEnd = input.endDate !== undefined;
      if (hasStart !== hasEnd) throw new Error('invalid');
      const startDate = hasStart ? pricingDate(input.startDate) : undefined;
      const endDate = hasEnd ? pricingDate(input.endDate) : undefined;
      if (
        startDate !== undefined &&
        endDate !== undefined &&
        endDate <= startDate
      )
        throw new Error('invalid');
      const days = weekdays(input.weekdays);
      return {
        kind: input.kind,
        priority,
        ...(input.dateMatch !== undefined
          ? { dateMatch: input.dateMatch }
          : {}),
        minimumNights: integer(input.minimumNights, 1, MAX_PRICING_NIGHTS),
        ...(startDate ? { startDate } : {}),
        ...(endDate ? { endDate } : {}),
        ...(days ? { weekdays: days } : {})
      };
    }
    case 'cleaning-fee': {
      onlyKeys(input, [
        'kind',
        'priority',
        'basis',
        'amountMinor',
        'occupancyBand'
      ]);
      if (input.basis !== 'per-stay' && input.basis !== 'per-night')
        throw new Error('invalid');
      const band =
        input.occupancyBand === undefined
          ? undefined
          : inputRecord(input.occupancyBand);
      if (band) {
        onlyKeys(band, ['minGuests', 'maxGuests']);
        if (band.minGuests === undefined) throw new Error('invalid');
      }
      const minGuests = band
        ? integer(band.minGuests, 0, MAX_PRICING_GUESTS)
        : undefined;
      const maxGuests =
        band?.maxGuests === undefined
          ? undefined
          : integer(band.maxGuests, 0, MAX_PRICING_GUESTS);
      if (
        minGuests !== undefined &&
        maxGuests !== undefined &&
        minGuests > maxGuests
      )
        throw new Error('invalid');
      return {
        kind: input.kind,
        priority,
        basis: input.basis,
        amountMinor: amount(input.amountMinor),
        ...(minGuests !== undefined ? { minGuests } : {}),
        ...(maxGuests !== undefined ? { maxGuests } : {})
      };
    }
    case 'occupancy-surcharge':
      onlyKeys(input, [
        'kind',
        'priority',
        'basis',
        'includedGuests',
        'amountMinor'
      ]);
      if (input.basis !== 'per-stay' && input.basis !== 'per-night')
        throw new Error('invalid');
      return {
        kind: input.kind,
        priority,
        basis: input.basis,
        includedGuests: integer(input.includedGuests, 0, MAX_PRICING_GUESTS),
        amountMinor: amount(input.amountMinor)
      };
    case 'pet-surcharge':
      onlyKeys(input, ['kind', 'priority', 'basis', 'amountMinor']);
      if (input.basis !== 'per-stay' && input.basis !== 'per-night')
        throw new Error('invalid');
      return {
        kind: input.kind,
        priority,
        basis: input.basis,
        amountMinor: amount(input.amountMinor)
      };
    case 'length-of-stay-discount':
      onlyKeys(input, ['kind', 'priority', 'minimumNights', 'basisPoints']);
      return {
        kind: input.kind,
        priority,
        minimumNights: integer(input.minimumNights, 1, MAX_PRICING_NIGHTS),
        basisPoints: integer(input.basisPoints, 1, 10_000)
      };
    case 'stay-discount-exclusion': {
      onlyKeys(input, ['kind', 'priority', 'startDate', 'endDate']);
      const startDate = pricingDate(input.startDate);
      const endDate = pricingDate(input.endDate);
      if (startDate >= endDate) throw new Error('invalid');
      return { kind: input.kind, priority, startDate, endDate };
    }
    case 'full-payment-discount': {
      const mode = input.mode;
      onlyKeys(input, [
        'kind',
        'priority',
        'mode',
        'amountMinor',
        'basisPoints'
      ]);
      if (mode === 'fixed-minor') {
        if (input.basisPoints !== undefined || input.amountMinor === undefined)
          throw new Error('invalid');
        return {
          kind: input.kind,
          priority,
          discountMode: mode,
          amountMinor: amount(input.amountMinor)
        };
      }
      if (mode === 'basis-points') {
        if (input.amountMinor !== undefined || input.basisPoints === undefined)
          throw new Error('invalid');
        return {
          kind: input.kind,
          priority,
          discountMode: mode,
          basisPoints: integer(input.basisPoints, 0, 10_000)
        };
      }
      throw new Error('invalid');
    }
    default:
      throw new Error('invalid');
  }
}

function pricingRules(value: unknown): readonly BookingNormalizedPricingRule[] {
  if (!Array.isArray(value) || value.length > MAX_PRICING_RULES)
    throw new Error('invalid');
  return Object.freeze(value.map(normalizePricingRule));
}

function pricingPlanCreate(
  value: BookingPricingPlanCreateInput
): BookingNormalizedPricingPlanCreateInput {
  const input = inputWithoutId(value);
  onlyKeys(input, ['resourceId', 'label', 'currency']);
  return {
    resourceId: opaque(input.resourceId, 36),
    label: opaque(input.label, 255),
    currency: currencyValue(input.currency)
  };
}

function pricingFacts(
  value: BookingPricingFactsInput
): BookingNormalizedPricingFacts {
  const input = inputRecord(value);
  onlyKeys(input, [
    'arrival',
    'departure',
    'adults',
    'children',
    'pets',
    'payment'
  ]);
  const arrival = pricingDate(input.arrival);
  const departure = pricingDate(input.departure);
  if (departure <= arrival) throw new Error('invalid');
  const adults = integer(input.adults, 0, MAX_PRICING_GUESTS);
  const children = integer(input.children, 0, MAX_PRICING_GUESTS - adults);
  const guests = adults + children;
  if (guests > MAX_PRICING_GUESTS) throw new Error('invalid');
  const pets = integer(input.pets, 0, 2);
  if (input.payment !== 'deposit' && input.payment !== 'full')
    throw new Error('invalid');
  return { arrival, departure, adults, children, pets, payment: input.payment };
}

function publicReservationPreparation(
  value: BookingPublicReservationPreparationInput,
  pricingPaymentMode: BookingPublicReservationPricingPaymentMode,
  publicHoldDurationSeconds: number
): BookingNormalizedPublicReservationPreparationInput {
  const input = inputRecord(value);
  onlyKeys(input, [
    'resourceId',
    'correlationId',
    'arrival',
    'departure',
    'adults',
    'children',
    'pets'
  ]);
  const correlationId = input.correlationId;
  if (
    typeof correlationId !== 'string' ||
    !PUBLIC_CORRELATION_ID.test(correlationId)
  )
    throw new Error('invalid');
  return Object.freeze({
    resourceId: opaque(input.resourceId, 36),
    correlationId,
    facts: pricingFacts({
      arrival: input.arrival,
      departure: input.departure,
      adults: input.adults,
      children: input.children,
      pets: input.pets,
      payment: pricingPaymentMode
    }),
    publicHoldDurationSeconds
  });
}

function publicReservationResumePreparation(
  value: BookingPublicReservationResumePreparationInput,
  pricingPaymentMode: BookingPublicReservationPricingPaymentMode,
  publicHoldDurationSeconds: number
) {
  const input = inputRecord(value);
  onlyKeys(input, [
    'resourceId',
    'correlationId',
    'arrival',
    'departure',
    'adults',
    'children',
    'pets',
    'resumeToken',
    'resumeLocale'
  ]);
  const base = publicReservationPreparation(
    {
      resourceId: input.resourceId,
      correlationId: input.correlationId,
      arrival: input.arrival,
      departure: input.departure,
      adults: input.adults,
      children: input.children,
      pets: input.pets
    },
    pricingPaymentMode,
    publicHoldDurationSeconds
  );
  return Object.freeze({
    ...base,
    resumeFlow: Object.freeze({
      token: resumeTokenMaterial(input.resumeToken),
      locale: resumeLocale(input.resumeLocale)
    })
  });
}

/** Map closed bearer-material parsing failures to the established 400 path. */
function resumeTokenMaterial(value: unknown) {
  try {
    return normalizeBookingPublicReservationResumeTokenMaterial(value);
  } catch {
    throw new Error('invalid');
  }
}

function resumeLocale(value: unknown): string {
  try {
    return normalizeBookingPublicReservationResumeLocale(value);
  } catch {
    throw new Error('invalid');
  }
}

function quoteIssue(
  value: BookingQuoteIssueInput
): BookingNormalizedQuoteIssueInput {
  const input = inputRecord(value);
  onlyKeys(input, ['resourceId', 'request', 'offerExpiresAt']);
  const offerExpiresAt =
    input.offerExpiresAt === undefined
      ? undefined
      : offerExpiry(input.offerExpiresAt);
  return {
    resourceId: opaque(input.resourceId, 36),
    facts: pricingFacts(input.request as BookingPricingFactsInput),
    ...(offerExpiresAt ? { offerExpiresAt } : {})
  };
}

function reservationPolicyInput(
  value:
    BookingReservationPolicyCreateInput | BookingReservationPolicyReplaceInput,
  mode: 'create' | 'replace'
): BookingNormalizedReservationPolicyInput {
  const input = inputRecord(value);
  onlyKeys(
    input,
    mode === 'create'
      ? [
          'resourceId',
          'label',
          'deposit',
          'balanceDue',
          'cancellation',
          'securityDeposit'
        ]
      : [
          'policyId',
          'label',
          'deposit',
          'balanceDue',
          'cancellation',
          'securityDeposit',
          'lockVersion'
        ]
  );
  const label = opaque(input.label, 255);
  const snapshot = {
    snapshotVersion:
      input.cancellation &&
      typeof input.cancellation === 'object' &&
      'mode' in input.cancellation &&
      input.cancellation.mode === 'retain-confirmation-deposit'
        ? BOOKING_RESERVATION_POLICY_SNAPSHOT_V3_VERSION
        : Object.hasOwn(input, 'securityDeposit')
          ? BOOKING_RESERVATION_POLICY_SNAPSHOT_V2_VERSION
          : BOOKING_RESERVATION_POLICY_SNAPSHOT_VERSION,
    id: 'policy',
    resourceId: 'resource',
    version: 1,
    label,
    deposit: input.deposit,
    balanceDue: input.balanceDue,
    cancellation: input.cancellation,
    ...(Object.hasOwn(input, 'securityDeposit')
      ? { securityDeposit: input.securityDeposit }
      : {})
  } satisfies Record<string, unknown>;
  if (!isBookingReservationPolicySnapshot(snapshot)) throw new Error('invalid');
  const deposit =
    snapshot.deposit.mode === 'none'
      ? { mode: 'none' as const }
      : snapshot.deposit.mode === 'fixed-minor'
        ? {
            mode: 'fixed-minor' as const,
            amountMinor: snapshot.deposit.amountMinor,
            dueWithinHours: snapshot.deposit.dueWithinHours
          }
        : {
            mode: 'basis-points' as const,
            basisPoints: snapshot.deposit.basisPoints,
            dueWithinHours: snapshot.deposit.dueWithinHours
          };
  const balanceDue =
    snapshot.balanceDue.mode === 'days-before-arrival'
      ? {
          mode: 'days-before-arrival' as const,
          daysBeforeArrival: snapshot.balanceDue.daysBeforeArrival
        }
      : { mode: snapshot.balanceDue.mode };
  const cancellation =
    snapshot.cancellation.mode !== 'tiered'
      ? { mode: snapshot.cancellation.mode }
      : {
          mode: 'tiered' as const,
          refundBasis: 'amount-paid' as const,
          tiers: snapshot.cancellation.tiers.map((tier) => ({
            minimumDaysBeforeArrival: tier.minimumDaysBeforeArrival,
            refundBasisPoints: tier.refundBasisPoints
          }))
        };
  const securityDeposit =
    'securityDeposit' in snapshot
      ? snapshot.securityDeposit.mode === 'none'
        ? { mode: 'none' as const }
        : {
            mode: 'fixed-minor' as const,
            amountMinor: snapshot.securityDeposit.amountMinor,
            collection: 'manual-on-arrival' as const,
            returnWithinDays: snapshot.securityDeposit.returnWithinDays
          }
      : undefined;
  return {
    label,
    deposit,
    balanceDue,
    cancellation,
    ...(securityDeposit ? { securityDeposit } : {})
  } satisfies BookingNormalizedReservationPolicyInput;
}

function holdCreate(
  value: BookingHoldCreateInput
): BookingNormalizedHoldCreateInput {
  const input = inputRecord(value);
  onlyKeys(input, ['quoteId', 'expiresAt']);
  return {
    quoteId: opaque(input.quoteId, 36),
    expiresAt: offerExpiry(input.expiresAt)
  };
}

function holdExtend(
  value: BookingHoldExtendInput
): BookingNormalizedHoldExtendInput {
  const input = inputRecord(value);
  onlyKeys(input, ['holdId', 'lockVersion', 'expiresAt']);
  return {
    holdId: opaque(input.holdId, 36),
    lockVersion: positive(input.lockVersion),
    expiresAt: offerExpiry(input.expiresAt)
  };
}

function holdMutation(value: BookingHoldMutationInput): {
  readonly holdId: string;
  readonly lockVersion: number;
} {
  const input = inputRecord(value);
  onlyKeys(input, ['holdId', 'lockVersion']);
  return {
    holdId: opaque(input.holdId, 36),
    lockVersion: positive(input.lockVersion)
  };
}

function intakeMutation(value: BookingReservationIntakeConfirmInput): {
  readonly intakeId: string;
  readonly lockVersion: number;
} {
  const input = inputRecord(value);
  onlyKeys(input, ['intakeId', 'lockVersion']);
  return {
    intakeId: opaque(input.intakeId, 36),
    lockVersion: positive(input.lockVersion)
  };
}

function reservationMutation(value: BookingReservationMutationInput): {
  readonly reservationId: string;
  readonly expectedVersion: number;
} {
  const input = inputRecord(value);
  onlyKeys(input, ['reservationId', 'expectedVersion']);
  return {
    reservationId: opaque(input.reservationId, 36),
    expectedVersion: positive(input.expectedVersion)
  };
}

function publicIntakeMutation(value: BookingPublicReservationConfirmInput): {
  readonly intakeId: string;
  readonly lockVersion: number;
  readonly correlationId: string;
  readonly protocolId:
    | typeof BOOKING_PUBLIC_RESERVATION_OPERATION_ID
    | typeof BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID;
} {
  const input = inputRecord(value);
  onlyKeys(input, ['intakeId', 'lockVersion', 'correlationId', 'protocolId']);
  const correlationId = input.correlationId;
  if (
    typeof correlationId !== 'string' ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u.test(correlationId)
  ) {
    throw new Error('invalid');
  }
  const protocolId =
    input.protocolId ?? BOOKING_PUBLIC_RESERVATION_OPERATION_ID;
  if (
    protocolId !== BOOKING_PUBLIC_RESERVATION_OPERATION_ID &&
    protocolId !== BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID
  )
    throw new Error('invalid');
  return {
    intakeId: opaque(input.intakeId, 36),
    lockVersion: positive(input.lockVersion),
    correlationId,
    protocolId
  };
}

function publicHandoffVerification(
  value: BookingPublicReservationHandoffVerificationInput
): {
  readonly proofId: string;
  readonly proofKind: typeof BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND;
  readonly protocolId:
    | typeof BOOKING_PUBLIC_RESERVATION_OPERATION_ID
    | typeof BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID;
  readonly correlationId: string;
} {
  const input = inputRecord(value);
  onlyKeys(input, ['proofId', 'proofKind', 'protocolId', 'correlationId']);
  const proofId = opaque(input.proofId, 36);
  const proofKind = input.proofKind;
  const protocolId = input.protocolId;
  const correlationId = input.correlationId;
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
      proofId
    ) ||
    proofKind !== BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND ||
    (protocolId !== BOOKING_PUBLIC_RESERVATION_OPERATION_ID &&
      protocolId !== BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID) ||
    typeof correlationId !== 'string' ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u.test(correlationId)
  ) {
    throw new Error('invalid');
  }
  return { proofId, proofKind, protocolId, correlationId };
}

function publicResumeHandoffVerification(
  value: BookingPublicReservationResumeHandoffVerificationInput
) {
  const input = inputRecord(value);
  onlyKeys(input, ['proofId', 'proofKind', 'protocolId', 'correlationId']);
  const proofId = opaque(input.proofId, 36);
  const correlationId = input.correlationId;
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
      proofId
    ) ||
    input.proofKind !== BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND ||
    input.protocolId !== BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID ||
    typeof correlationId !== 'string' ||
    !PUBLIC_CORRELATION_ID.test(correlationId)
  )
    throw new Error('invalid');
  return {
    proofId,
    proofKind: input.proofKind,
    protocolId: input.protocolId,
    correlationId
  };
}

function intakeBegin(value: BookingReservationIntakeBeginInput): {
  readonly holdId: string;
  readonly lockVersion: number;
} {
  const input = inputRecord(value);
  onlyKeys(input, ['holdId', 'lockVersion']);
  return {
    holdId: opaque(input.holdId, 36),
    lockVersion: positive(input.lockVersion)
  };
}

function intakePrepare(
  value: BookingReservationIntakePrepareInput,
  guestSnapshotId: string
) {
  const input = inputRecord(value);
  onlyKeys(input, [
    'intakeId',
    'lockVersion',
    'partyId',
    'partyVersion',
    'guestSnapshot',
    'legalReceipts',
    'specialWishes'
  ]);
  const intakeId = opaque(input.intakeId, 36);
  const lockVersion = positive(input.lockVersion);
  const partyId = opaque(input.partyId, 120);
  const partyVersion = positive(input.partyVersion);
  if (
    !isBookingGuestIntakeInput(input.guestSnapshot) ||
    input.guestSnapshot.partyId !== partyId ||
    input.guestSnapshot.partyVersion !== partyVersion ||
    !Array.isArray(input.legalReceipts) ||
    input.legalReceipts.length < 1 ||
    input.legalReceipts.length > 8 ||
    !input.legalReceipts.every(isBookingLegalReceiptSnapshot)
  ) {
    throw new Error('invalid');
  }
  const specialWishes =
    input.specialWishes === undefined
      ? undefined
      : normalizeBookingSpecialWishes(input.specialWishes);
  const guestInput = Object.freeze({
    partyId: input.guestSnapshot.partyId,
    partyVersion: input.guestSnapshot.partyVersion,
    preferredLocale: input.guestSnapshot.preferredLocale,
    givenName: input.guestSnapshot.givenName,
    familyName: input.guestSnapshot.familyName,
    email: input.guestSnapshot.email,
    phone: input.guestSnapshot.phone,
    address: Object.freeze({ ...input.guestSnapshot.address })
  });
  const guest = createBookingGuestSnapshot({
    snapshotId: opaque(guestSnapshotId, 120),
    ...guestInput
  });
  const legal = input.legalReceipts.map((receipt) => {
    const serialized = serializeBookingLegalReceiptSnapshot(receipt);
    return rehydrateBookingLegalReceiptSnapshot(receipt, serialized.hash);
  });
  const correlationId = legal[0].receipt.correlationId;
  const requirementCodes = new Set<string>();
  const receiptIds = new Set<string>();
  const requestIds = new Set<string>();
  for (const legalReceipt of legal) {
    const receipt = legalReceipt.receipt;
    if (
      receipt.subjectId !== intakeId ||
      receipt.partyId !== partyId ||
      receipt.correlationId !== correlationId ||
      requirementCodes.has(legalReceipt.requirementCode) ||
      receiptIds.has(receipt.receiptId) ||
      requestIds.has(receipt.requestId)
    ) {
      throw new Error('invalid');
    }
    requirementCodes.add(legalReceipt.requirementCode);
    receiptIds.add(receipt.receiptId);
    requestIds.add(receipt.requestId);
  }
  const canonicalEvidence = canonicalizeBookingReservationIntakeValue({
    intakeId,
    lockVersion,
    partyId,
    partyVersion,
    guest: guestInput,
    legalReceipts: legal,
    ...(specialWishes === undefined ? {} : { specialWishes })
  });
  return {
    intakeId,
    lockVersion,
    partyId,
    partyVersion,
    guestSnapshot: guest,
    legalReceipts: Object.freeze(legal),
    ...(specialWishes === undefined ? {} : { specialWishes }),
    canonicalEvidence
  };
}

function protectedIntakeEvidence(value: unknown): readonly string[] {
  const input = inputRecord(value);
  onlyKeys(input, ['currentKey', 'activeKeys']);
  if (
    typeof input.currentKey !== 'string' ||
    !SHA256.test(input.currentKey) ||
    !Array.isArray(input.activeKeys) ||
    input.activeKeys.length < 1 ||
    input.activeKeys.length > 4 ||
    input.activeKeys.some(
      (item) => typeof item !== 'string' || !SHA256.test(item)
    ) ||
    input.activeKeys[0] !== input.currentKey ||
    new Set(input.activeKeys).size !== input.activeKeys.length
  )
    throw new Error('invalid');
  return Object.freeze([...input.activeKeys]);
}

function mapQuery<T>(value: BookingQuery<T>): BookingResult<T> {
  if (value.kind === 'ok')
    return { ok: true, status: 200, data: value.value, replayed: false };
  return value.kind === 'not-found'
    ? failure(404, 'not-found')
    : failure(503, 'unavailable');
}

function fingerprint(operation: string, value: object): string {
  const encoded = JSON.stringify(
    Object.fromEntries(
      Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
    )
  );
  return createHash('sha256')
    .update(
      `carlinacms.booking.command.v1\u0000${operation}\u0000${encoded}`,
      'utf8'
    )
    .digest('hex');
}

function failure<T>(
  status: 400 | 403 | 404 | 409 | 503,
  code:
    | 'invalid-input'
    | 'forbidden'
    | 'not-found'
    | 'conflict'
    | 'booking.changed_elsewhere'
    | 'unavailable'
): BookingResult<T> {
  const messages = {
    'invalid-input': 'Booking request is invalid.',
    forbidden: 'Booking administration is not permitted.',
    'not-found': 'Booking record was not found.',
    conflict: 'Booking request conflicts with current state.',
    'booking.changed_elsewhere':
      'Booking record changed after it was read. Read it again before retrying.',
    unavailable: 'Booking storage is unavailable.'
  } as const;
  return { ok: false, status, code, message: messages[code] };
}

function map<T>(value: BookingMutation<T>): BookingResult<T> {
  if (value.kind === 'ok') {
    return {
      ok: true,
      status: value.created ? 201 : 200,
      data: value.value,
      replayed: value.replayed
    };
  }
  if (value.kind === 'not-found') {
    return failure(404, 'not-found');
  }
  if (value.kind === 'conflict') {
    return failure(409, 'conflict');
  }
  if (value.kind === 'changed') {
    return failure(409, 'booking.changed_elsewhere');
  }
  return failure(503, 'unavailable');
}

function mapQuoteIssue(
  value: import('./contracts').BookingQuoteIssueMutation
): BookingResult<BookingQuoteIssueData> {
  if (value.kind === 'pricing-failure') {
    return { ok: true, status: 200, data: value.value, replayed: false };
  }
  return map(value);
}

export function createBookingAdminService(
  options: BookingServiceOptions
): BookingAdminService {
  if (options.repository && options.communication) {
    throw new TypeError(
      'Booking communication configuration cannot be combined with a custom repository.'
    );
  }
  const repository =
    options.repository ??
    createBookingRepository(options.database, {
      communication: options.communication
    });
  const getNow = options.clock ?? clock;
  const idFactory = options.idFactory ?? ids;
  const command = (
    operationId: string,
    requestId: unknown,
    actor: BookingActor,
    data: object
  ): BookingCommandContext => ({
    operationId,
    requestId: opaque(requestId, 128),
    requestHash: fingerprint(operationId, data),
    acceptedRequestHashes: Object.freeze([fingerprint(operationId, data)]),
    actor,
    now: validNow(getNow.now()),
    idFactory
  });
  const safe = async <T>(
    action: () => Promise<BookingResult<T>>
  ): Promise<BookingResult<T>> => {
    try {
      return await action();
    } catch (error) {
      if (error instanceof Error && error.message === 'forbidden') {
        return failure(403, 'forbidden');
      }
      if (error instanceof Error && error.message === 'invalid') {
        return failure(400, 'invalid-input');
      }
      return failure(503, 'unavailable');
    }
  };

  return Object.freeze({
    listResources: (_input, actor) =>
      safe(async () => {
        validActor(actor);
        const limit =
          _input?.limit === undefined
            ? 50
            : (() => {
                const value = positive(_input.limit);
                if (value > 100) throw new Error('invalid');
                return value;
              })();
        return {
          ok: true,
          status: 200,
          data: await repository.listResources(limit),
          replayed: false
        };
      }),
    readResource: (input, actor) =>
      safe(async () => {
        validActor(actor);
        const value = await repository.readResource(
          opaque(input?.resourceId, 36)
        );
        return value
          ? { ok: true, status: 200, data: value, replayed: false }
          : failure(404, 'not-found');
      }),
    listBlocks: (input, actor) =>
      safe(async () => {
        validActor(actor);
        const limit =
          input?.limit === undefined
            ? 100
            : (() => {
                const value = positive(input.limit);
                if (value > 250) throw new Error('invalid');
                return value;
              })();
        const value = await repository.listBlocks(
          opaque(input?.resourceId, 36),
          limit
        );
        return value
          ? { ok: true, status: 200, data: value, replayed: false }
          : failure(404, 'not-found');
      }),
    listPricingPlans: (input: BookingPricingPlanListInput, actor) =>
      safe(async () => {
        validActor(actor);
        const resourceId =
          input?.resourceId === undefined
            ? undefined
            : opaque(input.resourceId, 36);
        const limit =
          input?.limit === undefined
            ? 50
            : (() => {
                const value = positive(input.limit);
                if (value > 100) throw new Error('invalid');
                return value;
              })();
        return mapQuery(await repository.listPricingPlans(resourceId, limit));
      }),
    readPricingPlan: (input: BookingPricingPlanReadInput, actor) =>
      safe(async () => {
        validActor(actor);
        return mapQuery(
          await repository.readPricingPlan(opaque(input?.planId, 36))
        );
      }),
    createPricingPlanDraft: (
      input: BookingPricingPlanCreateInput,
      requestId,
      actor
    ) =>
      safe(async () => {
        validActor(actor);
        const value = pricingPlanCreate(input);
        return map(
          await repository.createPricingPlanDraft(
            value,
            command(
              'booking.pricing-plan.create-draft',
              requestId,
              actor,
              value
            )
          )
        );
      }),
    replacePricingPlanRules: (
      input: BookingPricingPlanReplaceRulesInput,
      requestId,
      actor
    ) =>
      safe(async () => {
        validActor(actor);
        const planId = opaque(input?.planId, 36);
        const lockVersion = positive(input?.lockVersion);
        const rules = pricingRules(input?.rules);
        return map(
          await repository.replacePricingPlanRules(
            planId,
            rules,
            lockVersion,
            command('booking.pricing-plan.replace-rules', requestId, actor, {
              planId,
              lockVersion,
              rules
            })
          )
        );
      }),
    previewPricingPlan: (input: BookingPricingPlanPreviewInput, actor) =>
      safe(async () => {
        validActor(actor);
        const planId = opaque(input?.planId, 36);
        const facts = pricingFacts(input?.request);
        return mapQuery(await repository.previewPricingPlan(planId, facts));
      }),
    publishPricingPlan: (
      input: BookingPricingPlanMutationInput,
      requestId,
      actor
    ) =>
      safe(async () => {
        validActor(actor);
        const planId = opaque(input?.planId, 36);
        const lockVersion = positive(input?.lockVersion);
        return map(
          await repository.publishPricingPlan(
            planId,
            lockVersion,
            command('booking.pricing-plan.publish', requestId, actor, {
              planId,
              lockVersion
            })
          )
        );
      }),
    retirePricingPlan: (
      input: BookingPricingPlanMutationInput,
      requestId,
      actor
    ) =>
      safe(async () => {
        validActor(actor);
        const planId = opaque(input?.planId, 36);
        const lockVersion = positive(input?.lockVersion);
        return map(
          await repository.retirePricingPlan(
            planId,
            lockVersion,
            command('booking.pricing-plan.retire', requestId, actor, {
              planId,
              lockVersion
            })
          )
        );
      }),
    listReservationPolicies: (input, actor) =>
      safe(async () => {
        validActor(actor);
        const resourceId =
          input?.resourceId === undefined
            ? undefined
            : opaque(input.resourceId, 36);
        const limit =
          input?.limit === undefined
            ? 50
            : (() => {
                const value = positive(input.limit);
                if (value > 100) throw new Error('invalid');
                return value;
              })();
        return mapQuery(
          await repository.listReservationPolicies(resourceId, limit)
        );
      }),
    readReservationPolicy: (input, actor) =>
      safe(async () => {
        validActor(actor);
        return mapQuery(
          await repository.readReservationPolicy(opaque(input?.policyId, 36))
        );
      }),
    createReservationPolicyDraft: (
      input: BookingReservationPolicyCreateInput,
      requestId,
      actor
    ) =>
      safe(async () => {
        validActor(actor);
        const resourceId = opaque(input?.resourceId, 36);
        const value = reservationPolicyInput(input, 'create');
        return map(
          await repository.createReservationPolicyDraft(
            resourceId,
            value,
            command(
              'booking.reservation-policy.create-draft',
              requestId,
              actor,
              { resourceId, ...value }
            )
          )
        );
      }),
    replaceReservationPolicy: (
      input: BookingReservationPolicyReplaceInput,
      requestId,
      actor
    ) =>
      safe(async () => {
        validActor(actor);
        const policyId = opaque(input?.policyId, 36);
        const lockVersion = positive(input?.lockVersion);
        const value = reservationPolicyInput(input, 'replace');
        return map(
          await repository.replaceReservationPolicy(
            policyId,
            value,
            lockVersion,
            command('booking.reservation-policy.replace', requestId, actor, {
              policyId,
              lockVersion,
              ...value
            })
          )
        );
      }),
    publishReservationPolicy: (
      input: BookingReservationPolicyMutationInput,
      requestId,
      actor
    ) =>
      safe(async () => {
        validActor(actor);
        const policyId = opaque(input?.policyId, 36);
        const lockVersion = positive(input?.lockVersion);
        return map(
          await repository.publishReservationPolicy(
            policyId,
            lockVersion,
            command('booking.reservation-policy.publish', requestId, actor, {
              policyId,
              lockVersion
            })
          )
        );
      }),
    retireReservationPolicy: (
      input: BookingReservationPolicyMutationInput,
      requestId,
      actor
    ) =>
      safe(async () => {
        validActor(actor);
        const policyId = opaque(input?.policyId, 36);
        const lockVersion = positive(input?.lockVersion);
        return map(
          await repository.retireReservationPolicy(
            policyId,
            lockVersion,
            command('booking.reservation-policy.retire', requestId, actor, {
              policyId,
              lockVersion
            })
          )
        );
      }),
    listQuotes: (input, actor) =>
      safe(async () => {
        validActor(actor);
        const limit =
          input?.limit === undefined
            ? 50
            : (() => {
                const value = positive(input.limit);
                if (value > 100) throw new Error('invalid');
                return value;
              })();
        return mapQuery(await repository.listQuotes(limit));
      }),
    readQuote: (input, actor) =>
      safe(async () => {
        validActor(actor);
        return mapQuery(await repository.readQuote(opaque(input?.quoteId, 36)));
      }),
    issueQuote: (input, requestId, actor) =>
      safe(async () => {
        validActor(actor);
        const value = quoteIssue(input);
        return mapQuoteIssue(
          await repository.issueQuote(
            value,
            command('booking.quote.issue', requestId, actor, value)
          )
        );
      }),
    listHolds: (input: BookingHoldListInput, actor) =>
      safe(async () => {
        validActor(actor);
        const resourceId =
          input?.resourceId === undefined
            ? undefined
            : opaque(input.resourceId, 36);
        const limit =
          input?.limit === undefined
            ? 100
            : (() => {
                const value = positive(input.limit);
                if (value > 250) throw new Error('invalid');
                return value;
              })();
        return mapQuery(await repository.listHolds(resourceId, limit));
      }),
    readHold: (input: BookingHoldReadInput, actor) =>
      safe(async () => {
        validActor(actor);
        return mapQuery(await repository.readHold(opaque(input?.holdId, 36)));
      }),
    createHold: (input: BookingHoldCreateInput, requestId, actor) =>
      safe(async () => {
        validActor(actor);
        const value = holdCreate(input);
        return map(
          await repository.createHold(
            value,
            command('booking.hold.create', requestId, actor, value)
          )
        );
      }),
    extendHold: (input: BookingHoldExtendInput, requestId, actor) =>
      safe(async () => {
        validActor(actor);
        const value = holdExtend(input);
        return map(
          await repository.extendHold(
            value,
            command('booking.hold.extend', requestId, actor, value)
          )
        );
      }),
    releaseHold: (input: BookingHoldMutationInput, requestId, actor) =>
      safe(async () => {
        validActor(actor);
        const value = holdMutation(input);
        return map(
          await repository.releaseHold(
            value.holdId,
            value.lockVersion,
            command('booking.hold.release', requestId, actor, value)
          )
        );
      }),
    listReservations: (input: BookingReservationListInput, actor) =>
      safe(async () => {
        validActor(actor);
        const resourceId =
          input?.resourceId === undefined
            ? undefined
            : opaque(input.resourceId, 36);
        const limit =
          input?.limit === undefined
            ? 100
            : (() => {
                const value = positive(input.limit);
                if (value > 250) throw new Error('invalid');
                return value;
              })();
        const before = reservationCursor(input?.before);
        return mapQuery(
          await repository.listReservations(resourceId, limit, before)
        );
      }),
    readReservation: (input: BookingReservationReadInput, actor) =>
      safe(async () => {
        validActor(actor);
        return mapQuery(
          await repository.readReservation(opaque(input?.reservationId, 36))
        );
      }),
    confirmReservation: (
      input: BookingReservationIntakeConfirmInput,
      requestId,
      actor
    ) =>
      safe(async () => {
        validActor(actor);
        const value = intakeMutation(input);
        return map(
          await repository.confirmReservation(
            value.intakeId,
            value.lockVersion,
            command('booking.reservation.confirm', requestId, actor, value)
          )
        );
      }),
    checkInReservation: (
      input: BookingReservationMutationInput,
      requestId,
      actor
    ) =>
      safe(async () => {
        validActor(actor);
        const value = reservationMutation(input);
        return map(
          await repository.transitionReservation(
            value.reservationId,
            value.expectedVersion,
            'checked-in',
            command('booking.reservation.check-in', requestId, actor, {
              reservationId: value.reservationId,
              expectedVersion: value.expectedVersion,
              target: 'checked-in'
            })
          )
        );
      }),
    completeReservation: (
      input: BookingReservationMutationInput,
      requestId,
      actor
    ) =>
      safe(async () => {
        validActor(actor);
        const value = reservationMutation(input);
        return map(
          await repository.transitionReservation(
            value.reservationId,
            value.expectedVersion,
            'completed',
            command('booking.reservation.complete', requestId, actor, {
              reservationId: value.reservationId,
              expectedVersion: value.expectedVersion,
              target: 'completed'
            })
          )
        );
      }),
    createResource: (input, requestId, actor) =>
      safe(async () => {
        validActor(actor);
        const value = resource(input);
        return map(
          await repository.createResource(
            value,
            command('booking.resource.create', requestId, actor, value)
          )
        );
      }),
    updateResource: (resourceId, input, lockVersion, requestId, actor) =>
      safe(async () => {
        validActor(actor);
        const value = resource(input);
        const id = opaque(resourceId, 36);
        const version = positive(lockVersion);
        return map(
          await repository.updateResource(
            id,
            value,
            version,
            command('booking.resource.update', requestId, actor, {
              resourceId: id,
              lockVersion: version,
              ...value
            })
          )
        );
      }),
    archiveResource: (resourceId, lockVersion, requestId, actor) =>
      safe(async () => {
        validActor(actor);
        const id = opaque(resourceId, 36);
        const version = positive(lockVersion);
        return map(
          await repository.archiveResource(
            id,
            version,
            command('booking.resource.archive', requestId, actor, {
              resourceId: id,
              lockVersion: version
            })
          )
        );
      }),
    createBlock: (input, requestId, actor) =>
      safe(async () => {
        validActor(actor);
        const value = block(input);
        return map(
          await repository.createBlock(
            value,
            command(
              'booking.availability-block.create',
              requestId,
              actor,
              value
            )
          )
        );
      }),
    releaseBlock: (resourceId, blockId, lockVersion, requestId, actor) =>
      safe(async () => {
        validActor(actor);
        const resourceIdValue = opaque(resourceId, 36);
        const blockIdValue = opaque(blockId, 36);
        const version = positive(lockVersion);
        return map(
          await repository.releaseBlock(
            resourceIdValue,
            blockIdValue,
            version,
            command('booking.availability-block.release', requestId, actor, {
              resourceId: resourceIdValue,
              blockId: blockIdValue,
              lockVersion: version
            })
          )
        );
      })
  } satisfies BookingAdminService);
}

/**
 * Server-only participant used by an installation coordinator after CRM and
 * Consent have independently created their durable records. It purposefully
 * has no public operation registration.
 */
export function createBookingReservationIntakeService(
  options: BookingReservationIntakeServiceOptions
): BookingReservationIntakeService {
  if (
    !options.evidenceProtector ||
    typeof options.evidenceProtector.protect !== 'function'
  ) {
    throw new TypeError(
      'A keyed Booking intake evidence protector is required.'
    );
  }
  if (options.repository && options.communication) {
    throw new TypeError(
      'Booking communication configuration cannot be combined with a custom repository.'
    );
  }
  const repository =
    options.repository ??
    createBookingRepository(options.database, {
      communication: options.communication
    });
  const getNow = options.clock ?? clock;
  const idFactory = options.idFactory ?? ids;
  const command = (
    operationId: string,
    requestId: unknown,
    actor: BookingSystemActor,
    data: object,
    acceptedData: readonly object[] = [data]
  ): BookingCommandContext => {
    const acceptedRequestHashes = Object.freeze(
      acceptedData.map((candidate) => fingerprint(operationId, candidate))
    );
    if (
      acceptedRequestHashes.length < 1 ||
      acceptedRequestHashes.length > 4 ||
      new Set(acceptedRequestHashes).size !== acceptedRequestHashes.length
    )
      throw new Error('invalid');
    return {
      operationId,
      requestId: opaque(requestId, 128),
      requestHash: acceptedRequestHashes[0],
      acceptedRequestHashes,
      actor,
      now: validNow(getNow.now()),
      idFactory
    };
  };
  const safe = async <T>(
    action: () => Promise<BookingResult<T>>
  ): Promise<BookingResult<T>> => {
    try {
      return await action();
    } catch (error) {
      if (error instanceof Error && error.message === 'forbidden')
        return failure(403, 'forbidden');
      if (error instanceof Error && error.message === 'invalid')
        return failure(400, 'invalid-input');
      return failure(503, 'unavailable');
    }
  };
  return Object.freeze({
    readReservationIntake: (input, actor) =>
      safe(async () => {
        validSystemActor(actor);
        return mapQuery(
          await repository.readReservationIntake(opaque(input?.intakeId, 36))
        );
      }),
    beginReservationIntake: (input, requestId, actor) =>
      safe(async () => {
        const systemActor = validSystemActor(actor);
        const value = intakeBegin(input);
        return map(
          await repository.beginReservationIntake(
            value.holdId,
            value.lockVersion,
            command(
              'booking.reservation-intake.begin',
              requestId,
              systemActor,
              value
            )
          )
        );
      }),
    prepareReservationIntake: (input, requestId, actor) =>
      safe(async () => {
        const systemActor = validSystemActor(actor);
        const normalized = intakePrepare(
          input,
          randomBytes(24).toString('base64url')
        );
        const evidenceFingerprints = protectedIntakeEvidence(
          await options.evidenceProtector.protect({
            purpose: 'reservation-intake-prepare',
            canonicalEvidence: normalized.canonicalEvidence
          })
        );
        const {
          canonicalEvidence: _canonicalEvidence,
          ...valueWithoutEvidence
        } = normalized;
        const value = Object.freeze({
          ...valueWithoutEvidence,
          evidenceFingerprints
        });
        const commandData = evidenceFingerprints.map((evidenceFingerprint) => ({
          intakeId: value.intakeId,
          lockVersion: value.lockVersion,
          partyId: value.partyId,
          partyVersion: value.partyVersion,
          evidenceFingerprint
        }));
        return map(
          await repository.prepareReservationIntake(
            value,
            command(
              'booking.reservation-intake.prepare',
              requestId,
              systemActor,
              commandData[0],
              commandData
            )
          )
        );
      }),
    confirmReservation: (input, requestId, actor) =>
      safe(async () => {
        const systemActor = validSystemActor(actor);
        const value = intakeMutation(input);
        return map(
          await repository.confirmReservation(
            value.intakeId,
            value.lockVersion,
            command(
              'booking.reservation-intake.confirm',
              requestId,
              systemActor,
              value
            )
          )
        );
      }),
    confirmPublicReservation: (input, requestId, actor) =>
      safe(async () => {
        const systemActor = validSystemActor(actor);
        const value = publicIntakeMutation(input);
        return map(
          await repository.confirmPublicReservation(
            value.intakeId,
            value.lockVersion,
            value.correlationId,
            value.protocolId,
            command(value.protocolId, requestId, systemActor, value)
          )
        );
      }),
    verifyPublicReservationHandoff: async (input, actor) => {
      try {
        validSystemActor(actor);
        return await repository.verifyPublicReservationHandoff(
          publicHandoffVerification(input)
        );
      } catch {
        // A malformed proof and an unavailable proof are deliberately the
        // same boolean to the public protocol verifier.
        return false;
      }
    }
  } satisfies BookingReservationIntakeService);
}

function publicReservationPreparationRequestId(correlationId: string): string {
  // Keep the receipt request key bounded even when the guard permits its
  // maximum correlation length. The digest is domain-separated and the raw
  // correlation remains in the command hash, never in a browser-controlled
  // operation identifier.
  const digest = createHash('sha256')
    .update(
      `carlinacms.booking.public-reservation.prepare\u0000${correlationId}`,
      'utf8'
    )
    .digest('hex');
  return `${BOOKING_PUBLIC_RESERVATION_PREPARATION_OPERATION_ID}:${digest}`;
}

/**
 * Server-only atomic public reservation preparation. The caller supplies
 * closed stay facts and a resource selected by trusted server composition;
 * actor, payment mode, hold TTL, IDs, and command identity belong here.
 */
export function createBookingPublicReservationPreparationService(
  options: BookingPublicReservationPreparationServiceOptions
): BookingPublicReservationPreparationService {
  const systemActor = validSystemActor(options.systemActor);
  const pricingPaymentMode = options.pricingPaymentMode;
  if (pricingPaymentMode !== 'deposit' && pricingPaymentMode !== 'full')
    throw new TypeError('A valid Booking pricing payment mode is required.');
  const publicHoldDurationSeconds = options.publicHoldDurationSeconds;
  if (
    !Number.isSafeInteger(publicHoldDurationSeconds) ||
    publicHoldDurationSeconds < 60 ||
    publicHoldDurationSeconds > 900
  ) {
    throw new TypeError(
      'The public Booking hold duration must be an integer between 60 and 900 seconds.'
    );
  }
  if (options.repository && options.communication) {
    throw new TypeError(
      'Booking communication configuration cannot be combined with a custom repository.'
    );
  }
  const repository =
    options.repository ??
    createBookingRepository(options.database, {
      communication: options.communication
    });
  const getNow = options.clock ?? clock;
  const idFactory = options.idFactory ?? ids;
  const safe = async <T>(
    action: () => Promise<BookingResult<T>>
  ): Promise<BookingResult<T>> => {
    try {
      return await action();
    } catch (error) {
      if (error instanceof Error && error.message === 'forbidden')
        return failure(403, 'forbidden');
      if (error instanceof Error && error.message === 'invalid')
        return failure(400, 'invalid-input');
      return failure(503, 'unavailable');
    }
  };
  return Object.freeze({
    preparePublicReservation: (input) =>
      safe(async () => {
        const value = publicReservationPreparation(
          input,
          pricingPaymentMode,
          publicHoldDurationSeconds
        );
        const commandData = {
          resourceId: value.resourceId,
          correlationId: value.correlationId,
          arrival: value.facts.arrival,
          departure: value.facts.departure,
          adults: value.facts.adults,
          children: value.facts.children,
          pets: value.facts.pets,
          pricingPaymentMode: value.facts.payment,
          publicHoldDurationSeconds: value.publicHoldDurationSeconds
        };
        const requestId = publicReservationPreparationRequestId(
          value.correlationId
        );
        const requestHash = fingerprint(
          BOOKING_PUBLIC_RESERVATION_PREPARATION_OPERATION_ID,
          commandData
        );
        const command: BookingCommandContext = {
          operationId: BOOKING_PUBLIC_RESERVATION_PREPARATION_OPERATION_ID,
          requestId: opaque(requestId, 128),
          requestHash,
          acceptedRequestHashes: Object.freeze([requestHash]),
          actor: systemActor,
          now: validNow(getNow.now()),
          idFactory
        };
        return map(await repository.preparePublicReservation(value, command));
      })
  } satisfies BookingPublicReservationPreparationService);
}

/**
 * Server-only quote-review/resume composition.  The token is deliberately
 * already transformed into purpose-separated keyed hash material by the
 * installation boundary before it reaches this service.
 */
export function createBookingPublicReservationResumeService(
  options: BookingPublicReservationPreparationServiceOptions
): BookingPublicReservationResumeService {
  const systemActor = validSystemActor(options.systemActor);
  if (
    options.pricingPaymentMode !== 'deposit' &&
    options.pricingPaymentMode !== 'full'
  )
    throw new TypeError('A valid Booking pricing payment mode is required.');
  if (
    !Number.isSafeInteger(options.publicHoldDurationSeconds) ||
    options.publicHoldDurationSeconds < 60 ||
    options.publicHoldDurationSeconds > 900
  ) {
    throw new TypeError(
      'The public Booking hold duration must be an integer between 60 and 900 seconds.'
    );
  }
  if (options.repository && options.communication)
    throw new TypeError(
      'Booking communication configuration cannot be combined with a custom repository.'
    );
  const repository =
    options.repository ??
    createBookingRepository(options.database, {
      communication: options.communication
    });
  const getNow = options.clock ?? clock;
  const idFactory = options.idFactory ?? ids;
  const safe = async <T>(
    action: () => Promise<BookingResult<T>>
  ): Promise<BookingResult<T>> => {
    try {
      return await action();
    } catch (error) {
      if (error instanceof Error && error.message === 'invalid')
        return failure(400, 'invalid-input');
      return failure(503, 'unavailable');
    }
  };
  return Object.freeze({
    preparePublicReservationResume: (input) =>
      safe(async () => {
        const value = publicReservationResumePreparation(
          input,
          options.pricingPaymentMode,
          options.publicHoldDurationSeconds
        );
        const requestId = publicReservationPreparationRequestId(
          value.correlationId
        );
        const requestHash = fingerprint(
          'booking.public-reservation.resume.prepare',
          {
            resourceId: value.resourceId,
            correlationId: value.correlationId,
            ...value.facts,
            resumeLocale: value.resumeFlow.locale
          }
        );
        return map(
          await repository.preparePublicReservation(value, {
            operationId: BOOKING_PUBLIC_RESERVATION_PREPARATION_OPERATION_ID,
            requestId: opaque(requestId, 128),
            requestHash,
            acceptedRequestHashes: Object.freeze([requestHash]),
            actor: systemActor,
            now: validNow(getNow.now()),
            idFactory
          })
        );
      }),
    resolvePublicReservationResume: (token, locale) =>
      safe(async () => {
        const result = await repository.resolvePublicReservationResumeFlow(
          resumeTokenMaterial(token),
          resumeLocale(locale)
        );
        return result.kind === 'ok'
          ? { ok: true, status: 200, data: result.value, replayed: false }
          : result.kind === 'not-found'
            ? failure(404, 'not-found')
            : failure(503, 'unavailable');
      }),
    resolvePublicReservationResumeCarrier: (carrier, locale) =>
      safe(async () => {
        if (!isBookingPublicReservationResumeCarrier(carrier))
          throw new Error('invalid');
        const result = await repository.resolvePublicReservationResumeCarrier(
          carrier,
          resumeLocale(locale)
        );
        return result.kind === 'ok'
          ? { ok: true, status: 200, data: result.value, replayed: false }
          : result.kind === 'not-found'
            ? failure(404, 'not-found')
            : failure(503, 'unavailable');
      }),
    recoverPublicReservationResumeCompletion: (token, locale, correlationId) =>
      safe(async () => {
        if (
          typeof correlationId !== 'string' ||
          !PUBLIC_CORRELATION_ID.test(correlationId)
        )
          throw new Error('invalid');
        const result =
          await repository.recoverPublicReservationResumeCompletion(
            resumeTokenMaterial(token),
            resumeLocale(locale),
            correlationId
          );
        return result.kind === 'ok'
          ? { ok: true, status: 200, data: result.value, replayed: true }
          : result.kind === 'not-found'
            ? failure(404, 'not-found')
            : failure(503, 'unavailable');
      }),
    verifyPublicReservationResumeHandoff: async (input, actor) => {
      try {
        validSystemActor(actor);
        return await repository.verifyPublicReservationResumeHandoff(
          publicResumeHandoffVerification(input)
        );
      } catch {
        return false;
      }
    },
    revokePublicReservationResume: (carrier, requestId) =>
      safe(async () => {
        if (!isBookingPublicReservationResumeCarrier(carrier))
          throw new Error('invalid');
        const id = opaque(requestId, 128);
        const requestHash = fingerprint(
          'booking.public-reservation.resume.revoke',
          { flowId: carrier.flowId, lockVersion: carrier.lockVersion }
        );
        return map(
          await repository.revokePublicReservationResumeFlow(carrier, {
            operationId: 'booking.public-reservation.resume.revoke',
            requestId: id,
            requestHash,
            acceptedRequestHashes: Object.freeze([requestHash]),
            actor: systemActor,
            now: validNow(getNow.now()),
            idFactory
          })
        );
      }),
    materializeExpiredPublicReservationResumes: async (limit = 100) =>
      repository.materializeExpiredPublicReservationResumeFlows(
        integer(limit, 1, 1_000)
      ),
    pruneTerminalPublicReservationResumes: async (
      retentionSeconds,
      limit = 100
    ) =>
      repository.pruneTerminalPublicReservationResumeFlows(
        integer(retentionSeconds, 3_600, 31_536_000),
        integer(limit, 1, 1_000)
      )
  } satisfies BookingPublicReservationResumeService);
}
