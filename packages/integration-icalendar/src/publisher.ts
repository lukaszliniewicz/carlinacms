import { createHash } from 'node:crypto';

import {
  normalizeAvailabilityPublicationResult,
  type AvailabilityPublicationSnapshotV1
} from '@carlinacms/domain-contracts/calendar-channel-capabilities';

import {
  ICalendarIntegrationError,
  iCalendarAvailabilityBounds,
  type ICalendarPublication,
  type ICalendarPublicationConfig
} from './contracts';

const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const DOMAIN =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/u;
const CONFIG_KEYS = Object.freeze([
  'productId',
  'sourceCode',
  'summary',
  'uidDomain'
] as const);

function invalidConfig(): never {
  throw new ICalendarIntegrationError('invalid-config', false);
}

function exactConfig(value: unknown): value is ICalendarPublicationConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  if (Reflect.ownKeys(value).some((key) => typeof key !== 'string'))
    return false;
  for (const key of Object.keys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor?.enumerable || descriptor.get || descriptor.set)
      return false;
  }
  const keys = Object.keys(value).sort();
  return (
    keys.length === CONFIG_KEYS.length &&
    keys.every((key, index) => key === [...CONFIG_KEYS].sort()[index])
  );
}

function normalizeConfig(value: unknown): ICalendarPublicationConfig {
  if (!exactConfig(value)) invalidConfig();
  if (
    typeof value.productId !== 'string' ||
    value.productId.length === 0 ||
    value.productId.length > iCalendarAvailabilityBounds.productIdCharacters ||
    value.productId.trim() !== value.productId ||
    !/^[\x20-\x7e]+$/u.test(value.productId) ||
    typeof value.uidDomain !== 'string' ||
    value.uidDomain !== value.uidDomain.toLowerCase() ||
    value.uidDomain.length > iCalendarAvailabilityBounds.uidDomainCharacters ||
    !DOMAIN.test(value.uidDomain) ||
    typeof value.sourceCode !== 'string' ||
    value.sourceCode.length === 0 ||
    value.sourceCode.length > 64 ||
    !TOKEN.test(value.sourceCode) ||
    typeof value.summary !== 'string' ||
    value.summary.length === 0 ||
    value.summary.length > iCalendarAvailabilityBounds.summaryCharacters ||
    value.summary.trim() !== value.summary ||
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    /[\u0000-\u001f\u007f]/u.test(value.summary)
  )
    invalidConfig();
  return Object.freeze({
    productId: value.productId,
    uidDomain: value.uidDomain,
    sourceCode: value.sourceCode,
    summary: value.summary
  });
}

function escapeText(value: string): string {
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll(';', '\\;')
    .replaceAll(',', '\\,')
    .replaceAll('\r\n', '\\n')
    .replaceAll('\r', '\\n')
    .replaceAll('\n', '\\n');
}

function foldLine(line: string): readonly string[] {
  const folded: string[] = [];
  let chunk = '';
  let maximum = 75;
  for (const character of line) {
    if (Buffer.byteLength(chunk + character, 'utf8') > maximum) {
      if (chunk.length === 0) invalidConfig();
      folded.push(folded.length === 0 ? chunk : ` ${chunk}`);
      chunk = character;
      maximum = 74;
    } else {
      chunk += character;
    }
  }
  folded.push(folded.length === 0 ? chunk : ` ${chunk}`);
  return Object.freeze(folded);
}

function utcStamp(value: string): string {
  const instant = new Date(value);
  if (!Number.isFinite(instant.getTime()) || instant.toISOString() !== value) {
    throw new ICalendarIntegrationError('invalid-feed', false);
  }
  return value
    .replaceAll('-', '')
    .replaceAll(':', '')
    .replace(/\.\d{3}Z$/u, 'Z');
}

function compactDate(value: string): string {
  return value.replaceAll('-', '');
}

function uid(
  resourceReference: string,
  publicationKey: string,
  domain: string
): string {
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        'carlinacms-availability-uid-v1',
        resourceReference,
        publicationKey
      ]),
      'utf8'
    )
    .digest('hex');
  return `${digest}@${domain}`;
}

/**
 * Render a complete date-only busy feed. External entries originating from
 * this same channel are suppressed to prevent import/export loops. No guest,
 * reservation, price, contact, or internal identifier is serialized.
 */
export function publishICalendarAvailability(
  snapshot: AvailabilityPublicationSnapshotV1,
  configValue: ICalendarPublicationConfig
): ICalendarPublication {
  const config = normalizeConfig(configValue);
  let normalized: AvailabilityPublicationSnapshotV1;
  try {
    const result = normalizeAvailabilityPublicationResult({
      ok: true,
      value: snapshot
    });
    if (!result.ok) throw new Error('unreachable');
    normalized = result.value;
  } catch {
    throw new ICalendarIntegrationError('invalid-feed', false);
  }
  const entries = normalized.entries.filter(
    (entry) =>
      !(
        entry.origin === 'external' &&
        entry.provenanceSource === config.sourceCode
      )
  );
  const logicalLines = [
    'BEGIN:VCALENDAR',
    `PRODID:${config.productId}`,
    'VERSION:2.0',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH'
  ];
  for (const entry of entries) {
    if (entry.revision > 2_147_483_647) {
      throw new ICalendarIntegrationError('invalid-feed', false);
    }
    logicalLines.push(
      'BEGIN:VEVENT',
      `UID:${uid(normalized.resourceReference, entry.publicationKey, config.uidDomain)}`,
      `DTSTAMP:${utcStamp(entry.updatedAt)}`,
      `LAST-MODIFIED:${utcStamp(entry.updatedAt)}`,
      `SEQUENCE:${entry.revision}`,
      `DTSTART;VALUE=DATE:${compactDate(entry.startDate)}`,
      `DTEND;VALUE=DATE:${compactDate(entry.endDate)}`,
      `SUMMARY:${escapeText(config.summary)}`,
      'STATUS:CONFIRMED',
      'TRANSP:OPAQUE',
      'END:VEVENT'
    );
  }
  logicalLines.push('END:VCALENDAR');
  const body = `${logicalLines.flatMap(foldLine).join('\r\n')}\r\n`;
  const latest = entries.reduce(
    (candidate, entry) =>
      entry.updatedAt > candidate ? entry.updatedAt : candidate,
    normalized.generatedAt
  );
  const etag = `"${createHash('sha256').update(body, 'utf8').digest('hex')}"`;
  return Object.freeze({
    body,
    contentType: 'text/calendar; charset=utf-8' as const,
    etag,
    lastModified: new Date(latest).toUTCString()
  });
}
