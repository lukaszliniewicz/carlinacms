import type { BookingPublicCommercialTerms } from '../public/commercial-terms';
import type { BookingCommunicationPresentationFactory } from './communication-presentation';
import {
  enqueueDurableWorkInTransaction,
  type DrizzleTransactionLike
} from '@carlinacms/sveltekit/server/durable-work';
import {
  BOOKING_COMMUNICATION_LOCALES,
  assertBookingCommunicationTemplate,
  type BookingCommunicationVariableValues,
  type BookingCommunicationLocale,
  type BookingCommunicationRecipientKind,
  type BookingCommunicationTopic
} from './communication-contracts';
import { getBookingCommunicationTemplate } from './communication-catalogue';
import { renderBookingCommunication } from './communication-renderer';
import { bookingCommunicationDispatches } from './db-schema';
import type { BookingGuestSnapshot } from './reservation-intake';

/** The immutable contract version carried by every communication outbox job. */
export const BOOKING_COMMUNICATION_DISPATCH_CONTRACT_VERSION =
  'booking-communication-dispatch-v1' as const;

/** Stable owner identifier used by the shared durable-work substrate. */
export const BOOKING_COMMUNICATION_DURABLE_OWNER =
  'carlinacms.booking' as const;

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const EMAIL_ATOM = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]";
const EMAIL = new RegExp(
  `^${EMAIL_ATOM}+(?:\\.${EMAIL_ATOM}+)*@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$`,
  'u'
);
const DOMAIN =
  /^(?=.{1,191}$)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/u;
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u;
const BCP47 = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u;
const MAX_RETENTION_DAYS = 3_650;
const MILLISECONDS_PER_DAY = 86_400_000;

/** Installation-owned, server-only communication settings. */
export interface BookingCommunicationDispatchConfiguration {
  readonly internalRecipient: string;
  readonly internalLocale: BookingCommunicationLocale;
  readonly messageIdDomain: string;
  /** Explicit private snapshot retention; implicit retention is forbidden. */
  readonly retentionDays: number;
}

export type NormalizedBookingCommunicationDispatchConfiguration =
  BookingCommunicationDispatchConfiguration;

/** A fully rendered, recipient-bound immutable dispatch snapshot. */
export interface BookingCommunicationDispatchPlan {
  readonly id: string;
  readonly reservationId: string;
  readonly partyId: string;
  readonly topic: BookingCommunicationTopic;
  readonly recipientKind: BookingCommunicationRecipientKind;
  readonly recipient: string;
  readonly locale: BookingCommunicationLocale;
  readonly templateId: string;
  readonly templateVersion: number;
  readonly templateHash: string;
  readonly renderedSubject: string;
  readonly renderedText: string;
  readonly renderedHash: string;
  readonly messageId: string;
  readonly deduplicationKey: string;
  readonly correlationId: string;
  readonly payload: {
    readonly contractVersion: typeof BOOKING_COMMUNICATION_DISPATCH_CONTRACT_VERSION;
    readonly dispatchId: string;
  };
  readonly retentionExpiresAt: Date;
}

function hasExactKeys(
  value: Record<string, unknown>,
  keys: readonly string[]
): boolean {
  const expected = new Set(keys);
  const actual = Reflect.ownKeys(value);
  return (
    actual.length === keys.length &&
    actual.every((key) => typeof key === 'string' && expected.has(key)) &&
    actual.every((key) => {
      if (typeof key !== 'string') return false;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return (
        descriptor?.enumerable === true &&
        descriptor.get === undefined &&
        descriptor.set === undefined
      );
    })
  );
}

function plainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function validEmail(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 3 &&
    value.length <= 320 &&
    Buffer.byteLength(value, 'utf8') === value.length &&
    EMAIL.test(value)
  );
}

function validMessageIdDomain(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    Buffer.byteLength(value, 'utf8') === value.length &&
    DOMAIN.test(value)
  );
}

/** Validate and freeze installation communication settings once at composition time. */
export function normalizeBookingCommunicationDispatchConfiguration(
  input: unknown
): NormalizedBookingCommunicationDispatchConfiguration | undefined {
  if (input === undefined) return undefined;
  if (
    !plainRecord(input) ||
    !hasExactKeys(input, [
      'internalRecipient',
      'internalLocale',
      'messageIdDomain',
      'retentionDays'
    ])
  )
    throw new TypeError(
      'Booking communication configuration has unsupported fields.'
    );
  if (!validEmail(input.internalRecipient)) {
    throw new TypeError(
      'Booking communication internalRecipient must be an ASCII email address.'
    );
  }
  if (
    !(BOOKING_COMMUNICATION_LOCALES as readonly string[]).includes(
      input.internalLocale as string
    )
  ) {
    throw new TypeError(
      'Booking communication internalLocale must be de, en, or pl.'
    );
  }
  if (!validMessageIdDomain(input.messageIdDomain)) {
    throw new TypeError(
      'Booking communication messageIdDomain must be a strict DNS name.'
    );
  }
  const retentionDays = input.retentionDays;
  if (
    typeof retentionDays !== 'number' ||
    !Number.isSafeInteger(retentionDays) ||
    retentionDays < 1 ||
    retentionDays > MAX_RETENTION_DAYS
  ) {
    throw new TypeError(
      `Booking communication retentionDays must be an integer between 1 and ${MAX_RETENTION_DAYS}.`
    );
  }
  return Object.freeze({
    internalRecipient: input.internalRecipient,
    internalLocale: input.internalLocale as BookingCommunicationLocale,
    messageIdDomain: input.messageIdDomain.toLowerCase(),
    retentionDays
  });
}

/** Resolve an intake's BCP47-like locale against the closed DE/EN/PL catalogue. */
export function resolveBookingCommunicationLocale(
  value: unknown
): BookingCommunicationLocale {
  if (typeof value !== 'string' || !BCP47.test(value)) {
    throw new TypeError('Booking guest locale is invalid or unsupported.');
  }
  const primary = value.split('-', 1)[0]!.toLowerCase();
  if (primary === 'de' || primary === 'en' || primary === 'pl') return primary;
  throw new TypeError(
    'Booking guest locale is not supported by the communication catalogue.'
  );
}

function retentionExpiry(now: Date, retentionDays: number): Date {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new TypeError('Booking communication trusted time is invalid.');
  }
  const expiry = new Date(now.getTime() + retentionDays * MILLISECONDS_PER_DAY);
  if (
    !Number.isFinite(expiry.getTime()) ||
    expiry <= now ||
    expiry < new Date('1000-01-01T00:00:00.000Z') ||
    expiry > new Date('9999-12-31T23:59:59.999Z')
  ) {
    throw new TypeError(
      'Booking communication retention expiry is outside the database timestamp domain.'
    );
  }
  return expiry;
}

function stableIdentifier(value: unknown, field: string): string {
  if (typeof value !== 'string' || !IDENTIFIER.test(value)) {
    throw new TypeError(
      `Booking communication ${field} must be a bounded non-secret identifier.`
    );
  }
  return value;
}

function stableMessageId(dispatchId: string, domain: string): string {
  if (!UUID_V4.test(dispatchId))
    throw new TypeError('Booking communication dispatch id must be UUIDv4.');
  const value = `<booking.${dispatchId}@${domain}>`;
  if (value.length > 255)
    throw new TypeError('Booking communication Message-ID exceeds its bound.');
  return value;
}

export interface PlanBookingCommunicationDispatchesInput {
  readonly commercialTerms?: BookingPublicCommercialTerms;
  readonly presentation?: BookingCommunicationPresentationFactory;
  readonly reservationId: string;
  readonly partyId: string;
  readonly guest: BookingGuestSnapshot;
  readonly arrival: string;
  readonly departure: string;
  readonly resourceName: string;
  readonly guestCount: number;
  readonly now: Date;
  readonly dispatchIds: readonly [string, string];
  readonly configuration: NormalizedBookingCommunicationDispatchConfiguration;
}

function onePlan(
  input: PlanBookingCommunicationDispatchesInput,
  topic: BookingCommunicationTopic,
  recipientKind: BookingCommunicationRecipientKind,
  recipient: string,
  locale: BookingCommunicationLocale,
  dispatchId: string,
  guestName: string,
  guestEmail: string,
  retentionExpiresAt: Date
): BookingCommunicationDispatchPlan {
  const presentation = input.presentation?.(
    Object.freeze({
      topic,
      recipientKind,
      locale,
      ...(input.commercialTerms === undefined
        ? {}
        : { commercialTerms: input.commercialTerms })
    })
  );
  const template =
    presentation === undefined
      ? getBookingCommunicationTemplate(topic, locale, recipientKind)
      : assertBookingCommunicationTemplate(presentation.template);
  if (
    template.topic !== topic ||
    template.recipientKind !== recipientKind ||
    template.locale !== locale
  ) {
    throw new TypeError(
      'Booking communication presentation metadata mismatch.'
    );
  }
  const baseVariables: BookingCommunicationVariableValues =
    recipientKind === 'guest'
      ? {
          arrivalDate: input.arrival,
          departureDate: input.departure,
          guestCount: String(input.guestCount),
          guestName,
          reservationReference: input.reservationId,
          resourceName: input.resourceName
        }
      : {
          arrivalDate: input.arrival,
          departureDate: input.departure,
          guestCount: String(input.guestCount),
          guestEmail,
          guestName,
          reservationReference: input.reservationId,
          resourceName: input.resourceName
        };
  const additionalVariables = presentation?.additionalVariables;
  if (
    presentation !== undefined &&
    (!plainRecord(additionalVariables) ||
      !hasExactKeys(additionalVariables, Object.keys(additionalVariables)) ||
      Object.keys(additionalVariables).some((key) =>
        Object.hasOwn(baseVariables, key)
      ))
  ) {
    throw new TypeError(
      'Booking communication additional variables cannot replace base variables.'
    );
  }
  const rendered = renderBookingCommunication(
    template,
    presentation === undefined
      ? baseVariables
      : { ...baseVariables, ...additionalVariables }
  );
  const correlationId = `booking:${input.reservationId}`;
  const deduplicationKey = `booking:${input.reservationId}:${topic}`;
  stableIdentifier(correlationId, 'correlationId');
  stableIdentifier(deduplicationKey, 'deduplicationKey');
  return Object.freeze({
    id: dispatchId,
    reservationId: input.reservationId,
    partyId: input.partyId,
    topic,
    recipientKind,
    recipient,
    locale,
    templateId: rendered.metadata.templateId,
    templateVersion: rendered.metadata.templateVersion,
    templateHash: rendered.metadata.templateHash,
    renderedSubject: rendered.subject,
    renderedText: rendered.text,
    renderedHash: rendered.renderedHash,
    messageId: stableMessageId(dispatchId, input.configuration.messageIdDomain),
    deduplicationKey,
    correlationId,
    payload: Object.freeze({
      contractVersion: BOOKING_COMMUNICATION_DISPATCH_CONTRACT_VERSION,
      dispatchId
    }),
    retentionExpiresAt: new Date(retentionExpiresAt.getTime())
  });
}

/**
 * Build the exact two immutable dispatch snapshots for one confirmation.
 * This function has no database or provider side effects and intentionally
 * exposes only the minimal non-PII outbox payload.
 */
function planPair(
  input: PlanBookingCommunicationDispatchesInput,
  guestTopic: BookingCommunicationTopic,
  internalTopic: BookingCommunicationTopic
): readonly [
  BookingCommunicationDispatchPlan,
  BookingCommunicationDispatchPlan
] {
  if (!Array.isArray(input.dispatchIds) || input.dispatchIds.length !== 2) {
    throw new TypeError(
      'Booking communication requires exactly two dispatch ids.'
    );
  }
  stableIdentifier(input.reservationId, 'reservationId');
  stableIdentifier(input.partyId, 'partyId');
  if (!validEmail(input.guest.email))
    throw new TypeError('Booking guest email is invalid.');
  if (!Number.isSafeInteger(input.guestCount) || input.guestCount < 1) {
    throw new TypeError('Booking guest count is invalid.');
  }
  const guestLocale = resolveBookingCommunicationLocale(
    input.guest.preferredLocale
  );
  const guestName = `${input.guest.givenName} ${input.guest.familyName}`;
  const expiry = retentionExpiry(input.now, input.configuration.retentionDays);
  const plans = Object.freeze([
    onePlan(
      input,
      guestTopic,
      'guest',
      input.guest.email,
      guestLocale,
      input.dispatchIds[0],
      guestName,
      input.guest.email,
      expiry
    ),
    onePlan(
      input,
      internalTopic,
      'internal',
      input.configuration.internalRecipient,
      input.configuration.internalLocale,
      input.dispatchIds[1],
      guestName,
      input.guest.email,
      expiry
    )
  ] as const);
  return plans;
}

/** Plan guest and operator notices when a reservation becomes confirmed. */
export function planBookingCommunicationDispatches(
  input: PlanBookingCommunicationDispatchesInput
): readonly [
  BookingCommunicationDispatchPlan,
  BookingCommunicationDispatchPlan
] {
  return planPair(
    input,
    'reservation-confirmation',
    'reservation-internal-notification'
  );
}

/** Plan notices only after cancellation and inventory release are proven. */
export function planBookingCancellationCommunicationDispatches(
  input: PlanBookingCommunicationDispatchesInput
): readonly [
  BookingCommunicationDispatchPlan,
  BookingCommunicationDispatchPlan
] {
  return planPair(
    { ...input, presentation: undefined },
    'reservation-cancellation',
    'reservation-cancellation-internal-notification'
  );
}

/** Persist both snapshots and their durable jobs through the caller's transaction. */
export async function persistBookingCommunicationDispatches(
  transaction: DrizzleTransactionLike,
  plans: readonly [
    BookingCommunicationDispatchPlan,
    BookingCommunicationDispatchPlan
  ],
  now: Date
): Promise<void> {
  for (const plan of plans) {
    const queued = await enqueueDurableWorkInTransaction(
      transaction,
      {
        owner: BOOKING_COMMUNICATION_DURABLE_OWNER,
        topic: plan.topic,
        payload: plan.payload,
        payloadClassification: 'personal',
        deduplicationKey: plan.deduplicationKey,
        correlationId: plan.correlationId,
        availableAt: now,
        retentionExpiresAt: plan.retentionExpiresAt
      },
      { now: () => now }
    );
    if (queued.duplicate) {
      throw new Error(
        'Booking communication durable work unexpectedly duplicated during confirmation.'
      );
    }
    // The shared outbox currently persists DATETIME(0), while the Booking
    // dispatch column supports fractional seconds. Bind the dependent row to
    // the value read back from the database so both sides of the privacy and
    // delivery fence have one exact deadline on every supported engine.
    const persistedRetentionExpiresAt = new Date(
      queued.job.retentionExpiresAt.getTime()
    );
    await (transaction as any).insert(bookingCommunicationDispatches).values({
      id: plan.id,
      reservationId: plan.reservationId,
      partyId: plan.partyId,
      topic: plan.topic,
      recipientKind: plan.recipientKind,
      recipient: plan.recipient,
      locale: plan.locale,
      templateId: plan.templateId,
      templateVersion: plan.templateVersion,
      templateHash: plan.templateHash,
      renderedSubject: plan.renderedSubject,
      renderedText: plan.renderedText,
      renderedHash: plan.renderedHash,
      messageId: plan.messageId,
      deduplicationKey: plan.deduplicationKey,
      correlationId: plan.correlationId,
      outboxJobId: queued.job.id,
      dispatchState: 'queued',
      privacyState: 'active',
      privacyVersion: 1,
      retentionExpiresAt: persistedRetentionExpiresAt,
      createdAt: now
    });
  }
}
