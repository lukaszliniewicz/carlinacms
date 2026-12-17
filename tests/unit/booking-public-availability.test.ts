import { describe, expect, it } from 'vitest';

import {
  BOOKING_PUBLIC_AVAILABILITY_CONTRACT_VERSION,
  BOOKING_PUBLIC_AVAILABILITY_MAX_HORIZON_DAYS,
  BOOKING_PUBLIC_AVAILABILITY_MAX_INTERVALS,
  attachBookingPublicNightlyRates,
  projectBookingPublicAvailability
} from '@carlinacms/module-booking/public';
import type {
  AvailabilityPublicationEntry,
  AvailabilityPublicationSnapshotV1
} from '@carlinacms/domain-contracts/calendar-channel-capabilities';

const generatedAt = '2026-08-30T08:00:00.000Z';

function entry(
  publicationKey: string,
  startDate: string,
  endDate: string
): AvailabilityPublicationEntry {
  return {
    publicationKey,
    startDate,
    endDate,
    revision: 1,
    updatedAt: generatedAt,
    origin: 'internal'
  };
}

const baseSnapshot: AvailabilityPublicationSnapshotV1 = {
  snapshotVersion: 'availability-publication-snapshot-v1',
  snapshotHash: 'a'.repeat(64),
  generatedAt,
  resourceReference: 'seaside-villa',
  rangeStartDate: '2026-01-01',
  rangeEndDate: '2026-01-10',
  correlationId: 'availability-test-1',
  entries: [
    entry('a', '2025-12-20', '2026-01-02'),
    entry('b', '2026-01-02', '2026-01-05'),
    entry('c', '2026-01-04', '2026-01-09'),
    entry('d', '2026-01-12', '2026-01-14')
  ]
};

function snapshot(
  overrides: Partial<AvailabilityPublicationSnapshotV1> = {}
): AvailabilityPublicationSnapshotV1 {
  return {
    ...baseSnapshot,
    ...overrides,
    entries: [...(overrides.entries ?? baseSnapshot.entries)]
  };
}

function dateAtOffset(offset: number): string {
  return new Date(Date.UTC(2026, 0, 1 + offset)).toISOString().slice(0, 10);
}

describe('Booking public availability projection', () => {
  it('adds a complete public nightly-rate projection without copying private evaluator evidence', () => {
    const projection = projectBookingPublicAvailability(baseSnapshot);
    const enriched = attachBookingPublicNightlyRates(projection, {
      currency: 'PLN',
      rangeStartDate: '2026-01-01',
      rangeEndDate: '2026-01-10',
      rates: Array.from({ length: 9 }, (_, index) => ({
        date: dateAtOffset(index),
        amountMinor: 40_000 + index * 100
      })),
      planId: 'private-plan',
      ruleIds: ['private-rule']
    } as unknown as Parameters<typeof attachBookingPublicNightlyRates>[1]);

    expect(enriched.contractVersion).toBe('booking-public-availability-v2');
    expect(enriched.nightlyRates).toMatchObject({
      basis: 'resource-nightly-accommodation',
      currency: 'PLN'
    });
    expect(enriched.nightlyRates.rates).toHaveLength(9);
    expect(JSON.stringify(enriched)).not.toMatch(
      /private-plan|private-rule|planId|ruleIds/iu
    );
    expect(Object.isFrozen(enriched.nightlyRates.rates)).toBe(true);
  });

  it('rejects incomplete, reordered, decorated, or invalid nightly-rate inputs', () => {
    const projection = projectBookingPublicAvailability(baseSnapshot);
    const rates = Array.from({ length: 9 }, (_, index) => ({
      date: dateAtOffset(index),
      amountMinor: 40_000
    }));
    expect(() =>
      attachBookingPublicNightlyRates(projection, {
        currency: 'PLN',
        rangeStartDate: '2026-01-01',
        rangeEndDate: '2026-01-10',
        rates: rates.slice(1)
      })
    ).toThrow(TypeError);
    expect(() =>
      attachBookingPublicNightlyRates(projection, {
        currency: 'PLN',
        rangeStartDate: '2026-01-01',
        rangeEndDate: '2026-01-10',
        rates: [...rates].reverse()
      })
    ).toThrow(TypeError);
    expect(() =>
      attachBookingPublicNightlyRates(projection, {
        currency: 'PLN',
        rangeStartDate: '2026-01-01',
        rangeEndDate: '2026-01-10',
        rates: rates.map((rate, index) =>
          index === 0 ? { ...rate, ruleId: 'leak' } : rate
        )
      })
    ).toThrow(TypeError);
  });

  it('strips private snapshot fields, clips to the request, and merges overlap/adjacency', () => {
    const projection = projectBookingPublicAvailability(baseSnapshot);

    expect(projection).toEqual({
      contractVersion: BOOKING_PUBLIC_AVAILABILITY_CONTRACT_VERSION,
      rangeStartDate: '2026-01-01',
      rangeEndDate: '2026-01-10',
      generatedAt,
      unavailableIntervals: [{ startDate: '2026-01-01', endDate: '2026-01-09' }]
    });
    expect(Object.keys(projection)).toEqual([
      'contractVersion',
      'rangeStartDate',
      'rangeEndDate',
      'generatedAt',
      'unavailableIntervals'
    ]);
    expect(JSON.stringify(projection)).not.toMatch(
      /publicationKey|origin|correlation|resource|snapshotHash|revision|updatedAt|provenance/iu
    );
  });

  it('preserves half-open boundaries and merges adjacent civil intervals', () => {
    const value = snapshot({
      entries: [
        entry('a', '2026-01-01', '2026-01-02'),
        entry('b', '2026-01-02', '2026-01-03'),
        entry('c', '2026-01-09', '2026-01-10'),
        entry('d', '2026-01-10', '2026-01-11')
      ]
    });

    expect(
      projectBookingPublicAvailability(value).unavailableIntervals
    ).toEqual([
      { startDate: '2026-01-01', endDate: '2026-01-03' },
      { startDate: '2026-01-09', endDate: '2026-01-10' }
    ]);
  });

  it('is independent of publication-key order after interval sorting', () => {
    const first = snapshot({
      entries: [
        entry('a', '2026-01-06', '2026-01-08'),
        entry('b', '2026-01-02', '2026-01-04'),
        entry('c', '2026-01-03', '2026-01-05')
      ]
    });
    const second = snapshot({
      entries: [
        entry('a', '2026-01-02', '2026-01-04'),
        entry('b', '2026-01-03', '2026-01-05'),
        entry('c', '2026-01-06', '2026-01-08')
      ]
    });

    expect(projectBookingPublicAvailability(first)).toEqual(
      projectBookingPublicAvailability(second)
    );
  });

  it('accepts leap dates and keeps the input unchanged', () => {
    const value = snapshot({
      rangeStartDate: '2024-02-28',
      rangeEndDate: '2024-03-02',
      entries: [entry('a', '2024-02-29', '2024-03-01')]
    });
    const before = JSON.stringify(value);

    expect(
      projectBookingPublicAvailability(value).unavailableIntervals
    ).toEqual([{ startDate: '2024-02-29', endDate: '2024-03-01' }]);
    expect(JSON.stringify(value)).toBe(before);
  });

  it.each([
    ['impossible leap date', { rangeStartDate: '2024-02-30' }],
    [
      'reversed range',
      { rangeStartDate: '2026-01-10', rangeEndDate: '2026-01-01' }
    ],
    [
      'empty range',
      { rangeStartDate: '2026-01-01', rangeEndDate: '2026-01-01' }
    ],
    ['non-canonical timestamp', { generatedAt: '2026-08-30T08:00:00Z' }],
    ['extra top-level field', { extra: true }]
  ])('rejects %s', (_, overrides) => {
    expect(() =>
      projectBookingPublicAvailability({
        ...snapshot(),
        ...overrides
      } as unknown)
    ).toThrow(TypeError);
  });

  it('rejects decorated entry arrays rather than silently normalizing them', () => {
    const value = snapshot();
    Object.defineProperty(value.entries, 'privateMetadata', {
      enumerable: false,
      value: 'must-not-be-dropped'
    });

    expect(() => projectBookingPublicAvailability(value)).toThrow(TypeError);
  });

  it('enforces the bounded horizon', () => {
    expect(BOOKING_PUBLIC_AVAILABILITY_MAX_HORIZON_DAYS).toBeLessThanOrEqual(
      550
    );
    expect(() =>
      projectBookingPublicAvailability(
        snapshot({
          rangeStartDate: dateAtOffset(0),
          rangeEndDate: dateAtOffset(
            BOOKING_PUBLIC_AVAILABILITY_MAX_HORIZON_DAYS
          )
        })
      )
    ).not.toThrow();
    expect(() =>
      projectBookingPublicAvailability(
        snapshot({
          rangeStartDate: dateAtOffset(0),
          rangeEndDate: dateAtOffset(
            BOOKING_PUBLIC_AVAILABILITY_MAX_HORIZON_DAYS + 1
          )
        })
      )
    ).toThrow(TypeError);
  });

  it('rejects output interval overflow after clipping and merging', () => {
    const entries = Array.from(
      { length: BOOKING_PUBLIC_AVAILABILITY_MAX_INTERVALS + 1 },
      (_, index) => {
        const startOffset = index * 2;
        return entry(
          `entry-${String(index).padStart(4, '0')}`,
          dateAtOffset(startOffset),
          dateAtOffset(startOffset + 1)
        );
      }
    );

    expect(() =>
      projectBookingPublicAvailability(
        snapshot({
          rangeStartDate: dateAtOffset(0),
          rangeEndDate: dateAtOffset(
            BOOKING_PUBLIC_AVAILABILITY_MAX_HORIZON_DAYS
          ),
          entries
        })
      )
    ).toThrow(TypeError);
  });

  it('deep-freezes the result and every returned interval', () => {
    const projection = projectBookingPublicAvailability(baseSnapshot);

    expect(Object.isFrozen(projection)).toBe(true);
    expect(Object.isFrozen(projection.unavailableIntervals)).toBe(true);
    expect(projection.unavailableIntervals.every(Object.isFrozen)).toBe(true);
    expect(() => {
      (projection as { contractVersion: string }).contractVersion = 'tampered';
    }).toThrow(TypeError);
    expect(() => {
      (projection.unavailableIntervals as Array<unknown>).push({});
    }).toThrow(TypeError);
  });
});
