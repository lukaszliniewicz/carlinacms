import {
  boolean,
  datetime,
  index,
  int,
  longtext,
  mysqlTable,
  uniqueIndex,
  varchar
} from 'drizzle-orm/mysql-core';
import { user } from '@carlinacms/sveltekit/server/db/auth-schema.generated';
import {
  mediaAssets,
  pageGroups,
  siteLocales,
  timestamps
} from '@carlinacms/sveltekit/server/db/schema/core';

/**
 * News's own settings, one row keyed like the site configuration it belongs
 * to. A missing row reads as the defaults.
 */
export const newsConfiguration = mysqlTable('news_configuration', {
  id: varchar('id', { length: 32 }).primaryKey(),
  enabled: boolean('enabled').notNull().default(true),
  slug: varchar('slug', { length: 180 }).notNull().default('news'),
  ...timestamps
});

/** Stable News-owned author identity, optionally attached to an auth user. */
export const newsAuthors = mysqlTable(
  'news_authors',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    userId: varchar('user_id', { length: 36 }).references(() => user.id, {
      onDelete: 'set null'
    }),
    personReference: varchar('person_reference', { length: 191 }),
    portraitMediaId: varchar('portrait_media_id', { length: 36 }).references(
      () => mediaAssets.id,
      { onDelete: 'set null' }
    ),
    lockVersion: int('lock_version').notNull().default(1),
    ...timestamps
  },
  (table) => [
    uniqueIndex('news_authors_user_unique').on(table.userId),
    index('news_authors_person_idx').on(table.personReference),
    index('news_authors_portrait_idx').on(table.portraitMediaId)
  ]
);

/** Localized public name, biography, and portrait alternative text. */
export const newsAuthorLocalizations = mysqlTable(
  'news_author_localizations',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    authorId: varchar('author_id', { length: 36 })
      .notNull()
      .references(() => newsAuthors.id, { onDelete: 'cascade' }),
    locale: varchar('locale', { length: 35 })
      .notNull()
      .references(() => siteLocales.code, { onDelete: 'cascade' }),
    displayName: varchar('display_name', { length: 180 }).notNull(),
    biographyHtml: longtext('biography_html'),
    portraitAlt: varchar('portrait_alt', { length: 500 }),
    ...timestamps
  },
  (table) => [
    uniqueIndex('news_author_localizations_author_locale_unique').on(
      table.authorId,
      table.locale
    ),
    index('news_author_localizations_locale_idx').on(table.locale)
  ]
);

/** News-owned metadata shared by localized article pages. */
export const contentEntries = mysqlTable(
  'content_entries',
  {
    pageGroupId: varchar('page_group_id', { length: 36 })
      .primaryKey()
      .references(() => pageGroups.id, { onDelete: 'cascade' }),
    contentType: varchar('content_type', { length: 24 })
      .notNull()
      .default('page'),
    authorId: varchar('author_id', { length: 36 }).references(() => user.id, {
      onDelete: 'set null'
    }),
    authorName: varchar('author_name', { length: 180 }),
    attributionMode: varchar('attribution_mode', { length: 16 })
      .notNull()
      .default('none'),
    authorProfileId: varchar('author_profile_id', { length: 36 }).references(
      () => newsAuthors.id,
      { onDelete: 'set null' }
    ),
    firstPublishedAt: datetime('first_published_at', { mode: 'date' }),
    featured: boolean('featured').notNull().default(false),
    archivedAt: datetime('archived_at', { mode: 'date' }),
    lockVersion: int('lock_version').notNull().default(1),
    ...timestamps
  },
  (table) => [
    index('content_entries_type_archive_idx').on(
      table.contentType,
      table.archivedAt
    ),
    index('content_entries_featured_idx').on(
      table.contentType,
      table.featured,
      table.firstPublishedAt
    ),
    index('content_entries_author_profile_idx').on(table.authorProfileId)
  ]
);
