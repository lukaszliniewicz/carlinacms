import { fail } from '@sveltejs/kit';
import {
  BOOKING_PUBLIC_RESERVATION_BOUNDS,
  BOOKING_PUBLIC_RESERVATION_FORM_FIELDS,
  bookingPublicReservationLegalFieldName,
  type BookingPublicReservationFieldErrorCode
} from '../public';
import type { BookingPublicExtraField } from './public-route-options';

/**
 * The booking page's form handling: the bounds it keeps for the form's
 * presentation, the field errors it discloses from a 422, and the `fail()`
 * answers its actions return. Statuses and payload keys are the protocol and
 * change only through a package upgrade.
 */

const MACHINE_CODE = /^[a-z][a-z0-9._-]{0,63}$/u;
const FIELD_NAME = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/u;
// eslint-disable-next-line no-control-regex -- Intentional validator rejects control bytes; preserve the exact input grammar.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/u;
const MULTILINE_CONTROL =
  // eslint-disable-next-line no-control-regex -- Intentional validator rejects control bytes; preserve the exact input grammar.
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u;

const visibleFieldBounds = new Map<string, number>([
  [BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.arrival, 10],
  [BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.departure, 10],
  [BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.adults, 3],
  [BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.children, 3],
  [BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.pets, 1],
  [
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.givenName,
    BOOKING_PUBLIC_RESERVATION_BOUNDS.nameCharacters
  ],
  [
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.familyName,
    BOOKING_PUBLIC_RESERVATION_BOUNDS.nameCharacters
  ],
  [
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.email,
    BOOKING_PUBLIC_RESERVATION_BOUNDS.emailCharacters
  ],
  [
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.phone,
    BOOKING_PUBLIC_RESERVATION_BOUNDS.phoneCharacters
  ],
  [
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.streetAddress,
    BOOKING_PUBLIC_RESERVATION_BOUNDS.streetAddressCharacters
  ],
  [
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.postalCode,
    BOOKING_PUBLIC_RESERVATION_BOUNDS.postalCodeCharacters
  ],
  [
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.locality,
    BOOKING_PUBLIC_RESERVATION_BOUNDS.localityCharacters
  ],
  [
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.region,
    BOOKING_PUBLIC_RESERVATION_BOUNDS.regionCharacters
  ],
  [BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.countryCode, 2],
  [
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.specialWishes,
    BOOKING_PUBLIC_RESERVATION_BOUNDS.specialWishesCharacters
  ]
]);
const termsEvidenceField = bookingPublicReservationLegalFieldName(
  'terms',
  'evidence'
);
const visibleErrorFields = new Set([
  ...visibleFieldBounds.keys(),
  termsEvidenceField
]);

/**
 * The values one form keeps after a refusal and the field errors a 422 may
 * disclose, with the site's extra fields added.
 */
export interface BookingPublicFormPolicy {
  readonly bounds: ReadonlyMap<string, number>;
  readonly errorFields: ReadonlySet<string>;
}

export function bookingPublicFormPolicy(
  extraFields: readonly BookingPublicExtraField[]
): BookingPublicFormPolicy {
  if (extraFields.length === 0)
    return Object.freeze({
      bounds: visibleFieldBounds,
      errorFields: visibleErrorFields
    });
  const bounds = new Map(visibleFieldBounds);
  const errorFields = new Set(visibleErrorFields);
  for (const field of extraFields) {
    bounds.set(field.name, field.maxLength);
    errorFields.add(field.name);
  }
  return Object.freeze({ bounds, errorFields });
}

export function plainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null)
  );
}

export function routeLocaleMatches(
  entries: readonly { readonly name: string; readonly value: string }[],
  locale: string
): boolean {
  const matches = entries.filter(
    (entry) => entry.name === BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.locale
  );
  return matches.length === 1 && matches[0]?.value === locale;
}

export function responseIsSafeSuccess(response: Response): boolean {
  return response.status >= 200 && response.status <= 299;
}

/** The values a refused form keeps, and whether the terms were acknowledged. */
export interface BookingPublicPresentation {
  readonly values: Readonly<Record<string, string>>;
  readonly termsAcknowledged: boolean;
}

export function preservedFormPresentation(
  entries: readonly { readonly name: string; readonly value: string }[],
  bounds: ReadonlyMap<string, number>
): BookingPublicPresentation {
  const values: Record<string, string> = {};
  const duplicates = new Set<string>();
  let termsAcknowledged = false;
  for (const entry of entries) {
    if (entry.name === termsEvidenceField && entry.value === 'acknowledged') {
      termsAcknowledged = true;
      continue;
    }
    const maximum = bounds.get(entry.name);
    if (maximum === undefined || duplicates.has(entry.name)) continue;
    if (Object.prototype.hasOwnProperty.call(values, entry.name)) {
      delete values[entry.name];
      duplicates.add(entry.name);
      continue;
    }
    const control =
      entry.name === BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.specialWishes
        ? MULTILINE_CONTROL
        : CONTROL;
    if (entry.value.length <= maximum && !control.test(entry.value)) {
      values[entry.name] = entry.value;
    }
  }
  return Object.freeze({ values: Object.freeze(values), termsAcknowledged });
}

export async function disclosedFieldErrors(
  response: Response,
  errorFields: ReadonlySet<string>
): Promise<
  Readonly<Record<string, BookingPublicReservationFieldErrorCode>> | undefined
> {
  if (response.status !== 422) return undefined;
  let body: unknown;
  try {
    body = await response.clone().json();
  } catch {
    return undefined;
  }
  if (
    !plainObject(body) ||
    !plainObject(body.error) ||
    body.error.code !== 'validation_failed' ||
    !plainObject(body.error.fields)
  )
    return undefined;
  const fields: Record<string, BookingPublicReservationFieldErrorCode> = {};
  let undisclosedField = false;
  for (const [field, code] of Object.entries(body.error.fields)) {
    if (
      !FIELD_NAME.test(field) ||
      typeof code !== 'string' ||
      !MACHINE_CODE.test(code)
    ) {
      return undefined;
    }
    if (!errorFields.has(field)) {
      undisclosedField = true;
      continue;
    }
    fields[field] = code as BookingPublicReservationFieldErrorCode;
  }
  return undisclosedField || Object.keys(fields).length === 0
    ? undefined
    : Object.freeze(fields);
}

export function genericActionFailure(
  status: 400 | 429 | 503,
  presentation?: BookingPublicPresentation,
  retryIdempotencyKey?: string
) {
  return fail(status, {
    success: false as const,
    formError: status === 400 ? ('rejected' as const) : ('temporary' as const),
    ...(presentation ? presentation : {}),
    ...(retryIdempotencyKey ? { retryIdempotencyKey } : {})
  });
}

export function reportPublicActionUnavailable(
  stage: 'configuration' | 'guard-ports' | 'client-address' | 'guard'
) {
  // Fixed operational metadata only: never log the exception, request,
  // address, tokens, correlation, configuration values, or form fields.
  console.error(`[carlinacms.booking.public] unavailable at ${stage}`);
  return genericActionFailure(503);
}

function boundedRetryAfter(response: Response): string | undefined {
  const value = response.headers.get('retry-after');
  if (!value || !/^[1-9][0-9]{0,4}$/u.test(value)) return undefined;
  const seconds = Number(value);
  return seconds <= 86_400 ? String(seconds) : undefined;
}

export async function publicProtocolActionFailure(
  response: Response,
  errorFields: ReadonlySet<string>,
  presentation?: BookingPublicPresentation,
  setHeaders?: (headers: Record<string, string>) => void,
  retryIdempotencyKey?: string
) {
  const fieldErrors = await disclosedFieldErrors(response, errorFields);
  if (fieldErrors) {
    return fail(422, {
      success: false as const,
      fieldErrors,
      ...(presentation ? presentation : {})
    });
  }
  if (response.status === 429) {
    const retryAfter = boundedRetryAfter(response);
    if (retryAfter && setHeaders) setHeaders({ 'retry-after': retryAfter });
    return genericActionFailure(429, presentation);
  }
  // Only a released claim answers 503 with a retry time. The key of one that
  // could not be released is still held, so the form must not post it again.
  const released =
    response.status === 503 && response.headers.has('retry-after');
  return genericActionFailure(
    response.status === 503 ? 503 : 400,
    presentation,
    released ? retryIdempotencyKey : undefined
  );
}

/**
 * The same answer for the route's own headers: a 422's disclosed fields, a
 * bounded 429, a 400, and a 503 that keeps the key of a released claim.
 */
export function bookingPublicProtocolFailure(
  policy: BookingPublicFormPolicy,
  setHeaders?: (headers: Record<string, string>) => void
) {
  return (
    response: Response,
    presentation?: BookingPublicPresentation,
    retryIdempotencyKey?: string
  ) =>
    publicProtocolActionFailure(
      response,
      policy.errorFields,
      presentation,
      setHeaders,
      retryIdempotencyKey
    );
}
