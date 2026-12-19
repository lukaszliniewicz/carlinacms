import { describe, expect, it, vi } from 'vitest';

import {
  createPaymentsRepository,
  isRetryablePaymentsTransactionError
} from '@carlinacms/module-payments/server/repository';
import type { PaymentsDatabase } from '@carlinacms/module-payments/server/database';
import type { PaymentsTransitionAudit } from '@carlinacms/module-payments/server/contracts';

/**
 * Pins the Payments transaction loop: three attempts for a transient cause at
 * any bounded depth of the driver error chain, and a single attempt for a
 * constraint failure the classifier refuses.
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
  currency: 'PLN'
};

function repositoryWith(
  transaction: (work: () => unknown) => Promise<unknown>
) {
  return createPaymentsRepository({
    database: { transaction } as unknown as PaymentsDatabase,
    idFactory: { next: () => obligationId }
  });
}

describe('payments transaction retry', () => {
  it('makes three attempts for a nested transient cause and rethrows the third', async () => {
    const failure = {
      name: 'DrizzleQueryError',
      cause: { code: 'ER_LOCK_DEADLOCK', errno: 1213 }
    };
    const transaction = vi.fn(async () => {
      throw failure;
    });
    await expect(
      repositoryWith(transaction).createObligation(input, audit)
    ).rejects.toBe(failure);
    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it('does not retry a constraint failure', async () => {
    const failure = { code: 'ER_NO_REFERENCED_ROW', errno: 1451 };
    const transaction = vi.fn(async () => {
      throw failure;
    });
    await expect(
      repositoryWith(transaction).createObligation(input, audit)
    ).rejects.toBe(failure);
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it('returns the third attempt result', async () => {
    const transaction = vi
      .fn()
      .mockRejectedValueOnce({ code: 'ER_LOCK_WAIT_TIMEOUT' })
      .mockRejectedValueOnce({ sqlState: '40001' })
      .mockResolvedValueOnce({ kind: 'applied' });
    await expect(
      repositoryWith(transaction).createObligation(input, audit)
    ).resolves.toEqual({ kind: 'applied' });
    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it('looks at the caught error and at most three causes below it', () => {
    const deadlock = { code: 'ER_LOCK_DEADLOCK' };
    expect(
      isRetryablePaymentsTransactionError({
        cause: { cause: { cause: deadlock } }
      })
    ).toBe(true);
    expect(
      isRetryablePaymentsTransactionError({
        cause: { cause: { cause: { cause: deadlock } } }
      })
    ).toBe(false);
  });
});
