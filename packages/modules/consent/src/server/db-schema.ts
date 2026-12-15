import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  customType,
  datetime,
  foreignKey,
  index,
  int,
  longtext,
  mysqlTable,
  primaryKey,
  uniqueIndex,
  varchar
} from 'drizzle-orm/mysql-core';
import {
  siteLocales,
  timestamps
} from '@carlinacms/sveltekit/server/db/schema/core';

/** Canonical machine codes and hashes compare byte-for-byte. */
const canonicalCode = customType<{
  data: string;
  driverData: string;
  config: { length: number };
  configRequired: true;
}>({
  dataType: ({ length }) =>
    `varchar(${length}) CHARACTER SET ascii COLLATE ascii_bin`
});

/** Opaque IDs are case-exact but may contain installation-defined Unicode. */
const opaqueIdentifier = customType<{
  data: string;
  driverData: string;
  config: { length: number };
  configRequired: true;
}>({
  dataType: ({ length }) =>
    `varchar(${length}) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin`
});

const snapshotHash = (name: string) => canonicalCode(name, { length: 64 });
const code128 = (name: string) => canonicalCode(name, { length: 128 });
const code64 = (name: string) => canonicalCode(name, { length: 64 });
const code32 = (name: string) => canonicalCode(name, { length: 32 });

export const consentDocuments = mysqlTable(
  'consent_documents',
  {
    id: varchar('id', { length: 36 }).notNull(),
    code: code128('code').notNull(),
    kind: canonicalCode('kind', { length: 24 }).notNull(),
    enabled: boolean('enabled').notNull().default(true),
    lockVersion: int('lock_version').notNull().default(1),
    ...timestamps
  },
  (table) => [
    primaryKey({ name: 'consent_documents_pk', columns: [table.id] }),
    uniqueIndex('consent_documents_code_unique').on(table.code),
    index('consent_documents_kind_enabled_idx').on(table.kind, table.enabled),
    check(
      'consent_documents_code_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.code})) > 0`
    ),
    check(
      'consent_documents_code_format_ck',
      sql`${table.code} REGEXP '^[a-z][a-z0-9-]{0,127}$'`
    ),
    check(
      'consent_documents_kind_ck',
      sql`${table.kind} IN ('terms', 'privacy-notice', 'purpose-notice', 'other')`
    )
  ]
);

export const consentDocumentVersions = mysqlTable(
  'consent_document_versions',
  {
    id: varchar('id', { length: 36 }).notNull(),
    documentId: varchar('document_id', { length: 36 }).notNull(),
    versionLabel: code64('version_label').notNull(),
    state: canonicalCode('state', { length: 16 }).notNull().default('draft'),
    effectiveAt: datetime('effective_at', { fsp: 3, mode: 'date' }),
    publishedAt: datetime('published_at', { fsp: 3, mode: 'date' }),
    publishedBy: opaqueIdentifier('published_by', { length: 120 }),
    lockVersion: int('lock_version').notNull().default(1),
    ...timestamps
  },
  (table) => [
    primaryKey({ name: 'consent_document_versions_pk', columns: [table.id] }),
    foreignKey({
      name: 'consent_document_versions_document_fk',
      columns: [table.documentId],
      foreignColumns: [consentDocuments.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('consent_document_versions_document_version_unique').on(
      table.documentId,
      table.versionLabel
    ),
    index('consent_document_versions_document_state_idx').on(
      table.documentId,
      table.state,
      table.id
    ),
    index('consent_document_versions_state_effective_idx').on(
      table.state,
      table.effectiveAt
    ),
    check(
      'consent_document_versions_version_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.versionLabel})) > 0`
    ),
    check(
      'consent_document_versions_state_ck',
      sql`${table.state} IN ('draft', 'published', 'retired')`
    ),
    check(
      'consent_document_versions_publishing_ck',
      sql`(${table.state} = 'draft' AND ${table.publishedAt} IS NULL AND ${table.publishedBy} IS NULL)
        OR (${table.state} IN ('published', 'retired') AND ${table.publishedAt} IS NOT NULL AND ${table.publishedBy} IS NOT NULL)`
    ),
    check(
      'consent_document_versions_effective_ck',
      sql`${table.effectiveAt} IS NULL OR ${table.publishedAt} IS NULL OR ${table.effectiveAt} >= ${table.publishedAt}`
    )
  ]
);

export const consentDocumentLocalizations = mysqlTable(
  'consent_document_localizations',
  {
    id: varchar('id', { length: 36 }).notNull(),
    versionId: varchar('version_id', { length: 36 }).notNull(),
    locale: varchar('locale', { length: 35 }).notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    bodyHtml: longtext('body_html').notNull(),
    contentHash: snapshotHash('content_hash').notNull(),
    lockVersion: int('lock_version').notNull().default(1),
    ...timestamps
  },
  (table) => [
    primaryKey({
      name: 'consent_document_localizations_pk',
      columns: [table.id]
    }),
    foreignKey({
      name: 'consent_document_localizations_version_fk',
      columns: [table.versionId],
      foreignColumns: [consentDocumentVersions.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'consent_document_localizations_locale_fk',
      columns: [table.locale],
      foreignColumns: [siteLocales.code]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('consent_document_localizations_version_locale_unique').on(
      table.versionId,
      table.locale
    ),
    index('consent_document_localizations_version_idx').on(table.versionId),
    index('consent_document_localizations_locale_idx').on(table.locale),
    check(
      'consent_document_localizations_title_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.title})) > 0`
    ),
    check(
      'consent_document_localizations_body_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.bodyHtml})) > 0`
    ),
    check(
      'consent_document_localizations_hash_ck',
      sql`${table.contentHash} REGEXP '^[0-9a-f]{64}$'`
    )
  ]
);

export const consentPurposes = mysqlTable(
  'consent_purposes',
  {
    id: varchar('id', { length: 36 }).notNull(),
    code: code128('code').notNull(),
    categoryCode: code64('category_code').notNull(),
    policyCode: code64('policy_code').notNull(),
    labelMessageKey: code128('label_message_key').notNull(),
    descriptionMessageKey: code128('description_message_key'),
    active: boolean('active').notNull().default(true),
    sortOrder: int('sort_order').notNull().default(0),
    lockVersion: int('lock_version').notNull().default(1),
    ...timestamps
  },
  (table) => [
    primaryKey({ name: 'consent_purposes_pk', columns: [table.id] }),
    uniqueIndex('consent_purposes_code_unique').on(table.code),
    index('consent_purposes_active_order_idx').on(
      table.active,
      table.sortOrder,
      table.id
    ),
    index('consent_purposes_category_policy_idx').on(
      table.categoryCode,
      table.policyCode
    ),
    check(
      'consent_purposes_code_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.code})) > 0`
    ),
    check(
      'consent_purposes_code_format_ck',
      sql`${table.code} REGEXP '^[a-z][a-z0-9-]{0,127}$'`
    ),
    check(
      'consent_purposes_category_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.categoryCode})) > 0`
    ),
    check(
      'consent_purposes_policy_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.policyCode})) > 0`
    ),
    check(
      'consent_purposes_label_key_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.labelMessageKey})) > 0`
    )
  ]
);

export const consentSubjects = mysqlTable(
  'consent_subjects',
  {
    id: varchar('id', { length: 36 }).notNull(),
    tokenHash: snapshotHash('token_hash'),
    tokenKeyId: code64('token_key_id'),
    partyId: opaqueIdentifier('party_id', { length: 120 }),
    state: canonicalCode('state', { length: 16 }).notNull().default('active'),
    lockVersion: int('lock_version').notNull().default(1),
    ...timestamps
  },
  (table) => [
    primaryKey({ name: 'consent_subjects_pk', columns: [table.id] }),
    uniqueIndex('consent_subjects_token_hash_unique').on(table.tokenHash),
    index('consent_subjects_party_idx').on(table.partyId),
    index('consent_subjects_state_idx').on(table.state),
    check(
      'consent_subjects_state_ck',
      sql`${table.state} IN ('active', 'restricted', 'anonymized')`
    ),
    check(
      'consent_subjects_token_pair_ck',
      sql`(${table.tokenHash} IS NULL AND ${table.tokenKeyId} IS NULL)
        OR (${table.tokenHash} IS NOT NULL AND ${table.tokenKeyId} IS NOT NULL)`
    ),
    check(
      'consent_subjects_token_hash_ck',
      sql`${table.tokenHash} IS NULL OR ${table.tokenHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'consent_subjects_state_identity_ck',
      sql`(${table.state} = 'anonymized' AND ${table.tokenHash} IS NULL AND ${table.tokenKeyId} IS NULL AND ${table.partyId} IS NULL)
        OR (${table.state} IN ('active', 'restricted') AND (${table.tokenHash} IS NOT NULL OR ${table.partyId} IS NOT NULL))`
    )
  ]
);

export const consentDocumentReceipts = mysqlTable(
  'consent_document_receipts',
  {
    id: varchar('id', { length: 36 }).notNull(),
    subjectId: varchar('subject_id', { length: 36 }).notNull(),
    documentLocalizationId: varchar('document_localization_id', {
      length: 36
    }).notNull(),
    documentCode: code128('document_code').notNull(),
    versionLabel: code64('version_label').notNull(),
    locale: varchar('locale', { length: 35 }).notNull(),
    contentHash: snapshotHash('content_hash').notNull(),
    kind: canonicalCode('kind', { length: 16 }).notNull(),
    channelCode: code32('channel_code').notNull(),
    requestId: opaqueIdentifier('request_id', { length: 128 }).notNull(),
    correlationId: opaqueIdentifier('correlation_id', {
      length: 128
    }).notNull(),
    occurredAt: datetime('occurred_at', { mode: 'date', fsp: 6 }).notNull(),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`)
  },
  (table) => [
    primaryKey({ name: 'consent_document_receipts_pk', columns: [table.id] }),
    foreignKey({
      name: 'consent_document_receipts_subject_fk',
      columns: [table.subjectId],
      foreignColumns: [consentSubjects.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('consent_document_receipts_request_id_unique').on(
      table.requestId
    ),
    foreignKey({
      name: 'consent_document_receipts_localization_fk',
      columns: [table.documentLocalizationId],
      foreignColumns: [consentDocumentLocalizations.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    index('consent_document_receipts_subject_occurred_idx').on(
      table.subjectId,
      table.occurredAt,
      table.id
    ),
    index('consent_document_receipts_localization_idx').on(
      table.documentLocalizationId
    ),
    check(
      'consent_document_receipts_code_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.documentCode})) > 0`
    ),
    check(
      'consent_document_receipts_hash_ck',
      sql`${table.contentHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'consent_document_receipts_kind_ck',
      sql`${table.kind} IN ('presented', 'acknowledged')`
    ),
    check(
      'consent_document_receipts_channel_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.channelCode})) > 0`
    ),
    check(
      'consent_document_receipts_correlation_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.correlationId})) > 0`
    ),
    check(
      'consent_document_receipts_timestamp_order_ck',
      sql`${table.createdAt} >= ${table.occurredAt}`
    )
  ]
);

export const consentPurposeEvents = mysqlTable(
  'consent_purpose_events',
  {
    id: varchar('id', { length: 36 }).notNull(),
    subjectId: varchar('subject_id', { length: 36 }).notNull(),
    purposeId: varchar('purpose_id', { length: 36 }).notNull(),
    action: canonicalCode('action', { length: 16 }).notNull(),
    documentLocalizationId: varchar('document_localization_id', { length: 36 }),
    noticeDocumentCode: code128('notice_document_code'),
    noticeVersionLabel: code64('notice_version_label'),
    noticeLocale: varchar('notice_locale', { length: 35 }),
    noticeContentHash: snapshotHash('notice_content_hash'),
    channelCode: code32('channel_code').notNull(),
    requestId: opaqueIdentifier('request_id', { length: 128 }).notNull(),
    subjectSequence: bigint('subject_sequence', {
      mode: 'number',
      unsigned: true
    }).notNull(),
    occurredAt: datetime('occurred_at', { mode: 'date', fsp: 6 }).notNull(),
    createdAt: datetime('created_at', { mode: 'date' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    primaryKey({ name: 'consent_purpose_events_pk', columns: [table.id] }),
    uniqueIndex('consent_purpose_events_request_id_unique').on(table.requestId),
    uniqueIndex('consent_purpose_events_subject_sequence_unique').on(
      table.subjectId,
      table.subjectSequence
    ),
    foreignKey({
      name: 'consent_purpose_events_subject_fk',
      columns: [table.subjectId],
      foreignColumns: [consentSubjects.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'consent_purpose_events_purpose_fk',
      columns: [table.purposeId],
      foreignColumns: [consentPurposes.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'consent_purpose_events_localization_fk',
      columns: [table.documentLocalizationId],
      foreignColumns: [consentDocumentLocalizations.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    index('consent_purpose_events_subject_purpose_idx').on(
      table.subjectId,
      table.purposeId,
      table.occurredAt,
      table.id
    ),
    check(
      'consent_purpose_events_action_ck',
      sql`${table.action} IN ('granted', 'withdrawn')`
    ),
    check(
      'consent_purpose_events_channel_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.channelCode})) > 0`
    ),
    check(
      'consent_purpose_events_subject_sequence_ck',
      sql`${table.subjectSequence} >= 1`
    ),
    check(
      'consent_purpose_events_notice_tuple_ck',
      sql`(${table.documentLocalizationId} IS NULL AND ${table.noticeDocumentCode} IS NULL AND ${table.noticeVersionLabel} IS NULL AND ${table.noticeLocale} IS NULL AND ${table.noticeContentHash} IS NULL)
        OR (${table.documentLocalizationId} IS NOT NULL AND ${table.noticeDocumentCode} IS NOT NULL AND ${table.noticeVersionLabel} IS NOT NULL AND ${table.noticeLocale} IS NOT NULL AND ${table.noticeContentHash} IS NOT NULL)`
    ),
    check(
      'consent_purpose_events_grant_notice_ck',
      sql`${table.action} <> 'granted' OR (${table.documentLocalizationId} IS NOT NULL AND ${table.noticeDocumentCode} IS NOT NULL AND ${table.noticeVersionLabel} IS NOT NULL AND ${table.noticeLocale} IS NOT NULL AND ${table.noticeContentHash} IS NOT NULL)`
    ),
    check(
      'consent_purpose_events_notice_hash_ck',
      sql`${table.noticeContentHash} IS NULL OR ${table.noticeContentHash} REGEXP '^[0-9a-f]{64}$'`
    )
  ]
);

/**
 * One durable idempotency record per complete optional-preference replacement.
 * It deliberately stores only the request fingerprint and evidence context;
 * the individual decisions remain append-only purpose events.
 */
export const consentPreferenceActions = mysqlTable(
  'consent_preference_actions',
  {
    id: varchar('id', { length: 36 }).notNull(),
    handoffProofId: canonicalCode('handoff_proof_id', { length: 36 }).notNull(),
    /** Server-generated UUID; public preference payloads cannot select it. */
    requestId: canonicalCode('request_id', { length: 36 }).notNull(),
    requestHash: snapshotHash('request_hash').notNull(),
    subjectId: varchar('subject_id', { length: 36 }).notNull(),
    protocolId: canonicalCode('protocol_id', { length: 120 }).notNull(),
    correlationId: canonicalCode('correlation_id', { length: 120 }).notNull(),
    policyVersion: code64('policy_version').notNull(),
    locale: varchar('locale', { length: 35 }).notNull(),
    channelCode: code32('channel_code').notNull(),
    occurredAt: datetime('occurred_at', { mode: 'date', fsp: 6 }).notNull(),
    createdAt: datetime('created_at', { mode: 'date' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    primaryKey({ name: 'consent_preference_actions_pk', columns: [table.id] }),
    uniqueIndex('consent_preference_actions_handoff_proof_unique').on(
      table.handoffProofId
    ),
    uniqueIndex('consent_preference_actions_request_id_unique').on(
      table.requestId
    ),
    uniqueIndex('consent_preference_actions_protocol_correlation_unique').on(
      table.protocolId,
      table.correlationId
    ),
    foreignKey({
      name: 'consent_preference_actions_subject_fk',
      columns: [table.subjectId],
      foreignColumns: [consentSubjects.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    index('consent_preference_actions_subject_occurred_idx').on(
      table.subjectId,
      table.occurredAt,
      table.id
    ),
    check(
      'consent_preference_actions_request_id_uuid_ck',
      sql`${table.requestId} REGEXP '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'`
    ),
    check(
      'consent_preference_actions_handoff_proof_ck',
      sql`${table.handoffProofId} REGEXP '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'`
    ),
    check(
      'consent_preference_actions_request_hash_ck',
      sql`${table.requestHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'consent_preference_actions_protocol_ck',
      sql`${table.protocolId} REGEXP '^[A-Za-z][A-Za-z0-9._:-]{0,119}$'`
    ),
    check(
      'consent_preference_actions_correlation_ck',
      sql`${table.correlationId} REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'`
    ),
    check(
      'consent_preference_actions_policy_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.policyVersion})) > 0`
    ),
    check(
      'consent_preference_actions_channel_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.channelCode})) > 0`
    )
  ]
);

export const consentPrivacyActions = mysqlTable(
  'consent_privacy_actions',
  {
    id: varchar('id', { length: 36 }).notNull(),
    requestId: opaqueIdentifier('request_id', { length: 128 }).notNull(),
    requestHash: snapshotHash('request_hash').notNull(),
    operation: canonicalCode('operation', { length: 32 }).notNull(),
    outcome: canonicalCode('outcome', { length: 16 }).notNull(),
    familyCommitment: snapshotHash('family_commitment').notNull(),
    canonicalVersion: int('canonical_version').notNull(),
    actorId: opaqueIdentifier('actor_id', { length: 120 }).notNull(),
    auditCorrelationId: opaqueIdentifier('audit_correlation_id', {
      length: 128
    }).notNull(),
    retainEvidence: boolean('retain_evidence'),
    createdAt: datetime('created_at', { mode: 'date' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    completedAt: datetime('completed_at', { mode: 'date' })
  },
  (table) => [
    primaryKey({ name: 'consent_privacy_actions_pk', columns: [table.id] }),
    uniqueIndex('consent_privacy_actions_request_id_unique').on(
      table.requestId
    ),
    index('consent_privacy_actions_operation_outcome_idx').on(
      table.operation,
      table.outcome,
      table.createdAt,
      table.id
    ),
    check(
      'consent_privacy_actions_request_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.requestId})) > 0`
    ),
    check(
      'consent_privacy_actions_request_hash_ck',
      sql`${table.requestHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'consent_privacy_actions_operation_ck',
      sql`${table.operation} IN ('export', 'restrict', 'anonymize', 'place-legal-hold', 'release-legal-hold')`
    ),
    check(
      'consent_privacy_actions_outcome_ck',
      sql`${table.outcome} IN ('completed', 'pending', 'blocked', 'unavailable', 'not-found')`
    ),
    check(
      'consent_privacy_actions_family_hash_ck',
      sql`${table.familyCommitment} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'consent_privacy_actions_version_ck',
      sql`${table.canonicalVersion} > 0`
    ),
    check(
      'consent_privacy_actions_actor_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.actorId})) > 0`
    ),
    check(
      'consent_privacy_actions_audit_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.auditCorrelationId})) > 0`
    ),
    check(
      'consent_privacy_actions_retain_evidence_ck',
      sql`${table.operation} = 'anonymize' OR ${table.retainEvidence} IS NULL`
    ),
    check(
      'consent_privacy_actions_chronology_ck',
      sql`${table.completedAt} IS NULL OR ${table.completedAt} >= ${table.createdAt}`
    )
  ]
);

export const consentPrivacyActionBlockers = mysqlTable(
  'consent_privacy_action_blockers',
  {
    actionId: varchar('action_id', { length: 36 }).notNull(),
    blockerCode: canonicalCode('blocker_code', { length: 32 }).notNull(),
    createdAt: datetime('created_at', { mode: 'date' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    primaryKey({
      name: 'consent_privacy_action_blockers_pk',
      columns: [table.actionId, table.blockerCode]
    }),
    foreignKey({
      name: 'consent_privacy_action_blockers_action_fk',
      columns: [table.actionId],
      foreignColumns: [consentPrivacyActions.id]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    index('consent_privacy_action_blockers_code_idx').on(
      table.blockerCode,
      table.createdAt
    ),
    check(
      'consent_privacy_action_blockers_code_ck',
      sql`${table.blockerCode} IN ('participant-not-configured', 'participant-unavailable', 'subject-not-found', 'legal-hold-active', 'statutory-retention', 'external-retention', 'unsupported-operation', 'conflict', 'validation')`
    )
  ]
);

export const consentLegalHoldStates = mysqlTable(
  'consent_legal_hold_states',
  {
    partyId: opaqueIdentifier('party_id', { length: 120 }).notNull(),
    active: boolean('active').notNull().default(false),
    reasonCode: code64('reason_code'),
    placedActionId: varchar('placed_action_id', { length: 36 }),
    releasedActionId: varchar('released_action_id', { length: 36 }),
    placedAt: datetime('placed_at', { mode: 'date' }),
    releasedAt: datetime('released_at', { mode: 'date' }),
    lockVersion: int('lock_version').notNull().default(1),
    updatedAt: datetime('updated_at', { mode: 'date' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    primaryKey({
      name: 'consent_legal_hold_states_pk',
      columns: [table.partyId]
    }),
    foreignKey({
      name: 'consent_legal_hold_states_placed_action_fk',
      columns: [table.placedActionId],
      foreignColumns: [consentPrivacyActions.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'consent_legal_hold_states_released_action_fk',
      columns: [table.releasedActionId],
      foreignColumns: [consentPrivacyActions.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    index('consent_legal_hold_states_active_idx').on(
      table.active,
      table.updatedAt
    ),
    check(
      'consent_legal_hold_states_reason_nonblank_ck',
      sql`${table.reasonCode} IS NULL OR CHAR_LENGTH(TRIM(${table.reasonCode})) > 0`
    ),
    check(
      'consent_legal_hold_states_placed_pair_ck',
      sql`(${table.placedActionId} IS NULL AND ${table.placedAt} IS NULL) OR (${table.placedActionId} IS NOT NULL AND ${table.placedAt} IS NOT NULL)`
    ),
    check(
      'consent_legal_hold_states_released_pair_ck',
      sql`(${table.releasedActionId} IS NULL AND ${table.releasedAt} IS NULL) OR (${table.releasedActionId} IS NOT NULL AND ${table.releasedAt} IS NOT NULL)`
    ),
    check(
      'consent_legal_hold_states_active_ck',
      sql`${table.active} = FALSE OR (${table.reasonCode} IS NOT NULL AND ${table.placedActionId} IS NOT NULL AND ${table.placedAt} IS NOT NULL AND ${table.releasedActionId} IS NULL AND ${table.releasedAt} IS NULL)`
    ),
    check(
      'consent_legal_hold_states_inactive_ck',
      sql`${table.active} = TRUE OR (${table.reasonCode} IS NULL AND ${table.placedActionId} IS NULL AND ${table.placedAt} IS NULL AND ${table.releasedActionId} IS NULL AND ${table.releasedAt} IS NULL) OR (${table.reasonCode} IS NOT NULL AND ${table.placedActionId} IS NOT NULL AND ${table.placedAt} IS NOT NULL AND ${table.releasedActionId} IS NOT NULL AND ${table.releasedAt} IS NOT NULL)`
    ),
    check(
      'consent_legal_hold_states_chronology_ck',
      sql`${table.releasedAt} IS NULL OR ${table.placedAt} IS NULL OR ${table.releasedAt} >= ${table.placedAt}`
    ),
    check(
      'consent_legal_hold_states_party_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.partyId})) > 0`
    )
  ]
);

/** Consent-owned tables in dependency-safe order. */
export const consentSchemaTables = [
  consentDocuments,
  consentDocumentVersions,
  consentDocumentLocalizations,
  consentPurposes,
  consentSubjects,
  consentDocumentReceipts,
  consentPurposeEvents,
  consentPreferenceActions,
  consentPrivacyActions,
  consentPrivacyActionBlockers,
  consentLegalHoldStates
] as const;
