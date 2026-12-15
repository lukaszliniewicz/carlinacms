import {
  isGuardedPublicProtocolContext,
  type OperationContext
} from '@carlinacms/sveltekit/server/operation-context';
import type {
  PublicProtocolDurableHandoffProof,
  PublicProtocolFormEntry
} from '@carlinacms/sveltekit/server/operations/public-protocol';
import type { OperationRegistration } from '@carlinacms/sveltekit/server/operations/registry';
import {
  BOOKING_PUBLIC_RESERVATION_COMPLETION_CODE,
  BOOKING_PUBLIC_RESERVATION_CONFIRM_FORM_FIELDS,
  BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_FORM_FIELDS,
  BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_LEGAL_FIELD_PARTS,
  BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS,
  BOOKING_PUBLIC_RESERVATION_OFFER_FORM_FIELDS,
  BOOKING_PUBLIC_RESERVATION_OFFER_COMPLETION_CODE,
  BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_COMPLETION_CODE,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_COMPLETION_CODE,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
  bookingPublicReservationLegalFieldName,
  type BookingPublicReservationConfirmIntent,
  type BookingPublicReservationCompletionCode,
  type BookingPublicReservationFieldErrorCode,
  type BookingPublicReservationIntent,
  type BookingPublicReservationOfferIntent,
  type BookingPublicReservationPolicy
} from '../public/contracts';
import {
  bookingPublicReservationConfirmOperation,
  bookingPublicReservationOfferOperation,
  bookingPublicReservationPreparePaymentDetailsOperation,
  bookingPublicReservationPaymentOperation,
  bookingPublicReservationSubmitOperation
} from '../public/definition';
import {
  parseBookingPublicReservationConfirmForm,
  parseBookingPublicReservationForm,
  parseBookingPublicReservationOfferForm
} from './public-reservation';
import {
  isBookingPublicReservationResumeCarrier,
  type BookingPublicReservationResumeCarrier
} from './public-reservation-resume';
import {
  isBookingPaymentCollectionSelection,
  type BookingPaymentCollectionSelection
} from './payment-collection';

export interface BookingPublicReservationOperationInput {
  /** Domain entries returned by the shared guard; transport fields are absent. */
  readonly entries: readonly PublicProtocolFormEntry[];
}

export interface BookingPublicReservationCommandContext {
  readonly correlationId: string;
  readonly idempotencyKey: string;
  /** Immutable server-owned first receipt timestamp from the public claim. */
  readonly receivedAt: string;
}

export interface BookingPublicReservationCompletion {
  /** Safe machine code only; no domain or provider message crosses the seam. */
  readonly code: BookingPublicReservationCompletionCode;
  /** Opaque proof consumed by the shared guard's durable-handoff verifier. */
  readonly durableHandoffProof: PublicProtocolDurableHandoffProof;
}

export type BookingPublicReservationSubmitResult =
  | { readonly ok: true; readonly data: BookingPublicReservationCompletion }
  | {
      readonly ok: false;
      /** Only bounded field errors may be returned to a public adapter. */
      readonly fields?: Readonly<
        Record<string, BookingPublicReservationFieldErrorCode>
      >;
    };

export interface BookingPublicReservationSubmitter {
  submit(
    intent: BookingPublicReservationIntent,
    context: BookingPublicReservationCommandContext
  ): Promise<BookingPublicReservationSubmitResult>;
}

export interface BookingPublicReservationOfferOperationInput {
  /** Domain entries returned by the shared guard; transport fields are absent. */
  readonly entries: readonly PublicProtocolFormEntry[];
  /** Optional server-only carrier for revoking the previous browser offer. */
  readonly previousCarrier?: BookingPublicReservationResumeCarrier;
}

export interface BookingPublicReservationOfferCompletion {
  readonly code: typeof BOOKING_PUBLIC_RESERVATION_OFFER_COMPLETION_CODE;
  readonly durableHandoffProof: PublicProtocolDurableHandoffProof;
}

export type BookingPublicReservationOfferResult =
  | {
      readonly ok: true;
      readonly data: BookingPublicReservationOfferCompletion;
    }
  | {
      readonly ok: false;
      readonly fields?: Readonly<
        Record<string, BookingPublicReservationFieldErrorCode>
      >;
    };

export interface BookingPublicReservationOfferSubmitter {
  submit(
    intent: BookingPublicReservationOfferIntent,
    context: BookingPublicReservationCommandContext,
    previousCarrier?: BookingPublicReservationResumeCarrier
  ): Promise<BookingPublicReservationOfferResult>;
}

export interface BookingPublicReservationOfferOperationBinding {
  readonly submitter: BookingPublicReservationOfferSubmitter;
  readonly isTransientFailure?: (cause: unknown) => boolean;
}

export type BookingPublicReservationOfferOperationBindingResolver = (
  input: BookingPublicReservationOfferOperationInput
) =>
  | BookingPublicReservationOfferOperationBinding
  | Promise<BookingPublicReservationOfferOperationBinding>;

export interface BookingPublicReservationOfferOperationOptions {
  readonly submitter?: BookingPublicReservationOfferSubmitter;
  readonly isTransientFailure?: (cause: unknown) => boolean;
  readonly resolveBinding?: BookingPublicReservationOfferOperationBindingResolver;
}

export interface BookingPublicReservationConfirmOperationInput {
  /** Domain entries returned by the shared guard; transport fields are absent. */
  readonly entries: readonly PublicProtocolFormEntry[];
  /** Required server-only carrier resolved from the HttpOnly resume cookie. */
  readonly carrier: BookingPublicReservationResumeCarrier;
}

export interface BookingPublicReservationConfirmCompletion {
  readonly code: BookingPublicReservationCompletionCode;
  readonly durableHandoffProof: PublicProtocolDurableHandoffProof;
}

export type BookingPublicReservationConfirmResult =
  | {
      readonly ok: true;
      readonly data: BookingPublicReservationConfirmCompletion;
    }
  | {
      readonly ok: false;
      readonly fields?: Readonly<
        Record<string, BookingPublicReservationFieldErrorCode>
      >;
    };

export interface BookingPublicReservationConfirmSubmitter {
  submit(
    intent: BookingPublicReservationConfirmIntent,
    context: BookingPublicReservationCommandContext,
    carrier: BookingPublicReservationResumeCarrier
  ): Promise<BookingPublicReservationConfirmResult>;
}

export interface BookingPublicReservationConfirmOperationBinding {
  readonly policy: BookingPublicReservationPolicy;
  readonly submitter: BookingPublicReservationConfirmSubmitter;
  readonly isTransientFailure?: (cause: unknown) => boolean;
}

export type BookingPublicReservationConfirmOperationBindingResolver = (
  input: BookingPublicReservationConfirmOperationInput
) =>
  | BookingPublicReservationConfirmOperationBinding
  | Promise<BookingPublicReservationConfirmOperationBinding>;

export interface BookingPublicReservationConfirmOperationOptions {
  readonly policy?: BookingPublicReservationPolicy;
  readonly submitter?: BookingPublicReservationConfirmSubmitter;
  readonly isTransientFailure?: (cause: unknown) => boolean;
  readonly resolveBinding?: BookingPublicReservationConfirmOperationBindingResolver;
}

export interface BookingPublicReservationPaymentOperationInput {
  /** Domain entries returned by the shared guard; this operation accepts none. */
  readonly entries: readonly PublicProtocolFormEntry[];
  /** Required server-only carrier resolved from the HttpOnly resume cookie. */
  readonly carrier: BookingPublicReservationResumeCarrier;
  /** Nominal installation policy resolved from the bounded browser choice. */
  readonly collection: BookingPaymentCollectionSelection;
}

/** Same browser details contract as confirmation, with a server-only carrier. */
export interface BookingPublicReservationPreparePaymentDetailsOperationInput {
  readonly entries: readonly PublicProtocolFormEntry[];
  readonly carrier: BookingPublicReservationResumeCarrier;
}

export interface BookingPublicReservationPreparePaymentDetailsCompletion {
  readonly code: typeof BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_COMPLETION_CODE;
  readonly durableHandoffProof: PublicProtocolDurableHandoffProof;
}

export type BookingPublicReservationPreparePaymentDetailsResult =
  | {
      readonly ok: true;
      readonly data: BookingPublicReservationPreparePaymentDetailsCompletion;
    }
  | {
      readonly ok: false;
      readonly fields?: Readonly<
        Record<string, BookingPublicReservationFieldErrorCode>
      >;
    };

export interface BookingPublicReservationPreparePaymentDetailsSubmitter {
  submit(
    intent: BookingPublicReservationConfirmIntent,
    context: BookingPublicReservationCommandContext,
    carrier: BookingPublicReservationResumeCarrier
  ): Promise<BookingPublicReservationPreparePaymentDetailsResult>;
}

export interface BookingPublicReservationPreparePaymentDetailsOperationBinding {
  readonly policy: BookingPublicReservationPolicy;
  readonly submitter: BookingPublicReservationPreparePaymentDetailsSubmitter;
  readonly isTransientFailure?: (cause: unknown) => boolean;
}

export type BookingPublicReservationPreparePaymentDetailsOperationBindingResolver =
  (
    input: BookingPublicReservationPreparePaymentDetailsOperationInput
  ) =>
    | BookingPublicReservationPreparePaymentDetailsOperationBinding
    | Promise<BookingPublicReservationPreparePaymentDetailsOperationBinding>;

export interface BookingPublicReservationPreparePaymentDetailsOperationOptions {
  readonly policy?: BookingPublicReservationPolicy;
  readonly submitter?: BookingPublicReservationPreparePaymentDetailsSubmitter;
  readonly isTransientFailure?: (cause: unknown) => boolean;
  readonly resolveBinding?: BookingPublicReservationPreparePaymentDetailsOperationBindingResolver;
}

export interface BookingPublicReservationPaymentCompletion {
  readonly code: typeof BOOKING_PUBLIC_RESERVATION_PAYMENT_COMPLETION_CODE;
  readonly durableHandoffProof: PublicProtocolDurableHandoffProof;
}

export type BookingPublicReservationPaymentResult =
  | {
      readonly ok: true;
      readonly data: BookingPublicReservationPaymentCompletion;
    }
  | { readonly ok: false };

export interface BookingPublicReservationPaymentSubmitter {
  submit(
    context: BookingPublicReservationCommandContext,
    carrier: BookingPublicReservationResumeCarrier,
    collection: BookingPaymentCollectionSelection
  ): Promise<BookingPublicReservationPaymentResult>;
}

export interface BookingPublicReservationPaymentOperationBinding {
  readonly submitter: BookingPublicReservationPaymentSubmitter;
  readonly isTransientFailure?: (cause: unknown) => boolean;
}

export type BookingPublicReservationPaymentOperationBindingResolver = (
  input: BookingPublicReservationPaymentOperationInput
) =>
  | BookingPublicReservationPaymentOperationBinding
  | Promise<BookingPublicReservationPaymentOperationBinding>;

export interface BookingPublicReservationPaymentOperationOptions {
  readonly submitter?: BookingPublicReservationPaymentSubmitter;
  readonly isTransientFailure?: (cause: unknown) => boolean;
  readonly resolveBinding?: BookingPublicReservationPaymentOperationBindingResolver;
}

/**
 * The installation-owned pair of the policy and callback used for one public
 * reservation invocation.  A binding is copied and frozen by the operation
 * adapter before it is used, so a lazy resolver cannot change the policy after
 * the submitter has been selected.
 */
export interface BookingPublicReservationOperationBinding {
  readonly policy: BookingPublicReservationPolicy;
  readonly submitter: BookingPublicReservationSubmitter;
  /**
   * Classifies only the exact error thrown by `submit`.  A literal `true`
   * allows the installation's public route to hand the same opaque error to
   * the shared retry protocol; all other outcomes remain terminal here.
   */
  readonly isTransientFailure?: (cause: unknown) => boolean;
}

/** Resolve an installation binding only when a trusted operation is invoked. */
export type BookingPublicReservationOperationBindingResolver = (
  input: BookingPublicReservationOperationInput
) =>
  | BookingPublicReservationOperationBinding
  | Promise<BookingPublicReservationOperationBinding>;

export interface BookingPublicReservationOperationOptions {
  readonly policy?: BookingPublicReservationPolicy;
  readonly submitter?: BookingPublicReservationSubmitter;
  /** Optional static classifier for the compatibility binding above. */
  readonly isTransientFailure?: (cause: unknown) => boolean;
  /**
   * Optional import-lazy binding.  It is deliberately resolved per invocation
   * so installation configuration is not loaded at registration time and the
   * selected policy always belongs to the selected submitter.
   */
  readonly resolveBinding?: BookingPublicReservationOperationBindingResolver;
}

// eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
const OPAQUE = /^[^\u0000-\u001f\u007f-\u009f]+$/u;
const PUBLIC_CORRELATION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u;
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const CANONICAL_UTC_TIMESTAMP =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;
const SAFE_FIELD_ERROR_CODES = new Set<BookingPublicReservationFieldErrorCode>([
  'required',
  'invalid',
  'out-of-range',
  'unknown-field',
  'duplicate',
  'mismatch',
  'control-character'
]);
const SAFE_FIELDS = new Set<string>([
  'form',
  ...Object.entries(BOOKING_PUBLIC_RESERVATION_FORM_FIELDS)
    .filter(([key]) => key !== 'legalPrefix')
    .map(([, value]) => value),
  ...BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS.flatMap((requirement) =>
    BOOKING_PUBLIC_RESERVATION_LEGAL_FIELD_PARTS.map((part) =>
      bookingPublicReservationLegalFieldName(requirement, part)
    )
  )
]);
const SAFE_OFFER_FIELDS = new Set<string>([
  'form',
  ...Object.values(BOOKING_PUBLIC_RESERVATION_OFFER_FORM_FIELDS)
]);
const SAFE_CONFIRM_FIELDS = new Set<string>([
  'form',
  ...Object.values(BOOKING_PUBLIC_RESERVATION_CONFIRM_FORM_FIELDS).filter(
    (field) =>
      field !== BOOKING_PUBLIC_RESERVATION_CONFIRM_FORM_FIELDS.legalPrefix
  ),
  ...BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS.flatMap((requirement) =>
    BOOKING_PUBLIC_RESERVATION_LEGAL_FIELD_PARTS.map((part) =>
      bookingPublicReservationLegalFieldName(requirement, part)
    )
  )
]);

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
  const actual = Object.keys(value);
  return (
    actual.length === expected.size && actual.every((key) => expected.has(key))
  );
}

function validOpaque(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    value.trim() === value &&
    OPAQUE.test(value)
  );
}

function canonicalUtcTimestamp(value: unknown): string | undefined {
  if (typeof value !== 'string' || !CANONICAL_UTC_TIMESTAMP.test(value))
    return undefined;
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime()) || timestamp.toISOString() !== value)
    return undefined;
  return timestamp.toISOString();
}

function safeFields(
  value:
    | Readonly<Record<string, BookingPublicReservationFieldErrorCode>>
    | undefined,
  allowedFields: ReadonlySet<string> = SAFE_FIELDS
):
  Readonly<Record<string, BookingPublicReservationFieldErrorCode>> | undefined {
  if (!value) return undefined;
  const entries = Object.entries(value);
  if (
    entries.length > 50 ||
    entries.some(
      ([key, code]) =>
        !allowedFields.has(key) || !SAFE_FIELD_ERROR_CODES.has(code)
    )
  ) {
    return undefined;
  }
  return Object.freeze(Object.fromEntries(entries));
}

function safeCompletion(
  value: unknown
): BookingPublicReservationCompletion | undefined {
  return safeCompletionFor(
    value,
    BOOKING_PUBLIC_RESERVATION_COMPLETION_CODE,
    BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
  ) as BookingPublicReservationCompletion | undefined;
}

function safeCompletionFor(
  value: unknown,
  expectedCode: string,
  expectedProofKind: string
):
  | {
      readonly code: string;
      readonly durableHandoffProof: PublicProtocolDurableHandoffProof;
    }
  | undefined {
  if (
    !plain(value) ||
    !exact(value, ['code', 'durableHandoffProof']) ||
    value.code !== expectedCode
  )
    return undefined;
  const proof = value.durableHandoffProof;
  if (
    !plain(proof) ||
    !exact(proof, ['id', 'kind']) ||
    typeof proof.id !== 'string' ||
    !UUID_V4.test(proof.id) ||
    proof.kind !== expectedProofKind
  )
    return undefined;
  return Object.freeze({
    code: value.code,
    durableHandoffProof: Object.freeze({ id: proof.id, kind: proof.kind })
  });
}

function trustedContextFor(
  context: OperationContext,
  operationId: string
): BookingPublicReservationCommandContext {
  if (
    !plain(context) ||
    !exact(context, ['surface', 'principal', 'idempotencyKey', 'receivedAt']) ||
    !plain(context.principal) ||
    !exact(context.principal, [
      'kind',
      'protocolId',
      'correlationId',
      'ipAddress'
    ]) ||
    context.surface !== 'public-protocol' ||
    context.principal.kind !== 'public-protocol' ||
    context.principal.protocolId !== operationId ||
    !isGuardedPublicProtocolContext(context) ||
    !context.idempotencyKey ||
    !PUBLIC_CORRELATION_ID.test(context.principal.correlationId) ||
    !validOpaque(context.idempotencyKey, 120) ||
    !canonicalUtcTimestamp(context.receivedAt)
  ) {
    throw new Error(
      'Booking public reservation requires a guarded public-protocol context.'
    );
  }
  return Object.freeze({
    correlationId: context.principal.correlationId,
    idempotencyKey: context.idempotencyKey,
    receivedAt: canonicalUtcTimestamp(context.receivedAt)!
  });
}

function trustedContext(
  context: OperationContext
): BookingPublicReservationCommandContext {
  return trustedContextFor(context, BOOKING_PUBLIC_RESERVATION_OPERATION_ID);
}

function validBinding(
  value: unknown
): value is BookingPublicReservationOperationBinding {
  if (!plain(value)) return false;
  const keys = Object.keys(value);
  const allowed = keys.includes('isTransientFailure')
    ? ['policy', 'submitter', 'isTransientFailure']
    : ['policy', 'submitter'];
  if (
    !exact(value, allowed) ||
    !value.policy ||
    typeof value.submitter !== 'object' ||
    value.submitter === null ||
    typeof (value.submitter as BookingPublicReservationSubmitter).submit !==
      'function' ||
    (value.isTransientFailure !== undefined &&
      typeof value.isTransientFailure !== 'function')
  ) {
    return false;
  }
  // Keep this explicit so a future change to `exact` cannot accidentally make
  // an inherited or otherwise surprising binding member part of the seam.
  return keys.every((key) => allowed.includes(key));
}

function immutableBinding(
  value: unknown
): BookingPublicReservationOperationBinding | undefined {
  if (!validBinding(value)) return undefined;
  return Object.freeze({
    policy: value.policy,
    submitter: value.submitter,
    ...(value.isTransientFailure !== undefined
      ? { isTransientFailure: value.isTransientFailure }
      : {})
  });
}

async function resolveOperationBinding(
  options: BookingPublicReservationOperationOptions,
  input: BookingPublicReservationOperationInput
): Promise<BookingPublicReservationOperationBinding | undefined> {
  try {
    if (options.resolveBinding !== undefined) {
      if (typeof options.resolveBinding !== 'function') return undefined;
      return immutableBinding(await options.resolveBinding(input));
    }
    return immutableBinding({
      policy: options.policy,
      submitter: options.submitter,
      ...(options.isTransientFailure !== undefined
        ? { isTransientFailure: options.isTransientFailure }
        : {})
    });
  } catch {
    return undefined;
  }
}

/**
 * Create the operation adapter without taking ownership of orchestration or
 * persistence. The installation callback resolves resource/quote/hold/party
 * and legal evidence identities server-side, then returns only a bounded code
 * and opaque durable handoff proof.
 */
export function createBookingPublicReservationOperationRegistration(
  options: BookingPublicReservationOperationOptions = {}
): OperationRegistration<
  BookingPublicReservationOperationInput,
  BookingPublicReservationSubmitResult
> {
  return {
    id: bookingPublicReservationSubmitOperation.id,
    handler: async (input, context) => {
      const commandContext = trustedContext(context);
      if (
        !plain(input) ||
        !exact(input, ['entries']) ||
        !Array.isArray(input.entries)
      ) {
        return Object.freeze({ ok: false as const });
      }
      const binding = await resolveOperationBinding(options, input);
      if (!binding) {
        // A profile that has not explicitly mounted public booking remains
        // safe and route-free; it cannot accidentally accept a request.
        return Object.freeze({ ok: false as const });
      }
      const parsed = parseBookingPublicReservationForm(
        input.entries,
        binding.policy
      );
      if (!parsed.ok)
        return Object.freeze({ ok: false as const, fields: parsed.fields });
      let result: BookingPublicReservationSubmitResult;
      try {
        result = await binding.submitter.submit(parsed.value, commandContext);
      } catch (cause) {
        // Provider/database failures stay inside the installation seam. The
        // route can turn this into the shared generic failure response.
        if (binding.isTransientFailure) {
          let transient: boolean;
          try {
            transient = binding.isTransientFailure(cause) === true;
          } catch {
            return Object.freeze({ ok: false as const });
          }
          if (transient) throw cause;
        }
        return Object.freeze({ ok: false as const });
      }
      if (!result || typeof result !== 'object')
        return Object.freeze({ ok: false as const });
      if (result.ok === false) {
        const fields = safeFields(result.fields);
        return Object.freeze(
          fields ? { ok: false as const, fields } : { ok: false as const }
        );
      }
      const data = safeCompletion(result.data);
      return data
        ? Object.freeze({ ok: true as const, data })
        : Object.freeze({ ok: false as const });
    }
  };
}

const RESUME_CARRIER_FIELDS = [
  'flowId',
  'resourceId',
  'quoteId',
  'quoteSnapshotHash',
  'holdId',
  'intakeId',
  'correlationId',
  'locale',
  'lockVersion'
] as const;

function validResumeCarrier(
  value: unknown
): value is BookingPublicReservationResumeCarrier {
  return (
    isBookingPublicReservationResumeCarrier(value) &&
    plain(value) &&
    exact(value, RESUME_CARRIER_FIELDS)
  );
}

function offerInput(
  value: unknown
): BookingPublicReservationOfferOperationInput | undefined {
  if (!plain(value) || !Array.isArray(value.entries)) return undefined;
  const hasPrevious = Object.hasOwn(value, 'previousCarrier');
  if (!exact(value, hasPrevious ? ['entries', 'previousCarrier'] : ['entries']))
    return undefined;
  if (
    hasPrevious &&
    value.previousCarrier !== undefined &&
    !validResumeCarrier(value.previousCarrier)
  ) {
    return undefined;
  }
  return value as unknown as BookingPublicReservationOfferOperationInput;
}

function confirmInput(
  value: unknown
): BookingPublicReservationConfirmOperationInput | undefined {
  if (
    !plain(value) ||
    !exact(value, ['entries', 'carrier']) ||
    !Array.isArray(value.entries)
  ) {
    return undefined;
  }
  return validResumeCarrier(value.carrier)
    ? (value as unknown as BookingPublicReservationConfirmOperationInput)
    : undefined;
}

function paymentInput(
  value: unknown
): BookingPublicReservationPaymentOperationInput | undefined {
  if (
    !plain(value) ||
    !exact(value, ['entries', 'carrier', 'collection']) ||
    !Array.isArray(value.entries) ||
    value.entries.length !== 0 ||
    !validResumeCarrier(value.carrier) ||
    !isBookingPaymentCollectionSelection(value.collection)
  ) {
    return undefined;
  }
  return value as unknown as BookingPublicReservationPaymentOperationInput;
}

function paymentDetailsInput(
  value: unknown
): BookingPublicReservationPreparePaymentDetailsOperationInput | undefined {
  if (
    !plain(value) ||
    !exact(value, ['entries', 'carrier']) ||
    !Array.isArray(value.entries)
  )
    return undefined;
  return validResumeCarrier(value.carrier)
    ? (value as unknown as BookingPublicReservationPreparePaymentDetailsOperationInput)
    : undefined;
}

function validOfferBinding(
  value: unknown
): value is BookingPublicReservationOfferOperationBinding {
  if (!plain(value)) return false;
  const keys = Object.keys(value);
  const allowed = keys.includes('isTransientFailure')
    ? ['submitter', 'isTransientFailure']
    : ['submitter'];
  return (
    exact(value, allowed) &&
    typeof value.submitter === 'object' &&
    value.submitter !== null &&
    typeof (value.submitter as BookingPublicReservationOfferSubmitter)
      .submit === 'function' &&
    (value.isTransientFailure === undefined ||
      typeof value.isTransientFailure === 'function')
  );
}

function immutableOfferBinding(
  value: unknown
): BookingPublicReservationOfferOperationBinding | undefined {
  if (!validOfferBinding(value)) return undefined;
  return Object.freeze({
    submitter: value.submitter,
    ...(value.isTransientFailure !== undefined
      ? { isTransientFailure: value.isTransientFailure }
      : {})
  });
}

async function resolveOfferBinding(
  options: BookingPublicReservationOfferOperationOptions,
  input: BookingPublicReservationOfferOperationInput
): Promise<BookingPublicReservationOfferOperationBinding | undefined> {
  try {
    if (options.resolveBinding !== undefined) {
      if (typeof options.resolveBinding !== 'function') return undefined;
      return immutableOfferBinding(await options.resolveBinding(input));
    }
    return immutableOfferBinding({
      submitter: options.submitter,
      ...(options.isTransientFailure !== undefined
        ? { isTransientFailure: options.isTransientFailure }
        : {})
    });
  } catch {
    return undefined;
  }
}

function validConfirmBinding(
  value: unknown
): value is BookingPublicReservationConfirmOperationBinding {
  if (!plain(value)) return false;
  const keys = Object.keys(value);
  const allowed = keys.includes('isTransientFailure')
    ? ['policy', 'submitter', 'isTransientFailure']
    : ['policy', 'submitter'];
  return (
    exact(value, allowed) &&
    value.policy !== undefined &&
    typeof value.submitter === 'object' &&
    value.submitter !== null &&
    typeof (value.submitter as BookingPublicReservationConfirmSubmitter)
      .submit === 'function' &&
    (value.isTransientFailure === undefined ||
      typeof value.isTransientFailure === 'function')
  );
}

function immutableConfirmBinding(
  value: unknown
): BookingPublicReservationConfirmOperationBinding | undefined {
  if (!validConfirmBinding(value)) return undefined;
  return Object.freeze({
    policy: value.policy,
    submitter: value.submitter,
    ...(value.isTransientFailure !== undefined
      ? { isTransientFailure: value.isTransientFailure }
      : {})
  });
}

async function resolveConfirmBinding(
  options: BookingPublicReservationConfirmOperationOptions,
  input: BookingPublicReservationConfirmOperationInput
): Promise<BookingPublicReservationConfirmOperationBinding | undefined> {
  try {
    if (options.resolveBinding !== undefined) {
      if (typeof options.resolveBinding !== 'function') return undefined;
      return immutableConfirmBinding(await options.resolveBinding(input));
    }
    return immutableConfirmBinding({
      policy: options.policy,
      submitter: options.submitter,
      ...(options.isTransientFailure !== undefined
        ? { isTransientFailure: options.isTransientFailure }
        : {})
    });
  } catch {
    return undefined;
  }
}

function validPaymentBinding(
  value: unknown
): value is BookingPublicReservationPaymentOperationBinding {
  if (!plain(value)) return false;
  const keys = Object.keys(value);
  const allowed = keys.includes('isTransientFailure')
    ? ['submitter', 'isTransientFailure']
    : ['submitter'];
  return (
    exact(value, allowed) &&
    typeof value.submitter === 'object' &&
    value.submitter !== null &&
    typeof (value.submitter as BookingPublicReservationPaymentSubmitter)
      .submit === 'function' &&
    (value.isTransientFailure === undefined ||
      typeof value.isTransientFailure === 'function')
  );
}

function immutablePaymentBinding(
  value: unknown
): BookingPublicReservationPaymentOperationBinding | undefined {
  if (!validPaymentBinding(value)) return undefined;
  return Object.freeze({
    submitter: value.submitter,
    ...(value.isTransientFailure !== undefined
      ? { isTransientFailure: value.isTransientFailure }
      : {})
  });
}

async function resolvePaymentBinding(
  options: BookingPublicReservationPaymentOperationOptions,
  input: BookingPublicReservationPaymentOperationInput
): Promise<BookingPublicReservationPaymentOperationBinding | undefined> {
  try {
    if (options.resolveBinding !== undefined) {
      if (typeof options.resolveBinding !== 'function') return undefined;
      return immutablePaymentBinding(await options.resolveBinding(input));
    }
    return immutablePaymentBinding({
      submitter: options.submitter,
      ...(options.isTransientFailure !== undefined
        ? { isTransientFailure: options.isTransientFailure }
        : {})
    });
  } catch {
    return undefined;
  }
}

function validPaymentDetailsBinding(
  value: unknown
): value is BookingPublicReservationPreparePaymentDetailsOperationBinding {
  if (!plain(value)) return false;
  const keys = Object.keys(value);
  const allowed = keys.includes('isTransientFailure')
    ? ['policy', 'submitter', 'isTransientFailure']
    : ['policy', 'submitter'];
  return (
    exact(value, allowed) &&
    value.policy !== undefined &&
    typeof value.submitter === 'object' &&
    value.submitter !== null &&
    typeof (
      value.submitter as BookingPublicReservationPreparePaymentDetailsSubmitter
    ).submit === 'function' &&
    (value.isTransientFailure === undefined ||
      typeof value.isTransientFailure === 'function')
  );
}

function immutablePaymentDetailsBinding(
  value: unknown
): BookingPublicReservationPreparePaymentDetailsOperationBinding | undefined {
  if (!validPaymentDetailsBinding(value)) return undefined;
  return Object.freeze({
    policy: value.policy,
    submitter: value.submitter,
    ...(value.isTransientFailure !== undefined
      ? { isTransientFailure: value.isTransientFailure }
      : {})
  });
}

async function resolvePaymentDetailsBinding(
  options: BookingPublicReservationPreparePaymentDetailsOperationOptions,
  input: BookingPublicReservationPreparePaymentDetailsOperationInput
): Promise<
  BookingPublicReservationPreparePaymentDetailsOperationBinding | undefined
> {
  try {
    if (options.resolveBinding !== undefined) {
      if (typeof options.resolveBinding !== 'function') return undefined;
      return immutablePaymentDetailsBinding(
        await options.resolveBinding(input)
      );
    }
    return immutablePaymentDetailsBinding({
      policy: options.policy,
      submitter: options.submitter,
      ...(options.isTransientFailure !== undefined
        ? { isTransientFailure: options.isTransientFailure }
        : {})
    });
  } catch {
    return undefined;
  }
}

/**
 * Register the Phase 5C stay-only offer operation. The installation owns the
 * atomic quote/hold/resume orchestration; this adapter owns only the guarded
 * browser contract and safe result seam.
 */
export function createBookingPublicReservationOfferOperationRegistration(
  options: BookingPublicReservationOfferOperationOptions = {}
): OperationRegistration<
  BookingPublicReservationOfferOperationInput,
  BookingPublicReservationOfferResult
> {
  return {
    id: bookingPublicReservationOfferOperation.id,
    handler: async (input, context) => {
      const commandContext = trustedContextFor(
        context,
        BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID
      );
      const parsedInput = offerInput(input);
      if (!parsedInput) return Object.freeze({ ok: false as const });
      const binding = await resolveOfferBinding(options, parsedInput);
      if (!binding) return Object.freeze({ ok: false as const });
      const parsed = parseBookingPublicReservationOfferForm(
        parsedInput.entries
      );
      if (!parsed.ok) {
        const fields = safeFields(parsed.fields, SAFE_OFFER_FIELDS);
        return Object.freeze(
          fields ? { ok: false as const, fields } : { ok: false as const }
        );
      }
      let result: BookingPublicReservationOfferResult;
      try {
        result = await binding.submitter.submit(
          parsed.value,
          commandContext,
          parsedInput.previousCarrier
        );
      } catch (cause) {
        if (binding.isTransientFailure) {
          let transient: boolean;
          try {
            transient = binding.isTransientFailure(cause) === true;
          } catch {
            return Object.freeze({ ok: false as const });
          }
          if (transient) throw cause;
        }
        return Object.freeze({ ok: false as const });
      }
      if (!result || typeof result !== 'object')
        return Object.freeze({ ok: false as const });
      if (result.ok === false) {
        const fields = safeFields(result.fields, SAFE_OFFER_FIELDS);
        return Object.freeze(
          fields ? { ok: false as const, fields } : { ok: false as const }
        );
      }
      const data = safeCompletionFor(
        result.data,
        BOOKING_PUBLIC_RESERVATION_OFFER_COMPLETION_CODE,
        BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND
      ) as BookingPublicReservationOfferCompletion | undefined;
      return data
        ? Object.freeze({ ok: true as const, data })
        : Object.freeze({ ok: false as const });
    }
  };
}

/**
 * Register the Phase 5C details-and-legal-evidence confirmation operation.
 * Dates, counts, quote/hold/intake identities, tokens, and amounts must be
 * supplied by the server-owned resume carrier rather than this form.
 */
export function createBookingPublicReservationConfirmOperationRegistration(
  options: BookingPublicReservationConfirmOperationOptions = {}
): OperationRegistration<
  BookingPublicReservationConfirmOperationInput,
  BookingPublicReservationConfirmResult
> {
  return {
    id: bookingPublicReservationConfirmOperation.id,
    handler: async (input, context) => {
      const commandContext = trustedContextFor(
        context,
        BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID
      );
      const parsedInput = confirmInput(input);
      if (!parsedInput) return Object.freeze({ ok: false as const });
      const binding = await resolveConfirmBinding(options, parsedInput);
      if (!binding) return Object.freeze({ ok: false as const });
      const parsed = parseBookingPublicReservationConfirmForm(
        parsedInput.entries,
        binding.policy
      );
      if (!parsed.ok) {
        const fields = safeFields(parsed.fields, SAFE_CONFIRM_FIELDS);
        return Object.freeze(
          fields ? { ok: false as const, fields } : { ok: false as const }
        );
      }
      let result: BookingPublicReservationConfirmResult;
      try {
        result = await binding.submitter.submit(
          parsed.value,
          commandContext,
          parsedInput.carrier
        );
      } catch (cause) {
        if (binding.isTransientFailure) {
          let transient: boolean;
          try {
            transient = binding.isTransientFailure(cause) === true;
          } catch {
            return Object.freeze({ ok: false as const });
          }
          if (transient) throw cause;
        }
        return Object.freeze({ ok: false as const });
      }
      if (!result || typeof result !== 'object')
        return Object.freeze({ ok: false as const });
      if (result.ok === false) {
        const fields = safeFields(result.fields, SAFE_CONFIRM_FIELDS);
        return Object.freeze(
          fields ? { ok: false as const, fields } : { ok: false as const }
        );
      }
      const data = safeCompletionFor(
        result.data,
        BOOKING_PUBLIC_RESERVATION_COMPLETION_CODE,
        BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
      ) as BookingPublicReservationConfirmCompletion | undefined;
      return data
        ? Object.freeze({ ok: true as const, data })
        : Object.freeze({ ok: false as const });
    }
  };
}

/**
 * Register the provider-neutral payment-start operation. No browser domain
 * fields are accepted: the branded resume carrier and nominal installation
 * collection policy are the only domain inputs.
 */
export function createBookingPublicReservationPaymentOperationRegistration(
  options: BookingPublicReservationPaymentOperationOptions = {}
): OperationRegistration<
  BookingPublicReservationPaymentOperationInput,
  BookingPublicReservationPaymentResult
> {
  return {
    id: bookingPublicReservationPaymentOperation.id,
    handler: async (input, context) => {
      const commandContext = trustedContextFor(
        context,
        BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID
      );
      const parsedInput = paymentInput(input);
      if (!parsedInput) return Object.freeze({ ok: false as const });
      const binding = await resolvePaymentBinding(options, parsedInput);
      if (!binding) return Object.freeze({ ok: false as const });
      let result: BookingPublicReservationPaymentResult;
      try {
        result = await binding.submitter.submit(
          commandContext,
          parsedInput.carrier,
          parsedInput.collection
        );
      } catch (cause) {
        if (binding.isTransientFailure) {
          let transient: boolean;
          try {
            transient = binding.isTransientFailure(cause) === true;
          } catch {
            return Object.freeze({ ok: false as const });
          }
          if (transient) throw cause;
        }
        return Object.freeze({ ok: false as const });
      }
      if (!plain(result)) return Object.freeze({ ok: false as const });
      if (result.ok === false) return Object.freeze({ ok: false as const });
      if (result.ok !== true || !exact(result, ['ok', 'data'])) {
        return Object.freeze({ ok: false as const });
      }
      const data = safeCompletionFor(
        result.data,
        BOOKING_PUBLIC_RESERVATION_PAYMENT_COMPLETION_CODE,
        BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND
      ) as BookingPublicReservationPaymentCompletion | undefined;
      return data
        ? Object.freeze({ ok: true as const, data })
        : Object.freeze({ ok: false as const });
    }
  };
}

/**
 * Payment-required preparation deliberately reuses the confirmation parser.
 * It is a separate operation because its successful durable handoff does not
 * authorize confirmation and its correlation is not the payment correlation.
 */
export function createBookingPublicReservationPreparePaymentDetailsOperationRegistration(
  options: BookingPublicReservationPreparePaymentDetailsOperationOptions = {}
): OperationRegistration<
  BookingPublicReservationPreparePaymentDetailsOperationInput,
  BookingPublicReservationPreparePaymentDetailsResult
> {
  return {
    id: bookingPublicReservationPreparePaymentDetailsOperation.id,
    handler: async (input, context) => {
      const commandContext = trustedContextFor(
        context,
        BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID
      );
      const parsedInput = paymentDetailsInput(input);
      if (!parsedInput) return Object.freeze({ ok: false as const });
      const binding = await resolvePaymentDetailsBinding(options, parsedInput);
      if (!binding) return Object.freeze({ ok: false as const });
      const parsed = parseBookingPublicReservationConfirmForm(
        parsedInput.entries,
        binding.policy
      );
      if (!parsed.ok) {
        const fields = safeFields(parsed.fields, SAFE_CONFIRM_FIELDS);
        return Object.freeze(
          fields ? { ok: false as const, fields } : { ok: false as const }
        );
      }
      let result: BookingPublicReservationPreparePaymentDetailsResult;
      try {
        result = await binding.submitter.submit(
          parsed.value,
          commandContext,
          parsedInput.carrier
        );
      } catch (cause) {
        if (binding.isTransientFailure) {
          try {
            if (binding.isTransientFailure(cause) === true) throw cause;
          } catch (classifierCause) {
            if (classifierCause === cause) throw cause;
          }
        }
        return Object.freeze({ ok: false as const });
      }
      if (!plain(result)) return Object.freeze({ ok: false as const });
      if (result.ok === false) {
        const fields = safeFields(result.fields, SAFE_CONFIRM_FIELDS);
        return Object.freeze(
          fields ? { ok: false as const, fields } : { ok: false as const }
        );
      }
      if (result.ok !== true || !exact(result, ['ok', 'data']))
        return Object.freeze({ ok: false as const });
      const data = safeCompletionFor(
        result.data,
        BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_COMPLETION_CODE,
        BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND
      ) as BookingPublicReservationPreparePaymentDetailsCompletion | undefined;
      return data
        ? Object.freeze({ ok: true as const, data })
        : Object.freeze({ ok: false as const });
    }
  };
}

export {
  bookingPublicReservationConfirmOperation,
  bookingPublicReservationOfferOperation,
  bookingPublicReservationPreparePaymentDetailsOperation,
  bookingPublicReservationPaymentOperation,
  bookingPublicReservationSubmitOperation
};
