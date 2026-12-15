import {
  boolean,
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
import {
  siteLocales,
  timestamps
} from '@carlinacms/sveltekit/server/db/schema/core';

export const teamMemberGroups = mysqlTable(
  'team_member_groups',
  {
    id: varchar('id', { length: 100 }).primaryKey(),
    sourceMemberId: varchar('source_member_id', { length: 36 }),
    ...timestamps
  },
  (table) => [index('team_member_groups_source_idx').on(table.sourceMemberId)]
);

export const teamMembers = mysqlTable(
  'team_members',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    seedKey: varchar('seed_key', { length: 100 }),
    translationGroupId: varchar('translation_group_id', { length: 100 }),
    sourceMemberId: varchar('source_member_id', { length: 36 }),
    locale: varchar('locale', { length: 35 })
      .notNull()
      .references(() => siteLocales.code),
    name: varchar('name', { length: 180 }).notNull(),
    summary: text('summary').notNull(),
    biographyHtml: longtext('biography_html').notNull(),
    portraitMediaId: varchar('portrait_media_id', { length: 36 }).notNull(),
    portraitAlt: varchar('portrait_alt', { length: 500 }).notNull(),
    appearanceOverride: varchar('appearance_override', { length: 16 }),
    needsReview: boolean('needs_review').notNull().default(false),
    translationStatus: varchar('translation_status', { length: 24 })
      .notNull()
      .default('current'),
    sourceContentHash: varchar('source_content_hash', { length: 64 }),
    sourceSnapshot: json('source_snapshot'),
    status: varchar('status', { length: 16 }).notNull().default('draft'),
    sortOrder: int('sort_order').notNull().default(0),
    lockVersion: int('lock_version').notNull().default(1),
    seedOwned: boolean('seed_owned').notNull().default(false),
    editedSinceSeed: boolean('edited_since_seed').notNull().default(false),
    ...timestamps
  },
  (table) => [
    uniqueIndex('team_seed_locale_unique').on(table.seedKey, table.locale),
    uniqueIndex('team_group_locale_unique').on(
      table.translationGroupId,
      table.locale
    ),
    index('team_source_member_idx').on(table.sourceMemberId),
    index('team_locale_order_idx').on(table.locale, table.sortOrder)
  ]
);

/** Current immutable public snapshot for each person. */
export const teamMemberPublications = mysqlTable(
  'team_member_publications',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    memberId: varchar('member_id', { length: 36 })
      .notNull()
      .references(() => teamMembers.id, { onDelete: 'cascade' }),
    locale: varchar('locale', { length: 35 })
      .notNull()
      .references(() => siteLocales.code),
    snapshot: json('snapshot').notNull(),
    publishedAt: datetime('published_at', { mode: 'date' })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    publishedBy: varchar('published_by', { length: 36 })
  },
  (table) => [
    uniqueIndex('team_member_publications_member_unique').on(table.memberId),
    index('team_member_publications_locale_idx').on(
      table.locale,
      table.publishedAt
    )
  ]
);
