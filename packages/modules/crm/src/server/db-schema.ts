import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  datetime,
  foreignKey,
  index,
  int,
  mysqlTable,
  primaryKey,
  text,
  uniqueIndex,
  varchar
} from 'drizzle-orm/mysql-core';
import {
  siteLocales,
  timestamps
} from '@carlinacms/sveltekit/server/db/schema/core';

/**
 * Drizzle's MySQL varchar builder cannot express a column collation. Opaque
 * external identifiers need byte/case exact comparison, so schema composition
 * emits the same utf8mb4 binary-collated VARCHAR as the immutable SQL.
 */
const opaqueIdentifier = customType<{
  data: string;
  driverData: string;
  config: { length: number };
  configRequired: true;
}>({
  dataType: ({ length }) =>
    `varchar(${length}) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin`
});

/** Country codes are canonical ASCII tokens, compared byte-for-byte. */
const canonicalCountryCode = customType<{
  data: string;
  driverData: string;
}>({
  dataType: () => 'varchar(2) CHARACTER SET ascii COLLATE ascii_bin'
});

/** Canonical machine codes are ASCII tokens with byte-exact comparison. */
const canonicalEvidenceCode = customType<{
  data: string;
  driverData: string;
  config: { length: number };
  configRequired: true;
}>({
  dataType: ({ length }) =>
    `varchar(${length}) CHARACTER SET ascii COLLATE ascii_bin`
});

export const crmParties = mysqlTable(
  'crm_parties',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    kind: varchar('kind', { length: 16 }).notNull(),
    state: varchar('state', { length: 16 }).notNull().default('active'),
    preferredLocale: varchar('preferred_locale', { length: 35 }),
    lockVersion: int('lock_version').notNull().default(1),
    ...timestamps
  },
  (table) => [
    foreignKey({
      name: 'crm_parties_locale_fk',
      columns: [table.preferredLocale],
      foreignColumns: [siteLocales.code]
    })
      .onDelete('set null')
      .onUpdate('restrict'),
    index('crm_parties_kind_state_idx').on(table.kind, table.state),
    index('crm_parties_locale_idx').on(table.preferredLocale),
    check(
      'crm_parties_kind_ck',
      sql`${table.kind} IN ('person', 'organization')`
    ),
    check(
      'crm_parties_state_ck',
      sql`${table.state} IN ('active', 'restricted', 'anonymized', 'merged')`
    )
  ]
);

/**
 * Name normalization is deliberately deferred. Locale, cultural conventions,
 * and protected-match policy are installation decisions; a future migration
 * may add a documented personal-data lookup contract rather than pretending a
 * generic lowercase field is safe or sufficient.
 */
export const crmPartyNames = mysqlTable(
  'crm_party_names',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    partyId: varchar('party_id', { length: 36 }).notNull(),
    purpose: varchar('purpose', { length: 16 }).notNull(),
    givenName: varchar('given_name', { length: 120 }),
    familyName: varchar('family_name', { length: 120 }),
    organizationName: varchar('organization_name', { length: 180 }),
    displayName: varchar('display_name', { length: 240 }),
    locale: varchar('locale', { length: 35 }),
    preferred: boolean('preferred').notNull().default(false),
    sortOrder: int('sort_order').notNull().default(0),
    lockVersion: int('lock_version').notNull().default(1),
    ...timestamps
  },
  (table) => [
    foreignKey({
      name: 'crm_party_names_party_fk',
      columns: [table.partyId],
      foreignColumns: [crmParties.id]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    foreignKey({
      name: 'crm_party_names_locale_fk',
      columns: [table.locale],
      foreignColumns: [siteLocales.code]
    })
      .onDelete('set null')
      .onUpdate('restrict'),
    index('crm_party_names_party_order_idx').on(
      table.partyId,
      table.preferred,
      table.sortOrder,
      table.id
    ),
    index('crm_party_names_locale_idx').on(table.locale),
    check(
      'crm_party_names_purpose_ck',
      sql`${table.purpose} IN ('display', 'legal', 'alias')`
    ),
    check(
      'crm_party_names_nonblank_ck',
      sql`COALESCE(NULLIF(TRIM(${table.givenName}), ''), NULLIF(TRIM(${table.familyName}), ''), NULLIF(TRIM(${table.organizationName}), ''), NULLIF(TRIM(${table.displayName}), '')) IS NOT NULL`
    )
  ]
);

export const crmContactPoints = mysqlTable(
  'crm_contact_points',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    partyId: varchar('party_id', { length: 36 }).notNull(),
    kind: varchar('kind', { length: 16 }).notNull(),
    value: varchar('value', { length: 500 }).notNull(),
    label: varchar('label', { length: 120 }),
    /**
     * Installation-produced deterministic protected lookup material. It is
     * opaque here and remains personal data despite not being plaintext.
     */
    lookupKey: opaqueIdentifier('lookup_key', { length: 191 }).notNull(),
    preferred: boolean('preferred').notNull().default(false),
    verifiedAt: datetime('verified_at', { mode: 'date' }),
    lockVersion: int('lock_version').notNull().default(1),
    ...timestamps
  },
  (table) => [
    foreignKey({
      name: 'crm_contact_points_party_fk',
      columns: [table.partyId],
      foreignColumns: [crmParties.id]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    uniqueIndex('crm_contact_party_kind_lookup_unique').on(
      table.partyId,
      table.kind,
      table.lookupKey
    ),
    index('crm_contact_kind_lookup_idx').on(table.kind, table.lookupKey),
    index('crm_contact_party_preferred_idx').on(table.partyId, table.preferred),
    check(
      'crm_contact_points_kind_ck',
      sql`${table.kind} IN ('email', 'phone')`
    ),
    check(
      'crm_contact_value_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.value})) > 0`
    ),
    check(
      'crm_contact_lookup_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.lookupKey})) > 0`
    )
  ]
);

export const crmAddresses = mysqlTable(
  'crm_addresses',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    line1: varchar('line1', { length: 255 }).notNull(),
    line2: varchar('line2', { length: 255 }),
    locality: varchar('locality', { length: 120 }),
    region: varchar('region', { length: 120 }),
    postalCode: varchar('postal_code', { length: 32 }),
    countryCode: canonicalCountryCode('country_code').notNull(),
    /** Installation-produced opaque address match key; still personal data. */
    lookupKey: opaqueIdentifier('lookup_key', { length: 191 }),
    lockVersion: int('lock_version').notNull().default(1),
    ...timestamps
  },
  (table) => [
    index('crm_addresses_country_postal_idx').on(
      table.countryCode,
      table.postalCode
    ),
    index('crm_addresses_lookup_idx').on(table.lookupKey),
    check(
      'crm_addresses_line1_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.line1})) > 0`
    ),
    check(
      'crm_addresses_country_code_ck',
      sql`${table.countryCode} REGEXP '^[A-Z]{2}$'`
    )
  ]
);

/**
 * Addresses may be shared by several parties. Deleting a party cascades only
 * its links; a later repository must transactionally remove an address iff its
 * final link is removed, and the retention participant must discover unlinked
 * addresses. The database intentionally has no trigger for that policy.
 */
export const crmPartyAddresses = mysqlTable(
  'crm_party_addresses',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    partyId: varchar('party_id', { length: 36 }).notNull(),
    addressId: varchar('address_id', { length: 36 }).notNull(),
    role: varchar('role', { length: 16 }).notNull(),
    label: varchar('label', { length: 120 }),
    preferred: boolean('preferred').notNull().default(false),
    sortOrder: int('sort_order').notNull().default(0),
    lockVersion: int('lock_version').notNull().default(1),
    ...timestamps
  },
  (table) => [
    foreignKey({
      name: 'crm_party_addresses_party_fk',
      columns: [table.partyId],
      foreignColumns: [crmParties.id]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    foreignKey({
      name: 'crm_party_addresses_address_fk',
      columns: [table.addressId],
      foreignColumns: [crmAddresses.id]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    uniqueIndex('crm_party_address_role_unique').on(
      table.partyId,
      table.addressId,
      table.role
    ),
    index('crm_party_addresses_party_order_idx').on(
      table.partyId,
      table.preferred,
      table.sortOrder,
      table.id
    ),
    index('crm_party_addresses_address_idx').on(table.addressId),
    check(
      'crm_party_addresses_role_ck',
      sql`${table.role} IN ('home', 'billing', 'business', 'other')`
    )
  ]
);

export const crmPartyRelationships = mysqlTable(
  'crm_party_relationships',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    sourcePartyId: varchar('source_party_id', { length: 36 }).notNull(),
    targetPartyId: varchar('target_party_id', { length: 36 }).notNull(),
    relationType: varchar('relation_type', { length: 64 }).notNull(),
    active: boolean('active').notNull().default(true),
    lockVersion: int('lock_version').notNull().default(1),
    ...timestamps
  },
  (table) => [
    foreignKey({
      name: 'crm_relationship_source_fk',
      columns: [table.sourcePartyId],
      foreignColumns: [crmParties.id]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    foreignKey({
      name: 'crm_relationship_target_fk',
      columns: [table.targetPartyId],
      foreignColumns: [crmParties.id]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    uniqueIndex('crm_relationship_source_target_type_unique').on(
      table.sourcePartyId,
      table.targetPartyId,
      table.relationType
    ),
    index('crm_relationship_target_source_idx').on(
      table.targetPartyId,
      table.sourcePartyId
    ),
    check(
      'crm_relationship_distinct_parties_ck',
      sql`${table.sourcePartyId} <> ${table.targetPartyId}`
    ),
    check(
      'crm_relationship_type_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.relationType})) > 0`
    )
  ]
);

export const crmTags = mysqlTable(
  'crm_tags',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    normalizedKey: varchar('normalized_key', { length: 120 }).notNull(),
    label: varchar('label', { length: 120 }).notNull(),
    color: varchar('color', { length: 16 }),
    lockVersion: int('lock_version').notNull().default(1),
    ...timestamps
  },
  (table) => [
    uniqueIndex('crm_tags_normalized_key_unique').on(table.normalizedKey),
    check(
      'crm_tags_key_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.normalizedKey})) > 0`
    ),
    check(
      'crm_tags_label_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.label})) > 0`
    )
  ]
);

export const crmPartyTags = mysqlTable(
  'crm_party_tags',
  {
    partyId: varchar('party_id', { length: 36 }).notNull(),
    tagId: varchar('tag_id', { length: 36 }).notNull(),
    ...timestamps
  },
  (table) => [
    foreignKey({
      name: 'crm_party_tags_party_fk',
      columns: [table.partyId],
      foreignColumns: [crmParties.id]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    foreignKey({
      name: 'crm_party_tags_tag_fk',
      columns: [table.tagId],
      foreignColumns: [crmTags.id]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    primaryKey({ columns: [table.partyId, table.tagId] }),
    index('crm_party_tags_tag_party_idx').on(table.tagId, table.partyId)
  ]
);

export const crmInteractions = mysqlTable(
  'crm_interactions',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    partyId: varchar('party_id', { length: 36 }).notNull(),
    originPartyId: varchar('origin_party_id', { length: 36 }),
    kind: varchar('kind', { length: 16 }).notNull(),
    occurredAt: datetime('occurred_at', { mode: 'date' }).notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    body: text('body').notNull(),
    locale: varchar('locale', { length: 35 }),
    sensitivity: varchar('sensitivity', { length: 16 })
      .notNull()
      .default('personal'),
    actorId: varchar('actor_id', { length: 120 }),
    correlationId: opaqueIdentifier('correlation_id', { length: 128 }),
    /** Opaque request/idempotency key, globally unique when present. */
    requestId: opaqueIdentifier('request_id', { length: 128 }),
    lockVersion: int('lock_version').notNull().default(1),
    ...timestamps
  },
  (table) => [
    foreignKey({
      name: 'crm_interactions_party_fk',
      columns: [table.partyId],
      foreignColumns: [crmParties.id]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    foreignKey({
      name: 'crm_interactions_origin_party_fk',
      columns: [table.originPartyId],
      foreignColumns: [crmParties.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'crm_interactions_locale_fk',
      columns: [table.locale],
      foreignColumns: [siteLocales.code]
    })
      .onDelete('set null')
      .onUpdate('restrict'),
    index('crm_interactions_party_timeline_idx').on(
      table.partyId,
      table.occurredAt,
      table.id
    ),
    index('crm_interactions_origin_party_idx').on(table.originPartyId),
    index('crm_interactions_correlation_idx').on(table.correlationId),
    uniqueIndex('crm_interactions_request_id_unique').on(table.requestId),
    check(
      'crm_interactions_kind_ck',
      sql`${table.kind} IN ('note', 'email', 'phone', 'meeting', 'system')`
    ),
    check(
      'crm_interactions_sensitivity_ck',
      sql`${table.sensitivity} IN ('personal', 'restricted')`
    ),
    check(
      'crm_interactions_title_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.title})) > 0`
    ),
    check(
      'crm_interactions_body_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.body})) > 0`
    )
  ]
);

/**
 * Immutable evidence that a losing party was deliberately merged into a
 * surviving party. The hashes are bounded, binary-collated opaque values;
 * raw review tokens never cross this schema boundary.
 */
export const crmPartyMergeRedirects = mysqlTable(
  'crm_party_merge_redirects',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    loserPartyId: varchar('loser_party_id', { length: 36 }).notNull(),
    survivorPartyId: varchar('survivor_party_id', { length: 36 }).notNull(),
    requestId: opaqueIdentifier('request_id', { length: 128 }).notNull(),
    loserCommitmentVersion: int('loser_commitment_version').notNull(),
    survivorCommitmentVersion: int('survivor_commitment_version').notNull(),
    planHash: opaqueIdentifier('plan_hash', { length: 64 }).notNull(),
    actorId: varchar('actor_id', { length: 120 }).notNull(),
    auditCorrelationId: opaqueIdentifier('audit_correlation_id', {
      length: 128
    }).notNull(),
    mergedAt: datetime('merged_at', { mode: 'date' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    foreignKey({
      name: 'crm_party_merge_redirects_loser_fk',
      columns: [table.loserPartyId],
      foreignColumns: [crmParties.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'crm_party_merge_redirects_survivor_fk',
      columns: [table.survivorPartyId],
      foreignColumns: [crmParties.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('crm_party_merge_redirects_loser_unique').on(
      table.loserPartyId
    ),
    index('crm_party_merge_redirects_survivor_idx').on(table.survivorPartyId),
    index('crm_party_merge_redirects_merged_idx').on(table.mergedAt, table.id),
    uniqueIndex('crm_party_merge_redirects_request_id_unique').on(
      table.requestId
    ),
    check(
      'crm_party_merge_redirects_distinct_parties_ck',
      sql`${table.loserPartyId} <> ${table.survivorPartyId}`
    )
  ]
);

/**
 * Short-lived, single-use human-review evidence for a proposed merge. Only
 * the digest of the review token is persisted.
 */
export const crmPartyMergeReviews = mysqlTable(
  'crm_party_merge_reviews',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    tokenHash: opaqueIdentifier('token_hash', { length: 64 }).notNull(),
    requestId: opaqueIdentifier('request_id', { length: 128 }).notNull(),
    loserPartyId: varchar('loser_party_id', { length: 36 }).notNull(),
    survivorPartyId: varchar('survivor_party_id', { length: 36 }).notNull(),
    loserCommitmentVersion: int('loser_commitment_version').notNull(),
    survivorCommitmentVersion: int('survivor_commitment_version').notNull(),
    planHash: opaqueIdentifier('plan_hash', { length: 64 }).notNull(),
    actorId: varchar('actor_id', { length: 120 }).notNull(),
    expiresAt: datetime('expires_at', { mode: 'date' }).notNull(),
    consumedAt: datetime('consumed_at', { mode: 'date' }),
    createdAt: datetime('created_at', { mode: 'date' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    foreignKey({
      name: 'crm_party_merge_reviews_loser_fk',
      columns: [table.loserPartyId],
      foreignColumns: [crmParties.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'crm_party_merge_reviews_survivor_fk',
      columns: [table.survivorPartyId],
      foreignColumns: [crmParties.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('crm_party_merge_reviews_token_hash_unique').on(
      table.tokenHash
    ),
    uniqueIndex('crm_party_merge_reviews_request_id_unique').on(
      table.requestId
    ),
    index('crm_party_merge_reviews_expiry_idx').on(
      table.expiresAt,
      table.consumedAt
    ),
    index('crm_party_merge_reviews_created_idx').on(table.createdAt, table.id),
    index('crm_party_merge_reviews_loser_idx').on(table.loserPartyId),
    index('crm_party_merge_reviews_survivor_idx').on(table.survivorPartyId),
    check(
      'crm_party_merge_reviews_distinct_parties_ck',
      sql`${table.loserPartyId} <> ${table.survivorPartyId}`
    )
  ]
);

export const crmPartySources = mysqlTable(
  'crm_party_sources',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    partyId: varchar('party_id', { length: 36 }).notNull(),
    source: opaqueIdentifier('source', { length: 64 }).notNull(),
    sourceKey: opaqueIdentifier('source_key', { length: 256 }).notNull(),
    correlationId: opaqueIdentifier('correlation_id', { length: 128 }),
    firstSeenAt: datetime('first_seen_at', { mode: 'date' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    lastSeenAt: datetime('last_seen_at', { mode: 'date' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    lockVersion: int('lock_version').notNull().default(1),
    ...timestamps
  },
  (table) => [
    foreignKey({
      name: 'crm_party_sources_party_fk',
      columns: [table.partyId],
      foreignColumns: [crmParties.id]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    uniqueIndex('crm_party_sources_source_key_unique').on(
      table.source,
      table.sourceKey
    ),
    index('crm_party_sources_party_idx').on(table.partyId),
    index('crm_party_sources_correlation_idx').on(table.correlationId),
    check(
      'crm_party_sources_source_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.source})) > 0`
    ),
    check(
      'crm_party_sources_key_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.sourceKey})) > 0`
    )
  ]
);

/**
 * Safe, immutable evidence for a privacy operation. This table deliberately
 * stores bounded machine codes, opaque identifiers, timestamps, and hashes;
 * source identifiers, raw requests, provider payloads, and other personal
 * data remain outside the privacy ledger. Bounded blocker and field evidence
 * lives in normalized child tables so arbitrary JSON/object data cannot enter
 * this ledger.
 */
export const crmPartyPrivacyActions = mysqlTable(
  'crm_party_privacy_actions',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    partyId: varchar('party_id', { length: 36 }).notNull(),
    operation: varchar('operation', { length: 32 }).notNull(),
    requestId: opaqueIdentifier('request_id', { length: 128 }).notNull(),
    requestHash: opaqueIdentifier('request_hash', { length: 64 }).notNull(),
    familyCommitment: canonicalEvidenceCode('family_commitment', {
      length: 64
    }).notNull(),
    subjectVersion: int('subject_version').notNull(),
    outcome: varchar('outcome', { length: 16 }).notNull(),
    actorId: varchar('actor_id', { length: 120 }).notNull(),
    auditCorrelationId: opaqueIdentifier('audit_correlation_id', {
      length: 128
    }).notNull(),
    createdAt: datetime('created_at', { mode: 'date' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    foreignKey({
      name: 'crm_party_privacy_actions_party_fk',
      columns: [table.partyId],
      foreignColumns: [crmParties.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    index('crm_privacy_actions_party_created_idx').on(
      table.partyId,
      table.createdAt,
      table.id
    ),
    index('crm_privacy_actions_operation_created_idx').on(
      table.operation,
      table.createdAt,
      table.id
    ),
    uniqueIndex('crm_privacy_actions_request_id_unique').on(table.requestId),
    check(
      'crm_privacy_actions_id_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.id})) > 0`
    ),
    check(
      'crm_privacy_actions_request_id_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.requestId})) > 0`
    ),
    check(
      'crm_privacy_actions_operation_ck',
      sql`${table.operation} IN ('export', 'restrict', 'rectify', 'anonymize', 'place-legal-hold', 'release-legal-hold')`
    ),
    check(
      'crm_privacy_actions_request_hash_ck',
      sql`${table.requestHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'crm_privacy_actions_family_commitment_ck',
      sql`${table.familyCommitment} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'crm_privacy_actions_subject_version_ck',
      sql`${table.subjectVersion} > 0`
    ),
    check(
      'crm_privacy_actions_outcome_ck',
      sql`${table.outcome} IN ('completed', 'pending', 'blocked', 'unavailable', 'not-found')`
    ),
    check(
      'crm_privacy_actions_actor_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.actorId})) > 0`
    ),
    check(
      'crm_privacy_actions_audit_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.auditCorrelationId})) > 0`
    )
  ]
);

/** Bounded, canonical blocker evidence for one immutable privacy action. */
export const crmPartyPrivacyActionBlockers = mysqlTable(
  'crm_party_privacy_action_blockers',
  {
    actionId: varchar('action_id', { length: 36 }).notNull(),
    position: int('position').notNull(),
    code: canonicalEvidenceCode('code', { length: 128 }).notNull()
  },
  (table) => [
    foreignKey({
      name: 'crm_party_privacy_action_blockers_action_fk',
      columns: [table.actionId],
      foreignColumns: [crmPartyPrivacyActions.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    primaryKey({ columns: [table.actionId, table.position] }),
    uniqueIndex('crm_privacy_action_blockers_action_code_unique').on(
      table.actionId,
      table.code
    ),
    check(
      'crm_privacy_action_blockers_position_ck',
      sql`${table.position} BETWEEN 0 AND 15`
    ),
    check(
      'crm_privacy_action_blockers_code_ck',
      sql`${table.code} REGEXP '^[a-z][a-z0-9-]{0,127}$'`
    )
  ]
);

/** Bounded, canonical field evidence for one immutable privacy action. */
export const crmPartyPrivacyActionFields = mysqlTable(
  'crm_party_privacy_action_fields',
  {
    actionId: varchar('action_id', { length: 36 }).notNull(),
    position: int('position').notNull(),
    fieldCode: canonicalEvidenceCode('field_code', { length: 128 }).notNull()
  },
  (table) => [
    foreignKey({
      name: 'crm_party_privacy_action_fields_action_fk',
      columns: [table.actionId],
      foreignColumns: [crmPartyPrivacyActions.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    primaryKey({ columns: [table.actionId, table.position] }),
    uniqueIndex('crm_privacy_action_fields_action_code_unique').on(
      table.actionId,
      table.fieldCode
    ),
    check(
      'crm_privacy_action_fields_position_ck',
      sql`${table.position} BETWEEN 0 AND 127`
    ),
    check(
      'crm_privacy_action_fields_code_ck',
      sql`${table.fieldCode} REGEXP '^[A-Za-z][A-Za-z0-9._-]{0,127}$'`
    )
  ]
);

/** Materialized legal-hold state for a canonical party/family. */
export const crmPartyLegalHoldState = mysqlTable(
  'crm_party_legal_hold_state',
  {
    partyId: varchar('party_id', { length: 36 }).primaryKey(),
    active: boolean('active').notNull().default(true),
    lockVersion: int('lock_version').notNull().default(1),
    placedAt: datetime('placed_at', { mode: 'date' }).notNull(),
    placedBy: varchar('placed_by', { length: 120 }).notNull(),
    placedAuditCorrelationId: opaqueIdentifier('placed_audit_correlation_id', {
      length: 128
    }).notNull(),
    releasedAt: datetime('released_at', { mode: 'date' }),
    releasedBy: varchar('released_by', { length: 120 }),
    releasedAuditCorrelationId: opaqueIdentifier(
      'released_audit_correlation_id',
      { length: 128 }
    ),
    createdAt: datetime('created_at', { mode: 'date' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: datetime('updated_at', { mode: 'date' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    foreignKey({
      name: 'crm_legal_hold_party_fk',
      columns: [table.partyId],
      foreignColumns: [crmParties.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    index('crm_legal_hold_active_party_idx').on(table.active, table.partyId),
    check('crm_legal_hold_lock_version_ck', sql`${table.lockVersion} > 0`),
    check(
      'crm_legal_hold_placed_by_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.placedBy})) > 0`
    ),
    check(
      'crm_legal_hold_placed_audit_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.placedAuditCorrelationId})) > 0`
    ),
    check(
      'crm_legal_hold_released_by_nonblank_ck',
      sql`${table.releasedBy} IS NULL OR CHAR_LENGTH(TRIM(${table.releasedBy})) > 0`
    ),
    check(
      'crm_legal_hold_released_audit_nonblank_ck',
      sql`${table.releasedAuditCorrelationId} IS NULL OR CHAR_LENGTH(TRIM(${table.releasedAuditCorrelationId})) > 0`
    ),
    check(
      'crm_legal_hold_release_consistency_ck',
      sql`(${table.active} = TRUE AND ${table.releasedAt} IS NULL AND ${table.releasedBy} IS NULL AND ${table.releasedAuditCorrelationId} IS NULL) OR (${table.active} = FALSE AND ${table.releasedAt} IS NOT NULL AND ${table.releasedAt} >= ${table.placedAt} AND ${table.releasedBy} IS NOT NULL AND ${table.releasedAuditCorrelationId} IS NOT NULL)`
    )
  ]
);

/**
 * Short-lived, single-use review evidence for export or anonymization;
 * raw tokens are never stored. The operation, canonical subject/version,
 * family commitment, request fingerprint, actor, and audit correlation are
 * all bound in one immutable review row before a privacy operation runs.
 */
export const crmPartyPrivacyOperationReviews = mysqlTable(
  'crm_party_privacy_operation_reviews',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    operation: canonicalEvidenceCode('operation', { length: 16 }).notNull(),
    tokenHash: canonicalEvidenceCode('token_hash', { length: 64 }).notNull(),
    requestId: opaqueIdentifier('request_id', { length: 128 }).notNull(),
    requestHash: canonicalEvidenceCode('request_hash', {
      length: 64
    }).notNull(),
    partyId: varchar('party_id', { length: 36 }).notNull(),
    subjectVersion: int('subject_version').notNull(),
    familyCommitment: canonicalEvidenceCode('family_commitment', {
      length: 64
    }).notNull(),
    actorId: opaqueIdentifier('actor_id', { length: 120 }).notNull(),
    auditCorrelationId: opaqueIdentifier('audit_correlation_id', {
      length: 128
    }).notNull(),
    expiresAt: datetime('expires_at', { mode: 'date' }).notNull(),
    consumedAt: datetime('consumed_at', { mode: 'date' }),
    createdAt: datetime('created_at', { mode: 'date' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    foreignKey({
      name: 'crm_party_privacy_operation_reviews_party_fk',
      columns: [table.partyId],
      foreignColumns: [crmParties.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('crm_privacy_operation_reviews_token_hash_unique').on(
      table.tokenHash
    ),
    uniqueIndex('crm_privacy_operation_reviews_request_id_unique').on(
      table.requestId
    ),
    index('crm_privacy_operation_reviews_expiry_idx').on(
      table.expiresAt,
      table.consumedAt
    ),
    index('crm_privacy_operation_reviews_party_operation_created_idx').on(
      table.partyId,
      table.operation,
      table.createdAt,
      table.id
    ),
    check(
      'crm_privacy_operation_reviews_operation_ck',
      sql`${table.operation} IN ('export', 'anonymize')`
    ),
    check(
      'crm_privacy_operation_reviews_token_hash_ck',
      sql`${table.tokenHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'crm_privacy_operation_reviews_request_id_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.requestId})) > 0`
    ),
    check(
      'crm_privacy_operation_reviews_request_hash_ck',
      sql`${table.requestHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'crm_privacy_operation_reviews_subject_version_ck',
      sql`${table.subjectVersion} > 0`
    ),
    check(
      'crm_privacy_operation_reviews_family_commitment_ck',
      sql`${table.familyCommitment} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'crm_privacy_operation_reviews_id_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.id})) > 0`
    ),
    check(
      'crm_privacy_operation_reviews_actor_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.actorId})) > 0`
    ),
    check(
      'crm_privacy_operation_reviews_audit_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.auditCorrelationId})) > 0`
    ),
    check(
      'crm_privacy_operation_reviews_expiry_ck',
      sql`${table.expiresAt} > ${table.createdAt}`
    ),
    check(
      'crm_privacy_operation_reviews_consumed_ck',
      sql`${table.consumedAt} IS NULL OR (${table.consumedAt} >= ${table.createdAt} AND ${table.consumedAt} <= ${table.expiresAt})`
    )
  ]
);
