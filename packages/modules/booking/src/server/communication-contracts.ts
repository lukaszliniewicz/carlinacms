import { createHash } from 'node:crypto';

/**
 * Booking communication topics are deliberately closed. Adding a lifecycle
 * topic is a product decision and must happen in its owning phase.
 */
export const BOOKING_COMMUNICATION_TOPICS = Object.freeze([
  'reservation-confirmation',
  'reservation-internal-notification',
  'payment-reminder',
  'payment-overdue-internal-notification',
  'reservation-cancellation',
  'reservation-cancellation-internal-notification',
  'arrival-instructions'
] as const);

export type BookingCommunicationTopic =
  (typeof BOOKING_COMMUNICATION_TOPICS)[number];

export const BOOKING_COMMUNICATION_RECIPIENT_KINDS = Object.freeze([
  'guest',
  'internal'
] as const);

export type BookingCommunicationRecipientKind =
  (typeof BOOKING_COMMUNICATION_RECIPIENT_KINDS)[number];

export const BOOKING_COMMUNICATION_LOCALES = Object.freeze([
  'de',
  'en',
  'pl'
] as const);
export type BookingCommunicationLocale =
  (typeof BOOKING_COMMUNICATION_LOCALES)[number];

export const BOOKING_COMMUNICATION_TEMPLATE_HASH_DOMAIN =
  'carlinacms.booking.communication.template.v1\u0000';
export const BOOKING_COMMUNICATION_RENDERED_HASH_DOMAIN =
  'carlinacms.booking.communication.rendered.v1\u0000';

/** Bounds are byte bounds, so multibyte UTF-8 text cannot bypass them. */
export const BOOKING_COMMUNICATION_MAX_TEMPLATE_ID_BYTES = 128;
export const BOOKING_COMMUNICATION_MAX_LOCALE_BYTES = 35;
export const BOOKING_COMMUNICATION_MAX_VARIABLES = 32;
export const BOOKING_COMMUNICATION_MAX_VARIABLE_NAME_BYTES = 64;
export const BOOKING_COMMUNICATION_MAX_VARIABLE_VALUE_BYTES = 2 * 1024;
export const BOOKING_COMMUNICATION_MAX_SUBJECT_BYTES = 255;
// MySQL/MariaDB TEXT is limited to 65,535 bytes. Keep the renderer's public
// contract aligned with the narrowest persisted representation.
export const BOOKING_COMMUNICATION_MAX_TEXT_BYTES = 65_535;
export const BOOKING_COMMUNICATION_MAX_HTML_BYTES = 65_535;
export const BOOKING_COMMUNICATION_MAX_METADATA_BYTES = 4 * 1024;
export const BOOKING_COMMUNICATION_MAX_RENDERED_CANONICAL_BYTES = 128 * 1024;

export type BookingCommunicationVariableValues = Readonly<
  Record<string, string>
>;

export interface BookingCommunicationTemplateMetadata {
  readonly templateId: string;
  readonly templateVersion: number;
  readonly locale: BookingCommunicationLocale;
  readonly topic: BookingCommunicationTopic;
  readonly recipientKind: BookingCommunicationRecipientKind;
  /** SHA-256 of the canonical source/template contract. */
  readonly templateHash: string;
  /** Explicit alias for integrations that call the same value a source hash. */
  readonly sourceHash: string;
  readonly variables: readonly string[];
}

export interface BookingCommunicationTemplate extends BookingCommunicationTemplateMetadata {
  readonly bodyFormat?: 'text-html-v1';
  readonly subjectTemplate: string;
  readonly textTemplate: string;
}

export interface BookingCommunicationTemplateInput {
  readonly templateId: string;
  readonly templateVersion: number;
  readonly locale: BookingCommunicationLocale;
  readonly topic: BookingCommunicationTopic;
  readonly recipientKind: BookingCommunicationRecipientKind;
  readonly variables: readonly string[];
  readonly bodyFormat?: 'text-html-v1';
  readonly subjectTemplate: string;
  readonly textTemplate: string;
  /** Optional integrity evidence. It is recomputed and must match when given. */
  readonly templateHash?: string;
  /** Optional alias for templateHash; both supplied values must agree. */
  readonly sourceHash?: string;
}

export interface BookingCommunicationTemplateExpectation {
  readonly templateId?: string;
  readonly templateVersion?: number;
  readonly locale?: BookingCommunicationLocale;
  readonly topic?: BookingCommunicationTopic;
  readonly recipientKind?: BookingCommunicationRecipientKind;
  readonly templateHash?: string;
  readonly sourceHash?: string;
}

export interface BookingRenderedCommunication {
  readonly metadata: BookingCommunicationTemplateMetadata;
  readonly subject: string;
  readonly text: string;
  readonly html?: string;
  readonly renderedHash: string;
}

export type BookingCommunicationContractErrorCode =
  | 'invalid-template'
  | 'invalid-template-metadata'
  | 'invalid-template-version'
  | 'invalid-template-locale'
  | 'invalid-template-topic'
  | 'invalid-template-recipient'
  | 'invalid-template-variables'
  | 'duplicate-variable'
  | 'invalid-variable-identifier'
  | 'invalid-placeholder'
  | 'unknown-placeholder'
  | 'unused-variable'
  | 'invalid-template-text'
  | 'template-too-large'
  | 'template-hash-mismatch'
  | 'invalid-variables'
  | 'missing-variable'
  | 'extra-variable'
  | 'invalid-variable-value'
  | 'template-metadata-mismatch'
  | 'invalid-rendered'
  | 'rendered-hash-mismatch';

export class BookingCommunicationContractError extends Error {
  readonly code: BookingCommunicationContractErrorCode;

  constructor(code: BookingCommunicationContractErrorCode, message: string) {
    super(message);
    this.name = 'BookingCommunicationContractError';
    this.code = code;
  }
}

const IDENTIFIER = /^[a-z][A-Za-z0-9_]*$/u;
const TEMPLATE_ID = /^[a-z][a-z0-9.-]*$/u;
const HASH = /^[0-9a-f]{64}$/u;
// eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
const SUBJECT_CONTROL = /[\u0000-\u001f\u007f-\u009f]/u;
// LF is the one permitted control character in plain-text bodies.
// eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
const BODY_CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u;
const URL = /(?:https?:\/\/|ftp:\/\/|mailto:|www\.)/iu;
const HTML_TAG = /<\/?[A-Za-z][^>]*>/u;
const PLACEHOLDER = /\{\{([a-z][A-Za-z0-9_]*)\}\}/gu;

export function fail(
  code: BookingCommunicationContractErrorCode,
  message: string
): never {
  throw new BookingCommunicationContractError(code, message);
}

function utf8Size(value: string): number {
  return Buffer.byteLength(value, 'utf8');
}

function hasLoneSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (next < 0xdc00 || next > 0xdfff) return true;
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

export function plainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exactKeys(
  value: Record<string, unknown>,
  allowed: readonly string[]
): boolean {
  const allowedSet = new Set(allowed);
  const ownKeys = Reflect.ownKeys(value);
  return (
    ownKeys.every((key) => typeof key === 'string' && allowedSet.has(key)) &&
    ownKeys.every((key) => {
      if (typeof key !== 'string') return false;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return (
        descriptor?.enumerable === true && !descriptor.get && !descriptor.set
      );
    })
  );
}

function nonEmptyBoundedText(
  value: unknown,
  maximumBytes: number,
  code: BookingCommunicationContractErrorCode,
  label: string,
  controls: RegExp
): value is string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.trim() !== value ||
    utf8Size(value) > maximumBytes ||
    hasLoneSurrogate(value) ||
    controls.test(value) ||
    URL.test(value) ||
    HTML_TAG.test(value)
  ) {
    fail(code, `${label} is invalid or exceeds its bound`);
  }
  return true;
}

function identifier(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    utf8Size(value) <= BOOKING_COMMUNICATION_MAX_VARIABLE_NAME_BYTES &&
    IDENTIFIER.test(value)
  );
}

function topicRecipient(
  topic: BookingCommunicationTopic
): BookingCommunicationRecipientKind {
  return topic === 'reservation-confirmation' ||
    topic === 'payment-reminder' ||
    topic === 'reservation-cancellation' ||
    topic === 'arrival-instructions'
    ? 'guest'
    : 'internal';
}

function isTopic(value: unknown): value is BookingCommunicationTopic {
  return (BOOKING_COMMUNICATION_TOPICS as readonly string[]).includes(
    value as string
  );
}

function isRecipient(
  value: unknown
): value is BookingCommunicationRecipientKind {
  return (BOOKING_COMMUNICATION_RECIPIENT_KINDS as readonly string[]).includes(
    value as string
  );
}

function isLocale(value: unknown): value is BookingCommunicationLocale {
  return (BOOKING_COMMUNICATION_LOCALES as readonly string[]).includes(
    value as string
  );
}

function templatePlaceholders(value: string): readonly string[] {
  const placeholders: string[] = [];
  let cursor = 0;
  for (const match of value.matchAll(PLACEHOLDER)) {
    const index = match.index ?? 0;
    if (/[{}]/u.test(value.slice(cursor, index))) {
      fail(
        'invalid-placeholder',
        'Template contains an invalid placeholder or brace.'
      );
    }
    const name = match[1];
    if (!name || !identifier(name))
      fail('invalid-variable-identifier', 'Placeholder identifier is invalid.');
    placeholders.push(name);
    cursor = index + match[0].length;
  }
  if (/[{}]/u.test(value.slice(cursor))) {
    fail(
      'invalid-placeholder',
      'Template contains an invalid placeholder or brace.'
    );
  }
  return placeholders;
}

function validateVariablesDeclaration(value: unknown): readonly string[] {
  if (
    !Array.isArray(value) ||
    value.length > BOOKING_COMMUNICATION_MAX_VARIABLES
  ) {
    fail(
      'invalid-template-variables',
      'Template variables must be a bounded array.'
    );
  }
  const result = [...value] as unknown[];
  const names: string[] = [];
  for (const item of result) {
    if (!identifier(item))
      fail(
        'invalid-variable-identifier',
        'Template variable identifier is invalid.'
      );
    if (names.includes(item))
      fail(
        'duplicate-variable',
        `Template variable "${item}" is declared more than once.`
      );
    names.push(item);
  }
  // Declaration order is not semantic, so canonicalize it before hashing.
  return Object.freeze(names.sort());
}

function validateTemplateSourceFields(input: Record<string, unknown>): {
  readonly variables: readonly string[];
  readonly subjectTemplate: string;
  readonly textTemplate: string;
} {
  const variables = validateVariablesDeclaration(input.variables);
  nonEmptyBoundedText(
    input.subjectTemplate,
    BOOKING_COMMUNICATION_MAX_SUBJECT_BYTES,
    'invalid-template-text',
    'Template subject',
    SUBJECT_CONTROL
  );
  nonEmptyBoundedText(
    input.textTemplate,
    BOOKING_COMMUNICATION_MAX_TEXT_BYTES,
    'invalid-template-text',
    'Template body',
    BODY_CONTROL
  );
  const subjectTemplate = input.subjectTemplate as string;
  const textTemplate = input.textTemplate as string;
  const used = [
    ...templatePlaceholders(subjectTemplate),
    ...templatePlaceholders(textTemplate)
  ];
  const usedSet = new Set(used);
  const declaredSet = new Set(variables);
  for (const placeholder of usedSet) {
    if (!declaredSet.has(placeholder)) {
      fail(
        'unknown-placeholder',
        `Template placeholder "${placeholder}" is not declared.`
      );
    }
  }
  for (const variable of declaredSet) {
    if (!usedSet.has(variable))
      fail('unused-variable', `Template variable "${variable}" is not used.`);
  }
  return { variables, subjectTemplate, textTemplate };
}

function canonicalTemplateSource(input: {
  readonly templateId: string;
  readonly templateVersion: number;
  readonly locale: BookingCommunicationLocale;
  readonly topic: BookingCommunicationTopic;
  readonly recipientKind: BookingCommunicationRecipientKind;
  readonly bodyFormat?: 'text-html-v1';
  readonly variables: readonly string[];
  readonly subjectTemplate: string;
  readonly textTemplate: string;
}): string {
  const canonical = {
    locale: input.locale,
    recipientKind: input.recipientKind,
    subjectTemplate: input.subjectTemplate,
    templateId: input.templateId,
    templateVersion: input.templateVersion,
    textTemplate: input.textTemplate,
    topic: input.topic,
    variables: [...input.variables].sort()
  };
  return JSON.stringify(
    Object.prototype.hasOwnProperty.call(input, 'bodyFormat')
      ? { ...canonical, bodyFormat: input.bodyFormat }
      : canonical
  );
}

function hash(domain: string, canonical: string): string {
  return createHash('sha256')
    .update(domain, 'utf8')
    .update(canonical, 'utf8')
    .digest('hex');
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

function templateSource(input: Record<string, unknown>): {
  readonly templateId: string;
  readonly templateVersion: number;
  readonly locale: BookingCommunicationLocale;
  readonly topic: BookingCommunicationTopic;
  readonly recipientKind: BookingCommunicationRecipientKind;
  readonly bodyFormat?: 'text-html-v1';
  readonly variables: readonly string[];
  readonly subjectTemplate: string;
  readonly textTemplate: string;
} {
  if (
    !exactKeys(input, [
      'templateId',
      'templateVersion',
      'locale',
      'topic',
      'recipientKind',
      'variables',
      'bodyFormat',
      'subjectTemplate',
      'textTemplate',
      'templateHash',
      'sourceHash'
    ])
  )
    fail(
      'invalid-template',
      'Template has unsupported or non-deterministic fields.'
    );
  const hasBodyFormat = Object.prototype.hasOwnProperty.call(
    input,
    'bodyFormat'
  );
  if (hasBodyFormat && input.bodyFormat !== 'text-html-v1') {
    fail('invalid-template', 'Template body format is unsupported.');
  }
  if (
    typeof input.templateId !== 'string' ||
    input.templateId.length === 0 ||
    utf8Size(input.templateId) > BOOKING_COMMUNICATION_MAX_TEMPLATE_ID_BYTES ||
    !TEMPLATE_ID.test(input.templateId) ||
    SUBJECT_CONTROL.test(input.templateId) ||
    hasLoneSurrogate(input.templateId)
  ) {
    fail('invalid-template-metadata', 'Template ID is invalid.');
  }
  if (
    typeof input.templateVersion !== 'number' ||
    !Number.isSafeInteger(input.templateVersion) ||
    input.templateVersion < 1 ||
    input.templateVersion > 2_147_483_647
  ) {
    fail('invalid-template-version', 'Template version is invalid.');
  }
  if (
    !isLocale(input.locale) ||
    utf8Size(input.locale) > BOOKING_COMMUNICATION_MAX_LOCALE_BYTES
  ) {
    fail('invalid-template-locale', 'Template locale is unsupported.');
  }
  if (!isTopic(input.topic))
    fail('invalid-template-topic', 'Template topic is unsupported.');
  if (!isRecipient(input.recipientKind))
    fail(
      'invalid-template-recipient',
      'Template recipient kind is unsupported.'
    );
  if (topicRecipient(input.topic) !== input.recipientKind) {
    fail(
      'invalid-template-recipient',
      'Template topic and recipient kind do not match.'
    );
  }
  const source = validateTemplateSourceFields(input);
  return {
    templateId: input.templateId,
    templateVersion: input.templateVersion,
    locale: input.locale,
    topic: input.topic,
    recipientKind: input.recipientKind,
    ...(hasBodyFormat
      ? { bodyFormat: input.bodyFormat as 'text-html-v1' }
      : {}),
    variables: source.variables,
    subjectTemplate: source.subjectTemplate,
    textTemplate: source.textTemplate
  };
}

function expectedHash(source: ReturnType<typeof templateSource>): string {
  return hash(
    BOOKING_COMMUNICATION_TEMPLATE_HASH_DOMAIN,
    canonicalTemplateSource(source)
  );
}

function validateSuppliedHash(
  input: Record<string, unknown>,
  computed: string
): void {
  const templateHash = input.templateHash;
  const sourceHash = input.sourceHash;
  if (
    templateHash !== undefined &&
    (typeof templateHash !== 'string' || !HASH.test(templateHash))
  ) {
    fail('template-hash-mismatch', 'Template hash is malformed.');
  }
  if (
    sourceHash !== undefined &&
    (typeof sourceHash !== 'string' || !HASH.test(sourceHash))
  ) {
    fail('template-hash-mismatch', 'Source hash is malformed.');
  }
  if (
    (templateHash !== undefined && templateHash !== computed) ||
    (sourceHash !== undefined && sourceHash !== computed) ||
    (templateHash !== undefined &&
      sourceHash !== undefined &&
      templateHash !== sourceHash)
  ) {
    fail(
      'template-hash-mismatch',
      'Template metadata hash does not match its source.'
    );
  }
}

/** Build a hash-verified, deeply immutable server template. */
export function createBookingCommunicationTemplate(
  input: BookingCommunicationTemplateInput
): BookingCommunicationTemplate {
  if (!plainRecord(input))
    fail('invalid-template', 'Template must be a plain record.');
  const source = templateSource(input);
  const templateHash = expectedHash(source);
  validateSuppliedHash(input, templateHash);
  const template = {
    ...source,
    templateHash,
    sourceHash: templateHash
  } satisfies BookingCommunicationTemplate;
  const metadataBytes = utf8Size(
    JSON.stringify({
      templateId: template.templateId,
      templateVersion: template.templateVersion,
      locale: template.locale,
      topic: template.topic,
      recipientKind: template.recipientKind,
      templateHash: template.templateHash,
      sourceHash: template.sourceHash,
      variables: template.variables
    })
  );
  if (metadataBytes > BOOKING_COMMUNICATION_MAX_METADATA_BYTES) {
    fail('template-too-large', 'Template metadata exceeds its bound.');
  }
  return freezeDeep(template);
}

/** Validate an immutable or rehydrated template and return a normalized copy. */
export function assertBookingCommunicationTemplate(
  value: unknown
): BookingCommunicationTemplate {
  if (!plainRecord(value))
    fail('invalid-template', 'Template must be a plain record.');
  return createBookingCommunicationTemplate(
    value as unknown as BookingCommunicationTemplateInput
  );
}

export function bookingCommunicationTemplateHash(
  template: BookingCommunicationTemplate
): string {
  return assertBookingCommunicationTemplate(template).templateHash;
}

export function isBookingCommunicationTopic(
  value: unknown
): value is BookingCommunicationTopic {
  return isTopic(value);
}

export function isBookingCommunicationRecipientKind(
  value: unknown
): value is BookingCommunicationRecipientKind {
  return isRecipient(value);
}

export function isBookingCommunicationLocale(
  value: unknown
): value is BookingCommunicationLocale {
  return isLocale(value);
}

export function bookingCommunicationTopicRecipientKind(
  topic: BookingCommunicationTopic
): BookingCommunicationRecipientKind {
  if (!isTopic(topic))
    fail('invalid-template-topic', 'Template topic is unsupported.');
  return topicRecipient(topic);
}

export function canonicalizeBookingCommunicationTemplate(
  template: BookingCommunicationTemplate
): string {
  const valid = assertBookingCommunicationTemplate(template);
  return canonicalTemplateSource(valid);
}

export function bookingCommunicationHash(
  domain: string,
  canonical: string
): string {
  if (
    domain !== BOOKING_COMMUNICATION_TEMPLATE_HASH_DOMAIN &&
    domain !== BOOKING_COMMUNICATION_RENDERED_HASH_DOMAIN
  ) {
    fail('invalid-template-metadata', 'Unsupported communication hash domain.');
  }
  nonEmptyBoundedText(
    canonical,
    BOOKING_COMMUNICATION_MAX_METADATA_BYTES,
    'template-too-large',
    'Canonical metadata',
    SUBJECT_CONTROL
  );
  return hash(domain, canonical);
}

/** Internal renderer helpers intentionally exported only through server exports. */
export const bookingCommunicationInternals = Object.freeze({
  BODY_CONTROL,
  HASH,
  HTML_TAG,
  PLACEHOLDER,
  SUBJECT_CONTROL,
  URL,
  canonicalTemplateSource,
  expectedHash,
  fail,
  freezeDeep,
  hasLoneSurrogate,
  hash,
  plainRecord,
  templatePlaceholders,
  topicRecipient,
  utf8Size
});
