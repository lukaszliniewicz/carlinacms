import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  customType,
  datetime,
  foreignKey,
  index,
  int,
  mysqlTable,
  uniqueIndex,
  varchar
} from 'drizzle-orm/mysql-core';

const asciiExact = customType<{
  data: string;
  driverData: string;
  config: { length: number };
  configRequired: true;
}>({
  dataType: ({ length }) =>
    `varchar(${length}) CHARACTER SET ascii COLLATE ascii_bin`
});
const ascii = (name: string, length: number) => asciiExact(name, { length });
const asciiFixed = customType<{
  data: string;
  driverData: string;
  config: { length: number };
  configRequired: true;
}>({
  dataType: ({ length }) =>
    `char(${length}) CHARACTER SET ascii COLLATE ascii_bin`
});
const identifier = (name: string) => varchar(name, { length: 36 });
const money = (name: string) =>
  bigint(name, { mode: 'number', unsigned: true });
const stamp = (name: string) => datetime(name, { mode: 'date', fsp: 6 });

export const paymentsObligations = mysqlTable(
  'payments_obligations',
  {
    id: identifier('id').primaryKey(),
    ownerReference: ascii('owner_reference', 120).notNull(),
    kind: ascii('kind', 16).notNull(),
    amountMinor: money('amount_minor').notNull(),
    currency: asciiFixed('currency', { length: 3 }).notNull(),
    settledMinor: money('settled_minor').notNull().default(0),
    refundedMinor: money('refunded_minor').notNull().default(0),
    state: ascii('state', 24).notNull().default('open'),
    dueAt: stamp('due_at'),
    expiresAt: stamp('expires_at'),
    lockVersion: int('lock_version', { unsigned: true }).notNull().default(1),
    createdAt: stamp('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    updatedAt: stamp('updated_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`)
  },
  (t) => [
    index('payments_obligations_owner_state_idx').on(
      t.ownerReference,
      t.state,
      t.updatedAt,
      t.id
    ),
    check(
      'payments_obligations_owner_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${t.ownerReference})) > 0`
    ),
    check(
      'payments_obligations_kind_ck',
      sql`${t.kind} IN ('deposit','balance','custom')`
    ),
    check(
      'payments_obligations_currency_ck',
      sql`${t.currency} REGEXP '^[A-Z]{3}$'`
    ),
    check(
      'payments_obligations_amount_ck',
      sql`${t.amountMinor} > 0 AND ${t.amountMinor} <= 9007199254740991 AND ${t.settledMinor} <= ${t.amountMinor} AND ${t.refundedMinor} <= ${t.settledMinor}`
    ),
    check(
      'payments_obligations_state_ck',
      sql`${t.state} IN ('open','partially-settled','settled','cancelled','expired')`
    ),
    check(
      'payments_obligations_state_amount_ck',
      sql`(${t.state} = 'open' AND ${t.settledMinor} = 0) OR (${t.state} = 'partially-settled' AND ${t.settledMinor} > 0 AND ${t.settledMinor} < ${t.amountMinor}) OR (${t.state} = 'settled' AND ${t.settledMinor} = ${t.amountMinor}) OR (${t.state} IN ('cancelled','expired') AND ${t.settledMinor} < ${t.amountMinor})`
    ),
    check(
      'payments_obligations_timestamp_ck',
      sql`${t.createdAt} <= ${t.updatedAt} AND (${t.dueAt} IS NULL OR ${t.expiresAt} IS NULL OR ${t.dueAt} <= ${t.expiresAt})`
    ),
    check('payments_obligations_lock_ck', sql`${t.lockVersion} >= 1`)
  ]
);

export const paymentsCollectionAttempts = mysqlTable(
  'payments_collection_attempts',
  {
    id: identifier('id').primaryKey(),
    obligationId: identifier('obligation_id').notNull(),
    providerKey: ascii('provider_key', 64).notNull(),
    idempotencyKey: ascii('idempotency_key', 128).notNull(),
    amountMinor: money('amount_minor').notNull(),
    currency: asciiFixed('currency', { length: 3 }).notNull(),
    state: ascii('state', 16).notNull().default('created'),
    providerAttemptReference: ascii('provider_attempt_reference', 191),
    lockVersion: int('lock_version', { unsigned: true }).notNull().default(1),
    createdAt: stamp('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    updatedAt: stamp('updated_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`)
  },
  (t) => [
    foreignKey({
      name: 'payments_attempts_obligation_fk',
      columns: [t.obligationId],
      foreignColumns: [paymentsObligations.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('payments_attempts_provider_idempotency_unique').on(
      t.providerKey,
      t.idempotencyKey
    ),
    uniqueIndex('payments_attempts_provider_reference_unique').on(
      t.providerKey,
      t.providerAttemptReference
    ),
    index('payments_attempts_obligation_state_idx').on(
      t.obligationId,
      t.state,
      t.updatedAt,
      t.id
    ),
    check(
      'payments_attempts_provider_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${t.providerKey})) > 0 AND CHAR_LENGTH(TRIM(${t.idempotencyKey})) > 0`
    ),
    check(
      'payments_attempts_currency_ck',
      sql`${t.currency} REGEXP '^[A-Z]{3}$'`
    ),
    check(
      'payments_attempts_amount_ck',
      sql`${t.amountMinor} > 0 AND ${t.amountMinor} <= 9007199254740991`
    ),
    check(
      'payments_attempts_state_ck',
      sql`${t.state} IN ('created','processing','authorized','settled','failed','cancelled')`
    ),
    check('payments_attempts_lock_ck', sql`${t.lockVersion} >= 1`),
    check(
      'payments_attempts_timestamp_ck',
      sql`${t.createdAt} <= ${t.updatedAt}`
    )
  ]
);

export const paymentsProviderEvents = mysqlTable(
  'payments_provider_events',
  {
    id: identifier('id').primaryKey(),
    providerKey: ascii('provider_key', 64).notNull(),
    providerEventReference: ascii('provider_event_reference', 191).notNull(),
    eventKind: ascii('event_kind', 64).notNull(),
    payloadHash: asciiFixed('payload_hash', { length: 64 }).notNull(),
    state: ascii('state', 16).notNull().default('received'),
    occurredAt: stamp('occurred_at').notNull(),
    reconciliationFingerprint: asciiFixed('reconciliation_fingerprint', {
      length: 64
    }),
    reconciledAt: stamp('reconciled_at'),
    rejectionCode: ascii('rejection_code', 64),
    lockVersion: int('lock_version', { unsigned: true }).notNull().default(1),
    receivedAt: stamp('received_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    updatedAt: stamp('updated_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`)
  },
  (t) => [
    uniqueIndex('payments_provider_events_provider_reference_unique').on(
      t.providerKey,
      t.providerEventReference
    ),
    index('payments_provider_events_state_received_idx').on(
      t.state,
      t.receivedAt,
      t.id
    ),
    check(
      'payments_provider_events_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${t.providerKey})) > 0 AND CHAR_LENGTH(TRIM(${t.providerEventReference})) > 0 AND CHAR_LENGTH(TRIM(${t.eventKind})) > 0`
    ),
    check(
      'payments_provider_events_hash_ck',
      sql`${t.payloadHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'payments_provider_events_reconciliation_fingerprint_ck',
      sql`${t.reconciliationFingerprint} IS NULL OR ${t.reconciliationFingerprint} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'payments_provider_events_state_ck',
      sql`${t.state} IN ('received','reconciled','rejected')`
    ),
    check(
      'payments_provider_events_lifecycle_ck',
      sql`(${t.state} = 'received' AND ${t.reconciledAt} IS NULL AND ${t.rejectionCode} IS NULL) OR (${t.state} = 'reconciled' AND ${t.reconciledAt} IS NOT NULL AND ${t.rejectionCode} IS NULL) OR (${t.state} = 'rejected' AND ${t.reconciledAt} IS NOT NULL AND ${t.rejectionCode} IS NOT NULL)`
    ),
    check('payments_provider_events_lock_ck', sql`${t.lockVersion} >= 1`),
    check(
      'payments_provider_events_timestamp_ck',
      sql`${t.receivedAt} <= ${t.updatedAt}`
    )
  ]
);

export const paymentsSettlements = mysqlTable(
  'payments_settlements',
  {
    id: identifier('id').primaryKey(),
    obligationId: identifier('obligation_id').notNull(),
    attemptId: identifier('attempt_id').notNull(),
    providerEventId: identifier('provider_event_id').notNull(),
    providerKey: ascii('provider_key', 64).notNull(),
    amountMinor: money('amount_minor').notNull(),
    currency: asciiFixed('currency', { length: 3 }).notNull(),
    state: ascii('state', 16).notNull().default('settled'),
    providerSettlementReference: ascii(
      'provider_settlement_reference',
      191
    ).notNull(),
    settledAt: stamp('settled_at').notNull(),
    reversedAt: stamp('reversed_at'),
    createdAt: stamp('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`)
  },
  (t) => [
    foreignKey({
      name: 'payments_settlements_obligation_fk',
      columns: [t.obligationId],
      foreignColumns: [paymentsObligations.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'payments_settlements_attempt_fk',
      columns: [t.attemptId],
      foreignColumns: [paymentsCollectionAttempts.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'payments_settlements_event_fk',
      columns: [t.providerEventId],
      foreignColumns: [paymentsProviderEvents.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('payments_settlements_attempt_unique').on(t.attemptId),
    uniqueIndex('payments_settlements_event_unique').on(t.providerEventId),
    uniqueIndex('payments_settlements_provider_reference_unique').on(
      t.providerKey,
      t.providerSettlementReference
    ),
    index('payments_settlements_obligation_idx').on(
      t.obligationId,
      t.settledAt,
      t.id
    ),
    check(
      'payments_settlements_currency_ck',
      sql`${t.currency} REGEXP '^[A-Z]{3}$'`
    ),
    check(
      'payments_settlements_provider_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${t.providerKey})) > 0 AND CHAR_LENGTH(TRIM(${t.providerSettlementReference})) > 0`
    ),
    check(
      'payments_settlements_amount_ck',
      sql`${t.amountMinor} > 0 AND ${t.amountMinor} <= 9007199254740991`
    ),
    check(
      'payments_settlements_state_ck',
      sql`${t.state} IN ('settled','reversed')`
    ),
    check(
      'payments_settlements_lifecycle_ck',
      sql`(${t.state} = 'settled' AND ${t.reversedAt} IS NULL) OR (${t.state} = 'reversed' AND ${t.reversedAt} IS NOT NULL AND ${t.reversedAt} >= ${t.settledAt})`
    )
  ]
);

export const paymentsRefunds = mysqlTable(
  'payments_refunds',
  {
    id: identifier('id').primaryKey(),
    settlementId: identifier('settlement_id').notNull(),
    providerKey: ascii('provider_key', 64).notNull(),
    amountMinor: money('amount_minor').notNull(),
    currency: asciiFixed('currency', { length: 3 }).notNull(),
    state: ascii('state', 16).notNull().default('requested'),
    providerRefundReference: ascii('provider_refund_reference', 191),
    requestId: ascii('request_id', 128).notNull(),
    requestedAt: stamp('requested_at').notNull(),
    updatedAt: stamp('updated_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`)
  },
  (t) => [
    foreignKey({
      name: 'payments_refunds_settlement_fk',
      columns: [t.settlementId],
      foreignColumns: [paymentsSettlements.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('payments_refunds_request_unique').on(t.requestId),
    uniqueIndex('payments_refunds_provider_reference_unique').on(
      t.providerKey,
      t.providerRefundReference
    ),
    index('payments_refunds_settlement_state_idx').on(
      t.settlementId,
      t.state,
      t.id
    ),
    check(
      'payments_refunds_provider_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${t.providerKey})) > 0 AND (${t.providerRefundReference} IS NULL OR CHAR_LENGTH(TRIM(${t.providerRefundReference})) > 0)`
    ),
    check(
      'payments_refunds_currency_ck',
      sql`${t.currency} REGEXP '^[A-Z]{3}$'`
    ),
    check(
      'payments_refunds_amount_ck',
      sql`${t.amountMinor} > 0 AND ${t.amountMinor} <= 9007199254740991`
    ),
    check(
      'payments_refunds_state_ck',
      sql`${t.state} IN ('requested','processing','succeeded','failed','cancelled')`
    ),
    check(
      'payments_refunds_timestamp_ck',
      sql`${t.requestedAt} <= ${t.updatedAt}`
    )
  ]
);

export const paymentsDisputes = mysqlTable(
  'payments_disputes',
  {
    id: identifier('id').primaryKey(),
    settlementId: identifier('settlement_id').notNull(),
    providerKey: ascii('provider_key', 64).notNull(),
    providerDisputeReference: ascii(
      'provider_dispute_reference',
      191
    ).notNull(),
    amountMinor: money('amount_minor').notNull(),
    currency: asciiFixed('currency', { length: 3 }).notNull(),
    state: ascii('state', 16).notNull(),
    openedAt: stamp('opened_at').notNull(),
    resolvedAt: stamp('resolved_at'),
    lockVersion: int('lock_version', { unsigned: true }).notNull().default(1)
  },
  (t) => [
    foreignKey({
      name: 'payments_disputes_settlement_fk',
      columns: [t.settlementId],
      foreignColumns: [paymentsSettlements.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('payments_disputes_provider_reference_unique').on(
      t.providerKey,
      t.providerDisputeReference
    ),
    index('payments_disputes_settlement_idx').on(t.settlementId),
    check(
      'payments_disputes_provider_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${t.providerKey})) > 0 AND CHAR_LENGTH(TRIM(${t.providerDisputeReference})) > 0`
    ),
    check(
      'payments_disputes_currency_ck',
      sql`${t.currency} REGEXP '^[A-Z]{3}$'`
    ),
    check(
      'payments_disputes_amount_ck',
      sql`${t.amountMinor} > 0 AND ${t.amountMinor} <= 9007199254740991`
    ),
    check(
      'payments_disputes_state_ck',
      sql`${t.state} IN ('open','won','lost','withdrawn')`
    ),
    check(
      'payments_disputes_lifecycle_ck',
      sql`(${t.state} = 'open' AND ${t.resolvedAt} IS NULL) OR (${t.state} IN ('won','lost','withdrawn') AND ${t.resolvedAt} IS NOT NULL AND ${t.resolvedAt} >= ${t.openedAt})`
    ),
    check('payments_disputes_lock_ck', sql`${t.lockVersion} >= 1`)
  ]
);

export const paymentsTransitionAudits = mysqlTable(
  'payments_transition_audits',
  {
    id: identifier('id').primaryKey(),
    requestId: ascii('request_id', 128).notNull(),
    requestHash: asciiFixed('request_hash', { length: 64 }).notNull(),
    action: ascii('action', 96).notNull(),
    entityType: ascii('entity_type', 48).notNull(),
    entityId: identifier('entity_id').notNull(),
    previousState: ascii('previous_state', 24),
    nextState: ascii('next_state', 24).notNull(),
    correlationId: ascii('correlation_id', 128).notNull(),
    actorKind: ascii('actor_kind', 16).notNull(),
    actorReference: ascii('actor_reference', 120).notNull(),
    occurredAt: stamp('occurred_at').notNull()
  },
  (t) => [
    uniqueIndex('payments_audits_request_unique').on(t.requestId),
    index('payments_audits_entity_idx').on(
      t.entityType,
      t.entityId,
      t.occurredAt
    ),
    check(
      'payments_audits_hash_ck',
      sql`${t.requestHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'payments_audits_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${t.action})) > 0 AND CHAR_LENGTH(TRIM(${t.entityType})) > 0 AND CHAR_LENGTH(TRIM(${t.entityId})) > 0 AND CHAR_LENGTH(TRIM(${t.correlationId})) > 0`
    ),
    check(
      'payments_audits_actor_kind_ck',
      sql`${t.actorKind} IN ('system','admin')`
    )
  ]
);
