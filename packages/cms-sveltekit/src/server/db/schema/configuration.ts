import { boolean, int, mysqlTable, varchar } from 'drizzle-orm/mysql-core';
import { timestamps } from './shared';

/**
 * Compatibility mapping for the deployment's pre-namespace configuration row.
 *
 * Core consumers use only primaryLocale, translationReviewPolicy and
 * lockVersion. Module adapters own the legacy feature columns until a future
 * migration moves them to namespaced configuration storage.
 */
export const siteConfiguration = mysqlTable('site_configuration', {
  id: varchar('id', { length: 32 }).primaryKey(),
  primaryLocale: varchar('primary_locale', { length: 35 })
    .notNull()
    .default('en'),
  // Since 0.13.0 no code writes or reads these, apart from News migration 0003,
  // which re-syncs news_configuration from them. They stay declared until the
  // 0.14.0 migration drops them, so a site's next drizzle-kit snapshot does not
  // drop them first.
  legacyModuleEnabled: boolean('news_enabled').notNull().default(true),
  legacyModuleSlug: varchar('news_slug', { length: 180 })
    .notNull()
    .default('news'),
  translationReviewPolicy: varchar('translation_review_policy', { length: 16 })
    .notNull()
    .default('advisory'),
  lockVersion: int('lock_version').notNull().default(1),
  ...timestamps
});
