import { describe, expect, it, vi } from 'vitest';

import {
  availabilityConstraintConsumerCapability,
  availabilityPublicationSourceCapability,
  isValidAvailabilityConstraintResult,
  isValidAvailabilityPublicationResult,
  type AvailabilityConstraintObservation
} from '@carlinacms/core/private-domain-capabilities';
import {
  createBookingAvailabilityConstraintProvider,
  createBookingAvailabilityPublicationProvider,
  type BookingCalendarAvailabilityRepository
} from '@carlinacms/module-booking/server/calendar-availability';

const NOW = new Date('2026-08-30T10:00:00.000Z');
const RESOURCE_ID = '00000000-0000-4000-8000-000000000001';
const BLOCK_ID = '00000000-0000-4000-8000-000000000002';

function observation(
  overrides: Partial<AvailabilityConstraintObservation> = {}
): AvailabilityConstraintObservation {
  return {
    resourceReference: RESOURCE_ID,
    sourceCode: 'google-villa',
    sourceKey: 'event-key-1',
    sourceRevision: 1,
    state: 'active',
    startDate: '2026-09-01',
    endDate: '2026-09-04',
    observedAt: '2026-08-30T09:59:00.000Z',
    evidenceHash: 'a'.repeat(64),
    idempotencyKey: 'constraint-request-1',
    correlationId: 'calendar-sync-1',
    ...overrides
  };
}

function repository(
  overrides: Partial<BookingCalendarAvailabilityRepository> = {}
): BookingCalendarAvailabilityRepository {
  return {
    applyExternalConstraint: vi.fn(async (value) => ({
      kind: 'ok' as const,
      outcome: 'applied' as const,
      value: {
        id: BLOCK_ID,
        resourceId: value.resourceReference,
        sourceCode: value.sourceCode,
        sourceKey: value.sourceKey,
        sourceRevision: value.sourceRevision,
        state: value.state,
        startDate: value.startDate,
        endDate: value.endDate,
        observedAt: value.observedAt,
        evidenceHash: value.evidenceHash,
        version: 2
      }
    })),
    readPublication: vi.fn(async () => ({ kind: 'ok' as const, value: [] })),
    ...overrides
  };
}

const baseOptions = (value: BookingCalendarAvailabilityRepository) => ({
  repository: value,
  clock: { now: () => NOW },
  idFactory: { next: () => '00000000-0000-4000-8000-000000000010' },
  systemActorId: 'calendar-system'
});

describe('Booking calendar availability capabilities', () => {
  it('publishes the exact consumer token and returns a normalized opaque proof', async () => {
    const target = repository();
    const provider = createBookingAvailabilityConstraintProvider(
      baseOptions(target)
    );
    expect(provider.capability).toBe(availabilityConstraintConsumerCapability);

    const result = await provider.value.applyConstraint(observation());
    expect(isValidAvailabilityConstraintResult(result)).toBe(true);
    expect(result).toEqual({
      ok: true,
      outcome: 'applied',
      proof: {
        ...observation(),
        proofVersion: 'availability-constraint-proof-v1',
        constraintReference: BLOCK_ID,
        consumerVersion: 2
      }
    });
    expect(target.applyExternalConstraint).toHaveBeenCalledWith(
      observation(),
      expect.objectContaining({
        requestHash: expect.stringMatching(/^[0-9a-f]{64}$/u),
        now: NOW,
        systemActorId: 'calendar-system'
      })
    );
  });

  it('rejects malformed observations without touching Booking persistence', async () => {
    const target = repository();
    const provider = createBookingAvailabilityConstraintProvider(
      baseOptions(target)
    );
    const result = await provider.value.applyConstraint({
      ...observation(),
      sourceRevision: 0
    });
    expect(result).toEqual({
      ok: false,
      error: {
        code: 'invalid-input',
        retryable: false,
        correlationId: 'calendar-sync-1'
      }
    });
    expect(target.applyExternalConstraint).not.toHaveBeenCalled();
  });

  it('maps repository conflicts and exceptions to bounded capability failures', async () => {
    const conflict = repository({
      applyExternalConstraint: vi.fn(async () => ({
        kind: 'conflict' as const
      }))
    });
    await expect(
      createBookingAvailabilityConstraintProvider(
        baseOptions(conflict)
      ).value.applyConstraint(observation())
    ).resolves.toEqual({
      ok: false,
      error: {
        code: 'conflict',
        retryable: false,
        correlationId: 'calendar-sync-1'
      }
    });

    const broken = repository({
      applyExternalConstraint: vi.fn(async () => {
        throw new Error('database secret');
      })
    });
    await expect(
      createBookingAvailabilityConstraintProvider(
        baseOptions(broken)
      ).value.applyConstraint(observation())
    ).resolves.toEqual({
      ok: false,
      error: {
        code: 'unavailable',
        retryable: true,
        correlationId: 'calendar-sync-1'
      }
    });
  });

  it('publishes a complete sorted PII-free snapshot with loop provenance', async () => {
    const target = repository({
      readPublication: vi.fn(async () => ({
        kind: 'ok' as const,
        value: [
          {
            authority: 'reservation' as const,
            authorityId: 'reservation-private-id',
            startDate: '2026-09-10',
            endDate: '2026-09-13',
            revision: 1,
            updatedAt: '2026-08-30T09:00:00.000Z',
            origin: 'internal' as const
          },
          {
            authority: 'block' as const,
            authorityId: 'provider-private-id',
            startDate: '2026-09-01',
            endDate: '2026-09-04',
            revision: 3,
            updatedAt: '2026-08-30T09:30:00.000Z',
            origin: 'external' as const,
            provenanceSource: 'google-villa'
          }
        ]
      }))
    });
    const provider = createBookingAvailabilityPublicationProvider(
      baseOptions(target)
    );
    expect(provider.capability).toBe(availabilityPublicationSourceCapability);
    const request = {
      resourceReference: RESOURCE_ID,
      rangeStartDate: '2026-09-01',
      rangeEndDate: '2027-09-01',
      correlationId: 'calendar-publication-1'
    };
    const result = await provider.value.readAvailability(request);
    expect(isValidAvailabilityPublicationResult(result)).toBe(true);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.generatedAt).toBe(NOW.toISOString());
    expect(result.value.snapshotHash).toMatch(/^[0-9a-f]{64}$/u);
    expect(result.value.entries).toHaveLength(2);
    expect(result.value.entries.map((entry) => entry.publicationKey)).toEqual(
      [...result.value.entries.map((entry) => entry.publicationKey)].sort()
    );
    expect(JSON.stringify(result.value)).not.toContain(
      'reservation-private-id'
    );
    expect(JSON.stringify(result.value)).not.toContain('provider-private-id');
    expect(result.value.entries).toContainEqual(
      expect.objectContaining({
        origin: 'external',
        provenanceSource: 'google-villa',
        revision: 3
      })
    );
  });

  it('fails closed when a complete snapshot exceeds the shared bound', async () => {
    const target = repository({
      readPublication: vi.fn(async () => ({ kind: 'overflow' as const }))
    });
    const result = await createBookingAvailabilityPublicationProvider(
      baseOptions(target)
    ).value.readAvailability({
      resourceReference: RESOURCE_ID,
      rangeStartDate: '2026-09-01',
      rangeEndDate: '2027-09-01',
      correlationId: 'calendar-publication-2'
    });
    expect(result).toEqual({
      ok: false,
      error: {
        code: 'unavailable',
        retryable: true,
        correlationId: 'calendar-publication-2'
      }
    });
  });
});
