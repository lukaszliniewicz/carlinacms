import assert from 'node:assert/strict';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';

export type LockProofRow = Record<string, unknown>;

export interface TransactionGate {
  readonly entered: Promise<void>;
  readonly released: Promise<void>;
  signalEntered(): void;
  release(): void;
}

export interface TransactionTrace {
  attempts: number;
  checkread1020: number;
}

export type Settled<T> =
  | { readonly status: 'fulfilled'; readonly value: T }
  | { readonly status: 'rejected'; readonly reason: unknown };

export type CompetitionWitness =
  | {
      readonly kind: 'catalog';
      readonly table: 'booking_resources';
      readonly index: 'PRIMARY';
      readonly resourceBinding: 'fixture-api';
      readonly requestedMode: string;
      readonly blockingMode: string;
      readonly elapsedMs: number;
    }
  | {
      readonly kind: 'processlist';
      readonly table: 'booking_resources';
      readonly queryClass: 'SELECT_FOR_UPDATE';
      readonly resourceBinding: 'metadata-exact';
      readonly writerRowsLocked: number;
      readonly writerRowsModified: number;
      readonly elapsedMs: number;
    };

export interface LockProofPorts {
  readonly engine: 'mysql' | 'mariadb';
  readonly lockRows: <T extends LockProofRow = LockProofRow>(
    statement: string,
    values?: readonly unknown[]
  ) => Promise<T[]>;
}

export function settle<T>(promise: Promise<T>): Promise<Settled<T>> {
  return promise.then(
    (value) => ({ status: 'fulfilled' as const, value }),
    (reason: unknown) => ({ status: 'rejected' as const, reason })
  );
}

export function transactionGate(): TransactionGate {
  let announceEntered!: () => void;
  let releaseGate!: () => void;
  const entered = new Promise<void>((resolve) => {
    announceEntered = resolve;
  });
  const released = new Promise<void>((resolve) => {
    releaseGate = resolve;
  });
  return {
    entered,
    released,
    signalEntered() {
      announceEntered();
    },
    release() {
      releaseGate();
    }
  };
}

export interface SafeDatabaseError {
  readonly code: string | null;
  readonly errno: number | null;
}

export function safeDatabaseError(error: unknown): SafeDatabaseError {
  let current = error;
  let code: string | null = null;
  let errno: number | null = null;
  for (
    let depth = 0;
    depth < 4 && current && typeof current === 'object';
    depth += 1
  ) {
    const candidate = current as {
      readonly code?: unknown;
      readonly errno?: unknown;
      readonly cause?: unknown;
    };
    const candidateCode =
      typeof candidate.code === 'string' &&
      /^[A-Z][A-Z0-9_]{0,39}$/u.test(candidate.code)
        ? candidate.code
        : null;
    const candidateErrno =
      typeof candidate.errno === 'number' &&
      Number.isSafeInteger(candidate.errno) &&
      candidate.errno >= 0
        ? candidate.errno
        : null;
    code ??= candidateCode;
    errno ??= candidateErrno;
    if (candidateCode === 'ER_CHECKREAD' || candidateErrno === 1020)
      return { code: candidateCode ?? code, errno: candidateErrno ?? errno };
    current = candidate.cause;
  }
  return { code, errno };
}

function isCheckread1020(error: unknown): boolean {
  const identity = safeDatabaseError(error);
  return identity.code === 'ER_CHECKREAD' || identity.errno === 1020;
}

export function instrumentTransaction(
  database: BookingDatabase,
  gate?: TransactionGate,
  trace?: TransactionTrace
): BookingDatabase {
  return new Proxy(database as object, {
    get(target, property, receiver) {
      if (property !== 'transaction')
        return Reflect.get(target, property, receiver);
      const original = Reflect.get(target, property, target) as (
        callback: (tx: unknown) => Promise<unknown>,
        ...args: unknown[]
      ) => Promise<unknown>;
      return (
        callback: (tx: unknown) => Promise<unknown>,
        ...args: unknown[]
      ) => {
        if (trace) trace.attempts += 1;
        let recorded = false;
        const record = (error: unknown) => {
          if (recorded) return;
          recorded = true;
          if (trace && isCheckread1020(error)) trace.checkread1020 += 1;
        };
        const instrumented = async (tx: unknown) => {
          let result: unknown;
          try {
            result = await callback(tx);
          } catch (error) {
            record(error);
            throw error;
          }
          if (gate) {
            gate.signalEntered();
            await gate.released;
          }
          return result;
        };
        return original
          .call(target, instrumented, ...args)
          .catch((error: unknown) => {
            record(error);
            throw error;
          });
      };
    }
  }) as BookingDatabase;
}

export async function waitForGate(
  gate: TransactionGate,
  label: string
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      gate.entered,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`${label}: transaction gate timeout`)),
          10_000
        );
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function waitForLockWait(
  ports: LockProofPorts,
  label: string,
  resourceId: string
): Promise<CompetitionWitness> {
  const started = Date.now();
  const deadline = started + 5_000;
  let polls = 0;
  while (Date.now() < deadline) {
    polls += 1;
    let found: LockProofRow[];
    let processlistWitness:
      Extract<CompetitionWitness, { kind: 'processlist' }> | undefined;
    if (ports.engine === 'mysql') {
      found = await ports.lockRows(
        `SELECT requested.OBJECT_NAME AS object_name,
                requested.INDEX_NAME AS index_name,
                requested.LOCK_MODE AS requested_mode,
                blocking.LOCK_MODE AS blocking_mode
           FROM performance_schema.data_lock_waits waits
           JOIN performance_schema.data_locks requested
             ON requested.ENGINE = waits.ENGINE
            AND requested.ENGINE_LOCK_ID = waits.REQUESTING_ENGINE_LOCK_ID
           JOIN performance_schema.data_locks blocking
             ON blocking.ENGINE = waits.ENGINE
            AND blocking.ENGINE_LOCK_ID = waits.BLOCKING_ENGINE_LOCK_ID
          WHERE requested.OBJECT_SCHEMA = DATABASE()
          LIMIT 4`
      );
    } else {
      found = await ports.lockRows(
        `SELECT requested.lock_table AS object_name,
                requested.lock_index AS index_name,
                requested.lock_data AS resource_id,
                requested.lock_mode AS requested_mode,
                blocking.lock_mode AS blocking_mode
           FROM information_schema.INNODB_LOCK_WAITS waits
           JOIN information_schema.INNODB_LOCKS requested
             ON requested.lock_id = waits.requested_lock_id
           JOIN information_schema.INNODB_LOCKS blocking
             ON blocking.lock_id = waits.blocking_lock_id
          WHERE requested.lock_table LIKE CONCAT('%', DATABASE(), '%booking_resources%')
            AND requested.lock_index = 'PRIMARY'
            AND requested.lock_data = ?
            AND blocking.lock_data = ?
          LIMIT 4`,
        [resourceId, resourceId]
      );
      const transactions = await ports.lockRows<{
        trx_state: string;
        trx_rows_locked: number;
        trx_rows_modified: number;
        trx_mysql_thread_id: number;
        command: string;
        statement: string | null;
      }>(
        `SELECT trx.trx_state, trx.trx_rows_locked, trx.trx_rows_modified,
                trx.trx_mysql_thread_id, process.COMMAND AS command,
                process.INFO AS statement
           FROM information_schema.INNODB_TRX trx
           JOIN information_schema.PROCESSLIST process
             ON process.ID = trx.trx_mysql_thread_id
          WHERE process.DB = DATABASE()
          LIMIT 8`
      );
      const processes = await ports.lockRows<{
        id: number;
        command: string;
        state: string | null;
        statement: string | null;
      }>(
        `SELECT ID AS id, COMMAND AS command, STATE AS state, INFO AS statement
           FROM information_schema.PROCESSLIST
          WHERE DB = DATABASE() AND COMMAND = 'Query'
          LIMIT 12`
      );
      const writer = transactions.find(
        (trx) =>
          trx.trx_state === 'RUNNING' &&
          trx.command === 'Sleep' &&
          Number(trx.trx_rows_locked) > 0 &&
          Number(trx.trx_rows_modified) > 0
      );
      const reader = processes.find((process) => {
        const statement = process.statement;
        return (
          Number(process.id) !== Number(writer?.trx_mysql_thread_id) &&
          typeof statement === 'string' &&
          /^\s*select\b/iu.test(statement) &&
          /\bfrom\s+`?booking_resources`?\b/iu.test(statement) &&
          /\bfor\s+update\b/iu.test(statement) &&
          statement.includes(resourceId)
        );
      });
      if (writer && reader) {
        processlistWitness = {
          kind: 'processlist',
          table: 'booking_resources',
          queryClass: 'SELECT_FOR_UPDATE',
          resourceBinding: 'metadata-exact',
          writerRowsLocked: Number(writer.trx_rows_locked),
          writerRowsModified: Number(writer.trx_rows_modified),
          elapsedMs: Date.now() - started
        };
        assert.ok(processlistWitness.writerRowsLocked > 0);
        assert.ok(processlistWitness.writerRowsModified > 0);
      }
    }
    const resourceWait = found.find(
      (row) =>
        /booking_resources/u.test(String(row.object_name)) &&
        String(row.index_name) === 'PRIMARY' &&
        /^X(?:$|,)/u.test(String(row.requested_mode)) &&
        /^X(?:$|,)/u.test(String(row.blocking_mode))
    );
    if (resourceWait) {
      const witness: CompetitionWitness = {
        kind: 'catalog',
        table: 'booking_resources',
        index: 'PRIMARY',
        resourceBinding: 'fixture-api',
        requestedMode: String(resourceWait.requested_mode),
        blockingMode: String(resourceWait.blocking_mode),
        elapsedMs: Date.now() - started
      };
      console.log(
        `confirmation concurrency witness ${label}: engine=${ports.engine} kind=catalog table=${witness.table} index=${witness.index} requested=${witness.requestedMode} blocking=${witness.blockingMode} resource_binding=fixture_api elapsed_ms=${witness.elapsedMs}`
      );
      return witness;
    }
    if (processlistWitness) {
      console.log(
        `confirmation concurrency witness ${label}: engine=mariadb kind=processlist table=${processlistWitness.table} query_class=${processlistWitness.queryClass} resource_binding=metadata_exact writer_rows_locked=${processlistWitness.writerRowsLocked} writer_rows_modified=${processlistWitness.writerRowsModified} elapsed_ms=${processlistWitness.elapsedMs}`
      );
      return processlistWitness;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(
    `${label}: native booking_resources concurrency witness not observed within 5000ms (${polls} polls)`
  );
}
