import {
  bigint,
  boolean,
  check,
  customType,
  datetime,
  index,
  int,
  json,
  longtext,
  mysqlTable,
  text,
  uniqueIndex,
  varchar
} from 'drizzle-orm/mysql-core';
import { sql } from 'drizzle-orm';
import type { BrandProfilePayload } from '@carlinacms/core/brand';
import type { SiteSeoPayload } from '@carlinacms/core/site-seo';
import type { ThemePayload } from '@carlinacms/core/theme';
import { user } from '../auth-schema.generated';
import { timestamps } from './shared';

export { siteConfiguration } from './configuration';
export { timestamps } from './shared';

/** Canonical public-protocol identifiers and keyed digests compare byte-for-byte. */
const publicProtocolCanonical = customType<{
  data: string;
  driverData: string;
  config: { length: number };
  configRequired: true;
}>({
  dataType: ({ length }) =>
    `varchar(${length}) CHARACTER SET ascii COLLATE ascii_bin`
});

export const siteLocales = mysqlTable(
  'site_locales',
  {
    code: varchar('code', { length: 35 }).primaryKey(),
    englishName: varchar('english_name', { length: 120 }).notNull(),
    nativeName: varchar('native_name', { length: 120 }).notNull(),
    direction: varchar('direction', { length: 3 }).notNull().default('ltr'),
    ogLocale: varchar('og_locale', { length: 35 }).notNull(),
    status: varchar('status', { length: 16 }).notNull().default('draft'),
    sortOrder: int('sort_order').notNull().default(0),
    lockVersion: int('lock_version').notNull().default(1),
    ...timestamps
  },
  (table) => [
    index('site_locales_status_order_idx').on(table.status, table.sortOrder)
  ]
);

export const localeMessages = mysqlTable('locale_messages', {
  locale: varchar('locale', { length: 35 })
    .primaryKey()
    .references(() => siteLocales.code, { onDelete: 'cascade' }),
  payload: json('payload').notNull(),
  lockVersion: int('lock_version').notNull().default(1),
  ...timestamps
});

export const pageGroups = mysqlTable(
  'page_groups',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    defaultLocale: varchar('default_locale', { length: 35 })
      .notNull()
      .default('en'),
    sourcePageId: varchar('source_page_id', { length: 36 }),
    createdBy: varchar('created_by', { length: 36 }),
    ...timestamps
  },
  (table) => [index('page_groups_source_page_idx').on(table.sourcePageId)]
);

export const pages = mysqlTable(
  'pages',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    seedKey: varchar('seed_key', { length: 100 }),
    pageGroupId: varchar('page_group_id', { length: 36 })
      .notNull()
      .references(() => pageGroups.id, { onDelete: 'cascade' }),
    locale: varchar('locale', { length: 35 })
      .notNull()
      .references(() => siteLocales.code),
    slug: varchar('slug', { length: 180 }).notNull(),
    kind: varchar('kind', { length: 32 }).notNull(),
    status: varchar('status', { length: 16 }).notNull().default('draft'),
    needsReview: boolean('needs_review').notNull().default(false),
    translationStatus: varchar('translation_status', { length: 24 })
      .notNull()
      .default('current'),
    sourcePageId: varchar('source_page_id', { length: 36 }),
    sourceRevisionNumber: int('source_revision_number'),
    translationBlockState: json('translation_block_state'),
    translationFieldState: json('translation_field_state'),
    h1: varchar('h1', { length: 255 }).notNull(),
    eyebrow: varchar('eyebrow', { length: 120 }),
    introduction: text('introduction').notNull(),
    bodyHtml: longtext('body_html').notNull(),
    structuredContent: json('structured_content'),
    heroVariant: varchar('hero_variant', { length: 32 })
      .notNull()
      .default('split'),
    heroMediaId: varchar('hero_media_id', { length: 36 }),
    heroAlt: varchar('hero_alt', { length: 500 }),
    heroDecorative: boolean('hero_decorative').notNull().default(false),
    heroFocalX: int('hero_focal_x').notNull().default(50),
    heroFocalY: int('hero_focal_y').notNull().default(50),
    seoTitle: varchar('seo_title', { length: 255 }).notNull(),
    metaDescription: varchar('meta_description', { length: 500 }).notNull(),
    socialTitle: varchar('social_title', { length: 255 }),
    socialDescription: varchar('social_description', { length: 500 }),
    socialMediaId: varchar('social_media_id', { length: 36 }),
    socialImageAlt: varchar('social_image_alt', { length: 500 }).notNull(),
    excludeFromSearch: boolean('exclude_from_search').notNull().default(false),
    lockVersion: int('lock_version').notNull().default(1),
    publishedAt: datetime('published_at', { mode: 'date' }),
    publishedBy: varchar('published_by', { length: 36 }),
    seedOwned: boolean('seed_owned').notNull().default(false),
    editedSinceSeed: boolean('edited_since_seed').notNull().default(false),
    ...timestamps
  },
  (table) => [
    uniqueIndex('pages_locale_slug_unique').on(table.locale, table.slug),
    uniqueIndex('pages_group_locale_unique').on(
      table.pageGroupId,
      table.locale
    ),
    uniqueIndex('pages_seed_key_locale_unique').on(table.seedKey, table.locale),
    index('pages_status_idx').on(table.status),
    index('pages_translation_source_idx').on(table.sourcePageId),
    index('pages_locale_kind_status_updated_idx').on(
      table.locale,
      table.kind,
      table.status,
      table.updatedAt,
      table.id
    )
  ]
);

export const pagePublications = mysqlTable(
  'page_publications',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    pageId: varchar('page_id', { length: 36 })
      .notNull()
      .references(() => pages.id, { onDelete: 'cascade' }),
    pageGroupId: varchar('page_group_id', { length: 36 })
      .notNull()
      .references(() => pageGroups.id, { onDelete: 'cascade' }),
    locale: varchar('locale', { length: 35 })
      .notNull()
      .references(() => siteLocales.code),
    slug: varchar('slug', { length: 180 }).notNull(),
    kind: varchar('kind', { length: 32 }).notNull(),
    snapshot: json('snapshot').notNull(),
    publishedAt: datetime('published_at', { mode: 'date' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    publishedBy: varchar('published_by', { length: 36 })
  },
  (table) => [
    uniqueIndex('page_publications_page_unique').on(table.pageId),
    uniqueIndex('page_publications_locale_slug_unique').on(
      table.locale,
      table.slug
    ),
    uniqueIndex('page_publications_group_locale_unique').on(
      table.pageGroupId,
      table.locale
    ),
    index('page_publications_locale_kind_date_idx').on(
      table.locale,
      table.kind,
      table.publishedAt,
      table.id
    )
  ]
);

/** Immutable snapshots waiting to be promoted by the publication worker. */
export const pagePublicationSchedules = mysqlTable(
  'page_publication_schedules',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    pageId: varchar('page_id', { length: 36 })
      .notNull()
      .references(() => pages.id, { onDelete: 'cascade' }),
    pageGroupId: varchar('page_group_id', { length: 36 })
      .notNull()
      .references(() => pageGroups.id, { onDelete: 'cascade' }),
    snapshot: json('snapshot').notNull(),
    publishAt: datetime('publish_at', { mode: 'date' }).notNull(),
    scheduledBy: varchar('scheduled_by', { length: 36 }).references(
      () => user.id,
      { onDelete: 'set null' }
    ),
    claimedAt: datetime('claimed_at', { mode: 'date' }),
    claimedBy: varchar('claimed_by', { length: 80 }),
    completedAt: datetime('completed_at', { mode: 'date' }),
    cancelledAt: datetime('cancelled_at', { mode: 'date' }),
    error: text('error'),
    /**
     * Raised by every scheduling, replacement, cancellation and completion,
     * so a publisher acting on a stale read is refused instead of undoing
     * another publisher's schedule.
     */
    version: int('version').notNull().default(0),
    /**
     * The publisher scheduled despite translation review warnings. Every
     * schedule writes it; rows from before it existed passed review when they
     * were scheduled, hence the default.
     */
    reviewAcknowledged: boolean('review_acknowledged').notNull().default(true),
    ...timestamps
  },
  (table) => [
    uniqueIndex('page_publication_schedules_page_unique').on(table.pageId),
    index('page_publication_schedules_due_idx').on(
      table.completedAt,
      table.cancelledAt,
      table.publishAt
    )
  ]
);

/**
 * The last time a worker of each queue polled, so health can tell a stopped
 * worker from an idle one. One row per queue, rewritten on every poll.
 */
export const workerHeartbeats = mysqlTable('worker_heartbeats', {
  queue: varchar('queue', { length: 40 }).primaryKey(),
  workerId: varchar('worker_id', { length: 80 }).notNull(),
  /** `inline` inside the web process, or `process` for a worker script. */
  runtime: varchar('runtime', { length: 16 }).notNull(),
  seenAt: datetime('seen_at', { mode: 'date' }).notNull()
});

export const apiKeys = mysqlTable(
  'api_keys',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    name: varchar('name', { length: 120 }).notNull(),
    tokenPrefix: varchar('token_prefix', { length: 20 }).notNull(),
    tokenHash: varchar('token_hash', { length: 64 }).notNull(),
    scopes: json('scopes').notNull(),
    createdBy: varchar('created_by', { length: 36 }).notNull(),
    expiresAt: datetime('expires_at', { mode: 'date' }),
    revokedAt: datetime('revoked_at', { mode: 'date' }),
    lastUsedAt: datetime('last_used_at', { mode: 'date' }),
    lastUsedIp: varchar('last_used_ip', { length: 64 }),
    rateLimitPerMinute: int('rate_limit_per_minute').notNull().default(60),
    rateWindowStartedAt: datetime('rate_window_started_at', { mode: 'date' }),
    rateWindowCount: int('rate_window_count').notNull().default(0),
    ...timestamps
  },
  (table) => [
    uniqueIndex('api_keys_token_hash_unique').on(table.tokenHash),
    index('api_keys_created_by_idx').on(table.createdBy)
  ]
);

export const apiIdempotencyKeys = mysqlTable(
  'api_idempotency_keys',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    apiKeyId: varchar('api_key_id', { length: 36 }).notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 120 }).notNull(),
    requestHash: varchar('request_hash', { length: 64 }).notNull(),
    statusCode: int('status_code').notNull(),
    response: json('response').notNull(),
    expiresAt: datetime('expires_at', { mode: 'date' }).notNull(),
    createdAt: datetime('created_at', { mode: 'date' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    uniqueIndex('api_idempotency_key_unique').on(
      table.apiKeyId,
      table.idempotencyKey
    ),
    index('api_idempotency_expiry_idx').on(table.expiresAt)
  ]
);

export const navigationItems = mysqlTable(
  'navigation_items',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    seedKey: varchar('seed_key', { length: 100 }),
    translationGroupId: varchar('translation_group_id', { length: 100 }),
    locale: varchar('locale', { length: 35 })
      .notNull()
      .references(() => siteLocales.code),
    area: varchar('area', { length: 20 }).notNull(),
    label: varchar('label', { length: 120 }).notNull(),
    href: varchar('href', { length: 500 }).notNull(),
    external: boolean('external').notNull().default(false),
    sortOrder: int('sort_order').notNull().default(0),
    status: varchar('status', { length: 16 }).notNull().default('draft'),
    lockVersion: int('lock_version').notNull().default(1),
    seedOwned: boolean('seed_owned').notNull().default(false),
    editedSinceSeed: boolean('edited_since_seed').notNull().default(false),
    ...timestamps
  },
  (table) => [
    index('navigation_locale_area_idx').on(table.locale, table.area),
    index('navigation_locale_status_order_idx').on(
      table.locale,
      table.status,
      table.sortOrder
    ),
    uniqueIndex('navigation_group_locale_unique').on(
      table.translationGroupId,
      table.locale
    )
  ]
);

export const siteSettings = mysqlTable('site_settings', {
  id: varchar('id', { length: 36 }).primaryKey(),
  seedKey: varchar('seed_key', { length: 100 }),
  locale: varchar('locale', { length: 35 })
    .notNull()
    .unique()
    .references(() => siteLocales.code),
  payload: json('payload').notNull(),
  lockVersion: int('lock_version').notNull().default(1),
  seedOwned: boolean('seed_owned').notNull().default(false),
  editedSinceSeed: boolean('edited_since_seed').notNull().default(false),
  ...timestamps
});

/**
 * Singleton global identity values. The implementation-owned SiteDefinition
 * remains the immutable fallback and editability policy.
 */
export const siteBrandProfiles = mysqlTable('site_brand_profiles', {
  id: varchar('id', { length: 32 }).primaryKey(),
  payload: json('payload').$type<BrandProfilePayload>().notNull(),
  lockVersion: int('lock_version').notNull().default(1),
  ...timestamps
});

/**
 * Singleton constrained theme values. CSS is generated from the code-owned
 * definition and is never persisted in this table.
 */
export const siteThemeSettings = mysqlTable('site_theme_settings', {
  id: varchar('id', { length: 32 }).primaryKey(),
  payload: json('payload').$type<ThemePayload>().notNull(),
  lockVersion: int('lock_version').notNull().default(1),
  ...timestamps
});

/**
 * Singleton localized site-wide SEO defaults. Per-page SEO remains in pages.
 */
export const siteSeoSettings = mysqlTable('site_seo_settings', {
  id: varchar('id', { length: 32 }).primaryKey(),
  payload: json('payload').$type<SiteSeoPayload>().notNull(),
  lockVersion: int('lock_version').notNull().default(1),
  ...timestamps
});

export const mediaAssets = mysqlTable(
  'media_assets',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    seedKey: varchar('seed_key', { length: 100 }),
    checksum: varchar('checksum', { length: 64 }).notNull(),
    originalFilename: varchar('original_filename', { length: 255 }).notNull(),
    storedFilename: varchar('stored_filename', { length: 255 }).notNull(),
    mimeType: varchar('mime_type', { length: 120 }).notNull(),
    byteSize: bigint('byte_size', { mode: 'number' }).notNull(),
    width: int('width'),
    height: int('height'),
    sourceUrl: varchar('source_url', { length: 1000 }),
    credit: varchar('credit', { length: 500 }),
    creditPending: boolean('credit_pending').notNull().default(false),
    altEn: varchar('alt_en', { length: 500 }).notNull().default(''),
    altDe: varchar('alt_de', { length: 500 }).notNull().default(''),
    focalX: int('focal_x').notNull().default(50),
    focalY: int('focal_y').notNull().default(50),
    lockVersion: int('lock_version').notNull().default(1),
    createdBy: varchar('created_by', { length: 36 }),
    seedOwned: boolean('seed_owned').notNull().default(false),
    ...timestamps
  },
  (table) => [
    uniqueIndex('media_checksum_unique').on(table.checksum),
    index('media_assets_created_id_idx').on(table.createdAt, table.id)
  ]
);

export const mediaAssetLocalizations = mysqlTable(
  'media_asset_localizations',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    mediaId: varchar('media_id', { length: 36 })
      .notNull()
      .references(() => mediaAssets.id, { onDelete: 'cascade' }),
    locale: varchar('locale', { length: 35 })
      .notNull()
      .references(() => siteLocales.code),
    alt: varchar('alt', { length: 500 }).notNull().default(''),
    lockVersion: int('lock_version').notNull().default(1),
    ...timestamps
  },
  (table) => [
    uniqueIndex('media_asset_locale_unique').on(table.mediaId, table.locale)
  ]
);

export const mediaVariants = mysqlTable(
  'media_variants',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    mediaId: varchar('media_id', { length: 36 })
      .notNull()
      .references(() => mediaAssets.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 40 }).notNull(),
    format: varchar('format', { length: 16 }).notNull(),
    width: int('width').notNull(),
    height: int('height').notNull(),
    byteSize: bigint('byte_size', { mode: 'number' }).notNull(),
    storedFilename: varchar('stored_filename', { length: 255 }).notNull(),
    ...timestamps
  },
  (table) => [
    uniqueIndex('media_variant_unique').on(
      table.mediaId,
      table.kind,
      table.format,
      table.width
    )
  ]
);

export const mediaUsages = mysqlTable(
  'media_usages',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    mediaId: varchar('media_id', { length: 36 })
      .notNull()
      .references(() => mediaAssets.id, { onDelete: 'cascade' }),
    ownerType: varchar('owner_type', { length: 40 }).notNull(),
    ownerId: varchar('owner_id', { length: 36 }).notNull(),
    field: varchar('field', { length: 80 }).notNull(),
    ...timestamps
  },
  (table) => [
    index('media_usages_media_idx').on(table.mediaId),
    index('media_usages_owner_idx').on(table.ownerType, table.ownerId)
  ]
);

export const mediaJobs = mysqlTable(
  'media_jobs',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    mediaId: varchar('media_id', { length: 36 })
      .notNull()
      .references(() => mediaAssets.id, { onDelete: 'cascade' }),
    status: varchar('status', { length: 16 }).notNull().default('queued'),
    attempts: int('attempts').notNull().default(0),
    error: text('error'),
    lockedAt: datetime('locked_at', { mode: 'date' }),
    lockedBy: varchar('locked_by', { length: 80 }),
    completedAt: datetime('completed_at', { mode: 'date' }),
    ...timestamps
  },
  (table) => [
    index('media_jobs_status_idx').on(table.status, table.createdAt),
    index('media_jobs_status_lease_attempts_idx').on(
      table.status,
      table.lockedAt,
      table.attempts
    )
  ]
);

/**
 * Server-only durable effects. Domain modules own their state machines and
 * enqueue effects in the same transaction. Payloads are private integration
 * data, never public projections, and are redacted after their explicit
 * retention deadline while hashes/dedupe tombstones remain.
 */
export const durableOutboxJobs = mysqlTable(
  'durable_outbox_jobs',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    owner: varchar('owner', { length: 120 }).notNull(),
    topic: varchar('topic', { length: 160 }).notNull(),
    payload: json('payload'),
    payloadClassification: varchar('payload_classification', {
      length: 48
    }).notNull(),
    payloadHash: varchar('payload_hash', { length: 64 }).notNull(),
    deduplicationKey: varchar('deduplication_key', { length: 191 }).notNull(),
    status: varchar('status', { length: 16 }).notNull().default('queued'),
    attempts: int('attempts').notNull().default(0),
    maxAttempts: int('max_attempts').notNull().default(8),
    availableAt: datetime('available_at', { mode: 'date' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    retentionExpiresAt: datetime('retention_expires_at', {
      mode: 'date'
    }).notNull(),
    payloadRedactedAt: datetime('payload_redacted_at', { mode: 'date' }),
    leaseOwner: varchar('lease_owner', { length: 120 }),
    leaseToken: varchar('lease_token', { length: 36 }),
    leaseExpiresAt: datetime('lease_expires_at', { mode: 'date' }),
    completedAt: datetime('completed_at', { mode: 'date' }),
    deadLetteredAt: datetime('dead_lettered_at', { mode: 'date' }),
    lastErrorCode: varchar('last_error_code', { length: 80 }),
    lastErrorDiagnostic: varchar('last_error_diagnostic', { length: 500 }),
    correlationId: varchar('correlation_id', { length: 120 }),
    inboxReceiptId: varchar('inbox_receipt_id', { length: 36 }),
    ...timestamps
  },
  (table) => [
    uniqueIndex('durable_outbox_owner_dedupe_unique').on(
      table.owner,
      table.deduplicationKey
    ),
    index('durable_outbox_claim_idx').on(
      table.status,
      table.availableAt,
      table.createdAt,
      table.id
    ),
    index('durable_outbox_recovery_idx').on(
      table.status,
      table.leaseExpiresAt,
      table.attempts
    ),
    index('durable_outbox_retention_idx').on(
      table.retentionExpiresAt,
      table.payloadRedactedAt
    ),
    index('durable_outbox_health_idx').on(table.status, table.createdAt),
    index('durable_outbox_inbox_idx').on(table.inboxReceiptId)
  ]
);

/**
 * Provider webhook receipts. Callers must verify the provider signature before
 * recording a receipt. Raw provider payloads are private, server-only, and
 * redacted after the retention deadline while receipt/hash tombstones remain.
 */
export const durableInboxReceipts = mysqlTable(
  'durable_inbox_receipts',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    source: varchar('source', { length: 120 }).notNull(),
    externalEventId: varchar('external_event_id', { length: 191 }).notNull(),
    eventType: varchar('event_type', { length: 160 }).notNull(),
    payload: json('payload'),
    payloadClassification: varchar('payload_classification', {
      length: 48
    }).notNull(),
    payloadHash: varchar('payload_hash', { length: 64 }).notNull(),
    status: varchar('status', { length: 16 }).notNull().default('accepted'),
    acceptedAt: datetime('accepted_at', { mode: 'date' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    processedAt: datetime('processed_at', { mode: 'date' }),
    rejectedAt: datetime('rejected_at', { mode: 'date' }),
    retentionExpiresAt: datetime('retention_expires_at', {
      mode: 'date'
    }).notNull(),
    payloadRedactedAt: datetime('payload_redacted_at', { mode: 'date' }),
    lastErrorCode: varchar('last_error_code', { length: 80 }),
    lastErrorDiagnostic: varchar('last_error_diagnostic', { length: 500 }),
    ...timestamps
  },
  (table) => [
    uniqueIndex('durable_inbox_source_event_unique').on(
      table.source,
      table.externalEventId
    ),
    index('durable_inbox_status_retention_idx').on(
      table.status,
      table.retentionExpiresAt
    ),
    index('durable_inbox_retention_idx').on(
      table.retentionExpiresAt,
      table.payloadRedactedAt
    ),
    index('durable_inbox_health_idx').on(table.status, table.acceptedAt)
  ]
);

export const revisions = mysqlTable(
  'revisions',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    entityType: varchar('entity_type', { length: 40 }).notNull(),
    entityId: varchar('entity_id', { length: 36 }).notNull(),
    locale: varchar('locale', { length: 35 }),
    revisionNumber: int('revision_number').notNull(),
    snapshot: json('snapshot').notNull(),
    createdBy: varchar('created_by', { length: 36 }),
    createdAt: datetime('created_at', { mode: 'date' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    uniqueIndex('revision_entity_number_unique').on(
      table.entityType,
      table.entityId,
      table.revisionNumber
    )
  ]
);

export const redirects = mysqlTable('redirects', {
  id: varchar('id', { length: 36 }).primaryKey(),
  fromPath: varchar('from_path', { length: 500 }).notNull().unique(),
  toPath: varchar('to_path', { length: 500 }).notNull(),
  statusCode: int('status_code').notNull().default(308),
  active: boolean('active').notNull().default(true),
  lockVersion: int('lock_version').notNull().default(1),
  createdBy: varchar('created_by', { length: 36 }),
  ...timestamps
});

export const invitations = mysqlTable('invitations', {
  id: varchar('id', { length: 36 }).primaryKey(),
  email: varchar('email', { length: 320 }).notNull(),
  role: varchar('role', { length: 40 }).notNull().default('editor'),
  tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
  expiresAt: datetime('expires_at', { mode: 'date' }).notNull(),
  acceptedAt: datetime('accepted_at', { mode: 'date' }),
  invitedBy: varchar('invited_by', { length: 36 }).notNull(),
  ...timestamps
});

export const userProvisioning = mysqlTable('user_provisioning', {
  userId: varchar('user_id', { length: 36 })
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  method: varchar('method', { length: 32 }).notNull().default('email_link'),
  mustChangePassword: boolean('must_change_password').notNull().default(false),
  provisionedBy: varchar('provisioned_by', { length: 36 }),
  passwordChangedAt: datetime('password_changed_at', { mode: 'date' }),
  ...timestamps
});

export const auditEvents = mysqlTable(
  'audit_events',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    actorId: varchar('actor_id', { length: 36 }),
    action: varchar('action', { length: 120 }).notNull(),
    entityType: varchar('entity_type', { length: 40 }),
    entityId: varchar('entity_id', { length: 36 }),
    payload: json('payload'),
    ipAddress: varchar('ip_address', { length: 64 }),
    createdAt: datetime('created_at', { mode: 'date' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    index('audit_entity_idx').on(table.entityType, table.entityId),
    index('audit_created_idx').on(table.createdAt, table.id)
  ]
);

/**
 * Durable, installation-wide state for public browser forms and webhooks.
 * Only keyed digests and bounded public-safe values belong in these tables;
 * raw request partitions, keys, headers, bodies, and claim tokens are never
 * persisted by the public-protocol adapter.
 */
export const publicProtocolRateLimits = mysqlTable(
  'public_protocol_rate_limits',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    protocolId: publicProtocolCanonical('protocol_id', {
      length: 120
    }).notNull(),
    partitionHash: publicProtocolCanonical('partition_hash', {
      length: 64
    }).notNull(),
    windowStartedAt: datetime('window_started_at', {
      mode: 'date',
      fsp: 6
    }).notNull(),
    windowExpiresAt: datetime('window_expires_at', {
      mode: 'date',
      fsp: 6
    }).notNull(),
    requestCount: int('request_count').notNull().default(0),
    lockVersion: int('lock_version').notNull().default(1),
    ...timestamps
  },
  (table) => [
    uniqueIndex('public_protocol_rate_limit_key_unique').on(
      table.protocolId,
      table.partitionHash
    ),
    index('public_protocol_rate_limit_expiry_idx').on(table.windowExpiresAt),
    check(
      'public_protocol_rate_limit_protocol_ck',
      sql`${table.protocolId} REGEXP '^[A-Za-z][A-Za-z0-9._:-]{0,119}$'`
    ),
    check(
      'public_protocol_rate_limit_partition_ck',
      sql`${table.partitionHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'public_protocol_rate_limit_window_ck',
      sql`${table.windowExpiresAt} > ${table.windowStartedAt}`
    ),
    check(
      'public_protocol_rate_limit_count_ck',
      sql`${table.requestCount} >= 0`
    ),
    check('public_protocol_rate_limit_lock_ck', sql`${table.lockVersion} >= 1`)
  ]
);

export const publicProtocolIdempotencyClaims = mysqlTable(
  'public_protocol_idempotency_claims',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    protocolId: publicProtocolCanonical('protocol_id', {
      length: 120
    }).notNull(),
    partitionHash: publicProtocolCanonical('partition_hash', {
      length: 64
    }).notNull(),
    keyHash: publicProtocolCanonical('key_hash', { length: 64 }).notNull(),
    payloadHash: publicProtocolCanonical('payload_hash', {
      length: 64
    }).notNull(),
    correlationId: publicProtocolCanonical('correlation_id', {
      length: 120
    }).notNull(),
    status: varchar('status', { length: 16 }).notNull().default('claimed'),
    claimTokenHash: publicProtocolCanonical('claim_token_hash', {
      length: 64
    }).notNull(),
    responseStatus: int('response_status'),
    response: json('response'),
    receivedAt: datetime('received_at', { mode: 'date', fsp: 6 }).notNull(),
    claimedAt: datetime('claimed_at', { mode: 'date', fsp: 6 }).notNull(),
    completedAt: datetime('completed_at', { mode: 'date', fsp: 6 }),
    expiresAt: datetime('expires_at', { mode: 'date', fsp: 6 }).notNull(),
    lockVersion: int('lock_version').notNull().default(1),
    ...timestamps
  },
  (table) => [
    uniqueIndex('public_protocol_idempotency_key_unique').on(
      table.protocolId,
      table.partitionHash,
      table.keyHash
    ),
    index('public_protocol_idempotency_expiry_idx').on(table.expiresAt),
    uniqueIndex('public_protocol_idempotency_claim_token_unique').on(
      table.claimTokenHash
    ),
    check(
      'public_protocol_idempotency_protocol_ck',
      sql`${table.protocolId} REGEXP '^[A-Za-z][A-Za-z0-9._:-]{0,119}$'`
    ),
    check(
      'public_protocol_idempotency_correlation_ck',
      sql`${table.correlationId} REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'`
    ),
    check(
      'public_protocol_idempotency_partition_ck',
      sql`${table.partitionHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'public_protocol_idempotency_key_ck',
      sql`${table.keyHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'public_protocol_idempotency_payload_ck',
      sql`${table.payloadHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'public_protocol_idempotency_claim_ck',
      sql`${table.claimTokenHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'public_protocol_idempotency_status_ck',
      sql`${table.status} IN ('claimed', 'retryable', 'completed')`
    ),
    check(
      'public_protocol_idempotency_lifecycle_ck',
      sql`(${table.status} IN ('claimed', 'retryable') AND ${table.responseStatus} IS NULL AND ${table.response} IS NULL AND ${table.completedAt} IS NULL)
        OR (${table.status} = 'completed' AND ${table.responseStatus} BETWEEN 200 AND 499 AND ${table.response} IS NOT NULL AND ${table.completedAt} IS NOT NULL)`
    ),
    check(
      'public_protocol_idempotency_expiry_ck',
      sql`${table.expiresAt} > ${table.claimedAt}`
    ),
    check(
      'public_protocol_idempotency_received_claimed_ck',
      sql`${table.receivedAt} <= ${table.claimedAt}`
    ),
    check('public_protocol_idempotency_lock_ck', sql`${table.lockVersion} >= 1`)
  ]
);

export const publicProtocolAuditEvents = mysqlTable(
  'public_protocol_audit_events',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    protocolId: publicProtocolCanonical('protocol_id', {
      length: 120
    }).notNull(),
    correlationId: publicProtocolCanonical('correlation_id', {
      length: 120
    }).notNull(),
    outcome: varchar('outcome', { length: 32 }).notNull(),
    facts: json('facts').notNull(),
    createdAt: datetime('created_at', { mode: 'date' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
  },
  (table) => [
    index('public_protocol_audit_protocol_idx').on(
      table.protocolId,
      table.createdAt,
      table.id
    ),
    index('public_protocol_audit_retention_idx').on(table.createdAt, table.id),
    check(
      'public_protocol_audit_protocol_ck',
      sql`${table.protocolId} REGEXP '^[A-Za-z][A-Za-z0-9._:-]{0,119}$'`
    ),
    check(
      'public_protocol_audit_correlation_ck',
      sql`${table.correlationId} REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'`
    ),
    check(
      'public_protocol_audit_outcome_ck',
      sql`${table.outcome} IN ('accepted', 'replayed', 'rejected', 'rate-limited', 'idempotency-conflict', 'idempotency-in-progress', 'durable-handoff-unproven', 'completed', 'retry-released')`
    )
  ]
);

export const seedRuns = mysqlTable('seed_runs', {
  id: varchar('id', { length: 100 }).primaryKey(),
  version: varchar('version', { length: 60 }).notNull(),
  appliedAt: datetime('applied_at', { mode: 'date' })
    .notNull()
    .default(sql`CURRENT_TIMESTAMP`),
  manifest: json('manifest').notNull()
});

/**
 * Installation-owned record of immutable migrations contributed by
 * distributed CarlinaCMS packages. Site-history adoption is recorded
 * separately and does not replay historical migrations.
 */
export const carlinaCmsMigrations = mysqlTable(
  'carlinacms_migrations',
  {
    id: varchar('id', { length: 191 }).primaryKey(),
    owner: varchar('owner', { length: 191 }).notNull(),
    packageVersion: varchar('package_version', {
      length: 64
    }).notNull(),
    checksum: varchar('checksum', { length: 64 }).notNull(),
    appliedAt: datetime('applied_at', {
      mode: 'date'
    })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    executionMs: int('execution_ms')
  },
  (table) => [
    index('carlinacms_migrations_owner_idx').on(table.owner, table.appliedAt)
  ]
);

/**
 * Draft rows of site-declared collections (P3.2): one row per record and
 * locale. `collection_id` scopes every query; field values live in `payload`
 * as `{ schemaVersion, values }`, the editable-surface values shape. The
 * fixed filter and sort columns are locale, status, slug, title, sort key and
 * tags.
 */
export const collectionRecords = mysqlTable(
  'collection_records',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    collectionId: varchar('collection_id', { length: 48 }).notNull(),
    locale: varchar('locale', { length: 35 })
      .notNull()
      .references(() => siteLocales.code),
    translationGroupId: varchar('translation_group_id', {
      length: 36
    }).notNull(),
    sourceId: varchar('source_id', { length: 36 }),
    status: varchar('status', { length: 16 }).notNull().default('draft'),
    slug: varchar('slug', { length: 180 }),
    title: varchar('title', { length: 255 }).notNull(),
    sortKey: int('sort_key').notNull().default(0),
    tags: json('tags').notNull(),
    payload: json('payload').notNull(),
    needsReview: boolean('needs_review').notNull().default(false),
    translationStatus: varchar('translation_status', { length: 24 })
      .notNull()
      .default('current'),
    sourceContentHash: varchar('source_content_hash', { length: 64 }),
    sourceSnapshot: json('source_snapshot'),
    lockVersion: int('lock_version').notNull().default(1),
    createdBy: varchar('created_by', { length: 36 }),
    ...timestamps
  },
  (table) => [
    uniqueIndex('collection_records_slug_unique').on(
      table.collectionId,
      table.locale,
      table.slug
    ),
    uniqueIndex('collection_records_group_locale_unique').on(
      table.translationGroupId,
      table.locale
    ),
    index('collection_records_order_idx').on(
      table.collectionId,
      table.locale,
      table.sortKey
    ),
    index('collection_records_source_idx').on(table.sourceId)
  ]
);

/** The live snapshot of each published collection record. */
export const collectionPublications = mysqlTable(
  'collection_publications',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    recordId: varchar('record_id', { length: 36 })
      .notNull()
      .references(() => collectionRecords.id, { onDelete: 'cascade' }),
    collectionId: varchar('collection_id', { length: 48 }).notNull(),
    locale: varchar('locale', { length: 35 })
      .notNull()
      .references(() => siteLocales.code),
    slug: varchar('slug', { length: 180 }),
    title: varchar('title', { length: 255 }).notNull(),
    tags: json('tags').notNull(),
    snapshot: json('snapshot').notNull(),
    publishedAt: datetime('published_at', { mode: 'date' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    firstPublishedAt: datetime('first_published_at', { mode: 'date' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    publishedBy: varchar('published_by', { length: 36 })
  },
  (table) => [
    uniqueIndex('collection_publications_record_unique').on(table.recordId),
    uniqueIndex('collection_publications_slug_unique').on(
      table.collectionId,
      table.locale,
      table.slug
    ),
    index('collection_publications_date_idx').on(
      table.collectionId,
      table.locale,
      table.firstPublishedAt
    )
  ]
);
