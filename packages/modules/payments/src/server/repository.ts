import { randomUUID } from 'node:crypto';

import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import { auditEvents } from '@carlinacms/sveltekit/server/db/schema/core';

import type {
  PaymentsActor,
  PaymentsAttachProviderAttemptReferenceResult,
  PaymentsCollectionAttemptRecord,
  PaymentsCollectionAttemptProviderEvidence,
  PaymentsCollectionAttemptResult,
  PaymentsCancelObligationResult,
  PaymentsDisputeRecord,
  PaymentsDisputeResult,
  PaymentsIdFactory,
  PaymentsObligationRecord,
  PaymentsObligationResult,
  PaymentsProviderEventRecord,
  PaymentsProviderEventResult,
  PaymentsProviderEventRejectionCode,
  PaymentsReconciliationResult,
  PaymentsRefundCompletionResult,
  PaymentsRefundDispatchResult,
  PaymentsRefundFailureResult,
  PaymentsRefundRecord,
  PaymentsRefundResult,
  PaymentsRefundSuspensionResult,
  PaymentsRejectProviderEventResult,
  PaymentsRepository,
  PaymentsSettlementRecord,
  PaymentsTransitionAudit
} from './contracts';
import type { PaymentsDatabase } from './database';
import {
  paymentsCollectionAttempts,
  paymentsDisputes,
  paymentsObligations,
  paymentsProviderEvents,
  paymentsRefunds,
  paymentsSettlements,
  paymentsTransitionAudits
} from './db-schema';
import { createPaymentsReconciliationFingerprint } from './reconciliation-evidence';
import { hasPaymentsCollectionStop } from './collection-stop';
import {
  createPaymentsRefundCompletionFingerprint,
  normalizePaymentsRefundCompletionInput,
  PAYMENTS_REFUND_COMPLETION_ACTION
} from './refund-completion-evidence';
import {
  createPaymentsRefundDispatchFingerprint,
  normalizePaymentsRefundDispatchInput,
  PAYMENTS_REFUND_DISPATCH_ACTION
} from './refund-dispatch-evidence';
import {
  createPaymentsRefundFailureFingerprint,
  normalizePaymentsRefundFailureInput,
  PAYMENTS_REFUND_FAILURE_ACTION
} from './refund-failure-evidence';
import {
  createPaymentsRefundSuspensionFingerprint,
  normalizePaymentsRefundSuspensionInput,
  PAYMENTS_REFUND_SUSPENSION_ACTION
} from './refund-suspension-evidence';

type PaymentsTransaction = Parameters<
  Parameters<PaymentsDatabase['transaction']>[0]
>[0];

const MAX_TRANSACTION_ATTEMPTS = 3;
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const SHA256 = /^[0-9a-f]{64}$/u;
const ACTIVE_COLLECTION_ATTEMPT_STATES = [
  'created',
  'processing',
  'authorized'
] as const;

/** Causes a transaction rollback for an impossible post-write observation. */
class PaymentsPersistenceInvariantError extends Error {
  constructor() {
    super('Payments persistence invariant failed.');
  }
}

interface PaymentsDatabaseErrorLayer {
  readonly code?: unknown;
  readonly errno?: unknown;
  readonly sqlState?: unknown;
  readonly sqlstate?: unknown;
  readonly message?: unknown;
  readonly sqlMessage?: unknown;
  readonly cause?: unknown;
}

export interface PaymentsRetryOptions {
  /** Only enable this for a transaction whose unique collision is its audit receipt. */
  readonly allowKnownIdempotentRace?: boolean;
}

function someErrorLayer(
  error: unknown,
  predicate: (candidate: PaymentsDatabaseErrorLayer) => boolean
): boolean {
  let current = error;
  for (
    let depth = 0;
    depth < 4 && current && typeof current === 'object';
    depth += 1
  ) {
    const candidate = current as PaymentsDatabaseErrorLayer;
    if (predicate(candidate)) return true;
    if (!candidate.cause || candidate.cause === current) return false;
    current = candidate.cause;
  }
  return false;
}

function duplicateAuditRace(error: unknown): boolean {
  return someErrorLayer(error, (candidate) => {
    if (candidate.code !== 'ER_DUP_ENTRY' && candidate.errno !== 1062)
      return false;
    const detail = `${String(candidate.message ?? '')} ${String(candidate.sqlMessage ?? '')}`;
    return (
      detail.includes('payments_audits_request_unique') ||
      detail.includes('payments_transition_audits.request_id')
    );
  });
}

/** Cross-engine transient classifier. Constraint errors are never retried by default. */
export function isRetryablePaymentsTransactionError(
  error: unknown,
  options: PaymentsRetryOptions = {}
): boolean {
  return (
    someErrorLayer(
      error,
      (candidate) =>
        candidate.code === 'ER_LOCK_DEADLOCK' ||
        candidate.code === 'ER_LOCK_WAIT_TIMEOUT' ||
        candidate.code === 'ER_CHECKREAD' ||
        candidate.errno === 1213 ||
        candidate.errno === 1205 ||
        candidate.errno === 1020 ||
        candidate.sqlState === '40001' ||
        candidate.sqlstate === '40001'
    ) ||
    (options.allowKnownIdempotentRace === true && duplicateAuditRace(error))
  );
}

async function retry<T>(
  work: () => Promise<T>,
  options: PaymentsRetryOptions = {}
): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      last = error;
      if (
        !isRetryablePaymentsTransactionError(error, options) ||
        attempt + 1 === MAX_TRANSACTION_ATTEMPTS
      )
        throw error;
    }
  }
  throw last;
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && UUID_V4.test(value);
}
function requiredText(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    value.trim() === value &&
    ![...value].some((character) => {
      const code = character.charCodeAt(0);
      return code <= 31 || code === 127;
    })
  );
}
function ownerToken(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 120 &&
    /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(value)
  );
}
function date(value: unknown): Date | null {
  return value instanceof Date && Number.isFinite(value.getTime())
    ? value
    : null;
}
function databaseTimestamp(value: unknown): Date {
  if (value instanceof Date && Number.isFinite(value.getTime()))
    return new Date(value.getTime());
  if (typeof value === 'string') {
    const match =
      /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?$/u.exec(
        value
      );
    if (match) {
      const parsed = new Date(
        `${match[1]}T${match[2]}.${(match[3] ?? '').padEnd(3, '0').slice(0, 3)}Z`
      );
      if (Number.isFinite(parsed.getTime())) return parsed;
    }
  }
  throw new Error('Payments database returned an invalid UTC timestamp.');
}
async function databaseNow(tx: PaymentsTransaction): Promise<Date> {
  const result = await tx.execute(sql`SELECT UTC_TIMESTAMP(6) AS now`);
  const rows = (result as unknown as [Array<{ now: unknown }>, unknown])[0];
  return databaseTimestamp(rows?.[0]?.now);
}
function exactDate(
  left: Date | null | undefined,
  right: Date | null | undefined
): boolean {
  if (!left || !right) return left === right;
  return left.getTime() === right.getTime();
}
function safeMoney(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER
  );
}
function safePositiveMoney(value: unknown): value is number {
  return safeMoney(value) && value > 0;
}
function safeVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}
function actorFields(actor: PaymentsActor): {
  actorKind: 'system' | 'admin';
  actorReference: string;
} {
  if (actor.surface === 'system')
    return { actorKind: 'system', actorReference: actor.systemActorId };
  return { actorKind: 'admin', actorReference: actor.actorId };
}
function nextObligationState(
  amountMinor: number,
  settledMinor: number
): PaymentsObligationRecord['state'] | null {
  if (
    !safePositiveMoney(amountMinor) ||
    !safeMoney(settledMinor) ||
    settledMinor > amountMinor
  )
    return null;
  if (settledMinor === 0) return 'open';
  if (settledMinor === amountMinor) return 'settled';
  return 'partially-settled';
}
function obligation(
  row: typeof paymentsObligations.$inferSelect
): PaymentsObligationRecord | null {
  const dueAt = row.dueAt === null ? undefined : date(row.dueAt);
  const expiresAt = row.expiresAt === null ? undefined : date(row.expiresAt);
  if (
    !validId(row.id) ||
    !requiredText(row.ownerReference, 120) ||
    !safePositiveMoney(row.amountMinor) ||
    !safeMoney(row.settledMinor) ||
    !safeMoney(row.refundedMinor) ||
    row.settledMinor > row.amountMinor ||
    row.refundedMinor > row.settledMinor ||
    !/^[A-Z]{3}$/u.test(row.currency) ||
    !safeVersion(row.lockVersion) ||
    (row.kind !== 'deposit' &&
      row.kind !== 'balance' &&
      row.kind !== 'custom') ||
    (row.state !== 'open' &&
      row.state !== 'partially-settled' &&
      row.state !== 'settled' &&
      row.state !== 'cancelled' &&
      row.state !== 'expired') ||
    (row.dueAt !== null && !dueAt) ||
    (row.expiresAt !== null && !expiresAt) ||
    (dueAt && expiresAt && dueAt > expiresAt) ||
    (['open', 'partially-settled', 'settled'].includes(row.state) &&
      row.state !== nextObligationState(row.amountMinor, row.settledMinor))
  )
    return null;
  return Object.freeze({
    id: row.id,
    ownerReference: row.ownerReference,
    kind: row.kind,
    amountMinor: row.amountMinor,
    currency: row.currency,
    settledMinor: row.settledMinor,
    refundedMinor: row.refundedMinor,
    state: row.state,
    ...(dueAt ? { dueAt } : {}),
    ...(expiresAt ? { expiresAt } : {}),
    lockVersion: row.lockVersion
  });
}
function attempt(
  row: typeof paymentsCollectionAttempts.$inferSelect
): PaymentsCollectionAttemptRecord | null {
  if (
    !validId(row.id) ||
    !validId(row.obligationId) ||
    !requiredText(row.providerKey, 64) ||
    !requiredText(row.idempotencyKey, 128) ||
    !safePositiveMoney(row.amountMinor) ||
    !/^[A-Z]{3}$/u.test(row.currency) ||
    !safeVersion(row.lockVersion) ||
    (row.providerAttemptReference !== null &&
      !requiredText(row.providerAttemptReference, 191)) ||
    ![
      'created',
      'processing',
      'authorized',
      'settled',
      'failed',
      'cancelled'
    ].includes(row.state)
  )
    return null;
  return Object.freeze({
    id: row.id,
    obligationId: row.obligationId,
    providerKey: row.providerKey,
    idempotencyKey: row.idempotencyKey,
    amountMinor: row.amountMinor,
    currency: row.currency,
    state: row.state as PaymentsCollectionAttemptRecord['state'],
    ...(row.providerAttemptReference
      ? { providerAttemptReference: row.providerAttemptReference }
      : {}),
    lockVersion: row.lockVersion
  });
}
function event(
  row: typeof paymentsProviderEvents.$inferSelect
): PaymentsProviderEventRecord | null {
  const occurredAt = date(row.occurredAt),
    reconciledAt =
      row.reconciledAt === null ? undefined : date(row.reconciledAt);
  if (
    !validId(row.id) ||
    !requiredText(row.providerKey, 64) ||
    !requiredText(row.providerEventReference, 191) ||
    !requiredText(row.eventKind, 64) ||
    !SHA256.test(row.payloadHash) ||
    !occurredAt ||
    !safeVersion(row.lockVersion) ||
    (row.reconciliationFingerprint !== null &&
      !SHA256.test(row.reconciliationFingerprint)) ||
    !['received', 'reconciled', 'rejected'].includes(row.state) ||
    (row.reconciledAt !== null && !reconciledAt) ||
    (row.rejectionCode !== null &&
      ![
        'unknown-attempt',
        'provider-mismatch',
        'amount-mismatch',
        'currency-mismatch',
        'expired-domain-condition',
        'unsupported-event-kind'
      ].includes(row.rejectionCode))
  )
    return null;
  const validLifecycle =
    (row.state === 'received' && !reconciledAt && row.rejectionCode === null) ||
    (row.state === 'reconciled' &&
      reconciledAt &&
      row.rejectionCode === null) ||
    (row.state === 'rejected' && reconciledAt && row.rejectionCode !== null);
  if (!validLifecycle) return null;
  return Object.freeze({
    id: row.id,
    providerKey: row.providerKey,
    providerEventReference: row.providerEventReference,
    eventKind: row.eventKind,
    payloadHash: row.payloadHash,
    state: row.state as PaymentsProviderEventRecord['state'],
    occurredAt,
    ...(row.reconciliationFingerprint
      ? { reconciliationFingerprint: row.reconciliationFingerprint }
      : {}),
    ...(reconciledAt ? { reconciledAt } : {}),
    ...(row.rejectionCode
      ? {
          rejectionCode: row.rejectionCode as PaymentsProviderEventRejectionCode
        }
      : {}),
    lockVersion: row.lockVersion
  });
}
function settlement(
  row: typeof paymentsSettlements.$inferSelect
): PaymentsSettlementRecord | null {
  const settledAt = date(row.settledAt),
    reversedAt = row.reversedAt === null ? undefined : date(row.reversedAt);
  if (
    !validId(row.id) ||
    !validId(row.obligationId) ||
    !validId(row.attemptId) ||
    !validId(row.providerEventId) ||
    !requiredText(row.providerKey, 64) ||
    !requiredText(row.providerSettlementReference, 191) ||
    !safePositiveMoney(row.amountMinor) ||
    !/^[A-Z]{3}$/u.test(row.currency) ||
    (row.state !== 'settled' && row.state !== 'reversed') ||
    !settledAt ||
    (row.reversedAt !== null && !reversedAt) ||
    (row.state === 'settled' && reversedAt !== undefined) ||
    (row.state === 'reversed' && (!reversedAt || reversedAt < settledAt))
  )
    return null;
  return Object.freeze({
    id: row.id,
    obligationId: row.obligationId,
    attemptId: row.attemptId,
    providerEventId: row.providerEventId,
    providerKey: row.providerKey,
    amountMinor: row.amountMinor,
    currency: row.currency,
    state: row.state,
    providerSettlementReference: row.providerSettlementReference,
    settledAt: new Date(settledAt.getTime())
  });
}
function refund(
  row: typeof paymentsRefunds.$inferSelect
): PaymentsRefundRecord | null {
  if (
    !validId(row.id) ||
    !validId(row.settlementId) ||
    !requiredText(row.providerKey, 64) ||
    !safePositiveMoney(row.amountMinor) ||
    !/^[A-Z]{3}$/u.test(row.currency) ||
    !['requested', 'processing', 'succeeded', 'failed', 'cancelled'].includes(
      row.state
    ) ||
    (row.providerRefundReference !== null &&
      !requiredText(row.providerRefundReference, 191))
  )
    return null;
  return Object.freeze({
    id: row.id,
    settlementId: row.settlementId,
    providerKey: row.providerKey,
    amountMinor: row.amountMinor,
    currency: row.currency,
    state: row.state as PaymentsRefundRecord['state'],
    ...(row.providerRefundReference
      ? { providerRefundReference: row.providerRefundReference }
      : {})
  });
}
function dispute(
  row: typeof paymentsDisputes.$inferSelect
): PaymentsDisputeRecord | null {
  const openedAt = date(row.openedAt),
    resolvedAt = row.resolvedAt === null ? undefined : date(row.resolvedAt);
  if (
    !validId(row.id) ||
    !validId(row.settlementId) ||
    !requiredText(row.providerKey, 64) ||
    !requiredText(row.providerDisputeReference, 191) ||
    !safePositiveMoney(row.amountMinor) ||
    !/^[A-Z]{3}$/u.test(row.currency) ||
    !openedAt ||
    !safeVersion(row.lockVersion) ||
    !['open', 'won', 'lost', 'withdrawn'].includes(row.state) ||
    (row.resolvedAt !== null && !resolvedAt) ||
    (row.state === 'open' && resolvedAt) ||
    (row.state !== 'open' && (!resolvedAt || resolvedAt < openedAt))
  )
    return null;
  return Object.freeze({
    id: row.id,
    settlementId: row.settlementId,
    providerKey: row.providerKey,
    providerDisputeReference: row.providerDisputeReference,
    amountMinor: row.amountMinor,
    currency: row.currency,
    state: row.state as PaymentsDisputeRecord['state']
  });
}
function settlementGraphMatches(
  row: typeof paymentsSettlements.$inferSelect,
  expected: {
    readonly obligationId: string;
    readonly attemptId: string;
    readonly providerEventId: string;
    readonly providerKey: string;
    readonly providerSettlementReference: string;
    readonly amountMinor: number;
    readonly currency: string;
    readonly state?: 'settled' | 'reversed';
  }
): boolean {
  const value = settlement(row);
  return (
    value !== null &&
    row.obligationId === expected.obligationId &&
    row.attemptId === expected.attemptId &&
    row.providerEventId === expected.providerEventId &&
    value.providerKey === expected.providerKey &&
    value.providerSettlementReference ===
      expected.providerSettlementReference &&
    value.amountMinor === expected.amountMinor &&
    value.currency === expected.currency &&
    (expected.state === undefined || value.state === expected.state)
  );
}

function auditMatches(
  row: typeof paymentsTransitionAudits.$inferSelect,
  audit: PaymentsTransitionAudit,
  entityType: string,
  entityId?: string
): boolean {
  const actor = actorFields(audit.actor);
  return (
    row.action === audit.action &&
    row.requestHash === audit.requestHash &&
    row.correlationId === audit.correlationId &&
    row.actorKind === actor.actorKind &&
    row.actorReference === actor.actorReference &&
    row.entityType === entityType &&
    (entityId === undefined || row.entityId === entityId) &&
    row.nextState === audit.nextState
  );
}
function validateAudit(
  audit: PaymentsTransitionAudit,
  entityType: string
): boolean {
  const actor = actorFields(audit.actor);
  return (
    audit.entityType === entityType &&
    requiredText(audit.action, 96) &&
    requiredText(entityType, 48) &&
    validId(audit.entityId) &&
    requiredText(audit.requestId, 128) &&
    SHA256.test(audit.requestHash) &&
    requiredText(audit.correlationId, 128) &&
    requiredText(actor.actorReference, 120) &&
    requiredText(audit.nextState, 24) &&
    date(audit.at) !== null
  );
}
function auditInsert(
  idFactory: PaymentsIdFactory,
  audit: PaymentsTransitionAudit,
  previousState: string | undefined
) {
  const actor = actorFields(audit.actor),
    id = idFactory.next();
  if (!validId(id))
    throw new Error('Payments id factory returned an invalid UUID v4.');
  return {
    id,
    requestId: audit.requestId,
    requestHash: audit.requestHash,
    action: audit.action,
    entityType: audit.entityType,
    entityId: audit.entityId,
    previousState: previousState ?? null,
    nextState: audit.nextState,
    correlationId: audit.correlationId,
    actorKind: actor.actorKind,
    actorReference: actor.actorReference,
    occurredAt: audit.at
  };
}

export interface PaymentsRepositoryOptions {
  readonly database: PaymentsDatabase;
  readonly idFactory?: PaymentsIdFactory;
}

/**
 * Provider-neutral, transaction-backed payment ledger. A refund request is not
 * reflected in obligation.refundedMinor: only successful completion does so.
 */
export function createPaymentsRepository(
  options: PaymentsRepositoryOptions
): PaymentsRepository {
  const database = options.database;
  const ids: PaymentsIdFactory = options.idFactory ?? {
    next: () => randomUUID()
  };
  const commandRetry = { allowKnownIdempotentRace: true } as const;
  const lockedAudit = async (tx: PaymentsTransaction, requestId: string) =>
    (
      await tx
        .select()
        .from(paymentsTransitionAudits)
        .where(eq(paymentsTransitionAudits.requestId, requestId))
        .limit(1)
        .for('update')
    )[0];
  const lockedRefundSuspensions = async (
    tx: PaymentsTransaction,
    refundId: string
  ) =>
    tx
      .select()
      .from(paymentsTransitionAudits)
      .where(
        and(
          eq(paymentsTransitionAudits.entityType, 'payments_refund'),
          eq(paymentsTransitionAudits.entityId, refundId),
          eq(paymentsTransitionAudits.action, PAYMENTS_REFUND_SUSPENSION_ACTION)
        )
      )
      .limit(2)
      .for('update');
  const lockedRefundCompletions = async (
    tx: PaymentsTransaction,
    refundId: string
  ) =>
    tx
      .select()
      .from(paymentsTransitionAudits)
      .where(
        and(
          eq(paymentsTransitionAudits.entityType, 'payments_refund'),
          eq(paymentsTransitionAudits.entityId, refundId),
          eq(paymentsTransitionAudits.action, PAYMENTS_REFUND_COMPLETION_ACTION)
        )
      )
      .limit(2)
      .for('update');
  const lockedObligation = async (tx: PaymentsTransaction, id: string) =>
    (
      await tx
        .select()
        .from(paymentsObligations)
        .where(eq(paymentsObligations.id, id))
        .limit(1)
        .for('update')
    )[0];
  const lockedAttempt = async (tx: PaymentsTransaction, id: string) =>
    (
      await tx
        .select()
        .from(paymentsCollectionAttempts)
        .where(eq(paymentsCollectionAttempts.id, id))
        .limit(1)
        .for('update')
    )[0];
  const lockedEvent = async (tx: PaymentsTransaction, id: string) =>
    (
      await tx
        .select()
        .from(paymentsProviderEvents)
        .where(eq(paymentsProviderEvents.id, id))
        .limit(1)
        .for('update')
    )[0];
  const lockedSettlement = async (tx: PaymentsTransaction, id: string) =>
    (
      await tx
        .select()
        .from(paymentsSettlements)
        .where(eq(paymentsSettlements.id, id))
        .limit(1)
        .for('update')
    )[0];
  const lockedRefunds = async (tx: PaymentsTransaction, settlementId: string) =>
    tx
      .select()
      .from(paymentsRefunds)
      .where(eq(paymentsRefunds.settlementId, settlementId))
      .orderBy(asc(paymentsRefunds.id))
      .for('update');
  const lockedObligationAttempts = async (
    tx: PaymentsTransaction,
    obligationId: string
  ) =>
    tx
      .select()
      .from(paymentsCollectionAttempts)
      .where(eq(paymentsCollectionAttempts.obligationId, obligationId))
      .orderBy(asc(paymentsCollectionAttempts.id))
      .for('update');
  const lockedDisputeByProviderReference = async (
    tx: PaymentsTransaction,
    providerKey: string,
    reference: string
  ) =>
    (
      await tx
        .select()
        .from(paymentsDisputes)
        .where(
          and(
            eq(paymentsDisputes.providerKey, providerKey),
            eq(paymentsDisputes.providerDisputeReference, reference)
          )
        )
        .limit(1)
        .for('update')
    )[0];
  const replayAudit = async (
    tx: PaymentsTransaction,
    audit: PaymentsTransitionAudit,
    entityType: string,
    entityId?: string
  ) => {
    const prior = await lockedAudit(tx, audit.requestId);
    if (!prior) return { prior: undefined as undefined, changed: false };
    return {
      prior,
      changed: !auditMatches(prior, audit, entityType, entityId)
    };
  };
  const writeAudit = async (
    tx: PaymentsTransaction,
    audit: PaymentsTransitionAudit,
    previousState?: string
  ) => {
    const row = auditInsert(ids, audit, previousState);
    await tx.insert(paymentsTransitionAudits).values(row);
    if (audit.actor.surface === 'mcp') {
      // The transition audit table has no payload column and its actor kind
      // only allows admin or system, so MCP provenance is recorded in a
      // core audit event in the same transaction instead.
      const coreId = ids.next();
      if (!validId(coreId))
        throw new Error('Payments id factory returned an invalid UUID v4.');
      await tx.insert(auditEvents).values({
        id: coreId,
        actorId: audit.actor.actorId,
        action: audit.action,
        entityType: audit.entityType,
        entityId: audit.entityId,
        payload: {
          surface: 'mcp',
          ...(audit.actor.credentialId
            ? { credentialId: audit.actor.credentialId }
            : {}),
          ...(audit.actor.operatorAttested ? { operatorAttested: true } : {}),
          transitionAuditId: row.id
        },
        ipAddress: null,
        createdAt: audit.at
      });
    }
  };

  return {
    async cancelObligation(
      input,
      audit
    ): Promise<PaymentsCancelObligationResult> {
      if (
        !validateAudit(audit, 'payments_obligation') ||
        audit.action !== 'payments.obligation.cancel' ||
        audit.entityId !== input.obligationId ||
        audit.nextState !== 'cancelled' ||
        !validId(input.obligationId) ||
        !ownerToken(input.ownerReference) ||
        !Number.isSafeInteger(input.lockVersion) ||
        input.lockVersion < 1 ||
        input.lockVersion > 2_147_483_646
      )
        return { kind: 'changed-evidence' };
      return retry(
        () =>
          database.transaction(async (tx) => {
            const replay = await replayAudit(
              tx,
              audit,
              'payments_obligation',
              input.obligationId
            );
            if (replay.prior) {
              if (
                replay.changed ||
                (replay.prior.previousState !== 'open' &&
                  replay.prior.previousState !== 'partially-settled')
              )
                return { kind: 'changed-evidence' } as const;
              const row = await lockedObligation(tx, input.obligationId),
                value = row && obligation(row);
              return value &&
                value.id === input.obligationId &&
                value.ownerReference === input.ownerReference &&
                value.state === 'cancelled' &&
                value.lockVersion >= input.lockVersion + 1
                ? ({ kind: 'replay', obligation: value } as const)
                : ({ kind: 'changed-evidence' } as const);
            }
            const row = await lockedObligation(tx, input.obligationId),
              value = row && obligation(row);
            if (!row) return { kind: 'not-found' } as const;
            if (!value) return { kind: 'changed-evidence' } as const;
            if (
              value.ownerReference !== input.ownerReference ||
              value.lockVersion !== input.lockVersion ||
              (value.state !== 'open' && value.state !== 'partially-settled')
            )
              return { kind: 'conflict' } as const;
            const attempts = await lockedObligationAttempts(
              tx,
              input.obligationId
            );
            for (const attemptRow of attempts) {
              const attemptValue = attempt(attemptRow);
              if (
                !attemptValue ||
                attemptValue.obligationId !== value.id ||
                attemptValue.currency !== value.currency
              )
                return { kind: 'changed-evidence' } as const;
              if (
                attemptValue.state !== 'settled' &&
                attemptValue.state !== 'failed' &&
                attemptValue.state !== 'cancelled'
              )
                return { kind: 'conflict' } as const;
            }
            const at = await databaseNow(tx);
            const createdAt = date(row.createdAt);
            const updatedAt = date(row.updatedAt);
            if (!createdAt || !updatedAt || updatedAt < createdAt)
              return { kind: 'changed-evidence' } as const;
            // Historical writes used the application clock. Never move a
            // future-dated obligation backwards or substitute it for DB time.
            if (at < updatedAt) return { kind: 'conflict' } as const;
            const updated = await tx
              .update(paymentsObligations)
              .set({
                state: 'cancelled',
                lockVersion: value.lockVersion + 1,
                updatedAt: at
              })
              .where(
                and(
                  eq(paymentsObligations.id, value.id),
                  eq(paymentsObligations.lockVersion, value.lockVersion)
                )
              );
            if (affectedRowCount(updated) !== 1)
              throw new PaymentsPersistenceInvariantError();
            const fresh = await lockedObligation(tx, value.id),
              result = fresh && obligation(fresh);
            if (
              !result ||
              result.id !== value.id ||
              result.ownerReference !== value.ownerReference ||
              result.kind !== value.kind ||
              result.amountMinor !== value.amountMinor ||
              result.currency !== value.currency ||
              result.settledMinor !== value.settledMinor ||
              result.refundedMinor !== value.refundedMinor ||
              !exactDate(result.dueAt, value.dueAt) ||
              !exactDate(result.expiresAt, value.expiresAt) ||
              result.state !== 'cancelled' ||
              result.lockVersion !== value.lockVersion + 1
            )
              throw new PaymentsPersistenceInvariantError();
            await writeAudit(tx, { ...audit, at }, value.state);
            return { kind: 'applied', obligation: result } as const;
          }),
        commandRetry
      );
    },
    async createObligation(input, audit): Promise<PaymentsObligationResult> {
      if (!validateAudit(audit, 'payments_obligation'))
        return { kind: 'changed-evidence' };
      return retry(
        () =>
          database.transaction(async (tx) => {
            const replay = await replayAudit(tx, audit, 'payments_obligation');
            if (replay.prior) {
              if (replay.changed) return { kind: 'changed-evidence' } as const;
              const row = await lockedObligation(tx, replay.prior.entityId),
                value = row && obligation(row);
              return value &&
                value.ownerReference === input.ownerReference &&
                value.kind === input.kind &&
                value.amountMinor === input.amountMinor &&
                value.currency === input.currency &&
                exactDate(value.dueAt, input.dueAt) &&
                exactDate(value.expiresAt, input.expiresAt)
                ? ({ kind: 'replay', obligation: value } as const)
                : ({ kind: 'changed-evidence' } as const);
            }
            if (input.provisioningDeadlineAt !== undefined) {
              const current = await databaseNow(tx);
              if (input.provisioningDeadlineAt.getTime() <= current.getTime())
                return { kind: 'expired' } as const;
            }
            if (
              audit.entityId !== input.id ||
              (await lockedObligation(tx, input.id))
            )
              return { kind: 'changed-evidence' } as const;
            await tx.insert(paymentsObligations).values({
              id: input.id,
              ownerReference: input.ownerReference,
              kind: input.kind,
              amountMinor: input.amountMinor,
              currency: input.currency,
              settledMinor: 0,
              refundedMinor: 0,
              state: 'open',
              dueAt: input.dueAt ?? null,
              expiresAt: input.expiresAt ?? null,
              lockVersion: 1,
              createdAt: audit.at,
              updatedAt: audit.at
            });
            await writeAudit(tx, audit);
            const inserted = await lockedObligation(tx, input.id),
              value = inserted && obligation(inserted);
            if (!value) throw new PaymentsPersistenceInvariantError();
            return { kind: 'applied', obligation: value } as const;
          }),
        commandRetry
      );
    },
    async recoverProvisionedObligation(input, audit) {
      if (!validateAudit(audit, 'payments_obligation'))
        return { kind: 'changed-evidence' } as const;
      return retry(
        () =>
          database.transaction(async (tx) => {
            const replay = await replayAudit(tx, audit, 'payments_obligation');
            if (!replay.prior) return { kind: 'not-provisioned' } as const;
            if (replay.changed) return { kind: 'changed-evidence' } as const;
            const row = await lockedObligation(tx, replay.prior.entityId),
              value = row && obligation(row);
            return value &&
              value.ownerReference === input.ownerReference &&
              value.kind === input.kind &&
              value.amountMinor === input.amountMinor &&
              value.currency === input.currency &&
              exactDate(value.dueAt, input.dueAt) &&
              exactDate(value.expiresAt, input.expiresAt)
              ? ({ kind: 'replay', obligation: value } as const)
              : ({ kind: 'changed-evidence' } as const);
          }),
        commandRetry
      );
    },
    async findObligation(id) {
      const rows = await database
        .select()
        .from(paymentsObligations)
        .where(eq(paymentsObligations.id, id))
        .limit(1);
      return rows[0] ? obligation(rows[0]) : null;
    },
    async beginCollection(
      input,
      audit
    ): Promise<PaymentsCollectionAttemptResult> {
      if (!validateAudit(audit, 'payments_collection_attempt'))
        return { kind: 'changed-evidence' };
      return retry(
        () =>
          database.transaction(async (tx) => {
            const obligationRow = await lockedObligation(
              tx,
              input.obligationId
            );
            if (!obligationRow) return { kind: 'not-found' } as const;
            if (await hasPaymentsCollectionStop(tx, input.obligationId))
              return { kind: 'conflict' } as const;
            const replay = await replayAudit(
              tx,
              audit,
              'payments_collection_attempt'
            );
            if (replay.prior) {
              if (replay.changed) return { kind: 'changed-evidence' } as const;
              // Reconciliation locks attempt before obligation. Keep this
              // replay read nonlocking while the root remains locked.
              const row = (
                await tx
                  .select()
                  .from(paymentsCollectionAttempts)
                  .where(
                    eq(paymentsCollectionAttempts.id, replay.prior.entityId)
                  )
                  .limit(1)
              )[0];
              const value = row && attempt(row);
              return value &&
                value.obligationId === input.obligationId &&
                value.providerKey === input.providerKey &&
                value.idempotencyKey === input.idempotencyKey &&
                value.amountMinor === input.amountMinor &&
                value.currency === input.currency
                ? ({ kind: 'replay', attempt: value } as const)
                : ({ kind: 'changed-evidence' } as const);
            }
            const parent = obligation(obligationRow);
            if (!parent) return { kind: 'not-found' } as const;
            if (
              parent.expiresAt !== undefined &&
              parent.expiresAt.getTime() <= (await databaseNow(tx)).getTime()
            )
              return { kind: 'conflict' } as const;
            if (
              (parent.state !== 'open' &&
                parent.state !== 'partially-settled') ||
              parent.currency !== input.currency
            )
              return parent.currency !== input.currency
                ? ({ kind: 'currency-mismatch' } as const)
                : ({ kind: 'conflict' } as const);
            // Refunded money is historical settlement evidence, not restored capacity until a separate adjustment command exists.
            if (input.amountMinor > parent.amountMinor - parent.settledMinor)
              return { kind: 'overpayment' } as const;
            const existing = await tx
              .select()
              .from(paymentsCollectionAttempts)
              .where(
                and(
                  eq(paymentsCollectionAttempts.providerKey, input.providerKey),
                  eq(
                    paymentsCollectionAttempts.idempotencyKey,
                    input.idempotencyKey
                  )
                )
              )
              .limit(1)
              .for('update');
            if (existing[0]) return { kind: 'conflict' } as const;
            // The obligation lock serializes begins. Keep this scan nonlocking
            // because reconciliation locks an attempt before its obligation.
            const activeAttempts = await tx
              .select({ id: paymentsCollectionAttempts.id })
              .from(paymentsCollectionAttempts)
              .where(
                and(
                  eq(
                    paymentsCollectionAttempts.obligationId,
                    input.obligationId
                  ),
                  inArray(
                    paymentsCollectionAttempts.state,
                    ACTIVE_COLLECTION_ATTEMPT_STATES
                  )
                )
              )
              .limit(1);
            if (activeAttempts[0]) return { kind: 'conflict' } as const;
            if (
              audit.entityId !== input.id ||
              (await lockedAttempt(tx, input.id))
            )
              return { kind: 'conflict' } as const;
            await tx.insert(paymentsCollectionAttempts).values({
              ...input,
              state: 'created',
              providerAttemptReference: null,
              lockVersion: 1,
              createdAt: audit.at,
              updatedAt: audit.at
            });
            await writeAudit(tx, audit);
            const row = await lockedAttempt(tx, input.id),
              value = row && attempt(row);
            if (!value) throw new PaymentsPersistenceInvariantError();
            return { kind: 'applied', attempt: value } as const;
          }),
        commandRetry
      );
    },
    async authorizeCollectionDispatch(input): Promise<boolean> {
      if (
        !validId(input.attemptId) ||
        !validId(input.obligationId) ||
        !requiredText(input.providerKey, 64) ||
        !requiredText(input.idempotencyKey, 128)
      )
        return false;
      return await retry(() =>
        database.transaction(async (tx) => {
          const row = await lockedObligation(tx, input.obligationId);
          if (!row) return false;
          if (await hasPaymentsCollectionStop(tx, input.obligationId))
            return false;
          const parent = obligation(row);
          const current = await databaseNow(tx);
          if (
            !parent ||
            (parent.state !== 'open' && parent.state !== 'partially-settled') ||
            (parent.expiresAt !== undefined &&
              parent.expiresAt.getTime() <= current.getTime())
          )
            return false;
          const attemptRows = await tx
            .select()
            .from(paymentsCollectionAttempts)
            .where(eq(paymentsCollectionAttempts.id, input.attemptId))
            .limit(1);
          const value = attemptRows[0] && attempt(attemptRows[0]);
          if (
            !value ||
            value.obligationId !== input.obligationId ||
            value.providerKey !== input.providerKey ||
            value.idempotencyKey !== input.idempotencyKey ||
            value.currency !== parent.currency ||
            !ACTIVE_COLLECTION_ATTEMPT_STATES.some(
              (state) => state === value.state
            ) ||
            value.amountMinor > parent.amountMinor - parent.settledMinor
          )
            return false;
          // The root lock fences new begins; a nonlocking sibling scan avoids
          // reversing the attempt-before-obligation transition lock order.
          const activeAttempts = await tx
            .select({ id: paymentsCollectionAttempts.id })
            .from(paymentsCollectionAttempts)
            .where(
              and(
                eq(paymentsCollectionAttempts.obligationId, input.obligationId),
                inArray(
                  paymentsCollectionAttempts.state,
                  ACTIVE_COLLECTION_ATTEMPT_STATES
                )
              )
            )
            .limit(2);
          return (
            activeAttempts.length === 1 && activeAttempts[0]?.id === value.id
          );
        })
      );
    },
    async attachProviderAttemptReference(
      input,
      audit
    ): Promise<PaymentsAttachProviderAttemptReferenceResult> {
      if (
        !validateAudit(audit, 'payments_collection_attempt') ||
        audit.entityId !== input.attemptId
      )
        return { kind: 'changed-evidence' };
      return retry(
        () =>
          database.transaction(async (tx) => {
            const replay = await replayAudit(
              tx,
              audit,
              'payments_collection_attempt',
              input.attemptId
            );
            if (replay.prior) {
              if (replay.changed) return { kind: 'changed-evidence' } as const;
              const row = await lockedAttempt(tx, input.attemptId),
                value = row && attempt(row);
              return value &&
                value.providerKey === input.providerKey &&
                value.providerAttemptReference ===
                  input.providerAttemptReference &&
                value.state !== 'created'
                ? ({ kind: 'replay', attempt: value } as const)
                : ({ kind: 'changed-evidence' } as const);
            }
            const row = await lockedAttempt(tx, input.attemptId),
              value = row && attempt(row);
            if (!value) return { kind: 'not-found' } as const;
            if (value.providerKey !== input.providerKey)
              return { kind: 'provider-mismatch' } as const;
            if (
              value.state !== 'created' ||
              value.providerAttemptReference !== undefined
            )
              return { kind: 'conflict' } as const;
            const existing = await tx
              .select({ id: paymentsCollectionAttempts.id })
              .from(paymentsCollectionAttempts)
              .where(
                and(
                  eq(paymentsCollectionAttempts.providerKey, input.providerKey),
                  eq(
                    paymentsCollectionAttempts.providerAttemptReference,
                    input.providerAttemptReference
                  )
                )
              )
              .limit(1)
              .for('update');
            if (existing[0]) return { kind: 'conflict' } as const;
            const updated = await tx
              .update(paymentsCollectionAttempts)
              .set({
                state: 'processing',
                providerAttemptReference: input.providerAttemptReference,
                lockVersion: value.lockVersion + 1,
                updatedAt: input.now
              })
              .where(
                and(
                  eq(paymentsCollectionAttempts.id, value.id),
                  eq(paymentsCollectionAttempts.lockVersion, value.lockVersion)
                )
              );
            if (affectedRowCount(updated) !== 1)
              return { kind: 'conflict' } as const;
            await writeAudit(tx, audit, value.state);
            const fresh = await lockedAttempt(tx, value.id),
              result = fresh && attempt(fresh);
            if (!result) throw new PaymentsPersistenceInvariantError();
            return { kind: 'applied', attempt: result } as const;
          }),
        commandRetry
      );
    },
    async findCollectionAttemptByProviderReference(
      providerKey,
      providerAttemptReference
    ) {
      const rows = await database
        .select()
        .from(paymentsCollectionAttempts)
        .where(
          and(
            eq(paymentsCollectionAttempts.providerKey, providerKey),
            eq(
              paymentsCollectionAttempts.providerAttemptReference,
              providerAttemptReference
            )
          )
        )
        .limit(1);
      return rows[0] ? attempt(rows[0]) : null;
    },
    async findCollectionAttemptProviderEvidence(
      providerKey,
      providerAttemptReference
    ): Promise<PaymentsCollectionAttemptProviderEvidence | null> {
      if (
        !requiredText(providerKey, 64) ||
        !requiredText(providerAttemptReference, 191)
      )
        return null;
      const attempts = await database
        .select()
        .from(paymentsCollectionAttempts)
        .where(
          and(
            eq(paymentsCollectionAttempts.providerKey, providerKey),
            eq(
              paymentsCollectionAttempts.providerAttemptReference,
              providerAttemptReference
            )
          )
        )
        .limit(2);
      if (attempts.length !== 1) return null;
      const value = attempt(attempts[0]);
      if (
        !value ||
        value.providerKey !== providerKey ||
        value.providerAttemptReference !== providerAttemptReference
      )
        return null;
      const audits = await database
        .select()
        .from(paymentsTransitionAudits)
        .where(
          and(
            eq(
              paymentsTransitionAudits.entityType,
              'payments_collection_attempt'
            ),
            eq(paymentsTransitionAudits.entityId, value.id),
            eq(
              paymentsTransitionAudits.action,
              'payments.collection-attempt.begin'
            ),
            isNull(paymentsTransitionAudits.previousState),
            eq(paymentsTransitionAudits.nextState, 'created')
          )
        )
        .limit(2);
      if (audits.length !== 1) return null;
      const audit = audits[0];
      if (
        audit.entityType !== 'payments_collection_attempt' ||
        audit.entityId !== value.id ||
        audit.action !== 'payments.collection-attempt.begin' ||
        audit.previousState !== null ||
        audit.nextState !== 'created' ||
        !requiredText(audit.correlationId, 128)
      )
        return null;
      return Object.freeze({
        attempt: value,
        correlationId: audit.correlationId
      });
    },
    async findCollectionAttemptByIdempotency(providerKey, idempotencyKey) {
      if (!requiredText(providerKey, 64) || !requiredText(idempotencyKey, 128))
        return null;
      const rows = await database
        .select()
        .from(paymentsCollectionAttempts)
        .where(
          and(
            eq(paymentsCollectionAttempts.providerKey, providerKey),
            eq(paymentsCollectionAttempts.idempotencyKey, idempotencyKey)
          )
        )
        .limit(1);
      const value = rows[0] ? attempt(rows[0]) : null;
      return value &&
        value.providerKey === providerKey &&
        value.idempotencyKey === idempotencyKey
        ? value
        : null;
    },
    async recordProviderEvent(
      input,
      audit
    ): Promise<PaymentsProviderEventResult> {
      if (!validateAudit(audit, 'payments_provider_event'))
        return { kind: 'changed-evidence' };
      return retry(
        () =>
          database.transaction(async (tx) => {
            const replay = await replayAudit(
              tx,
              audit,
              'payments_provider_event'
            );
            if (replay.prior) {
              if (replay.changed) return { kind: 'changed-evidence' } as const;
              const row = await lockedEvent(tx, replay.prior.entityId),
                value = row && event(row);
              return value &&
                value.providerKey === input.providerKey &&
                value.providerEventReference === input.providerEventReference &&
                value.eventKind === input.eventKind &&
                value.payloadHash === input.payloadHash &&
                exactDate(value.occurredAt, input.occurredAt) &&
                value.reconciliationFingerprint ===
                  input.reconciliationFingerprint
                ? ({ kind: 'replay', event: value } as const)
                : ({ kind: 'changed-evidence' } as const);
            }
            const sameProviderEvent = await tx
              .select()
              .from(paymentsProviderEvents)
              .where(
                and(
                  eq(paymentsProviderEvents.providerKey, input.providerKey),
                  eq(
                    paymentsProviderEvents.providerEventReference,
                    input.providerEventReference
                  )
                )
              )
              .limit(1)
              .for('update');
            if (
              audit.entityId !== input.id ||
              sameProviderEvent[0] ||
              (await lockedEvent(tx, input.id))
            )
              return { kind: 'changed-evidence' } as const;
            await tx.insert(paymentsProviderEvents).values({
              ...input,
              state: 'received',
              reconciledAt: null,
              rejectionCode: null,
              lockVersion: 1,
              receivedAt: audit.at,
              updatedAt: audit.at
            });
            await writeAudit(tx, audit);
            const row = await lockedEvent(tx, input.id),
              value = row && event(row);
            if (!value) throw new PaymentsPersistenceInvariantError();
            return { kind: 'applied', event: value } as const;
          }),
        commandRetry
      );
    },
    async rejectProviderEvent(
      input,
      audit
    ): Promise<PaymentsRejectProviderEventResult> {
      if (
        !validateAudit(audit, 'payments_provider_event') ||
        audit.entityId !== input.providerEventId
      )
        return { kind: 'changed-evidence' };
      return retry(
        () =>
          database.transaction(async (tx) => {
            const replay = await replayAudit(
              tx,
              audit,
              'payments_provider_event',
              input.providerEventId
            );
            if (replay.prior) {
              if (replay.changed) return { kind: 'changed-evidence' } as const;
              const row = await lockedEvent(tx, input.providerEventId),
                value = row && event(row);
              return value &&
                value.state === 'rejected' &&
                value.rejectionCode === input.rejectionCode &&
                value.reconciledAt
                ? ({ kind: 'replay', event: value } as const)
                : ({ kind: 'changed-evidence' } as const);
            }
            const row = await lockedEvent(tx, input.providerEventId),
              value = row && event(row);
            if (!value) return { kind: 'not-found' } as const;
            if (value.state !== 'received')
              return { kind: 'conflict' } as const;
            const updated = await tx
              .update(paymentsProviderEvents)
              .set({
                state: 'rejected',
                reconciledAt: input.now,
                rejectionCode: input.rejectionCode,
                lockVersion: value.lockVersion + 1,
                updatedAt: input.now
              })
              .where(
                and(
                  eq(paymentsProviderEvents.id, value.id),
                  eq(paymentsProviderEvents.lockVersion, value.lockVersion)
                )
              );
            if (affectedRowCount(updated) !== 1)
              return { kind: 'conflict' } as const;
            await writeAudit(tx, audit, value.state);
            const fresh = await lockedEvent(tx, value.id),
              result = fresh && event(fresh);
            if (!result) throw new PaymentsPersistenceInvariantError();
            return { kind: 'applied', event: result } as const;
          }),
        commandRetry
      );
    },
    async reconcileCollection(
      input,
      audit
    ): Promise<PaymentsReconciliationResult> {
      if (
        !validateAudit(audit, 'payments_collection_attempt') ||
        audit.entityId !== input.attemptId
      )
        return { kind: 'changed-evidence' };
      return retry(
        () =>
          database.transaction(async (tx) => {
            const replay = await replayAudit(
              tx,
              audit,
              'payments_collection_attempt',
              input.attemptId
            );
            if (replay.prior) {
              if (replay.changed) return { kind: 'changed-evidence' } as const;
              const attemptRow = await lockedAttempt(tx, input.attemptId),
                attemptValue = attemptRow && attempt(attemptRow);
              const obligationRow =
                  attemptValue &&
                  (await lockedObligation(tx, attemptValue.obligationId)),
                obligationValue = obligationRow && obligation(obligationRow);
              const eventRow = await lockedEvent(tx, input.providerEventId),
                eventValue = eventRow && event(eventRow);
              if (
                !attemptValue ||
                !obligationValue ||
                !eventValue ||
                attemptValue.obligationId !== obligationValue.id ||
                attemptValue.providerKey !== eventValue.providerKey ||
                attemptValue.currency !== input.currency ||
                obligationValue.currency !== input.currency ||
                attemptValue.amountMinor !== input.amountMinor ||
                !attemptValue.providerAttemptReference ||
                eventValue.state !== 'reconciled' ||
                !eventValue.reconciledAt ||
                attemptValue.state !== input.outcome ||
                eventValue.reconciliationFingerprint !==
                  createPaymentsReconciliationFingerprint({
                    providerKey: attemptValue.providerKey,
                    providerAttemptReference:
                      attemptValue.providerAttemptReference,
                    outcome: input.outcome,
                    amountMinor: input.amountMinor,
                    currency: input.currency
                  })
              )
                return { kind: 'changed-evidence' } as const;
              if (input.outcome === 'failed') {
                const settlements = await tx
                  .select({ id: paymentsSettlements.id })
                  .from(paymentsSettlements)
                  .where(eq(paymentsSettlements.attemptId, input.attemptId))
                  .limit(1)
                  .for('update');
                return settlements[0]
                  ? ({ kind: 'changed-evidence' } as const)
                  : ({
                      kind: 'replay',
                      outcome: 'failed',
                      attempt: attemptValue,
                      event: eventValue
                    } as const);
              }
              if (!input.providerSettlementReference)
                return { kind: 'changed-evidence' } as const;
              const settlementRows = await tx
                .select()
                .from(paymentsSettlements)
                .where(eq(paymentsSettlements.attemptId, input.attemptId))
                .limit(2)
                .for('update');
              const settlementRow = settlementRows[0],
                settlementValue = settlementRow && settlement(settlementRow);
              return settlementRows.length === 1 &&
                settlementRow &&
                settlementValue &&
                settlementGraphMatches(settlementRow, {
                  obligationId: obligationValue.id,
                  attemptId: input.attemptId,
                  providerEventId: input.providerEventId,
                  providerKey: attemptValue.providerKey,
                  providerSettlementReference:
                    input.providerSettlementReference,
                  amountMinor: input.amountMinor,
                  currency: input.currency,
                  state: settlementValue.state
                })
                ? ({
                    kind: 'replay',
                    outcome: 'settled',
                    attempt: attemptValue,
                    event: eventValue,
                    settlement: settlementValue
                  } as const)
                : ({ kind: 'changed-evidence' } as const);
            }
            // Fixed order after receipt: attempt -> obligation -> provider event.
            const attemptRow = await lockedAttempt(tx, input.attemptId),
              attemptValue = attemptRow && attempt(attemptRow);
            if (!attemptValue) return { kind: 'not-found' } as const;
            const obligationRow = await lockedObligation(
                tx,
                attemptValue.obligationId
              ),
              obligationValue = obligationRow && obligation(obligationRow);
            const eventRow = await lockedEvent(tx, input.providerEventId),
              eventValue = eventRow && event(eventRow);
            if (!obligationValue || !eventValue)
              return { kind: 'not-found' } as const;
            if (
              attemptValue.obligationId !== obligationValue.id ||
              attemptValue.providerKey !== eventValue.providerKey
            )
              return { kind: 'provider-mismatch' } as const;
            if (
              attemptValue.currency !== input.currency ||
              obligationValue.currency !== input.currency
            )
              return { kind: 'currency-mismatch' } as const;
            if (attemptValue.amountMinor !== input.amountMinor)
              return { kind: 'amount-mismatch' } as const;
            if (
              input.outcome === 'settled' &&
              obligationValue.state !== 'open' &&
              obligationValue.state !== 'partially-settled'
            )
              return { kind: 'conflict' } as const;
            if (
              attemptValue.state !== 'processing' &&
              attemptValue.state !== 'authorized'
            )
              return { kind: 'conflict' } as const;
            if (
              !attemptValue.providerAttemptReference ||
              eventValue.state !== 'received'
            )
              return { kind: 'conflict' } as const;
            if (
              !eventValue.reconciliationFingerprint ||
              eventValue.reconciliationFingerprint !==
                createPaymentsReconciliationFingerprint({
                  providerKey: attemptValue.providerKey,
                  providerAttemptReference:
                    attemptValue.providerAttemptReference,
                  outcome: input.outcome,
                  amountMinor: input.amountMinor,
                  currency: input.currency
                })
            )
              return { kind: 'conflict' } as const;
            if (
              input.outcome === 'settled' &&
              input.amountMinor >
                obligationValue.amountMinor - obligationValue.settledMinor
            )
              return { kind: 'overpayment' } as const;
            if (
              input.outcome === 'settled' &&
              (!input.settlementId || !input.providerSettlementReference)
            ) {
              return { kind: 'changed-evidence' } as const;
            }
            const settlementId = input.settlementId!;
            const providerSettlementReference =
              input.providerSettlementReference!;
            const duplicateSettlement = await tx
              .select({ id: paymentsSettlements.id })
              .from(paymentsSettlements)
              .where(inArray(paymentsSettlements.attemptId, [input.attemptId]))
              .limit(1)
              .for('update');
            const duplicateEventSettlement = await tx
              .select({ id: paymentsSettlements.id })
              .from(paymentsSettlements)
              .where(
                eq(paymentsSettlements.providerEventId, input.providerEventId)
              )
              .limit(1)
              .for('update');
            const duplicateProviderSettlement =
              input.outcome === 'settled'
                ? await tx
                    .select({ id: paymentsSettlements.id })
                    .from(paymentsSettlements)
                    .where(
                      and(
                        eq(
                          paymentsSettlements.providerKey,
                          attemptValue.providerKey
                        ),
                        eq(
                          paymentsSettlements.providerSettlementReference,
                          providerSettlementReference
                        )
                      )
                    )
                    .limit(1)
                    .for('update')
                : [];
            if (
              duplicateSettlement[0] ||
              duplicateEventSettlement[0] ||
              duplicateProviderSettlement[0]
            )
              return { kind: 'conflict' } as const;
            const settledMinor =
              obligationValue.settledMinor + input.amountMinor;
            const state =
              input.outcome === 'settled'
                ? nextObligationState(obligationValue.amountMinor, settledMinor)
                : null;
            if (input.outcome === 'settled' && !state)
              return { kind: 'overpayment' } as const;
            const terminal = input.outcome === 'settled' ? 'settled' : 'failed';
            const attemptUpdate = await tx
              .update(paymentsCollectionAttempts)
              .set({
                state: terminal,
                lockVersion: attemptValue.lockVersion + 1,
                updatedAt: input.now
              })
              .where(
                and(
                  eq(paymentsCollectionAttempts.id, attemptValue.id),
                  eq(
                    paymentsCollectionAttempts.lockVersion,
                    attemptValue.lockVersion
                  )
                )
              );
            const eventUpdate = await tx
              .update(paymentsProviderEvents)
              .set({
                state: 'reconciled',
                reconciledAt: input.now,
                rejectionCode: null,
                lockVersion: eventValue.lockVersion + 1,
                updatedAt: input.now
              })
              .where(
                and(
                  eq(paymentsProviderEvents.id, eventValue.id),
                  eq(paymentsProviderEvents.lockVersion, eventValue.lockVersion)
                )
              );
            if (
              affectedRowCount(attemptUpdate) !== 1 ||
              affectedRowCount(eventUpdate) !== 1
            )
              throw new PaymentsPersistenceInvariantError();
            if (input.outcome === 'failed') {
              await writeAudit(tx, audit, attemptValue.state);
              const freshAttempt = await lockedAttempt(tx, input.attemptId),
                freshEvent = await lockedEvent(tx, input.providerEventId);
              const outputAttempt = freshAttempt && attempt(freshAttempt),
                outputEvent = freshEvent && event(freshEvent);
              if (!outputAttempt || !outputEvent)
                throw new PaymentsPersistenceInvariantError();
              return {
                kind: 'applied',
                outcome: 'failed',
                attempt: outputAttempt,
                event: outputEvent
              } as const;
            }
            const obligationUpdate = await tx
              .update(paymentsObligations)
              .set({
                settledMinor,
                state: state!,
                lockVersion: obligationValue.lockVersion + 1,
                updatedAt: input.now
              })
              .where(
                and(
                  eq(paymentsObligations.id, obligationValue.id),
                  eq(
                    paymentsObligations.lockVersion,
                    obligationValue.lockVersion
                  )
                )
              );
            if (affectedRowCount(obligationUpdate) !== 1)
              throw new PaymentsPersistenceInvariantError();
            await tx.insert(paymentsSettlements).values({
              id: settlementId,
              obligationId: obligationValue.id,
              attemptId: attemptValue.id,
              providerEventId: eventValue.id,
              providerKey: attemptValue.providerKey,
              amountMinor: input.amountMinor,
              currency: input.currency,
              state: 'settled',
              providerSettlementReference,
              settledAt: input.now,
              reversedAt: null,
              createdAt: input.now
            });
            await writeAudit(tx, audit, attemptValue.state);
            const freshAttempt = await lockedAttempt(tx, input.attemptId),
              freshEvent = await lockedEvent(tx, input.providerEventId);
            const settlementRow = await tx
              .select()
              .from(paymentsSettlements)
              .where(eq(paymentsSettlements.id, settlementId))
              .limit(1)
              .for('update');
            const outputAttempt = freshAttempt && attempt(freshAttempt),
              outputEvent = freshEvent && event(freshEvent),
              outputSettlement =
                settlementRow[0] && settlement(settlementRow[0]);
            if (
              !outputAttempt ||
              !outputEvent ||
              !outputSettlement ||
              !settlementGraphMatches(settlementRow[0], {
                obligationId: obligationValue.id,
                attemptId: attemptValue.id,
                providerEventId: eventValue.id,
                providerKey: attemptValue.providerKey,
                providerSettlementReference,
                amountMinor: input.amountMinor,
                currency: input.currency,
                state: 'settled'
              })
            )
              throw new PaymentsPersistenceInvariantError();
            return {
              kind: 'applied',
              outcome: 'settled',
              attempt: outputAttempt,
              event: outputEvent,
              settlement: outputSettlement
            } as const;
          }),
        commandRetry
      );
    },
    async requestRefund(input, audit): Promise<PaymentsRefundResult> {
      if (!validateAudit(audit, 'payments_refund'))
        return { kind: 'changed-evidence' };
      return retry(
        () =>
          database.transaction(async (tx) => {
            const replay = await replayAudit(tx, audit, 'payments_refund');
            if (replay.prior) {
              if (replay.changed) return { kind: 'changed-evidence' } as const;
              const observed = await tx
                .select({ settlementId: paymentsRefunds.settlementId })
                .from(paymentsRefunds)
                .where(eq(paymentsRefunds.id, replay.prior.entityId))
                .limit(1);
              const locatedSettlement =
                observed[0] &&
                (
                  await tx
                    .select({ obligationId: paymentsSettlements.obligationId })
                    .from(paymentsSettlements)
                    .where(eq(paymentsSettlements.id, observed[0].settlementId))
                    .limit(1)
                )[0];
              const obligationRow =
                locatedSettlement &&
                (await lockedObligation(tx, locatedSettlement.obligationId));
              const parent =
                obligationRow &&
                observed[0] &&
                (await lockedSettlement(tx, observed[0].settlementId));
              const rows = await tx
                  .select()
                  .from(paymentsRefunds)
                  .where(eq(paymentsRefunds.id, replay.prior.entityId))
                  .limit(1)
                  .for('update'),
                value = rows[0] && refund(rows[0]);
              const settlementValue = parent && settlement(parent);
              const suspensions =
                value && value.state === 'processing'
                  ? await lockedRefundSuspensions(tx, value.id)
                  : [];
              const suspendedReference =
                suspensions.length === 1 &&
                suspensions[0].previousState === 'succeeded' &&
                suspensions[0].nextState === 'processing' &&
                suspensions[0].actorKind === 'system' &&
                SHA256.test(suspensions[0].requestHash) &&
                exactDate(
                  rows[0] ? date(rows[0].updatedAt) : null,
                  databaseTimestamp(suspensions[0].occurredAt)
                );
              return value &&
                settlementValue &&
                value.settlementId === input.settlementId &&
                value.providerKey === settlementValue.providerKey &&
                settlementValue.providerKey === parent!.providerKey &&
                value.amountMinor === input.amountMinor &&
                value.currency === input.currency &&
                (value.providerRefundReference ===
                  input.providerRefundReference ||
                  (input.providerRefundReference === undefined &&
                    (value.state === 'succeeded' ||
                      (value.state === 'processing' && suspendedReference) ||
                      value.state === 'failed' ||
                      value.state === 'cancelled')))
                ? ({ kind: 'replay', refund: value } as const)
                : ({ kind: 'changed-evidence' } as const);
            }
            const settlementRow = await lockedSettlement(
                tx,
                input.settlementId
              ),
              settlementValue = settlementRow && settlement(settlementRow);
            if (!settlementValue) return { kind: 'not-found' } as const;
            if (settlementValue.state !== 'settled')
              return { kind: 'conflict' } as const;
            if (settlementValue.currency !== input.currency)
              return { kind: 'currency-mismatch' } as const;
            // A frozen cancellation plan owns further refund reservation for this obligation.
            const cancellationPlan = await tx
              .select({ id: paymentsTransitionAudits.id })
              .from(paymentsTransitionAudits)
              .where(
                and(
                  eq(
                    paymentsTransitionAudits.action,
                    'payments.cancellation.plan'
                  ),
                  eq(
                    paymentsTransitionAudits.entityType,
                    'payments_obligation'
                  ),
                  eq(
                    paymentsTransitionAudits.entityId,
                    settlementValue.obligationId
                  )
                )
              )
              .limit(1)
              .for('update');
            if (cancellationPlan.length) return { kind: 'conflict' } as const;
            const refundRows = await lockedRefunds(tx, input.settlementId);
            let priorTotal = 0;
            for (const row of refundRows) {
              const value = refund(row);
              if (!value) return { kind: 'conflict' } as const;
              if (value.state !== 'failed' && value.state !== 'cancelled') {
                if (priorTotal > Number.MAX_SAFE_INTEGER - value.amountMinor)
                  return { kind: 'conflict' } as const;
                priorTotal += value.amountMinor;
              }
            }
            if (
              !Number.isSafeInteger(priorTotal) ||
              input.amountMinor > settlementValue.amountMinor - priorTotal
            )
              return { kind: 'refund-cap-exceeded' } as const;
            const requestDuplicate = await tx
              .select({ id: paymentsRefunds.id })
              .from(paymentsRefunds)
              .where(eq(paymentsRefunds.requestId, audit.requestId))
              .limit(1)
              .for('update');
            const referenceDuplicate =
              input.providerRefundReference === undefined
                ? []
                : await tx
                    .select({ id: paymentsRefunds.id })
                    .from(paymentsRefunds)
                    .where(
                      and(
                        eq(
                          paymentsRefunds.providerKey,
                          settlementValue.providerKey
                        ),
                        eq(
                          paymentsRefunds.providerRefundReference,
                          input.providerRefundReference
                        )
                      )
                    )
                    .limit(1)
                    .for('update');
            if (requestDuplicate[0] || referenceDuplicate[0])
              return { kind: 'conflict' } as const;
            if (audit.entityId !== input.id)
              return { kind: 'changed-evidence' } as const;
            await tx.insert(paymentsRefunds).values({
              id: input.id,
              settlementId: input.settlementId,
              providerKey: settlementValue.providerKey,
              amountMinor: input.amountMinor,
              currency: input.currency,
              state: 'requested',
              providerRefundReference: input.providerRefundReference ?? null,
              requestId: audit.requestId,
              requestedAt: audit.at,
              updatedAt: audit.at
            });
            await writeAudit(tx, audit);
            const rows = await tx
                .select()
                .from(paymentsRefunds)
                .where(eq(paymentsRefunds.id, input.id))
                .limit(1)
                .for('update'),
              value = rows[0] && refund(rows[0]);
            if (!value) throw new PaymentsPersistenceInvariantError();
            return { kind: 'applied', refund: value } as const;
          }),
        commandRetry
      );
    },
    async claimRefundDispatch(
      input,
      audit
    ): Promise<PaymentsRefundDispatchResult> {
      const normalized = normalizePaymentsRefundDispatchInput({
        refundId: input.refundId,
        settlementId: input.settlementId,
        providerKey: input.providerKey,
        executionScope: input.executionScope,
        requestId: audit.requestId,
        correlationId: audit.correlationId
      });
      if (
        !normalized ||
        !validateAudit(audit, 'payments_refund') ||
        audit.action !== PAYMENTS_REFUND_DISPATCH_ACTION ||
        audit.entityId !== normalized.refundId ||
        audit.nextState !== 'processing' ||
        audit.previousState !== undefined ||
        audit.actor.surface !== 'system' ||
        !ownerToken(audit.actor.systemActorId) ||
        audit.requestHash !==
          createPaymentsRefundDispatchFingerprint(normalized)
      )
        return { kind: 'changed-evidence' };
      return retry(
        () =>
          database.transaction(async (tx) => {
            const replay = await replayAudit(
              tx,
              audit,
              'payments_refund',
              normalized.refundId
            );
            if (replay.prior && replay.changed)
              return { kind: 'changed-evidence' } as const;

            // These reads locate parent locks only. Mutable decisions below
            // use obligation, settlement, refunds, then attempt under lock.
            const observed = await tx
              .select({ settlementId: paymentsRefunds.settlementId })
              .from(paymentsRefunds)
              .where(eq(paymentsRefunds.id, normalized.refundId))
              .limit(1);
            if (!observed[0])
              return replay.prior
                ? ({ kind: 'changed-evidence' } as const)
                : ({ kind: 'not-found' } as const);
            const locatedSettlement = await tx
              .select({ obligationId: paymentsSettlements.obligationId })
              .from(paymentsSettlements)
              .where(eq(paymentsSettlements.id, observed[0].settlementId))
              .limit(1);
            if (!locatedSettlement[0])
              return replay.prior
                ? ({ kind: 'changed-evidence' } as const)
                : ({ kind: 'not-found' } as const);
            const obligationRow = await lockedObligation(
                tx,
                locatedSettlement[0].obligationId
              ),
              obligationValue = obligationRow && obligation(obligationRow);
            const settlementRow = await lockedSettlement(
                tx,
                observed[0].settlementId
              ),
              settlementValue = settlementRow && settlement(settlementRow);
            if (!obligationValue || !settlementValue)
              return { kind: 'changed-evidence' } as const;
            if (
              settlementValue.id !== normalized.settlementId ||
              settlementValue.obligationId !== obligationValue.id ||
              settlementValue.providerKey !== normalized.providerKey ||
              settlementValue.currency !== obligationValue.currency
            )
              return { kind: 'conflict' } as const;
            const rows = await lockedRefunds(tx, normalized.settlementId);
            const target = rows.find((row) => row.id === normalized.refundId);
            const targetValue = target && refund(target);
            if (!targetValue) return { kind: 'changed-evidence' } as const;
            const attemptRow = await lockedAttempt(
              tx,
              settlementValue.attemptId
            );
            const attemptValue = attemptRow && attempt(attemptRow);
            if (
              !attemptValue ||
              attemptValue.id !== settlementValue.attemptId ||
              attemptValue.obligationId !== obligationValue.id ||
              attemptValue.providerKey !== normalized.providerKey ||
              attemptValue.currency !== settlementValue.currency ||
              attemptValue.amountMinor !== settlementValue.amountMinor ||
              attemptValue.state !== 'settled' ||
              settlementValue.state !== 'settled' ||
              targetValue.settlementId !== normalized.settlementId ||
              targetValue.providerKey !== normalized.providerKey ||
              targetValue.currency !== settlementValue.currency ||
              targetValue.amountMinor > settlementValue.amountMinor
            )
              return { kind: 'conflict' } as const;
            let activeTotal = 0;
            for (const row of rows) {
              const value = refund(row);
              if (
                !value ||
                value.settlementId !== normalized.settlementId ||
                value.providerKey !== normalized.providerKey ||
                value.currency !== settlementValue.currency
              )
                return { kind: 'changed-evidence' } as const;
              if (value.state !== 'failed' && value.state !== 'cancelled') {
                if (activeTotal > Number.MAX_SAFE_INTEGER - value.amountMinor)
                  return { kind: 'conflict' } as const;
                activeTotal += value.amountMinor;
              }
            }
            if (activeTotal > settlementValue.amountMinor)
              return { kind: 'conflict' } as const;
            const requestedAt = date(target!.requestedAt),
              updatedAt = date(target!.updatedAt);
            if (!requestedAt || !updatedAt || updatedAt < requestedAt)
              return { kind: 'changed-evidence' } as const;
            if (replay.prior) {
              if (
                replay.prior.previousState !== 'requested' ||
                (targetValue.state !== 'processing' &&
                  targetValue.state !== 'succeeded' &&
                  targetValue.state !== 'failed' &&
                  targetValue.state !== 'cancelled') ||
                ((targetValue.state === 'failed' ||
                  targetValue.state === 'cancelled') &&
                  targetValue.providerRefundReference === undefined)
              )
                return { kind: 'changed-evidence' } as const;
              const claimedAt = databaseTimestamp(replay.prior.occurredAt);
              if (
                claimedAt < requestedAt ||
                claimedAt < settlementValue.settledAt
              )
                return { kind: 'changed-evidence' } as const;
              return {
                kind: 'replay',
                refund: targetValue,
                settlement: settlementValue,
                attempt: attemptValue,
                claimedAt
              } as const;
            }
            if (
              targetValue.state !== 'requested' ||
              obligationValue.lockVersion >= 2_147_483_647 ||
              targetValue.amountMinor >
                obligationValue.settledMinor - obligationValue.refundedMinor
            )
              return { kind: 'conflict' } as const;
            const at = await databaseNow(tx);
            if (
              at < requestedAt ||
              at < updatedAt ||
              at < settlementValue.settledAt
            )
              return { kind: 'conflict' } as const;
            const updated = await tx
              .update(paymentsRefunds)
              .set({ state: 'processing', updatedAt: at })
              .where(
                and(
                  eq(paymentsRefunds.id, normalized.refundId),
                  eq(paymentsRefunds.state, 'requested')
                )
              );
            if (affectedRowCount(updated) !== 1)
              throw new PaymentsPersistenceInvariantError();
            const freshRows = await lockedRefunds(tx, normalized.settlementId);
            const freshTarget = freshRows.find(
              (row) => row.id === normalized.refundId
            );
            const outputRefund = freshTarget && refund(freshTarget);
            if (
              !outputRefund ||
              outputRefund.state !== 'processing' ||
              outputRefund.id !== normalized.refundId ||
              outputRefund.settlementId !== normalized.settlementId ||
              outputRefund.providerKey !== normalized.providerKey ||
              outputRefund.amountMinor !== targetValue.amountMinor ||
              outputRefund.currency !== targetValue.currency ||
              outputRefund.providerRefundReference !==
                targetValue.providerRefundReference ||
              !freshTarget ||
              !exactDate(date(freshTarget.updatedAt), at)
            )
              throw new PaymentsPersistenceInvariantError();
            await writeAudit(tx, { ...audit, at }, 'requested');
            return {
              kind: 'claimed',
              refund: outputRefund,
              settlement: settlementValue,
              attempt: attemptValue,
              claimedAt: at
            } as const;
          }),
        commandRetry
      );
    },
    async completeRefund(
      input,
      audit
    ): Promise<PaymentsRefundCompletionResult> {
      const normalized = normalizePaymentsRefundCompletionInput({
        refundId: input.refundId,
        settlementId: input.settlementId,
        providerKey: input.providerKey,
        providerRefundReference: input.providerRefundReference,
        amountMinor: input.amountMinor,
        currency: input.currency,
        evidenceHash: input.evidenceHash,
        requestId: audit.requestId,
        correlationId: audit.correlationId
      });
      if (
        !normalized ||
        !validateAudit(audit, 'payments_refund') ||
        audit.action !== PAYMENTS_REFUND_COMPLETION_ACTION ||
        audit.entityId !== normalized.refundId ||
        audit.nextState !== 'succeeded' ||
        audit.previousState !== undefined ||
        audit.actor.surface !== 'system' ||
        !ownerToken(audit.actor.systemActorId) ||
        audit.requestHash !==
          createPaymentsRefundCompletionFingerprint(normalized)
      )
        return { kind: 'changed-evidence' };
      return retry(
        () =>
          database.transaction(async (tx) => {
            const replay = await replayAudit(
              tx,
              audit,
              'payments_refund',
              normalized.refundId
            );
            if (replay.prior && replay.changed)
              return { kind: 'changed-evidence' } as const;

            // This first read only locates the parent lock. Every mutable
            // decision below uses the ordered locked rows.
            const observed = await tx
              .select({ settlementId: paymentsRefunds.settlementId })
              .from(paymentsRefunds)
              .where(eq(paymentsRefunds.id, normalized.refundId))
              .limit(1);
            if (!observed[0])
              return replay.prior
                ? ({ kind: 'changed-evidence' } as const)
                : ({ kind: 'not-found' } as const);
            const locatedSettlement = await tx
              .select({ obligationId: paymentsSettlements.obligationId })
              .from(paymentsSettlements)
              .where(eq(paymentsSettlements.id, observed[0].settlementId))
              .limit(1);
            if (!locatedSettlement[0])
              return replay.prior
                ? ({ kind: 'changed-evidence' } as const)
                : ({ kind: 'not-found' } as const);
            const obligationRow = await lockedObligation(
                tx,
                locatedSettlement[0].obligationId
              ),
              obligationValue = obligationRow && obligation(obligationRow);
            const settlementRow = await lockedSettlement(
                tx,
                observed[0].settlementId
              ),
              settlementValue = settlementRow && settlement(settlementRow);
            if (!obligationValue || !settlementValue)
              return { kind: 'changed-evidence' } as const;
            if (
              settlementValue.obligationId !== obligationValue.id ||
              obligationValue.currency !== normalized.currency ||
              settlementValue.id !== normalized.settlementId ||
              settlementValue.providerKey !== normalized.providerKey ||
              settlementValue.currency !== normalized.currency
            )
              return { kind: 'conflict' } as const;
            const rows = await lockedRefunds(tx, normalized.settlementId);
            const target = rows.find((row) => row.id === normalized.refundId);
            const targetValue = target && refund(target);
            if (!targetValue) return { kind: 'changed-evidence' } as const;
            if ((await lockedRefundSuspensions(tx, normalized.refundId)).length)
              return { kind: 'changed-evidence' } as const;
            if (
              targetValue.settlementId !== normalized.settlementId ||
              targetValue.providerKey !== normalized.providerKey ||
              targetValue.amountMinor !== normalized.amountMinor ||
              targetValue.currency !== normalized.currency ||
              (targetValue.providerRefundReference !== undefined &&
                targetValue.providerRefundReference !==
                  normalized.providerRefundReference)
            )
              return { kind: 'conflict' } as const;
            if (replay.prior) {
              if (
                (replay.prior.previousState !== 'requested' &&
                  replay.prior.previousState !== 'processing') ||
                targetValue.state !== 'succeeded' ||
                targetValue.providerRefundReference !==
                  normalized.providerRefundReference
              )
                return { kind: 'changed-evidence' } as const;
              return {
                kind: 'replay',
                refund: targetValue,
                completedAt: databaseTimestamp(replay.prior.occurredAt)
              } as const;
            }
            if (
              settlementValue.state !== 'settled' ||
              (targetValue.state !== 'requested' &&
                targetValue.state !== 'processing') ||
              obligationValue.lockVersion >= 2_147_483_647
            )
              return { kind: 'conflict' } as const;
            let activeTotal = 0;
            for (const row of rows) {
              const value = refund(row);
              if (
                !value ||
                value.settlementId !== normalized.settlementId ||
                value.providerKey !== normalized.providerKey ||
                value.currency !== normalized.currency
              )
                return { kind: 'changed-evidence' } as const;
              if (value.state !== 'failed' && value.state !== 'cancelled') {
                if (activeTotal > Number.MAX_SAFE_INTEGER - value.amountMinor)
                  return { kind: 'conflict' } as const;
                activeTotal += value.amountMinor;
              }
            }
            if (
              activeTotal > settlementValue.amountMinor ||
              normalized.amountMinor >
                obligationValue.settledMinor - obligationValue.refundedMinor
            )
              return { kind: 'conflict' } as const;
            const duplicate = await tx
              .select({ id: paymentsRefunds.id })
              .from(paymentsRefunds)
              .where(
                and(
                  eq(paymentsRefunds.providerKey, normalized.providerKey),
                  eq(
                    paymentsRefunds.providerRefundReference,
                    normalized.providerRefundReference
                  )
                )
              )
              .limit(1)
              .for('update');
            if (duplicate[0] && duplicate[0].id !== normalized.refundId)
              return { kind: 'conflict' } as const;
            const at = await databaseNow(tx);
            const obligationUpdatedAt = date(obligationRow!.updatedAt),
              requestedAt = date(target!.requestedAt),
              refundUpdatedAt = date(target!.updatedAt);
            if (
              !obligationUpdatedAt ||
              !requestedAt ||
              !refundUpdatedAt ||
              refundUpdatedAt < requestedAt
            )
              return { kind: 'changed-evidence' } as const;
            if (
              at < obligationUpdatedAt ||
              at < refundUpdatedAt ||
              at < settlementValue.settledAt
            )
              return { kind: 'conflict' } as const;
            const updatedRefund = await tx
              .update(paymentsRefunds)
              .set({
                state: 'succeeded',
                providerRefundReference: normalized.providerRefundReference,
                updatedAt: at
              })
              .where(
                and(
                  eq(paymentsRefunds.id, normalized.refundId),
                  eq(paymentsRefunds.state, targetValue.state)
                )
              );
            if (affectedRowCount(updatedRefund) !== 1)
              throw new PaymentsPersistenceInvariantError();
            const updatedObligation = await tx
              .update(paymentsObligations)
              .set({
                refundedMinor:
                  obligationValue.refundedMinor + normalized.amountMinor,
                lockVersion: obligationValue.lockVersion + 1,
                updatedAt: at
              })
              .where(
                and(
                  eq(paymentsObligations.id, obligationValue.id),
                  eq(
                    paymentsObligations.lockVersion,
                    obligationValue.lockVersion
                  )
                )
              );
            if (affectedRowCount(updatedObligation) !== 1)
              throw new PaymentsPersistenceInvariantError();
            const freshRefunds = await lockedRefunds(
              tx,
              normalized.settlementId
            );
            const freshTarget = freshRefunds.find(
              (row) => row.id === normalized.refundId
            );
            const outputRefund = freshTarget && refund(freshTarget);
            const freshObligation = await lockedObligation(
              tx,
              obligationValue.id
            );
            const outputObligation =
              freshObligation && obligation(freshObligation);
            if (
              !outputRefund ||
              outputRefund.state !== 'succeeded' ||
              outputRefund.id !== normalized.refundId ||
              outputRefund.settlementId !== normalized.settlementId ||
              outputRefund.providerKey !== normalized.providerKey ||
              outputRefund.providerRefundReference !==
                normalized.providerRefundReference ||
              outputRefund.amountMinor !== normalized.amountMinor ||
              outputRefund.currency !== normalized.currency ||
              !freshTarget ||
              !exactDate(date(freshTarget.updatedAt), at) ||
              !outputObligation ||
              outputObligation.id !== obligationValue.id ||
              outputObligation.state !== obligationValue.state ||
              outputObligation.settledMinor !== obligationValue.settledMinor ||
              outputObligation.refundedMinor !==
                obligationValue.refundedMinor + normalized.amountMinor ||
              outputObligation.lockVersion !==
                obligationValue.lockVersion + 1 ||
              !freshObligation ||
              !exactDate(date(freshObligation.updatedAt), at)
            )
              throw new PaymentsPersistenceInvariantError();
            await writeAudit(tx, { ...audit, at }, targetValue.state);
            return {
              kind: 'applied',
              refund: outputRefund,
              completedAt: at
            } as const;
          }),
        commandRetry
      );
    },
    async suspendRefund(input, audit): Promise<PaymentsRefundSuspensionResult> {
      const normalized = normalizePaymentsRefundSuspensionInput({
        refundId: input.refundId,
        settlementId: input.settlementId,
        providerKey: input.providerKey,
        providerRefundReference: input.providerRefundReference,
        amountMinor: input.amountMinor,
        currency: input.currency,
        observedState: input.observedState,
        evidenceHash: input.evidenceHash,
        completionRequestId: input.completionRequestId,
        completionEvidenceHash: input.completionEvidenceHash,
        requestId: audit.requestId,
        correlationId: audit.correlationId
      });
      if (
        !normalized ||
        !validateAudit(audit, 'payments_refund') ||
        audit.action !== PAYMENTS_REFUND_SUSPENSION_ACTION ||
        audit.entityId !== normalized.refundId ||
        audit.nextState !== 'processing' ||
        audit.previousState !== undefined ||
        audit.actor.surface !== 'system' ||
        !ownerToken(audit.actor.systemActorId) ||
        audit.requestHash !==
          createPaymentsRefundSuspensionFingerprint(normalized)
      )
        return { kind: 'changed-evidence' };
      return retry(
        () =>
          database.transaction(async (tx) => {
            const replay = await replayAudit(
              tx,
              audit,
              'payments_refund',
              normalized.refundId
            );
            if (replay.prior && replay.changed)
              return { kind: 'changed-evidence' } as const;
            const observed = await tx
              .select({ settlementId: paymentsRefunds.settlementId })
              .from(paymentsRefunds)
              .where(eq(paymentsRefunds.id, normalized.refundId))
              .limit(1);
            if (!observed[0])
              return replay.prior
                ? ({ kind: 'changed-evidence' } as const)
                : ({ kind: 'not-found' } as const);
            const locatedSettlement = await tx
              .select({ obligationId: paymentsSettlements.obligationId })
              .from(paymentsSettlements)
              .where(eq(paymentsSettlements.id, observed[0].settlementId))
              .limit(1);
            if (!locatedSettlement[0])
              return replay.prior
                ? ({ kind: 'changed-evidence' } as const)
                : ({ kind: 'not-found' } as const);
            const obligationRow = await lockedObligation(
                tx,
                locatedSettlement[0].obligationId
              ),
              obligationValue = obligationRow && obligation(obligationRow);
            const settlementRow = await lockedSettlement(
                tx,
                observed[0].settlementId
              ),
              settlementValue = settlementRow && settlement(settlementRow);
            if (!obligationValue || !settlementValue)
              return { kind: 'changed-evidence' } as const;
            if (
              settlementValue.id !== normalized.settlementId ||
              settlementValue.obligationId !== obligationValue.id ||
              settlementValue.providerKey !== normalized.providerKey ||
              settlementValue.currency !== normalized.currency ||
              obligationValue.currency !== normalized.currency ||
              settlementValue.amountMinor > obligationValue.settledMinor
            )
              return { kind: 'conflict' } as const;
            const rows = await lockedRefunds(tx, normalized.settlementId);
            const target = rows.find((row) => row.id === normalized.refundId);
            const targetValue = target && refund(target);
            if (!targetValue) return { kind: 'changed-evidence' } as const;
            if (
              targetValue.settlementId !== normalized.settlementId ||
              targetValue.providerKey !== normalized.providerKey ||
              targetValue.amountMinor !== normalized.amountMinor ||
              targetValue.currency !== normalized.currency ||
              targetValue.amountMinor > settlementValue.amountMinor ||
              (targetValue.providerRefundReference !== undefined &&
                targetValue.providerRefundReference !==
                  normalized.providerRefundReference)
            )
              return { kind: 'conflict' } as const;
            let activeTotal = 0;
            for (const row of rows) {
              const value = refund(row);
              if (
                !value ||
                value.settlementId !== normalized.settlementId ||
                value.providerKey !== normalized.providerKey ||
                value.currency !== normalized.currency
              )
                return { kind: 'changed-evidence' } as const;
              if (value.state !== 'failed' && value.state !== 'cancelled') {
                if (activeTotal > Number.MAX_SAFE_INTEGER - value.amountMinor)
                  return { kind: 'conflict' } as const;
                activeTotal += value.amountMinor;
              }
            }
            if (activeTotal > settlementValue.amountMinor)
              return { kind: 'conflict' } as const;
            const suspensions = await lockedRefundSuspensions(
              tx,
              normalized.refundId
            );
            if (suspensions.length > 1)
              return { kind: 'changed-evidence' } as const;
            const completions = await lockedRefundCompletions(
              tx,
              normalized.refundId
            );
            if (completions.length > 1)
              return { kind: 'changed-evidence' } as const;
            const completion = await lockedAudit(
              tx,
              normalized.completionRequestId
            );
            const requestedAt = date(target!.requestedAt),
              refundUpdatedAt = date(target!.updatedAt);
            if (
              !requestedAt ||
              !refundUpdatedAt ||
              refundUpdatedAt < requestedAt
            )
              return { kind: 'changed-evidence' } as const;
            if (
              (targetValue.state === 'requested' ||
                targetValue.state === 'processing') &&
              !suspensions.length
            ) {
              if (replay.prior || completion || completions.length)
                return { kind: 'changed-evidence' } as const;
              return {
                kind: 'unchanged',
                refund: targetValue,
                reversedMinor: 0
              } as const;
            }
            const completionAudit: PaymentsTransitionAudit = {
              action: PAYMENTS_REFUND_COMPLETION_ACTION,
              entityType: 'payments_refund',
              entityId: normalized.refundId,
              nextState: 'succeeded',
              requestId: normalized.completionRequestId,
              requestHash: createPaymentsRefundCompletionFingerprint({
                refundId: normalized.refundId,
                settlementId: normalized.settlementId,
                providerKey: normalized.providerKey,
                providerRefundReference: normalized.providerRefundReference,
                amountMinor: normalized.amountMinor,
                currency: normalized.currency,
                evidenceHash: normalized.completionEvidenceHash
              }),
              correlationId: audit.correlationId,
              actor: audit.actor,
              at: audit.at
            };
            if (
              !completion ||
              completions.length !== 1 ||
              completions[0].requestId !== completion.requestId ||
              !auditMatches(
                completion,
                completionAudit,
                'payments_refund',
                normalized.refundId
              ) ||
              (completion.previousState !== 'requested' &&
                completion.previousState !== 'processing') ||
              targetValue.providerRefundReference !==
                normalized.providerRefundReference
            )
              return { kind: 'changed-evidence' } as const;
            const completionAt = databaseTimestamp(completion.occurredAt);
            if (
              completionAt < requestedAt ||
              completionAt < settlementValue.settledAt
            )
              return { kind: 'changed-evidence' } as const;
            if (replay.prior) {
              if (
                suspensions.length !== 1 ||
                suspensions[0].requestId !== replay.prior.requestId ||
                replay.prior.previousState !== 'succeeded' ||
                targetValue.state !== 'processing'
              )
                return { kind: 'changed-evidence' } as const;
              const resolvedAt = databaseTimestamp(replay.prior.occurredAt);
              if (
                resolvedAt < completionAt ||
                !exactDate(refundUpdatedAt, resolvedAt)
              )
                return { kind: 'changed-evidence' } as const;
              return {
                kind: 'replay',
                refund: targetValue,
                resolvedAt,
                reversedMinor: normalized.amountMinor
              } as const;
            }
            if (
              suspensions.length ||
              settlementValue.state !== 'settled' ||
              targetValue.state !== 'succeeded' ||
              !exactDate(completionAt, refundUpdatedAt) ||
              obligationValue.refundedMinor < normalized.amountMinor ||
              obligationValue.lockVersion >= 2_147_483_647
            )
              return { kind: 'conflict' } as const;
            const duplicate = await tx
              .select({ id: paymentsRefunds.id })
              .from(paymentsRefunds)
              .where(
                and(
                  eq(paymentsRefunds.providerKey, normalized.providerKey),
                  eq(
                    paymentsRefunds.providerRefundReference,
                    normalized.providerRefundReference
                  )
                )
              )
              .limit(1)
              .for('update');
            if (duplicate[0] && duplicate[0].id !== normalized.refundId)
              return { kind: 'conflict' } as const;
            const at = await databaseNow(tx);
            const obligationUpdatedAt = date(obligationRow!.updatedAt);
            if (!obligationUpdatedAt)
              return { kind: 'changed-evidence' } as const;
            if (
              at < requestedAt ||
              at < refundUpdatedAt ||
              at < settlementValue.settledAt ||
              at < obligationUpdatedAt
            )
              return { kind: 'conflict' } as const;
            const updatedRefund = await tx
              .update(paymentsRefunds)
              .set({ state: 'processing', updatedAt: at })
              .where(
                and(
                  eq(paymentsRefunds.id, normalized.refundId),
                  eq(paymentsRefunds.state, 'succeeded')
                )
              );
            if (affectedRowCount(updatedRefund) !== 1)
              throw new PaymentsPersistenceInvariantError();
            const updatedObligation = await tx
              .update(paymentsObligations)
              .set({
                refundedMinor:
                  obligationValue.refundedMinor - normalized.amountMinor,
                lockVersion: obligationValue.lockVersion + 1,
                updatedAt: at
              })
              .where(
                and(
                  eq(paymentsObligations.id, obligationValue.id),
                  eq(
                    paymentsObligations.lockVersion,
                    obligationValue.lockVersion
                  )
                )
              );
            if (affectedRowCount(updatedObligation) !== 1)
              throw new PaymentsPersistenceInvariantError();
            const freshRefunds = await lockedRefunds(
              tx,
              normalized.settlementId
            );
            const freshTarget = freshRefunds.find(
              (row) => row.id === normalized.refundId
            );
            const outputRefund = freshTarget && refund(freshTarget);
            const freshObligation = await lockedObligation(
              tx,
              obligationValue.id
            );
            const outputObligation =
              freshObligation && obligation(freshObligation);
            if (
              !outputRefund ||
              outputRefund.state !== 'processing' ||
              outputRefund.id !== normalized.refundId ||
              outputRefund.settlementId !== normalized.settlementId ||
              outputRefund.providerKey !== normalized.providerKey ||
              outputRefund.providerRefundReference !==
                normalized.providerRefundReference ||
              outputRefund.amountMinor !== normalized.amountMinor ||
              outputRefund.currency !== normalized.currency ||
              !freshTarget ||
              !exactDate(date(freshTarget.updatedAt), at) ||
              !outputObligation ||
              outputObligation.id !== obligationValue.id ||
              outputObligation.state !== obligationValue.state ||
              outputObligation.settledMinor !== obligationValue.settledMinor ||
              outputObligation.refundedMinor !==
                obligationValue.refundedMinor - normalized.amountMinor ||
              outputObligation.lockVersion !==
                obligationValue.lockVersion + 1 ||
              !freshObligation ||
              !exactDate(date(freshObligation.updatedAt), at)
            )
              throw new PaymentsPersistenceInvariantError();
            await writeAudit(tx, { ...audit, at }, 'succeeded');
            return {
              kind: 'applied',
              refund: outputRefund,
              resolvedAt: at,
              reversedMinor: normalized.amountMinor
            } as const;
          }),
        commandRetry
      );
    },
    async failRefund(input, audit): Promise<PaymentsRefundFailureResult> {
      const normalized = normalizePaymentsRefundFailureInput({
        refundId: input.refundId,
        settlementId: input.settlementId,
        providerKey: input.providerKey,
        providerRefundReference: input.providerRefundReference,
        amountMinor: input.amountMinor,
        currency: input.currency,
        outcome: input.outcome,
        evidenceHash: input.evidenceHash,
        completionRequestId: input.completionRequestId,
        completionEvidenceHash: input.completionEvidenceHash,
        requestId: audit.requestId,
        correlationId: audit.correlationId
      });
      if (
        !normalized ||
        !validateAudit(audit, 'payments_refund') ||
        audit.action !== PAYMENTS_REFUND_FAILURE_ACTION ||
        audit.entityId !== normalized.refundId ||
        audit.nextState !== normalized.outcome ||
        audit.previousState !== undefined ||
        audit.actor.surface !== 'system' ||
        !ownerToken(audit.actor.systemActorId) ||
        normalized.completionRequestId === audit.requestId ||
        audit.requestHash !== createPaymentsRefundFailureFingerprint(normalized)
      )
        return { kind: 'changed-evidence' };
      return retry(
        () =>
          database.transaction(async (tx) => {
            const replay = await replayAudit(
              tx,
              audit,
              'payments_refund',
              normalized.refundId
            );
            if (replay.prior && replay.changed)
              return { kind: 'changed-evidence' } as const;

            // Locate parents without making mutable decisions from these reads.
            const observed = await tx
              .select({ settlementId: paymentsRefunds.settlementId })
              .from(paymentsRefunds)
              .where(eq(paymentsRefunds.id, normalized.refundId))
              .limit(1);
            if (!observed[0])
              return replay.prior
                ? ({ kind: 'changed-evidence' } as const)
                : ({ kind: 'not-found' } as const);
            const locatedSettlement = await tx
              .select({ obligationId: paymentsSettlements.obligationId })
              .from(paymentsSettlements)
              .where(eq(paymentsSettlements.id, observed[0].settlementId))
              .limit(1);
            if (!locatedSettlement[0])
              return replay.prior
                ? ({ kind: 'changed-evidence' } as const)
                : ({ kind: 'not-found' } as const);
            const obligationRow = await lockedObligation(
                tx,
                locatedSettlement[0].obligationId
              ),
              obligationValue = obligationRow && obligation(obligationRow);
            const settlementRow = await lockedSettlement(
                tx,
                observed[0].settlementId
              ),
              settlementValue = settlementRow && settlement(settlementRow);
            if (!obligationValue || !settlementValue)
              return { kind: 'changed-evidence' } as const;
            if (
              settlementValue.id !== normalized.settlementId ||
              settlementValue.obligationId !== obligationValue.id ||
              settlementValue.providerKey !== normalized.providerKey ||
              settlementValue.currency !== normalized.currency ||
              obligationValue.currency !== normalized.currency ||
              settlementValue.amountMinor > obligationValue.settledMinor
            )
              return { kind: 'conflict' } as const;
            const rows = await lockedRefunds(tx, normalized.settlementId);
            const target = rows.find((row) => row.id === normalized.refundId);
            const targetValue = target && refund(target);
            if (!targetValue) return { kind: 'changed-evidence' } as const;
            if (
              targetValue.settlementId !== normalized.settlementId ||
              targetValue.providerKey !== normalized.providerKey ||
              targetValue.amountMinor !== normalized.amountMinor ||
              targetValue.currency !== normalized.currency ||
              targetValue.amountMinor > settlementValue.amountMinor ||
              (targetValue.providerRefundReference !== undefined &&
                targetValue.providerRefundReference !==
                  normalized.providerRefundReference)
            )
              return { kind: 'conflict' } as const;
            let activeTotal = 0;
            for (const row of rows) {
              const value = refund(row);
              if (
                !value ||
                value.settlementId !== normalized.settlementId ||
                value.providerKey !== normalized.providerKey ||
                value.currency !== normalized.currency
              )
                return { kind: 'changed-evidence' } as const;
              if (value.state !== 'failed' && value.state !== 'cancelled') {
                if (activeTotal > Number.MAX_SAFE_INTEGER - value.amountMinor)
                  return { kind: 'conflict' } as const;
                activeTotal += value.amountMinor;
              }
            }
            if (activeTotal > settlementValue.amountMinor)
              return { kind: 'conflict' } as const;

            const previousState = replay.prior
              ? replay.prior.previousState
              : targetValue.state;
            if (
              previousState !== 'requested' &&
              previousState !== 'processing' &&
              previousState !== 'succeeded'
            )
              return replay.prior
                ? ({ kind: 'changed-evidence' } as const)
                : ({ kind: 'conflict' } as const);
            const originalCompletion = await lockedAudit(
              tx,
              normalized.completionRequestId
            );
            const suspensions = await lockedRefundSuspensions(
              tx,
              normalized.refundId
            );
            if (suspensions.length > 1)
              return { kind: 'changed-evidence' } as const;
            const suspension = suspensions[0];
            const suspendedProcessing =
              previousState === 'processing' && suspension !== undefined;
            if (suspension) {
              if (
                previousState !== 'processing' ||
                suspension.previousState !== 'succeeded' ||
                suspension.nextState !== 'processing' ||
                suspension.actorKind !== 'system' ||
                audit.actor.surface !== 'system' ||
                suspension.actorReference !== audit.actor.systemActorId ||
                suspension.correlationId !== audit.correlationId ||
                suspension.entityType !== 'payments_refund' ||
                suspension.entityId !== normalized.refundId ||
                suspension.action !== PAYMENTS_REFUND_SUSPENSION_ACTION ||
                !SHA256.test(suspension.requestHash)
              )
                return { kind: 'changed-evidence' } as const;
            }
            if (previousState === 'succeeded' || suspendedProcessing) {
              const completionAudit: PaymentsTransitionAudit = {
                action: PAYMENTS_REFUND_COMPLETION_ACTION,
                entityType: 'payments_refund',
                entityId: normalized.refundId,
                nextState: 'succeeded',
                requestId: normalized.completionRequestId,
                requestHash: createPaymentsRefundCompletionFingerprint({
                  refundId: normalized.refundId,
                  settlementId: normalized.settlementId,
                  providerKey: normalized.providerKey,
                  providerRefundReference: normalized.providerRefundReference,
                  amountMinor: normalized.amountMinor,
                  currency: normalized.currency,
                  evidenceHash: normalized.completionEvidenceHash
                }),
                correlationId: audit.correlationId,
                actor: audit.actor,
                at: audit.at
              };
              if (
                !originalCompletion ||
                !auditMatches(
                  originalCompletion,
                  completionAudit,
                  'payments_refund',
                  normalized.refundId
                ) ||
                (originalCompletion.previousState !== 'requested' &&
                  originalCompletion.previousState !== 'processing')
              )
                return { kind: 'changed-evidence' } as const;
            } else if (originalCompletion) {
              return { kind: 'changed-evidence' } as const;
            }
            const suspensionAt = suspension
              ? databaseTimestamp(suspension.occurredAt)
              : undefined;
            const completionAt = originalCompletion
              ? databaseTimestamp(originalCompletion.occurredAt)
              : undefined;
            if (
              suspendedProcessing &&
              (!completionAt || !suspensionAt || completionAt > suspensionAt)
            )
              return { kind: 'changed-evidence' } as const;
            const requestedAt = date(target!.requestedAt),
              refundUpdatedAt = date(target!.updatedAt);
            if (
              !requestedAt ||
              !refundUpdatedAt ||
              refundUpdatedAt < requestedAt
            )
              return { kind: 'changed-evidence' } as const;
            if (replay.prior) {
              if (
                targetValue.state !== normalized.outcome ||
                targetValue.providerRefundReference !==
                  normalized.providerRefundReference
              )
                return { kind: 'changed-evidence' } as const;
              const resolvedAt = databaseTimestamp(replay.prior.occurredAt);
              if (
                resolvedAt < requestedAt ||
                resolvedAt < settlementValue.settledAt ||
                (suspensionAt && suspensionAt > resolvedAt) ||
                !exactDate(refundUpdatedAt, resolvedAt)
              )
                return { kind: 'changed-evidence' } as const;
              return {
                kind: 'replay',
                refund: targetValue,
                resolvedAt,
                reversedMinor:
                  previousState === 'succeeded' ? normalized.amountMinor : 0
              } as const;
            }
            if (
              settlementValue.state !== 'settled' ||
              (targetValue.state !== 'requested' &&
                targetValue.state !== 'processing' &&
                targetValue.state !== 'succeeded') ||
              (targetValue.state === 'succeeded' &&
                (obligationValue.refundedMinor < normalized.amountMinor ||
                  obligationValue.lockVersion >= 2_147_483_647 ||
                  !exactDate(
                    databaseTimestamp(originalCompletion!.occurredAt),
                    refundUpdatedAt
                  ))) ||
              (suspendedProcessing && !exactDate(suspensionAt, refundUpdatedAt))
            )
              return { kind: 'conflict' } as const;
            const duplicate = await tx
              .select({ id: paymentsRefunds.id })
              .from(paymentsRefunds)
              .where(
                and(
                  eq(paymentsRefunds.providerKey, normalized.providerKey),
                  eq(
                    paymentsRefunds.providerRefundReference,
                    normalized.providerRefundReference
                  )
                )
              )
              .limit(1)
              .for('update');
            if (duplicate[0] && duplicate[0].id !== normalized.refundId)
              return { kind: 'conflict' } as const;
            const at = await databaseNow(tx);
            const obligationUpdatedAt = date(obligationRow!.updatedAt);
            if (!obligationUpdatedAt)
              return { kind: 'changed-evidence' } as const;
            if (
              at < requestedAt ||
              at < refundUpdatedAt ||
              at < settlementValue.settledAt ||
              (previousState === 'succeeded' && at < obligationUpdatedAt)
            )
              return { kind: 'conflict' } as const;
            const updatedRefund = await tx
              .update(paymentsRefunds)
              .set({
                state: normalized.outcome,
                providerRefundReference: normalized.providerRefundReference,
                updatedAt: at
              })
              .where(
                and(
                  eq(paymentsRefunds.id, normalized.refundId),
                  eq(paymentsRefunds.state, targetValue.state)
                )
              );
            if (affectedRowCount(updatedRefund) !== 1)
              throw new PaymentsPersistenceInvariantError();
            if (previousState === 'succeeded') {
              const updatedObligation = await tx
                .update(paymentsObligations)
                .set({
                  refundedMinor:
                    obligationValue.refundedMinor - normalized.amountMinor,
                  lockVersion: obligationValue.lockVersion + 1,
                  updatedAt: at
                })
                .where(
                  and(
                    eq(paymentsObligations.id, obligationValue.id),
                    eq(
                      paymentsObligations.lockVersion,
                      obligationValue.lockVersion
                    )
                  )
                );
              if (affectedRowCount(updatedObligation) !== 1)
                throw new PaymentsPersistenceInvariantError();
            }
            const freshRefunds = await lockedRefunds(
              tx,
              normalized.settlementId
            );
            const freshTarget = freshRefunds.find(
              (row) => row.id === normalized.refundId
            );
            const outputRefund = freshTarget && refund(freshTarget);
            const freshObligation = await lockedObligation(
              tx,
              obligationValue.id
            );
            const outputObligation =
              freshObligation && obligation(freshObligation);
            if (
              !outputRefund ||
              outputRefund.id !== normalized.refundId ||
              outputRefund.state !== normalized.outcome ||
              outputRefund.settlementId !== normalized.settlementId ||
              outputRefund.providerKey !== normalized.providerKey ||
              outputRefund.providerRefundReference !==
                normalized.providerRefundReference ||
              outputRefund.amountMinor !== normalized.amountMinor ||
              outputRefund.currency !== normalized.currency ||
              !freshTarget ||
              !exactDate(date(freshTarget.updatedAt), at) ||
              !outputObligation ||
              outputObligation.id !== obligationValue.id ||
              outputObligation.state !== obligationValue.state ||
              outputObligation.settledMinor !== obligationValue.settledMinor ||
              outputObligation.refundedMinor !==
                obligationValue.refundedMinor -
                  (previousState === 'succeeded'
                    ? normalized.amountMinor
                    : 0) ||
              outputObligation.lockVersion !==
                obligationValue.lockVersion +
                  (previousState === 'succeeded' ? 1 : 0) ||
              !freshObligation ||
              !exactDate(
                date(freshObligation.updatedAt),
                previousState === 'succeeded' ? at : obligationUpdatedAt
              )
            )
              throw new PaymentsPersistenceInvariantError();
            await writeAudit(tx, { ...audit, at }, previousState);
            return {
              kind: 'applied',
              refund: outputRefund,
              resolvedAt: at,
              reversedMinor:
                previousState === 'succeeded' ? normalized.amountMinor : 0
            } as const;
          }),
        commandRetry
      );
    },
    async recordDispute(input, audit): Promise<PaymentsDisputeResult> {
      if (!validateAudit(audit, 'payments_dispute'))
        return { kind: 'changed-evidence' };
      return retry(
        () =>
          database.transaction(async (tx) => {
            const replay = await replayAudit(tx, audit, 'payments_dispute');
            if (replay.prior) {
              if (replay.changed) return { kind: 'changed-evidence' } as const;
              const observed = await tx
                .select({ settlementId: paymentsDisputes.settlementId })
                .from(paymentsDisputes)
                .where(eq(paymentsDisputes.id, replay.prior.entityId))
                .limit(1);
              const parent =
                observed[0] &&
                (await lockedSettlement(tx, observed[0].settlementId));
              const rows = await tx
                  .select()
                  .from(paymentsDisputes)
                  .where(eq(paymentsDisputes.id, replay.prior.entityId))
                  .limit(1)
                  .for('update'),
                value = rows[0] && dispute(rows[0]);
              const settlementValue = parent && settlement(parent);
              const terminalReceipt = audit.nextState !== 'open';
              return value &&
                settlementValue &&
                value.settlementId === input.settlementId &&
                value.providerKey === input.providerKey &&
                settlementValue.providerKey === input.providerKey &&
                value.providerDisputeReference ===
                  input.providerDisputeReference &&
                value.amountMinor === input.amountMinor &&
                value.currency === input.currency &&
                (!terminalReceipt || value.state === input.state)
                ? ({ kind: 'replay', dispute: value } as const)
                : ({ kind: 'changed-evidence' } as const);
            }
            const settlementRow = await lockedSettlement(
                tx,
                input.settlementId
              ),
              settlementValue = settlementRow && settlement(settlementRow);
            if (!settlementValue) return { kind: 'not-found' } as const;
            if (settlementValue.state !== 'settled')
              return { kind: 'changed-evidence' } as const;
            if (settlementValue.providerKey !== input.providerKey)
              return { kind: 'provider-mismatch' } as const;
            if (settlementValue.currency !== input.currency)
              return { kind: 'currency-mismatch' } as const;
            if (input.amountMinor > settlementValue.amountMinor)
              return { kind: 'amount-mismatch' } as const;
            const existingRow = await lockedDisputeByProviderReference(
                tx,
                input.providerKey,
                input.providerDisputeReference
              ),
              existing = existingRow && dispute(existingRow);
            if (existingRow && !existing)
              return { kind: 'changed-evidence' } as const;
            if (!existing) {
              if (input.state !== 'open' || audit.entityId !== input.id)
                return { kind: 'changed-evidence' } as const;
              await tx.insert(paymentsDisputes).values({
                id: input.id,
                settlementId: input.settlementId,
                providerKey: input.providerKey,
                providerDisputeReference: input.providerDisputeReference,
                amountMinor: input.amountMinor,
                currency: input.currency,
                state: 'open',
                openedAt: audit.at,
                resolvedAt: null,
                lockVersion: 1
              });
              await writeAudit(tx, audit);
              const rows = await tx
                  .select()
                  .from(paymentsDisputes)
                  .where(eq(paymentsDisputes.id, input.id))
                  .limit(1)
                  .for('update'),
                value = rows[0] && dispute(rows[0]);
              if (!value) throw new PaymentsPersistenceInvariantError();
              return { kind: 'applied', dispute: value } as const;
            }
            if (
              existing.settlementId !== input.settlementId ||
              existing.amountMinor !== input.amountMinor ||
              existing.currency !== input.currency ||
              existing.state !== 'open' ||
              input.state === 'open'
            )
              return { kind: 'changed-evidence' } as const;
            const transitionAudit = { ...audit, entityId: existing.id };
            const updated = await tx
              .update(paymentsDisputes)
              .set({
                state: input.state,
                resolvedAt: audit.at,
                lockVersion: existingRow!.lockVersion + 1
              })
              .where(
                and(
                  eq(paymentsDisputes.id, existing.id),
                  eq(paymentsDisputes.lockVersion, existingRow!.lockVersion)
                )
              );
            if (affectedRowCount(updated) !== 1)
              return { kind: 'changed-evidence' } as const;
            // A transition deliberately reuses the stable dispute identity even if
            // the service allocated an unused prospective identity for this call.
            await writeAudit(tx, transitionAudit, 'open');
            const rows = await tx
                .select()
                .from(paymentsDisputes)
                .where(eq(paymentsDisputes.id, existing.id))
                .limit(1)
                .for('update'),
              value = rows[0] && dispute(rows[0]);
            if (!value) throw new PaymentsPersistenceInvariantError();
            return { kind: 'applied', dispute: value } as const;
          }),
        commandRetry
      );
    }
  };
}
