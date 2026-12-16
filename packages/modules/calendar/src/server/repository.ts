import { and, asc, desc, eq, gt, lt } from 'drizzle-orm';
import { auditEvents } from '@carlinacms/sveltekit/server/db/schema/core';

import type {
  CalendarActor,
  CalendarCommandContext,
  CalendarConnectionDetail,
  CalendarNormalizedEventRecord,
  CalendarNormalizedPublicationRecord,
  CalendarRepository,
  CalendarSyncStateRecord
} from './contracts';
import type { CalendarDatabase } from './database';
import {
  calendarCommandReceipts,
  calendarConnections,
  calendarEvents,
  calendarPublications,
  calendarSyncStates,
  calendarTransitionAudits
} from './db-schema';
import {
  isValidCalendarProtectedValue,
  type CalendarProtectedValue
} from './protected-values';
import {
  calendarConnectionCreateHashFields,
  calendarOperationHash
} from './request-hash';

type CalendarTransaction = Parameters<
  Parameters<CalendarDatabase['transaction']>[0]
>[0];

const MAX_TRANSACTION_ATTEMPTS = 3;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,35}$/u;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const HASH = /^[a-f0-9]{64}$/u;
const CIVIL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/u;

interface DatabaseErrorLayer {
  readonly code?: unknown;
  readonly errno?: unknown;
  readonly sqlState?: unknown;
  readonly sqlstate?: unknown;
  readonly message?: unknown;
  readonly sqlMessage?: unknown;
  readonly cause?: unknown;
}

function someErrorLayer(
  error: unknown,
  predicate: (candidate: DatabaseErrorLayer) => boolean
): boolean {
  let current = error;
  for (
    let depth = 0;
    depth < 4 && current && typeof current === 'object';
    depth += 1
  ) {
    const candidate = current as DatabaseErrorLayer;
    if (predicate(candidate)) return true;
    if (!candidate.cause || candidate.cause === current) return false;
    current = candidate.cause;
  }
  return false;
}

function retryable(error: unknown): boolean {
  return someErrorLayer(error, (candidate) => {
    const state = candidate.sqlState ?? candidate.sqlstate;
    return (
      candidate.code === 'ER_LOCK_DEADLOCK' ||
      candidate.code === 'ER_LOCK_WAIT_TIMEOUT' ||
      candidate.errno === 1205 ||
      candidate.errno === 1213 ||
      state === '40001'
    );
  });
}

function receiptRace(error: unknown): boolean {
  return someErrorLayer(error, (candidate) => {
    if (candidate.code !== 'ER_DUP_ENTRY' && candidate.errno !== 1062)
      return false;
    const detail = `${String(candidate.message ?? '')} ${String(candidate.sqlMessage ?? '')}`;
    return (
      detail.includes('calendar_command_receipts.PRIMARY') ||
      detail.includes('calendar_command_receipts.request_id')
    );
  });
}

async function retry<T>(work: () => Promise<T>, command = false): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      if (
        attempt + 1 >= MAX_TRANSACTION_ATTEMPTS ||
        (!retryable(error) && !(command && receiptRace(error)))
      )
        throw error;
    }
  }
}

function iso(value: Date): string {
  return value.toISOString();
}

function envelope(
  keyId: string | null,
  ciphertext: string | null,
  fingerprint: string | null
): CalendarProtectedValue | undefined {
  if (keyId === null || ciphertext === null || fingerprint === null)
    return undefined;
  return Object.freeze({ keyId, ciphertext, fingerprint });
}

function connection(row: typeof calendarConnections.$inferSelect) {
  return Object.freeze({
    id: row.id,
    code: row.code,
    label: row.label,
    providerKey: row.providerKey,
    credentialReference: row.credentialReference,
    resourceReference: row.resourceReference,
    direction: row.direction as 'import' | 'export' | 'bidirectional',
    timezone: row.timezone,
    state: row.state as 'active' | 'paused' | 'revoked',
    stalenessThresholdSeconds: row.stalenessThresholdSeconds,
    version: row.lockVersion,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
    ...(row.revokedAt ? { revokedAt: iso(row.revokedAt) } : {})
  });
}

function syncState(
  row: typeof calendarSyncStates.$inferSelect
): CalendarSyncStateRecord {
  const cursor = envelope(
    row.cursorKeyId,
    row.cursorCiphertext,
    row.cursorFingerprint
  );
  return Object.freeze({
    connectionId: row.connectionId,
    status: row.status as CalendarSyncStateRecord['status'],
    cursorPresent: cursor !== undefined,
    consecutiveFailures: row.consecutiveFailures,
    ...(row.lastFullSyncAt ? { lastFullSyncAt: iso(row.lastFullSyncAt) } : {}),
    ...(row.lastIncrementalSyncAt
      ? { lastIncrementalSyncAt: iso(row.lastIncrementalSyncAt) }
      : {}),
    ...(row.lastAttemptAt ? { lastAttemptAt: iso(row.lastAttemptAt) } : {}),
    ...(row.lastSuccessAt ? { lastSuccessAt: iso(row.lastSuccessAt) } : {}),
    ...(row.nextReconcileAt
      ? { nextReconcileAt: iso(row.nextReconcileAt) }
      : {}),
    ...(row.lastErrorCode ? { lastErrorCode: row.lastErrorCode } : {}),
    version: row.lockVersion,
    updatedAt: iso(row.updatedAt),
    ...(cursor ? { cursor } : {})
  });
}

function event(
  row: typeof calendarEvents.$inferSelect
): CalendarNormalizedEventRecord {
  const providerEventReference = envelope(
    row.providerEventKeyId,
    row.providerEventCiphertext,
    row.providerEventFingerprint
  );
  if (!providerEventReference)
    throw new Error('Calendar provider event envelope is incomplete.');
  const iCalendarUid = envelope(
    row.iCalendarUidKeyId,
    row.iCalendarUidCiphertext,
    row.iCalendarUidFingerprint
  );
  const providerEtag = envelope(
    row.providerEtagKeyId,
    row.providerEtagCiphertext,
    row.providerEtagFingerprint
  );
  return Object.freeze({
    id: row.id,
    connectionId: row.connectionId,
    providerEventKey: row.providerEventKey,
    ...(row.recurrenceKey ? { recurrenceKey: row.recurrenceKey } : {}),
    sequence: row.sequence,
    state: row.state as CalendarNormalizedEventRecord['state'],
    origin: row.origin as CalendarNormalizedEventRecord['origin'],
    startDate: row.startDate,
    endDate: row.endDate,
    observedAt: iso(row.observedAt),
    evidenceHash: row.evidenceHash,
    sourceRevision: row.sourceRevision,
    constraintDeliveryState:
      row.constraintDeliveryState as CalendarNormalizedEventRecord['constraintDeliveryState'],
    ...(row.constraintReference
      ? { constraintReference: row.constraintReference }
      : {}),
    ...(row.constraintConsumerVersion === null
      ? {}
      : { constraintConsumerVersion: row.constraintConsumerVersion }),
    ...(row.constraintErrorCode
      ? { constraintErrorCode: row.constraintErrorCode }
      : {}),
    version: row.lockVersion,
    updatedAt: iso(row.updatedAt),
    providerEventReference,
    ...(iCalendarUid ? { iCalendarUid } : {}),
    ...(providerEtag ? { providerEtag } : {})
  });
}

function publication(
  row: typeof calendarPublications.$inferSelect
): CalendarNormalizedPublicationRecord {
  const providerEventReference = envelope(
    row.providerEventKeyId,
    row.providerEventCiphertext,
    row.providerEventFingerprint
  );
  const providerEtag = envelope(
    row.providerEtagKeyId,
    row.providerEtagCiphertext,
    row.providerEtagFingerprint
  );
  return Object.freeze({
    id: row.id,
    connectionId: row.connectionId,
    publicationKeyHash: row.publicationKeyHash,
    sourceRevision: row.sourceRevision,
    state: row.state as CalendarNormalizedPublicationRecord['state'],
    evidenceHash: row.evidenceHash,
    ...(row.startDate && row.endDate
      ? { startDate: row.startDate, endDate: row.endDate }
      : {}),
    lastPublishedAt: iso(row.lastPublishedAt),
    version: row.lockVersion,
    updatedAt: iso(row.updatedAt),
    ...(providerEventReference ? { providerEventReference } : {}),
    ...(providerEtag ? { providerEtag } : {})
  });
}

async function lockedConnection(tx: CalendarTransaction, id: string) {
  return (
    await tx
      .select()
      .from(calendarConnections)
      .where(eq(calendarConnections.id, id))
      .limit(1)
      .for('update')
  )[0];
}

async function lockedSync(tx: CalendarTransaction, connectionId: string) {
  return (
    await tx
      .select()
      .from(calendarSyncStates)
      .where(eq(calendarSyncStates.connectionId, connectionId))
      .limit(1)
      .for('update')
  )[0];
}

async function lockedEvent(tx: CalendarTransaction, id: string) {
  return (
    await tx
      .select()
      .from(calendarEvents)
      .where(eq(calendarEvents.id, id))
      .limit(1)
      .for('update')
  )[0];
}

async function lockedPublication(tx: CalendarTransaction, id: string) {
  return (
    await tx
      .select()
      .from(calendarPublications)
      .where(eq(calendarPublications.id, id))
      .limit(1)
      .for('update')
  )[0];
}

async function lockedReceipt(tx: CalendarTransaction, requestId: string) {
  return (
    await tx
      .select()
      .from(calendarCommandReceipts)
      .where(eq(calendarCommandReceipts.requestId, requestId))
      .limit(1)
      .for('update')
  )[0];
}

async function detail(
  tx: CalendarTransaction,
  id: string
): Promise<CalendarConnectionDetail | null> {
  const row = await lockedConnection(tx, id);
  if (!row) return null;
  const sync = await lockedSync(tx, id);
  if (!sync) throw new Error('Calendar connection sync state is missing.');
  return Object.freeze({ ...connection(row), sync: syncState(sync) });
}

function validId(value: string): boolean {
  return ID.test(value);
}

function validPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function validCivilDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = CIVIL_DATE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1)
    return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= days[month - 1]!;
}

function actorFields(actor: CalendarActor) {
  // An MCP administrator is still an administrator actor; only a system
  // actor (the channel worker) is recorded with the system kind.
  return actor.surface !== 'system'
    ? { actorKind: 'admin' as const, actorId: actor.actorId }
    : { actorKind: 'system' as const, actorId: actor.systemActorId };
}

function validCommand(command: CalendarCommandContext): boolean {
  try {
    const actor = actorFields(command.actor);
    return (
      TOKEN.test(command.requestId) &&
      command.requestId.length <= 128 &&
      HASH.test(command.requestHash) &&
      TOKEN.test(command.correlationId) &&
      command.correlationId.length <= 128 &&
      TOKEN.test(actor.actorId) &&
      actor.actorId.length <= 128 &&
      command.now instanceof Date &&
      Number.isFinite(command.now.getTime()) &&
      typeof command.idFactory?.next === 'function'
    );
  } catch {
    return false;
  }
}

function nextId(command: CalendarCommandContext): string {
  const value = command.idFactory.next();
  if (!validId(value))
    throw new Error('Calendar ID factory returned an invalid identifier.');
  return value;
}

async function replay(
  tx: CalendarTransaction,
  action: string,
  command: CalendarCommandContext
) {
  const row = await lockedReceipt(tx, command.requestId);
  if (!row) return undefined;
  return row.action === action && row.requestHash === command.requestHash
    ? row
    : null;
}

async function writeEvidence(
  tx: CalendarTransaction,
  action: string,
  entityType: string,
  entityId: string,
  outcome: string,
  previousState: string | null,
  nextState: string,
  entityVersion: number,
  command: CalendarCommandContext
) {
  const actor = actorFields(command.actor);
  await tx.insert(calendarCommandReceipts).values({
    requestId: command.requestId,
    requestHash: command.requestHash,
    action,
    entityType,
    entityId,
    outcome,
    createdAt: command.now
  });
  const auditId = nextId(command);
  await tx.insert(calendarTransitionAudits).values({
    id: auditId,
    action,
    entityType,
    entityId,
    previousState,
    nextState,
    requestId: command.requestId,
    requestHash: command.requestHash,
    correlationId: command.correlationId,
    actorKind: actor.actorKind,
    actorId: actor.actorId,
    entityVersion,
    occurredAt: command.now
  });
  if (command.actor.surface === 'mcp') {
    // The transition audit table has no payload column and its actor kind
    // only allows admin or system, so MCP provenance is recorded in a core
    // audit event in the same transaction instead.
    await tx.insert(auditEvents).values({
      id: nextId(command),
      actorId: command.actor.actorId,
      action,
      entityType,
      entityId,
      payload: {
        surface: 'mcp',
        ...(command.actor.credentialId
          ? { credentialId: command.actor.credentialId }
          : {}),
        ...(command.actor.operatorAttested ? { operatorAttested: true } : {}),
        transitionAuditId: auditId
      },
      ipAddress: null,
      createdAt: command.now
    });
  }
}

function invalidEnvelope(value: CalendarProtectedValue | undefined): boolean {
  return value !== undefined && !isValidCalendarProtectedValue(value);
}

function cursorColumns(value: CalendarProtectedValue | undefined) {
  return {
    cursorKeyId: value?.keyId ?? null,
    cursorCiphertext: value?.ciphertext ?? null,
    cursorFingerprint: value?.fingerprint ?? null
  };
}

function requiredProviderEventColumns(value: CalendarProtectedValue) {
  return {
    providerEventKeyId: value.keyId,
    providerEventCiphertext: value.ciphertext,
    providerEventFingerprint: value.fingerprint
  };
}

function providerEventColumns(value: CalendarProtectedValue | undefined) {
  return {
    providerEventKeyId: value?.keyId ?? null,
    providerEventCiphertext: value?.ciphertext ?? null,
    providerEventFingerprint: value?.fingerprint ?? null
  };
}

function iCalendarUidColumns(value: CalendarProtectedValue | undefined) {
  return {
    iCalendarUidKeyId: value?.keyId ?? null,
    iCalendarUidCiphertext: value?.ciphertext ?? null,
    iCalendarUidFingerprint: value?.fingerprint ?? null
  };
}

function providerEtagColumns(value: CalendarProtectedValue | undefined) {
  return {
    providerEtagKeyId: value?.keyId ?? null,
    providerEtagCiphertext: value?.ciphertext ?? null,
    providerEtagFingerprint: value?.fingerprint ?? null
  };
}

export interface CalendarRepositoryOptions {
  readonly database: CalendarDatabase;
}

export function createCalendarRepository(
  options: CalendarRepositoryOptions
): CalendarRepository {
  const database = options.database;
  if (!database) throw new Error('Calendar database is required.');

  return {
    async listConnections(limit) {
      const rows = await database
        .select()
        .from(calendarConnections)
        .orderBy(
          asc(calendarConnections.state),
          asc(calendarConnections.code),
          asc(calendarConnections.id)
        )
        .limit(limit);
      return rows.map(connection);
    },
    async readConnection(connectionId) {
      const rows = await database
        .select()
        .from(calendarConnections)
        .where(eq(calendarConnections.id, connectionId))
        .limit(1);
      if (!rows[0]) return null;
      const syncRows = await database
        .select()
        .from(calendarSyncStates)
        .where(eq(calendarSyncStates.connectionId, connectionId))
        .limit(1);
      if (!syncRows[0])
        throw new Error('Calendar connection sync state is missing.');
      return Object.freeze({
        ...connection(rows[0]),
        sync: syncState(syncRows[0])
      });
    },
    async createConnection(input, command) {
      if (!validCommand(command)) return { kind: 'unavailable' };
      return retry(
        () =>
          database.transaction(async (tx) => {
            const prior = await replay(
              tx,
              'calendar.connection.create',
              command
            );
            if (prior === null) return { kind: 'conflict' } as const;
            if (prior) {
              const value = await detail(tx, prior.entityId);
              return value
                ? ({
                    kind: 'ok',
                    value,
                    created: false,
                    replayed: true
                  } as const)
                : ({ kind: 'conflict' } as const);
            }
            const duplicate = await tx
              .select({ id: calendarConnections.id })
              .from(calendarConnections)
              .where(eq(calendarConnections.code, input.code))
              .limit(1)
              .for('update');
            if (duplicate[0]) return { kind: 'conflict' } as const;
            const providerDuplicate = await tx
              .select({ id: calendarConnections.id })
              .from(calendarConnections)
              .where(
                and(
                  eq(calendarConnections.providerKey, input.providerKey),
                  eq(
                    calendarConnections.providerCalendarKey,
                    input.providerCalendarKey
                  ),
                  eq(
                    calendarConnections.resourceReference,
                    input.resourceReference
                  )
                )
              )
              .limit(1)
              .for('update');
            if (providerDuplicate[0]) return { kind: 'conflict' } as const;
            const id = nextId(command);
            if (await lockedConnection(tx, id))
              return { kind: 'conflict' } as const;
            await tx.insert(calendarConnections).values({
              id,
              ...input,
              state: 'active',
              lockVersion: 1,
              createdAt: command.now,
              updatedAt: command.now,
              revokedAt: null
            });
            await tx.insert(calendarSyncStates).values({
              connectionId: id,
              status: 'never-synced',
              consecutiveFailures: 0,
              lockVersion: 1,
              updatedAt: command.now
            });
            await writeEvidence(
              tx,
              'calendar.connection.create',
              'calendar_connection',
              id,
              'created',
              null,
              'active',
              1,
              command
            );
            const value = await detail(tx, id);
            if (!value)
              throw new Error('Calendar connection insertion failed.');
            return {
              kind: 'ok',
              value,
              created: true,
              replayed: false
            } as const;
          }),
        true
      );
    },
    async findCompletedConnectionCreate(requestId, actor, code) {
      if (
        !TOKEN.test(requestId) ||
        requestId.length > 128 ||
        !TOKEN.test(code) ||
        code.length > 64
      )
        return { kind: 'unavailable' };
      return retry(() =>
        database.transaction(async (tx) => {
          const receipt = await lockedReceipt(tx, requestId);
          if (!receipt) return null;
          if (
            receipt.action !== 'calendar.connection.create' ||
            receipt.entityType !== 'calendar_connection'
          )
            return { kind: 'conflict' } as const;
          const expected = actorFields(actor);
          const audit = (
            await tx
              .select()
              .from(calendarTransitionAudits)
              .where(
                and(
                  eq(calendarTransitionAudits.requestId, requestId),
                  eq(
                    calendarTransitionAudits.action,
                    'calendar.connection.create'
                  )
                )
              )
              .limit(1)
          )[0];
          if (
            !audit ||
            audit.entityType !== 'calendar_connection' ||
            audit.entityId !== receipt.entityId ||
            audit.actorKind !== expected.actorKind ||
            audit.actorId !== expected.actorId ||
            audit.requestHash !== receipt.requestHash
          )
            return { kind: 'conflict' } as const;
          const row = await lockedConnection(tx, receipt.entityId);
          if (!row || row.code !== code) return { kind: 'conflict' } as const;
          const reconstructed = calendarOperationHash(
            'calendar.connection.create',
            calendarConnectionCreateHashFields({
              code: row.code,
              label: row.label,
              providerKey: row.providerKey,
              providerCalendarKey: row.providerCalendarKey,
              credentialReference: row.credentialReference,
              resourceReference: row.resourceReference,
              direction: row.direction,
              timezone: row.timezone,
              stalenessThresholdSeconds: row.stalenessThresholdSeconds
            })
          );
          if (reconstructed !== receipt.requestHash)
            return { kind: 'conflict' } as const;
          const sync = await lockedSync(tx, receipt.entityId);
          if (!sync)
            throw new Error('Calendar connection sync state is missing.');
          return {
            kind: 'ok',
            value: Object.freeze({ ...connection(row), sync: syncState(sync) }),
            created: false,
            replayed: true
          } as const;
        })
      );
    },
    async recordConnectionRefresh(connectionId, command) {
      if (!validCommand(command) || !validId(connectionId))
        return { kind: 'unavailable' };
      const actor = actorFields(command.actor);
      const payload =
        command.actor.surface === 'system'
          ? { surface: 'system' as const, connectionId }
          : {
              surface: command.actor.surface,
              ...(command.actor.credentialId
                ? { credentialId: command.actor.credentialId }
                : {}),
              ...(command.actor.operatorAttested
                ? { operatorAttested: true }
                : {}),
              connectionId
            };
      await database.insert(auditEvents).values({
        id: nextId(command),
        actorId: actor.actorId,
        action: 'calendar.connection.refresh',
        entityType: 'calendar_connection',
        entityId: connectionId,
        payload,
        ipAddress: null,
        createdAt: command.now
      });
      return {
        kind: 'ok',
        value: Object.freeze({ recorded: true as const }),
        created: true,
        replayed: false
      };
    },
    async updateConnection(input, command) {
      if (!validCommand(command)) return { kind: 'unavailable' };
      return retry(
        () =>
          database.transaction(async (tx) => {
            const prior = await replay(
              tx,
              'calendar.connection.update',
              command
            );
            if (prior === null) return { kind: 'conflict' } as const;
            if (prior) {
              const value = await detail(tx, prior.entityId);
              return value && prior.entityId === input.connectionId
                ? ({
                    kind: 'ok',
                    value,
                    created: false,
                    replayed: true
                  } as const)
                : ({ kind: 'conflict' } as const);
            }
            const current = await lockedConnection(tx, input.connectionId);
            if (!current) return { kind: 'not-found' } as const;
            if (
              current.state === 'revoked' ||
              current.lockVersion !== input.lockVersion
            ) {
              return { kind: 'conflict' } as const;
            }
            await tx
              .update(calendarConnections)
              .set({
                label: input.label,
                credentialReference: input.credentialReference,
                direction: input.direction,
                timezone: input.timezone,
                stalenessThresholdSeconds: input.stalenessThresholdSeconds,
                lockVersion: current.lockVersion + 1,
                updatedAt: command.now
              })
              .where(eq(calendarConnections.id, input.connectionId));
            await writeEvidence(
              tx,
              'calendar.connection.update',
              'calendar_connection',
              input.connectionId,
              'updated',
              current.state,
              current.state,
              current.lockVersion + 1,
              command
            );
            const value = await detail(tx, input.connectionId);
            if (!value) throw new Error('Calendar connection update failed.');
            return {
              kind: 'ok',
              value,
              created: false,
              replayed: false
            } as const;
          }),
        true
      );
    },
    async setConnectionState(input, command) {
      if (!validCommand(command)) return { kind: 'unavailable' };
      return retry(
        () =>
          database.transaction(async (tx) => {
            const prior = await replay(
              tx,
              'calendar.connection.set-state',
              command
            );
            if (prior === null) return { kind: 'conflict' } as const;
            if (prior) {
              const value = await detail(tx, prior.entityId);
              return value && prior.entityId === input.connectionId
                ? ({
                    kind: 'ok',
                    value,
                    created: false,
                    replayed: true
                  } as const)
                : ({ kind: 'conflict' } as const);
            }
            const current = await lockedConnection(tx, input.connectionId);
            if (!current) return { kind: 'not-found' } as const;
            if (
              current.state === 'revoked' ||
              current.state === input.state ||
              current.lockVersion !== input.lockVersion
            )
              return { kind: 'conflict' } as const;
            await tx
              .update(calendarConnections)
              .set({
                state: input.state,
                revokedAt: input.state === 'revoked' ? command.now : null,
                lockVersion: current.lockVersion + 1,
                updatedAt: command.now
              })
              .where(eq(calendarConnections.id, input.connectionId));
            await writeEvidence(
              tx,
              'calendar.connection.set-state',
              'calendar_connection',
              input.connectionId,
              input.state,
              current.state,
              input.state,
              current.lockVersion + 1,
              command
            );
            const value = await detail(tx, input.connectionId);
            if (!value)
              throw new Error('Calendar connection state update failed.');
            return {
              kind: 'ok',
              value,
              created: false,
              replayed: false
            } as const;
          }),
        true
      );
    },
    async listEvents(connectionId, limit) {
      const parent = await database
        .select({ id: calendarConnections.id })
        .from(calendarConnections)
        .where(eq(calendarConnections.id, connectionId))
        .limit(1);
      if (!parent[0]) return null;
      const rows = await database
        .select()
        .from(calendarEvents)
        .where(eq(calendarEvents.connectionId, connectionId))
        .orderBy(
          desc(calendarEvents.startDate),
          desc(calendarEvents.updatedAt),
          desc(calendarEvents.id)
        )
        .limit(limit);
      return rows.map((row) => {
        const value = event(row);
        const {
          providerEventReference: _event,
          iCalendarUid: _uid,
          providerEtag: _etag,
          constraintErrorCode: _error,
          ...summary
        } = value;
        return Object.freeze(summary);
      });
    },
    async listPublications(connectionId, limit) {
      const parent = await database
        .select({ id: calendarConnections.id })
        .from(calendarConnections)
        .where(eq(calendarConnections.id, connectionId))
        .limit(1);
      if (!parent[0]) return null;
      const rows = await database
        .select()
        .from(calendarPublications)
        .where(eq(calendarPublications.connectionId, connectionId))
        .orderBy(
          desc(calendarPublications.updatedAt),
          desc(calendarPublications.id)
        )
        .limit(limit);
      return rows.map((row) => {
        const value = publication(row);
        const {
          providerEventReference: _event,
          providerEtag: _etag,
          startDate: _startDate,
          endDate: _endDate,
          ...summary
        } = value;
        return Object.freeze(summary);
      });
    },
    async listActivePublicationsForSync(
      connectionId,
      rangeStartDate,
      rangeEndDate,
      limit
    ) {
      if (
        !validId(connectionId) ||
        !validCivilDate(rangeStartDate) ||
        !validCivilDate(rangeEndDate) ||
        rangeEndDate <= rangeStartDate ||
        !Number.isSafeInteger(limit) ||
        limit < 1 ||
        limit > 5_001
      )
        return null;
      const parent = await database
        .select({ id: calendarConnections.id })
        .from(calendarConnections)
        .where(eq(calendarConnections.id, connectionId))
        .limit(1);
      if (!parent[0]) return null;
      const rows = await database
        .select()
        .from(calendarPublications)
        .where(
          and(
            eq(calendarPublications.connectionId, connectionId),
            eq(calendarPublications.state, 'active'),
            lt(calendarPublications.startDate, rangeEndDate),
            gt(calendarPublications.endDate, rangeStartDate)
          )
        )
        .orderBy(asc(calendarPublications.publicationKeyHash))
        .limit(limit);
      return rows.map(publication);
    },
    async readSyncState(connectionId) {
      const rows = await database
        .select()
        .from(calendarSyncStates)
        .where(eq(calendarSyncStates.connectionId, connectionId))
        .limit(1);
      return rows[0] ? syncState(rows[0]) : null;
    },
    async readEventByProviderKey(connectionId, providerEventKey) {
      if (!validId(connectionId) || !HASH.test(providerEventKey)) return null;
      const rows = await database
        .select()
        .from(calendarEvents)
        .where(
          and(
            eq(calendarEvents.connectionId, connectionId),
            eq(calendarEvents.providerEventKey, providerEventKey)
          )
        )
        .limit(1);
      return rows[0] ? event(rows[0]) : null;
    },
    async listActiveEventsForSync(connectionId, limit) {
      if (
        !validId(connectionId) ||
        !Number.isSafeInteger(limit) ||
        limit < 1 ||
        limit > 5_001
      )
        return null;
      const parent = await database
        .select({ id: calendarConnections.id })
        .from(calendarConnections)
        .where(eq(calendarConnections.id, connectionId))
        .limit(1);
      if (!parent[0]) return null;
      const rows = await database
        .select()
        .from(calendarEvents)
        .where(
          and(
            eq(calendarEvents.connectionId, connectionId),
            eq(calendarEvents.state, 'active')
          )
        )
        .orderBy(asc(calendarEvents.providerEventKey))
        .limit(limit);
      return rows.map(event);
    },
    async beginSync(input, command) {
      if (
        !validCommand(command) ||
        !validId(input.connectionId) ||
        !['full', 'incremental'].includes(input.mode) ||
        !validPositiveInteger(input.expectedVersion)
      )
        return { kind: 'unavailable' };
      return retry(
        () =>
          database.transaction(async (tx) => {
            const prior = await replay(tx, 'calendar.sync.begin', command);
            if (prior === null) return { kind: 'conflict' } as const;
            if (prior) {
              const row = await lockedSync(tx, prior.entityId);
              return row && prior.entityId === input.connectionId
                ? ({
                    kind: 'ok',
                    value: syncState(row),
                    created: false,
                    replayed: true
                  } as const)
                : ({ kind: 'conflict' } as const);
            }
            const parent = await lockedConnection(tx, input.connectionId);
            const current = await lockedSync(tx, input.connectionId);
            if (!parent || !current) return { kind: 'not-found' } as const;
            if (
              parent.state !== 'active' ||
              current.status === 'running' ||
              current.lockVersion !== input.expectedVersion
            )
              return { kind: 'conflict' } as const;
            await tx
              .update(calendarSyncStates)
              .set({
                status: 'running',
                lastAttemptAt: command.now,
                lastErrorCode: null,
                lockVersion: current.lockVersion + 1,
                updatedAt: command.now
              })
              .where(eq(calendarSyncStates.connectionId, input.connectionId));
            await writeEvidence(
              tx,
              'calendar.sync.begin',
              'calendar_sync_state',
              input.connectionId,
              input.mode,
              current.status,
              'running',
              current.lockVersion + 1,
              command
            );
            const row = await lockedSync(tx, input.connectionId);
            if (!row) throw new Error('Calendar sync begin failed.');
            return {
              kind: 'ok',
              value: syncState(row),
              created: false,
              replayed: false
            } as const;
          }),
        true
      );
    },
    async completeSync(input, command) {
      if (
        !validCommand(command) ||
        !validId(input.connectionId) ||
        !['full', 'incremental'].includes(input.mode) ||
        !validPositiveInteger(input.expectedVersion) ||
        invalidEnvelope(input.cursor) ||
        !(input.nextReconcileAt instanceof Date) ||
        input.nextReconcileAt.getTime() <= command.now.getTime()
      )
        return { kind: 'conflict' };
      return retry(
        () =>
          database.transaction(async (tx) => {
            const prior = await replay(tx, 'calendar.sync.complete', command);
            if (prior === null) return { kind: 'conflict' } as const;
            if (prior) {
              const row = await lockedSync(tx, prior.entityId);
              return row && prior.entityId === input.connectionId
                ? ({
                    kind: 'ok',
                    value: syncState(row),
                    created: false,
                    replayed: true
                  } as const)
                : ({ kind: 'conflict' } as const);
            }
            const current = await lockedSync(tx, input.connectionId);
            if (!current) return { kind: 'not-found' } as const;
            if (
              current.status !== 'running' ||
              current.lockVersion !== input.expectedVersion
            ) {
              return { kind: 'conflict' } as const;
            }
            await tx
              .update(calendarSyncStates)
              .set({
                status: 'healthy',
                ...cursorColumns(input.cursor),
                consecutiveFailures: 0,
                ...(input.mode === 'full'
                  ? { lastFullSyncAt: command.now }
                  : { lastIncrementalSyncAt: command.now }),
                lastSuccessAt: command.now,
                nextReconcileAt: input.nextReconcileAt,
                lastErrorCode: null,
                lockVersion: current.lockVersion + 1,
                updatedAt: command.now
              })
              .where(eq(calendarSyncStates.connectionId, input.connectionId));
            await writeEvidence(
              tx,
              'calendar.sync.complete',
              'calendar_sync_state',
              input.connectionId,
              input.mode,
              'running',
              'healthy',
              current.lockVersion + 1,
              command
            );
            const row = await lockedSync(tx, input.connectionId);
            if (!row) throw new Error('Calendar sync completion failed.');
            return {
              kind: 'ok',
              value: syncState(row),
              created: false,
              replayed: false
            } as const;
          }),
        true
      );
    },
    async failSync(input, command) {
      if (
        !validCommand(command) ||
        !validId(input.connectionId) ||
        !validPositiveInteger(input.expectedVersion) ||
        !TOKEN.test(input.errorCode) ||
        input.errorCode.length > 128 ||
        !(input.nextReconcileAt instanceof Date) ||
        input.nextReconcileAt.getTime() <= command.now.getTime()
      )
        return { kind: 'conflict' };
      return retry(
        () =>
          database.transaction(async (tx) => {
            const prior = await replay(tx, 'calendar.sync.fail', command);
            if (prior === null) return { kind: 'conflict' } as const;
            if (prior) {
              const row = await lockedSync(tx, prior.entityId);
              return row && prior.entityId === input.connectionId
                ? ({
                    kind: 'ok',
                    value: syncState(row),
                    created: false,
                    replayed: true
                  } as const)
                : ({ kind: 'conflict' } as const);
            }
            const current = await lockedSync(tx, input.connectionId);
            if (!current) return { kind: 'not-found' } as const;
            if (
              current.status !== 'running' ||
              current.lockVersion !== input.expectedVersion
            ) {
              return { kind: 'conflict' } as const;
            }
            await tx
              .update(calendarSyncStates)
              .set({
                status: 'error',
                consecutiveFailures: Math.min(
                  current.consecutiveFailures + 1,
                  1_000_000
                ),
                lastErrorCode: input.errorCode,
                nextReconcileAt: input.nextReconcileAt,
                lockVersion: current.lockVersion + 1,
                updatedAt: command.now
              })
              .where(eq(calendarSyncStates.connectionId, input.connectionId));
            await writeEvidence(
              tx,
              'calendar.sync.fail',
              'calendar_sync_state',
              input.connectionId,
              input.errorCode,
              'running',
              'error',
              current.lockVersion + 1,
              command
            );
            const row = await lockedSync(tx, input.connectionId);
            if (!row)
              throw new Error('Calendar sync failure recording failed.');
            return {
              kind: 'ok',
              value: syncState(row),
              created: false,
              replayed: false
            } as const;
          }),
        true
      );
    },
    async upsertEvent(input, command) {
      if (
        !validCommand(command) ||
        !validId(input.connectionId) ||
        !HASH.test(input.providerEventKey) ||
        !isValidCalendarProtectedValue(input.providerEventReference) ||
        input.providerEventReference.fingerprint !== input.providerEventKey ||
        invalidEnvelope(input.iCalendarUid) ||
        invalidEnvelope(input.providerEtag) ||
        (input.recurrenceKey !== undefined &&
          !HASH.test(input.recurrenceKey)) ||
        !HASH.test(input.evidenceHash) ||
        !Number.isSafeInteger(input.sequence) ||
        input.sequence < 0 ||
        !['active', 'cancelled'].includes(input.state) ||
        !['remote', 'carlinacms'].includes(input.origin) ||
        !validCivilDate(input.startDate) ||
        !validCivilDate(input.endDate) ||
        !(input.observedAt instanceof Date) ||
        !Number.isFinite(input.observedAt.getTime()) ||
        input.endDate <= input.startDate
      )
        return { kind: 'conflict' };
      return retry(
        () =>
          database.transaction(async (tx) => {
            const prior = await replay(tx, 'calendar.event.observe', command);
            if (prior === null) return { kind: 'conflict' } as const;
            if (prior) {
              const row = await lockedEvent(tx, prior.entityId);
              return row
                ? ({
                    kind: 'ok',
                    value: event(row),
                    created: false,
                    replayed: true
                  } as const)
                : ({ kind: 'conflict' } as const);
            }
            const parent = await lockedConnection(tx, input.connectionId);
            if (!parent) return { kind: 'not-found' } as const;
            if (parent.state !== 'active' || parent.direction === 'export') {
              return { kind: 'conflict' } as const;
            }
            const current = (
              await tx
                .select()
                .from(calendarEvents)
                .where(
                  and(
                    eq(calendarEvents.connectionId, input.connectionId),
                    eq(calendarEvents.providerEventKey, input.providerEventKey)
                  )
                )
                .limit(1)
                .for('update')
            )[0];
            if (
              current &&
              (input.sequence < current.sequence ||
                input.observedAt.getTime() < current.observedAt.getTime())
            ) {
              return { kind: 'conflict' } as const;
            }
            if (
              current &&
              current.evidenceHash === input.evidenceHash &&
              current.state === input.state &&
              current.startDate === input.startDate &&
              current.endDate === input.endDate &&
              current.sequence === input.sequence
            ) {
              await writeEvidence(
                tx,
                'calendar.event.observe',
                'calendar_event',
                current.id,
                'unchanged',
                current.state,
                current.state,
                current.lockVersion,
                command
              );
              return {
                kind: 'ok',
                value: event(current),
                created: false,
                replayed: false
              } as const;
            }
            const deliveryState =
              input.origin === 'carlinacms' ? 'suppressed' : 'pending';
            if (!current) {
              const id = nextId(command);
              await tx.insert(calendarEvents).values({
                id,
                connectionId: input.connectionId,
                providerEventKey: input.providerEventKey,
                ...requiredProviderEventColumns(input.providerEventReference),
                ...iCalendarUidColumns(input.iCalendarUid),
                ...providerEtagColumns(input.providerEtag),
                recurrenceKey: input.recurrenceKey ?? null,
                sequence: input.sequence,
                state: input.state,
                origin: input.origin,
                startDate: input.startDate,
                endDate: input.endDate,
                observedAt: input.observedAt,
                evidenceHash: input.evidenceHash,
                sourceRevision: 1,
                constraintDeliveryState: deliveryState,
                lockVersion: 1,
                createdAt: command.now,
                updatedAt: command.now
              });
              await writeEvidence(
                tx,
                'calendar.event.observe',
                'calendar_event',
                id,
                'created',
                null,
                input.state,
                1,
                command
              );
              const row = await lockedEvent(tx, id);
              if (!row) throw new Error('Calendar event insertion failed.');
              return {
                kind: 'ok',
                value: event(row),
                created: true,
                replayed: false
              } as const;
            }
            await tx
              .update(calendarEvents)
              .set({
                ...requiredProviderEventColumns(input.providerEventReference),
                ...iCalendarUidColumns(input.iCalendarUid),
                ...providerEtagColumns(input.providerEtag),
                recurrenceKey: input.recurrenceKey ?? null,
                sequence: input.sequence,
                state: input.state,
                origin: input.origin,
                startDate: input.startDate,
                endDate: input.endDate,
                observedAt: input.observedAt,
                evidenceHash: input.evidenceHash,
                sourceRevision: current.sourceRevision + 1,
                constraintDeliveryState: deliveryState,
                constraintReference: null,
                constraintConsumerVersion: null,
                constraintErrorCode: null,
                lockVersion: current.lockVersion + 1,
                updatedAt: command.now
              })
              .where(eq(calendarEvents.id, current.id));
            await writeEvidence(
              tx,
              'calendar.event.observe',
              'calendar_event',
              current.id,
              'updated',
              current.state,
              input.state,
              current.lockVersion + 1,
              command
            );
            const row = await lockedEvent(tx, current.id);
            if (!row) throw new Error('Calendar event update failed.');
            return {
              kind: 'ok',
              value: event(row),
              created: false,
              replayed: false
            } as const;
          }),
        true
      );
    },
    async recordConstraintDelivery(input, command) {
      if (
        !validCommand(command) ||
        !validId(input.eventId) ||
        !validPositiveInteger(input.expectedVersion) ||
        !['applied', 'ignored-stale', 'error'].includes(input.deliveryState) ||
        (input.deliveryState === 'error') !== (input.errorCode !== undefined) ||
        (input.deliveryState === 'error'
          ? input.constraintReference !== undefined ||
            input.constraintConsumerVersion !== undefined ||
            !input.errorCode ||
            input.errorCode.length > 128 ||
            !TOKEN.test(input.errorCode)
          : !input.constraintReference ||
            input.constraintReference.length > 120 ||
            !TOKEN.test(input.constraintReference) ||
            !validPositiveInteger(input.constraintConsumerVersion))
      )
        return { kind: 'conflict' };
      return retry(
        () =>
          database.transaction(async (tx) => {
            const prior = await replay(
              tx,
              'calendar.constraint.deliver',
              command
            );
            if (prior === null) return { kind: 'conflict' } as const;
            if (prior) {
              const row = await lockedEvent(tx, prior.entityId);
              return row && prior.entityId === input.eventId
                ? ({
                    kind: 'ok',
                    value: event(row),
                    created: false,
                    replayed: true
                  } as const)
                : ({ kind: 'conflict' } as const);
            }
            const current = await lockedEvent(tx, input.eventId);
            if (!current) return { kind: 'not-found' } as const;
            if (
              !['pending', 'error'].includes(current.constraintDeliveryState) ||
              current.lockVersion !== input.expectedVersion
            )
              return { kind: 'conflict' } as const;
            await tx
              .update(calendarEvents)
              .set({
                constraintDeliveryState: input.deliveryState,
                constraintReference: input.constraintReference ?? null,
                constraintConsumerVersion:
                  input.constraintConsumerVersion ?? null,
                constraintErrorCode: input.errorCode ?? null,
                lockVersion: current.lockVersion + 1,
                updatedAt: command.now
              })
              .where(eq(calendarEvents.id, input.eventId));
            await writeEvidence(
              tx,
              'calendar.constraint.deliver',
              'calendar_event',
              input.eventId,
              input.deliveryState,
              current.constraintDeliveryState,
              input.deliveryState,
              current.lockVersion + 1,
              command
            );
            const row = await lockedEvent(tx, input.eventId);
            if (!row)
              throw new Error('Calendar constraint delivery update failed.');
            return {
              kind: 'ok',
              value: event(row),
              created: false,
              replayed: false
            } as const;
          }),
        true
      );
    },
    async upsertPublication(input, command) {
      if (
        !validCommand(command) ||
        !validId(input.connectionId) ||
        !HASH.test(input.publicationKeyHash) ||
        !HASH.test(input.evidenceHash) ||
        !validCivilDate(input.startDate) ||
        !validCivilDate(input.endDate) ||
        input.endDate <= input.startDate ||
        !validPositiveInteger(input.sourceRevision) ||
        !['active', 'cancelled'].includes(input.state) ||
        invalidEnvelope(input.providerEventReference) ||
        invalidEnvelope(input.providerEtag)
      )
        return { kind: 'conflict' };
      return retry(
        () =>
          database.transaction(async (tx) => {
            const prior = await replay(
              tx,
              'calendar.publication.observe',
              command
            );
            if (prior === null) return { kind: 'conflict' } as const;
            if (prior) {
              const row = await lockedPublication(tx, prior.entityId);
              return row
                ? ({
                    kind: 'ok',
                    value: publication(row),
                    created: false,
                    replayed: true
                  } as const)
                : ({ kind: 'conflict' } as const);
            }
            const parent = await lockedConnection(tx, input.connectionId);
            if (!parent) return { kind: 'not-found' } as const;
            if (parent.state !== 'active' || parent.direction === 'import') {
              return { kind: 'conflict' } as const;
            }
            const current = (
              await tx
                .select()
                .from(calendarPublications)
                .where(
                  and(
                    eq(calendarPublications.connectionId, input.connectionId),
                    eq(
                      calendarPublications.publicationKeyHash,
                      input.publicationKeyHash
                    )
                  )
                )
                .limit(1)
                .for('update')
            )[0];
            if (current && input.sourceRevision < current.sourceRevision) {
              return { kind: 'conflict' } as const;
            }
            if (
              current &&
              input.sourceRevision === current.sourceRevision &&
              input.evidenceHash === current.evidenceHash &&
              input.state === current.state &&
              ((current.startDate === null && current.endDate === null) ||
                (current.startDate === input.startDate &&
                  current.endDate === input.endDate))
            ) {
              if (current.startDate === null && current.endDate === null) {
                await tx
                  .update(calendarPublications)
                  .set({
                    startDate: input.startDate,
                    endDate: input.endDate,
                    lastObservedAt: command.now,
                    lockVersion: current.lockVersion + 1,
                    updatedAt: command.now
                  })
                  .where(eq(calendarPublications.id, current.id));
                await writeEvidence(
                  tx,
                  'calendar.publication.observe',
                  'calendar_publication',
                  current.id,
                  'updated',
                  current.state,
                  current.state,
                  current.lockVersion + 1,
                  command
                );
                const row = await lockedPublication(tx, current.id);
                if (!row)
                  throw new Error(
                    'Calendar publication interval update failed.'
                  );
                return {
                  kind: 'ok',
                  value: publication(row),
                  created: false,
                  replayed: false
                } as const;
              }
              await writeEvidence(
                tx,
                'calendar.publication.observe',
                'calendar_publication',
                current.id,
                'unchanged',
                current.state,
                current.state,
                current.lockVersion,
                command
              );
              return {
                kind: 'ok',
                value: publication(current),
                created: false,
                replayed: false
              } as const;
            }
            if (current && input.sourceRevision === current.sourceRevision) {
              return { kind: 'conflict' } as const;
            }
            if (!current) {
              const id = nextId(command);
              await tx.insert(calendarPublications).values({
                id,
                connectionId: input.connectionId,
                publicationKeyHash: input.publicationKeyHash,
                sourceRevision: input.sourceRevision,
                state: input.state,
                evidenceHash: input.evidenceHash,
                startDate: input.startDate,
                endDate: input.endDate,
                ...providerEventColumns(input.providerEventReference),
                ...providerEtagColumns(input.providerEtag),
                lastPublishedAt: command.now,
                lastObservedAt: command.now,
                lockVersion: 1,
                createdAt: command.now,
                updatedAt: command.now
              });
              await writeEvidence(
                tx,
                'calendar.publication.observe',
                'calendar_publication',
                id,
                'created',
                null,
                input.state,
                1,
                command
              );
              const row = await lockedPublication(tx, id);
              if (!row)
                throw new Error('Calendar publication insertion failed.');
              return {
                kind: 'ok',
                value: publication(row),
                created: true,
                replayed: false
              } as const;
            }
            await tx
              .update(calendarPublications)
              .set({
                sourceRevision: input.sourceRevision,
                state: input.state,
                evidenceHash: input.evidenceHash,
                startDate: input.startDate,
                endDate: input.endDate,
                ...providerEventColumns(input.providerEventReference),
                ...providerEtagColumns(input.providerEtag),
                lastPublishedAt: command.now,
                lastObservedAt: command.now,
                lockVersion: current.lockVersion + 1,
                updatedAt: command.now
              })
              .where(eq(calendarPublications.id, current.id));
            await writeEvidence(
              tx,
              'calendar.publication.observe',
              'calendar_publication',
              current.id,
              'updated',
              current.state,
              input.state,
              current.lockVersion + 1,
              command
            );
            const row = await lockedPublication(tx, current.id);
            if (!row) throw new Error('Calendar publication update failed.');
            return {
              kind: 'ok',
              value: publication(row),
              created: false,
              replayed: false
            } as const;
          }),
        true
      );
    }
  } satisfies CalendarRepository;
}
