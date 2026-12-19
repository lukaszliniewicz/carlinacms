import { createHmac } from 'node:crypto';
import { createConfigurationReader } from '@carlinacms/sveltekit/server/configuration';
import type { BookingIntakeEvidenceProtector } from './contracts';
import {
  normalizeBookingCommunicationDispatchConfiguration,
  type NormalizedBookingCommunicationDispatchConfiguration
} from './communication-dispatch';

const configuration = createConfigurationReader('Booking');
const { required, decodeKey, isPlainObject } = configuration;
const configurationError: (message: string) => never = configuration.fail;
const KEY_ID = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/u;
const LEGAL_HOLD_REASON_CODE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
const MAX_BOOKING_KEYS = 4;
const MAX_CANONICAL_EVIDENCE_BYTES = 64 * 1024;

interface EvidenceKey {
  readonly id: string;
  readonly secret: Buffer;
}

export interface BookingConfiguration {
  readonly intakeEvidenceProtector: BookingIntakeEvidenceProtector;
  /** Controller-owned stable code; it is policy metadata, never key material. */
  readonly legalHoldReasonCode: string;
  /** Required installation-owned settings for atomic confirmation dispatches. */
  readonly communication: NormalizedBookingCommunicationDispatchConfiguration;
}

function retentionDays(
  source: Readonly<Record<string, string | undefined>>
): number {
  const value = required(source, 'BOOKING_COMMUNICATION_RETENTION_DAYS');
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || String(parsed) !== value) {
    configurationError(
      'BOOKING_COMMUNICATION_RETENTION_DAYS must be a canonical positive integer.'
    );
  }
  return parsed;
}

function communicationConfiguration(
  source: Readonly<Record<string, string | undefined>>
): NormalizedBookingCommunicationDispatchConfiguration {
  const input = {
    internalRecipient: required(
      source,
      'BOOKING_COMMUNICATION_INTERNAL_RECIPIENT'
    ),
    internalLocale: required(source, 'BOOKING_COMMUNICATION_INTERNAL_LOCALE'),
    messageIdDomain: required(
      source,
      'BOOKING_COMMUNICATION_MESSAGE_ID_DOMAIN'
    ),
    retentionDays: retentionDays(source)
  };
  try {
    const normalized =
      normalizeBookingCommunicationDispatchConfiguration(input);
    if (!normalized) configurationError('communication settings are required.');
    return normalized;
  } catch (error) {
    if (error instanceof Error && error.message.length <= 240) {
      configurationError(error.message);
    }
    configurationError('communication settings are invalid.');
  }
}

function parseKeys(
  source: Readonly<Record<string, string | undefined>>,
  activeKeyId: string
): readonly EvidenceKey[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(required(source, 'BOOKING_INTAKE_EVIDENCE_KEYS_JSON'));
  } catch {
    configurationError('BOOKING_INTAKE_EVIDENCE_KEYS_JSON must be valid JSON.');
  }
  if (
    !Array.isArray(parsed) ||
    parsed.length === 0 ||
    parsed.length > MAX_BOOKING_KEYS
  ) {
    configurationError(
      `BOOKING_INTAKE_EVIDENCE_KEYS_JSON must contain between one and ${MAX_BOOKING_KEYS} keys.`
    );
  }
  const keys = parsed.map((entry, index) => {
    if (
      !isPlainObject(entry) ||
      Object.keys(entry).length !== 2 ||
      !Object.hasOwn(entry, 'id') ||
      !Object.hasOwn(entry, 'key') ||
      typeof entry.id !== 'string' ||
      !KEY_ID.test(entry.id)
    ) {
      configurationError(
        `BOOKING_INTAKE_EVIDENCE_KEYS_JSON entry ${index + 1} is invalid.`
      );
    }
    return Object.freeze({
      id: entry.id,
      secret: decodeKey(
        entry.key,
        `BOOKING_INTAKE_EVIDENCE_KEYS_JSON entry ${index + 1}`
      )
    });
  });
  if (new Set(keys.map((key) => key.id)).size !== keys.length) {
    configurationError(
      'BOOKING_INTAKE_EVIDENCE_KEYS_JSON key ids must be unique.'
    );
  }
  if (
    keys.some((key, index) =>
      keys
        .slice(index + 1)
        .some((candidate) => key.secret.equals(candidate.secret))
    )
  ) {
    configurationError(
      'BOOKING_INTAKE_EVIDENCE_KEYS_JSON key material must be unique.'
    );
  }
  if (!keys.some((key) => key.id === activeKeyId)) {
    configurationError(
      'BOOKING_INTAKE_EVIDENCE_ACTIVE_KEY_ID must identify a configured evidence key.'
    );
  }
  return Object.freeze(keys);
}

function evidenceProtector(
  activeKeyId: string,
  keys: readonly EvidenceKey[]
): BookingIntakeEvidenceProtector {
  const active = keys.find((key) => key.id === activeKeyId);
  if (!active) {
    configurationError(
      'BOOKING_INTAKE_EVIDENCE_ACTIVE_KEY_ID must identify a configured evidence key.'
    );
  }
  const protectOne = (key: EvidenceKey, canonicalEvidence: string): string =>
    createHmac('sha256', key.secret)
      .update(
        `carlinacms.booking.reservation-intake.v1\u0000reservation-intake-prepare\u0000${key.id}\u0000${canonicalEvidence}`,
        'utf8'
      )
      .digest('hex');
  const protect: BookingIntakeEvidenceProtector['protect'] = async ({
    purpose,
    canonicalEvidence
  }) => {
    if (
      purpose !== 'reservation-intake-prepare' ||
      typeof canonicalEvidence !== 'string' ||
      canonicalEvidence.length === 0 ||
      Buffer.byteLength(canonicalEvidence, 'utf8') >
        MAX_CANONICAL_EVIDENCE_BYTES
    ) {
      throw new TypeError('Booking intake evidence input is invalid.');
    }
    const currentKey = protectOne(active, canonicalEvidence);
    return Object.freeze({
      currentKey,
      activeKeys: Object.freeze([
        currentKey,
        ...keys
          .filter((key) => key.id !== active.id)
          .map((key) => protectOne(key, canonicalEvidence))
      ])
    });
  };
  return Object.freeze({ protect });
}

/** Parse server-only Booking secrets without ever exporting their values. */
export function readBookingConfiguration(
  environment: Readonly<Record<string, string | undefined>>,
  claimKeys?: (domain: string, keys: readonly Uint8Array[]) => void
): BookingConfiguration {
  const legalHoldReasonCode = required(
    environment,
    'BOOKING_LEGAL_HOLD_REASON_CODE'
  );
  if (
    legalHoldReasonCode.length > 64 ||
    !LEGAL_HOLD_REASON_CODE.test(legalHoldReasonCode)
  ) {
    configurationError(
      'BOOKING_LEGAL_HOLD_REASON_CODE must be 1-64 characters of lowercase kebab-case.'
    );
  }
  const activeKeyId = required(
    environment,
    'BOOKING_INTAKE_EVIDENCE_ACTIVE_KEY_ID'
  );
  if (!KEY_ID.test(activeKeyId)) {
    configurationError('BOOKING_INTAKE_EVIDENCE_ACTIVE_KEY_ID is invalid.');
  }
  const keys = parseKeys(environment, activeKeyId);
  const communication = communicationConfiguration(environment);
  claimKeys?.(
    'booking.intake-evidence',
    keys.map((key) => key.secret)
  );
  return Object.freeze({
    intakeEvidenceProtector: evidenceProtector(activeKeyId, keys),
    legalHoldReasonCode,
    communication
  });
}
