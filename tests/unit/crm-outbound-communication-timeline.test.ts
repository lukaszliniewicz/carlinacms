import { describe, expect, it, vi } from 'vitest';
import {
  outboundCommunicationTimelineCapability,
  type OutboundCommunicationTimelineRequest
} from '../../packages/cms-core/src/private-domain-capabilities';
import { createCrmOutboundCommunicationTimelineProvider } from '../../packages/modules/crm/src/server/provider';
import type {
  CrmOutboundCommunicationTimelineRepository,
  CrmOutboundCommunicationTimelineProviderOptions
} from '../../packages/modules/crm/src/server/communication-timeline-contracts';
import type { CrmDatabase } from '../../packages/modules/crm/src/server/database';

const request: OutboundCommunicationTimelineRequest = {
  partyId: 'party-1',
  dispatchId: 'dispatch-1',
  owner: 'carlinacms.booking',
  topic: 'reservation-confirmation',
  locale: 'pl-PL',
  acceptedAt: '2026-08-27T12:00:00.123Z',
  correlationId: 'worker-correlation-1'
};

function repository(
  outcome: 'recorded' | 'replayed' | 'not-found' | 'conflict' = 'recorded'
): CrmOutboundCommunicationTimelineRepository & {
  calls: Parameters<
    CrmOutboundCommunicationTimelineRepository['recordAccepted']
  >[];
} {
  const calls: Parameters<
    CrmOutboundCommunicationTimelineRepository['recordAccepted']
  >[] = [];
  return {
    calls,
    recordAccepted: vi.fn<
      CrmOutboundCommunicationTimelineRepository['recordAccepted']
    >(
      async (
        ...args: Parameters<
          CrmOutboundCommunicationTimelineRepository['recordAccepted']
        >
      ) => {
        calls.push(args);
        return { outcome };
      }
    )
  };
}

function providerFor(
  timelineRepository: CrmOutboundCommunicationTimelineRepository,
  overrides: Partial<CrmOutboundCommunicationTimelineProviderOptions> = {}
) {
  return createCrmOutboundCommunicationTimelineProvider({
    database: {} as CrmDatabase,
    repository: timelineRepository,
    clock: { now: () => new Date('2026-08-27T12:00:01.000Z') },
    idFactory: { next: () => 'interaction-1' },
    auditCorrelationIdFactory: { next: () => 'audit-correlation-1' },
    ...overrides
  });
}

describe('CRM outbound communication timeline capability provider', () => {
  it('publishes the exact Core capability token and forwards normalized metadata only', async () => {
    const timelineRepository = repository();
    const provider = providerFor(timelineRepository);

    expect(provider.capability).toBe(outboundCommunicationTimelineCapability);
    expect(provider.capability.id).toBe('crm.outbound-communication-timeline');
    expect(provider.capability.version).toBe(1);
    const result = await provider.value.recordAccepted(request);

    expect(result).toEqual({
      ok: true,
      outcome: 'recorded',
      correlationId: request.correlationId
    });
    expect(timelineRepository.calls).toHaveLength(1);
    expect(timelineRepository.calls[0]?.[0]).toMatchObject({
      ...request,
      acceptedAt: new Date(request.acceptedAt)
    });
    expect(timelineRepository.calls[0]?.[1]).toMatchObject({
      systemActorId: 'system',
      now: new Date('2026-08-27T12:00:01.000Z')
    });
  });

  it.each([
    ['recorded', 'recorded'],
    ['replayed', 'replayed'],
    ['not-found', 'not-found'],
    ['conflict', 'conflict']
  ] as const)(
    'maps the repository %s result to the closed contract',
    async (repositoryOutcome, expected) => {
      const result = await providerFor(
        repository(repositoryOutcome)
      ).value.recordAccepted(request);
      if (expected === 'recorded' || expected === 'replayed') {
        expect(result).toMatchObject({
          ok: true,
          outcome: expected,
          correlationId: request.correlationId
        });
      } else {
        expect(result).toEqual({
          ok: false,
          error: {
            code: expected,
            retryable: false,
            correlationId: request.correlationId
          }
        });
      }
    }
  );

  it('rejects malformed, extended, and future requests before touching the repository', async () => {
    const timelineRepository = repository();
    const provider = providerFor(timelineRepository);

    await expect(
      provider.value.recordAccepted({ ...request, extra: true } as never)
    ).resolves.toEqual({
      ok: false,
      error: {
        code: 'invalid-input',
        retryable: false,
        correlationId: request.correlationId
      }
    });
    await expect(
      provider.value.recordAccepted({
        ...request,
        acceptedAt: '2026-08-27T12:00:00Z'
      })
    ).resolves.toMatchObject({ ok: false, error: { code: 'invalid-input' } });
    await expect(
      provider.value.recordAccepted({
        ...request,
        acceptedAt: '2026-08-27T12:00:02.000Z'
      })
    ).resolves.toMatchObject({ ok: false, error: { code: 'invalid-input' } });
    expect(timelineRepository.calls).toHaveLength(0);
  });

  it('returns only a retryable unavailable result for repository failures', async () => {
    const failingRepository: CrmOutboundCommunicationTimelineRepository = {
      recordAccepted: vi.fn(async () => {
        throw new Error(
          'database credentials and guest data must not cross the port'
        );
      })
    };
    const result =
      await providerFor(failingRepository).value.recordAccepted(request);
    expect(result).toEqual({
      ok: false,
      error: {
        code: 'unavailable',
        retryable: true,
        correlationId: request.correlationId
      }
    });
    expect(JSON.stringify(result)).not.toContain('guest data');
  });

  it('uses an injected provider-owned actor and rejects an unsafe actor at composition', () => {
    expect(() =>
      providerFor(repository(), {
        systemAuditMetadata: { systemActorId: 'unsafe\u0000actor' }
      })
    ).toThrow();
    expect(() =>
      providerFor(repository(), {
        systemAuditMetadata: { systemActorId: 'x'.repeat(37) }
      })
    ).toThrow();
    const provider = providerFor(repository(), {
      systemAuditMetadata: { systemActorId: 'crm-worker' }
    });
    expect(provider).toBeDefined();
  });
});
