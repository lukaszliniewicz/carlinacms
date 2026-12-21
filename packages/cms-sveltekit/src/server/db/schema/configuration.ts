import { int, mysqlTable, varchar } from 'drizzle-orm/mysql-core';
import { timestamps } from './shared';

/**
 * Compatibility mapping for the deployment's pre-namespace configuration row.
 *
 * Core consumers use only primaryLocale, translationReviewPolicy and
 * lockVersion. Modules keep their own settings in their own tables.
 */
export const siteConfiguration = mysqlTable('site_configuration', {
  id: varchar('id', { length: 32 }).primaryKey(),
  primaryLocale: varchar('primary_locale', { length: 35 })
    .notNull()
    .default('en'),
  translationReviewPolicy: varchar('translation_review_policy', { length: 16 })
    .notNull()
    .default('advisory'),
  lockVersion: int('lock_version').notNull().default(1),
  ...timestamps
});
