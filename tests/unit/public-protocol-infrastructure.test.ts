import { createHmac, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import {
  createDatabaseBackedPublicProtocolGuardPorts,
  createDatabaseBackedPublicProtocolMaintenance,
  createPublicProtocolBoundCsrfProtector,
  createPublicProtocolCsrfProtector,
  readUniquePublicProtocolCookie,
  type PublicProtocolDatabase,
  type PublicProtocolKeyedProtector
} from '@carlinacms/sveltekit/server/operations';
import {
  publicProtocolAuditEvents,
  publicProtocolIdempotencyClaims,
  publicProtocolRateLimits
} from '@carlinacms/sveltekit/server/db/schema/core';

type Table =
  | typeof publicProtocolRateLimits
  | typeof publicProtocolIdempotencyClaims
  | typeof publicProtocolAuditEvents;

function tableRows(table: Table, rows: FakeDatabase['rows']) {
  if (table === publicProtocolRateLimits) return rows.rate;
  if (table === publicProtocolIdempotencyClaims) return rows.claims;
  return rows.audit;
}

class FakeDatabase implements PublicProtocolDatabase {
  readonly rows = {
    rate: [] as any[],
    claims: [] as any[],
    audit: [] as any[]
  };
  private queue = Promise.resolve();

  async transaction<T>(callback: (transaction: any) => Promise<T>): Promise<T> {
    const result = this.queue.then(() => callback(new FakeTransaction(this)));
    this.queue = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  }

  select(..._args: never[]): any {
    throw new Error('select must be called inside a transaction');
  }
  insert(..._args: never[]): any {
    throw new Error('insert must be called inside a transaction');
  }
  update(..._args: never[]): any {
    throw new Error('update must be called inside a transaction');
  }
  delete(..._args: never[]): any {
    throw new Error('delete must be called inside a transaction');
  }
}

class FakeTransaction {
  constructor(private readonly database: FakeDatabase) {}

  insert(table: Table) {
    return {
      values: (values: any) => {
        if (table === publicProtocolAuditEvents) {
          tableRows(table, this.database.rows).push({
            ...values,
            createdAt: values.createdAt ?? new Date(),
            updatedAt: values.updatedAt ?? new Date()
          });
        }
        return {
          onDuplicateKeyUpdate: async () => {
            const rows = tableRows(table, this.database.rows);
            const duplicate =
              table === publicProtocolRateLimits
                ? rows.some(
                    (row) =>
                      row.protocolId === values.protocolId &&
                      row.partitionHash === values.partitionHash
                  )
                : table === publicProtocolIdempotencyClaims
                  ? rows.some(
                      (row) =>
                        row.protocolId === values.protocolId &&
                        row.partitionHash === values.partitionHash &&
                        row.keyHash === values.keyHash
                    )
                  : false;
            if (!duplicate) {
              rows.push({
                ...values,
                createdAt: values.createdAt ?? new Date(),
                updatedAt: values.updatedAt ?? new Date()
              });
            }
            return { affectedRows: duplicate ? 0 : 1 };
          }
        };
      }
    };
  }

  select() {
    let rows: any[] = [];
    const query: any = {
      from: (table: Table) => {
        rows = tableRows(table, this.database.rows);
        return query;
      },
      where: () => query,
      limit: () => query,
      for: async () => rows
    };
    return query;
  }

  update(table: Table) {
    return {
      set: (values: any) => ({
        where: async () => {
          const rows = tableRows(table, this.database.rows);
          const row = rows[0];
          if (!row) return { affectedRows: 0 };
          Object.assign(row, values);
          return { affectedRows: 1 };
        }
      })
    };
  }
}

class MaintenanceFakeDatabase implements PublicProtocolDatabase {
  readonly rows = {
    rate: [] as any[],
    claims: [] as any[],
    audit: [] as any[]
  };
  constructor(readonly current = new Date('2026-08-24T00:00:00.000Z')) {}

  async transaction<T>(callback: (transaction: any) => Promise<T>): Promise<T> {
    return callback(new MaintenanceFakeTransaction(this));
  }

  select(..._args: never[]): any {
    throw new Error('select must be called inside a transaction');
  }
  insert(..._args: never[]): any {
    throw new Error('insert must be called inside a transaction');
  }
  update(..._args: never[]): any {
    throw new Error('update must be called inside a transaction');
  }
  delete(..._args: never[]): any {
    throw new Error('delete must be called inside a transaction');
  }
}

class MaintenanceFakeTransaction {
  private selected: any[] = [];
  private selectedTable: Table | undefined;
  private selections = new Map<Table, any[][]>();

  constructor(private readonly database: MaintenanceFakeDatabase) {}

  select(selection?: Record<string, unknown>) {
    const query: any = {
      from: (table: Table) => {
        this.selectedTable = table;
        return query;
      },
      where: () => query,
      orderBy: () => query,
      limit: (limit: number) => {
        const rows = this.rowsForSelection(selection);
        this.selected = rows.slice(0, limit);
        const selections = this.selections.get(this.selectedTable!) ?? [];
        selections.push(this.selected);
        this.selections.set(this.selectedTable!, selections);
        return query;
      },
      for: async () => this.selected,
      then: (
        resolve: (value: any[]) => unknown,
        reject: (error: unknown) => unknown
      ) => Promise.resolve(this.selected).then(resolve, reject)
    };
    return query;
  }

  private rowsForSelection(selection?: Record<string, unknown>) {
    const now = this.database.current.getTime();
    const rows =
      this.selectedTable === publicProtocolRateLimits
        ? this.database.rows.rate.filter(
            (row) => new Date(row.windowExpiresAt).getTime() <= now
          )
        : this.selectedTable === publicProtocolAuditEvents
          ? this.database.rows.audit.filter(
              (row) => new Date(row.createdAt).getTime() < now
            )
          : Object.keys(selection ?? {}).includes('status')
            ? this.database.rows.claims.filter(
                (row) =>
                  row.status === 'retryable' &&
                  new Date(row.expiresAt).getTime() <= now
              )
            : Object.keys(selection ?? {}).length === 1
              ? this.database.rows.claims.filter(
                  (row) =>
                    row.status === 'completed' &&
                    new Date(row.expiresAt).getTime() <= now
                )
              : this.database.rows.claims.filter(
                  (row) =>
                    row.status === 'claimed' &&
                    new Date(row.expiresAt).getTime() <= now
                );
    return rows;
  }

  delete(table: Table) {
    return {
      where: async () => {
        const rows = tableRows(table, this.database.rows);
        const selections = this.selections.get(table) ?? [];
        while (selections[0]?.length === 0) selections.shift();
        const selected = selections.shift() ?? [];
        this.selections.set(table, selections);
        const target = selected[0];
        const index = rows.indexOf(target);
        if (index < 0) return { affectedRows: 0 };
        rows.splice(index, 1);
        selected.splice(0, 1);
        this.selected = this.selected.slice(1);
        return { affectedRows: 1 };
      }
    };
  }

  update(table: Table) {
    return {
      set: (values: Record<string, unknown>) => ({
        where: async () => {
          const selected = this.selections.get(table)?.[0] ?? this.selected;
          const target = selected[0];
          if (
            !target ||
            tableRows(table, this.database.rows).indexOf(target) < 0
          )
            return { affectedRows: 0 };
          Object.assign(target, values);
          return { affectedRows: 1 };
        }
      })
    };
  }
}

const protector: PublicProtocolKeyedProtector = {
  digest(value, purpose) {
    return createHmac('sha256', 'unit-test-key')
      .update(`${purpose}\0${value}`, 'utf8')
      .digest('hex');
  }
};

function options(
  database = new FakeDatabase(),
  now = () => new Date('2026-08-24T00:00:00.000Z')
) {
  return {
    database,
    canonicalOrigin: 'https://example.test',
    policies: {
      'booking.request': {
        windowSeconds: 10,
        maxRequests: 2,
        idempotencyTtlSeconds: 20,
        maxRetryAfterSeconds: 30
      }
    },
    keyedProtector: protector,
    durableHandoffVerifier: async () => true,
    now
  } as const;
}

describe('database-backed public protocol ports', () => {
  it('requires durable dependencies and validates bounded policies', () => {
    expect(() =>
      createDatabaseBackedPublicProtocolGuardPorts({
        ...options(),
        database: null as never
      })
    ).toThrow(/database/i);
    expect(() =>
      createDatabaseBackedPublicProtocolGuardPorts({
        ...options(),
        canonicalOrigin: 'http://example.test'
      })
    ).toThrow(/HTTPS/i);
    expect(() =>
      createDatabaseBackedPublicProtocolGuardPorts({
        ...options(),
        canonicalOrigin: 'http://127.0.0.1:5173',
        allowLoopbackHttpDevelopment: true
      })
    ).not.toThrow();
    expect(() =>
      createDatabaseBackedPublicProtocolGuardPorts({
        ...options(),
        policies: {
          'booking.request': {
            ...options().policies['booking.request'],
            maxRequests: 0
          }
        }
      })
    ).toThrow(/count/i);
    expect(() =>
      createDatabaseBackedPublicProtocolGuardPorts({
        ...options(),
        durableHandoffVerifier: undefined as never
      })
    ).toThrow(/handoff/i);
    expect(() =>
      createDatabaseBackedPublicProtocolGuardPorts({
        ...options(),
        keyedProtector: { digest: () => 'raw' }
      })
    ).toThrow(/digest/i);
    expect(() =>
      createDatabaseBackedPublicProtocolGuardPorts({
        ...options(),
        keyedProtector: {
          digest: (value) =>
            createHmac('sha256', 'unit-test-key').update(value).digest('hex')
        }
      })
    ).toThrow(/domain-separate/i);
    let invocation = 0;
    expect(() =>
      createDatabaseBackedPublicProtocolGuardPorts({
        ...options(),
        keyedProtector: {
          digest: (value, purpose) =>
            createHmac('sha256', 'unit-test-key')
              .update(`${purpose}:${value}:${(invocation += 1)}`)
              .digest('hex')
        }
      })
    ).toThrow(/deterministic/i);
  });

  it('normalizes canonical origins, rejects opaque/multiple origins, and ignores forwarded headers', () => {
    const ports = createDatabaseBackedPublicProtocolGuardPorts(options());
    expect(
      ports.canonicalOrigin.isSameOrigin(
        new Request('https://example.test/submit', {
          headers: {
            origin: 'https://example.test',
            'x-forwarded-host': 'attacker.test'
          }
        })
      )
    ).toBe(true);
    expect(
      ports.canonicalOrigin.isSameOrigin(
        new Request('https://example.test/submit', {
          headers: { origin: 'https://example.test, https://attacker.test' }
        })
      )
    ).toBe(false);
    expect(
      ports.canonicalOrigin.isSameOrigin(
        new Request('https://example.test/submit', {
          headers: { origin: 'null' }
        })
      )
    ).toBe(false);
    expect(
      ports.canonicalOrigin.isSameOrigin(
        new Request('https://example.test/submit', {
          headers: { origin: 'https://example.test/path' }
        })
      )
    ).toBe(false);
    expect(
      ports.canonicalOrigin.isSameOrigin(
        new Request('https://example.test/submit', {
          headers: { origin: 'https://other.test' }
        })
      )
    ).toBe(false);
    expect(
      ports.canonicalOrigin.isSameOrigin(
        new Request('https://example.test/submit')
      )
    ).toBe(false);
  });

  it('uses a durable fixed window, resets expiry, bounds retry-after, and serializes races', async () => {
    const database = new FakeDatabase();
    let current = new Date('2026-08-24T00:00:00.000Z');
    const ports = createDatabaseBackedPublicProtocolGuardPorts(
      options(database, () => current)
    );
    const input = {
      protocolId: 'booking.request',
      partition: 'ip:private-hash',
      correlationId: 'corr-1234'
    };
    expect(await ports.abuseLimiter.check(input)).toEqual({ allowed: true });
    expect(await ports.abuseLimiter.check(input)).toEqual({ allowed: true });
    expect(await ports.abuseLimiter.check(input)).toMatchObject({
      allowed: false,
      retryAfterSeconds: 10
    });
    expect(JSON.stringify(database.rows)).not.toContain('ip:private-hash');
    current = new Date('2026-08-24T00:00:00.000Z');
    current.setSeconds(current.getSeconds() + 11);
    expect(await ports.abuseLimiter.check(input)).toEqual({ allowed: true });

    const raceDatabase = new FakeDatabase();
    const racePorts = createDatabaseBackedPublicProtocolGuardPorts(
      options(raceDatabase, () => current)
    );
    const concurrent = await Promise.all([
      racePorts.abuseLimiter.check({ ...input, partition: 'other' }),
      racePorts.abuseLimiter.check({ ...input, partition: 'other' }),
      racePorts.abuseLimiter.check({ ...input, partition: 'other' })
    ]);
    expect(concurrent.filter((result) => result.allowed)).toHaveLength(2);
    expect(concurrent.filter((result) => !result.allowed)).toHaveLength(1);
  });

  it('preserves a one-second window and TTL that begin at a sub-second boundary', async () => {
    const database = new FakeDatabase();
    let current = new Date('2026-08-24T00:00:00.900Z');
    const ports = createDatabaseBackedPublicProtocolGuardPorts({
      ...options(database, () => current),
      policies: {
        'booking.request': {
          windowSeconds: 1,
          maxRequests: 1,
          idempotencyTtlSeconds: 1,
          maxRetryAfterSeconds: 30
        }
      }
    });
    const rateInput = {
      protocolId: 'booking.request',
      partition: 'precision-partition',
      correlationId: 'corr-1234'
    };
    expect(await ports.abuseLimiter.check(rateInput)).toEqual({
      allowed: true
    });

    current = new Date('2026-08-24T00:00:01.899Z');
    expect(await ports.abuseLimiter.check(rateInput)).toMatchObject({
      allowed: false,
      retryAfterSeconds: 1
    });
    current = new Date('2026-08-24T00:00:01.901Z');
    expect(await ports.abuseLimiter.check(rateInput)).toEqual({
      allowed: true
    });

    const idempotencyInput = {
      protocolId: 'booking.request',
      partition: 'precision-partition',
      key: 'precision-key',
      payloadHash: 'a'.repeat(64)
    };
    const first = await ports.idempotency.claim(idempotencyInput);
    expect(first.kind).toBe('claimed');
    current = new Date('2026-08-24T00:00:02.899Z');
    expect(await ports.idempotency.claim(idempotencyInput)).toMatchObject({
      kind: 'in-progress'
    });
    current = new Date('2026-08-24T00:00:02.901Z');
    expect(await ports.idempotency.claim(idempotencyInput)).toMatchObject({
      kind: 'claimed'
    });
  });

  it('implements idempotency claim, conflict, in-progress, replay, expiry reclaim, and secret-token completion', async () => {
    const database = new FakeDatabase();
    let current = new Date('2026-08-24T00:00:00.000Z');
    const ports = createDatabaseBackedPublicProtocolGuardPorts(
      options(database, () => current)
    );
    const input = {
      protocolId: 'booking.request',
      partition: 'ip:private-hash',
      key: 'booking-1234',
      payloadHash: 'a'.repeat(64)
    };
    const first = await ports.idempotency.claim(input);
    expect(first.kind).toBe('claimed');
    if (first.kind !== 'claimed') return;
    expect(first.correlationId).toMatch(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/);
    expect(first.receivedAt).toBe('2026-08-24T00:00:00.000Z');
    expect(database.rows.claims[0].correlationId).toBe(first.correlationId);
    expect(database.rows.claims[0].receivedAt).toEqual(current);
    expect(database.rows.claims[0].payloadHash).not.toBe(input.payloadHash);
    expect(database.rows.claims[0].payloadHash).toMatch(/^[a-f0-9]{64}$/);
    for (const status of [204, 205, 304]) {
      await expect(
        ports.idempotency.complete({
          claimToken: first.claimToken,
          response: { status, body: { result: { code: 'accepted' } } } as never
        })
      ).rejects.toThrow(/status|combination|envelope|supported/i);
    }
    expect(await ports.idempotency.claim(input)).toEqual({
      kind: 'in-progress',
      correlationId: first.correlationId,
      receivedAt: first.receivedAt
    });
    expect(
      await ports.idempotency.claim({ ...input, payloadHash: 'b'.repeat(64) })
    ).toEqual({
      kind: 'conflict',
      correlationId: first.correlationId,
      receivedAt: first.receivedAt
    });
    expect(JSON.stringify(database.rows)).not.toContain('ip:private-hash');
    expect(JSON.stringify(database.rows)).not.toContain('booking-1234');
    expect(JSON.stringify(database.rows)).not.toContain(first.claimToken);

    await expect(
      ports.idempotency.complete({
        claimToken: first.claimToken,
        response: {
          status: 201,
          body: { email: 'guest@example.test' }
        } as never
      })
    ).rejects.toThrow(/body|envelope|supported/i);
    await ports.idempotency.complete({
      claimToken: first.claimToken,
      response: {
        status: 201,
        body: { result: { code: 'accepted' } }
      }
    });
    const replay = await ports.idempotency.claim(input);
    expect(replay).toMatchObject({
      kind: 'replay',
      response: { status: 201, body: { result: { code: 'accepted' } } },
      correlationId: first.correlationId,
      receivedAt: first.receivedAt
    });
    await expect(
      ports.idempotency.complete({
        claimToken: first.claimToken,
        response: { status: 200, body: { result: { code: 'accepted' } } }
      })
    ).rejects.toThrow(/stale|completed/i);
    await expect(
      ports.idempotency.complete({
        claimToken: 'wrong-token-that-is-long-enough-123456',
        response: { status: 200, body: { result: { code: 'accepted' } } }
      })
    ).rejects.toThrow(/not found/i);

    current = new Date('2026-08-24T00:00:21.000Z');
    const reclaimed = await ports.idempotency.claim(input);
    expect(reclaimed.kind).toBe('claimed');
    if (reclaimed.kind === 'claimed') {
      expect(reclaimed.correlationId).toBe(first.correlationId);
      expect(reclaimed.receivedAt).toBe(first.receivedAt);
      expect(database.rows.claims[0].claimedAt).toEqual(current);
      expect(database.rows.claims[0].receivedAt).toEqual(
        new Date('2026-08-24T00:00:00.000Z')
      );
    }

    database.rows.claims[0].receivedAt = new Date('not-a-date');
    await expect(ports.idempotency.claim(input)).rejects.toThrow(
      /receivedAt|timestamp/i
    );
  });

  it('releases and reacquires an unexpired retryable claim without extending its workflow window', async () => {
    const database = new FakeDatabase();
    let current = new Date('2026-08-24T00:00:00.123Z');
    const ports = createDatabaseBackedPublicProtocolGuardPorts(
      options(database, () => current)
    );
    const input = {
      protocolId: 'booking.request',
      partition: 'retryable-partition',
      key: 'retryable-1234',
      payloadHash: 'a'.repeat(64)
    };
    const first = await ports.idempotency.claim(input);
    expect(first.kind).toBe('claimed');
    if (first.kind !== 'claimed') return;
    const originalExpiry = new Date(database.rows.claims[0].expiresAt);
    const originalReceivedAt = new Date(database.rows.claims[0].receivedAt);
    const originalLockVersion = database.rows.claims[0].lockVersion;
    const releaseForRetry = (
      ports.idempotency as typeof ports.idempotency & {
        releaseForRetry: (releaseInput: {
          readonly claimToken: string;
        }) => Promise<void>;
      }
    ).releaseForRetry;

    await releaseForRetry({ claimToken: first.claimToken });
    expect(database.rows.claims[0]).toMatchObject({
      status: 'retryable',
      responseStatus: null,
      response: null,
      completedAt: null,
      lockVersion: originalLockVersion + 1
    });
    expect(database.rows.claims[0].claimTokenHash).not.toBe(
      protector.digest(first.claimToken, 'public-protocol.claim-token')
    );
    expect(database.rows.claims[0].expiresAt).toEqual(originalExpiry);
    expect(database.rows.claims[0].receivedAt).toEqual(originalReceivedAt);
    await expect(
      ports.idempotency.complete({
        claimToken: first.claimToken,
        response: { status: 200, body: { result: { code: 'accepted' } } }
      })
    ).rejects.toThrow(/not found|stale/i);

    current = new Date('2026-08-24T00:00:02.987Z');
    const second = await ports.idempotency.claim(input);
    expect(second.kind).toBe('claimed');
    if (second.kind !== 'claimed') return;
    expect(second.claimToken).not.toBe(first.claimToken);
    expect(second.correlationId).toBe(first.correlationId);
    expect(second.receivedAt).toBe(first.receivedAt);
    expect(database.rows.claims[0].claimedAt).toEqual(current);
    expect(database.rows.claims[0].expiresAt).toEqual(originalExpiry);
    expect(database.rows.claims[0].receivedAt).toEqual(originalReceivedAt);
    expect(database.rows.claims[0].lockVersion).toBe(originalLockVersion + 2);
    await expect(
      ports.idempotency.claim({ ...input, payloadHash: 'b'.repeat(64) })
    ).resolves.toMatchObject({
      kind: 'conflict',
      correlationId: first.correlationId,
      receivedAt: first.receivedAt
    });
    await ports.idempotency.complete({
      claimToken: second.claimToken,
      response: { status: 200, body: { result: { code: 'accepted' } } }
    });
    await expect(
      releaseForRetry({ claimToken: second.claimToken })
    ).rejects.toThrow(/retry|stale|completed/i);
  });

  it('prunes expired retryable claims separately from expired claimed work', async () => {
    const database = new MaintenanceFakeDatabase();
    const expired = new Date('2026-08-23T23:59:00.000Z');
    database.rows.claims.push(
      {
        id: 'retryable-old',
        protocolId: 'booking.request',
        correlationId: 'corr-retryable-old',
        status: 'retryable',
        claimedAt: new Date('2026-08-23T23:00:00.000Z'),
        expiresAt: expired,
        lockVersion: 4
      },
      {
        id: 'claimed-old',
        protocolId: 'booking.request',
        correlationId: 'corr-claimed-old',
        status: 'claimed',
        claimedAt: new Date('2026-08-23T23:00:00.000Z'),
        expiresAt: expired,
        lockVersion: 5
      }
    );
    const maintenance = createDatabaseBackedPublicProtocolMaintenance({
      database,
      now: () => database.current,
      verifyReconciliation: () => true
    });
    await expect(
      maintenance.prune({
        auditBefore: new Date('2026-08-24T00:00:00.000Z'),
        limit: 10
      })
    ).resolves.toMatchObject({ retryableIdempotencyDeleted: 1 });
    expect(database.rows.claims.map((row) => row.id)).toEqual(['claimed-old']);
    await expect(
      maintenance.inspectExpiredClaims({ limit: 10 })
    ).resolves.toMatchObject([
      { id: 'claimed-old', correlationId: 'corr-claimed-old', lockVersion: 5 }
    ]);
  });

  it('serializes concurrent reacquisition so one retry owns the fresh claim token', async () => {
    const database = new FakeDatabase();
    const ports = createDatabaseBackedPublicProtocolGuardPorts(
      options(database)
    );
    const input = {
      protocolId: 'booking.request',
      partition: 'concurrent-retry-partition',
      key: 'concurrent-1234',
      payloadHash: 'a'.repeat(64)
    };
    const first = await ports.idempotency.claim(input);
    if (first.kind !== 'claimed') return;
    const releaseForRetry = (
      ports.idempotency as typeof ports.idempotency & {
        releaseForRetry: (releaseInput: {
          readonly claimToken: string;
        }) => Promise<void>;
      }
    ).releaseForRetry;
    await releaseForRetry({ claimToken: first.claimToken });
    const reacquired = await Promise.all([
      ports.idempotency.claim(input),
      ports.idempotency.claim(input)
    ]);
    expect(
      reacquired.filter((result) => result.kind === 'claimed')
    ).toHaveLength(1);
    expect(
      reacquired.filter((result) => result.kind === 'in-progress')
    ).toHaveLength(1);
  });

  it('rejects non-envelope replay data and keeps audit events redacted', async () => {
    const database = new FakeDatabase();
    const ports = createDatabaseBackedPublicProtocolGuardPorts(
      options(database)
    );
    const claim = await ports.idempotency.claim({
      protocolId: 'booking.request',
      partition: 'partition',
      key: 'booking-1234',
      payloadHash: 'a'.repeat(64)
    });
    if (claim.kind !== 'claimed') return;
    await expect(
      ports.idempotency.complete({
        claimToken: claim.claimToken,
        response: {
          status: 200,
          body: { guestName: 'Private Person' }
        } as never
      })
    ).rejects.toThrow(/body|envelope|supported/i);
    database.rows.claims[0].status = 'completed';
    database.rows.claims[0].responseStatus = 201;
    database.rows.claims[0].response = { email: 'guest@example.test' };
    database.rows.claims[0].completedAt = new Date();
    await expect(
      ports.idempotency.claim({
        protocolId: 'booking.request',
        partition: 'partition',
        key: 'booking-1234',
        payloadHash: 'a'.repeat(64)
      })
    ).rejects.toThrow(/body|envelope|supported/i);
    await ports.audit.write({
      protocolId: 'booking.request',
      correlationId: 'corr-1234',
      outcome: 'accepted',
      facts: {
        abuseProof: true,
        bodyBytes: 4,
        honeypot: false,
        malformedForm: true,
        signatureVerified: false
      }
    });
    expect(database.rows.audit[0]).toMatchObject({
      protocolId: 'booking.request',
      outcome: 'accepted'
    });
    expect(Object.getPrototypeOf(database.rows.audit[0].facts)).toBe(
      Object.prototype
    );
    await ports.audit.write({
      protocolId: 'booking.request',
      correlationId: 'corr-1234',
      outcome: 'retry-released',
      facts: { abuseProtection: true }
    });
    expect(database.rows.audit[1]).toMatchObject({
      protocolId: 'booking.request',
      outcome: 'retry-released'
    });
    expect(JSON.stringify(database.rows.audit[0])).not.toContain('headers');
    await expect(
      ports.audit.write({
        protocolId: 'booking.request',
        correlationId: 'corr-1234',
        outcome: 'accepted',
        facts: { rawBody: 'secret' } as never
      })
    ).rejects.toThrow(/fact/i);
    await expect(
      ports.audit.write({
        protocolId: 'booking.request',
        correlationId: 'corr-1234',
        outcome: 'accepted',
        facts: { note: 'guest@example.test' } as never
      })
    ).rejects.toThrow(/fact/i);
    await expect(
      ports.audit.write({
        protocolId: 'booking.request',
        correlationId: 'corr-1234',
        outcome: 'accepted',
        facts: { bodyBytes: -1 } as never
      })
    ).rejects.toThrow(/bodyBytes|nonnegative/i);
    await expect(
      ports.audit.write({
        protocolId: 'booking.request',
        correlationId: 'corr-1234',
        outcome: 'accepted',
        facts: { bodyBytes: '4' } as never
      })
    ).rejects.toThrow(/bodyBytes|boolean/i);
    await expect(
      ports.audit.write({
        protocolId: 'unknown',
        correlationId: 'corr-1234',
        outcome: 'accepted',
        facts: {}
      })
    ).rejects.toThrow(/policy/i);
  });

  it('provides bounded maintenance without pruning expired claims and reconciles them with proof', async () => {
    const database = new MaintenanceFakeDatabase();
    const expired = new Date('2026-08-23T23:59:00.000Z');
    database.rows.rate.push({ id: 'rate-old', windowExpiresAt: expired });
    database.rows.claims.push(
      {
        id: 'claim-old',
        protocolId: 'booking.request',
        correlationId: 'corr-claim-old',
        status: 'claimed',
        claimedAt: new Date('2026-08-23T23:00:00.000Z'),
        expiresAt: expired,
        lockVersion: 3
      },
      {
        id: 'completed-old',
        protocolId: 'booking.request',
        correlationId: 'corr-completed-old',
        status: 'completed',
        claimedAt: new Date('2026-08-23T22:00:00.000Z'),
        expiresAt: expired,
        lockVersion: 2
      }
    );
    database.rows.audit.push({
      id: 'audit-old',
      createdAt: new Date('2026-08-23T00:00:00.000Z')
    });
    let verifiedCorrelationId: string | undefined;
    const maintenance = createDatabaseBackedPublicProtocolMaintenance({
      database,
      now: () => database.current,
      verifyReconciliation: async ({ action, claim, response }) => {
        verifiedCorrelationId = claim.correlationId;
        return action === 'release'
          ? claim.id === 'claim-old' && claim.correlationId === 'corr-claim-old'
          : claim.id === 'claim-old' && response?.status === 200;
      }
    });
    await expect(
      maintenance.prune({
        auditBefore: new Date('2026-08-24T00:00:00.000Z'),
        limit: 1
      })
    ).resolves.toEqual({
      rateLimitsDeleted: 1,
      completedIdempotencyDeleted: 1,
      auditEventsDeleted: 1
    });
    expect(database.rows.claims.some((row) => row.id === 'claim-old')).toBe(
      true
    );
    await expect(
      maintenance.inspectExpiredClaims({ limit: 1 })
    ).resolves.toMatchObject([
      { id: 'claim-old', protocolId: 'booking.request', lockVersion: 3 }
    ]);
    await expect(
      maintenance.reconcileExpiredClaim({
        action: 'release',
        id: 'claim-old',
        expectedLockVersion: 3,
        operatorReference: 'operator-1'
      })
    ).resolves.toEqual({ action: 'released', id: 'claim-old' });
    expect(verifiedCorrelationId).toBe('corr-claim-old');
    expect(database.rows.claims.some((row) => row.id === 'claim-old')).toBe(
      false
    );
  });

  it('requires an operator proof and a bounded future expiry for completed reconciliation', async () => {
    const database = new MaintenanceFakeDatabase();
    const expiresAt = new Date('2026-08-23T23:59:00.000Z');
    database.rows.claims.push({
      id: 'claim-complete',
      protocolId: 'booking.request',
      correlationId: 'corr-claim-complete',
      status: 'claimed',
      claimedAt: new Date('2026-08-23T23:00:00.000Z'),
      expiresAt,
      lockVersion: 1
    });
    const maintenance = createDatabaseBackedPublicProtocolMaintenance({
      database,
      now: () => database.current,
      verifyReconciliation: () => false
    });
    await expect(
      maintenance.reconcileExpiredClaim({
        action: 'complete',
        id: 'claim-complete',
        expectedLockVersion: 1,
        operatorReference: 'operator-2',
        response: {
          status: 201,
          body: { email: 'guest@example.test' }
        } as never,
        expiresAt: new Date('2026-08-25T00:00:00.000Z')
      })
    ).rejects.toThrow(/body|envelope|supported/i);
    await expect(
      maintenance.reconcileExpiredClaim({
        action: 'complete',
        id: 'claim-complete',
        expectedLockVersion: 1,
        operatorReference: 'operator-2',
        response: { status: 200, body: { result: { code: 'accepted' } } },
        expiresAt: new Date('2026-08-25T00:00:00.000Z')
      })
    ).rejects.toThrow(/proof/i);
    await expect(
      maintenance.reconcileExpiredClaim({
        action: 'complete',
        id: 'claim-complete',
        expectedLockVersion: 1,
        operatorReference: 'operator-2',
        response: { status: 200, body: { result: { code: 'accepted' } } },
        expiresAt: new Date('2026-08-23T23:59:00.000Z')
      })
    ).rejects.toThrow(/future/i);
    let verifiedExpiry: Date | undefined;
    const approvedMaintenance = createDatabaseBackedPublicProtocolMaintenance({
      database,
      now: () => database.current,
      verifyReconciliation: ({ response, expiresAt: proofExpiry }) => {
        verifiedExpiry = proofExpiry;
        return (
          response?.status === 200 &&
          proofExpiry?.toISOString() === '2026-08-25T00:00:00.000Z'
        );
      }
    });
    await expect(
      approvedMaintenance.reconcileExpiredClaim({
        action: 'complete',
        id: 'claim-complete',
        expectedLockVersion: 1,
        operatorReference: 'operator-2',
        response: { status: 200, body: { result: { code: 'accepted' } } },
        expiresAt: new Date('2026-08-25T00:00:00.000Z')
      })
    ).resolves.toMatchObject({
      action: 'completed',
      id: 'claim-complete',
      lockVersion: 2
    });
    expect(verifiedExpiry?.toISOString()).toBe('2026-08-25T00:00:00.000Z');
    expect(database.rows.claims[0]).toMatchObject({
      status: 'completed',
      responseStatus: 200,
      lockVersion: 2
    });
  });

  it('propagates database and durable-handoff provider failures', async () => {
    const database = new FakeDatabase();
    database.transaction = async () => {
      throw new Error('database unavailable');
    };
    const ports = createDatabaseBackedPublicProtocolGuardPorts(
      options(database)
    );
    await expect(
      ports.abuseLimiter.check({
        protocolId: 'booking.request',
        partition: 'partition',
        correlationId: 'corr-1234'
      })
    ).rejects.toThrow('database unavailable');
    const handoff = createDatabaseBackedPublicProtocolGuardPorts({
      ...options(),
      durableHandoffVerifier: () => {
        throw new Error('handoff unavailable');
      }
    });
    await expect(
      handoff.durableHandoff.verify({
        proof: { id: 'proof', kind: 'test' },
        protocolId: 'booking.request',
        correlationId: 'corr-1234'
      })
    ).rejects.toThrow('handoff unavailable');
    const uuidProof = createDatabaseBackedPublicProtocolGuardPorts({
      ...options(),
      durableHandoffVerifier: () => true
    });
    await expect(
      uuidProof.durableHandoff.verify({
        proof: { id: '123e4567-e89b-12d3-a456-426614174000', kind: 'test' },
        protocolId: 'booking.request',
        correlationId: 'corr-1234'
      })
    ).resolves.toBe(true);
    const malformed = createDatabaseBackedPublicProtocolGuardPorts({
      ...options(),
      durableHandoffVerifier: () => 'yes' as never
    });
    await expect(
      malformed.durableHandoff.verify({
        proof: { id: 'proof', kind: 'test' },
        protocolId: 'booking.request',
        correlationId: 'corr-1234'
      })
    ).rejects.toThrow(/malformed/i);
  });
});

describe('signed public protocol CSRF tokens', () => {
  it('issues canonical expiring tokens, supports rotation, and rejects tampering/mismatch/expiry', () => {
    let current = new Date('2026-08-24T00:00:00.000Z');
    const csrf = createPublicProtocolCsrfProtector({
      activeKey: { id: 'key-2', secret: 'active-secret-which-is-long-enough' },
      verificationKeys: [
        { id: 'key-1', secret: 'old-secret-which-is-long-enough!' }
      ],
      ttlSeconds: 60,
      now: () => current,
      randomBytes: (size) => new Uint8Array(size).fill(7),
      cookie: {
        name: 'csrf',
        path: '/book',
        secure: true,
        httpOnly: false,
        sameSite: 'lax',
        maxAge: 60
      }
    });
    const token = csrf.issue();
    expect(token).toMatch(
      /^v1\.key-2\.\d+\.\d+\.[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/
    );
    expect(csrf.validate(token, token)).toBe(true);
    const tampered = `${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`;
    expect(csrf.validate(token, tampered)).toBe(false);
    expect(csrf.validate(token, undefined)).toBe(false);
    expect(csrf.cookieOptions()).toEqual({
      name: 'csrf',
      path: '/book',
      secure: true,
      httpOnly: false,
      sameSite: 'lax',
      maxAge: 60
    });
    current = new Date('2026-08-24T00:01:01.000Z');
    expect(csrf.validate(token, token)).toBe(false);

    const oldKeyCsrf = createPublicProtocolCsrfProtector({
      activeKey: { id: 'old', secret: 'old-secret-which-is-long-enough!' },
      ttlSeconds: 60,
      now: () => new Date('2026-08-24T00:00:00.000Z'),
      randomBytes: (size) => new Uint8Array(size).fill(8)
    });
    const oldToken = oldKeyCsrf.issue();
    const rotated = createPublicProtocolCsrfProtector({
      activeKey: { id: 'new', secret: 'new-secret-which-is-long-enough!' },
      verificationKeys: [
        { id: 'old', secret: 'old-secret-which-is-long-enough!' }
      ],
      ttlSeconds: 60,
      now: () => new Date('2026-08-24T00:00:01.000Z'),
      randomBytes: (size) => new Uint8Array(size).fill(9)
    });
    expect(rotated.validate(oldToken, oldToken)).toBe(true);
    expect(
      createPublicProtocolCsrfProtector({
        activeKey: {
          id: 'default',
          secret: 'default-secret-material-with-32-bytes'
        },
        ttlSeconds: 60
      }).cookieOptions()
    ).toMatchObject({ secure: true, httpOnly: true, sameSite: 'strict' });
    expect(() =>
      createPublicProtocolCsrfProtector({
        activeKey: { id: 'bad', secret: 'short' },
        ttlSeconds: 60
      })
    ).toThrow(/256 bits/i);
  });
});

describe('pre-session-bound public protocol CSRF tokens', () => {
  const binding = Buffer.alloc(32, 9).toString('base64url');

  function options(
    overrides: Partial<
      Parameters<typeof createPublicProtocolBoundCsrfProtector>[0]
    > = {}
  ) {
    return {
      activeKey: {
        id: 'bound-active',
        secret: 'bound-active-secret-which-is-long-enough'
      },
      verificationKeys: [
        { id: 'bound-old', secret: 'bound-old-secret-which-is-long-enough!' }
      ],
      ttlSeconds: 60,
      now: () => new Date('2026-08-24T00:00:00.000Z'),
      randomBytes: (size: number) => new Uint8Array(size).fill(3),
      ...overrides
    };
  }

  it('requires the binding, authenticates it without embedding it, and preserves cookie defaults', () => {
    const csrf = createPublicProtocolBoundCsrfProtector(options());
    const token = csrf.issue(binding);
    expect(token).toMatch(
      /^v2\.bound-active\.\d+\.\d+\.[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/
    );
    expect(token).not.toContain(binding);
    expect(csrf.validate(binding, token, token)).toBe(true);
    expect(csrf.validate('another-binding', token, token)).toBe(false);
    expect(csrf.validate(undefined, token, token)).toBe(false);
    expect(csrf.validate(binding, token, `${token}x`)).toBe(false);
    expect(csrf.cookieOptions()).toMatchObject({
      secure: true,
      httpOnly: true,
      sameSite: 'strict',
      path: '/'
    });
    expect(() => csrf.issue('')).toThrow(/binding is invalid/i);
    expect(() => csrf.issue('bad binding')).toThrow(/binding is invalid/i);
    expect(() => csrf.issue(`${'A'.repeat(171)}A`)).toThrow(
      /binding is invalid/i
    );

    const leadingDash = Buffer.concat([
      Buffer.from([0xf8]),
      Buffer.alloc(31, 1)
    ]).toString('base64url');
    const leadingUnderscore = Buffer.concat([
      Buffer.from([0xfc]),
      Buffer.alloc(31, 1)
    ]).toString('base64url');
    expect(leadingDash.startsWith('-')).toBe(true);
    expect(leadingUnderscore.startsWith('_')).toBe(true);
    const dashToken = csrf.issue(leadingDash);
    expect(csrf.validate(leadingDash, dashToken, dashToken)).toBe(true);
    const underscoreToken = csrf.issue(leadingUnderscore);
    expect(
      csrf.validate(leadingUnderscore, underscoreToken, underscoreToken)
    ).toBe(true);

    const maximumBinding = Buffer.alloc(128, 7).toString('base64url');
    expect(maximumBinding).toHaveLength(171);
    const maximumToken = csrf.issue(maximumBinding);
    expect(csrf.validate(maximumBinding, maximumToken, maximumToken)).toBe(
      true
    );
  });

  it('supports active and verification key rotation while rejecting v1, future, and expired tokens', () => {
    const old = createPublicProtocolBoundCsrfProtector({
      ...options(),
      activeKey: {
        id: 'bound-old',
        secret: 'bound-old-secret-which-is-long-enough!'
      },
      verificationKeys: []
    });
    const oldToken = old.issue(binding);
    const rotated = createPublicProtocolBoundCsrfProtector(
      options({
        now: () => new Date('2026-08-24T00:00:01.000Z')
      })
    );
    expect(rotated.validate(binding, oldToken, oldToken)).toBe(true);

    const v1 = createPublicProtocolCsrfProtector({
      activeKey: {
        id: 'bound-active',
        secret: 'bound-active-secret-which-is-long-enough'
      },
      ttlSeconds: 60,
      now: () => new Date('2026-08-24T00:00:00.000Z'),
      randomBytes: (size) => new Uint8Array(size).fill(3)
    }).issue();
    expect(rotated.validate(binding, v1, v1)).toBe(false);

    const expired = createPublicProtocolBoundCsrfProtector(
      options({
        now: () => new Date('2026-08-24T00:01:01.000Z')
      })
    );
    expect(expired.validate(binding, oldToken, oldToken)).toBe(false);
    const future = createPublicProtocolBoundCsrfProtector(
      options({
        now: () => new Date('2026-08-23T23:59:59.000Z')
      })
    );
    expect(future.validate(binding, oldToken, oldToken)).toBe(false);
  });

  it('fails closed for malformed key, random, binding, and token inputs', () => {
    expect(() =>
      createPublicProtocolBoundCsrfProtector(
        options({
          activeKey: { id: 'bound-active', secret: 'short' }
        })
      )
    ).toThrow(/256 bits/i);
    const malformedRandom = createPublicProtocolBoundCsrfProtector(
      options({
        randomBytes: () => new Uint8Array(1)
      })
    );
    expect(() => malformedRandom.issue(binding)).toThrow(/random provider/i);
    const csrf = createPublicProtocolBoundCsrfProtector(
      options({
        now: () => new Date('not-a-date')
      })
    );
    expect(csrf.validate(binding, 'malformed', 'malformed')).toBe(false);
    const shortBinding = Buffer.alloc(31).toString('base64url');
    const paddedBinding = `${binding}=`;
    const nonCanonicalBinding = `${Buffer.alloc(32).toString('base64url').slice(0, -1)}B`;
    expect(csrf.validate(shortBinding, 'malformed', 'malformed')).toBe(false);
    expect(csrf.validate(paddedBinding, 'malformed', 'malformed')).toBe(false);
    expect(csrf.validate(nonCanonicalBinding, 'malformed', 'malformed')).toBe(
      false
    );
    expect(csrf.validate(` ${binding}`, 'malformed', 'malformed')).toBe(false);
    expect(csrf.validate('A'.repeat(172), 'malformed', 'malformed')).toBe(
      false
    );
    expect(() => csrf.issue(shortBinding)).toThrow(/binding is invalid/i);
    expect(() => csrf.issue(paddedBinding)).toThrow(/binding is invalid/i);
    expect(() => csrf.issue(nonCanonicalBinding)).toThrow(
      /binding is invalid/i
    );
    expect(csrf.validate(binding, undefined, undefined)).toBe(false);
  });
});

describe('unique raw public protocol cookie reader', () => {
  it('returns only an exact target cookie and distinguishes absent/present/malformed', () => {
    expect(readUniquePublicProtocolCookie(undefined, 'csrf')).toEqual({
      kind: 'absent'
    });
    expect(readUniquePublicProtocolCookie('', 'csrf')).toEqual({
      kind: 'absent'
    });
    expect(
      readUniquePublicProtocolCookie(
        'other=wrong; csrf=right; csrf_extra=also-wrong',
        'csrf'
      )
    ).toEqual({ kind: 'present', value: 'right' });
    expect(readUniquePublicProtocolCookie('csrf_extra=wrong', 'csrf')).toEqual({
      kind: 'absent'
    });
    expect(readUniquePublicProtocolCookie('%63srf=wrong', 'csrf')).toEqual({
      kind: 'absent'
    });
  });

  it('reads the target alongside a bounded long session-cookie name', () => {
    const unrelatedName = `other_app_session_${'a'.repeat(64)}`;
    expect(
      readUniquePublicProtocolCookie(
        `${unrelatedName}=session; csrf=right`,
        'csrf'
      )
    ).toEqual({ kind: 'present', value: 'right' });
    expect(
      readUniquePublicProtocolCookie(
        `${unrelatedName}=session; csrf=one; csrf=two`,
        'csrf'
      )
    ).toEqual({ kind: 'malformed' });
    expect(
      readUniquePublicProtocolCookie(
        `${'x'.repeat(257)}=session; csrf=right`,
        'csrf'
      )
    ).toEqual({ kind: 'malformed' });
  });

  it('accepts header whitespace but rejects duplicate, ambiguous, malformed, and oversized input', () => {
    expect(
      readUniquePublicProtocolCookie(
        ' other =  raw-token  ; prefix=other ',
        'other'
      )
    ).toEqual({ kind: 'present', value: 'raw-token' });
    expect(
      readUniquePublicProtocolCookie('csrf=one; csrf=two', 'csrf')
    ).toEqual({ kind: 'malformed' });
    expect(
      readUniquePublicProtocolCookie('csrf=one; CSRF=two', 'csrf')
    ).toEqual({ kind: 'present', value: 'one' });
    expect(
      readUniquePublicProtocolCookie('csrf=one, other=two', 'csrf')
    ).toEqual({ kind: 'malformed' });
    expect(readUniquePublicProtocolCookie('csrf=one;', 'csrf')).toEqual({
      kind: 'malformed'
    });
    expect(readUniquePublicProtocolCookie('csrf', 'csrf')).toEqual({
      kind: 'malformed'
    });
    expect(readUniquePublicProtocolCookie('csrf="one"', 'csrf')).toEqual({
      kind: 'malformed'
    });
    expect(readUniquePublicProtocolCookie('csrf=one\u0001', 'csrf')).toEqual({
      kind: 'malformed'
    });
    expect(
      readUniquePublicProtocolCookie(`csrf=${'x'.repeat(4_097)}`, 'csrf')
    ).toEqual({ kind: 'malformed' });
    expect(
      readUniquePublicProtocolCookie(`csrf=${'x'.repeat(8_193)}`, 'csrf')
    ).toEqual({ kind: 'malformed' });
    expect(readUniquePublicProtocolCookie('csrf=one', 'bad name')).toEqual({
      kind: 'malformed'
    });
    expect(
      readUniquePublicProtocolCookie('csrf=one; csrf = two', 'csrf')
    ).toEqual({ kind: 'malformed' });
  });
});

describe('public protocol migration contract', () => {
  it('keeps manifest checksums aligned with immutable migration artifacts', async () => {
    const manifest = JSON.parse(
      await readFile('packages/cms-sveltekit/migrations/manifest.json', 'utf8')
    ) as any;
    expect(manifest.schemaVersion).toBeGreaterThanOrEqual(9);
    const migrations = manifest.migrations.filter((item: any) =>
      [
        '@carlinacms/sveltekit:0005',
        '@carlinacms/sveltekit:0006',
        '@carlinacms/sveltekit:0007'
      ].includes(item.id)
    );
    expect(migrations).toHaveLength(3);
    expect(migrations[1]).toMatchObject({
      id: '@carlinacms/sveltekit:0006',
      dependsOn: ['@carlinacms/sveltekit:0005'],
      adoption: {
        coversPostflightOf: [
          '@carlinacms/sveltekit:0001',
          '@carlinacms/sveltekit:0002',
          '@carlinacms/sveltekit:0003',
          '@carlinacms/sveltekit:0004',
          '@carlinacms/sveltekit:0005',
          '@carlinacms/sveltekit:0006'
        ]
      }
    });
    expect(migrations[2]).toMatchObject({
      id: '@carlinacms/sveltekit:0007',
      dependsOn: ['@carlinacms/sveltekit:0006'],
      adoption: {
        coversPostflightOf: [
          '@carlinacms/sveltekit:0001',
          '@carlinacms/sveltekit:0002',
          '@carlinacms/sveltekit:0003',
          '@carlinacms/sveltekit:0004',
          '@carlinacms/sveltekit:0005',
          '@carlinacms/sveltekit:0006',
          '@carlinacms/sveltekit:0007'
        ]
      }
    });
    for (const migration of migrations) {
      for (const artifact of [
        migration,
        migration.safety.preflight,
        migration.safety.postflight,
        migration.safety.rollback,
        migration.safety.postRollback,
        migration.adoption.postflight
      ]) {
        const contents = await readFile(
          `packages/cms-sveltekit/${artifact.file ?? migration.file}`,
          'utf8'
        );
        expect(createHash('sha256').update(contents).digest('hex')).toBe(
          artifact.checksum
        );
      }
    }
    const rollback = await readFile(
      'packages/cms-sveltekit/migrations/0007-public-protocol-retryable-claims.rollback.sql',
      'utf8'
    );
    expect(rollback).toContain("WHERE outcome = 'retry-released'");
    expect(rollback).toContain(
      '@sveltekit_0007_retryable_count = 0 AND @sveltekit_0007_retry_audit_count = 0'
    );
    expect(rollback).toContain('Audit evidence is never deleted by rollback.');
  });
});
