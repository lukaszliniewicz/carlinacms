/** The existing, source-compatible mail request used by Contact and Auth. */
export interface MailDeliveryRequest {
  to: string;
  subject: string;
  text: string;
  replyTo?: string;
}

/**
 * A transactional mail request for durable dispatch.
 *
 * `idempotencyKey` and the caller-owned RFC `messageId` are stable correlation
 * values. SMTP does not guarantee deduplication from either value, and neither
 * is a delivery confirmation.
 */
export interface TransactionalMailDeliveryRequest extends MailDeliveryRequest {
  readonly from?: string;
  readonly html?: string;
  readonly idempotencyKey: string;
  readonly messageId: string;
}

/** The provider accepted the message for processing, not that it was delivered. */
export interface MailDeliveryResult {
  readonly acceptedAt: Date;
  readonly providerMessageReference?: string;
}

/** A sanitized SMTP delivery failure classification for durable dispatch. */
export class TransactionalMailDeliveryError extends Error {
  readonly outcome: 'retryable' | 'permanent' | 'uncertain';

  constructor(outcome: 'retryable' | 'permanent' | 'uncertain') {
    super('Transactional mail delivery failed.');
    this.name = 'TransactionalMailDeliveryError';
    this.outcome = outcome;
  }
}

/** What a durable worker tells a transactional send about its job. */
export interface TransactionalMailDeliveryOptions {
  /**
   * Aborts when the worker shuts down. An adapter that can cancel a request
   * that has not been accepted yet should; one that cannot (an SMTP command
   * in flight may still be accepted) refuses to start once it has aborted.
   */
  readonly signal?: AbortSignal;
}

/**
 * An adapter that supports both the legacy request and durable transactional
 * dispatch. The additive method remains optional so existing simple adapters
 * continue to compile and behave as before.
 */
export interface MailDeliveryAdapter {
  send(request: MailDeliveryRequest): Promise<unknown>;
  sendTransactional?(
    request: TransactionalMailDeliveryRequest,
    options?: TransactionalMailDeliveryOptions
  ): Promise<MailDeliveryResult>;
}

/** A mail adapter with the durable transactional capability available. */
export interface TransactionalMailDeliveryAdapter extends MailDeliveryAdapter {
  sendTransactional(
    request: TransactionalMailDeliveryRequest,
    options?: TransactionalMailDeliveryOptions
  ): Promise<MailDeliveryResult>;
}

export const MAIL_DELIVERY_MAX_ADDRESS_LENGTH = 320;
export const MAIL_DELIVERY_MAX_SUBJECT_LENGTH = 998;
export const MAIL_DELIVERY_MAX_TEXT_LENGTH = 100_000;
export const MAIL_DELIVERY_MAX_HTML_LENGTH = 100_000;
export const MAIL_DELIVERY_MAX_IDEMPOTENCY_KEY_LENGTH = 120;
export const MAIL_DELIVERY_MAX_MESSAGE_ID_LENGTH = 998;
export const MAIL_DELIVERY_MAX_PROVIDER_REFERENCE_LENGTH = 255;

// eslint-disable-next-line no-control-regex -- Header validation explicitly rejects control bytes.
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/u;
// Plain-text bodies may contain tab and CR/LF, but not other control bytes.
const BODY_CONTROL_CHARACTER =
  // eslint-disable-next-line no-control-regex -- This is the explicit forbidden-byte boundary.
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;
const RFC5322_ATOM = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]";
const RFC5322_DOT_ATOM = `${RFC5322_ATOM}+(?:\\.${RFC5322_ATOM}+)*`;
const RFC5322_DOMAIN_LABEL = '[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?';
const EMAIL_ADDRESS = new RegExp(
  `^${RFC5322_DOT_ATOM}@${RFC5322_DOMAIN_LABEL}(?:\\.${RFC5322_DOMAIN_LABEL})+$`,
  'u'
);
const MESSAGE_ID = new RegExp(
  `^<${RFC5322_DOT_ATOM}@${RFC5322_DOMAIN_LABEL}(?:\\.${RFC5322_DOMAIN_LABEL})*>$`,
  'u'
);
const IDEMPOTENCY_KEY = new RegExp(
  `^[A-Za-z0-9._:-]{8,${MAIL_DELIVERY_MAX_IDEMPOTENCY_KEY_LENGTH}}$`,
  'u'
);

function invalid(field: string): never {
  throw new TypeError(`Transactional mail request has an invalid ${field}.`);
}

function plainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function utf8Length(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function hasLoneSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (next < 0xdc00 || next > 0xdfff) return true;
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function requireAddress(
  value: unknown,
  field: string,
  required: boolean
): void {
  if (value === undefined && !required) return;
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > MAIL_DELIVERY_MAX_ADDRESS_LENGTH ||
    CONTROL_CHARACTER.test(value) ||
    !EMAIL_ADDRESS.test(value)
  )
    invalid(field);
}

function requireText(
  value: unknown,
  field: string,
  maximum: number,
  allowEmpty = false
): void {
  if (
    typeof value !== 'string' ||
    (!allowEmpty && value.length === 0) ||
    utf8Length(value) > maximum ||
    hasLoneSurrogate(value)
  )
    invalid(field);
}

/**
 * Validate the bounded wire contract before handing data to a provider.
 * Errors name only the invalid field and never echo request content.
 */
export function assertValidTransactionalMailDeliveryRequest(
  value: unknown
): asserts value is TransactionalMailDeliveryRequest {
  if (!plainObject(value)) invalid('request');
  requireAddress(value.to, 'to', true);
  requireAddress(value.from, 'from', false);
  requireAddress(value.replyTo, 'replyTo', false);
  requireText(value.subject, 'subject', MAIL_DELIVERY_MAX_SUBJECT_LENGTH);
  if (
    typeof value.subject === 'string' &&
    CONTROL_CHARACTER.test(value.subject)
  )
    invalid('subject');
  requireText(value.text, 'text', MAIL_DELIVERY_MAX_TEXT_LENGTH);
  if (typeof value.text === 'string' && BODY_CONTROL_CHARACTER.test(value.text))
    invalid('text');
  if ('html' in value) {
    requireText(value.html, 'html', MAIL_DELIVERY_MAX_HTML_LENGTH);
    if (
      typeof value.html === 'string' &&
      BODY_CONTROL_CHARACTER.test(value.html)
    )
      invalid('html');
  }
  if (
    typeof value.idempotencyKey !== 'string' ||
    !IDEMPOTENCY_KEY.test(value.idempotencyKey)
  )
    invalid('idempotencyKey');
  if (
    typeof value.messageId !== 'string' ||
    value.messageId.length === 0 ||
    value.messageId.length > MAIL_DELIVERY_MAX_MESSAGE_ID_LENGTH ||
    !MESSAGE_ID.test(value.messageId)
  )
    invalid('messageId');
}

/**
 * Keep provider references useful but bounded. An invalid provider reference
 * is omitted rather than surfaced as an adapter diagnostic.
 */
export function boundedProviderMessageReference(
  value: unknown
): string | undefined {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > MAIL_DELIVERY_MAX_PROVIDER_REFERENCE_LENGTH ||
    CONTROL_CHARACTER.test(value)
  )
    return undefined;
  return value;
}
