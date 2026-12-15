import { createHash } from 'node:crypto';

import ICAL from 'ical.js';
import { calendarProtectedValueFingerprint } from '@carlinacms/module-calendar/server/protected-values';

import {
  ICalendarIntegrationError,
  iCalendarAvailabilityBounds,
  type ICalendarAvailabilityEvent,
  type ICalendarAvailabilitySnapshot,
  type ICalendarEventSelection
} from './contracts';

const HASH = /^[a-f0-9]{64}$/u;
const UTC_STAMP = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/u;

function invalidFeed(): never {
  throw new ICalendarIntegrationError('invalid-feed', false);
}

function hash(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(value), 'utf8')
    .digest('hex');
}

function exactProperty(
  component: InstanceType<typeof ICAL.Component>,
  name: string
) {
  const properties = component.getAllProperties(name);
  if (properties.length !== 1) invalidFeed();
  return properties[0]!;
}

function optionalTextProperty(
  component: InstanceType<typeof ICAL.Component>,
  name: string
): string | undefined {
  const properties = component.getAllProperties(name);
  if (properties.length > 1) invalidFeed();
  if (properties.length === 0) return undefined;
  const value = properties[0]!.getFirstValue();
  if (typeof value !== 'string') invalidFeed();
  return value;
}

function requiredTextProperty(
  component: InstanceType<typeof ICAL.Component>,
  name: string,
  maximum: number
): string {
  const value = optionalTextProperty(component, name);
  if (
    value === undefined ||
    value.length === 0 ||
    value.length > maximum ||
    value.trim() !== value ||
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    /[\u0000-\u001f\u007f]/u.test(value)
  )
    invalidFeed();
  return value;
}

function dateProperty(
  component: InstanceType<typeof ICAL.Component>,
  name: string
): string {
  const value = exactProperty(component, name).getFirstValue();
  if (!(value instanceof ICAL.Time) || !value.isDate) invalidFeed();
  const result = value.toString();
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(result)) invalidFeed();
  return result;
}

function utcStamp(component: InstanceType<typeof ICAL.Component>): string {
  const value = exactProperty(component, 'dtstamp').getFirstValue();
  if (!(value instanceof ICAL.Time) || value.isDate) invalidFeed();
  const match = UTC_STAMP.exec(value.toICALString());
  if (!match) invalidFeed();
  const result = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}.000Z`;
  if (new Date(result).toISOString() !== result) invalidFeed();
  return result;
}

function sequence(component: InstanceType<typeof ICAL.Component>): number {
  const properties = component.getAllProperties('sequence');
  if (properties.length > 1) invalidFeed();
  if (properties.length === 0) return 0;
  const value: unknown = properties[0]!.getFirstValue();
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value >= 4_294_967_295
  )
    invalidFeed();
  return value;
}

function parseEvent(
  component: InstanceType<typeof ICAL.Component>
): ICalendarAvailabilityEvent | null {
  if (
    component.hasProperty('rrule') ||
    component.hasProperty('rdate') ||
    component.hasProperty('exdate') ||
    component.hasProperty('recurrence-id')
  )
    invalidFeed();

  const uid = requiredTextProperty(
    component,
    'uid',
    iCalendarAvailabilityBounds.uidCharacters
  );
  const startDate = dateProperty(component, 'dtstart');
  const endDate = dateProperty(component, 'dtend');
  if (endDate <= startDate) invalidFeed();
  const observedAt = utcStamp(component);
  const providerSequence = sequence(component);
  const status = optionalTextProperty(component, 'status')?.toUpperCase();
  if (
    status !== undefined &&
    status !== 'CONFIRMED' &&
    status !== 'TENTATIVE' &&
    status !== 'CANCELLED'
  )
    invalidFeed();
  const transparency = optionalTextProperty(component, 'transp')?.toUpperCase();
  if (
    transparency !== undefined &&
    transparency !== 'OPAQUE' &&
    transparency !== 'TRANSPARENT'
  )
    invalidFeed();
  if (status !== 'CANCELLED' && transparency === 'TRANSPARENT') return null;

  const state = status === 'CANCELLED' ? 'cancelled' : 'active';
  const providerEventKey = calendarProtectedValueFingerprint(
    'provider-event-reference',
    uid
  );
  const evidenceHash = hash([
    'icalendar-availability-evidence-v1',
    uid,
    providerSequence,
    state,
    startDate,
    endDate,
    observedAt,
    transparency ?? 'OPAQUE'
  ]);
  if (!HASH.test(providerEventKey) || !HASH.test(evidenceHash)) invalidFeed();
  return Object.freeze({
    providerEventKey,
    providerEventReference: uid,
    iCalendarUid: uid,
    providerSequence,
    state,
    startDate,
    endDate,
    observedAt,
    evidenceHash
  });
}

/** Observed Airbnb Hosting Calendar 1.0 profile; never projects provider prose. */
function isAirbnbReservation(
  component: InstanceType<typeof ICAL.Component>,
  event: ICalendarAvailabilityEvent
): boolean {
  // Explicit cancellation is authoritative even when provider display fields
  // have been removed. Omitted events are reconciled by the complete snapshot.
  if (event.state === 'cancelled') return true;
  const summary = optionalTextProperty(component, 'summary');
  const description = optionalTextProperty(component, 'description');
  if (summary?.includes('Not available')) {
    if (description !== undefined || component.hasProperty('url'))
      invalidFeed();
    return false;
  }
  if (summary !== 'Reserved' || description === undefined) invalidFeed();
  const reservationLine = description
    .split('\n')
    .find((line) => line.startsWith('Reservation URL: '));
  if (!reservationLine) invalidFeed();
  let reservationUrl: URL;
  try {
    reservationUrl = new URL(
      reservationLine.slice('Reservation URL: '.length).trim()
    );
  } catch {
    invalidFeed();
  }
  if (
    reservationUrl.protocol !== 'https:' ||
    reservationUrl.hostname !== 'www.airbnb.com' ||
    reservationUrl.port !== '' ||
    reservationUrl.username !== '' ||
    reservationUrl.password !== '' ||
    reservationUrl.search !== '' ||
    reservationUrl.hash !== '' ||
    !/^\/hosting\/reservations\/details\/[A-Za-z0-9]+$/u.test(
      reservationUrl.pathname
    )
  )
    invalidFeed();
  return true;
}

/**
 * Parse the deliberately narrow availability-feed profile: one VCALENDAR,
 * bounded non-recurring VEVENTs, UTC DTSTAMP, and date-only DTSTART/DTEND.
 * Timed or recurring events fail closed rather than being shifted across DST.
 */
export function parseICalendarAvailabilityFeed(
  input: string,
  eventSelection: ICalendarEventSelection = 'all-events'
): ICalendarAvailabilitySnapshot {
  if (
    eventSelection !== 'all-events' &&
    eventSelection !== 'airbnb-reservations'
  )
    throw new ICalendarIntegrationError('invalid-config', false);
  if (
    typeof input !== 'string' ||
    input.length === 0 ||
    Buffer.byteLength(input, 'utf8') > iCalendarAvailabilityBounds.feedBytes ||
    input.includes('\u0000')
  )
    invalidFeed();
  let calendar: InstanceType<typeof ICAL.Component>;
  try {
    calendar = ICAL.Component.fromString(input);
  } catch {
    invalidFeed();
  }
  if (calendar.name !== 'vcalendar') invalidFeed();
  const version = optionalTextProperty(calendar, 'version');
  if (version !== '2.0') invalidFeed();
  if (
    eventSelection === 'airbnb-reservations' &&
    optionalTextProperty(calendar, 'prodid') !==
      '-//Airbnb Inc//Hosting Calendar 1.0//EN'
  )
    invalidFeed();
  const components = calendar.getAllSubcomponents('vevent');
  if (components.length > iCalendarAvailabilityBounds.events) invalidFeed();
  const events: ICalendarAvailabilityEvent[] = [];
  const keys = new Set<string>();
  for (const component of components) {
    const event = parseEvent(component);
    if (!event) continue;
    if (keys.has(event.providerEventKey)) invalidFeed();
    keys.add(event.providerEventKey);
    if (
      eventSelection === 'airbnb-reservations' &&
      !isAirbnbReservation(component, event)
    )
      continue;
    events.push(event);
  }
  events.sort((left, right) =>
    left.providerEventKey.localeCompare(right.providerEventKey)
  );
  const snapshotHash = hash([
    'icalendar-availability-snapshot-v1',
    ...(eventSelection === 'airbnb-reservations'
      ? ['airbnb-reservations-v1']
      : []),
    ...events.map((event) => [event.providerEventKey, event.evidenceHash])
  ]);
  return Object.freeze({
    snapshotVersion: 'icalendar-availability-snapshot-v1' as const,
    snapshotHash,
    events: Object.freeze(events)
  });
}
