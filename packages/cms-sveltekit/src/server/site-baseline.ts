import { eq } from 'drizzle-orm';
import type {
  ApplicationModuleRuntime,
  ModuleHealthContribution
} from '@carlinacms/core/application-runtime';
import { getConfiguredSiteDefinition } from '@carlinacms/core/application-context';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import { db } from './db';
import {
  localeMessages,
  siteConfiguration,
  siteLocales
} from './db/schema/core';
import {
  reconcileLocaleMessagesInTransaction,
  type LocaleMessageReconciliation
} from './locale-seed';

/**
 * The command a generated site runs to create its baseline. Installations
 * created by the CLI expose it as their seed script.
 */
export const siteBaselineCommand = 'pnpm db:seed';

/**
 * Whether the rows every site needs before it can serve or create pages are
 * present: the configuration record, the configured primary language and its
 * interface messages. Read from the database directly, never from the
 * development content fallback, which would otherwise hide a missing row.
 */
export interface SiteBaselineStatus {
  readonly ready: boolean;
  readonly configuration: boolean;
  readonly primaryLocale: string;
  readonly primaryLocaleConfigured: boolean;
  readonly primaryLocaleMessages: boolean;
  /** Languages the site definition declares that the database lacks. */
  readonly missingDeclaredLocales: readonly string[];
  /** Configured languages without an interface-message catalog. */
  readonly missingMessageCatalogs: readonly string[];
  readonly command: string;
}

export interface SiteBaselineResult {
  readonly configurationCreated: boolean;
  readonly localesCreated: readonly string[];
  readonly messages: readonly LocaleMessageReconciliation[];
  readonly changed: boolean;
}

/** Null when the site runs without a database. */
export async function getSiteBaselineStatus(
  site: SiteDefinition = getConfiguredSiteDefinition()
): Promise<SiteBaselineStatus | null> {
  if (!db) return null;
  const [[configuration], locales, catalogs] = await Promise.all([
    db
      .select({ primaryLocale: siteConfiguration.primaryLocale })
      .from(siteConfiguration)
      .where(eq(siteConfiguration.id, 'site'))
      .limit(1),
    db.select({ code: siteLocales.code }).from(siteLocales),
    db.select({ locale: localeMessages.locale }).from(localeMessages)
  ]);
  const primaryLocale =
    configuration?.primaryLocale ?? site.localization.primaryLocale;
  const configured = new Set(locales.map((locale) => locale.code));
  const withMessages = new Set(catalogs.map((catalog) => catalog.locale));
  const primaryLocaleConfigured = configured.has(primaryLocale);
  const primaryLocaleMessages = withMessages.has(primaryLocale);
  return {
    ready:
      Boolean(configuration) &&
      primaryLocaleConfigured &&
      primaryLocaleMessages,
    configuration: Boolean(configuration),
    primaryLocale,
    primaryLocaleConfigured,
    primaryLocaleMessages,
    missingDeclaredLocales: site.localization.locales
      .map((locale) => locale.code)
      .filter((code) => !configured.has(code)),
    missingMessageCatalogs: [...configured].filter(
      (code) => !withMessages.has(code)
    ),
    command: siteBaselineCommand
  };
}

/** A plain-language list of what is missing, for the dashboard and logs. */
export function describeSiteBaselineGaps(status: SiteBaselineStatus): string[] {
  return [
    ...(status.configuration ? [] : ['the site configuration record']),
    ...(status.primaryLocaleConfigured
      ? []
      : [`the primary language (${status.primaryLocale})`]),
    ...(status.primaryLocaleConfigured && !status.primaryLocaleMessages
      ? [`interface messages for ${status.primaryLocale}`]
      : []),
    ...status.missingDeclaredLocales
      .filter((code) => code !== status.primaryLocale)
      .map((code) => `the declared language ${code}`),
    ...status.missingMessageCatalogs
      .filter((code) => code !== status.primaryLocale)
      .map((code) => `interface messages for ${code}`)
  ];
}

/**
 * Creates the rows a site needs before its first page, and nothing else. It
 * only adds what is missing: an existing configuration, language or message
 * is editor-owned and is never overwritten, so a second run changes nothing.
 * Run it after migrations; it never migrates a schema. Message keys come from
 * the configured registry, so configure the application before calling it.
 */
export async function ensureSiteBaseline(
  site: SiteDefinition = getConfiguredSiteDefinition()
): Promise<SiteBaselineResult> {
  if (!db) {
    throw new Error(
      'DATABASE_URL is required to create the site baseline. Apply migrations first.'
    );
  }
  return db.transaction(async (tx) => {
    const existing = new Set(
      (await tx.select({ code: siteLocales.code }).from(siteLocales)).map(
        (locale) => locale.code
      )
    );
    const localesCreated: string[] = [];
    for (const locale of site.localization.locales) {
      if (existing.has(locale.code)) continue;
      await tx.insert(siteLocales).values({
        code: locale.code,
        englishName: locale.englishName,
        nativeName: locale.nativeName,
        direction: locale.direction,
        ogLocale: locale.ogLocale,
        status: locale.status,
        sortOrder: locale.sortOrder,
        lockVersion: 1
      });
      localesCreated.push(locale.code);
    }

    const [configuration] = await tx
      .select({ id: siteConfiguration.id })
      .from(siteConfiguration)
      .where(eq(siteConfiguration.id, 'site'))
      .limit(1)
      .for('update');
    if (!configuration) {
      await tx.insert(siteConfiguration).values({
        id: 'site',
        primaryLocale: site.localization.primaryLocale,
        translationReviewPolicy: 'advisory',
        lockVersion: 1
      });
    }

    const messages = await reconcileLocaleMessagesInTransaction(tx, site);
    return {
      configurationCreated: !configuration,
      localesCreated,
      messages,
      changed:
        !configuration ||
        localesCreated.length > 0 ||
        messages.some((result) => result.created || result.addedKeys.length)
    };
  });
}

export interface SiteBaselineConflict {
  readonly ok: false;
  readonly status: 409;
  readonly code: 'site_baseline_missing';
  readonly message: string;
}

/**
 * The typed refusal a page writer returns while the baseline is missing,
 * instead of a foreign-key error or a missing-configuration exception.
 */
export async function siteBaselineConflict(): Promise<SiteBaselineConflict | null> {
  const status = await getSiteBaselineStatus();
  if (!status || status.ready) return null;
  return {
    ok: false,
    status: 409,
    code: 'site_baseline_missing',
    message: `This site is not set up yet: it is missing ${describeSiteBaselineGaps(status).join(', ')}. Run ${status.command} after applying migrations, then try again.`
  };
}

/** The same refusal for one language row, such as a translation target. */
export async function missingSiteLocaleConflict(
  locale: string
): Promise<SiteBaselineConflict | null> {
  if (!db) return null;
  const [row] = await db
    .select({ code: siteLocales.code })
    .from(siteLocales)
    .where(eq(siteLocales.code, locale))
    .limit(1);
  if (row) return null;
  return {
    ok: false,
    status: 409,
    code: 'site_baseline_missing',
    message: `The language ${locale} is not set up in this site's database yet. Run ${siteBaselineCommand} after applying migrations, then try again.`
  };
}

/**
 * Readiness contribution for the site's application runtime: an error while
 * the baseline is missing, so the readiness endpoint reports the site as
 * unavailable instead of healthy, and a warning for partial gaps.
 */
export const siteBaselineHealthRuntime: ApplicationModuleRuntime =
  Object.freeze({
    moduleId: 'core.site-baseline',
    async health(): Promise<readonly ModuleHealthContribution[]> {
      const status = await getSiteBaselineStatus();
      if (!status) return [];
      const gaps = describeSiteBaselineGaps(status);
      return [
        {
          id: 'core.site-baseline',
          status: !status.ready ? 'error' : gaps.length ? 'warning' : 'ok',
          summary: gaps.length
            ? `Missing ${gaps.join(', ')}. Run ${status.command}.`
            : 'The site baseline is present.',
          details: {
            ready: status.ready,
            command: status.command
          }
        }
      ];
    }
  });
