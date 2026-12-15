import { createHash, timingSafeEqual } from 'node:crypto';

import {
  GoogleCalendarIntegrationError,
  googleCalendarBounds,
  type GoogleCalendarNotificationExpectation,
  type VerifiedGoogleCalendarNotification
} from './contracts';
import { boundedString, exactKeys, plainRecord } from './validation';

const EXPECTATION_KEYS = new Set([
  'channelId',
  'channelTokenHash',
  'resourceId'
]);
const HASH = /^[0-9a-f]{64}$/u;
const MESSAGE_NUMBER = /^[1-9][0-9]*$/u;
const verifiedNotifications = new WeakSet<object>();

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function constantTimeEqual(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left, 'utf8');
  const rightBytes = Buffer.from(right, 'utf8');
  return (
    leftBytes.length === rightBytes.length &&
    timingSafeEqual(leftBytes, rightBytes)
  );
}

function requiredHeader(
  headers: Headers,
  name: string,
  maximum: number
): string {
  const value = headers.get(name);
  if (
    value === null ||
    value.length === 0 ||
    value.length > maximum ||
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    /[\u0000-\u001f\u007f]/u.test(value)
  ) {
    throw new GoogleCalendarIntegrationError('forbidden', false);
  }
  return value;
}

export function googleCalendarWatchTokenHash(channelToken: string): string {
  return sha256(
    boundedString(channelToken, googleCalendarBounds.watchTokenCharacters, {
      minimum: 32,
      token: true,
      config: true
    })
  );
}

/**
 * Validate Google channel identity only. A valid notification is still merely
 * a signal to enqueue an authenticated API sync; it contains no event fact.
 */
export function verifyGoogleCalendarNotification(
  headers: Headers,
  expectationValue: GoogleCalendarNotificationExpectation
): VerifiedGoogleCalendarNotification {
  if (!(headers instanceof Headers)) {
    throw new GoogleCalendarIntegrationError('invalid-request', false);
  }
  const expectation = plainRecord(expectationValue, true);
  exactKeys(expectation, EXPECTATION_KEYS, EXPECTATION_KEYS, true);
  const expectedChannelId = boundedString(
    expectation.channelId,
    googleCalendarBounds.watchIdCharacters,
    { token: true, config: true }
  );
  const expectedResourceId = boundedString(
    expectation.resourceId,
    googleCalendarBounds.watchResourceCharacters,
    { config: true }
  );
  const expectedTokenHash = boundedString(expectation.channelTokenHash, 64, {
    config: true
  });
  if (!HASH.test(expectedTokenHash)) {
    throw new GoogleCalendarIntegrationError('invalid-config', false);
  }
  const channelId = requiredHeader(
    headers,
    'x-goog-channel-id',
    googleCalendarBounds.watchIdCharacters
  );
  const resourceId = requiredHeader(
    headers,
    'x-goog-resource-id',
    googleCalendarBounds.watchResourceCharacters
  );
  const channelToken = requiredHeader(
    headers,
    'x-goog-channel-token',
    googleCalendarBounds.watchTokenCharacters
  );
  if (
    !constantTimeEqual(channelId, expectedChannelId) ||
    !constantTimeEqual(resourceId, expectedResourceId) ||
    !constantTimeEqual(sha256(channelToken), expectedTokenHash)
  ) {
    throw new GoogleCalendarIntegrationError('forbidden', false);
  }
  const resourceState = requiredHeader(headers, 'x-goog-resource-state', 32);
  if (
    resourceState !== 'sync' &&
    resourceState !== 'exists' &&
    resourceState !== 'not_exists'
  ) {
    throw new GoogleCalendarIntegrationError('forbidden', false);
  }
  const messageNumber = requiredHeader(headers, 'x-goog-message-number', 64);
  if (!MESSAGE_NUMBER.test(messageNumber)) {
    throw new GoogleCalendarIntegrationError('forbidden', false);
  }
  const expirationHeader = headers.get('x-goog-channel-expiration');
  let expiration: string | undefined;
  if (expirationHeader !== null) {
    if (expirationHeader.length > googleCalendarBounds.headerCharacters) {
      throw new GoogleCalendarIntegrationError('forbidden', false);
    }
    const parsed = new Date(expirationHeader);
    if (!Number.isFinite(parsed.getTime())) {
      throw new GoogleCalendarIntegrationError('forbidden', false);
    }
    expiration = parsed.toISOString();
  }
  const result = Object.freeze({
    resourceState,
    messageNumber,
    ...(expiration ? { expiration } : {})
  });
  verifiedNotifications.add(result);
  return result;
}

export function isVerifiedGoogleCalendarNotification(
  value: unknown
): value is VerifiedGoogleCalendarNotification {
  return (
    !!value && typeof value === 'object' && verifiedNotifications.has(value)
  );
}
