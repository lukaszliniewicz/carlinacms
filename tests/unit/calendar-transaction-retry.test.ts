import { describe, expect, it, vi } from 'vitest';

import { createCalendarRepository } from '@carlinacms/module-calendar/server/repository';
import type {
  CalendarCommandContext,
  CalendarNormalizedConnectionCreateInput
} from '@carlinacms/module-calendar/server/contracts';
import type { CalendarDatabase } from '@carlinacms/module-calendar/server/database';

/**
 * Pins the Calendar transaction loop: three attempts for its transient
 * classes, no retry for ER_CHECKREAD (1020), and the duplicate receipt race
 * retried only for a command that carries the receipt check.
 */

const command: CalendarCommandContext = {
  requestId: 'request-1',
  requestHash: 'a'.repeat(64),
  correlationId: 'correlation-1',
  actor: { surface: 'admin', actorId: 'admin-1' },
  now: new Date('2026-08-28T12:00:00.000Z'),
  idFactory: { next: () => 'connection-1' }
};

const input: CalendarNormalizedConnectionCreateInput = {
  code: 'main',
  label: 'Main calendar',
  providerKey: 'google',
  providerCalendarKey: 'calendar-1',
  credentialReference: 'credential-ref',
  resourceReference: 'resource-ref',
  direction: 'bidirectional',
  timezone: 'Europe/Warsaw',
  stalenessThresholdSeconds: 900
};

function repositoryWith(
  transaction: (work: () => unknown) => Promise<unknown>
) {
  return createCalendarRepository({
    database: { transaction } as unknown as CalendarDatabase
  });
}

function failing(error: unknown) {
  return vi.fn(async () => {
    throw error;
  });
}

describe('calendar transaction retry', () => {
  it('makes three attempts and returns the third result', async () => {
    const transaction = vi
      .fn()
      .mockRejectedValueOnce({ code: 'ER_LOCK_DEADLOCK', errno: 1213 })
      .mockRejectedValueOnce({ code: 'ER_LOCK_WAIT_TIMEOUT', errno: 1205 })
      .mockResolvedValueOnce({ kind: 'conflict' });
    const repository = repositoryWith(transaction);
    await expect(repository.createConnection(input, command)).resolves.toEqual({
      kind: 'conflict'
    });
    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it('stops after the third transient failure and rethrows it', async () => {
    const failure = { code: 'ER_LOCK_DEADLOCK', errno: 1213 };
    const transaction = failing(failure);
    const repository = repositoryWith(transaction);
    await expect(repository.createConnection(input, command)).rejects.toBe(
      failure
    );
    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it('does not treat ER_CHECKREAD as retryable', async () => {
    const transaction = failing({ code: 'ER_CHECKREAD', errno: 1020 });
    const repository = repositoryWith(transaction);
    await expect(repository.createConnection(input, command)).rejects.toEqual({
      code: 'ER_CHECKREAD',
      errno: 1020
    });
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it('retries its own receipt race only on a command path', async () => {
    const receiptRace = {
      code: 'ER_DUP_ENTRY',
      errno: 1062,
      sqlMessage:
        "Duplicate entry 'request-1' for key 'calendar_command_receipts.PRIMARY'"
    };
    const commandTransaction = failing(receiptRace);
    await expect(
      repositoryWith(commandTransaction).createConnection(input, command)
    ).rejects.toBe(receiptRace);
    expect(commandTransaction).toHaveBeenCalledTimes(3);

    const readTransaction = failing(receiptRace);
    await expect(
      repositoryWith(readTransaction).findCompletedConnectionCreate(
        'request-1',
        command.actor,
        'main'
      )
    ).rejects.toBe(receiptRace);
    expect(readTransaction).toHaveBeenCalledTimes(1);
  });

  it('leaves other duplicate keys and other failures alone', async () => {
    const otherDuplicate = {
      code: 'ER_DUP_ENTRY',
      errno: 1062,
      sqlMessage:
        "Duplicate entry 'main' for key 'calendar_connections.code_unique'"
    };
    const duplicateTransaction = failing(otherDuplicate);
    await expect(
      repositoryWith(duplicateTransaction).createConnection(input, command)
    ).rejects.toBe(otherDuplicate);
    expect(duplicateTransaction).toHaveBeenCalledTimes(1);

    const other = failing({ code: 'ER_QUERY_INTERRUPTED', errno: 1317 });
    await expect(
      repositoryWith(other).createConnection(input, command)
    ).rejects.toEqual({ code: 'ER_QUERY_INTERRUPTED', errno: 1317 });
    expect(other).toHaveBeenCalledTimes(1);
  });
});
