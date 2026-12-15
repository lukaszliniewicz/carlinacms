import {
  boolean,
  index,
  int,
  json,
  mysqlTable,
  type AnyMySqlColumn,
  varchar
} from 'drizzle-orm/mysql-core';
import {
  pageGroups,
  timestamps
} from '@carlinacms/sveltekit/server/db/schema/core';
import type { DocumentationAudience } from '../types';

export const documentationConfiguration = mysqlTable(
  'documentation_configuration',
  {
    id: varchar('id', { length: 32 }).primaryKey(),
    enabled: boolean('enabled').notNull().default(true),
    slug: varchar('slug', { length: 180 }).notNull().default('docs'),
    lockVersion: int('lock_version').notNull().default(1),
    ...timestamps
  }
);

export const documentationEntries = mysqlTable(
  'documentation_entries',
  {
    pageGroupId: varchar('page_group_id', { length: 36 })
      .primaryKey()
      .references(() => pageGroups.id, { onDelete: 'cascade' }),
    parentPageGroupId: varchar('parent_page_group_id', {
      length: 36
    }).references((): AnyMySqlColumn => documentationEntries.pageGroupId, {
      onDelete: 'set null'
    }),
    sortOrder: int('sort_order').notNull().default(0),
    navigationHidden: boolean('navigation_hidden').notNull().default(false),
    audiences: json('audiences').$type<DocumentationAudience[]>(),
    minimumVersion: varchar('minimum_version', { length: 64 }),
    relatedTools: json('related_tools').$type<string[]>(),
    lockVersion: int('lock_version').notNull().default(1),
    ...timestamps
  },
  (table) => [
    index('documentation_entries_parent_order_idx').on(
      table.parentPageGroupId,
      table.sortOrder,
      table.pageGroupId
    ),
    index('documentation_entries_navigation_idx').on(
      table.navigationHidden,
      table.sortOrder
    )
  ]
);
