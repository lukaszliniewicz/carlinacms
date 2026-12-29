import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  customType,
  date,
  datetime,
  foreignKey,
  index,
  int,
  json,
  mysqlTable,
  primaryKey,
  uniqueIndex,
  varchar
} from 'drizzle-orm/mysql-core';
import { durableOutboxJobs } from '@carlinacms/sveltekit/server/db/schema/core';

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

export const bookingResources = mysqlTable(
  'booking_resources',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    code: exactToken('code', { length: 128 }).notNull(),
    label: varchar('label', { length: 255 }).notNull(),
    timezone: exactAscii('timezone', { length: 64 }).notNull(),
    defaultCurrency: exactAscii('default_currency', { length: 3 }).notNull(),
    state: exactAscii('state', { length: 16 }).notNull().default('active'),
    createRequestId: exactToken('create_request_id', { length: 128 }).notNull(),
    createRequestHash: exactAscii('create_request_hash', {
      length: 64
    }).notNull(),
    lockVersion: int('lock_version').notNull().default(1),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`)
  },
  (table) => [
    uniqueIndex('booking_resources_code_unique').on(table.code),
    uniqueIndex('booking_resources_create_request_unique').on(
      table.createRequestId
    ),
    index('booking_resources_state_updated_idx').on(
      table.state,
      table.updatedAt,
      table.id
    ),
    check(
      'booking_resources_code_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.code})) > 0`
    ),
    check(
      'booking_resources_label_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.label})) > 0`
    ),
    check(
      'booking_resources_timezone_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.timezone})) > 0`
    ),
    check(
      'booking_resources_currency_ck',
      sql`${table.defaultCurrency} REGEXP '^[A-Z]{3}$'`
    ),
    check(
      'booking_resources_state_ck',
      sql`${table.state} IN ('active', 'archived')`
    ),
    check(
      'booking_resources_create_hash_ck',
      sql`${table.createRequestHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check('booking_resources_lock_ck', sql`${table.lockVersion} >= 1`)
  ]
);

export const bookingAvailabilityBlocks = mysqlTable(
  'booking_availability_blocks',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    resourceId: varchar('resource_id', { length: 36 }).notNull(),
    origin: exactAscii('origin', { length: 16 }).notNull(),
    sourceCode: exactToken('source_code', { length: 128 }).notNull(),
    sourceKey: exactToken('source_key', { length: 256 }).notNull(),
    /**
     * Provider-neutral revision evidence is zero/null only for a manual block or
     * a pre-v13 external row awaiting its first authoritative channel update.
     */
    sourceRevision: bigint('source_revision', {
      mode: 'number',
      unsigned: true
    })
      .notNull()
      .default(0),
    sourceEvidenceHash: exactAsciiFixed('source_evidence_hash', { length: 64 }),
    sourceObservedAt: datetime('source_observed_at', { mode: 'date', fsp: 6 }),
    startDate: date('start_date', { mode: 'string' }).notNull(),
    endDate: date('end_date', { mode: 'string' }).notNull(),
    state: exactAscii('state', { length: 16 }).notNull().default('active'),
    createRequestId: exactToken('create_request_id', { length: 128 }).notNull(),
    createRequestHash: exactAscii('create_request_hash', {
      length: 64
    }).notNull(),
    releaseRequestId: exactToken('release_request_id', { length: 128 }),
    releaseRequestHash: exactAscii('release_request_hash', { length: 64 }),
    lockVersion: int('lock_version').notNull().default(1),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    releasedAt: datetime('released_at', { mode: 'date', fsp: 6 })
  },
  (table) => [
    foreignKey({
      name: 'booking_blocks_resource_fk',
      columns: [table.resourceId],
      foreignColumns: [bookingResources.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('booking_blocks_resource_source_unique').on(
      table.resourceId,
      table.sourceCode,
      table.sourceKey
    ),
    uniqueIndex('booking_blocks_create_request_unique').on(
      table.createRequestId
    ),
    uniqueIndex('booking_blocks_release_request_unique').on(
      table.releaseRequestId
    ),
    index('booking_blocks_resource_state_dates_idx').on(
      table.resourceId,
      table.state,
      table.startDate,
      table.endDate,
      table.id
    ),
    check(
      'booking_blocks_origin_ck',
      sql`${table.origin} IN ('manual', 'external')`
    ),
    check(
      'booking_blocks_state_ck',
      sql`${table.state} IN ('active', 'released')`
    ),
    check(
      'booking_blocks_source_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.sourceCode})) > 0 AND CHAR_LENGTH(TRIM(${table.sourceKey})) > 0`
    ),
    check(
      'booking_blocks_source_evidence_ck',
      sql`(${table.origin} = 'manual' AND ${table.sourceRevision} = 0 AND ${table.sourceEvidenceHash} IS NULL AND ${table.sourceObservedAt} IS NULL) OR (${table.origin} = 'external' AND CHAR_LENGTH(${table.sourceCode}) <= 64 AND ((${table.sourceRevision} = 0 AND ${table.sourceEvidenceHash} IS NULL AND ${table.sourceObservedAt} IS NULL) OR (${table.sourceRevision} BETWEEN 1 AND 9007199254740991 AND ${table.sourceEvidenceHash} REGEXP '^[0-9a-f]{64}$' AND ${table.sourceObservedAt} IS NOT NULL)))`
    ),
    check(
      'booking_blocks_dates_ck',
      sql`${table.endDate} > ${table.startDate}`
    ),
    check(
      'booking_blocks_create_hash_ck',
      sql`${table.createRequestHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_blocks_release_pair_ck',
      sql`(${table.releaseRequestId} IS NULL AND ${table.releaseRequestHash} IS NULL AND ${table.releasedAt} IS NULL) OR (${table.releaseRequestId} IS NOT NULL AND ${table.releaseRequestHash} REGEXP '^[0-9a-f]{64}$' AND ${table.releasedAt} IS NOT NULL)`
    ),
    check(
      'booking_blocks_state_release_ck',
      sql`(${table.state} = 'active' AND ${table.releaseRequestId} IS NULL) OR (${table.state} = 'released' AND ${table.releaseRequestId} IS NOT NULL)`
    ),
    check('booking_blocks_lock_ck', sql`${table.lockVersion} >= 1`)
  ]
);

export const bookingPricingPlans = mysqlTable(
  'booking_pricing_plans',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    resourceId: varchar('resource_id', { length: 36 }).notNull(),
    label: varchar('label', { length: 255 }).notNull(),
    currency: exactAscii('currency', { length: 3 }).notNull(),
    state: exactAscii('state', { length: 16 }).notNull().default('draft'),
    activeResourceId: varchar('active_resource_id', { length: 36 }),
    lockVersion: int('lock_version').notNull().default(1),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    publishedAt: datetime('published_at', { mode: 'date', fsp: 6 }),
    retiredAt: datetime('retired_at', { mode: 'date', fsp: 6 })
  },
  (table) => [
    foreignKey({
      name: 'booking_pricing_plans_resource_fk',
      columns: [table.resourceId],
      foreignColumns: [bookingResources.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_pricing_plans_active_resource_fk',
      columns: [table.activeResourceId],
      foreignColumns: [bookingResources.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('booking_pricing_plans_resource_id_unique').on(
      table.resourceId,
      table.id
    ),
    uniqueIndex('booking_pricing_plans_active_resource_unique').on(
      table.activeResourceId
    ),
    index('booking_pricing_plans_resource_state_updated_idx').on(
      table.resourceId,
      table.state,
      table.updatedAt,
      table.id
    ),
    check(
      'booking_pricing_plans_label_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.label})) > 0`
    ),
    check(
      'booking_pricing_plans_currency_ck',
      sql`${table.currency} REGEXP '^[A-Z]{3}$'`
    ),
    check(
      'booking_pricing_plans_state_ck',
      sql`${table.state} IN ('draft', 'active', 'retired')`
    ),
    check(
      'booking_pricing_plans_lifecycle_ck',
      sql`(${table.state} = 'draft' AND ${table.activeResourceId} IS NULL AND ${table.publishedAt} IS NULL AND ${table.retiredAt} IS NULL) OR (${table.state} = 'active' AND ${table.activeResourceId} IS NOT NULL AND ${table.activeResourceId} = ${table.resourceId} AND ${table.publishedAt} IS NOT NULL AND ${table.retiredAt} IS NULL) OR (${table.state} = 'retired' AND ${table.activeResourceId} IS NULL AND ${table.publishedAt} IS NOT NULL AND ${table.retiredAt} IS NOT NULL AND ${table.retiredAt} >= ${table.publishedAt})`
    ),
    check('booking_pricing_plans_lock_ck', sql`${table.lockVersion} >= 1`)
  ]
);

export const bookingPricingRules = mysqlTable(
  'booking_pricing_rules',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    planId: varchar('plan_id', { length: 36 }).notNull(),
    kind: exactAscii('kind', { length: 32 }).notNull(),
    priority: int('priority').notNull(),
    rateMinor: bigint('rate_minor', { mode: 'number', unsigned: true }),
    startDate: date('start_date', { mode: 'string' }),
    endDate: date('end_date', { mode: 'string' }),
    overrideDate: date('override_date', { mode: 'string' }),
    weekdayMask: int('weekday_mask', { unsigned: true }),
    basis: exactAscii('basis', { length: 16 }),
    amountMinor: bigint('amount_minor', { mode: 'number', unsigned: true }),
    minGuests: int('min_guests', { unsigned: true }),
    maxGuests: int('max_guests', { unsigned: true }),
    includedGuests: int('included_guests', { unsigned: true }),
    minimumNights: int('minimum_nights', { unsigned: true }),
    discountMode: exactAscii('discount_mode', { length: 16 }),
    basisPoints: int('basis_points', { unsigned: true }),
    lockVersion: int('lock_version').notNull().default(1),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    dateMatch: exactAscii('date_match', { length: 16 })
  },
  (table) => [
    foreignKey({
      name: 'booking_pricing_rules_plan_fk',
      columns: [table.planId],
      foreignColumns: [bookingPricingPlans.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    index('booking_pricing_rules_plan_kind_priority_idx').on(
      table.planId,
      table.kind,
      table.priority,
      table.id
    ),
    check(
      'booking_pricing_rules_date_match_ck',
      sql`${table.dateMatch} IS NULL OR (${table.kind} = 'minimum-stay' AND ${table.dateMatch} IN ('arrival', 'any-night'))`
    ),
    check(
      'booking_pricing_rules_kind_ck',
      sql`${table.kind} IN ('nightly-base', 'nightly-season', 'nightly-date-override', 'minimum-stay', 'cleaning-fee', 'occupancy-surcharge', 'pet-surcharge', 'full-payment-discount', 'length-of-stay-discount', 'stay-discount-exclusion')`
    ),
    check(
      'booking_pricing_rules_rate_bound_ck',
      sql`${table.rateMinor} IS NULL OR ${table.rateMinor} <= 9007199254740991`
    ),
    check(
      'booking_pricing_rules_dates_ck',
      sql`(${table.startDate} IS NULL AND ${table.endDate} IS NULL) OR (${table.startDate} IS NOT NULL AND ${table.endDate} IS NOT NULL AND ${table.startDate} < ${table.endDate})`
    ),
    check(
      'booking_pricing_rules_weekday_mask_ck',
      sql`${table.weekdayMask} IS NULL OR ${table.weekdayMask} BETWEEN 1 AND 127`
    ),
    check(
      'booking_pricing_rules_basis_ck',
      sql`${table.basis} IS NULL OR ${table.basis} IN ('per-stay', 'per-night')`
    ),
    check(
      'booking_pricing_rules_amount_bound_ck',
      sql`${table.amountMinor} IS NULL OR ${table.amountMinor} <= 9007199254740991`
    ),
    check(
      'booking_pricing_rules_guest_band_ck',
      sql`(${table.minGuests} IS NULL AND ${table.maxGuests} IS NULL) OR (${table.minGuests} IS NOT NULL AND (${table.maxGuests} IS NULL OR ${table.minGuests} <= ${table.maxGuests}))`
    ),
    check(
      'booking_pricing_rules_minimum_nights_ck',
      sql`${table.minimumNights} IS NULL OR ${table.minimumNights} >= 1`
    ),
    check(
      'booking_pricing_rules_basis_points_ck',
      sql`${table.basisPoints} IS NULL OR ${table.basisPoints} <= 10000`
    ),
    check(
      'booking_pricing_rules_kind_shape_ck',
      sql`(${table.kind} = 'nightly-base' AND ${table.rateMinor} IS NOT NULL AND ${table.startDate} IS NULL AND ${table.endDate} IS NULL AND ${table.overrideDate} IS NULL AND ${table.basis} IS NULL AND ${table.amountMinor} IS NULL AND ${table.minGuests} IS NULL AND ${table.maxGuests} IS NULL AND ${table.includedGuests} IS NULL AND ${table.minimumNights} IS NULL AND ${table.discountMode} IS NULL AND ${table.basisPoints} IS NULL) OR (${table.kind} = 'nightly-season' AND ${table.rateMinor} IS NOT NULL AND ${table.startDate} IS NOT NULL AND ${table.endDate} IS NOT NULL AND ${table.overrideDate} IS NULL AND ${table.basis} IS NULL AND ${table.amountMinor} IS NULL AND ${table.minGuests} IS NULL AND ${table.maxGuests} IS NULL AND ${table.includedGuests} IS NULL AND ${table.minimumNights} IS NULL AND ${table.discountMode} IS NULL AND ${table.basisPoints} IS NULL) OR (${table.kind} = 'nightly-date-override' AND ${table.rateMinor} IS NOT NULL AND ${table.startDate} IS NULL AND ${table.endDate} IS NULL AND ${table.overrideDate} IS NOT NULL AND ${table.weekdayMask} IS NULL AND ${table.basis} IS NULL AND ${table.amountMinor} IS NULL AND ${table.minGuests} IS NULL AND ${table.maxGuests} IS NULL AND ${table.includedGuests} IS NULL AND ${table.minimumNights} IS NULL AND ${table.discountMode} IS NULL AND ${table.basisPoints} IS NULL) OR (${table.kind} = 'minimum-stay' AND ${table.rateMinor} IS NULL AND ${table.overrideDate} IS NULL AND ${table.basis} IS NULL AND ${table.amountMinor} IS NULL AND ${table.minGuests} IS NULL AND ${table.maxGuests} IS NULL AND ${table.includedGuests} IS NULL AND ${table.minimumNights} IS NOT NULL AND ${table.discountMode} IS NULL AND ${table.basisPoints} IS NULL) OR (${table.kind} = 'cleaning-fee' AND ${table.rateMinor} IS NULL AND ${table.startDate} IS NULL AND ${table.endDate} IS NULL AND ${table.overrideDate} IS NULL AND ${table.weekdayMask} IS NULL AND ${table.basis} IS NOT NULL AND ${table.amountMinor} IS NOT NULL AND ${table.includedGuests} IS NULL AND ${table.minimumNights} IS NULL AND ${table.discountMode} IS NULL AND ${table.basisPoints} IS NULL) OR (${table.kind} = 'occupancy-surcharge' AND ${table.rateMinor} IS NULL AND ${table.startDate} IS NULL AND ${table.endDate} IS NULL AND ${table.overrideDate} IS NULL AND ${table.weekdayMask} IS NULL AND ${table.basis} IS NOT NULL AND ${table.amountMinor} IS NOT NULL AND ${table.minGuests} IS NULL AND ${table.maxGuests} IS NULL AND ${table.includedGuests} IS NOT NULL AND ${table.minimumNights} IS NULL AND ${table.discountMode} IS NULL AND ${table.basisPoints} IS NULL) OR (${table.kind} = 'pet-surcharge' AND ${table.rateMinor} IS NULL AND ${table.startDate} IS NULL AND ${table.endDate} IS NULL AND ${table.overrideDate} IS NULL AND ${table.weekdayMask} IS NULL AND ${table.basis} IS NOT NULL AND ${table.amountMinor} IS NOT NULL AND ${table.minGuests} IS NULL AND ${table.maxGuests} IS NULL AND ${table.includedGuests} IS NULL AND ${table.minimumNights} IS NULL AND ${table.discountMode} IS NULL AND ${table.basisPoints} IS NULL) OR (${table.kind} = 'full-payment-discount' AND ${table.rateMinor} IS NULL AND ${table.startDate} IS NULL AND ${table.endDate} IS NULL AND ${table.overrideDate} IS NULL AND ${table.weekdayMask} IS NULL AND ${table.basis} IS NULL AND ${table.minGuests} IS NULL AND ${table.maxGuests} IS NULL AND ${table.includedGuests} IS NULL AND ${table.minimumNights} IS NULL AND ${table.discountMode} IS NOT NULL AND ((${table.discountMode} = 'fixed-minor' AND ${table.amountMinor} IS NOT NULL AND ${table.basisPoints} IS NULL) OR (${table.discountMode} = 'basis-points' AND ${table.amountMinor} IS NULL AND ${table.basisPoints} IS NOT NULL))) OR (${table.kind} = 'length-of-stay-discount' AND ${table.rateMinor} IS NULL AND ${table.startDate} IS NULL AND ${table.endDate} IS NULL AND ${table.overrideDate} IS NULL AND ${table.weekdayMask} IS NULL AND ${table.basis} IS NULL AND ${table.amountMinor} IS NULL AND ${table.minGuests} IS NULL AND ${table.maxGuests} IS NULL AND ${table.includedGuests} IS NULL AND ${table.minimumNights} IS NOT NULL AND ${table.minimumNights} BETWEEN 1 AND 3660 AND ${table.discountMode} IS NULL AND ${table.basisPoints} IS NOT NULL AND ${table.basisPoints} BETWEEN 1 AND 10000) OR (${table.kind} = 'stay-discount-exclusion' AND ${table.rateMinor} IS NULL AND ${table.startDate} IS NOT NULL AND ${table.endDate} IS NOT NULL AND ${table.overrideDate} IS NULL AND ${table.weekdayMask} IS NULL AND ${table.basis} IS NULL AND ${table.amountMinor} IS NULL AND ${table.minGuests} IS NULL AND ${table.maxGuests} IS NULL AND ${table.includedGuests} IS NULL AND ${table.minimumNights} IS NULL AND ${table.discountMode} IS NULL AND ${table.basisPoints} IS NULL)`
    ),
    check('booking_pricing_rules_lock_ck', sql`${table.lockVersion} >= 1`)
  ]
);

export const bookingReservationPolicies = mysqlTable(
  'booking_reservation_policies',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    resourceId: varchar('resource_id', { length: 36 }).notNull(),
    label: varchar('label', { length: 255 }).notNull(),
    state: exactAscii('state', { length: 16 }).notNull().default('draft'),
    activeResourceId: varchar('active_resource_id', { length: 36 }),
    policyVersion: int('policy_version', { unsigned: true })
      .notNull()
      .default(1),
    snapshotVersion: exactAscii('snapshot_version', { length: 64 }).notNull(),
    snapshotHash: exactAscii('snapshot_hash', { length: 64 }).notNull(),
    snapshot: json('snapshot').notNull(),
    lockVersion: int('lock_version', { unsigned: true }).notNull().default(1),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    publishedAt: datetime('published_at', { mode: 'date', fsp: 6 }),
    retiredAt: datetime('retired_at', { mode: 'date', fsp: 6 })
  },
  (table) => [
    foreignKey({
      name: 'booking_reservation_policies_resource_fk',
      columns: [table.resourceId],
      foreignColumns: [bookingResources.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_reservation_policies_active_resource_fk',
      columns: [table.activeResourceId],
      foreignColumns: [bookingResources.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('booking_reservation_policies_resource_id_unique').on(
      table.resourceId,
      table.id
    ),
    uniqueIndex('booking_reservation_policies_resource_evidence_unique').on(
      table.resourceId,
      table.id,
      table.policyVersion,
      table.snapshotHash
    ),
    uniqueIndex('booking_reservation_policies_active_resource_unique').on(
      table.activeResourceId
    ),
    index('booking_reservation_policies_resource_state_updated_idx').on(
      table.resourceId,
      table.state,
      table.updatedAt,
      table.id
    ),
    check(
      'booking_reservation_policies_label_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.label})) > 0`
    ),
    check(
      'booking_reservation_policies_state_ck',
      sql`${table.state} IN ('draft', 'active', 'retired')`
    ),
    check(
      'booking_reservation_policies_snapshot_version_ck',
      sql`${table.snapshotVersion} IN ('booking-reservation-policy-v1', 'booking-reservation-policy-v2', 'booking-reservation-policy-v3')`
    ),
    check(
      'booking_reservation_policies_snapshot_hash_ck',
      sql`${table.snapshotHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_reservation_policies_snapshot_json_ck',
      sql`JSON_VALID(${table.snapshot})`
    ),
    check(
      'booking_reservation_policies_snapshot_size_ck',
      sql`OCTET_LENGTH(CAST(${table.snapshot} AS CHAR CHARACTER SET utf8mb4)) BETWEEN 1 AND 1048576`
    ),
    check(
      'booking_reservation_policies_lifecycle_ck',
      sql`(${table.state} = 'draft' AND ${table.activeResourceId} IS NULL AND ${table.publishedAt} IS NULL AND ${table.retiredAt} IS NULL) OR (${table.state} = 'active' AND ${table.activeResourceId} = ${table.resourceId} AND ${table.publishedAt} IS NOT NULL AND ${table.retiredAt} IS NULL) OR (${table.state} = 'retired' AND ${table.activeResourceId} IS NULL AND ${table.publishedAt} IS NOT NULL AND ${table.retiredAt} IS NOT NULL AND ${table.retiredAt} >= ${table.publishedAt})`
    ),
    check(
      'booking_reservation_policies_lock_ck',
      sql`${table.lockVersion} >= 1`
    ),
    check(
      'booking_reservation_policies_policy_version_ck',
      sql`${table.policyVersion} >= 1`
    ),
    check(
      'booking_reservation_policies_timestamp_domain_ck',
      sql`${table.createdAt} >= '1000-01-01 00:00:00' AND ${table.createdAt} <= '9999-12-31 23:59:59.999999' AND ${table.updatedAt} >= '1000-01-01 00:00:00' AND ${table.updatedAt} <= '9999-12-31 23:59:59.999999' AND (${table.publishedAt} IS NULL OR (${table.publishedAt} >= '1000-01-01 00:00:00' AND ${table.publishedAt} <= '9999-12-31 23:59:59.999999')) AND (${table.retiredAt} IS NULL OR (${table.retiredAt} >= '1000-01-01 00:00:00' AND ${table.retiredAt} <= '9999-12-31 23:59:59.999999'))`
    ),
    check(
      'booking_reservation_policies_timestamp_order_ck',
      sql`${table.createdAt} <= ${table.updatedAt} AND (${table.publishedAt} IS NULL OR ${table.publishedAt} >= ${table.createdAt}) AND (${table.retiredAt} IS NULL OR ${table.retiredAt} >= ${table.publishedAt})`
    )
  ]
);

export const bookingQuotes = mysqlTable(
  'booking_quotes',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    resourceId: varchar('resource_id', { length: 36 }).notNull(),
    resourceVersion: int('resource_version', { unsigned: true }).notNull(),
    resourceCode: exactToken('resource_code', { length: 128 }).notNull(),
    resourceLabel: varchar('resource_label', { length: 255 }).notNull(),
    resourceTimezone: exactAscii('resource_timezone', { length: 64 }).notNull(),
    resourceCurrency: exactAscii('resource_currency', { length: 3 }).notNull(),
    pricingPlanId: varchar('pricing_plan_id', { length: 36 }).notNull(),
    pricingPlanVersion: int('pricing_plan_version', {
      unsigned: true
    }).notNull(),
    reservationPolicyId: varchar('reservation_policy_id', { length: 36 }),
    reservationPolicyVersion: int('reservation_policy_version', {
      unsigned: true
    }),
    reservationPolicyHash: exactAscii('reservation_policy_hash', {
      length: 64
    }),
    evaluatorVersion: exactAscii('evaluator_version', { length: 64 }).notNull(),
    snapshotVersion: exactAscii('snapshot_version', { length: 64 }).notNull(),
    snapshotHash: exactAscii('snapshot_hash', { length: 64 }).notNull(),
    snapshot: json('snapshot').notNull(),
    arrival: date('arrival', { mode: 'string' }).notNull(),
    departure: date('departure', { mode: 'string' }).notNull(),
    adults: int('adults', { unsigned: true }).notNull(),
    children: int('children', { unsigned: true }).notNull(),
    pets: int('pets', { unsigned: true }).notNull(),
    payment: exactAscii('payment', { length: 16 }).notNull(),
    accommodationTotalMinor: bigint('accommodation_total_minor', {
      mode: 'number',
      unsigned: true
    }).notNull(),
    mandatoryFeesTotalMinor: bigint('mandatory_fees_total_minor', {
      mode: 'number',
      unsigned: true
    }).notNull(),
    discountTotalMinor: bigint('discount_total_minor', {
      mode: 'number',
      unsigned: true
    }).notNull(),
    grandTotalMinor: bigint('grand_total_minor', {
      mode: 'number',
      unsigned: true
    }).notNull(),
    issuedAt: datetime('issued_at', { mode: 'date', fsp: 6 }).notNull(),
    offerExpiresAt: datetime('offer_expires_at', { mode: 'date', fsp: 6 }),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`)
  },
  (table) => [
    foreignKey({
      name: 'booking_quotes_resource_fk',
      columns: [table.resourceId],
      foreignColumns: [bookingResources.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_quotes_resource_plan_fk',
      columns: [table.resourceId, table.pricingPlanId],
      foreignColumns: [bookingPricingPlans.resourceId, bookingPricingPlans.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_quotes_resource_policy_fk',
      columns: [
        table.resourceId,
        table.reservationPolicyId,
        table.reservationPolicyVersion,
        table.reservationPolicyHash
      ],
      foreignColumns: [
        bookingReservationPolicies.resourceId,
        bookingReservationPolicies.id,
        bookingReservationPolicies.policyVersion,
        bookingReservationPolicies.snapshotHash
      ]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('booking_quotes_resource_id_hash_dates_unique').on(
      table.resourceId,
      table.id,
      table.snapshotHash,
      table.arrival,
      table.departure
    ),
    uniqueIndex('booking_quotes_resource_id_snapshot_unique').on(
      table.resourceId,
      table.id,
      table.snapshotHash
    ),
    index('booking_quotes_resource_issued_idx').on(
      table.resourceId,
      table.issuedAt,
      table.id
    ),
    index('booking_quotes_resource_dates_idx').on(
      table.resourceId,
      table.arrival,
      table.departure,
      table.id
    ),
    index('booking_quotes_plan_issued_idx').on(
      table.pricingPlanId,
      table.issuedAt,
      table.id
    ),
    index('booking_quotes_policy_issued_idx').on(
      table.reservationPolicyId,
      table.issuedAt,
      table.id
    ),
    index('booking_quotes_policy_evidence_idx').on(
      table.resourceId,
      table.reservationPolicyId,
      table.reservationPolicyVersion,
      table.reservationPolicyHash
    ),
    check(
      'booking_quotes_resource_version_ck',
      sql`${table.resourceVersion} >= 1`
    ),
    check(
      'booking_quotes_plan_version_ck',
      sql`${table.pricingPlanVersion} >= 1`
    ),
    check(
      'booking_quotes_resource_code_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.resourceCode})) > 0`
    ),
    check(
      'booking_quotes_resource_label_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.resourceLabel})) > 0`
    ),
    check(
      'booking_quotes_timezone_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.resourceTimezone})) > 0`
    ),
    check(
      'booking_quotes_currency_ck',
      sql`${table.resourceCurrency} REGEXP '^[A-Z]{3}$'`
    ),
    check(
      'booking_quotes_evaluator_version_ck',
      sql`${table.evaluatorVersion} = 'booking-pricing-v1'`
    ),
    check(
      'booking_quotes_snapshot_version_ck',
      sql`${table.snapshotVersion} IN ('booking-quote-snapshot-v1', 'booking-quote-snapshot-v2')`
    ),
    check(
      'booking_quotes_policy_shape_ck',
      sql`(${table.snapshotVersion} = 'booking-quote-snapshot-v1' AND ${table.reservationPolicyId} IS NULL AND ${table.reservationPolicyVersion} IS NULL AND ${table.reservationPolicyHash} IS NULL) OR (${table.snapshotVersion} = 'booking-quote-snapshot-v2' AND ${table.reservationPolicyId} IS NOT NULL AND ${table.reservationPolicyVersion} IS NOT NULL AND ${table.reservationPolicyHash} REGEXP '^[0-9a-f]{64}$')`
    ),
    check(
      'booking_quotes_hash_ck',
      sql`${table.snapshotHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_quotes_snapshot_json_ck',
      sql`JSON_VALID(${table.snapshot})`
    ),
    check(
      'booking_quotes_snapshot_size_ck',
      sql`OCTET_LENGTH(CAST(${table.snapshot} AS CHAR CHARACTER SET utf8mb4)) BETWEEN 1 AND 8388608`
    ),
    check(
      'booking_quotes_date_domain_ck',
      sql`${table.arrival} >= '1000-01-01' AND ${table.departure} <= '9999-12-31'`
    ),
    check(
      'booking_quotes_dates_ck',
      sql`${table.departure} > ${table.arrival}`
    ),
    check(
      'booking_quotes_payment_ck',
      sql`${table.payment} IN ('deposit', 'full')`
    ),
    check(
      'booking_quotes_party_bounds_ck',
      sql`${table.adults} + ${table.children} <= 1000 AND ${table.pets} <= 2`
    ),
    check(
      'booking_quotes_money_bounds_ck',
      sql`${table.accommodationTotalMinor} <= 9007199254740991 AND ${table.mandatoryFeesTotalMinor} <= 9007199254740991 AND ${table.discountTotalMinor} <= 9007199254740991 AND ${table.grandTotalMinor} <= 9007199254740991`
    ),
    check(
      'booking_quotes_total_equation_ck',
      sql`${table.grandTotalMinor} + ${table.discountTotalMinor} = ${table.accommodationTotalMinor} + ${table.mandatoryFeesTotalMinor}`
    ),
    check(
      'booking_quotes_expiry_ck',
      sql`${table.offerExpiresAt} IS NULL OR ${table.offerExpiresAt} > ${table.issuedAt}`
    ),
    check(
      'booking_quotes_timestamp_domain_ck',
      sql`${table.issuedAt} >= '1000-01-01 00:00:00' AND ${table.issuedAt} <= '9999-12-31 23:59:59.999999' AND ${table.createdAt} >= '1000-01-01 00:00:00' AND ${table.createdAt} <= '9999-12-31 23:59:59.999999' AND (${table.offerExpiresAt} IS NULL OR (${table.offerExpiresAt} >= '1000-01-01 00:00:00' AND ${table.offerExpiresAt} <= '9999-12-31 23:59:59.999999'))`
    )
  ]
);

export const bookingHolds = mysqlTable(
  'booking_holds',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    resourceId: varchar('resource_id', { length: 36 }).notNull(),
    quoteId: varchar('quote_id', { length: 36 }).notNull(),
    quoteSnapshotHash: exactAscii('quote_snapshot_hash', {
      length: 64
    }).notNull(),
    arrival: date('arrival', { mode: 'string' }).notNull(),
    departure: date('departure', { mode: 'string' }).notNull(),
    state: exactAscii('state', { length: 16 }).notNull().default('active'),
    expiresAt: datetime('expires_at', { mode: 'date', fsp: 6 }).notNull(),
    releasedAt: datetime('released_at', { mode: 'date', fsp: 6 }),
    confirmedAt: datetime('confirmed_at', { mode: 'date', fsp: 6 }),
    lockVersion: int('lock_version', { unsigned: true }).notNull().default(1),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`)
  },
  (table) => [
    foreignKey({
      name: 'booking_holds_resource_fk',
      columns: [table.resourceId],
      foreignColumns: [bookingResources.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_holds_quote_fk',
      columns: [
        table.resourceId,
        table.quoteId,
        table.quoteSnapshotHash,
        table.arrival,
        table.departure
      ],
      foreignColumns: [
        bookingQuotes.resourceId,
        bookingQuotes.id,
        bookingQuotes.snapshotHash,
        bookingQuotes.arrival,
        bookingQuotes.departure
      ]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('booking_holds_quote_unique').on(table.quoteId),
    uniqueIndex('booking_holds_resource_id_quote_hash_dates_unique').on(
      table.resourceId,
      table.id,
      table.quoteId,
      table.quoteSnapshotHash,
      table.arrival,
      table.departure
    ),
    uniqueIndex('booking_holds_resource_id_id_quote_hash_unique').on(
      table.resourceId,
      table.id,
      table.quoteId,
      table.quoteSnapshotHash
    ),
    index('booking_holds_resource_state_dates_idx').on(
      table.resourceId,
      table.state,
      table.arrival,
      table.departure,
      table.id
    ),
    index('booking_holds_resource_state_expiry_idx').on(
      table.resourceId,
      table.state,
      table.expiresAt,
      table.id
    ),
    check(
      'booking_holds_hash_ck',
      sql`${table.quoteSnapshotHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_holds_dates_ck',
      sql`${table.arrival} >= '1000-01-01' AND ${table.departure} <= '9999-12-31' AND ${table.departure} > ${table.arrival}`
    ),
    check(
      'booking_holds_state_ck',
      sql`${table.state} IN ('active', 'released', 'confirmed')`
    ),
    check(
      'booking_holds_lifecycle_ck',
      sql`(${table.state} = 'active' AND ${table.releasedAt} IS NULL AND ${table.confirmedAt} IS NULL) OR (${table.state} = 'released' AND ${table.releasedAt} IS NOT NULL AND ${table.confirmedAt} IS NULL) OR (${table.state} = 'confirmed' AND ${table.releasedAt} IS NULL AND ${table.confirmedAt} IS NOT NULL)`
    ),
    check(
      'booking_holds_timestamp_domain_ck',
      sql`${table.expiresAt} >= '1000-01-01 00:00:00' AND ${table.expiresAt} <= '9999-12-31 23:59:59.999999' AND ${table.createdAt} >= '1000-01-01 00:00:00' AND ${table.createdAt} <= '9999-12-31 23:59:59.999999' AND ${table.updatedAt} >= '1000-01-01 00:00:00' AND ${table.updatedAt} <= '9999-12-31 23:59:59.999999' AND (${table.releasedAt} IS NULL OR (${table.releasedAt} >= '1000-01-01 00:00:00' AND ${table.releasedAt} <= '9999-12-31 23:59:59.999999')) AND (${table.confirmedAt} IS NULL OR (${table.confirmedAt} >= '1000-01-01 00:00:00' AND ${table.confirmedAt} <= '9999-12-31 23:59:59.999999'))`
    ),
    check(
      'booking_holds_timestamp_order_ck',
      sql`${table.createdAt} <= ${table.updatedAt} AND ${table.expiresAt} > ${table.createdAt} AND (${table.state} <> 'active' OR ${table.updatedAt} < ${table.expiresAt}) AND (${table.releasedAt} IS NULL OR (${table.releasedAt} = ${table.updatedAt} AND ${table.releasedAt} >= ${table.createdAt})) AND (${table.confirmedAt} IS NULL OR (${table.confirmedAt} = ${table.updatedAt} AND ${table.confirmedAt} >= ${table.createdAt} AND ${table.confirmedAt} < ${table.expiresAt}))`
    ),
    check('booking_holds_lock_ck', sql`${table.lockVersion} >= 1`)
  ]
);

/**
 * A payment hold is a separate availability authority.  `offerHoldId` is
 * immutable provenance only: payment preparation releases that original offer
 * hold before this row becomes active.  This table deliberately stores only
 * Booking evidence and opaque Payments identifiers live on schedule items.
 */
export const bookingPaymentHolds = mysqlTable(
  'booking_payment_holds',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    resourceId: varchar('resource_id', { length: 36 }).notNull(),
    offerHoldId: varchar('offer_hold_id', { length: 36 }).notNull(),
    quoteId: varchar('quote_id', { length: 36 }).notNull(),
    quoteSnapshotHash: exactAscii('quote_snapshot_hash', {
      length: 64
    }).notNull(),
    arrival: date('arrival', { mode: 'string' }).notNull(),
    departure: date('departure', { mode: 'string' }).notNull(),
    currency: exactAscii('currency', { length: 3 }).notNull(),
    state: exactAscii('state', { length: 16 }).notNull().default('active'),
    expiresAt: datetime('expires_at', { mode: 'date', fsp: 6 }).notNull(),
    releasedAt: datetime('released_at', { mode: 'date', fsp: 6 }),
    confirmedAt: datetime('confirmed_at', { mode: 'date', fsp: 6 }),
    lockVersion: int('lock_version', { unsigned: true }).notNull().default(1),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`)
  },
  (table) => [
    foreignKey({
      name: 'booking_payment_holds_resource_fk',
      columns: [table.resourceId],
      foreignColumns: [bookingResources.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_payment_holds_offer_hold_fk',
      columns: [
        table.resourceId,
        table.offerHoldId,
        table.quoteId,
        table.quoteSnapshotHash,
        table.arrival,
        table.departure
      ],
      foreignColumns: [
        bookingHolds.resourceId,
        bookingHolds.id,
        bookingHolds.quoteId,
        bookingHolds.quoteSnapshotHash,
        bookingHolds.arrival,
        bookingHolds.departure
      ]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('booking_payment_holds_offer_hold_unique').on(
      table.offerHoldId
    ),
    uniqueIndex('booking_payment_holds_resume_identity_unique').on(
      table.resourceId,
      table.id,
      table.quoteId,
      table.quoteSnapshotHash
    ),
    uniqueIndex('booking_payment_holds_resource_id_quote_dates_unique').on(
      table.resourceId,
      table.id,
      table.quoteId,
      table.quoteSnapshotHash,
      table.arrival,
      table.departure
    ),
    index('booking_payment_holds_resource_state_expiry_dates_idx').on(
      table.resourceId,
      table.state,
      table.expiresAt,
      table.arrival,
      table.departure,
      table.id
    ),
    check(
      'booking_payment_holds_quote_hash_ck',
      sql`${table.quoteSnapshotHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_payment_holds_currency_ck',
      sql`${table.currency} REGEXP '^[A-Z]{3}$'`
    ),
    check(
      'booking_payment_holds_dates_ck',
      sql`${table.arrival} >= '1000-01-01' AND ${table.departure} <= '9999-12-31' AND ${table.departure} > ${table.arrival}`
    ),
    check(
      'booking_payment_holds_state_ck',
      sql`${table.state} IN ('active', 'released', 'confirmed', 'expired')`
    ),
    check(
      'booking_payment_holds_lifecycle_ck',
      sql`(${table.state} = 'active' AND ${table.releasedAt} IS NULL AND ${table.confirmedAt} IS NULL) OR (${table.state} IN ('released', 'expired') AND ${table.releasedAt} IS NOT NULL AND ${table.confirmedAt} IS NULL) OR (${table.state} = 'confirmed' AND ${table.releasedAt} IS NULL AND ${table.confirmedAt} IS NOT NULL)`
    ),
    check(
      'booking_payment_holds_timestamp_order_ck',
      sql`${table.createdAt} <= ${table.updatedAt} AND ${table.expiresAt} > ${table.createdAt} AND (${table.state} <> 'active' OR ${table.updatedAt} < ${table.expiresAt}) AND (${table.releasedAt} IS NULL OR (${table.releasedAt} = ${table.updatedAt} AND ${table.releasedAt} >= ${table.createdAt})) AND (${table.confirmedAt} IS NULL OR (${table.confirmedAt} = ${table.updatedAt} AND ${table.confirmedAt} >= ${table.createdAt} AND ${table.confirmedAt} < ${table.expiresAt}))`
    ),
    check('booking_payment_holds_lock_ck', sql`${table.lockVersion} >= 1`)
  ]
);

/**
 * Booking-owned, deliberately private evidence for a reservation confirmation.
 * A draft row gives installation orchestration a stable subject id before it
 * asks CRM/Consent to produce their independently idempotent records.
 */
export const bookingReservationIntakes = mysqlTable(
  'booking_reservation_intakes',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    resourceId: varchar('resource_id', { length: 36 }).notNull(),
    holdId: varchar('hold_id', { length: 36 }).notNull(),
    /** NULL for the unchanged no-payment path; otherwise payment authority. */
    paymentHoldId: varchar('payment_hold_id', { length: 36 }),
    quoteId: varchar('quote_id', { length: 36 }).notNull(),
    quoteSnapshotHash: exactAscii('quote_snapshot_hash', {
      length: 64
    }).notNull(),
    arrival: date('arrival', { mode: 'string' }).notNull(),
    departure: date('departure', { mode: 'string' }).notNull(),
    state: exactAscii('state', { length: 16 }).notNull().default('draft'),
    privacyState: exactAscii('privacy_state', { length: 16 })
      .notNull()
      .default('active'),
    partyId: exactToken('party_id', { length: 120 }),
    partyVersion: int('party_version', { unsigned: true }),
    snapshotVersion: exactAscii('snapshot_version', { length: 64 }),
    snapshotHash: exactAscii('snapshot_hash', { length: 64 }),
    snapshot: json('snapshot'),
    lockVersion: int('lock_version', { unsigned: true }).notNull().default(1),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    preparedAt: datetime('prepared_at', { mode: 'date', fsp: 6 }),
    confirmedAt: datetime('confirmed_at', { mode: 'date', fsp: 6 }),
    anonymizedAt: datetime('anonymized_at', { mode: 'date', fsp: 6 })
  },
  (table) => [
    foreignKey({
      name: 'booking_reservation_intakes_hold_fk',
      columns: [
        table.resourceId,
        table.holdId,
        table.quoteId,
        table.quoteSnapshotHash,
        table.arrival,
        table.departure
      ],
      foreignColumns: [
        bookingHolds.resourceId,
        bookingHolds.id,
        bookingHolds.quoteId,
        bookingHolds.quoteSnapshotHash,
        bookingHolds.arrival,
        bookingHolds.departure
      ]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_reservation_intakes_payment_hold_fk',
      columns: [
        table.resourceId,
        table.paymentHoldId,
        table.quoteId,
        table.quoteSnapshotHash,
        table.arrival,
        table.departure
      ],
      foreignColumns: [
        bookingPaymentHolds.resourceId,
        bookingPaymentHolds.id,
        bookingPaymentHolds.quoteId,
        bookingPaymentHolds.quoteSnapshotHash,
        bookingPaymentHolds.arrival,
        bookingPaymentHolds.departure
      ]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('booking_reservation_intakes_hold_unique').on(table.holdId),
    uniqueIndex('booking_reservation_intakes_payment_hold_unique').on(
      table.paymentHoldId
    ),
    uniqueIndex('booking_reservation_intakes_payment_hold_identity_unique').on(
      table.resourceId,
      table.id,
      table.quoteId,
      table.quoteSnapshotHash,
      table.arrival,
      table.departure
    ),
    index('booking_reservation_intakes_payment_hold_fk_idx').on(
      table.resourceId,
      table.paymentHoldId,
      table.quoteId,
      table.quoteSnapshotHash,
      table.arrival,
      table.departure
    ),
    uniqueIndex('booking_reservation_intakes_party_unique').on(
      table.id,
      table.partyId,
      table.partyVersion
    ),
    uniqueIndex('booking_reservation_intakes_legal_party_unique').on(
      table.id,
      table.partyId
    ),
    uniqueIndex('booking_reservation_intakes_evidence_unique').on(
      table.resourceId,
      table.id,
      table.quoteId,
      table.quoteSnapshotHash,
      table.arrival,
      table.departure,
      table.snapshotHash
    ),
    index('booking_reservation_intakes_quote_idx').on(
      table.resourceId,
      table.quoteId,
      table.quoteSnapshotHash,
      table.id
    ),
    index('booking_reservation_intakes_party_state_updated_idx').on(
      table.partyId,
      table.state,
      table.updatedAt,
      table.id
    ),
    index('booking_reservation_intakes_privacy_state_updated_idx').on(
      table.privacyState,
      table.updatedAt,
      table.id
    ),
    check(
      'booking_reservation_intakes_quote_hash_ck',
      sql`${table.quoteSnapshotHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_reservation_intakes_snapshot_hash_ck',
      sql`${table.snapshotHash} IS NULL OR ${table.snapshotHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_reservation_intakes_dates_ck',
      sql`${table.arrival} >= '1000-01-01' AND ${table.departure} <= '9999-12-31' AND ${table.departure} > ${table.arrival}`
    ),
    check(
      'booking_reservation_intakes_state_ck',
      sql`${table.state} IN ('draft', 'prepared', 'confirmed')`
    ),
    check(
      'booking_reservation_intakes_privacy_state_ck',
      sql`${table.privacyState} IN ('active', 'restricted', 'anonymized')`
    ),
    check(
      'booking_reservation_intakes_party_ck',
      sql`${table.partyId} IS NULL OR CHAR_LENGTH(TRIM(${table.partyId})) > 0`
    ),
    check(
      'booking_reservation_intakes_party_version_ck',
      sql`${table.partyVersion} IS NULL OR ${table.partyVersion} >= 1`
    ),
    check(
      'booking_reservation_intakes_snapshot_version_ck',
      sql`${table.snapshotVersion} IS NULL OR ${table.snapshotVersion} = 'booking-reservation-intake-v1'`
    ),
    check(
      'booking_reservation_intakes_snapshot_json_ck',
      sql`${table.snapshot} IS NULL OR JSON_VALID(${table.snapshot})`
    ),
    check(
      'booking_reservation_intakes_snapshot_size_ck',
      sql`${table.snapshot} IS NULL OR OCTET_LENGTH(CAST(${table.snapshot} AS CHAR CHARACTER SET utf8mb4)) BETWEEN 1 AND 65536`
    ),
    check(
      'booking_reservation_intakes_lifecycle_ck',
      sql`(${table.state} = 'draft' AND ${table.privacyState} = 'active' AND ${table.partyId} IS NULL AND ${table.partyVersion} IS NULL AND ${table.snapshotVersion} IS NULL AND ${table.snapshotHash} IS NULL AND ${table.snapshot} IS NULL AND ${table.preparedAt} IS NULL AND ${table.confirmedAt} IS NULL AND ${table.anonymizedAt} IS NULL) OR (${table.state} = 'prepared' AND ${table.privacyState} IN ('active', 'restricted') AND ${table.partyId} IS NOT NULL AND ${table.partyVersion} IS NOT NULL AND ${table.snapshotVersion} IS NOT NULL AND ${table.snapshotHash} IS NOT NULL AND ${table.snapshot} IS NOT NULL AND ${table.preparedAt} IS NOT NULL AND ${table.confirmedAt} IS NULL AND ${table.anonymizedAt} IS NULL) OR (${table.state} = 'confirmed' AND ${table.privacyState} IN ('active', 'restricted') AND ${table.partyId} IS NOT NULL AND ${table.partyVersion} IS NOT NULL AND ${table.snapshotVersion} IS NOT NULL AND ${table.snapshotHash} IS NOT NULL AND ${table.snapshot} IS NOT NULL AND ${table.preparedAt} IS NOT NULL AND ${table.confirmedAt} IS NOT NULL AND ${table.confirmedAt} >= ${table.preparedAt} AND ${table.anonymizedAt} IS NULL) OR (${table.state} = 'prepared' AND ${table.privacyState} = 'anonymized' AND ${table.partyId} IS NULL AND ${table.partyVersion} IS NULL AND ${table.snapshotVersion} IS NULL AND ${table.snapshotHash} IS NOT NULL AND ${table.snapshot} IS NULL AND ${table.preparedAt} IS NOT NULL AND ${table.confirmedAt} IS NULL AND ${table.anonymizedAt} IS NOT NULL AND ${table.anonymizedAt} >= ${table.preparedAt}) OR (${table.state} = 'confirmed' AND ${table.privacyState} = 'anonymized' AND ${table.partyId} IS NULL AND ${table.partyVersion} IS NULL AND ${table.snapshotVersion} IS NULL AND ${table.snapshotHash} IS NOT NULL AND ${table.snapshot} IS NULL AND ${table.preparedAt} IS NOT NULL AND ${table.confirmedAt} IS NOT NULL AND ${table.confirmedAt} >= ${table.preparedAt} AND ${table.anonymizedAt} IS NOT NULL AND ${table.anonymizedAt} >= ${table.preparedAt})`
    ),
    check('booking_reservation_intakes_lock_ck', sql`${table.lockVersion} >= 1`)
  ]
);

/**
 * Booking's opaque, dependent retention ledger. It deliberately stores only
 * operation evidence and bounded outcomes; CRM party identity and payloads
 * remain owned by their respective retention participants.
 */
export const bookingPrivacyActions = mysqlTable(
  'booking_privacy_actions',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    requestId: exactToken('request_id', { length: 128 }).notNull(),
    requestHash: exactAsciiFixed('request_hash', { length: 64 }).notNull(),
    operation: exactAscii('operation', { length: 24 }).notNull(),
    outcome: exactAscii('outcome', { length: 16 }).notNull(),
    familyCommitment: exactAsciiFixed('family_commitment', {
      length: 64
    }).notNull(),
    canonicalVersion: int('canonical_version', { unsigned: true }).notNull(),
    actorId: exactToken('actor_id', { length: 120 }).notNull(),
    auditCorrelationId: exactToken('audit_correlation_id', {
      length: 128
    }).notNull(),
    retainEvidence: boolean('retain_evidence'),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    completedAt: datetime('completed_at', { mode: 'date', fsp: 6 })
  },
  (table) => [
    uniqueIndex('booking_privacy_actions_request_unique').on(table.requestId),
    index('booking_privacy_actions_operation_outcome_idx').on(
      table.operation,
      table.outcome,
      table.createdAt,
      table.id
    ),
    check(
      'booking_privacy_actions_id_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.id})) > 0`
    ),
    check(
      'booking_privacy_actions_request_id_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.requestId})) > 0`
    ),
    check(
      'booking_privacy_actions_request_hash_ck',
      sql`${table.requestHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_privacy_actions_operation_ck',
      sql`${table.operation} IN ('export', 'restrict', 'anonymize', 'place-legal-hold', 'release-legal-hold')`
    ),
    check(
      'booking_privacy_actions_outcome_ck',
      sql`${table.outcome} IN ('completed', 'pending', 'blocked', 'unavailable', 'not-found')`
    ),
    check(
      'booking_privacy_actions_family_commitment_ck',
      sql`${table.familyCommitment} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_privacy_actions_canonical_version_ck',
      sql`${table.canonicalVersion} >= 1`
    ),
    check(
      'booking_privacy_actions_actor_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.actorId})) > 0`
    ),
    check(
      'booking_privacy_actions_audit_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.auditCorrelationId})) > 0`
    ),
    check(
      'booking_privacy_actions_retain_evidence_ck',
      sql`(${table.operation} = 'anonymize' AND ${table.retainEvidence} IN (0, 1)) OR (${table.operation} <> 'anonymize' AND ${table.retainEvidence} IS NULL)`
    ),
    check(
      'booking_privacy_actions_completed_pair_ck',
      sql`(${table.outcome} = 'completed' AND ${table.completedAt} IS NOT NULL) OR (${table.outcome} <> 'completed' AND ${table.completedAt} IS NULL)`
    ),
    check(
      'booking_privacy_actions_timestamp_domain_ck',
      sql`${table.createdAt} >= '1000-01-01 00:00:00.000000' AND ${table.createdAt} <= '9999-12-31 23:59:59.999999' AND (${table.completedAt} IS NULL OR (${table.completedAt} >= '1000-01-01 00:00:00.000000' AND ${table.completedAt} <= '9999-12-31 23:59:59.999999'))`
    ),
    check(
      'booking_privacy_actions_timestamp_order_ck',
      sql`${table.completedAt} IS NULL OR ${table.completedAt} >= ${table.createdAt}`
    )
  ]
);

export const bookingPrivacyActionBlockers = mysqlTable(
  'booking_privacy_action_blockers',
  {
    actionId: varchar('action_id', { length: 36 }).notNull(),
    blockerCode: exactAscii('blocker_code', { length: 64 }).notNull(),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`)
  },
  (table) => [
    primaryKey({
      name: 'booking_privacy_action_blockers_pk',
      columns: [table.actionId, table.blockerCode]
    }),
    foreignKey({
      name: 'booking_privacy_action_blockers_action_fk',
      columns: [table.actionId],
      foreignColumns: [bookingPrivacyActions.id]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    index('booking_privacy_action_blockers_blocker_idx').on(
      table.blockerCode,
      table.createdAt,
      table.actionId
    ),
    check(
      'booking_privacy_action_blockers_action_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.actionId})) > 0`
    ),
    check(
      'booking_privacy_action_blockers_code_ck',
      sql`${table.blockerCode} IN ('participant-not-configured', 'participant-unavailable', 'subject-not-found', 'legal-hold-active', 'statutory-retention', 'external-retention', 'unsupported-operation', 'conflict', 'validation')`
    ),
    check(
      'booking_privacy_action_blockers_timestamp_domain_ck',
      sql`${table.createdAt} >= '1000-01-01 00:00:00.000000' AND ${table.createdAt} <= '9999-12-31 23:59:59.999999'`
    )
  ]
);

export const bookingPartyLegalHoldStates = mysqlTable(
  'booking_party_legal_hold_states',
  {
    partyId: exactToken('party_id', { length: 120 }).primaryKey(),
    active: boolean('active').notNull().default(true),
    reasonCode: exactAscii('reason_code', { length: 64 }).notNull(),
    placedActionId: varchar('placed_action_id', { length: 36 }).notNull(),
    placedAt: datetime('placed_at', { mode: 'date', fsp: 6 }).notNull(),
    releasedActionId: varchar('released_action_id', { length: 36 }),
    releasedAt: datetime('released_at', { mode: 'date', fsp: 6 }),
    lockVersion: int('lock_version', { unsigned: true }).notNull().default(1),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`)
  },
  (table) => [
    foreignKey({
      name: 'booking_party_legal_hold_states_placed_action_fk',
      columns: [table.placedActionId],
      foreignColumns: [bookingPrivacyActions.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_party_legal_hold_states_released_action_fk',
      columns: [table.releasedActionId],
      foreignColumns: [bookingPrivacyActions.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    index('booking_party_legal_hold_states_placed_action_idx').on(
      table.placedActionId
    ),
    index('booking_party_legal_hold_states_released_action_idx').on(
      table.releasedActionId
    ),
    index('booking_party_legal_hold_states_active_idx').on(
      table.active,
      table.partyId
    ),
    check(
      'booking_party_legal_hold_states_party_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.partyId})) > 0`
    ),
    check(
      'booking_party_legal_hold_states_reason_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.reasonCode})) > 0`
    ),
    check(
      'booking_party_legal_hold_states_placed_action_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.placedActionId})) > 0`
    ),
    check(
      'booking_party_legal_hold_states_released_action_nonblank_ck',
      sql`${table.releasedActionId} IS NULL OR CHAR_LENGTH(TRIM(${table.releasedActionId})) > 0`
    ),
    check(
      'booking_party_legal_hold_states_active_ck',
      sql`${table.active} IN (0, 1)`
    ),
    check(
      'booking_party_legal_hold_states_lifecycle_ck',
      sql`(${table.active} = 1 AND ${table.releasedActionId} IS NULL AND ${table.releasedAt} IS NULL) OR (${table.active} = 0 AND ${table.releasedActionId} IS NOT NULL AND ${table.releasedAt} IS NOT NULL)`
    ),
    check(
      'booking_party_legal_hold_states_timestamp_domain_ck',
      sql`${table.placedAt} >= '1000-01-01 00:00:00.000000' AND ${table.placedAt} <= '9999-12-31 23:59:59.999999' AND ${table.updatedAt} >= '1000-01-01 00:00:00.000000' AND ${table.updatedAt} <= '9999-12-31 23:59:59.999999' AND (${table.releasedAt} IS NULL OR (${table.releasedAt} >= '1000-01-01 00:00:00.000000' AND ${table.releasedAt} <= '9999-12-31 23:59:59.999999'))`
    ),
    check(
      'booking_party_legal_hold_states_timestamp_order_ck',
      sql`${table.placedAt} <= ${table.updatedAt} AND (${table.releasedAt} IS NULL OR (${table.releasedAt} >= ${table.placedAt} AND ${table.releasedAt} <= ${table.updatedAt}))`
    ),
    check(
      'booking_party_legal_hold_states_lock_ck',
      sql`${table.lockVersion} >= 1`
    )
  ]
);

export const bookingReservationRetainedLegalEvidence = mysqlTable(
  'booking_reservation_retained_legal_evidence',
  {
    intakeId: varchar('intake_id', { length: 36 }).notNull(),
    requirementCode: exactAscii('requirement_code', { length: 128 }).notNull(),
    documentCode: exactAscii('document_code', { length: 128 }).notNull(),
    versionLabel: exactToken('version_label', { length: 64 }).notNull(),
    locale: exactAscii('locale', { length: 35 }).notNull(),
    contentHash: exactAsciiFixed('content_hash', { length: 64 }).notNull(),
    kind: exactAscii('kind', { length: 16 }).notNull(),
    channel: exactAscii('channel', { length: 16 }).notNull(),
    occurredAt: datetime('occurred_at', { mode: 'date', fsp: 6 }).notNull(),
    recordedAt: datetime('recorded_at', { mode: 'date', fsp: 6 }).notNull(),
    retainedAt: datetime('retained_at', { mode: 'date', fsp: 6 }).notNull()
  },
  (table) => [
    foreignKey({
      name: 'booking_reservation_retained_legal_evidence_intake_fk',
      columns: [table.intakeId],
      foreignColumns: [bookingReservationIntakes.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    primaryKey({
      name: 'booking_reservation_retained_legal_evidence_pk',
      columns: [table.intakeId, table.requirementCode]
    }),
    index('booking_retained_legal_evidence_document_idx').on(
      table.documentCode,
      table.occurredAt,
      table.intakeId,
      table.requirementCode
    ),
    check(
      'booking_reservation_retained_legal_evidence_intake_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.intakeId})) > 0`
    ),
    check(
      'booking_reservation_retained_legal_evidence_requirement_ck',
      sql`${table.requirementCode} REGEXP '^[a-z][a-z0-9-]*$'`
    ),
    check(
      'booking_reservation_retained_legal_evidence_document_ck',
      sql`${table.documentCode} REGEXP '^[a-z][a-z0-9-]*$'`
    ),
    check(
      'booking_reservation_retained_legal_evidence_version_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.versionLabel})) > 0`
    ),
    check(
      'booking_reservation_retained_legal_evidence_locale_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.locale})) > 0`
    ),
    check(
      'booking_reservation_retained_legal_evidence_content_hash_ck',
      sql`${table.contentHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_reservation_retained_legal_evidence_kind_ck',
      sql`${table.kind} IN ('presented', 'acknowledged')`
    ),
    check(
      'booking_reservation_retained_legal_evidence_channel_ck',
      sql`${table.channel} IN ('web', 'admin', 'api', 'email', 'sms', 'system', 'import')`
    ),
    check(
      'booking_reservation_retained_legal_evidence_timestamp_domain_ck',
      sql`${table.occurredAt} >= '1000-01-01 00:00:00.000000' AND ${table.occurredAt} <= '9999-12-31 23:59:59.999999' AND ${table.recordedAt} >= '1000-01-01 00:00:00.000000' AND ${table.recordedAt} <= '9999-12-31 23:59:59.999999' AND ${table.retainedAt} >= '1000-01-01 00:00:00.000000' AND ${table.retainedAt} <= '9999-12-31 23:59:59.999999'`
    ),
    check(
      'booking_reservation_retained_legal_evidence_timestamp_order_ck',
      sql`${table.occurredAt} <= ${table.recordedAt} AND ${table.recordedAt} <= ${table.retainedAt}`
    )
  ]
);

export const bookingReservationGuestSnapshots = mysqlTable(
  'booking_reservation_guest_snapshots',
  {
    intakeId: varchar('intake_id', { length: 36 }).primaryKey(),
    snapshotId: varchar('snapshot_id', { length: 36 }).notNull(),
    partyId: exactToken('party_id', { length: 120 }).notNull(),
    partyVersion: int('party_version', { unsigned: true }).notNull(),
    preferredLocale: exactAscii('preferred_locale', { length: 35 }).notNull(),
    givenName: varchar('given_name', { length: 1024 }).notNull(),
    familyName: varchar('family_name', { length: 1024 }).notNull(),
    email: exactAscii('email', { length: 320 }).notNull(),
    phone: exactAscii('phone', { length: 16 }).notNull(),
    streetAddress: varchar('street_address', { length: 1024 }).notNull(),
    postalCode: varchar('postal_code', { length: 1024 }).notNull(),
    locality: varchar('locality', { length: 1024 }).notNull(),
    region: varchar('region', { length: 1024 }),
    countryCode: exactAscii('country_code', { length: 2 }).notNull(),
    snapshotVersion: exactAscii('snapshot_version', { length: 64 }).notNull(),
    snapshotHash: exactAscii('snapshot_hash', { length: 64 }).notNull(),
    snapshot: json('snapshot').notNull(),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`)
  },
  (table) => [
    foreignKey({
      name: 'booking_reservation_guest_snapshots_intake_fk',
      columns: [table.intakeId],
      foreignColumns: [bookingReservationIntakes.id]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_reservation_guest_snapshots_party_fk',
      columns: [table.intakeId, table.partyId, table.partyVersion],
      foreignColumns: [
        bookingReservationIntakes.id,
        bookingReservationIntakes.partyId,
        bookingReservationIntakes.partyVersion
      ]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    uniqueIndex('booking_reservation_guest_snapshots_snapshot_id_unique').on(
      table.snapshotId
    ),
    index('booking_reservation_guest_snapshots_party_idx').on(
      table.intakeId,
      table.partyId,
      table.partyVersion
    ),
    check(
      'booking_reservation_guest_snapshots_party_version_ck',
      sql`${table.partyVersion} >= 1`
    ),
    check(
      'booking_reservation_guest_snapshots_country_ck',
      sql`${table.countryCode} REGEXP '^[A-Z]{2}$'`
    ),
    check(
      'booking_reservation_guest_snapshots_snapshot_version_ck',
      sql`${table.snapshotVersion} = 'booking-guest-snapshot-v1'`
    ),
    check(
      'booking_reservation_guest_snapshots_snapshot_hash_ck',
      sql`${table.snapshotHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_reservation_guest_snapshots_snapshot_json_ck',
      sql`JSON_VALID(${table.snapshot})`
    ),
    check(
      'booking_reservation_guest_snapshots_snapshot_size_ck',
      sql`OCTET_LENGTH(CAST(${table.snapshot} AS CHAR CHARACTER SET utf8mb4)) BETWEEN 1 AND 65536`
    ),
    check(
      'booking_reservation_guest_snapshots_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.snapshotId})) > 0 AND CHAR_LENGTH(TRIM(${table.partyId})) > 0 AND CHAR_LENGTH(TRIM(${table.preferredLocale})) > 0 AND CHAR_LENGTH(TRIM(${table.givenName})) > 0 AND CHAR_LENGTH(TRIM(${table.familyName})) > 0 AND CHAR_LENGTH(TRIM(${table.email})) > 0 AND CHAR_LENGTH(TRIM(${table.phone})) > 0 AND CHAR_LENGTH(TRIM(${table.streetAddress})) > 0 AND CHAR_LENGTH(TRIM(${table.postalCode})) > 0 AND CHAR_LENGTH(TRIM(${table.locality})) > 0 AND (${table.region} IS NULL OR CHAR_LENGTH(TRIM(${table.region})) > 0)`
    )
  ]
);

export const bookingReservationSpecialWishes = mysqlTable(
  'booking_reservation_special_wishes',
  {
    intakeId: varchar('intake_id', { length: 36 }).primaryKey(),
    content: varchar('content', { length: 4000 }).notNull(),
    contentHash: exactAscii('content_hash', { length: 64 }).notNull(),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`)
  },
  (table) => [
    foreignKey({
      name: 'booking_reservation_special_wishes_intake_fk',
      columns: [table.intakeId],
      foreignColumns: [bookingReservationIntakes.id]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    check(
      'booking_reservation_special_wishes_content_ck',
      sql`CHAR_LENGTH(${table.content}) BETWEEN 1 AND 4000`
    ),
    check(
      'booking_reservation_special_wishes_hash_ck',
      sql`${table.contentHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_reservation_special_wishes_timestamp_order_ck',
      sql`${table.createdAt} <= ${table.updatedAt}`
    )
  ]
);

export const bookingReservationLegalReceiptSnapshots = mysqlTable(
  'booking_reservation_legal_receipt_snapshots',
  {
    intakeId: varchar('intake_id', { length: 36 }).notNull(),
    requirementCode: exactAscii('requirement_code', { length: 128 }).notNull(),
    receiptId: varchar('receipt_id', { length: 36 }).notNull(),
    subjectId: varchar('subject_id', { length: 36 }).notNull(),
    partyId: exactToken('party_id', { length: 120 }).notNull(),
    documentCode: exactAscii('document_code', { length: 128 }).notNull(),
    versionLabel: exactToken('version_label', { length: 64 }).notNull(),
    locale: exactAscii('locale', { length: 35 }).notNull(),
    contentHash: exactAscii('content_hash', { length: 64 }).notNull(),
    kind: exactAscii('kind', { length: 16 }).notNull(),
    channel: exactAscii('channel', { length: 16 }).notNull(),
    requestId: exactToken('request_id', { length: 128 }).notNull(),
    occurredAt: datetime('occurred_at', { mode: 'date', fsp: 6 }).notNull(),
    recordedAt: datetime('recorded_at', { mode: 'date', fsp: 6 }).notNull(),
    correlationId: exactToken('correlation_id', { length: 128 }).notNull(),
    snapshotVersion: exactAscii('snapshot_version', { length: 64 }).notNull(),
    snapshotHash: exactAscii('snapshot_hash', { length: 64 }).notNull(),
    snapshot: json('snapshot').notNull(),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`)
  },
  (table) => [
    foreignKey({
      name: 'booking_reservation_legal_receipt_snapshots_intake_fk',
      columns: [table.intakeId],
      foreignColumns: [bookingReservationIntakes.id]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_reservation_legal_receipt_snapshots_party_fk',
      columns: [table.intakeId, table.partyId],
      foreignColumns: [
        bookingReservationIntakes.id,
        bookingReservationIntakes.partyId
      ]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    primaryKey({
      name: 'booking_reservation_legal_receipt_snapshots_pk',
      columns: [table.intakeId, table.requirementCode]
    }),
    uniqueIndex(
      'booking_reservation_legal_receipt_snapshots_receipt_unique'
    ).on(table.receiptId),
    uniqueIndex(
      'booking_reservation_legal_receipt_snapshots_request_unique'
    ).on(table.requestId),
    index('booking_reservation_legal_receipt_snapshots_party_idx').on(
      table.intakeId,
      table.partyId
    ),
    check(
      'booking_reservation_legal_receipt_snapshots_subject_ck',
      sql`${table.subjectId} = ${table.intakeId}`
    ),
    check(
      'booking_reservation_legal_receipt_snapshots_requirement_ck',
      sql`${table.requirementCode} REGEXP '^[a-z][a-z0-9-]*$'`
    ),
    check(
      'booking_reservation_legal_receipt_snapshots_document_ck',
      sql`${table.documentCode} REGEXP '^[a-z][a-z0-9-]*$'`
    ),
    check(
      'booking_reservation_legal_receipt_snapshots_content_hash_ck',
      sql`${table.contentHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_reservation_legal_receipt_snapshots_kind_ck',
      sql`${table.kind} IN ('presented', 'acknowledged')`
    ),
    check(
      'booking_reservation_legal_receipt_snapshots_channel_ck',
      sql`${table.channel} IN ('web', 'admin', 'api', 'email', 'sms', 'system', 'import')`
    ),
    check(
      'booking_reservation_legal_receipt_snapshots_snapshot_version_ck',
      sql`${table.snapshotVersion} = 'booking-legal-receipt-snapshot-v1'`
    ),
    check(
      'booking_reservation_legal_receipt_snapshots_snapshot_hash_ck',
      sql`${table.snapshotHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_reservation_legal_receipt_snapshots_snapshot_json_ck',
      sql`JSON_VALID(${table.snapshot})`
    ),
    check(
      'booking_reservation_legal_receipt_snapshots_snapshot_size_ck',
      sql`OCTET_LENGTH(CAST(${table.snapshot} AS CHAR CHARACTER SET utf8mb4)) BETWEEN 1 AND 65536`
    ),
    check(
      'booking_reservation_legal_receipt_snapshots_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.requirementCode})) > 0 AND CHAR_LENGTH(TRIM(${table.receiptId})) > 0 AND CHAR_LENGTH(TRIM(${table.subjectId})) > 0 AND CHAR_LENGTH(TRIM(${table.partyId})) > 0 AND CHAR_LENGTH(TRIM(${table.documentCode})) > 0 AND CHAR_LENGTH(TRIM(${table.versionLabel})) > 0 AND CHAR_LENGTH(TRIM(${table.locale})) > 0 AND CHAR_LENGTH(TRIM(${table.requestId})) > 0 AND CHAR_LENGTH(TRIM(${table.correlationId})) > 0`
    ),
    check(
      'booking_reservation_legal_receipt_snapshots_timestamp_domain_ck',
      sql`${table.occurredAt} >= '1000-01-01 00:00:00.000000' AND ${table.occurredAt} <= '9999-12-31 23:59:59.999999' AND ${table.recordedAt} >= '1000-01-01 00:00:00.000000' AND ${table.recordedAt} <= '9999-12-31 23:59:59.999999'`
    ),
    check(
      'booking_reservation_legal_receipt_snapshots_timestamp_order_ck',
      sql`${table.recordedAt} >= ${table.occurredAt}`
    )
  ]
);

export const bookingReservations = mysqlTable(
  'booking_reservations',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    resourceId: varchar('resource_id', { length: 36 }).notNull(),
    holdId: varchar('hold_id', { length: 36 }).notNull(),
    /** Separate availability authority for a payment-confirmed reservation. */
    paymentHoldId: varchar('payment_hold_id', { length: 36 }),
    quoteId: varchar('quote_id', { length: 36 }).notNull(),
    quoteSnapshotHash: exactAscii('quote_snapshot_hash', {
      length: 64
    }).notNull(),
    arrival: date('arrival', { mode: 'string' }).notNull(),
    departure: date('departure', { mode: 'string' }).notNull(),
    intakeId: varchar('intake_id', { length: 36 }),
    intakeSnapshotHash: exactAscii('intake_snapshot_hash', { length: 64 }),
    state: exactAscii('state', { length: 16 }).notNull().default('confirmed'),
    lockVersion: int('lock_version', { unsigned: true }).notNull().default(1),
    confirmedAt: datetime('confirmed_at', { mode: 'date', fsp: 6 }).notNull(),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    checkedInAt: datetime('checked_in_at', { mode: 'date', fsp: 6 }),
    completedAt: datetime('completed_at', { mode: 'date', fsp: 6 }),
    cancelledAt: datetime('cancelled_at', { mode: 'date', fsp: 6 })
  },
  (table) => [
    foreignKey({
      name: 'booking_reservations_hold_fk',
      columns: [
        table.resourceId,
        table.holdId,
        table.quoteId,
        table.quoteSnapshotHash,
        table.arrival,
        table.departure
      ],
      foreignColumns: [
        bookingHolds.resourceId,
        bookingHolds.id,
        bookingHolds.quoteId,
        bookingHolds.quoteSnapshotHash,
        bookingHolds.arrival,
        bookingHolds.departure
      ]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_reservations_payment_hold_fk',
      columns: [
        table.resourceId,
        table.paymentHoldId,
        table.quoteId,
        table.quoteSnapshotHash,
        table.arrival,
        table.departure
      ],
      foreignColumns: [
        bookingPaymentHolds.resourceId,
        bookingPaymentHolds.id,
        bookingPaymentHolds.quoteId,
        bookingPaymentHolds.quoteSnapshotHash,
        bookingPaymentHolds.arrival,
        bookingPaymentHolds.departure
      ]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_reservations_intake_evidence_fk',
      columns: [
        table.resourceId,
        table.intakeId,
        table.quoteId,
        table.quoteSnapshotHash,
        table.arrival,
        table.departure,
        table.intakeSnapshotHash
      ],
      foreignColumns: [
        bookingReservationIntakes.resourceId,
        bookingReservationIntakes.id,
        bookingReservationIntakes.quoteId,
        bookingReservationIntakes.quoteSnapshotHash,
        bookingReservationIntakes.arrival,
        bookingReservationIntakes.departure,
        bookingReservationIntakes.snapshotHash
      ]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('booking_reservations_hold_unique').on(table.holdId),
    uniqueIndex('booking_reservations_payment_hold_unique').on(
      table.paymentHoldId
    ),
    index('booking_reservations_payment_hold_fk_idx').on(
      table.resourceId,
      table.paymentHoldId,
      table.quoteId,
      table.quoteSnapshotHash,
      table.arrival,
      table.departure
    ),
    uniqueIndex('booking_reservations_intake_unique').on(table.intakeId),
    index('booking_reservations_intake_evidence_idx').on(
      table.resourceId,
      table.intakeId,
      table.quoteId,
      table.quoteSnapshotHash,
      table.arrival,
      table.departure,
      table.intakeSnapshotHash
    ),
    index('booking_reservations_resource_state_dates_idx').on(
      table.resourceId,
      table.state,
      table.arrival,
      table.departure,
      table.id
    ),
    index('booking_reservations_quote_idx').on(
      table.resourceId,
      table.quoteId,
      table.quoteSnapshotHash,
      table.id
    ),
    index('booking_reservations_created_id_idx').on(table.createdAt, table.id),
    index('booking_reservations_resource_created_id_idx').on(
      table.resourceId,
      table.createdAt,
      table.id
    ),
    check(
      'booking_reservations_hash_ck',
      sql`${table.quoteSnapshotHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_reservations_intake_shape_ck',
      sql`(${table.intakeId} IS NULL AND ${table.intakeSnapshotHash} IS NULL) OR (${table.intakeId} IS NOT NULL AND ${table.intakeSnapshotHash} REGEXP '^[0-9a-f]{64}$')`
    ),
    check(
      'booking_reservations_dates_ck',
      sql`${table.arrival} >= '1000-01-01' AND ${table.departure} <= '9999-12-31' AND ${table.departure} > ${table.arrival}`
    ),
    check(
      'booking_reservations_state_ck',
      sql`${table.state} IN ('confirmed', 'checked-in', 'completed', 'cancelled')`
    ),
    check(
      'booking_reservations_timestamp_domain_ck',
      sql`${table.confirmedAt} >= '1000-01-01 00:00:00' AND ${table.confirmedAt} <= '9999-12-31 23:59:59.999999' AND ${table.createdAt} >= '1000-01-01 00:00:00' AND ${table.createdAt} <= '9999-12-31 23:59:59.999999' AND ${table.updatedAt} >= '1000-01-01 00:00:00' AND ${table.updatedAt} <= '9999-12-31 23:59:59.999999'`
    ),
    check(
      'booking_reservations_timestamp_order_ck',
      sql`${table.confirmedAt} = ${table.createdAt} AND ${table.updatedAt} >= ${table.createdAt}`
    ),
    check('booking_reservations_lock_ck', sql`${table.lockVersion} >= 1`),
    check(
      'booking_reservations_checked_in_domain_ck',
      sql`${table.checkedInAt} IS NULL OR (${table.checkedInAt} >= '1000-01-01 00:00:00' AND ${table.checkedInAt} <= '9999-12-31 23:59:59.999999')`
    ),
    check(
      'booking_reservations_completed_domain_ck',
      sql`${table.completedAt} IS NULL OR (${table.completedAt} >= '1000-01-01 00:00:00' AND ${table.completedAt} <= '9999-12-31 23:59:59.999999')`
    ),
    check(
      'booking_reservations_cancelled_domain_ck',
      sql`${table.cancelledAt} IS NULL OR (${table.cancelledAt} >= '1000-01-01 00:00:00' AND ${table.cancelledAt} <= '9999-12-31 23:59:59.999999')`
    ),
    check(
      'booking_reservations_lifecycle_ck',
      sql`(${table.state} = 'confirmed' AND ${table.checkedInAt} IS NULL AND ${table.completedAt} IS NULL AND ${table.cancelledAt} IS NULL AND ${table.lockVersion} = 1 AND ${table.updatedAt} = ${table.createdAt}) OR (${table.state} = 'checked-in' AND ${table.checkedInAt} IS NOT NULL AND ${table.completedAt} IS NULL AND ${table.cancelledAt} IS NULL AND ${table.lockVersion} = 2 AND ${table.checkedInAt} >= ${table.confirmedAt} AND ${table.updatedAt} = ${table.checkedInAt}) OR (${table.state} = 'completed' AND ${table.checkedInAt} IS NOT NULL AND ${table.completedAt} IS NOT NULL AND ${table.cancelledAt} IS NULL AND ${table.lockVersion} = 3 AND ${table.checkedInAt} >= ${table.confirmedAt} AND ${table.completedAt} >= ${table.checkedInAt} AND ${table.updatedAt} = ${table.completedAt}) OR (${table.state} = 'cancelled' AND ${table.checkedInAt} IS NULL AND ${table.completedAt} IS NULL AND ${table.cancelledAt} IS NOT NULL AND ${table.lockVersion} = 2 AND ${table.cancelledAt} >= ${table.confirmedAt} AND ${table.updatedAt} = ${table.cancelledAt})`
    )
  ]
);

/** Immutable Booking-owned projection of the reviewed payment-schedule v1. */
export const bookingPaymentSchedules = mysqlTable(
  'booking_payment_schedules',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    resourceId: varchar('resource_id', { length: 36 }).notNull(),
    intakeId: varchar('intake_id', { length: 36 }).notNull(),
    paymentHoldId: varchar('payment_hold_id', { length: 36 }).notNull(),
    quoteId: varchar('quote_id', { length: 36 }).notNull(),
    quoteSnapshotVersion: exactAscii('quote_snapshot_version', {
      length: 64
    }).notNull(),
    quoteSnapshotHash: exactAscii('quote_snapshot_hash', {
      length: 64
    }).notNull(),
    resourceVersion: int('resource_version', { unsigned: true }).notNull(),
    resourceTimezone: exactAscii('resource_timezone', { length: 64 }).notNull(),
    pricingPlanId: varchar('pricing_plan_id', { length: 36 }).notNull(),
    pricingPlanVersion: int('pricing_plan_version', {
      unsigned: true
    }).notNull(),
    reservationPolicyId: varchar('reservation_policy_id', {
      length: 36
    }).notNull(),
    reservationPolicyVersion: int('reservation_policy_version', {
      unsigned: true
    }).notNull(),
    reservationPolicyHash: exactAsciiFixed('reservation_policy_hash', {
      length: 64
    }).notNull(),
    currency: exactAscii('currency', { length: 3 }).notNull(),
    arrival: date('arrival', { mode: 'string' }).notNull(),
    departure: date('departure', { mode: 'string' }).notNull(),
    scheduleMode: exactAscii('schedule_mode', { length: 16 }).notNull(),
    totalMinor: bigint('total_minor', {
      mode: 'number',
      unsigned: true
    }).notNull(),
    rounding: exactAscii('rounding', { length: 16 }).notNull(),
    snapshotVersion: exactAscii('snapshot_version', { length: 64 }).notNull(),
    snapshotHash: exactAsciiFixed('snapshot_hash', { length: 64 }).notNull(),
    snapshot: json('snapshot').notNull(),
    state: exactAscii('state', { length: 16 })
      .notNull()
      .default('pending-binding'),
    lockVersion: int('lock_version', { unsigned: true }).notNull().default(1),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 }).notNull(),
    closedAt: datetime('closed_at', { mode: 'date', fsp: 6 })
  },
  (table) => [
    foreignKey({
      name: 'booking_payment_schedules_resource_fk',
      columns: [table.resourceId],
      foreignColumns: [bookingResources.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_payment_schedules_intake_fk',
      columns: [
        table.resourceId,
        table.intakeId,
        table.quoteId,
        table.quoteSnapshotHash,
        table.arrival,
        table.departure
      ],
      foreignColumns: [
        bookingReservationIntakes.resourceId,
        bookingReservationIntakes.id,
        bookingReservationIntakes.quoteId,
        bookingReservationIntakes.quoteSnapshotHash,
        bookingReservationIntakes.arrival,
        bookingReservationIntakes.departure
      ]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_payment_schedules_payment_hold_fk',
      columns: [
        table.resourceId,
        table.paymentHoldId,
        table.quoteId,
        table.quoteSnapshotHash,
        table.arrival,
        table.departure
      ],
      foreignColumns: [
        bookingPaymentHolds.resourceId,
        bookingPaymentHolds.id,
        bookingPaymentHolds.quoteId,
        bookingPaymentHolds.quoteSnapshotHash,
        bookingPaymentHolds.arrival,
        bookingPaymentHolds.departure
      ]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('booking_payment_schedules_intake_unique').on(table.intakeId),
    uniqueIndex('booking_payment_schedules_payment_hold_unique').on(
      table.paymentHoldId
    ),
    uniqueIndex('booking_payment_schedules_snapshot_unique').on(
      table.snapshotHash
    ),
    index('booking_payment_schedules_resource_state_idx').on(
      table.resourceId,
      table.state,
      table.createdAt,
      table.id
    ),
    check(
      'booking_payment_schedules_snapshot_version_ck',
      sql`${table.snapshotVersion} IN ('booking-payment-schedule-v1', 'booking-payment-schedule-v2')`
    ),
    check(
      'booking_payment_schedules_quote_snapshot_version_ck',
      sql`${table.quoteSnapshotVersion} = 'booking-quote-snapshot-v2'`
    ),
    check(
      'booking_payment_schedules_hashes_ck',
      sql`${table.quoteSnapshotHash} REGEXP '^[0-9a-f]{64}$' AND ${table.reservationPolicyHash} REGEXP '^[0-9a-f]{64}$' AND ${table.snapshotHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_payment_schedules_currency_ck',
      sql`${table.currency} REGEXP '^[A-Z]{3}$'`
    ),
    check(
      'booking_payment_schedules_dates_ck',
      sql`${table.arrival} >= '1000-01-01' AND ${table.departure} <= '9999-12-31' AND ${table.departure} > ${table.arrival}`
    ),
    check(
      'booking_payment_schedules_mode_ck',
      sql`${table.scheduleMode} IN ('deposit', 'full') AND ${table.rounding} = 'half-up'`
    ),
    check(
      'booking_payment_schedules_total_ck',
      sql`${table.totalMinor} BETWEEN 1 AND 9007199254740991`
    ),
    check(
      'booking_payment_schedules_snapshot_json_ck',
      sql`JSON_VALID(${table.snapshot}) AND OCTET_LENGTH(CAST(${table.snapshot} AS CHAR CHARACTER SET utf8mb4)) BETWEEN 1 AND 131072`
    ),
    check(
      'booking_payment_schedules_state_ck',
      sql`${table.state} IN ('pending-binding', 'collectable', 'confirmed', 'expired', 'reconciled')`
    ),
    check(
      'booking_payment_schedules_closed_ck',
      sql`(${table.state} IN ('pending-binding', 'collectable') AND ${table.closedAt} IS NULL) OR (${table.state} IN ('confirmed', 'expired', 'reconciled') AND ${table.closedAt} IS NOT NULL)`
    ),
    check('booking_payment_schedules_lock_ck', sql`${table.lockVersion} >= 1`)
  ]
);

/** Durable cancellation initiation, collection-stop fence, and completion evidence. */
export const bookingCancellationRequests = mysqlTable(
  'booking_cancellation_requests',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    reservationId: varchar('reservation_id', { length: 36 }).notNull(),
    scheduleId: varchar('schedule_id', { length: 36 }).notNull(),
    reservationVersion: int('reservation_version', {
      unsigned: true
    }).notNull(),
    quoteSnapshotHash: exactAsciiFixed('quote_snapshot_hash', {
      length: 64
    }).notNull(),
    scheduleSnapshotHash: exactAsciiFixed('schedule_snapshot_hash', {
      length: 64
    }).notNull(),
    bindings: json('bindings').notNull(),
    bindingsHash: exactAsciiFixed('bindings_hash', { length: 64 }).notNull(),
    requestId: exactAscii('request_id', { length: 128 }).notNull(),
    requestHash: exactAsciiFixed('request_hash', { length: 64 }).notNull(),
    actorReference: exactAscii('actor_reference', { length: 120 }).notNull(),
    correlationId: exactAscii('correlation_id', { length: 120 }).notNull(),
    state: exactAscii('state', { length: 32 }).notNull(),
    lockVersion: int('lock_version', { unsigned: true }).notNull().default(1),
    requestedAt: datetime('requested_at', { mode: 'date', fsp: 6 }).notNull(),
    collectionStoppedAt: datetime('collection_stopped_at', {
      mode: 'date',
      fsp: 6
    }),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 6 }).notNull(),
    completedAt: datetime('completed_at', { mode: 'date', fsp: 6 }),
    financialProof: json('financial_proof'),
    financialProofHash: exactAsciiFixed('financial_proof_hash', { length: 64 }),
    resolution: json('resolution').$type<
      | { readonly mode: 'policy' }
      | {
          readonly mode: 'return-all';
          readonly reason:
            | 'mutual-agreement'
            | 'neither-party-responsible'
            | 'operator-non-performance';
          readonly evidenceReference: string;
        }
    >()
  },
  (table) => [
    foreignKey({
      name: 'booking_cancellation_requests_reservation_fk',
      columns: [table.reservationId],
      foreignColumns: [bookingReservations.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_cancellation_requests_schedule_fk',
      columns: [table.scheduleId],
      foreignColumns: [bookingPaymentSchedules.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('booking_cancellation_requests_reservation_unique').on(
      table.reservationId
    ),
    uniqueIndex('booking_cancellation_requests_schedule_unique').on(
      table.scheduleId
    ),
    uniqueIndex('booking_cancellation_requests_request_unique').on(
      table.requestId
    ),
    index('booking_cancellation_requests_state_requested_idx').on(
      table.state,
      table.requestedAt,
      table.id
    ),
    check(
      'booking_cancellation_requests_version_ck',
      sql`${table.reservationVersion} BETWEEN 1 AND 2147483647`
    ),
    check(
      'booking_cancellation_requests_hashes_ck',
      sql`${table.quoteSnapshotHash} REGEXP '^[0-9a-f]{64}$' AND ${table.scheduleSnapshotHash} REGEXP '^[0-9a-f]{64}$' AND ${table.bindingsHash} REGEXP '^[0-9a-f]{64}$' AND ${table.requestHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_cancellation_requests_bindings_ck',
      sql`JSON_VALID(${table.bindings}) AND OCTET_LENGTH(CAST(${table.bindings} AS CHAR CHARACTER SET utf8mb4)) BETWEEN 1 AND 16384`
    ),
    check(
      'booking_cancellation_requests_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.requestId})) > 0 AND CHAR_LENGTH(TRIM(${table.actorReference})) > 0 AND CHAR_LENGTH(TRIM(${table.correlationId})) > 0`
    ),
    check(
      'booking_cancellation_requests_state_ck',
      sql`${table.state} IN ('requested', 'collection-stopped', 'completed')`
    ),
    check(
      'booking_cancellation_requests_financial_proof_ck',
      sql`(${table.financialProof} IS NULL OR (JSON_VALID(${table.financialProof}) AND OCTET_LENGTH(CAST(${table.financialProof} AS CHAR CHARACTER SET utf8mb4)) BETWEEN 1 AND 32768)) AND (${table.financialProofHash} IS NULL OR ${table.financialProofHash} REGEXP '^[0-9a-f]{64}$')`
    ),
    check(
      'booking_cancellation_requests_resolution_ck',
      sql`${table.resolution} IS NULL OR (JSON_VALID(${table.resolution}) AND OCTET_LENGTH(CAST(${table.resolution} AS CHAR CHARACTER SET utf8mb4)) BETWEEN 1 AND 1024)`
    ),
    check(
      'booking_cancellation_requests_lifecycle_ck',
      sql`(${table.state} = 'requested' AND ${table.lockVersion} = 1 AND ${table.collectionStoppedAt} IS NULL AND ${table.completedAt} IS NULL AND ${table.financialProof} IS NULL AND ${table.financialProofHash} IS NULL AND ${table.updatedAt} = ${table.requestedAt}) OR (${table.state} = 'collection-stopped' AND ${table.lockVersion} = 2 AND ${table.collectionStoppedAt} IS NOT NULL AND ${table.collectionStoppedAt} >= ${table.requestedAt} AND ${table.completedAt} IS NULL AND ${table.financialProof} IS NULL AND ${table.financialProofHash} IS NULL AND ${table.updatedAt} >= ${table.collectionStoppedAt}) OR (${table.state} = 'completed' AND ${table.lockVersion} = 3 AND ${table.collectionStoppedAt} IS NOT NULL AND ${table.collectionStoppedAt} >= ${table.requestedAt} AND ${table.completedAt} IS NOT NULL AND ${table.completedAt} >= ${table.collectionStoppedAt} AND ${table.financialProof} IS NOT NULL AND ${table.financialProofHash} IS NOT NULL AND ${table.updatedAt} = ${table.completedAt})`
    ),
    check(
      'booking_cancellation_requests_timestamp_domain_ck',
      sql`${table.requestedAt} >= '1000-01-01 00:00:00.000000' AND ${table.requestedAt} <= '9999-12-31 23:59:59.999999' AND ${table.updatedAt} >= '1000-01-01 00:00:00.000000' AND ${table.updatedAt} <= '9999-12-31 23:59:59.999999' AND (${table.collectionStoppedAt} IS NULL OR (${table.collectionStoppedAt} >= '1000-01-01 00:00:00.000000' AND ${table.collectionStoppedAt} <= '9999-12-31 23:59:59.999999')) AND (${table.completedAt} IS NULL OR (${table.completedAt} >= '1000-01-01 00:00:00.000000' AND ${table.completedAt} <= '9999-12-31 23:59:59.999999'))`
    )
  ]
);

export const bookingPaymentScheduleItems = mysqlTable(
  'booking_payment_schedule_items',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    scheduleId: varchar('schedule_id', { length: 36 }).notNull(),
    position: int('position', { unsigned: true }).notNull(),
    ownerReference: exactAscii('owner_reference', { length: 191 }).notNull(),
    kind: exactAscii('kind', { length: 16 }).notNull(),
    obligationCreateRequestId: exactAscii('obligation_create_request_id', {
      length: 128
    }).notNull(),
    obligationCreateRequestHash: exactAsciiFixed(
      'obligation_create_request_hash',
      { length: 64 }
    ).notNull(),
    obligationId: exactAscii('obligation_id', { length: 128 }),
    dueKind: exactAscii('due_kind', { length: 24 }).notNull(),
    dueRule: exactAscii('due_rule', { length: 32 }),
    dueAt: datetime('due_at', { mode: 'date', fsp: 6 }),
    dueOffsetHours: int('due_offset_hours', { unsigned: true }),
    dueTimezone: exactAscii('due_timezone', { length: 64 }),
    dueLocalDate: date('due_local_date', { mode: 'string' }),
    dueUtcOffsetSeconds: int('due_utc_offset_seconds'),
    amountMinor: bigint('amount_minor', {
      mode: 'number',
      unsigned: true
    }).notNull(),
    settledAmountMinor: bigint('settled_amount_minor', {
      mode: 'number',
      unsigned: true
    })
      .notNull()
      .default(0),
    requiredToConfirm: boolean('required_to_confirm').notNull(),
    state: exactAscii('state', { length: 32 })
      .notNull()
      .default('pending-binding'),
    lockVersion: int('lock_version', { unsigned: true }).notNull().default(1),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 }).notNull(),
    /** Retained after terminalization as the durable ambiguity/recovery fence. */
    provisioningStartedAt: datetime('provisioning_started_at', {
      mode: 'date',
      fsp: 6
    }),
    boundAt: datetime('bound_at', { mode: 'date', fsp: 6 }),
    settledAt: datetime('settled_at', { mode: 'date', fsp: 6 }),
    /**
     * How far `amountMinor` has moved from the schedule snapshot through price
     * adjustments: the snapshot's amount is always `amountMinor - adjustedMinor`.
     */
    adjustedMinor: bigint('adjusted_minor', { mode: 'number' })
      .notNull()
      .default(0)
  },
  (table) => [
    foreignKey({
      name: 'booking_payment_schedule_items_schedule_fk',
      columns: [table.scheduleId],
      foreignColumns: [bookingPaymentSchedules.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('booking_payment_schedule_items_schedule_position_unique').on(
      table.scheduleId,
      table.position
    ),
    uniqueIndex('booking_payment_schedule_items_owner_reference_unique').on(
      table.ownerReference
    ),
    uniqueIndex('booking_payment_schedule_items_create_request_unique').on(
      table.obligationCreateRequestId
    ),
    uniqueIndex('booking_payment_schedule_items_obligation_unique').on(
      table.obligationId
    ),
    index('booking_payment_schedule_items_schedule_state_idx').on(
      table.scheduleId,
      table.state,
      table.position,
      table.id
    ),
    check(
      'booking_payment_schedule_items_owner_reference_ck',
      sql`${table.ownerReference} REGEXP '^booking:[0-9a-f-]{36}:[0-9]{1,2}$'`
    ),
    check(
      'booking_payment_schedule_items_request_hash_ck',
      sql`${table.obligationCreateRequestHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_payment_schedule_items_kind_ck',
      sql`${table.kind} IN ('full', 'deposit', 'balance')`
    ),
    check(
      'booking_payment_schedule_items_due_kind_ck',
      sql`${table.dueKind} IN ('immediate', 'after-creation', 'local-date')`
    ),
    check(
      'booking_payment_schedule_items_due_shape_ck',
      sql`(${table.dueKind} = 'immediate' AND ${table.dueRule} IS NULL AND ${table.dueAt} IS NULL AND ${table.dueOffsetHours} IS NULL AND ${table.dueTimezone} IS NULL AND ${table.dueLocalDate} IS NULL AND ${table.dueUtcOffsetSeconds} IS NULL) OR (${table.dueKind} = 'after-creation' AND ${table.dueRule} IS NULL AND ${table.dueAt} IS NULL AND ${table.dueOffsetHours} BETWEEN 1 AND 8760 AND ${table.dueTimezone} IS NULL AND ${table.dueLocalDate} IS NULL AND ${table.dueUtcOffsetSeconds} IS NULL) OR (${table.dueKind} = 'local-date' AND ${table.dueRule} IN ('on-arrival', 'days-before-arrival') AND ${table.dueAt} IS NOT NULL AND ${table.dueOffsetHours} IS NULL AND ${table.dueTimezone} IS NOT NULL AND ${table.dueLocalDate} IS NOT NULL AND ${table.dueUtcOffsetSeconds} BETWEEN -50400 AND 50400)`
    ),
    check(
      'booking_payment_schedule_items_amount_ck',
      sql`${table.amountMinor} BETWEEN 1 AND 9007199254740991 AND ${table.settledAmountMinor} BETWEEN 0 AND ${table.amountMinor}`
    ),
    check(
      'booking_payment_schedule_items_state_ck',
      sql`${table.state} IN ('pending-binding', 'provisioning', 'bound', 'bound-expired', 'expired-unprovisioned', 'partial', 'settled')`
    ),
    // `provisioning_started_at` is retained once an item crosses the provider-I/O
    // fence.  That makes a crash/lease retry unambiguously recovery-only.
    check(
      'booking_payment_schedule_items_binding_ck',
      sql`(${table.state} = 'pending-binding' AND ${table.obligationId} IS NULL AND ${table.provisioningStartedAt} IS NULL AND ${table.boundAt} IS NULL AND ${table.settledAmountMinor} = 0 AND ${table.settledAt} IS NULL) OR (${table.state} = 'provisioning' AND ${table.obligationId} IS NULL AND ${table.provisioningStartedAt} IS NOT NULL AND ${table.boundAt} IS NULL AND ${table.settledAmountMinor} = 0 AND ${table.settledAt} IS NULL) OR (${table.state} = 'expired-unprovisioned' AND ${table.obligationId} IS NULL AND ${table.boundAt} IS NULL AND ${table.settledAmountMinor} = 0 AND ${table.settledAt} IS NULL) OR (${table.state} IN ('bound', 'bound-expired', 'partial', 'settled') AND ${table.obligationId} IS NOT NULL AND ${table.provisioningStartedAt} IS NOT NULL AND ${table.boundAt} IS NOT NULL)`
    ),
    check(
      'booking_payment_schedule_items_settlement_ck',
      sql`(${table.state} IN ('pending-binding', 'provisioning', 'bound-expired', 'expired-unprovisioned') AND ${table.settledAmountMinor} = 0 AND ${table.settledAt} IS NULL) OR (${table.state} = 'bound' AND ${table.settledAmountMinor} = 0 AND ${table.settledAt} IS NULL) OR (${table.state} = 'partial' AND ${table.settledAmountMinor} > 0 AND ${table.settledAmountMinor} < ${table.amountMinor} AND ${table.settledAt} IS NULL) OR (${table.state} = 'settled' AND ${table.settledAmountMinor} = ${table.amountMinor} AND ${table.settledAt} IS NOT NULL)`
    ),
    check(
      'booking_payment_schedule_items_timestamp_order_ck',
      sql`(${table.provisioningStartedAt} IS NULL OR ${table.provisioningStartedAt} >= ${table.createdAt}) AND (${table.boundAt} IS NULL OR (${table.provisioningStartedAt} IS NOT NULL AND ${table.boundAt} >= ${table.provisioningStartedAt})) AND (${table.settledAt} IS NULL OR (${table.boundAt} IS NOT NULL AND ${table.settledAt} >= ${table.boundAt}))`
    ),
    check(
      'booking_payment_schedule_items_lock_ck',
      sql`${table.lockVersion} >= 1`
    ),
    check(
      'booking_payment_schedule_items_adjusted_ck',
      sql`${table.adjustedMinor} BETWEEN -9007199254740991 AND 9007199254740991`
    )
  ]
);

/**
 * Changes to a confirmed reservation's price or party, in order. The quote and
 * the schedule snapshot keep what was first agreed; the reservation's price now
 * is the total of its latest row that was not rejected. A mistake is corrected
 * by a further row, never by editing one.
 */
export const bookingReservationAdjustments = mysqlTable(
  'booking_reservation_adjustments',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    /** NULL until the first payment turns the booking into a reservation. */
    reservationId: varchar('reservation_id', { length: 36 }),
    /** NULL only for an old reservation that was taken without an intake. */
    intakeId: varchar('intake_id', { length: 36 }),
    /** 1 for a booking's first adjustment; rejected ones keep theirs. */
    sequence: int('sequence', { unsigned: true }).notNull(),
    kind: exactAscii('kind', { length: 16 }).notNull(),
    /** Set for a discount given as a share of the price. */
    basisPoints: int('basis_points', { unsigned: true }),
    deltaMinor: bigint('delta_minor', { mode: 'number' }).notNull(),
    /** The whole price once this adjustment applies. */
    totalMinor: bigint('total_minor', {
      mode: 'number',
      unsigned: true
    }).notNull(),
    currency: exactAscii('currency', { length: 3 }).notNull(),
    /** The party once this adjustment applies, also when it is unchanged. */
    adults: int('adults', { unsigned: true }).notNull(),
    children: int('children', { unsigned: true }).notNull(),
    pets: int('pets', { unsigned: true }).notNull(),
    /** Staff wording; cleared when the guest's data is erased. */
    reason: varchar('reason', { length: 500 }),
    state: exactAscii('state', { length: 16 }).notNull(),
    rejectionCode: exactAscii('rejection_code', { length: 32 }),
    /** The schedule item whose amount changes, if one does. */
    scheduleItemId: varchar('schedule_item_id', { length: 36 }),
    /** The part of `deltaMinor` that changes what is still to be paid. */
    itemDeltaMinor: bigint('item_delta_minor', { mode: 'number' }).notNull(),
    /** Nothing was paid on the item and nothing is left to pay. */
    itemReleased: boolean('item_released').notNull(),
    /** The part of a reduction that returns money already paid. */
    refundMinor: bigint('refund_minor', {
      mode: 'number',
      unsigned: true
    }).notNull(),
    refundState: exactAscii('refund_state', { length: 16 }).notNull(),
    refundedMinor: bigint('refunded_minor', {
      mode: 'number',
      unsigned: true
    })
      .notNull()
      .default(0),
    requestId: exactAscii('request_id', { length: 128 }).notNull(),
    requestHash: exactAsciiFixed('request_hash', { length: 64 }).notNull(),
    actorReference: exactAscii('actor_reference', { length: 120 }).notNull(),
    correlationId: exactAscii('correlation_id', { length: 120 }).notNull(),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 }).notNull(),
    appliedAt: datetime('applied_at', { mode: 'date', fsp: 6 }),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 6 }).notNull()
  },
  (table) => [
    foreignKey({
      name: 'booking_reservation_adjustments_reservation_fk',
      columns: [table.reservationId],
      foreignColumns: [bookingReservations.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_reservation_adjustments_intake_fk',
      columns: [table.intakeId],
      foreignColumns: [bookingReservationIntakes.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_reservation_adjustments_item_fk',
      columns: [table.scheduleItemId],
      foreignColumns: [bookingPaymentScheduleItems.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('booking_reservation_adjustments_sequence_unique').on(
      table.reservationId,
      table.sequence
    ),
    uniqueIndex('booking_reservation_adjustments_intake_sequence_unique').on(
      table.intakeId,
      table.sequence
    ),
    uniqueIndex('booking_reservation_adjustments_request_unique').on(
      table.requestId
    ),
    check(
      'booking_reservation_adjustments_booking_ck',
      sql`${table.reservationId} IS NOT NULL OR ${table.intakeId} IS NOT NULL`
    ),
    check(
      'booking_reservation_adjustments_kind_ck',
      sql`${table.kind} IN ('discount', 'charge', 'guests')`
    ),
    check(
      'booking_reservation_adjustments_state_ck',
      sql`(${table.state} = 'pending' AND ${table.appliedAt} IS NULL AND ${table.rejectionCode} IS NULL) OR (${table.state} = 'applied' AND ${table.appliedAt} IS NOT NULL AND ${table.rejectionCode} IS NULL) OR (${table.state} = 'rejected' AND ${table.appliedAt} IS NULL AND ${table.rejectionCode} IS NOT NULL)`
    ),
    check(
      'booking_reservation_adjustments_refund_ck',
      sql`(${table.refundState} = 'none' AND ${table.refundMinor} = 0 AND ${table.refundedMinor} = 0) OR (${table.refundState} = 'pending' AND ${table.refundMinor} > 0 AND ${table.refundedMinor} <= ${table.refundMinor}) OR (${table.refundState} = 'paid' AND ${table.refundMinor} > 0 AND ${table.refundedMinor} = ${table.refundMinor}) OR (${table.refundState} = 'failed' AND ${table.refundMinor} > 0 AND ${table.refundedMinor} < ${table.refundMinor})`
    ),
    check(
      'booking_reservation_adjustments_amounts_ck',
      sql`${table.deltaMinor} BETWEEN -9007199254740991 AND 9007199254740991 AND ${table.totalMinor} <= 9007199254740991 AND ${table.itemDeltaMinor} BETWEEN -9007199254740991 AND 9007199254740991 AND ${table.refundMinor} <= 9007199254740991`
    ),
    check(
      'booking_reservation_adjustments_hash_ck',
      sql`${table.requestHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_reservation_adjustments_sequence_ck',
      sql`${table.sequence} >= 1`
    )
  ]
);

/** Exact, metadata-only settlement delivery receipt; provider payloads never enter Booking. */
export const bookingPaymentSettlementReceipts = mysqlTable(
  'booking_payment_settlement_receipts',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    scheduleItemId: varchar('schedule_item_id', { length: 36 }).notNull(),
    paymentHoldId: varchar('payment_hold_id', { length: 36 }).notNull(),
    settlementId: exactAscii('settlement_id', { length: 128 }).notNull(),
    obligationId: exactAscii('obligation_id', { length: 128 }).notNull(),
    idempotencyKey: exactAscii('idempotency_key', { length: 128 }).notNull(),
    evidenceHash: exactAsciiFixed('evidence_hash', { length: 64 }).notNull(),
    amountMinor: bigint('amount_minor', {
      mode: 'number',
      unsigned: true
    }).notNull(),
    currency: exactAscii('currency', { length: 3 }).notNull(),
    settledAt: datetime('settled_at', { mode: 'date', fsp: 6 }).notNull(),
    outcome: exactAscii('outcome', { length: 16 }).notNull(),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 }).notNull()
  },
  (table) => [
    foreignKey({
      name: 'booking_payment_settlement_receipts_item_fk',
      columns: [table.scheduleItemId],
      foreignColumns: [bookingPaymentScheduleItems.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_payment_settlement_receipts_payment_hold_fk',
      columns: [table.paymentHoldId],
      foreignColumns: [bookingPaymentHolds.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('booking_payment_settlement_receipts_idempotency_unique').on(
      table.idempotencyKey
    ),
    uniqueIndex('booking_payment_settlement_receipts_settlement_unique').on(
      table.settlementId
    ),
    index('booking_payment_settlement_receipts_item_idx').on(
      table.scheduleItemId,
      table.createdAt,
      table.id
    ),
    check(
      'booking_payment_settlement_receipts_hash_ck',
      sql`${table.evidenceHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_payment_settlement_receipts_currency_ck',
      sql`${table.currency} REGEXP '^[A-Z]{3}$'`
    ),
    check(
      'booking_payment_settlement_receipts_amount_ck',
      sql`${table.amountMinor} BETWEEN 1 AND 9007199254740991`
    ),
    check(
      'booking_payment_settlement_receipts_outcome_ck',
      sql`${table.outcome} IN ('recorded', 'confirmed', 'reconciled')`
    )
  ]
);

/** One bounded reconciliation case per delivery receipt; no raw provider data or PII. */
export const bookingPaymentReconciliationCases = mysqlTable(
  'booking_payment_reconciliation_cases',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    receiptId: varchar('receipt_id', { length: 36 }).notNull(),
    scheduleId: varchar('schedule_id', { length: 36 }).notNull(),
    paymentHoldId: varchar('payment_hold_id', { length: 36 }).notNull(),
    caseCode: exactAscii('case_code', { length: 32 }).notNull(),
    state: exactAscii('state', { length: 16 }).notNull().default('open'),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 }).notNull(),
    closedAt: datetime('closed_at', { mode: 'date', fsp: 6 })
  },
  (table) => [
    foreignKey({
      name: 'booking_payment_reconciliation_cases_receipt_fk',
      columns: [table.receiptId],
      foreignColumns: [bookingPaymentSettlementReceipts.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_payment_reconciliation_cases_schedule_fk',
      columns: [table.scheduleId],
      foreignColumns: [bookingPaymentSchedules.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_payment_reconciliation_cases_payment_hold_fk',
      columns: [table.paymentHoldId],
      foreignColumns: [bookingPaymentHolds.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('booking_payment_reconciliation_cases_receipt_unique').on(
      table.receiptId
    ),
    index('booking_payment_reconciliation_cases_state_idx').on(
      table.state,
      table.createdAt,
      table.id
    ),
    check(
      'booking_payment_reconciliation_cases_code_ck',
      sql`${table.caseCode} IN ('late-settlement', 'excess-settlement', 'inactive-hold', 'availability-conflict', 'confirmation-unavailable')`
    ),
    check(
      'booking_payment_reconciliation_cases_state_ck',
      sql`${table.state} IN ('open', 'resolved')`
    ),
    check(
      'booking_payment_reconciliation_cases_closed_ck',
      sql`(${table.state} = 'open' AND ${table.closedAt} IS NULL) OR (${table.state} = 'resolved' AND ${table.closedAt} IS NOT NULL)`
    )
  ]
);

/**
 * Opaque, completed-only proof that a public reservation handoff persisted.
 * The guard owns the correlation; Booking owns only this durable binding to
 * the confirmed reservation and exact protocol. No public payload or PII is
 * stored here. One reservation intentionally has at most one proof.
 */
export const bookingPublicReservationCompletionProofs = mysqlTable(
  'booking_public_reservation_completion_proofs',
  {
    handoffProofId: exactAsciiFixed('handoff_proof_id', {
      length: 36
    }).primaryKey(),
    reservationId: varchar('reservation_id', { length: 36 }).notNull(),
    publicProtocolId: exactAsciiFixed('public_protocol_id', {
      length: 34
    }).notNull(),
    correlationId: exactAscii('correlation_id', { length: 120 }).notNull(),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    completedAt: datetime('completed_at', { mode: 'date', fsp: 6 }).notNull()
  },
  (table) => [
    foreignKey({
      name: 'booking_public_reservation_completion_proofs_reservation_fk',
      columns: [table.reservationId],
      foreignColumns: [bookingReservations.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex(
      'booking_public_reservation_completion_proofs_reservation_unique'
    ).on(table.reservationId),
    uniqueIndex('booking_public_completion_protocol_correlation_unique').on(
      table.publicProtocolId,
      table.correlationId
    ),
    check(
      'booking_public_reservation_completion_proofs_handoff_uuid_ck',
      sql`${table.handoffProofId} REGEXP '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'`
    ),
    check(
      'booking_public_reservation_completion_reservation_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.reservationId})) > 0`
    ),
    check(
      'booking_public_reservation_completion_proofs_protocol_ck',
      sql`${table.publicProtocolId} IN ('booking.public-reservation.submit', 'booking.public-reservation.confirm')`
    ),
    check(
      'booking_public_reservation_completion_proofs_correlation_ck',
      sql`${table.correlationId} REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'`
    ),
    check(
      'booking_public_reservation_completion_proofs_timestamp_domain_ck',
      sql`${table.createdAt} >= '1000-01-01 00:00:00.000000' AND ${table.createdAt} <= '9999-12-31 23:59:59.999999' AND ${table.completedAt} >= '1000-01-01 00:00:00.000000' AND ${table.completedAt} <= '9999-12-31 23:59:59.999999'`
    ),
    check(
      'booking_public_reservation_completion_proofs_timestamp_order_ck',
      sql`${table.completedAt} >= ${table.createdAt}`
    )
  ]
);

/**
 * Opaque bearer-resume state for a public quote review.  This intentionally
 * has no party, guest snapshot, email, address, or raw bearer secret: the
 * keyed token hash is pseudonymous authentication material, not anonymous
 * data.  Terminal rows stay available for bounded reconciliation.
 */
export const bookingPublicReservationResumeFlows = mysqlTable(
  'booking_public_reservation_resume_flows',
  {
    id: exactAsciiFixed('id', { length: 36 }).primaryKey(),
    resumeKeyId: exactAscii('resume_key_id', { length: 64 }).notNull(),
    resumeTokenHash: exactAsciiFixed('resume_token_hash', {
      length: 64
    }).notNull(),
    resourceId: varchar('resource_id', { length: 36 }).notNull(),
    quoteId: varchar('quote_id', { length: 36 }).notNull(),
    quoteSnapshotHash: exactAsciiFixed('quote_snapshot_hash', {
      length: 64
    }).notNull(),
    holdId: varchar('hold_id', { length: 36 }).notNull(),
    /** v12 replacement availability authority; holdId remains offer provenance. */
    paymentHoldId: varchar('payment_hold_id', { length: 36 }),
    intakeId: varchar('intake_id', { length: 36 }).notNull(),
    locale: exactAscii('locale', { length: 35 }).notNull(),
    publicProtocolCorrelationId: exactAscii('public_protocol_correlation_id', {
      length: 120
    }).notNull(),
    /** Guard-owned claim correlation for the later payment-stage operation. */
    paymentPublicProtocolCorrelationId: exactAscii(
      'payment_public_protocol_correlation_id',
      { length: 120 }
    ),
    /** Guard-owned correlation that atomically binds durable guest/legal details. */
    detailsPublicProtocolCorrelationId: exactAscii(
      'details_public_protocol_correlation_id',
      { length: 120 }
    ),
    state: exactAscii('state', { length: 16 }).notNull().default('active'),
    stage: exactAscii('stage', { length: 16 })
      .notNull()
      .default('offer-review'),
    expiresAt: datetime('expires_at', { mode: 'date', fsp: 6 }).notNull(),
    completedAt: datetime('completed_at', { mode: 'date', fsp: 6 }),
    revokedAt: datetime('revoked_at', { mode: 'date', fsp: 6 }),
    lockVersion: int('lock_version', { unsigned: true }).notNull().default(1),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`)
  },
  (table) => [
    foreignKey({
      name: 'booking_public_resume_flows_resource_fk',
      columns: [table.resourceId],
      foreignColumns: [bookingResources.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_public_resume_flows_quote_fk',
      columns: [table.resourceId, table.quoteId, table.quoteSnapshotHash],
      foreignColumns: [
        bookingQuotes.resourceId,
        bookingQuotes.id,
        bookingQuotes.snapshotHash
      ]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_public_resume_flows_hold_fk',
      columns: [
        table.resourceId,
        table.holdId,
        table.quoteId,
        table.quoteSnapshotHash
      ],
      foreignColumns: [
        bookingHolds.resourceId,
        bookingHolds.id,
        bookingHolds.quoteId,
        bookingHolds.quoteSnapshotHash
      ]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_public_resume_flows_payment_hold_fk',
      columns: [
        table.resourceId,
        table.paymentHoldId,
        table.quoteId,
        table.quoteSnapshotHash
      ],
      foreignColumns: [
        bookingPaymentHolds.resourceId,
        bookingPaymentHolds.id,
        bookingPaymentHolds.quoteId,
        bookingPaymentHolds.quoteSnapshotHash
      ]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_public_resume_flows_intake_fk',
      columns: [table.intakeId],
      foreignColumns: [bookingReservationIntakes.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('booking_public_resume_flows_key_hash_unique').on(
      table.resumeKeyId,
      table.resumeTokenHash
    ),
    uniqueIndex('booking_public_resume_flows_intake_unique').on(table.intakeId),
    index('booking_public_resume_flows_quote_fk_idx').on(
      table.resourceId,
      table.quoteId,
      table.quoteSnapshotHash
    ),
    index('booking_public_resume_flows_hold_fk_idx').on(
      table.resourceId,
      table.holdId,
      table.quoteId,
      table.quoteSnapshotHash
    ),
    uniqueIndex('booking_public_resume_flows_payment_hold_unique').on(
      table.paymentHoldId
    ),
    index('booking_public_resume_flows_payment_hold_fk_idx').on(
      table.resourceId,
      table.paymentHoldId,
      table.quoteId,
      table.quoteSnapshotHash
    ),
    index('booking_public_resume_flows_lookup_idx').on(
      table.resumeKeyId,
      table.resumeTokenHash,
      table.locale,
      table.state,
      table.expiresAt,
      table.id
    ),
    index('booking_public_resume_flows_expiry_idx').on(
      table.state,
      table.expiresAt,
      table.id
    ),
    check(
      'booking_public_resume_flows_id_uuid_ck',
      sql`${table.id} REGEXP '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'`
    ),
    check(
      'booking_public_resume_flows_key_id_ck',
      sql`${table.resumeKeyId} REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$'`
    ),
    check(
      'booking_public_resume_flows_hash_ck',
      sql`${table.resumeTokenHash} REGEXP '^[0-9a-f]{64}$' AND ${table.quoteSnapshotHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_public_resume_flows_locale_ck',
      sql`${table.locale} REGEXP '^[A-Za-z][A-Za-z0-9-]{0,34}$'`
    ),
    check(
      'booking_public_resume_flows_correlation_ck',
      sql`${table.publicProtocolCorrelationId} REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'`
    ),
    check(
      'booking_public_resume_flows_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.resourceId})) > 0 AND CHAR_LENGTH(TRIM(${table.quoteId})) > 0 AND CHAR_LENGTH(TRIM(${table.holdId})) > 0 AND CHAR_LENGTH(TRIM(${table.intakeId})) > 0`
    ),
    check(
      'booking_public_resume_flows_state_ck',
      sql`${table.state} IN ('active', 'completed', 'expired', 'revoked')`
    ),
    check(
      'booking_public_resume_flows_stage_ck',
      sql`${table.stage} IN ('offer-review', 'payment-pending')`
    ),
    check(
      'booking_public_resume_flows_payment_correlation_ck',
      sql`${table.paymentPublicProtocolCorrelationId} IS NULL OR ${table.paymentPublicProtocolCorrelationId} REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'`
    ),
    check(
      'booking_public_resume_flows_details_correlation_ck',
      sql`${table.detailsPublicProtocolCorrelationId} IS NULL OR ${table.detailsPublicProtocolCorrelationId} REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'`
    ),
    check(
      'booking_public_resume_flows_payment_stage_ck',
      sql`(${table.stage} = 'offer-review' AND ${table.paymentHoldId} IS NULL AND ${table.paymentPublicProtocolCorrelationId} IS NULL) OR (${table.stage} = 'payment-pending' AND ${table.paymentHoldId} IS NOT NULL AND ${table.paymentPublicProtocolCorrelationId} IS NOT NULL AND ${table.detailsPublicProtocolCorrelationId} IS NOT NULL)`
    ),
    check(
      'booking_public_resume_flows_lifecycle_ck',
      sql`(${table.state} = 'active' AND ${table.completedAt} IS NULL AND ${table.revokedAt} IS NULL) OR (${table.state} = 'completed' AND ${table.completedAt} IS NOT NULL AND ${table.revokedAt} IS NULL) OR (${table.state} = 'expired' AND ${table.completedAt} IS NULL AND ${table.revokedAt} IS NULL) OR (${table.state} = 'revoked' AND ${table.completedAt} IS NULL AND ${table.revokedAt} IS NOT NULL)`
    ),
    check(
      'booking_public_resume_flows_lock_ck',
      sql`${table.lockVersion} >= 1`
    ),
    check(
      'booking_public_resume_flows_timestamp_domain_ck',
      sql`${table.expiresAt} >= '1000-01-01 00:00:00.000000' AND ${table.expiresAt} <= '9999-12-31 23:59:59.999999' AND ${table.createdAt} >= '1000-01-01 00:00:00.000000' AND ${table.createdAt} <= '9999-12-31 23:59:59.999999' AND ${table.updatedAt} >= '1000-01-01 00:00:00.000000' AND ${table.updatedAt} <= '9999-12-31 23:59:59.999999' AND (${table.completedAt} IS NULL OR (${table.completedAt} >= '1000-01-01 00:00:00.000000' AND ${table.completedAt} <= '9999-12-31 23:59:59.999999')) AND (${table.revokedAt} IS NULL OR (${table.revokedAt} >= '1000-01-01 00:00:00.000000' AND ${table.revokedAt} <= '9999-12-31 23:59:59.999999'))`
    ),
    check(
      'booking_public_resume_flows_timestamp_order_ck',
      sql`${table.expiresAt} >= ${table.createdAt} AND ${table.updatedAt} >= ${table.createdAt} AND (${table.completedAt} IS NULL OR (${table.completedAt} >= ${table.createdAt} AND ${table.completedAt} <= ${table.updatedAt})) AND (${table.revokedAt} IS NULL OR (${table.revokedAt} >= ${table.createdAt} AND ${table.revokedAt} <= ${table.updatedAt}))`
    )
  ]
);

export const bookingCommandReceipts = mysqlTable(
  'booking_command_receipts',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    operationId: exactAscii('operation_id', { length: 80 }).notNull(),
    requestId: exactToken('request_id', { length: 128 }).notNull(),
    requestHash: exactAscii('request_hash', { length: 64 }).notNull(),
    entityType: exactAscii('entity_type', { length: 48 }).notNull(),
    entityId: varchar('entity_id', { length: 36 }).notNull(),
    outcome: exactAscii('outcome', { length: 16 }).notNull(),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`)
  },
  (table) => [
    uniqueIndex('booking_command_receipts_operation_request_unique').on(
      table.operationId,
      table.requestId
    ),
    index('booking_command_receipts_entity_idx').on(
      table.entityType,
      table.entityId,
      table.createdAt
    ),
    check(
      'booking_command_receipts_hash_ck',
      sql`${table.requestHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_command_receipts_outcome_ck',
      sql`${table.outcome} IN ('created', 'updated', 'archived', 'released', 'replayed')`
    )
  ]
);

/**
 * Booking-owned, private communication dispatch evidence. The outbox job is
 * the durable handoff; this row owns the rendered, recipient-bound snapshot
 * and its provider/CRM lifecycle without importing either provider domain.
 */
export const bookingCommunicationDispatches = mysqlTable(
  'booking_communication_dispatches',
  {
    id: exactAsciiFixed('id', { length: 36 }).notNull(),
    reservationId: varchar('reservation_id', { length: 36 }).notNull(),
    partyId: exactToken('party_id', { length: 120 }),
    topic: exactAscii('topic', { length: 48 }).notNull(),
    recipientKind: exactAscii('recipient_kind', { length: 16 }).notNull(),
    recipient: exactAscii('recipient', { length: 320 }),
    locale: exactAscii('locale', { length: 35 }).notNull(),
    templateId: exactAscii('template_id', { length: 128 }).notNull(),
    templateVersion: int('template_version', { unsigned: true }).notNull(),
    templateHash: exactAsciiFixed('template_hash', { length: 64 }).notNull(),
    renderedSubject: exactToken('rendered_subject', { length: 255 }),
    renderedText: privateText('rendered_text'),
    renderedHash: exactAsciiFixed('rendered_hash', { length: 64 }),
    messageId: exactAscii('message_id', { length: 255 }).notNull(),
    deduplicationKey: exactAscii('deduplication_key', {
      length: 191
    }).notNull(),
    correlationId: exactAscii('correlation_id', { length: 120 }).notNull(),
    outboxJobId: varchar('outbox_job_id', { length: 36 }).notNull(),
    dispatchState: exactAscii('dispatch_state', { length: 16 })
      .notNull()
      .default('queued'),
    sendStartedAt: datetime('send_started_at', { mode: 'date', fsp: 6 }),
    sendAttemptId: exactAsciiFixed('send_attempt_id', { length: 36 }),
    failureCode: exactAscii('failure_code', { length: 32 }),
    acceptedAt: datetime('accepted_at', { mode: 'date', fsp: 6 }),
    providerMessageReference: exactToken('provider_message_reference', {
      length: 255
    }),
    crmRecordedAt: datetime('crm_recorded_at', { mode: 'date', fsp: 6 }),
    privacyState: exactAscii('privacy_state', { length: 16 })
      .notNull()
      .default('active'),
    privacyVersion: int('privacy_version', { unsigned: true })
      .notNull()
      .default(1),
    retentionExpiresAt: datetime('retention_expires_at', {
      mode: 'date',
      fsp: 6
    }).notNull(),
    payloadRedactedAt: datetime('payload_redacted_at', {
      mode: 'date',
      fsp: 6
    }),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`)
  },
  (table) => [
    primaryKey({
      name: 'booking_communication_dispatches_pk',
      columns: [table.id]
    }),
    foreignKey({
      name: 'booking_communication_dispatches_reservation_fk',
      columns: [table.reservationId],
      foreignColumns: [bookingReservations.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_communication_dispatches_outbox_job_fk',
      columns: [table.outboxJobId],
      foreignColumns: [durableOutboxJobs.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex(
      'booking_communication_dispatches_reservation_topic_kind_unique'
    ).on(table.reservationId, table.topic, table.recipientKind),
    uniqueIndex('booking_communication_dispatches_deduplication_unique').on(
      table.deduplicationKey
    ),
    uniqueIndex('booking_communication_dispatches_outbox_job_unique').on(
      table.outboxJobId
    ),
    uniqueIndex('booking_communication_dispatches_message_id_unique').on(
      table.messageId
    ),
    index('booking_communication_dispatches_worker_idx').on(
      table.dispatchState,
      table.createdAt,
      table.id
    ),
    index('booking_communication_dispatches_privacy_idx').on(
      table.privacyState,
      table.createdAt,
      table.id
    ),
    index('booking_communication_dispatches_retention_idx').on(
      table.retentionExpiresAt,
      table.payloadRedactedAt,
      table.id
    ),
    check(
      'booking_communication_dispatches_id_uuid_ck',
      sql`${table.id} REGEXP '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'`
    ),
    check(
      'booking_communication_dispatches_reservation_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.reservationId})) > 0`
    ),
    check(
      'booking_communication_dispatches_party_nonblank_ck',
      sql`${table.partyId} IS NULL OR CHAR_LENGTH(TRIM(${table.partyId})) > 0`
    ),
    check(
      'booking_communication_dispatches_topic_ck',
      sql`${table.topic} IN ('reservation-confirmation', 'reservation-internal-notification', 'payment-reminder', 'payment-overdue-internal-notification', 'reservation-cancellation', 'reservation-cancellation-internal-notification')`
    ),
    check(
      'booking_communication_dispatches_recipient_kind_ck',
      sql`${table.recipientKind} IN ('guest', 'internal')`
    ),
    check(
      'booking_communication_dispatches_topic_recipient_kind_ck',
      sql`(${table.topic} IN ('reservation-confirmation', 'payment-reminder', 'reservation-cancellation') AND ${table.recipientKind} = 'guest') OR (${table.topic} IN ('reservation-internal-notification', 'payment-overdue-internal-notification', 'reservation-cancellation-internal-notification') AND ${table.recipientKind} = 'internal')`
    ),
    check(
      'booking_communication_dispatches_recipient_email_ck',
      sql`${table.recipient} IS NULL OR (${table.recipient} REGEXP '^[^ @]+@[^ @]+[.][^ @]+$' AND CHAR_LENGTH(TRIM(${table.recipient})) BETWEEN 3 AND 320)`
    ),
    check(
      'booking_communication_dispatches_locale_ck',
      sql`${table.locale} REGEXP '^[A-Za-z][A-Za-z0-9-]{0,34}$'`
    ),
    check(
      'booking_communication_dispatches_template_id_ck',
      sql`${table.templateId} REGEXP '^[a-z][a-z0-9._-]{0,127}$'`
    ),
    check(
      'booking_communication_dispatches_template_version_ck',
      sql`${table.templateVersion} >= 1`
    ),
    check(
      'booking_communication_dispatches_template_hash_ck',
      sql`${table.templateHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_communication_dispatches_rendered_subject_size_ck',
      sql`${table.renderedSubject} IS NULL OR OCTET_LENGTH(CAST(${table.renderedSubject} AS CHAR CHARACTER SET utf8mb4)) BETWEEN 1 AND 255`
    ),
    check(
      'booking_communication_dispatches_rendered_text_size_ck',
      sql`${table.renderedText} IS NULL OR OCTET_LENGTH(CAST(${table.renderedText} AS CHAR CHARACTER SET utf8mb4)) BETWEEN 1 AND 65535`
    ),
    check(
      'booking_communication_dispatches_rendered_hash_ck',
      sql`${table.renderedHash} IS NULL OR ${table.renderedHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_communication_dispatches_message_id_ck',
      sql`${table.messageId} REGEXP '^<[A-Za-z0-9][A-Za-z0-9.!#$%&''*+/=?^_{}|~-]{0,63}@[A-Za-z0-9.-]{1,191}>$'`
    ),
    check(
      'booking_communication_dispatches_deduplication_key_ck',
      sql`${table.deduplicationKey} REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,190}$'`
    ),
    check(
      'booking_communication_dispatches_correlation_id_ck',
      sql`${table.correlationId} REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'`
    ),
    check(
      'booking_communication_dispatches_outbox_job_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.outboxJobId})) > 0`
    ),
    check(
      'booking_communication_dispatches_state_ck',
      sql`${table.dispatchState} IN ('queued', 'sending', 'accepted', 'suppressed', 'failed', 'uncertain')`
    ),
    check(
      'booking_communication_dispatches_acceptance_ck',
      sql`(${table.dispatchState} = 'accepted' AND ${table.acceptedAt} IS NOT NULL) OR (${table.dispatchState} IN ('queued', 'sending', 'suppressed', 'failed', 'uncertain') AND ${table.acceptedAt} IS NULL AND ${table.providerMessageReference} IS NULL AND ${table.crmRecordedAt} IS NULL)`
    ),
    check(
      'booking_communication_dispatches_send_attempt_ck',
      sql`(${table.sendStartedAt} IS NULL AND ${table.sendAttemptId} IS NULL) OR (${table.sendStartedAt} IS NOT NULL AND ${table.sendAttemptId} IS NOT NULL AND ${table.sendAttemptId} REGEXP '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')`
    ),
    check(
      'booking_communication_dispatches_failure_code_ck',
      sql`${table.failureCode} IS NULL OR ${table.failureCode} IN ('retryable', 'permanent', 'uncertain')`
    ),
    check(
      'booking_communication_dispatches_send_lifecycle_ck',
      sql`(${table.dispatchState} = 'queued' AND ${table.sendStartedAt} IS NULL AND ${table.sendAttemptId} IS NULL AND (${table.failureCode} IS NULL OR ${table.failureCode} = 'retryable')) OR (${table.dispatchState} = 'suppressed' AND ${table.failureCode} IS NULL) OR (${table.dispatchState} = 'sending' AND ${table.sendStartedAt} IS NOT NULL AND ${table.sendAttemptId} IS NOT NULL AND ${table.failureCode} IS NULL) OR (${table.dispatchState} = 'accepted' AND ${table.failureCode} IS NULL AND ((${table.sendStartedAt} IS NULL AND ${table.sendAttemptId} IS NULL) OR (${table.sendStartedAt} IS NOT NULL AND ${table.sendAttemptId} IS NOT NULL))) OR (${table.dispatchState} = 'failed' AND ${table.sendStartedAt} IS NOT NULL AND ${table.sendAttemptId} IS NOT NULL AND ${table.failureCode} IS NOT NULL AND ${table.failureCode} = 'permanent') OR (${table.dispatchState} = 'uncertain' AND ${table.sendStartedAt} IS NOT NULL AND ${table.sendAttemptId} IS NOT NULL AND ${table.failureCode} IS NOT NULL AND ${table.failureCode} = 'uncertain')`
    ),
    check(
      'booking_communication_dispatches_provider_reference_ck',
      sql`${table.providerMessageReference} IS NULL OR (CHAR_LENGTH(TRIM(${table.providerMessageReference})) BETWEEN 1 AND 255 AND ${table.dispatchState} = 'accepted')`
    ),
    check(
      'booking_communication_dispatches_crm_recorded_ck',
      sql`${table.crmRecordedAt} IS NULL OR ${table.dispatchState} = 'accepted'`
    ),
    check(
      'booking_communication_dispatches_privacy_state_ck',
      sql`${table.privacyState} IN ('active', 'restricted', 'anonymized')`
    ),
    check(
      'booking_communication_dispatches_privacy_version_ck',
      sql`${table.privacyVersion} >= 1`
    ),
    check(
      'booking_communication_dispatches_privacy_payload_ck',
      sql`(${table.privacyState} IN ('active', 'restricted') AND ${table.partyId} IS NOT NULL AND ${table.recipient} IS NOT NULL AND ${table.renderedSubject} IS NOT NULL AND ${table.renderedText} IS NOT NULL AND ${table.renderedHash} IS NOT NULL AND ${table.payloadRedactedAt} IS NULL) OR (${table.privacyState} = 'anonymized' AND ${table.partyId} IS NULL AND ${table.recipient} IS NULL AND ${table.renderedSubject} IS NULL AND ${table.renderedText} IS NULL AND ${table.renderedHash} IS NULL AND ${table.providerMessageReference} IS NULL AND ${table.payloadRedactedAt} IS NOT NULL)`
    ),
    check(
      'booking_communication_dispatches_timestamp_domain_ck',
      sql`${table.createdAt} >= '1000-01-01 00:00:00.000000' AND ${table.createdAt} <= '9999-12-31 23:59:59.999999' AND ${table.retentionExpiresAt} >= '1000-01-01 00:00:00.000000' AND ${table.retentionExpiresAt} <= '9999-12-31 23:59:59.999999' AND (${table.sendStartedAt} IS NULL OR (${table.sendStartedAt} >= '1000-01-01 00:00:00.000000' AND ${table.sendStartedAt} <= '9999-12-31 23:59:59.999999')) AND (${table.acceptedAt} IS NULL OR (${table.acceptedAt} >= '1000-01-01 00:00:00.000000' AND ${table.acceptedAt} <= '9999-12-31 23:59:59.999999')) AND (${table.crmRecordedAt} IS NULL OR (${table.crmRecordedAt} >= '1000-01-01 00:00:00.000000' AND ${table.crmRecordedAt} <= '9999-12-31 23:59:59.999999')) AND (${table.payloadRedactedAt} IS NULL OR (${table.payloadRedactedAt} >= '1000-01-01 00:00:00.000000' AND ${table.payloadRedactedAt} <= '9999-12-31 23:59:59.999999'))`
    ),
    check(
      'booking_communication_dispatches_timestamp_order_ck',
      sql`${table.createdAt} <= ${table.retentionExpiresAt} AND (${table.sendStartedAt} IS NULL OR (${table.sendStartedAt} >= ${table.createdAt} AND ${table.sendStartedAt} < ${table.retentionExpiresAt})) AND (${table.acceptedAt} IS NULL OR (${table.acceptedAt} >= ${table.createdAt} AND (${table.sendStartedAt} IS NULL OR ${table.acceptedAt} >= ${table.sendStartedAt}))) AND (${table.crmRecordedAt} IS NULL OR (${table.acceptedAt} IS NOT NULL AND ${table.crmRecordedAt} >= ${table.acceptedAt})) AND (${table.payloadRedactedAt} IS NULL OR ${table.payloadRedactedAt} >= ${table.createdAt})`
    )
  ]
);

/**
 * Private, reservation-independent scheduled mail evidence. This ledger keeps
 * payment and arrival notices separate from reservation-confirmation dispatches
 * while retaining the same durable delivery and privacy lifecycle.
 */
export const bookingScheduledMailDispatches = mysqlTable(
  'booking_scheduled_mail_dispatches',
  {
    id: exactAsciiFixed('id', { length: 36 }).notNull(),
    partyId: exactToken('party_id', { length: 120 }),
    topic: exactAscii('topic', { length: 48 }).notNull(),
    recipientKind: exactAscii('recipient_kind', { length: 16 }).notNull(),
    recipient: exactAscii('recipient', { length: 320 }),
    locale: exactAscii('locale', { length: 35 }).notNull(),
    templateId: exactAscii('template_id', { length: 128 }).notNull(),
    templateVersion: int('template_version', { unsigned: true }).notNull(),
    templateHash: exactAsciiFixed('template_hash', { length: 64 }).notNull(),
    renderedSubject: exactToken('rendered_subject', { length: 255 }),
    renderedText: privateText('rendered_text'),
    renderedHash: exactAsciiFixed('rendered_hash', { length: 64 }),
    messageId: exactAscii('message_id', { length: 255 }).notNull(),
    deduplicationKey: exactAscii('deduplication_key', {
      length: 191
    }).notNull(),
    correlationId: exactAscii('correlation_id', { length: 120 }).notNull(),
    outboxJobId: varchar('outbox_job_id', { length: 36 }).notNull(),
    dispatchState: exactAscii('dispatch_state', { length: 16 })
      .notNull()
      .default('queued'),
    sendStartedAt: datetime('send_started_at', { mode: 'date', fsp: 6 }),
    sendAttemptId: exactAsciiFixed('send_attempt_id', { length: 36 }),
    failureCode: exactAscii('failure_code', { length: 32 }),
    acceptedAt: datetime('accepted_at', { mode: 'date', fsp: 6 }),
    providerMessageReference: exactToken('provider_message_reference', {
      length: 255
    }),
    crmRecordedAt: datetime('crm_recorded_at', { mode: 'date', fsp: 6 }),
    privacyState: exactAscii('privacy_state', { length: 16 })
      .notNull()
      .default('active'),
    privacyVersion: int('privacy_version', { unsigned: true })
      .notNull()
      .default(1),
    retentionExpiresAt: datetime('retention_expires_at', {
      mode: 'date',
      fsp: 6
    }).notNull(),
    payloadRedactedAt: datetime('payload_redacted_at', {
      mode: 'date',
      fsp: 6
    }),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    basis: exactAscii('basis', { length: 16 }).notNull(),
    resourceId: varchar('resource_id', { length: 120 }).notNull(),
    intakeId: varchar('intake_id', { length: 120 }).notNull(),
    reservationId: varchar('reservation_id', { length: 120 }),
    paymentScheduleId: varchar('payment_schedule_id', { length: 120 }),
    paymentScheduleItemId: varchar('payment_schedule_item_id', {
      length: 120
    }),
    paymentHoldId: varchar('payment_hold_id', { length: 120 }),
    sourceHash: exactAsciiFixed('source_hash', { length: 64 }).notNull(),
    policyVersion: int('policy_version', { unsigned: true }).notNull(),
    policyHash: exactAsciiFixed('policy_hash', { length: 64 }).notNull(),
    availableAt: datetime('available_at', { mode: 'date', fsp: 6 }).notNull(),
    eligibleUntil: datetime('eligible_until', {
      mode: 'date',
      fsp: 6
    }).notNull()
  },
  (table) => [
    primaryKey({
      name: 'booking_scheduled_mail_dispatches_pk',
      columns: [table.id]
    }),
    foreignKey({
      name: 'booking_scheduled_mail_dispatches_resource_fk',
      columns: [table.resourceId],
      foreignColumns: [bookingResources.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_scheduled_mail_dispatches_intake_fk',
      columns: [table.intakeId],
      foreignColumns: [bookingReservationIntakes.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_scheduled_mail_dispatches_reservation_fk',
      columns: [table.reservationId],
      foreignColumns: [bookingReservations.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_scheduled_mail_dispatches_payment_schedule_fk',
      columns: [table.paymentScheduleId],
      foreignColumns: [bookingPaymentSchedules.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_scheduled_mail_dispatches_payment_item_fk',
      columns: [table.paymentScheduleItemId],
      foreignColumns: [bookingPaymentScheduleItems.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_scheduled_mail_dispatches_payment_hold_fk',
      columns: [table.paymentHoldId],
      foreignColumns: [bookingPaymentHolds.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'booking_scheduled_mail_dispatches_outbox_job_fk',
      columns: [table.outboxJobId],
      foreignColumns: [durableOutboxJobs.id]
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('booking_scheduled_mail_dispatches_item_topic_uq').on(
      table.paymentScheduleItemId,
      table.topic
    ),
    uniqueIndex('booking_scheduled_mail_dispatches_reservation_topic_uq').on(
      table.reservationId,
      table.topic
    ),
    uniqueIndex('booking_scheduled_mail_dispatches_deduplication_unique').on(
      table.deduplicationKey
    ),
    uniqueIndex('booking_scheduled_mail_dispatches_outbox_job_unique').on(
      table.outboxJobId
    ),
    uniqueIndex('booking_scheduled_mail_dispatches_message_id_unique').on(
      table.messageId
    ),
    index('booking_scheduled_mail_dispatches_resource_fk_idx').on(
      table.resourceId,
      table.id
    ),
    index('booking_scheduled_mail_dispatches_intake_privacy_idx').on(
      table.intakeId,
      table.privacyState,
      table.createdAt,
      table.id
    ),
    index('booking_scheduled_mail_dispatches_payment_schedule_fk_idx').on(
      table.paymentScheduleId,
      table.id
    ),
    index('booking_scheduled_mail_dispatches_payment_hold_fk_idx').on(
      table.paymentHoldId,
      table.id
    ),
    index('booking_scheduled_mail_dispatches_due_state_idx').on(
      table.dispatchState,
      table.availableAt,
      table.eligibleUntil,
      table.id
    ),
    index('booking_scheduled_mail_dispatches_retention_idx').on(
      table.retentionExpiresAt,
      table.payloadRedactedAt,
      table.id
    ),
    check(
      'booking_scheduled_mail_dispatches_id_uuid_ck',
      sql`${table.id} REGEXP '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'`
    ),
    check(
      'booking_scheduled_mail_dispatches_party_nonblank_ck',
      sql`${table.partyId} IS NULL OR CHAR_LENGTH(TRIM(${table.partyId})) > 0`
    ),
    check(
      'booking_scheduled_mail_dispatches_topic_ck',
      sql`${table.topic} IN ('payment-reminder', 'payment-overdue-internal-notification', 'arrival-instructions')`
    ),
    check(
      'booking_scheduled_mail_dispatches_recipient_kind_ck',
      sql`${table.recipientKind} IN ('guest', 'internal')`
    ),
    check(
      'booking_scheduled_mail_dispatches_topic_recipient_kind_ck',
      sql`(${table.topic} IN ('payment-reminder', 'arrival-instructions') AND ${table.recipientKind} = 'guest') OR (${table.topic} = 'payment-overdue-internal-notification' AND ${table.recipientKind} = 'internal')`
    ),
    check(
      'booking_scheduled_mail_dispatches_recipient_email_ck',
      sql`${table.recipient} IS NULL OR (${table.recipient} REGEXP '^[^ @]+@[^ @]+[.][^ @]+$' AND CHAR_LENGTH(TRIM(${table.recipient})) BETWEEN 3 AND 320)`
    ),
    check(
      'booking_scheduled_mail_dispatches_locale_ck',
      sql`${table.locale} REGEXP '^[A-Za-z][A-Za-z0-9-]{0,34}$'`
    ),
    check(
      'booking_scheduled_mail_dispatches_template_id_ck',
      sql`${table.templateId} REGEXP '^[a-z][a-z0-9._-]{0,127}$'`
    ),
    check(
      'booking_scheduled_mail_dispatches_template_version_ck',
      sql`${table.templateVersion} >= 1`
    ),
    check(
      'booking_scheduled_mail_dispatches_template_hash_ck',
      sql`${table.templateHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_scheduled_mail_dispatches_rendered_subject_size_ck',
      sql`${table.renderedSubject} IS NULL OR OCTET_LENGTH(CAST(${table.renderedSubject} AS CHAR CHARACTER SET utf8mb4)) BETWEEN 1 AND 255`
    ),
    check(
      'booking_scheduled_mail_dispatches_rendered_text_size_ck',
      sql`${table.renderedText} IS NULL OR OCTET_LENGTH(CAST(${table.renderedText} AS CHAR CHARACTER SET utf8mb4)) BETWEEN 1 AND 65535`
    ),
    check(
      'booking_scheduled_mail_dispatches_rendered_hash_ck',
      sql`${table.renderedHash} IS NULL OR ${table.renderedHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_scheduled_mail_dispatches_message_id_ck',
      sql`${table.messageId} REGEXP '^<[A-Za-z0-9][A-Za-z0-9.!#$%&''*+/=?^_{}|~-]{0,63}@[A-Za-z0-9.-]{1,191}>$'`
    ),
    check(
      'booking_scheduled_mail_dispatches_deduplication_key_ck',
      sql`${table.deduplicationKey} REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,190}$'`
    ),
    check(
      'booking_scheduled_mail_dispatches_correlation_id_ck',
      sql`${table.correlationId} REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'`
    ),
    check(
      'booking_scheduled_mail_dispatches_outbox_job_nonblank_ck',
      sql`CHAR_LENGTH(TRIM(${table.outboxJobId})) > 0`
    ),
    check(
      'booking_scheduled_mail_dispatches_state_ck',
      sql`${table.dispatchState} IN ('queued', 'sending', 'accepted', 'suppressed', 'failed', 'uncertain')`
    ),
    check(
      'booking_scheduled_mail_dispatches_acceptance_ck',
      sql`(${table.dispatchState} = 'accepted' AND ${table.acceptedAt} IS NOT NULL) OR (${table.dispatchState} IN ('queued', 'sending', 'suppressed', 'failed', 'uncertain') AND ${table.acceptedAt} IS NULL AND ${table.providerMessageReference} IS NULL AND ${table.crmRecordedAt} IS NULL)`
    ),
    check(
      'booking_scheduled_mail_dispatches_send_attempt_ck',
      sql`(${table.sendStartedAt} IS NULL AND ${table.sendAttemptId} IS NULL) OR (${table.sendStartedAt} IS NOT NULL AND ${table.sendAttemptId} IS NOT NULL AND ${table.sendAttemptId} REGEXP '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')`
    ),
    check(
      'booking_scheduled_mail_dispatches_failure_code_ck',
      sql`${table.failureCode} IS NULL OR ${table.failureCode} IN ('retryable', 'permanent', 'uncertain')`
    ),
    check(
      'booking_scheduled_mail_dispatches_send_lifecycle_ck',
      sql`(${table.dispatchState} = 'queued' AND ${table.sendStartedAt} IS NULL AND ${table.sendAttemptId} IS NULL AND (${table.failureCode} IS NULL OR ${table.failureCode} = 'retryable')) OR (${table.dispatchState} = 'suppressed' AND ${table.failureCode} IS NULL) OR (${table.dispatchState} = 'sending' AND ${table.sendStartedAt} IS NOT NULL AND ${table.sendAttemptId} IS NOT NULL AND ${table.failureCode} IS NULL) OR (${table.dispatchState} = 'accepted' AND ${table.failureCode} IS NULL AND ((${table.sendStartedAt} IS NULL AND ${table.sendAttemptId} IS NULL) OR (${table.sendStartedAt} IS NOT NULL AND ${table.sendAttemptId} IS NOT NULL))) OR (${table.dispatchState} = 'failed' AND ${table.sendStartedAt} IS NOT NULL AND ${table.sendAttemptId} IS NOT NULL AND ${table.failureCode} IS NOT NULL AND ${table.failureCode} = 'permanent') OR (${table.dispatchState} = 'uncertain' AND ${table.sendStartedAt} IS NOT NULL AND ${table.sendAttemptId} IS NOT NULL AND ${table.failureCode} IS NOT NULL AND ${table.failureCode} = 'uncertain')`
    ),
    check(
      'booking_scheduled_mail_dispatches_provider_reference_ck',
      sql`${table.providerMessageReference} IS NULL OR (CHAR_LENGTH(TRIM(${table.providerMessageReference})) BETWEEN 1 AND 255 AND ${table.dispatchState} = 'accepted')`
    ),
    check(
      'booking_scheduled_mail_dispatches_crm_recorded_ck',
      sql`${table.crmRecordedAt} IS NULL OR ${table.dispatchState} = 'accepted'`
    ),
    check(
      'booking_scheduled_mail_dispatches_privacy_state_ck',
      sql`${table.privacyState} IN ('active', 'restricted', 'anonymized')`
    ),
    check(
      'booking_scheduled_mail_dispatches_privacy_version_ck',
      sql`${table.privacyVersion} >= 1`
    ),
    check(
      'booking_scheduled_mail_dispatches_privacy_payload_ck',
      sql`(${table.privacyState} IN ('active', 'restricted') AND ${table.partyId} IS NOT NULL AND ${table.recipient} IS NOT NULL AND ${table.renderedSubject} IS NOT NULL AND ${table.renderedText} IS NOT NULL AND ${table.renderedHash} IS NOT NULL AND ${table.payloadRedactedAt} IS NULL) OR (${table.privacyState} = 'anonymized' AND ${table.partyId} IS NULL AND ${table.recipient} IS NULL AND ${table.renderedSubject} IS NULL AND ${table.renderedText} IS NULL AND ${table.renderedHash} IS NULL AND ${table.providerMessageReference} IS NULL AND ${table.payloadRedactedAt} IS NOT NULL)`
    ),
    check(
      'booking_scheduled_mail_dispatches_basis_linkage_ck',
      sql`(${table.basis} = 'payment' AND ${table.reservationId} IS NULL AND ${table.paymentScheduleId} IS NOT NULL AND ${table.paymentScheduleItemId} IS NOT NULL AND ${table.paymentHoldId} IS NOT NULL AND ${table.topic} IN ('payment-reminder', 'payment-overdue-internal-notification')) OR (${table.basis} = 'arrival' AND ${table.reservationId} IS NOT NULL AND ${table.paymentScheduleId} IS NULL AND ${table.paymentScheduleItemId} IS NULL AND ${table.paymentHoldId} IS NULL AND ${table.topic} = 'arrival-instructions')`
    ),
    check(
      'booking_scheduled_mail_dispatches_basis_ck',
      sql`${table.basis} IN ('payment', 'arrival')`
    ),
    check(
      'booking_scheduled_mail_dispatches_reservation_nonblank_ck',
      sql`${table.reservationId} IS NULL OR CHAR_LENGTH(TRIM(${table.reservationId})) > 0`
    ),
    check(
      'booking_scheduled_mail_dispatches_source_hash_ck',
      sql`${table.sourceHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_scheduled_mail_dispatches_policy_version_ck',
      sql`${table.policyVersion} >= 1`
    ),
    check(
      'booking_scheduled_mail_dispatches_policy_hash_ck',
      sql`${table.policyHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'booking_scheduled_mail_dispatches_timestamp_domain_ck',
      sql`${table.createdAt} >= '1000-01-01 00:00:00.000000' AND ${table.createdAt} <= '9999-12-31 23:59:59.999999' AND ${table.retentionExpiresAt} >= '1000-01-01 00:00:00.000000' AND ${table.retentionExpiresAt} <= '9999-12-31 23:59:59.999999' AND ${table.availableAt} >= '1000-01-01 00:00:00.000000' AND ${table.availableAt} <= '9999-12-31 23:59:59.999999' AND ${table.eligibleUntil} >= '1000-01-01 00:00:00.000000' AND ${table.eligibleUntil} <= '9999-12-31 23:59:59.999999' AND (${table.sendStartedAt} IS NULL OR (${table.sendStartedAt} >= '1000-01-01 00:00:00.000000' AND ${table.sendStartedAt} <= '9999-12-31 23:59:59.999999')) AND (${table.acceptedAt} IS NULL OR (${table.acceptedAt} >= '1000-01-01 00:00:00.000000' AND ${table.acceptedAt} <= '9999-12-31 23:59:59.999999')) AND (${table.crmRecordedAt} IS NULL OR (${table.crmRecordedAt} >= '1000-01-01 00:00:00.000000' AND ${table.crmRecordedAt} <= '9999-12-31 23:59:59.999999')) AND (${table.payloadRedactedAt} IS NULL OR (${table.payloadRedactedAt} >= '1000-01-01 00:00:00.000000' AND ${table.payloadRedactedAt} <= '9999-12-31 23:59:59.999999'))`
    ),
    check(
      'booking_scheduled_mail_dispatches_timestamp_order_ck',
      sql`${table.createdAt} <= ${table.availableAt} AND ${table.availableAt} < ${table.eligibleUntil} AND ${table.eligibleUntil} <= ${table.retentionExpiresAt} AND (${table.sendStartedAt} IS NULL OR (${table.sendStartedAt} >= ${table.createdAt} AND ${table.sendStartedAt} < ${table.retentionExpiresAt})) AND (${table.acceptedAt} IS NULL OR (${table.acceptedAt} >= ${table.createdAt} AND (${table.sendStartedAt} IS NULL OR ${table.acceptedAt} >= ${table.sendStartedAt}))) AND (${table.crmRecordedAt} IS NULL OR (${table.acceptedAt} IS NOT NULL AND ${table.crmRecordedAt} >= ${table.acceptedAt})) AND (${table.payloadRedactedAt} IS NULL OR ${table.payloadRedactedAt} >= ${table.createdAt})`
    )
  ]
);
