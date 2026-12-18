import { describe, expect, it } from 'vitest';

import { createBookingPublicAvailabilityPageService } from '@carlinacms/module-booking/server/public-availability';
import type { AvailabilityPublicationRequest } from '@carlinacms/domain-contracts/calendar-channel-capabilities';

const resource = {
  id: 'seaside-villa',
  code: 'villa',
  label: 'Seaside Villa',
  timezone: 'Europe/Warsaw',
  currency: 'PLN',
  state: 'active' as const,
  version: 1,
  updatedAt: '2026-08-30T20:00:00.000Z'
};

describe('Booking public availability page service', () => {
  it('uses the private resource timezone and returns only the safe projection', async () => {
    const requests: AvailabilityPublicationRequest[] = [];
    const service = createBookingPublicAvailabilityPageService({
      horizonDays: 30,
      clock: { now: () => new Date('2026-08-30T22:30:00.000Z') },
      resourceReader: { readResource: async () => resource },
      publicationSource: {
        readAvailability: async (request) => {
          requests.push(request);
          return {
            ok: true,
            value: {
              snapshotVersion: 'availability-publication-snapshot-v1',
              snapshotHash: 'a'.repeat(64),
              generatedAt: '2026-08-30T22:30:00.000Z',
              ...request,
              entries: [
                {
                  publicationKey: 'private-hold-1',
                  startDate: '2026-09-02',
                  endDate: '2026-09-04',
                  revision: 2,
                  updatedAt: '2026-08-30T20:00:00.000Z',
                  origin: 'internal'
                }
              ]
            }
          };
        }
      }
    });

    const result = await service.read(resource.id);
    expect(result).toEqual({
      ok: true,
      data: {
        today: '2026-08-31',
        availability: {
          contractVersion: 'booking-public-availability-v1',
          rangeStartDate: '2026-08-31',
          rangeEndDate: '2026-09-30',
          generatedAt: '2026-08-30T22:30:00.000Z',
          unavailableIntervals: [
            { startDate: '2026-09-02', endDate: '2026-09-04' }
          ]
        }
      }
    });
    expect(requests).toHaveLength(1);
    expect(JSON.stringify(result)).not.toMatch(
      /private-hold|resourceReference|snapshotHash|origin/iu
    );
  });

  it('optionally enriches the safe projection and degrades to dates-only if pricing is unavailable', async () => {
    const base = {
      horizonDays: 3,
      clock: { now: () => new Date('2026-08-30T12:00:00.000Z') },
      resourceReader: { readResource: async () => resource },
      publicationSource: {
        readAvailability: async (request: AvailabilityPublicationRequest) => ({
          ok: true as const,
          value: {
            snapshotVersion: 'availability-publication-snapshot-v1' as const,
            snapshotHash: 'a'.repeat(64),
            generatedAt: '2026-08-30T12:00:00.000Z',
            ...request,
            entries: []
          }
        })
      }
    };
    const enriched = await createBookingPublicAvailabilityPageService({
      ...base,
      nightlyRateReader: {
        readNightlyRates: async (request) => ({
          ...request,
          rates: [
            { date: '2026-08-30', amountMinor: 40_000 },
            { date: '2026-08-31', amountMinor: 45_000 },
            { date: '2026-09-01', amountMinor: 50_000 }
          ]
        })
      }
    }).read(resource.id);
    expect(enriched.ok && enriched.data.availability).toMatchObject({
      contractVersion: 'booking-public-availability-v2',
      nightlyRates: {
        currency: 'PLN',
        rates: [
          { amountMinor: 40_000 },
          { amountMinor: 45_000 },
          { amountMinor: 50_000 }
        ]
      }
    });

    const degraded = await createBookingPublicAvailabilityPageService({
      ...base,
      nightlyRateReader: {
        readNightlyRates: async () => {
          throw new Error('pricing down');
        }
      }
    }).read(resource.id);
    expect(degraded.ok && degraded.data.availability.contractVersion).toBe(
      'booking-public-availability-v1'
    );
  });

  it('fails closed for archived resources, invalid zones, and provider errors', async () => {
    const base = {
      clock: { now: () => new Date('2026-08-30T12:00:00.000Z') },
      publicationSource: {
        readAvailability: async () => ({
          ok: false as const,
          error: {
            code: 'unavailable' as const,
            retryable: true,
            correlationId: 'availability-test'
          }
        })
      }
    };
    await expect(
      createBookingPublicAvailabilityPageService({
        ...base,
        resourceReader: {
          readResource: async () => ({
            ...resource,
            state: 'archived' as const
          })
        }
      }).read(resource.id)
    ).resolves.toEqual({ ok: false, kind: 'not-found' });
    await expect(
      createBookingPublicAvailabilityPageService({
        ...base,
        resourceReader: {
          readResource: async () => ({ ...resource, timezone: 'Not/A_Zone' })
        }
      }).read(resource.id)
    ).resolves.toEqual({ ok: false, kind: 'unavailable' });
    await expect(
      createBookingPublicAvailabilityPageService({
        ...base,
        resourceReader: { readResource: async () => resource }
      }).read(resource.id)
    ).resolves.toEqual({ ok: false, kind: 'unavailable' });
  });

  it('rejects unbounded service configuration', () => {
    expect(() =>
      createBookingPublicAvailabilityPageService({
        horizonDays: 551,
        resourceReader: { readResource: async () => resource },
        publicationSource: {
          readAvailability: async () => {
            throw new Error('unreachable');
          }
        }
      })
    ).toThrow(TypeError);
  });
});
