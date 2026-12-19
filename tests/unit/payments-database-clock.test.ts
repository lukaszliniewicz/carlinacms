import { describe, expect, it } from 'vitest';

import { createPaymentsRepository } from '@carlinacms/module-payments/server/repository';
import type { PaymentsDatabase } from '@carlinacms/module-payments/server/database';
import type { PaymentsTransitionAudit } from '@carlinacms/module-payments/server/contracts';

/**
 * Pins the Payments repository clock read: a UTC DATETIME(6) string selects
 * the provisioning deadline branch and anything unparseable throws the
 * repository's own message.
 */

const obligationId = '11111111-1111-4111-8111-111111111111';
const audit: PaymentsTransitionAudit = {
  action: 'payments.obligation.create',
  entityType: 'payments_obligation',
  entityId: obligationId,
  nextState: 'open',
  requestId: 'request-1',
  requestHash: 'a'.repeat(64),
  correlationId: 'correlation-1',
  actor: { surface: 'system', systemActorId: 'worker' },
  at: new Date('2026-08-28T12:00:00.123Z')
};
const input = {
  id: obligationId,
  ownerReference: 'owner-1',
  kind: 'deposit' as const,
  amountMinor: 100,
  currency: 'PLN',
  provisioningDeadlineAt: new Date('2026-08-29T00:00:00.000Z')
};

function databaseReturning(now: unknown) {
  const tx = {
    select() {
      const chain: Record<string, unknown> = {};
      for (const method of ['from', 'where', 'limit', 'for', 'orderBy'])
        chain[method] = () => chain;
      chain.then = (
        resolve: (value: unknown[]) => unknown,
        reject?: (reason: unknown) => unknown
      ) => Promise.resolve([]).then(resolve, reject);
      return chain;
    },
    execute: async () => [[{ now }], []],
    insert: () => ({ values: async () => ({ affectedRows: 1 }) }),
    update: () => ({
      set: () => ({ where: async () => ({ affectedRows: 1 }) })
    })
  };
  return {
    transaction: async (work: (value: typeof tx) => unknown) => work(tx)
  } as unknown as PaymentsDatabase;
}

function createObligation(database: PaymentsDatabase) {
  return createPaymentsRepository({
    database,
    idFactory: { next: () => obligationId }
  }).createObligation(input, audit);
}

describe('payments repository database clock', () => {
  it('compares the parsed UTC DATETIME with the provisioning deadline', async () => {
    await expect(
      createObligation(databaseReturning('2026-08-30 00:00:00.000000'))
    ).resolves.toEqual({ kind: 'expired' });
  });

  it('throws its own message for an unparseable value', async () => {
    for (const value of ['not a timestamp', null, undefined]) {
      await expect(createObligation(databaseReturning(value))).rejects.toThrow(
        'Payments database returned an invalid UTC timestamp.'
      );
    }
  });
});
