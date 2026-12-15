import { describe, expect, it } from 'vitest';
import { auditEvents } from '../../packages/cms-sveltekit/src/server/db/schema/core';
import {
  crmInteractions,
  crmPartyMergeRedirects,
  crmParties
} from '../../packages/modules/crm/src/server/db-schema';
import { createCrmOutboundCommunicationTimelineRepository } from '../../packages/modules/crm/src/server/communication-timeline-repository';
import type {
  CrmOutboundCommunicationTimelineContext,
  CrmOutboundCommunicationTimelineRequest
} from '../../packages/modules/crm/src/server/communication-timeline-contracts';
import type { CrmDatabase } from '../../packages/modules/crm/src/server/database';

type Party = { id: string; state: string };
type Redirect = { loserPartyId: string; survivorPartyId: string };

interface Scenario {
  readonly discoveredParties: readonly Party[];
  readonly discoveredRedirects: readonly (readonly Redirect[])[];
  readonly lockedParties: readonly Party[];
  readonly lockedRedirects: readonly Redirect[];
  interactions: Record<string, unknown>[];
  readonly inserted: { table: unknown; values: unknown }[];
  duplicateFirstInteraction?: boolean;
}

class FakeQuery {
  private table: unknown;
  private locked = false;
  private partyLimit = false;

  constructor(
    private readonly scenario: Scenario,
    private readonly state: {
      partyReads: number;
      redirectReads: number;
    }
  ) {}

  from(table: unknown) {
    this.table = table;
    return this;
  }

  where() {
    return this;
  }

  limit() {
    this.partyLimit = true;
    return this;
  }

  orderBy() {
    return this;
  }

  for() {
    this.locked = true;
    return this;
  }

  private rows(): unknown[] {
    if (this.table === crmParties) {
      if (this.locked) return [...this.scenario.lockedParties];
      const party = this.scenario.discoveredParties[this.state.partyReads];
      this.state.partyReads += 1;
      return party ? [party] : [];
    }
    if (this.table === crmPartyMergeRedirects) {
      if (this.locked) return [...this.scenario.lockedRedirects];
      const redirects =
        this.scenario.discoveredRedirects[this.state.redirectReads] ?? [];
      this.state.redirectReads += 1;
      return [...redirects];
    }
    if (this.table === crmInteractions) return [...this.scenario.interactions];
    return [];
  }

  then<TResult1 = unknown, TResult2 = never>(
    onfulfilled?:
      ((value: unknown[]) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.rows()).then(onfulfilled, onrejected);
  }
}

class FakeDatabase {
  constructor(private readonly scenario: Scenario) {}

  async transaction<T>(callback: (transaction: any) => Promise<T>): Promise<T> {
    const state = { partyReads: 0, redirectReads: 0 };
    const tx = {
      select: () => new FakeQuery(this.scenario, state),
      insert: (table: unknown) => ({
        values: async (values: unknown) => {
          if (
            table === crmInteractions &&
            this.scenario.duplicateFirstInteraction
          ) {
            this.scenario.duplicateFirstInteraction = false;
            this.scenario.interactions.push(values as Record<string, unknown>);
            throw { code: 'ER_DUP_ENTRY', errno: 1062 };
          }
          this.scenario.inserted.push({ table, values });
        }
      })
    };
    return callback(tx);
  }
}

const request: CrmOutboundCommunicationTimelineRequest = {
  partyId: 'party-loser',
  dispatchId: 'dispatch-1',
  owner: 'carlinacms.booking',
  topic: 'reservation-confirmation',
  locale: 'pl',
  acceptedAt: new Date('2026-08-27T12:00:00.123Z'),
  correlationId: 'worker-correlation-1'
};

const context: CrmOutboundCommunicationTimelineContext = {
  now: new Date('2026-08-27T12:00:01.000Z'),
  idFactory: {
    next: (() => {
      let index = 0;
      return () => `generated-${++index}`;
    })()
  },
  auditCorrelationIdFactory: { next: () => 'audit-correlation-1' },
  systemActorId: 'system'
};

function scenario(overrides: Partial<Scenario> = {}): Scenario {
  return {
    discoveredParties: [{ id: 'party-loser', state: 'active' }],
    discoveredRedirects: [[]],
    lockedParties: [{ id: 'party-loser', state: 'active' }],
    lockedRedirects: [],
    interactions: [],
    inserted: [],
    ...overrides
  };
}

function repositoryFor(testScenario: Scenario) {
  const database = new FakeDatabase(testScenario);
  return {
    repository: createCrmOutboundCommunicationTimelineRepository(
      database as unknown as CrmDatabase
    ),
    testScenario
  };
}

function existingInteraction(
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    id: 'existing-interaction',
    partyId: 'party-loser',
    originPartyId: null,
    kind: 'email',
    occurredAt: request.acceptedAt,
    title:
      'Outbound communication accepted: carlinacms.booking/reservation-confirmation',
    body: 'owner=carlinacms.booking\ntopic=reservation-confirmation\nlocale=pl\ndispatchId=dispatch-1\nacceptedAt=2026-08-27T12:00:00.123Z',
    locale: 'pl',
    sensitivity: 'personal',
    actorId: 'system',
    correlationId: 'audit-correlation-1',
    requestId: 'crm.outbound-communication:dispatch-1',
    ...overrides
  };
}

describe('CRM outbound communication timeline repository', () => {
  it('creates one email interaction and one PII-free system audit atomically', async () => {
    const { repository, testScenario } = repositoryFor(scenario());

    await expect(repository.recordAccepted(request, context)).resolves.toEqual({
      outcome: 'recorded'
    });
    const interaction = testScenario.inserted.find(
      (item) => item.table === crmInteractions
    )?.values as Record<string, unknown>;
    const audit = testScenario.inserted.find(
      (item) => item.table === auditEvents
    )?.values as Record<string, unknown>;
    expect(interaction).toMatchObject({
      partyId: 'party-loser',
      kind: 'email',
      sensitivity: 'personal',
      title:
        'Outbound communication accepted: carlinacms.booking/reservation-confirmation',
      requestId: 'crm.outbound-communication:dispatch-1',
      occurredAt: new Date('2026-08-27T12:00:00.000Z')
    });
    expect(audit).toMatchObject({
      action: 'crm.communication.accepted',
      entityType: 'crm_interaction',
      actorId: 'system',
      ipAddress: null
    });
    expect(JSON.stringify(audit)).not.toContain('recipient');
    expect(JSON.stringify(audit)).not.toContain('subject');
    expect(JSON.stringify(audit)).not.toContain('body');
  });

  it('returns an exact replay without adding a second interaction or audit', async () => {
    const testScenario = scenario({
      interactions: [
        existingInteraction({
          // The established CRM column is DATETIME(0); the exact instant remains
          // in the metadata body used by the replay comparison.
          occurredAt: new Date('2026-08-27T12:00:00.000Z')
        })
      ]
    });
    const { repository } = repositoryFor(testScenario);

    await expect(repository.recordAccepted(request, context)).resolves.toEqual({
      outcome: 'replayed'
    });
    expect(testScenario.inserted).toHaveLength(0);
  });

  it('rejects sub-second acceptance drift despite the second-precision column', async () => {
    const testScenario = scenario({
      interactions: [
        existingInteraction({
          occurredAt: new Date('2026-08-27T12:00:00.000Z'),
          body: 'owner=carlinacms.booking\ntopic=reservation-confirmation\nlocale=pl\ndispatchId=dispatch-1\nacceptedAt=2026-08-27T12:00:00.999Z'
        })
      ]
    });
    const { repository } = repositoryFor(testScenario);

    await expect(repository.recordAccepted(request, context)).resolves.toEqual({
      outcome: 'conflict'
    });
    expect(testScenario.inserted).toHaveLength(0);
  });

  it('replays after CRM merge provenance updates the interaction origin', async () => {
    const redirect = {
      loserPartyId: 'party-loser',
      survivorPartyId: 'party-survivor'
    };
    const testScenario = scenario({
      discoveredParties: [
        { id: 'party-loser', state: 'merged' },
        { id: 'party-survivor', state: 'active' }
      ],
      discoveredRedirects: [[redirect], []],
      lockedParties: [
        { id: 'party-loser', state: 'merged' },
        { id: 'party-survivor', state: 'active' }
      ],
      lockedRedirects: [redirect],
      interactions: [
        existingInteraction({
          partyId: 'party-survivor',
          originPartyId: 'party-loser'
        })
      ]
    });
    const { repository } = repositoryFor(testScenario);

    await expect(repository.recordAccepted(request, context)).resolves.toEqual({
      outcome: 'replayed'
    });
    expect(testScenario.inserted).toHaveLength(0);
  });

  it('returns conflict when the stable request id exists with semantic drift', async () => {
    const testScenario = scenario({
      interactions: [existingInteraction({ locale: 'en' })]
    });
    const { repository } = repositoryFor(testScenario);

    await expect(repository.recordAccepted(request, context)).resolves.toEqual({
      outcome: 'conflict'
    });
    expect(testScenario.inserted).toHaveLength(0);
  });

  it.each(['missing', 'restricted', 'anonymized'] as const)(
    'fails closed for %s parties',
    async (state) => {
      const testScenario = scenario({
        discoveredParties:
          state === 'missing' ? [] : [{ id: 'party-loser', state }],
        discoveredRedirects: [[]],
        lockedParties: []
      });
      const { repository } = repositoryFor(testScenario);

      await expect(
        repository.recordAccepted(request, context)
      ).resolves.toEqual({ outcome: 'not-found' });
      expect(testScenario.inserted).toHaveLength(0);
    }
  );

  it('resolves a bounded merge redirect and writes to the active survivor', async () => {
    const redirect = {
      loserPartyId: 'party-loser',
      survivorPartyId: 'party-survivor'
    };
    const testScenario = scenario({
      discoveredParties: [
        { id: 'party-loser', state: 'merged' },
        { id: 'party-survivor', state: 'active' }
      ],
      discoveredRedirects: [[redirect], []],
      lockedParties: [
        { id: 'party-loser', state: 'merged' },
        { id: 'party-survivor', state: 'active' }
      ],
      lockedRedirects: [redirect]
    });
    const { repository } = repositoryFor(testScenario);

    await expect(repository.recordAccepted(request, context)).resolves.toEqual({
      outcome: 'recorded'
    });
    const interaction = testScenario.inserted.find(
      (item) => item.table === crmInteractions
    )?.values as Record<string, unknown>;
    expect(interaction.partyId).toBe('party-survivor');
  });

  it('retries a duplicate request-id race and converges to one replay', async () => {
    const testScenario = scenario({
      duplicateFirstInteraction: true,
      interactions: []
    });
    const { repository } = repositoryFor(testScenario);

    await expect(repository.recordAccepted(request, context)).resolves.toEqual({
      outcome: 'replayed'
    });
    expect(
      testScenario.inserted.filter((item) => item.table === crmInteractions)
    ).toHaveLength(0);
    expect(
      testScenario.inserted.filter((item) => item.table === auditEvents)
    ).toHaveLength(0);
  });
});
