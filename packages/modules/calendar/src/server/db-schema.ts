import { sql } from 'drizzle-orm';
import {
  check,
  customType,
  date,
  datetime,
  foreignKey,
  index,
  int,
  mysqlTable,
  uniqueIndex,
  varchar
} from 'drizzle-orm/mysql-core';

const exactToken = customType<{
  data: string;
  driverData: string;
  config: { length: number };
  configRequired: true;
}>({
  dataType: ({ length }) =>
    `varchar(${length}) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin`
});
const exactAscii = customType<{
  data: string;
  driverData: string;
  config: { length: number };
  configRequired: true;
}>({
  dataType: ({ length }) =>
    `varchar(${length}) CHARACTER SET ascii COLLATE ascii_bin`
});
const exactAsciiFixed = customType<{
  data: string;
  driverData: string;
  config: { length: number };
  configRequired: true;
}>({
  dataType: ({ length }) =>
    `char(${length}) CHARACTER SET ascii COLLATE ascii_bin`
});
const privateText = customType<{ data: string; driverData: string }>({
  dataType: () => 'text CHARACTER SET utf8mb4 COLLATE utf8mb4_bin'
});
const stamp = (name: string) => datetime(name, { mode: 'date', fsp: 6 });
const hash = (name: string) => exactAsciiFixed(name, { length: 64 });

export const calendarConnections = mysqlTable(
  'calendar_connections',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    code: exactToken('code', { length: 64 }).notNull(),
    label: varchar('label', { length: 255 }).notNull(),
    providerKey: exactAscii('provider_key', { length: 64 }).notNull(),
    providerCalendarKey: hash('provider_calendar_key').notNull(),
    credentialReference: exactAscii('credential_reference', {
      length: 128
    }).notNull(),
    resourceReference: exactToken('resource_reference', {
      length: 120
    }).notNull(),
    direction: exactAscii('direction', { length: 16 }).notNull(),
    timezone: exactAscii('timezone', { length: 64 }).notNull(),
    state: exactAscii('state', { length: 16 }).notNull().default('active'),
    stalenessThresholdSeconds: int('staleness_threshold_seconds', {
      unsigned: true
    }).notNull(),
    lockVersion: int('lock_version', { unsigned: true }).notNull().default(1),
    createdAt: stamp('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    updatedAt: stamp('updated_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    revokedAt: stamp('revoked_at')
  },
  (table) => [
    uniqueIndex('calendar_connections_code_unique').on(table.code),
    uniqueIndex('calendar_connections_provider_unique').on(
      table.providerKey,
      table.providerCalendarKey,
      table.resourceReference
    ),
    index('calendar_connections_state_updated_idx').on(
      table.state,
      table.updatedAt,
      table.id
    ),
    index('calendar_connections_resource_idx').on(
      table.resourceReference,
      table.state,
      table.id
    ),
    check(
      'calendar_connections_code_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.code})) > 0`
    ),
    check(
      'calendar_connections_label_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.label})) > 0`
    ),
    check(
      'calendar_connections_provider_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.providerKey})) > 0`
    ),
    check(
      'calendar_connections_calendar_key_ck',
      sql`${table.providerCalendarKey} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'calendar_connections_credential_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.credentialReference})) > 0`
    ),
    check(
      'calendar_connections_resource_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.resourceReference})) > 0`
    ),
    check(
      'calendar_connections_direction_ck',
      sql`${table.direction} IN ('import', 'export', 'bidirectional')`
    ),
    check(
      'calendar_connections_timezone_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.timezone})) > 0`
    ),
    check(
      'calendar_connections_state_ck',
      sql`${table.state} IN ('active', 'paused', 'revoked')`
    ),
    check(
      'calendar_connections_staleness_ck',
      sql`${table.stalenessThresholdSeconds} BETWEEN 300 AND 2592000`
    ),
    check('calendar_connections_lock_ck', sql`${table.lockVersion} >= 1`),
    check(
      'calendar_connections_revoke_ck',
      sql`(${table.state} = 'revoked' AND ${table.revokedAt} IS NOT NULL) OR (${table.state} <> 'revoked' AND ${table.revokedAt} IS NULL)`
    )
  ]
);

export const calendarSyncStates = mysqlTable(
  'calendar_sync_states',
  {
    connectionId: varchar('connection_id', { length: 36 }).primaryKey(),
    status: exactAscii('status', { length: 16 })
      .notNull()
      .default('never-synced'),
    cursorKeyId: exactAscii('cursor_key_id', { length: 64 }),
    cursorCiphertext: privateText('cursor_ciphertext'),
    cursorFingerprint: hash('cursor_fingerprint'),
    consecutiveFailures: int('consecutive_failures', { unsigned: true })
      .notNull()
      .default(0),
    lastFullSyncAt: stamp('last_full_sync_at'),
    lastIncrementalSyncAt: stamp('last_incremental_sync_at'),
    lastAttemptAt: stamp('last_attempt_at'),
    lastSuccessAt: stamp('last_success_at'),
    nextReconcileAt: stamp('next_reconcile_at'),
    lastErrorCode: exactAscii('last_error_code', { length: 128 }),
    lockVersion: int('lock_version', { unsigned: true }).notNull().default(1),
    updatedAt: stamp('updated_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`)
  },
  (table) => [
    foreignKey({
      name: 'calendar_sync_states_connection_fk',
      columns: [table.connectionId],
      foreignColumns: [calendarConnections.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    index('calendar_sync_states_status_reconcile_idx').on(
      table.status,
      table.nextReconcileAt,
      table.connectionId
    ),
    check(
      'calendar_sync_states_status_ck',
      sql`${table.status} IN ('never-synced', 'running', 'healthy', 'stale', 'error')`
    ),
    check(
      'calendar_sync_states_cursor_pair_ck',
      sql`(${table.cursorKeyId} IS NULL AND ${table.cursorCiphertext} IS NULL AND ${table.cursorFingerprint} IS NULL) OR (${table.cursorKeyId} IS NOT NULL AND CHAR_LENGTH(TRIM(${table.cursorKeyId})) > 0 AND ${table.cursorCiphertext} IS NOT NULL AND CHAR_LENGTH(${table.cursorCiphertext}) > 0 AND ${table.cursorFingerprint} REGEXP '^[0-9a-f]{64}$')`
    ),
    check(
      'calendar_sync_states_error_pair_ck',
      sql`(${table.status} = 'error' AND ${table.lastErrorCode} IS NOT NULL) OR (${table.status} <> 'error')`
    ),
    check(
      'calendar_sync_states_failures_ck',
      sql`${table.consecutiveFailures} <= 1000000`
    ),
    check('calendar_sync_states_lock_ck', sql`${table.lockVersion} >= 1`)
  ]
);

export const calendarEvents = mysqlTable(
  'calendar_events',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    connectionId: varchar('connection_id', { length: 36 }).notNull(),
    providerEventKey: hash('provider_event_key').notNull(),
    providerEventKeyId: exactAscii('provider_event_key_id', {
      length: 64
    }).notNull(),
    providerEventCiphertext: privateText('provider_event_ciphertext').notNull(),
    providerEventFingerprint: hash('provider_event_fingerprint').notNull(),
    iCalendarUidKeyId: exactAscii('ical_uid_key_id', { length: 64 }),
    iCalendarUidCiphertext: privateText('ical_uid_ciphertext'),
    iCalendarUidFingerprint: hash('ical_uid_fingerprint'),
    providerEtagKeyId: exactAscii('provider_etag_key_id', { length: 64 }),
    providerEtagCiphertext: privateText('provider_etag_ciphertext'),
    providerEtagFingerprint: hash('provider_etag_fingerprint'),
    recurrenceKey: hash('recurrence_key'),
    sequence: int('sequence', { unsigned: true }).notNull().default(0),
    state: exactAscii('state', { length: 16 }).notNull(),
    origin: exactAscii('origin', { length: 16 }).notNull(),
    startDate: date('start_date', { mode: 'string' }).notNull(),
    endDate: date('end_date', { mode: 'string' }).notNull(),
    observedAt: stamp('observed_at').notNull(),
    evidenceHash: hash('evidence_hash').notNull(),
    sourceRevision: int('source_revision', { unsigned: true }).notNull(),
    constraintDeliveryState: exactAscii('constraint_delivery_state', {
      length: 16
    })
      .notNull()
      .default('pending'),
    constraintReference: exactToken('constraint_reference', { length: 120 }),
    constraintConsumerVersion: int('constraint_consumer_version', {
      unsigned: true
    }),
    constraintErrorCode: exactAscii('constraint_error_code', { length: 128 }),
    lockVersion: int('lock_version', { unsigned: true }).notNull().default(1),
    createdAt: stamp('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    updatedAt: stamp('updated_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`)
  },
  (table) => [
    foreignKey({
      name: 'calendar_events_connection_fk',
      columns: [table.connectionId],
      foreignColumns: [calendarConnections.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('calendar_events_connection_provider_unique').on(
      table.connectionId,
      table.providerEventKey
    ),
    index('calendar_events_connection_dates_idx').on(
      table.connectionId,
      table.state,
      table.startDate,
      table.endDate,
      table.id
    ),
    index('calendar_events_constraint_delivery_idx').on(
      table.constraintDeliveryState,
      table.updatedAt,
      table.id
    ),
    check(
      'calendar_events_provider_envelope_ck',
      sql`CHAR_LENGTH(TRIM(${table.providerEventKeyId})) > 0 AND CHAR_LENGTH(${table.providerEventCiphertext}) > 0 AND ${table.providerEventFingerprint} REGEXP '^[0-9a-f]{64}$' AND ${table.providerEventKey} = ${table.providerEventFingerprint}`
    ),
    check(
      'calendar_events_uid_pair_ck',
      sql`(${table.iCalendarUidKeyId} IS NULL AND ${table.iCalendarUidCiphertext} IS NULL AND ${table.iCalendarUidFingerprint} IS NULL) OR (${table.iCalendarUidKeyId} IS NOT NULL AND CHAR_LENGTH(TRIM(${table.iCalendarUidKeyId})) > 0 AND ${table.iCalendarUidCiphertext} IS NOT NULL AND CHAR_LENGTH(${table.iCalendarUidCiphertext}) > 0 AND ${table.iCalendarUidFingerprint} REGEXP '^[0-9a-f]{64}$')`
    ),
    check(
      'calendar_events_etag_pair_ck',
      sql`(${table.providerEtagKeyId} IS NULL AND ${table.providerEtagCiphertext} IS NULL AND ${table.providerEtagFingerprint} IS NULL) OR (${table.providerEtagKeyId} IS NOT NULL AND CHAR_LENGTH(TRIM(${table.providerEtagKeyId})) > 0 AND ${table.providerEtagCiphertext} IS NOT NULL AND CHAR_LENGTH(${table.providerEtagCiphertext}) > 0 AND ${table.providerEtagFingerprint} REGEXP '^[0-9a-f]{64}$')`
    ),
    check(
      'calendar_events_recurrence_key_ck',
      sql`${table.recurrenceKey} IS NULL OR ${table.recurrenceKey} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'calendar_events_state_ck',
      sql`${table.state} IN ('active', 'cancelled')`
    ),
    check(
      'calendar_events_origin_ck',
      sql`${table.origin} IN ('remote', 'carlinacms')`
    ),
    check(
      'calendar_events_dates_ck',
      sql`${table.endDate} > ${table.startDate}`
    ),
    check(
      'calendar_events_evidence_hash_ck',
      sql`${table.evidenceHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check('calendar_events_revision_ck', sql`${table.sourceRevision} >= 1`),
    check(
      'calendar_events_constraint_state_ck',
      sql`${table.constraintDeliveryState} IN ('pending', 'applied', 'ignored-stale', 'suppressed', 'error')`
    ),
    check(
      'calendar_events_constraint_evidence_ck',
      sql`(${table.constraintDeliveryState} IN ('pending', 'suppressed') AND ${table.constraintReference} IS NULL AND ${table.constraintConsumerVersion} IS NULL AND ${table.constraintErrorCode} IS NULL) OR (${table.constraintDeliveryState} IN ('applied', 'ignored-stale') AND ${table.constraintReference} IS NOT NULL AND ${table.constraintConsumerVersion} >= 1 AND ${table.constraintErrorCode} IS NULL) OR (${table.constraintDeliveryState} = 'error' AND ${table.constraintReference} IS NULL AND ${table.constraintConsumerVersion} IS NULL AND ${table.constraintErrorCode} IS NOT NULL)`
    ),
    check('calendar_events_lock_ck', sql`${table.lockVersion} >= 1`)
  ]
);

export const calendarPublications = mysqlTable(
  'calendar_publications',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    connectionId: varchar('connection_id', { length: 36 }).notNull(),
    publicationKeyHash: hash('publication_key_hash').notNull(),
    sourceRevision: int('source_revision', { unsigned: true }).notNull(),
    state: exactAscii('state', { length: 16 }).notNull(),
    evidenceHash: hash('evidence_hash').notNull(),
    startDate: date('start_date', { mode: 'string' }),
    endDate: date('end_date', { mode: 'string' }),
    providerEventKeyId: exactAscii('provider_event_key_id', { length: 64 }),
    providerEventCiphertext: privateText('provider_event_ciphertext'),
    providerEventFingerprint: hash('provider_event_fingerprint'),
    providerEtagKeyId: exactAscii('provider_etag_key_id', { length: 64 }),
    providerEtagCiphertext: privateText('provider_etag_ciphertext'),
    providerEtagFingerprint: hash('provider_etag_fingerprint'),
    lastPublishedAt: stamp('last_published_at').notNull(),
    lastObservedAt: stamp('last_observed_at').notNull(),
    lockVersion: int('lock_version', { unsigned: true }).notNull().default(1),
    createdAt: stamp('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    updatedAt: stamp('updated_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`)
  },
  (table) => [
    foreignKey({
      name: 'calendar_publications_connection_fk',
      columns: [table.connectionId],
      foreignColumns: [calendarConnections.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('calendar_publications_connection_key_unique').on(
      table.connectionId,
      table.publicationKeyHash
    ),
    index('calendar_publications_connection_state_idx').on(
      table.connectionId,
      table.state,
      table.updatedAt,
      table.id
    ),
    check(
      'calendar_publications_key_hash_ck',
      sql`${table.publicationKeyHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'calendar_publications_revision_ck',
      sql`${table.sourceRevision} >= 1`
    ),
    check(
      'calendar_publications_state_ck',
      sql`${table.state} IN ('active', 'cancelled')`
    ),
    check(
      'calendar_publications_evidence_hash_ck',
      sql`${table.evidenceHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'calendar_publications_dates_ck',
      sql`(${table.startDate} IS NULL AND ${table.endDate} IS NULL) OR (${table.startDate} IS NOT NULL AND ${table.endDate} IS NOT NULL AND ${table.startDate} >= '1000-01-01' AND LAST_DAY(${table.startDate}) IS NOT NULL AND DAY(${table.startDate}) BETWEEN 1 AND DAY(LAST_DAY(${table.startDate})) AND LAST_DAY(${table.endDate}) IS NOT NULL AND DAY(${table.endDate}) BETWEEN 1 AND DAY(LAST_DAY(${table.endDate})) AND ${table.endDate} > ${table.startDate})`
    ),
    check(
      'calendar_publications_provider_pair_ck',
      sql`(${table.providerEventKeyId} IS NULL AND ${table.providerEventCiphertext} IS NULL AND ${table.providerEventFingerprint} IS NULL) OR (${table.providerEventKeyId} IS NOT NULL AND CHAR_LENGTH(TRIM(${table.providerEventKeyId})) > 0 AND ${table.providerEventCiphertext} IS NOT NULL AND CHAR_LENGTH(${table.providerEventCiphertext}) > 0 AND ${table.providerEventFingerprint} REGEXP '^[0-9a-f]{64}$')`
    ),
    check(
      'calendar_publications_etag_pair_ck',
      sql`(${table.providerEtagKeyId} IS NULL AND ${table.providerEtagCiphertext} IS NULL AND ${table.providerEtagFingerprint} IS NULL) OR (${table.providerEtagKeyId} IS NOT NULL AND CHAR_LENGTH(TRIM(${table.providerEtagKeyId})) > 0 AND ${table.providerEtagCiphertext} IS NOT NULL AND CHAR_LENGTH(${table.providerEtagCiphertext}) > 0 AND ${table.providerEtagFingerprint} REGEXP '^[0-9a-f]{64}$')`
    ),
    check(
      'calendar_publications_times_ck',
      sql`${table.lastObservedAt} >= ${table.lastPublishedAt}`
    ),
    check('calendar_publications_lock_ck', sql`${table.lockVersion} >= 1`)
  ]
);

export const calendarCommandReceipts = mysqlTable(
  'calendar_command_receipts',
  {
    requestId: exactToken('request_id', { length: 128 }).primaryKey(),
    requestHash: hash('request_hash').notNull(),
    action: exactAscii('action', { length: 128 }).notNull(),
    entityType: exactAscii('entity_type', { length: 64 }).notNull(),
    entityId: varchar('entity_id', { length: 36 }).notNull(),
    outcome: exactAscii('outcome', { length: 32 }).notNull(),
    createdAt: stamp('created_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`)
  },
  (table) => [
    index('calendar_command_receipts_entity_idx').on(
      table.entityType,
      table.entityId,
      table.createdAt
    ),
    check(
      'calendar_command_receipts_request_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.requestId})) > 0`
    ),
    check(
      'calendar_command_receipts_hash_ck',
      sql`${table.requestHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'calendar_command_receipts_action_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.action})) > 0`
    ),
    check(
      'calendar_command_receipts_entity_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.entityType})) > 0`
    ),
    check(
      'calendar_command_receipts_outcome_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.outcome})) > 0`
    )
  ]
);

export const calendarTransitionAudits = mysqlTable(
  'calendar_transition_audits',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    action: exactAscii('action', { length: 128 }).notNull(),
    entityType: exactAscii('entity_type', { length: 64 }).notNull(),
    entityId: varchar('entity_id', { length: 36 }).notNull(),
    previousState: exactAscii('previous_state', { length: 32 }),
    nextState: exactAscii('next_state', { length: 32 }).notNull(),
    requestId: exactToken('request_id', { length: 128 }).notNull(),
    requestHash: hash('request_hash').notNull(),
    correlationId: exactToken('correlation_id', { length: 128 }).notNull(),
    actorKind: exactAscii('actor_kind', { length: 16 }).notNull(),
    actorId: exactToken('actor_id', { length: 128 }).notNull(),
    entityVersion: int('entity_version', { unsigned: true }).notNull(),
    occurredAt: stamp('occurred_at').notNull()
  },
  (table) => [
    uniqueIndex('calendar_transition_audits_request_action_unique').on(
      table.requestId,
      table.action
    ),
    index('calendar_transition_audits_entity_idx').on(
      table.entityType,
      table.entityId,
      table.occurredAt,
      table.id
    ),
    check(
      'calendar_transition_audits_action_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.action})) > 0`
    ),
    check(
      'calendar_transition_audits_entity_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.entityType})) > 0`
    ),
    check(
      'calendar_transition_audits_hash_ck',
      sql`${table.requestHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'calendar_transition_audits_actor_kind_ck',
      sql`${table.actorKind} IN ('admin', 'system')`
    ),
    check(
      'calendar_transition_audits_version_ck',
      sql`${table.entityVersion} >= 1`
    )
  ]
);
