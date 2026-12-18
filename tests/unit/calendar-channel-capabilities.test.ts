import { describe, expect, it } from 'vitest';

import {
  availabilityConstraintConsumerCapability,
  availabilityPublicationSourceCapability,
  calendarChannelBounds,
  isValidAvailabilityConstraintObservation,
  isValidAvailabilityConstraintResult,
  isValidAvailabilityPublicationRequest,
  isValidAvailabilityPublicationResult,
  normalizeAvailabilityConstraintObservation,
  normalizeAvailabilityConstraintResult,
  normalizeAvailabilityPublicationRequest,
  normalizeAvailabilityPublicationResult
} from '@carlinacms/domain-contracts/calendar-channel-capabilities';

const observation = {
  resourceReference: 'seaside-villa',
  sourceCode: 'ical.airbnb',
  sourceKey: 'booking-uid-1',
  sourceRevision: 3,
  state: 'active',
  startDate: '2026-09-12',
  endDate: '2026-09-15',
  observedAt: '2026-08-30T08:00:00.000Z',
  evidenceHash: 'a'.repeat(64),
  idempotencyKey: 'calendar-sync-3',
  correlationId: 'calendar-run-1'
} as const;

const proof = {
  proofVersion: 'availability-constraint-proof-v1',
  constraintReference: 'block-1',
  consumerVersion: 4,
  ...observation
} as const;

const publicationRequest = {
  resourceReference: 'seaside-villa',
  rangeStartDate: '2026-01-01',
  rangeEndDate: '2027-01-01',
  correlationId: 'publish-1'
} as const;

const publication = {
  ok: true,
  value: {
    snapshotVersion: 'availability-publication-snapshot-v1',
    snapshotHash: 'b'.repeat(64),
    generatedAt: '2026-08-30T08:01:00.000Z',
    ...publicationRequest,
    entries: [
      {
        publicationKey: 'external-1',
        startDate: '2026-09-12',
        endDate: '2026-09-15',
        revision: 4,
        updatedAt: '2026-08-30T08:00:00.000Z',
        origin: 'external',
        provenanceSource: 'ical.airbnb'
      },
      {
        publicationKey: 'reservation-2',
        startDate: '2026-10-02',
        endDate: '2026-10-06',
        revision: 1,
        updatedAt: '2026-08-30T08:00:30.000Z',
        origin: 'internal'
      }
    ]
  }
} as const;

describe('calendar channel capability contracts', () => {
  it('publishes frozen, versioned, provider-neutral capabilities', () => {
    expect(availabilityConstraintConsumerCapability).toMatchObject({
      id: 'availability.constraint-consumer',
      version: 1
    });
    expect(availabilityPublicationSourceCapability).toMatchObject({
      id: 'availability.publication-source',
      version: 1
    });
    expect(Object.isFrozen(availabilityConstraintConsumerCapability)).toBe(
      true
    );
    expect(Object.isFrozen(availabilityPublicationSourceCapability)).toBe(true);
    expect(calendarChannelBounds.publicationEntries).toBe(5_000);
  });

  it('normalizes exact constraint observations and strips caller identity', () => {
    expect(isValidAvailabilityConstraintObservation(observation)).toBe(true);
    const normalized = normalizeAvailabilityConstraintObservation(observation);
    expect(normalized).toEqual(observation);
    expect(normalized).not.toBe(observation);
    expect(Object.isFrozen(normalized)).toBe(true);

    expect(
      isValidAvailabilityConstraintObservation({ ...observation, extra: true })
    ).toBe(false);
    expect(
      isValidAvailabilityConstraintObservation({
        ...observation,
        startDate: '2026-02-29'
      })
    ).toBe(false);
    expect(
      isValidAvailabilityConstraintObservation({
        ...observation,
        startDate: '0004-02-29',
        endDate: '0004-03-01'
      })
    ).toBe(true);
    expect(
      isValidAvailabilityConstraintObservation({
        ...observation,
        endDate: observation.startDate
      })
    ).toBe(false);
    expect(
      isValidAvailabilityConstraintObservation({
        ...observation,
        evidenceHash: 'A'.repeat(64)
      })
    ).toBe(false);
    expect(
      isValidAvailabilityConstraintObservation({
        ...observation,
        sourceRevision: 0
      })
    ).toBe(false);
  });

  it('accepts exact proofs and fail-closed errors', () => {
    const applied = { ok: true, outcome: 'applied', proof } as const;
    expect(isValidAvailabilityConstraintResult(applied)).toBe(true);
    const normalized = normalizeAvailabilityConstraintResult(applied);
    expect(normalized).toEqual(applied);
    expect(Object.isFrozen(normalized)).toBe(true);
    expect(normalized.ok && Object.isFrozen(normalized.proof)).toBe(true);

    expect(
      isValidAvailabilityConstraintResult({
        ok: false,
        error: {
          code: 'conflict',
          retryable: true,
          correlationId: 'calendar-run-1'
        }
      })
    ).toBe(false);
    expect(
      isValidAvailabilityConstraintResult({
        ok: false,
        error: {
          code: 'unavailable',
          retryable: true,
          correlationId: 'calendar-run-1'
        }
      })
    ).toBe(true);
    expect(
      isValidAvailabilityConstraintResult({
        ...applied,
        proof: { ...proof, consumerVersion: 0 }
      })
    ).toBe(false);
  });

  it('requires exact bounded publication requests', () => {
    expect(isValidAvailabilityPublicationRequest(publicationRequest)).toBe(
      true
    );
    expect(normalizeAvailabilityPublicationRequest(publicationRequest)).toEqual(
      publicationRequest
    );
    expect(
      isValidAvailabilityPublicationRequest({
        ...publicationRequest,
        rangeEndDate: '2026-01-01'
      })
    ).toBe(false);
    expect(
      isValidAvailabilityPublicationRequest({
        ...publicationRequest,
        correlationId: 'x'.repeat(129)
      })
    ).toBe(false);
  });

  it('normalizes sorted PII-free availability snapshots deeply', () => {
    expect(isValidAvailabilityPublicationResult(publication)).toBe(true);
    const normalized = normalizeAvailabilityPublicationResult(publication);
    expect(normalized).toEqual(publication);
    expect(normalized).not.toBe(publication);
    expect(Object.isFrozen(normalized)).toBe(true);
    expect(normalized.ok && Object.isFrozen(normalized.value)).toBe(true);
    expect(normalized.ok && Object.isFrozen(normalized.value.entries)).toBe(
      true
    );
    expect(
      normalized.ok && normalized.value.entries.every(Object.isFrozen)
    ).toBe(true);

    expect(
      isValidAvailabilityPublicationResult({
        ...publication,
        value: {
          ...publication.value,
          entries: [...publication.value.entries].reverse()
        }
      })
    ).toBe(false);
    expect(
      isValidAvailabilityPublicationResult({
        ...publication,
        value: {
          ...publication.value,
          entries: [
            { ...publication.value.entries[1], provenanceSource: 'booking' }
          ]
        }
      })
    ).toBe(false);
    expect(
      isValidAvailabilityPublicationResult({
        ...publication,
        value: {
          ...publication.value,
          entries: [
            { ...publication.value.entries[0], provenanceSource: undefined }
          ]
        }
      })
    ).toBe(false);
  });

  it('rejects arrays above the publication bound without traversing trustlessly', () => {
    const oversized = Array.from(
      { length: calendarChannelBounds.publicationEntries + 1 },
      (_, index) => ({
        ...publication.value.entries[1],
        publicationKey: `entry-${String(index).padStart(5, '0')}`
      })
    );
    expect(
      isValidAvailabilityPublicationResult({
        ...publication,
        value: { ...publication.value, entries: oversized }
      })
    ).toBe(false);
  });
});
