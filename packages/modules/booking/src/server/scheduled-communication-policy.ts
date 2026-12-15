import { validBookingLocalTime } from './booking-civil-time';
import type {
  BookingArrivalCommunicationPolicy,
  BookingPaymentCommunicationPolicy
} from './scheduled-communication-contracts';

const HASH = /^[0-9a-f]{64}$/u;
const URL_OR_HTML = /(?:https?:\/\/|www\.|<|>)/iu;

function policyError(): never {
  throw new TypeError('Booking scheduled communication policy is invalid.');
}
export function record(
  value: unknown,
  keys: readonly string[]
): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null) &&
    Reflect.ownKeys(value).length === keys.length &&
    keys.every((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return (
        descriptor?.enumerable === true &&
        descriptor.get === undefined &&
        descriptor.set === undefined
      );
    })
  );
}
function boundedText(
  value: unknown,
  max: number,
  required = true,
  allowLf = false
): value is string {
  return (
    typeof value === 'string' &&
    Buffer.byteLength(value, 'utf8') <= max &&
    (!required || value.trim().length > 0) &&
    !URL_OR_HTML.test(value) &&
    !Array.from(value).some((character) => {
      const code = character.codePointAt(0)!;
      return (
        code <= 9 || (code >= 11 && code <= 31) || (code >= 127 && code <= 159)
      );
    }) &&
    (allowLf || !value.includes('\n')) &&
    !value.includes('\r')
  );
}
function locales(
  value: unknown,
  max: number,
  allowLf: boolean
): value is Readonly<Record<'pl' | 'en' | 'de', string>> {
  return (
    record(value, ['pl', 'en', 'de']) &&
    ['pl', 'en', 'de'].every((locale) =>
      boundedText(value[locale], max, true, allowLf)
    )
  );
}
export function integer(
  value: unknown,
  min: number,
  max: number
): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= max
  );
}
function policyHeader(value: Record<string, unknown>): boolean {
  return (
    integer(value.policyVersion, 1, 4_294_967_295) &&
    typeof value.policyHash === 'string' &&
    HASH.test(value.policyHash)
  );
}
export function validateBookingPaymentCommunicationPolicy(
  value: unknown
): BookingPaymentCommunicationPolicy {
  if (
    !record(value, [
      'policyVersion',
      'policyHash',
      'reminderLeadSeconds',
      'overdueDelaySeconds',
      'paymentReference',
      'transferInstructions'
    ]) ||
    !policyHeader(value) ||
    !integer(value.reminderLeadSeconds, 3_600, 259_200) ||
    !integer(value.overdueDelaySeconds, 0, 259_200) ||
    !boundedText(value.paymentReference, 120) ||
    !locales(value.transferInstructions, 2_048, true)
  )
    policyError();
  return Object.freeze({
    policyVersion: value.policyVersion as number,
    policyHash: value.policyHash as string,
    reminderLeadSeconds: value.reminderLeadSeconds as number,
    overdueDelaySeconds: value.overdueDelaySeconds as number,
    paymentReference: value.paymentReference as string,
    transferInstructions: Object.freeze({
      pl: (value.transferInstructions as Record<'pl' | 'en' | 'de', string>).pl,
      en: (value.transferInstructions as Record<'pl' | 'en' | 'de', string>).en,
      de: (value.transferInstructions as Record<'pl' | 'en' | 'de', string>).de
    })
  });
}
export function validateBookingArrivalCommunicationPolicy(
  value: unknown
): BookingArrivalCommunicationPolicy {
  if (
    !record(value, [
      'policyVersion',
      'policyHash',
      'leadDays',
      'sendLocalTime',
      'checkInTime',
      'checkOutTime',
      'location',
      'contactPhone',
      'instructions',
      'keySafePin'
    ]) ||
    !policyHeader(value) ||
    !integer(value.leadDays, 0, 14) ||
    !validBookingLocalTime(value.sendLocalTime) ||
    !validBookingLocalTime(value.checkInTime) ||
    !validBookingLocalTime(value.checkOutTime) ||
    (value.leadDays === 0 &&
      String(value.sendLocalTime) >= String(value.checkInTime)) ||
    !locales(value.location, 2_048, false) ||
    !locales(value.instructions, 2_048, true) ||
    !boundedText(value.contactPhone, 80) ||
    !(value.keySafePin === null || boundedText(value.keySafePin, 64, false))
  )
    policyError();
  const location = value.location as Record<'pl' | 'en' | 'de', string>;
  const instructions = value.instructions as Record<'pl' | 'en' | 'de', string>;
  return Object.freeze({
    policyVersion: value.policyVersion as number,
    policyHash: value.policyHash as string,
    leadDays: value.leadDays as number,
    sendLocalTime: value.sendLocalTime as string,
    checkInTime: value.checkInTime as string,
    checkOutTime: value.checkOutTime as string,
    location: Object.freeze({
      pl: location.pl,
      en: location.en,
      de: location.de
    }),
    contactPhone: value.contactPhone as string,
    instructions: Object.freeze({
      pl: instructions.pl,
      en: instructions.en,
      de: instructions.de
    }),
    keySafePin: value.keySafePin as string | null
  });
}
