import { randomUUID } from 'node:crypto';

import type { AvailabilityPublicationSourceContract } from '@carlinacms/domain-contracts/calendar-channel-capabilities';

import {
  BOOKING_PUBLIC_AVAILABILITY_MAX_HORIZON_DAYS,
  attachBookingPublicNightlyRates,
  projectBookingPublicAvailability,
  type BookingPublicAvailabilityProjection,
  type BookingPublicNightlyRateSource
} from '../public/availability';
import {
  evaluateBookingNightlyRates,
  type BookingPricingPlan,
  type BookingPricingRule
} from '../pricing';
import type { BookingResourceSummary } from '../types';
import { createBookingAvailabilityPublicationProvider } from './calendar-availability';
import type { BookingDatabase } from './database';
import type { BookingPricingRuleRecord } from './contracts';
import { createBookingRepository } from './repository';

export interface BookingPublicAvailabilityPageData {
  /** Civil current date in the private resource's configured IANA timezone. */
  readonly today: string;
  readonly availability: BookingPublicAvailabilityProjection;
}

export type BookingPublicAvailabilityPageResult =
  | { readonly ok: true; readonly data: BookingPublicAvailabilityPageData }
  | { readonly ok: false; readonly kind: 'not-found' | 'unavailable' };

export interface BookingPublicAvailabilityResourceReader {
  readResource(resourceId: string): Promise<BookingResourceSummary | null>;
}

export interface BookingPublicNightlyRateReader {
  readNightlyRates(request: {
    readonly resourceId: string;
    readonly currency: string;
    readonly rangeStartDate: string;
    readonly rangeEndDate: string;
  }): Promise<BookingPublicNightlyRateSource | null>;
}

export interface BookingPublicAvailabilityPageServiceOptions {
  readonly database?: BookingDatabase;
  readonly resourceReader?: BookingPublicAvailabilityResourceReader;
  readonly publicationSource?: AvailabilityPublicationSourceContract;
  /** Opt in to the v2 anonymous accommodation-only nightly-rate projection. */
  readonly includeNightlyRates?: boolean;
  readonly nightlyRateReader?: BookingPublicNightlyRateReader;
  readonly clock?: { readonly now: () => Date };
  readonly horizonDays?: number;
}

function publicNightlyRule(
  record: BookingPricingRuleRecord
): BookingPricingRule | undefined {
  const identity = {
    id: record.id,
    version: record.version,
    priority: record.priority
  };
  switch (record.kind) {
    case 'nightly-base':
      return {
        ...identity,
        kind: record.kind,
        rateMinor: record.rateMinor!,
        ...(record.weekdays ? { weekdays: record.weekdays } : {})
      };
    case 'nightly-season':
      return {
        ...identity,
        kind: record.kind,
        startDate: record.startDate!,
        endDate: record.endDate!,
        rateMinor: record.rateMinor!,
        ...(record.weekdays ? { weekdays: record.weekdays } : {})
      };
    case 'nightly-date-override':
      return {
        ...identity,
        kind: record.kind,
        date: record.overrideDate!,
        rateMinor: record.rateMinor!
      };
    default:
      return undefined;
  }
}

function databaseNightlyRateReader(
  database: BookingDatabase
): BookingPublicNightlyRateReader {
  const repository = createBookingRepository(database);
  return Object.freeze({
    async readNightlyRates(
      request: Parameters<BookingPublicNightlyRateReader['readNightlyRates']>[0]
    ) {
      const summaries = await repository.listPricingPlans(
        request.resourceId,
        64
      );
      if (summaries.kind !== 'ok') return null;
      const active = summaries.value.filter((plan) => plan.state === 'active');
      if (active.length !== 1) return null;
      const detail = await repository.readPricingPlan(active[0].id);
      if (detail.kind !== 'ok' || detail.value.state !== 'active') return null;
      const plan: BookingPricingPlan = {
        id: detail.value.id,
        resourceId: detail.value.resourceId,
        version: detail.value.version,
        currency: detail.value.currency,
        rules: detail.value.rules.flatMap((rule) => {
          const projected = publicNightlyRule(rule);
          return projected ? [projected] : [];
        })
      };
      const result = evaluateBookingNightlyRates(plan, request);
      return result.ok ? result.value : null;
    }
  });
}

function civilDateInTimezone(
  value: Date,
  timezone: string
): string | undefined {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(value);
    const fields = Object.fromEntries(
      parts
        .filter(
          (part) =>
            part.type === 'year' || part.type === 'month' || part.type === 'day'
        )
        .map((part) => [part.type, part.value])
    );
    const date = `${fields.year ?? ''}-${fields.month ?? ''}-${fields.day ?? ''}`;
    return /^\d{4}-\d{2}-\d{2}$/u.test(date) ? date : undefined;
  } catch {
    return undefined;
  }
}

function addCivilDays(value: string, days: number): string {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

export function createBookingPublicAvailabilityPageService(
  options: BookingPublicAvailabilityPageServiceOptions
) {
  const horizonDays = options.horizonDays ?? 400;
  if (
    !Number.isSafeInteger(horizonDays) ||
    horizonDays < 1 ||
    horizonDays > BOOKING_PUBLIC_AVAILABILITY_MAX_HORIZON_DAYS
  ) {
    throw new TypeError('Booking public availability horizon is invalid.');
  }
  const clock = options.clock ?? { now: () => new Date() };
  const resourceReader =
    options.resourceReader ??
    (options.database ? createBookingRepository(options.database) : undefined);
  const publicationSource =
    options.publicationSource ??
    (options.database
      ? createBookingAvailabilityPublicationProvider({
          database: options.database,
          clock
        }).value
      : undefined);
  const nightlyRateReader =
    options.nightlyRateReader ??
    (options.includeNightlyRates && options.database
      ? databaseNightlyRateReader(options.database)
      : undefined);
  if (!resourceReader || !publicationSource) {
    throw new TypeError(
      'Booking public availability dependencies are required.'
    );
  }

  return Object.freeze({
    async read(
      resourceId: string
    ): Promise<BookingPublicAvailabilityPageResult> {
      if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,35}$/u.test(resourceId)) {
        return Object.freeze({ ok: false, kind: 'not-found' as const });
      }
      try {
        const resource = await resourceReader.readResource(resourceId);
        if (!resource || resource.state !== 'active') {
          return Object.freeze({ ok: false, kind: 'not-found' as const });
        }
        const now = clock.now();
        if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
          return Object.freeze({ ok: false, kind: 'unavailable' as const });
        }
        const today = civilDateInTimezone(now, resource.timezone);
        if (!today)
          return Object.freeze({ ok: false, kind: 'unavailable' as const });
        const result = await publicationSource.readAvailability(
          Object.freeze({
            resourceReference: resource.id,
            rangeStartDate: today,
            rangeEndDate: addCivilDays(today, horizonDays),
            correlationId: randomUUID()
          })
        );
        if (!result.ok) {
          return Object.freeze({
            ok: false,
            kind:
              result.error.code === 'not-found'
                ? ('not-found' as const)
                : ('unavailable' as const)
          });
        }
        const dateOnlyAvailability = projectBookingPublicAvailability(
          result.value
        );
        let availability: BookingPublicAvailabilityProjection =
          dateOnlyAvailability;
        if (nightlyRateReader) {
          try {
            const nightlyRates = await nightlyRateReader.readNightlyRates({
              resourceId: resource.id,
              currency: resource.currency,
              rangeStartDate: dateOnlyAvailability.rangeStartDate,
              rangeEndDate: dateOnlyAvailability.rangeEndDate
            });
            if (nightlyRates) {
              availability = attachBookingPublicNightlyRates(
                dateOnlyAvailability,
                nightlyRates
              );
            }
          } catch {
            // Nightly prices are optional guidance. Availability remains useful
            // when pricing administration or its reader is temporarily down.
          }
        }
        return Object.freeze({
          ok: true,
          data: Object.freeze({
            today,
            availability
          })
        });
      } catch {
        return Object.freeze({ ok: false, kind: 'unavailable' as const });
      }
    }
  });
}
