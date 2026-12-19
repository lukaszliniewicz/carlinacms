import { createHash } from 'node:crypto';

import type {
  PaymentsActor,
  PaymentsAttachProviderAttemptReferenceInput,
  PaymentsBeginCollectionInput,
  PaymentsCancelObligationInput,
  PaymentsCollectionAttemptRecord,
  PaymentsCreateObligationInput,
  PaymentsDisputeRecord,
  PaymentsObligationRecord,
  PaymentsObligationRecoveryResult,
  PaymentsProviderEventRecord,
  PaymentsRecordDisputeInput,
  PaymentsRecordProviderEventInput,
  PaymentsReconcileCollectionInput,
  PaymentsRejectProviderEventInput,
  PaymentsRefundRecord,
  PaymentsRequestRefundInput,
  PaymentsSettlementRecord,
  PaymentsProviderEventRejectionCode,
  PaymentsResult,
  PaymentsServiceOptions,
  PaymentsTransitionAudit
} from './contracts';
import {
  PAYMENTS_MAX_CORRELATION_ID,
  PAYMENTS_MAX_IDEMPOTENCY_KEY,
  PAYMENTS_MAX_MINOR,
  PAYMENTS_MAX_OWNER_REFERENCE,
  PAYMENTS_MAX_PROVIDER_REFERENCE,
  PAYMENTS_PROVIDER_EVENT_REJECTION_CODES
} from './contracts';
import { createPaymentsReconciliationFingerprint } from './reconciliation-evidence';

const defaultClock = { now: () => new Date() };
const defaultIds = { next: () => crypto.randomUUID() };
const invalid = (): PaymentsResult<never> => ({
  ok: false,
  status: 400,
  code: 'invalid-input',
  message: 'Payment input is invalid.'
});
const unavailable = (): PaymentsResult<never> => ({
  ok: false,
  status: 503,
  code: 'unavailable',
  message: 'Payments are temporarily unavailable.'
});
const notFound = (): PaymentsResult<never> => ({
  ok: false,
  status: 404,
  code: 'not-found',
  message: 'Payment record was not found.'
});
const conflict = (): PaymentsResult<never> => ({
  ok: false,
  status: 409,
  code: 'conflict',
  message: 'Payment state cannot accept that transition.'
});
const changedElsewhere = (): PaymentsResult<never> => ({
  ok: false,
  status: 409,
  code: 'payments.changed_elsewhere',
  message:
    'Payment record changed after it was read. Read it again before retrying.'
});
const expired = (): PaymentsResult<never> => ({
  ok: false,
  status: 410,
  code: 'expired',
  message: 'Payment provisioning deadline has elapsed.'
});

export function normalizePaymentsMoney(input: {
  amountMinor: unknown;
  currency: unknown;
}) {
  if (
    !Number.isSafeInteger(input.amountMinor) ||
    (input.amountMinor as number) <= 0 ||
    (input.amountMinor as number) > PAYMENTS_MAX_MINOR ||
    typeof input.currency !== 'string' ||
    !/^[A-Z]{3}$/u.test(input.currency)
  )
    return null;
  return {
    amountMinor: input.amountMinor as number,
    currency: input.currency
  } as const;
}
function token(value: unknown, max: number): string | null {
  return typeof value === 'string' &&
    value.length > 0 &&
    value.length <= max &&
    /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(value)
    ? value
    : null;
}
function hash(value: unknown): string | null {
  return typeof value === 'string' && /^[0-9a-f]{64}$/u.test(value)
    ? value
    : null;
}
function providerEventRejectionCode(
  value: unknown
): PaymentsProviderEventRejectionCode | null {
  return typeof value === 'string' &&
    PAYMENTS_PROVIDER_EVENT_REJECTION_CODES.includes(
      value as PaymentsProviderEventRejectionCode
    )
    ? (value as PaymentsProviderEventRejectionCode)
    : null;
}
function date(value: unknown): Date | null {
  return value instanceof Date && Number.isFinite(value.getTime())
    ? value
    : null;
}
function validId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(
      value
    )
  );
}
function validActor(value: unknown): value is PaymentsActor {
  if (!value || typeof value !== 'object') return false;
  try {
    const candidate = value as Record<string, unknown>;
    if (
      candidate.surface === 'system' &&
      token(candidate.systemActorId, 120) !== null
    )
      return true;
    if (candidate.surface !== 'admin' && candidate.surface !== 'mcp')
      return false;
    if (token(candidate.actorId, 120) === null) return false;
    if (candidate.surface === 'admin')
      return (
        candidate.credentialId === undefined &&
        candidate.operatorAttested === undefined
      );
    return (
      (candidate.credentialId === undefined ||
        token(candidate.credentialId, 36) !== null) &&
      (candidate.operatorAttested === undefined ||
        candidate.operatorAttested === true)
    );
  } catch {
    return false;
  }
}
function metadata(input: { requestId: unknown; correlationId: unknown }) {
  const requestId = token(input.requestId, PAYMENTS_MAX_IDEMPOTENCY_KEY),
    correlationId = token(input.correlationId, PAYMENTS_MAX_CORRELATION_ID);
  return requestId && correlationId ? { requestId, correlationId } : null;
}
function operationHash(
  action: string,
  fields: readonly (string | number | null)[]
): string {
  return createHash('sha256')
    .update(JSON.stringify([action, ...fields]), 'utf8')
    .digest('hex');
}
function audit(
  action: string,
  entityType: string,
  entityId: string,
  nextState: string,
  requestId: string,
  requestHash: string,
  correlationId: string,
  actor: PaymentsActor,
  at: Date
): PaymentsTransitionAudit {
  return {
    action,
    entityType,
    entityId,
    nextState,
    requestId,
    requestHash,
    correlationId,
    actor,
    at
  };
}

function validObligationState(
  value: unknown
): value is PaymentsObligationRecord['state'] {
  return (
    value === 'open' ||
    value === 'partially-settled' ||
    value === 'settled' ||
    value === 'cancelled' ||
    value === 'expired'
  );
}
function validAttemptState(
  value: unknown
): value is PaymentsCollectionAttemptRecord['state'] {
  return (
    value === 'created' ||
    value === 'processing' ||
    value === 'authorized' ||
    value === 'settled' ||
    value === 'failed' ||
    value === 'cancelled'
  );
}
function validProviderEventState(
  value: unknown
): value is PaymentsProviderEventRecord['state'] {
  return value === 'received' || value === 'reconciled' || value === 'rejected';
}
function validRefundState(
  value: unknown
): value is PaymentsRefundRecord['state'] {
  return (
    value === 'requested' ||
    value === 'processing' ||
    value === 'succeeded' ||
    value === 'failed' ||
    value === 'cancelled'
  );
}
function validDisputeState(
  value: unknown
): value is PaymentsDisputeRecord['state'] {
  return (
    value === 'open' ||
    value === 'won' ||
    value === 'lost' ||
    value === 'withdrawn'
  );
}
function validRecordDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}
function optionalDateMatches(
  actual: unknown,
  expected: Date | null | undefined
): boolean {
  return expected == null
    ? actual === undefined
    : validRecordDate(actual) && actual.getTime() === expected.getTime();
}
function validObligationRecord(
  value: unknown
): value is PaymentsObligationRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  const money = normalizePaymentsMoney({
    amountMinor: record.amountMinor,
    currency: record.currency
  });
  return (
    validId(record.id) &&
    token(record.ownerReference, PAYMENTS_MAX_OWNER_REFERENCE) !== null &&
    (record.kind === 'deposit' ||
      record.kind === 'balance' ||
      record.kind === 'custom') &&
    money !== null &&
    Number.isSafeInteger(record.settledMinor) &&
    (record.settledMinor as number) >= 0 &&
    (record.settledMinor as number) <= money.amountMinor &&
    Number.isSafeInteger(record.refundedMinor) &&
    (record.refundedMinor as number) >= 0 &&
    (record.refundedMinor as number) <= (record.settledMinor as number) &&
    validObligationState(record.state) &&
    (record.dueAt === undefined || validRecordDate(record.dueAt)) &&
    (record.expiresAt === undefined || validRecordDate(record.expiresAt)) &&
    (!(record.dueAt instanceof Date) ||
      !(record.expiresAt instanceof Date) ||
      record.dueAt <= record.expiresAt) &&
    Number.isSafeInteger(record.lockVersion) &&
    (record.lockVersion as number) >= 1
  );
}
function validAttemptRecord(
  value: unknown
): value is PaymentsCollectionAttemptRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    validId(record.id) &&
    validId(record.obligationId) &&
    token(record.providerKey, 64) !== null &&
    token(record.idempotencyKey, PAYMENTS_MAX_IDEMPOTENCY_KEY) !== null &&
    normalizePaymentsMoney({
      amountMinor: record.amountMinor,
      currency: record.currency
    }) !== null &&
    (record.providerAttemptReference === undefined ||
      token(
        record.providerAttemptReference,
        PAYMENTS_MAX_PROVIDER_REFERENCE
      ) !== null) &&
    validAttemptState(record.state) &&
    Number.isSafeInteger(record.lockVersion) &&
    (record.lockVersion as number) >= 1
  );
}
function validProviderEventRecord(
  value: unknown
): value is PaymentsProviderEventRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  const reconciledAt = record.reconciledAt;
  const lifecycleValid =
    (record.state === 'received' &&
      reconciledAt === undefined &&
      record.rejectionCode === undefined) ||
    (record.state === 'reconciled' &&
      validRecordDate(reconciledAt) &&
      record.rejectionCode === undefined) ||
    (record.state === 'rejected' &&
      validRecordDate(reconciledAt) &&
      providerEventRejectionCode(record.rejectionCode) !== null);
  return (
    validId(record.id) &&
    token(record.providerKey, 64) !== null &&
    token(record.providerEventReference, PAYMENTS_MAX_PROVIDER_REFERENCE) !==
      null &&
    token(record.eventKind, 64) !== null &&
    hash(record.payloadHash) !== null &&
    validProviderEventState(record.state) &&
    validRecordDate(record.occurredAt) &&
    lifecycleValid &&
    (record.rejectionCode === undefined ||
      providerEventRejectionCode(record.rejectionCode) !== null) &&
    (record.reconciliationFingerprint === undefined ||
      hash(record.reconciliationFingerprint) !== null) &&
    Number.isSafeInteger(record.lockVersion) &&
    (record.lockVersion as number) >= 1
  );
}
function validRefundRecord(value: unknown): value is PaymentsRefundRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    validId(record.id) &&
    validId(record.settlementId) &&
    token(record.providerKey, 64) !== null &&
    normalizePaymentsMoney({
      amountMinor: record.amountMinor,
      currency: record.currency
    }) !== null &&
    validRefundState(record.state) &&
    (record.providerRefundReference === undefined ||
      token(record.providerRefundReference, PAYMENTS_MAX_PROVIDER_REFERENCE) !==
        null)
  );
}
function validDisputeRecord(value: unknown): value is PaymentsDisputeRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    validId(record.id) &&
    validId(record.settlementId) &&
    token(record.providerKey, 64) !== null &&
    token(record.providerDisputeReference, PAYMENTS_MAX_PROVIDER_REFERENCE) !==
      null &&
    normalizePaymentsMoney({
      amountMinor: record.amountMinor,
      currency: record.currency
    }) !== null &&
    validDisputeState(record.state)
  );
}
function validSettlementRecord(
  value: unknown
): value is PaymentsSettlementRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    validId(record.id) &&
    validId(record.obligationId) &&
    validId(record.attemptId) &&
    validId(record.providerEventId) &&
    token(record.providerKey, 64) !== null &&
    normalizePaymentsMoney({
      amountMinor: record.amountMinor,
      currency: record.currency
    }) !== null &&
    (record.state === 'settled' || record.state === 'reversed') &&
    token(
      record.providerSettlementReference,
      PAYMENTS_MAX_PROVIDER_REFERENCE
    ) !== null &&
    validRecordDate(record.settledAt)
  );
}

/** Provider calls are installation-owned; repository methods must atomically persist domain state and an audit on apply only. */
export function createPaymentsService(options: PaymentsServiceOptions) {
  const clock = options.clock ?? defaultClock,
    ids = options.idFactory ?? defaultIds,
    repository = options.repository;
  const now = () => {
    try {
      return date(clock.now());
    } catch {
      return null;
    }
  };
  const nextId = () => {
    try {
      const value = ids.next();
      return validId(value) ? value : null;
    } catch {
      return null;
    }
  };
  return {
    async cancelObligation(
      input: PaymentsCancelObligationInput,
      actor: unknown
    ) {
      try {
        const meta = metadata(input),
          obligationId = validId(input.obligationId)
            ? input.obligationId
            : null,
          ownerReference = token(
            input.ownerReference,
            PAYMENTS_MAX_OWNER_REFERENCE
          ),
          lockVersion = input.lockVersion;
        if (
          !meta ||
          !obligationId ||
          !ownerReference ||
          !validActor(actor) ||
          typeof lockVersion !== 'number' ||
          !Number.isSafeInteger(lockVersion) ||
          lockVersion < 1 ||
          lockVersion > 2_147_483_646
        )
          return invalid();
        if (!repository.cancelObligation) return unavailable();
        const at = now();
        if (!at) return unavailable();
        const action = 'payments.obligation.cancel';
        const result = await repository.cancelObligation(
          { obligationId, ownerReference, lockVersion },
          audit(
            action,
            'payments_obligation',
            obligationId,
            'cancelled',
            meta.requestId,
            operationHash(action, [obligationId, ownerReference, lockVersion]),
            meta.correlationId,
            actor,
            at
          )
        );
        if (result.kind === 'not-found') return notFound();
        if (result.kind === 'changed') return changedElsewhere();
        if (result.kind !== 'applied' && result.kind !== 'replay')
          return conflict();
        if (
          !validObligationRecord(result.obligation) ||
          result.obligation.id !== obligationId ||
          result.obligation.ownerReference !== ownerReference ||
          result.obligation.state !== 'cancelled' ||
          result.obligation.lockVersion > 2_147_483_647 ||
          (result.kind === 'applied'
            ? result.obligation.lockVersion !== lockVersion + 1
            : result.obligation.lockVersion < lockVersion + 1)
        )
          return unavailable();
        return {
          ok: true as const,
          status: 200 as const,
          data: result,
          replayed: result.kind === 'replay'
        };
      } catch {
        return unavailable();
      }
    },
    async createObligation(
      input: PaymentsCreateObligationInput,
      actor: unknown
    ) {
      try {
        const money = normalizePaymentsMoney(input),
          meta = metadata(input),
          ownerReference = token(
            input.ownerReference,
            PAYMENTS_MAX_OWNER_REFERENCE
          ),
          kind =
            input.kind === 'deposit' ||
            input.kind === 'balance' ||
            input.kind === 'custom'
              ? input.kind
              : null,
          ownerRequestHash =
            input.ownerRequestHash === undefined
              ? undefined
              : hash(input.ownerRequestHash),
          provisioningDeadlineAt =
            input.provisioningDeadlineAt === undefined
              ? undefined
              : date(input.provisioningDeadlineAt),
          dueAt = input.dueAt === undefined ? undefined : date(input.dueAt),
          expiresAt =
            input.expiresAt === undefined ? undefined : date(input.expiresAt);
        if (
          !money ||
          !meta ||
          !ownerReference ||
          !kind ||
          !validActor(actor) ||
          (input.ownerRequestHash !== undefined && !ownerRequestHash) ||
          (ownerRequestHash !== undefined && !provisioningDeadlineAt) ||
          (ownerRequestHash === undefined &&
            input.provisioningDeadlineAt !== undefined) ||
          (input.dueAt !== undefined && !dueAt) ||
          (input.expiresAt !== undefined && !expiresAt) ||
          (dueAt && expiresAt && dueAt > expiresAt)
        )
          return invalid();
        const action =
            ownerRequestHash === undefined
              ? 'payments.obligation.create'
              : 'payments.obligation.provision',
          at = now(),
          id = nextId(),
          legacyTuple = [
            ownerReference,
            kind,
            money.amountMinor,
            money.currency,
            dueAt?.toISOString() ?? null,
            expiresAt?.toISOString() ?? null
          ] as const,
          requestHash = operationHash(
            action,
            ownerRequestHash === undefined
              ? legacyTuple
              : [
                  ...legacyTuple,
                  ownerRequestHash,
                  provisioningDeadlineAt!.toISOString()
                ]
          );
        if (!at || !id) return unavailable();
        const result = await repository.createObligation(
          {
            id,
            ownerReference,
            kind,
            ...money,
            ...(dueAt ? { dueAt } : {}),
            ...(expiresAt ? { expiresAt } : {}),
            ...(provisioningDeadlineAt ? { provisioningDeadlineAt } : {})
          },
          audit(
            action,
            'payments_obligation',
            id,
            'open',
            meta.requestId,
            requestHash,
            meta.correlationId,
            actor,
            at
          )
        );
        if (result.kind === 'changed-evidence') return conflict();
        if (result.kind === 'expired') return expired();
        if (
          !validObligationRecord(result.obligation) ||
          (result.kind === 'applied' && result.obligation.id !== id) ||
          (result.kind === 'applied' && result.obligation.state !== 'open') ||
          (result.kind === 'applied' &&
            (result.obligation.settledMinor !== 0 ||
              result.obligation.refundedMinor !== 0)) ||
          result.obligation.ownerReference !== ownerReference ||
          result.obligation.kind !== kind ||
          result.obligation.amountMinor !== money.amountMinor ||
          result.obligation.currency !== money.currency ||
          !optionalDateMatches(result.obligation.dueAt, dueAt) ||
          !optionalDateMatches(result.obligation.expiresAt, expiresAt)
        )
          return unavailable();
        return {
          ok: true as const,
          status: result.kind === 'applied' ? (201 as const) : (200 as const),
          data: result,
          replayed: result.kind === 'replay'
        };
      } catch {
        return unavailable();
      }
    },
    async recoverProvisionedObligation(
      input: PaymentsCreateObligationInput,
      actor: unknown
    ): Promise<PaymentsObligationRecoveryResult> {
      try {
        const money = normalizePaymentsMoney(input),
          meta = metadata(input),
          ownerReference = token(
            input.ownerReference,
            PAYMENTS_MAX_OWNER_REFERENCE
          ),
          kind =
            input.kind === 'deposit' ||
            input.kind === 'balance' ||
            input.kind === 'custom'
              ? input.kind
              : null,
          ownerRequestHash = hash(input.ownerRequestHash),
          provisioningDeadlineAt = date(input.provisioningDeadlineAt),
          dueAt = input.dueAt === undefined ? undefined : date(input.dueAt),
          expiresAt =
            input.expiresAt === undefined ? undefined : date(input.expiresAt);
        if (
          !money ||
          !meta ||
          !ownerReference ||
          !kind ||
          !ownerRequestHash ||
          !provisioningDeadlineAt ||
          !validActor(actor) ||
          (input.dueAt !== undefined && !dueAt) ||
          (input.expiresAt !== undefined && !expiresAt) ||
          (dueAt && expiresAt && dueAt > expiresAt)
        ) {
          return { kind: 'changed-evidence' };
        }
        const requestHash = operationHash('payments.obligation.provision', [
          ownerReference,
          kind,
          money.amountMinor,
          money.currency,
          dueAt?.toISOString() ?? null,
          expiresAt?.toISOString() ?? null,
          ownerRequestHash,
          provisioningDeadlineAt.toISOString()
        ]);
        if (typeof repository.recoverProvisionedObligation !== 'function')
          return { kind: 'unavailable' };
        return await repository.recoverProvisionedObligation(
          {
            ownerReference,
            kind,
            ...money,
            ...(dueAt ? { dueAt } : {}),
            ...(expiresAt ? { expiresAt } : {})
          },
          // Recovery is read-only; no wall clock is a validity dependency.
          audit(
            'payments.obligation.provision',
            'payments_obligation',
            '00000000-0000-4000-8000-000000000000',
            'open',
            meta.requestId,
            requestHash,
            meta.correlationId,
            actor,
            new Date(0)
          )
        );
      } catch {
        return { kind: 'unavailable' };
      }
    },
    async beginCollection(input: PaymentsBeginCollectionInput, actor: unknown) {
      try {
        const money = normalizePaymentsMoney(input),
          meta = metadata(input),
          obligationId = validId(input.obligationId)
            ? input.obligationId
            : null,
          providerKey = token(input.providerKey, 64),
          idempotencyKey = token(
            input.idempotencyKey,
            PAYMENTS_MAX_IDEMPOTENCY_KEY
          );
        if (
          !money ||
          !meta ||
          !obligationId ||
          !providerKey ||
          !idempotencyKey ||
          !validActor(actor)
        )
          return invalid();
        const at = now(),
          id = nextId(),
          requestHash = operationHash('payments.collection-attempt.begin', [
            obligationId,
            providerKey,
            idempotencyKey,
            money.amountMinor,
            money.currency
          ]);
        if (!at || !id) return unavailable();
        const result = await repository.beginCollection(
          { id, obligationId, providerKey, idempotencyKey, ...money },
          audit(
            'payments.collection-attempt.begin',
            'payments_collection_attempt',
            id,
            'created',
            meta.requestId,
            requestHash,
            meta.correlationId,
            actor,
            at
          )
        );
        if (result.kind === 'not-found') return notFound();
        if (result.kind !== 'applied' && result.kind !== 'replay') {
          return conflict();
        }
        if (
          !validAttemptRecord(result.attempt) ||
          (result.kind === 'applied' && result.attempt.id !== id) ||
          (result.kind === 'applied' && result.attempt.state !== 'created') ||
          (result.kind === 'applied' &&
            result.attempt.providerAttemptReference !== undefined) ||
          result.attempt.obligationId !== obligationId ||
          result.attempt.providerKey !== providerKey ||
          result.attempt.idempotencyKey !== idempotencyKey ||
          result.attempt.amountMinor !== money.amountMinor ||
          result.attempt.currency !== money.currency
        )
          return unavailable();
        return {
          ok: true as const,
          status: result.kind === 'applied' ? (201 as const) : (200 as const),
          data: result,
          replayed: result.kind === 'replay'
        };
      } catch {
        return unavailable();
      }
    },
    async attachProviderAttemptReference(
      input: PaymentsAttachProviderAttemptReferenceInput,
      actor: unknown
    ) {
      try {
        const meta = metadata(input),
          attemptId = validId(input.attemptId) ? input.attemptId : null,
          providerKey = token(input.providerKey, 64),
          providerAttemptReference = token(
            input.providerAttemptReference,
            PAYMENTS_MAX_PROVIDER_REFERENCE
          );
        if (
          !meta ||
          !attemptId ||
          !providerKey ||
          !providerAttemptReference ||
          !validActor(actor)
        )
          return invalid();
        const at = now(),
          requestHash = operationHash(
            'payments.collection-attempt.attach-provider-reference',
            [attemptId, providerKey, providerAttemptReference]
          );
        if (!at) return unavailable();
        const result = await repository.attachProviderAttemptReference(
          { attemptId, providerKey, providerAttemptReference, now: at },
          audit(
            'payments.collection-attempt.attach-provider-reference',
            'payments_collection_attempt',
            attemptId,
            'processing',
            meta.requestId,
            requestHash,
            meta.correlationId,
            actor,
            at
          )
        );
        if (result.kind === 'not-found') return notFound();
        if (result.kind !== 'applied' && result.kind !== 'replay')
          return conflict();
        if (
          !validAttemptRecord(result.attempt) ||
          (result.kind === 'applied' &&
            result.attempt.state !== 'processing') ||
          result.attempt.id !== attemptId ||
          result.attempt.providerKey !== providerKey ||
          result.attempt.providerAttemptReference !==
            providerAttemptReference ||
          result.attempt.state === 'created'
        )
          return unavailable();
        return {
          ok: true as const,
          status: 200 as const,
          data: result,
          replayed: result.kind === 'replay'
        };
      } catch {
        return unavailable();
      }
    },
    async recordProviderEvent(
      input: PaymentsRecordProviderEventInput,
      actor: unknown
    ) {
      try {
        const meta = metadata(input),
          providerKey = token(input.providerKey, 64),
          providerAttemptReference = token(
            input.providerAttemptReference,
            PAYMENTS_MAX_PROVIDER_REFERENCE
          ),
          providerEventReference = token(
            input.providerEventReference,
            PAYMENTS_MAX_PROVIDER_REFERENCE
          ),
          eventKind = token(input.eventKind, 64),
          payloadHash = hash(input.payloadHash),
          occurredAt = date(input.occurredAt),
          money = normalizePaymentsMoney(input),
          outcome =
            input.outcome === 'settled' || input.outcome === 'failed'
              ? input.outcome
              : null;
        if (
          !meta ||
          !providerKey ||
          !providerAttemptReference ||
          !providerEventReference ||
          !eventKind ||
          !payloadHash ||
          !occurredAt ||
          !money ||
          !outcome ||
          !validActor(actor)
        )
          return invalid();
        const reconciliationFingerprint =
          createPaymentsReconciliationFingerprint({
            providerKey,
            providerAttemptReference,
            outcome,
            ...money
          });
        const at = now(),
          id = nextId(),
          requestHash = operationHash('payments.provider-event.record', [
            providerKey,
            providerAttemptReference,
            providerEventReference,
            eventKind,
            payloadHash,
            occurredAt.toISOString(),
            outcome,
            money.amountMinor,
            money.currency,
            reconciliationFingerprint
          ]);
        if (!at || !id) return unavailable();
        const result = await repository.recordProviderEvent(
          {
            id,
            providerKey,
            providerEventReference,
            eventKind,
            payloadHash,
            occurredAt,
            reconciliationFingerprint
          },
          audit(
            'payments.provider-event.record',
            'payments_provider_event',
            id,
            'received',
            meta.requestId,
            requestHash,
            meta.correlationId,
            actor,
            at
          )
        );
        if (result.kind === 'changed-evidence') return conflict();
        if (
          !validProviderEventRecord(result.event) ||
          (result.kind === 'applied' && result.event.id !== id) ||
          (result.kind === 'applied' && result.event.state !== 'received') ||
          result.event.providerKey !== providerKey ||
          result.event.providerEventReference !== providerEventReference ||
          result.event.eventKind !== eventKind ||
          result.event.payloadHash !== payloadHash ||
          result.event.occurredAt.getTime() !== occurredAt.getTime() ||
          result.event.reconciliationFingerprint !== reconciliationFingerprint
        )
          return unavailable();
        return {
          ok: true as const,
          status: result.kind === 'applied' ? (201 as const) : (200 as const),
          data: result,
          replayed: result.kind === 'replay'
        };
      } catch {
        return unavailable();
      }
    },
    async rejectProviderEvent(
      input: PaymentsRejectProviderEventInput,
      actor: unknown
    ) {
      try {
        const meta = metadata(input),
          providerEventId = validId(input.providerEventId)
            ? input.providerEventId
            : null,
          rejectionCode = providerEventRejectionCode(input.rejectionCode);
        if (!meta || !providerEventId || !rejectionCode || !validActor(actor))
          return invalid();
        const at = now(),
          requestHash = operationHash('payments.provider-event.reject', [
            providerEventId,
            rejectionCode
          ]);
        if (!at) return unavailable();
        const result = await repository.rejectProviderEvent(
          { providerEventId, rejectionCode, now: at },
          audit(
            'payments.provider-event.reject',
            'payments_provider_event',
            providerEventId,
            'rejected',
            meta.requestId,
            requestHash,
            meta.correlationId,
            actor,
            at
          )
        );
        if (result.kind === 'not-found') return notFound();
        if (result.kind !== 'applied' && result.kind !== 'replay')
          return conflict();
        if (
          result.event.id !== providerEventId ||
          result.event.state !== 'rejected' ||
          result.event.rejectionCode !== rejectionCode ||
          !(result.event.reconciledAt instanceof Date) ||
          !Number.isFinite(result.event.reconciledAt.getTime())
        )
          return unavailable();
        return {
          ok: true as const,
          status: 200 as const,
          data: result,
          replayed: result.kind === 'replay'
        };
      } catch {
        return unavailable();
      }
    },
    async reconcileCollection(
      input: PaymentsReconcileCollectionInput,
      actor: unknown
    ) {
      try {
        const money = normalizePaymentsMoney(input),
          meta = metadata(input),
          attemptId = validId(input.attemptId) ? input.attemptId : null,
          providerEventId = validId(input.providerEventId)
            ? input.providerEventId
            : null,
          outcome =
            input.outcome === 'settled' || input.outcome === 'failed'
              ? input.outcome
              : null,
          providerSettlementReference =
            input.providerSettlementReference === undefined
              ? undefined
              : token(
                  input.providerSettlementReference,
                  PAYMENTS_MAX_PROVIDER_REFERENCE
                );
        if (
          !money ||
          !meta ||
          !attemptId ||
          !providerEventId ||
          !outcome ||
          !validActor(actor) ||
          (input.providerSettlementReference !== undefined &&
            !providerSettlementReference) ||
          (outcome === 'settled' && !providerSettlementReference)
        )
          return invalid();
        const at = now(),
          settlementId = outcome === 'settled' ? nextId() : undefined,
          requestHash = operationHash('payments.collection-attempt.reconcile', [
            attemptId,
            providerEventId,
            outcome,
            money.amountMinor,
            money.currency,
            providerSettlementReference ?? null
          ]);
        if (!at || (outcome === 'settled' && !settlementId))
          return unavailable();
        const result = await repository.reconcileCollection(
          {
            attemptId,
            providerEventId,
            outcome,
            ...money,
            now: at,
            ...(settlementId ? { settlementId } : {}),
            ...(providerSettlementReference
              ? { providerSettlementReference }
              : {})
          },
          audit(
            'payments.collection-attempt.reconcile',
            'payments_collection_attempt',
            attemptId,
            outcome === 'settled' ? 'settled' : 'failed',
            meta.requestId,
            requestHash,
            meta.correlationId,
            actor,
            at
          )
        );
        if (result.kind === 'not-found') return notFound();
        if (result.kind !== 'applied' && result.kind !== 'replay')
          return conflict();
        if (
          result.outcome !== outcome ||
          !validAttemptRecord(result.attempt) ||
          !validProviderEventRecord(result.event) ||
          result.attempt.id !== attemptId ||
          result.attempt.state !== outcome ||
          result.attempt.amountMinor !== money.amountMinor ||
          result.attempt.currency !== money.currency ||
          result.event.id !== providerEventId ||
          result.event.providerKey !== result.attempt.providerKey
        )
          return unavailable();
        if (
          result.event.state !== 'reconciled' ||
          result.event.rejectionCode !== undefined
        )
          return conflict();
        if (!validRecordDate(result.event.reconciledAt)) return unavailable();

        const providerAttemptReference =
          result.attempt.providerAttemptReference;
        if (
          !providerAttemptReference ||
          token(providerAttemptReference, PAYMENTS_MAX_PROVIDER_REFERENCE) ===
            null ||
          !result.event.reconciliationFingerprint
        )
          return conflict();
        const reconciliationFingerprint =
          createPaymentsReconciliationFingerprint({
            providerKey: result.attempt.providerKey,
            providerAttemptReference,
            outcome,
            ...money
          });
        if (
          result.event.reconciliationFingerprint !== reconciliationFingerprint
        )
          return conflict();

        if (outcome === 'settled') {
          if (
            !('settlement' in result) ||
            !validSettlementRecord(result.settlement)
          )
            return unavailable();
          if (
            result.settlement.attemptId !== attemptId ||
            result.settlement.providerEventId !== providerEventId ||
            result.settlement.obligationId !== result.attempt.obligationId ||
            result.settlement.providerKey !== result.attempt.providerKey ||
            result.settlement.amountMinor !== money.amountMinor ||
            result.settlement.currency !== money.currency ||
            (result.kind === 'applied' &&
              result.settlement.state !== 'settled') ||
            (result.kind === 'replay' &&
              result.settlement.state !== 'settled' &&
              result.settlement.state !== 'reversed') ||
            result.settlement.providerSettlementReference !==
              providerSettlementReference
          )
            return unavailable();
        } else if ('settlement' in result) {
          return unavailable();
        }
        return {
          ok: true as const,
          status: 200 as const,
          data: result,
          replayed: result.kind === 'replay'
        };
      } catch {
        return unavailable();
      }
    },
    async requestRefund(input: PaymentsRequestRefundInput, actor: unknown) {
      try {
        const money = normalizePaymentsMoney(input),
          meta = metadata(input),
          settlementId = validId(input.settlementId)
            ? input.settlementId
            : null,
          providerRefundReference =
            input.providerRefundReference === undefined
              ? undefined
              : token(
                  input.providerRefundReference,
                  PAYMENTS_MAX_PROVIDER_REFERENCE
                );
        if (
          !money ||
          !meta ||
          !settlementId ||
          !validActor(actor) ||
          (input.providerRefundReference !== undefined &&
            !providerRefundReference)
        )
          return invalid();
        const at = now(),
          id = nextId(),
          requestHash = operationHash('payments.refund.request', [
            settlementId,
            money.amountMinor,
            money.currency,
            providerRefundReference ?? null
          ]);
        if (!at || !id) return unavailable();
        const result = await repository.requestRefund(
          {
            id,
            settlementId,
            ...money,
            ...(providerRefundReference ? { providerRefundReference } : {})
          },
          audit(
            'payments.refund.request',
            'payments_refund',
            id,
            'requested',
            meta.requestId,
            requestHash,
            meta.correlationId,
            actor,
            at
          )
        );
        if (result.kind === 'not-found') return notFound();
        if (result.kind !== 'applied' && result.kind !== 'replay')
          return conflict();
        if (
          !validRefundRecord(result.refund) ||
          (result.kind === 'applied' && result.refund.id !== id) ||
          (result.kind === 'applied' && result.refund.state !== 'requested') ||
          result.refund.settlementId !== settlementId ||
          result.refund.amountMinor !== money.amountMinor ||
          result.refund.currency !== money.currency ||
          (result.refund.providerRefundReference !== providerRefundReference &&
            !(
              result.kind === 'replay' &&
              providerRefundReference === undefined &&
              (result.refund.state === 'succeeded' ||
                result.refund.state === 'processing' ||
                result.refund.state === 'failed' ||
                result.refund.state === 'cancelled')
            ))
        )
          return unavailable();
        return {
          ok: true as const,
          status: result.kind === 'applied' ? (201 as const) : (200 as const),
          data: result,
          replayed: result.kind === 'replay'
        };
      } catch {
        return unavailable();
      }
    },
    async recordDispute(input: PaymentsRecordDisputeInput, actor: unknown) {
      try {
        const money = normalizePaymentsMoney(input),
          meta = metadata(input),
          settlementId = validId(input.settlementId)
            ? input.settlementId
            : null,
          providerKey = token(input.providerKey, 64),
          providerDisputeReference = token(
            input.providerDisputeReference,
            PAYMENTS_MAX_PROVIDER_REFERENCE
          ),
          state =
            input.state === 'open' ||
            input.state === 'won' ||
            input.state === 'lost' ||
            input.state === 'withdrawn'
              ? input.state
              : null;
        if (
          !money ||
          !meta ||
          !settlementId ||
          !providerKey ||
          !providerDisputeReference ||
          !state ||
          !validActor(actor)
        )
          return invalid();
        const at = now(),
          id = nextId(),
          requestHash = operationHash('payments.dispute.record', [
            settlementId,
            providerKey,
            providerDisputeReference,
            state,
            money.amountMinor,
            money.currency
          ]);
        if (!at || !id) return unavailable();
        const result = await repository.recordDispute(
          {
            id,
            settlementId,
            providerKey,
            providerDisputeReference,
            state,
            ...money
          },
          audit(
            'payments.dispute.record',
            'payments_dispute',
            id,
            state,
            meta.requestId,
            requestHash,
            meta.correlationId,
            actor,
            at
          )
        );
        if (result.kind === 'not-found') return notFound();
        if (result.kind !== 'applied' && result.kind !== 'replay')
          return conflict();
        if (
          !validDisputeRecord(result.dispute) ||
          (result.kind === 'applied' &&
            state === 'open' &&
            result.dispute.id !== id) ||
          (state !== 'open' && result.dispute.state !== state) ||
          (result.kind === 'applied' &&
            state === 'open' &&
            result.dispute.state !== 'open') ||
          result.dispute.settlementId !== settlementId ||
          result.dispute.providerKey !== providerKey ||
          result.dispute.providerDisputeReference !==
            providerDisputeReference ||
          result.dispute.amountMinor !== money.amountMinor ||
          result.dispute.currency !== money.currency
        )
          return unavailable();
        return {
          ok: true as const,
          status: result.kind === 'applied' ? (201 as const) : (200 as const),
          data: result,
          replayed: result.kind === 'replay'
        };
      } catch {
        return unavailable();
      }
    }
  };
}
