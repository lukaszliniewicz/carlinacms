import { and, asc, eq, notInArray } from 'drizzle-orm';
import type {
  CoreSiteConfiguration,
  LocaleCode,
  SiteLocale,
  TranslationReviewPolicy
} from '@carlinacms/core/content-types';
import {
  defaultLocaleMessages,
  fallbackLocaleMessages,
  missingLocaleMessageKeys,
  type LocaleMessages
} from '@carlinacms/sveltekit/i18n/messages';
import {
  registeredMessageDefaults,
  registeredMessageKeys
} from '@carlinacms/core/cms-registry';
import {
  getConfiguredCmsRegistry,
  getConfiguredSiteDefinition
} from '@carlinacms/core/application-context';
import { db } from '@carlinacms/sveltekit/server/db';
import { fromJsonColumn } from '@carlinacms/sveltekit/server/db/json';
import {
  localeMessages,
  mediaAssetLocalizations,
  navigationItems,
  pageGroups,
  pagePublications,
  pages,
  siteConfiguration,
  siteLocales,
  siteSettings
} from '@carlinacms/sveltekit/server/db/schema/core';
import { getServerApplicationRuntime } from '@carlinacms/sveltekit/server/application-runtime';
import { memoizeRequest } from '@carlinacms/sveltekit/server/request-cache';
import { contentFallbackAllowed } from '@carlinacms/sveltekit/server/runtime-config';
import { memoizeServer } from '@carlinacms/sveltekit/server/server-cache';

const requiredLocaleMessageKeys = () =>
  registeredMessageKeys(getConfiguredCmsRegistry());

const moduleLocaleMessageDefaults = (code: LocaleCode) =>
  registeredMessageDefaults(
    getConfiguredCmsRegistry(),
    code,
    getConfiguredSiteDefinition().localization.fallbackLocale
  );

const builtInLocaleMessages = (code: LocaleCode) =>
  defaultLocaleMessages[code] ??
  defaultLocaleMessages[
    getConfiguredSiteDefinition().localization.fallbackLocale
  ] ??
  defaultLocaleMessages.en;

const optionalTranslationContentTypes = () =>
  getConfiguredCmsRegistry()
    .contentTypes.filter(
      (contentType) => contentType.translationReadiness === 'optional'
    )
    .map((contentType) => contentType.id);

export function getFallbackSiteLocales(): SiteLocale[] {
  return getConfiguredSiteDefinition().localization.locales.map((locale) => ({
    ...locale
  }));
}

export function getFallbackSiteConfiguration(): CoreSiteConfiguration {
  return {
    primaryLocale: getConfiguredSiteDefinition().localization.primaryLocale,
    translationReviewPolicy: 'advisory',
    lockVersion: 1
  };
}

export function normalizeTranslationReviewPolicy(
  value: unknown
): TranslationReviewPolicy {
  return value === 'open' || value === 'required' ? value : 'advisory';
}

export function normalizeLocaleCode(value: string): LocaleCode | null {
  const candidate = value.trim().replaceAll('_', '-').toLowerCase();
  if (!candidate || candidate.length > 35) return null;
  try {
    const [canonical] = Intl.getCanonicalLocales(candidate);
    return canonical?.toLowerCase() ?? null;
  } catch {
    return null;
  }
}

export function isLocaleCode(value: string): value is LocaleCode {
  return normalizeLocaleCode(value) === value;
}

function mapLocale(row: typeof siteLocales.$inferSelect): SiteLocale {
  return {
    code: row.code,
    englishName: row.englishName,
    nativeName: row.nativeName,
    direction: row.direction === 'rtl' ? 'rtl' : 'ltr',
    ogLocale: row.ogLocale,
    status: row.status === 'active' ? 'active' : 'draft',
    sortOrder: row.sortOrder,
    lockVersion: row.lockVersion
  };
}

async function loadSiteLocales(
  options: { includeDrafts?: boolean } = {}
): Promise<SiteLocale[]> {
  if (db) {
    try {
      const rows = await db
        .select()
        .from(siteLocales)
        .where(
          options.includeDrafts ? undefined : eq(siteLocales.status, 'active')
        )
        .orderBy(asc(siteLocales.sortOrder), asc(siteLocales.code));
      if (rows.length) return rows.map(mapLocale);
      if (!contentFallbackAllowed)
        throw new Error('No configured site locales were found.');
    } catch (cause) {
      if (!contentFallbackAllowed) throw cause;
      // The additive locale migration may not have run yet; preserve the existing site until it does.
    }
  }
  return getFallbackSiteLocales().filter(
    (locale) => options.includeDrafts || locale.status === 'active'
  );
}

export function getSiteLocales(
  options: { includeDrafts?: boolean } = {}
): Promise<SiteLocale[]> {
  const key = `site-locales:${options.includeDrafts ? 'all' : 'active'}`;
  return memoizeRequest(key, () =>
    options.includeDrafts
      ? loadSiteLocales(options)
      : memoizeServer(key, 15_000, () => loadSiteLocales(options))
  );
}

async function loadSiteConfiguration(): Promise<CoreSiteConfiguration> {
  if (db) {
    try {
      const [row] = await db
        .select()
        .from(siteConfiguration)
        .where(eq(siteConfiguration.id, 'site'))
        .limit(1);
      if (row)
        return {
          primaryLocale: row.primaryLocale,
          translationReviewPolicy: normalizeTranslationReviewPolicy(
            row.translationReviewPolicy
          ),
          lockVersion: row.lockVersion
        };
      if (!contentFallbackAllowed)
        throw new Error('The site configuration record is missing.');
    } catch (cause) {
      if (!contentFallbackAllowed) throw cause;
      // See getSiteLocales: old databases remain readable during the staged migration.
    }
  }
  return getFallbackSiteConfiguration();
}

export function getSiteConfiguration(): Promise<CoreSiteConfiguration> {
  return memoizeRequest('site-configuration', () =>
    memoizeServer('site-configuration', 15_000, loadSiteConfiguration)
  );
}

export async function getPrimaryLocale() {
  return (await getSiteConfiguration()).primaryLocale;
}

export async function getSiteLocale(
  code: string,
  options: { includeDrafts?: boolean } = {}
) {
  const normalized = normalizeLocaleCode(code);
  if (!normalized) return undefined;
  return (await getSiteLocales(options)).find(
    (locale) => locale.code === normalized
  );
}

/**
 * The site's default locale with its text direction, for pages that belong to
 * no locale route: the root, the not-found page and error pages. It never
 * throws, because an error page must still render when the database is down;
 * it then falls back to the site definition's primary locale.
 */
export async function getDefaultSiteLocale(): Promise<
  Pick<SiteLocale, 'code' | 'direction'>
> {
  try {
    const locale = await getSiteLocale(await getPrimaryLocale(), {
      includeDrafts: true
    });
    if (locale) return locale;
  } catch {
    // Fall through to the definition.
  }
  const { primaryLocale } = getFallbackSiteConfiguration();
  return (
    getFallbackSiteLocales().find(
      (locale) => locale.code === primaryLocale
    ) ?? {
      code: primaryLocale,
      direction: 'ltr'
    }
  );
}

async function loadLocaleMessages(code: LocaleCode): Promise<LocaleMessages> {
  if (db) {
    try {
      const [row] = await db
        .select()
        .from(localeMessages)
        .where(eq(localeMessages.locale, code))
        .limit(1);
      if (row) {
        const payload = fromJsonColumn<Partial<LocaleMessages>>(row.payload);
        // A key the stored catalogue lacks, such as one a newer engine or
        // module added, takes its built-in text until `pnpm db:seed` stores
        // it, so an upgrade never fails a page over a missing label.
        const moduleDefaults = moduleLocaleMessageDefaults(code);
        const effectiveMessages = {
          ...builtInLocaleMessages(code),
          ...moduleDefaults,
          ...payload
        };
        const missing = missingLocaleMessageKeys(
          effectiveMessages,
          requiredLocaleMessageKeys()
        );
        if (!contentFallbackAllowed && missing.length)
          throw new Error(
            `Locale messages for ${code} are incomplete: ${missing.join(', ')}.`
          );
        return contentFallbackAllowed
          ? {
              ...fallbackLocaleMessages(code),
              ...moduleDefaults,
              ...payload
            }
          : (effectiveMessages as LocaleMessages);
      }
      if (!contentFallbackAllowed)
        throw new Error(`Locale messages are missing for ${code}.`);
    } catch (cause) {
      if (!contentFallbackAllowed) throw cause;
      // Use the code-owned site catalog while the registry is being migrated.
    }
  }
  return {
    ...fallbackLocaleMessages(code),
    ...moduleLocaleMessageDefaults(code)
  };
}

export function getLocaleMessages(code: LocaleCode): Promise<LocaleMessages> {
  return memoizeRequest(`locale-messages:${code}`, () =>
    memoizeServer(`locale-messages:${code}`, 15_000, () =>
      loadLocaleMessages(code)
    )
  );
}

export function preferredLocale(
  saved: string | undefined,
  acceptLanguage: string | null,
  available: readonly SiteLocale[] = getFallbackSiteLocales(),
  primaryLocale = getFallbackSiteConfiguration().primaryLocale
): LocaleCode {
  const availableCodes = new Set(
    available
      .filter((item) => item.status === 'active')
      .map((item) => item.code)
  );
  const savedCode = saved ? normalizeLocaleCode(saved) : null;
  if (savedCode && availableCodes.has(savedCode)) return savedCode;

  const preferences = (acceptLanguage ?? '')
    .split(',')
    .map((part, index) => {
      const [tagPart, ...parameters] = part.trim().split(';');
      const q = Number(
        parameters
          .find((value) => value.trim().startsWith('q='))
          ?.split('=')[1] ?? 1
      );
      return {
        tag: normalizeLocaleCode(tagPart) ?? '',
        q: Number.isFinite(q) && q >= 0 && q <= 1 ? q : 0,
        index
      };
    })
    .filter((item) => item.tag && item.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index);

  for (const preference of preferences) {
    if (availableCodes.has(preference.tag)) return preference.tag;
    const base = preference.tag.split('-')[0];
    const match = available.find(
      (locale) => locale.code === base || locale.code.startsWith(`${base}-`)
    );
    if (match && availableCodes.has(match.code)) return match.code;
  }
  return availableCodes.has(primaryLocale)
    ? primaryLocale
    : (available.find((item) => item.status === 'active')?.code ??
        primaryLocale);
}

export interface LocaleActivationReadiness {
  ready: boolean;
  missing: string[];
  missingMessageKeys: string[];
  warnings: string[];
  coverage: {
    recommendedPages: {
      available: number;
      expected: number;
      missingPageGroupIds: string[];
    };
    [key: string]: unknown;
  };
}

export async function getLocaleActivationReadiness(
  code: LocaleCode
): Promise<LocaleActivationReadiness> {
  const emptyCoverage = {
    recommendedPages: {
      available: 0,
      expected: 0,
      missingPageGroupIds: [] as string[]
    }
  };
  const runtime = getServerApplicationRuntime();
  if (!db) {
    const fallbackConfiguration = getFallbackSiteConfiguration();
    const configured = getFallbackSiteLocales().some(
      (locale) => locale.code === code && locale.status === 'active'
    );
    const missingMessageKeys = missingLocaleMessageKeys(
      defaultLocaleMessages[code],
      requiredLocaleMessageKeys()
    );
    const missing: LocaleActivationReadiness['missing'] =
      configured && missingMessageKeys.length === 0 ? [] : ['messages'];
    const moduleReadiness = await runtime.localeReadiness(
      code,
      fallbackConfiguration.primaryLocale
    );
    const moduleMissing = moduleReadiness
      .filter((contribution) => contribution.blocking)
      .flatMap((contribution) => contribution.missing ?? []);
    missing.push(...moduleMissing);
    return {
      ready:
        configured &&
        missingMessageKeys.length === 0 &&
        moduleMissing.length === 0,
      missing: [...new Set(missing)],
      missingMessageKeys,
      warnings: moduleReadiness.flatMap(
        (contribution) => contribution.warnings ?? []
      ),
      coverage: {
        ...emptyCoverage,
        ...Object.fromEntries(
          moduleReadiness.map((contribution) => [
            contribution.coverageKey,
            contribution.coverage
          ])
        )
      }
    };
  }
  const configuration = await getSiteConfiguration();
  const optionalContentTypes = optionalTranslationContentTypes();
  const [
    [settingsRow],
    [messagesRow],
    [primaryNavigation],
    sourcePages,
    targetPages,
    moduleReadiness
  ] = await Promise.all([
    db
      .select({ payload: siteSettings.payload })
      .from(siteSettings)
      .where(eq(siteSettings.locale, code))
      .limit(1),
    db
      .select({ payload: localeMessages.payload })
      .from(localeMessages)
      .where(eq(localeMessages.locale, code))
      .limit(1),
    db
      .select({ id: navigationItems.id })
      .from(navigationItems)
      .where(
        and(
          eq(navigationItems.locale, code),
          eq(navigationItems.area, 'primary'),
          eq(navigationItems.status, 'published')
        )
      )
      .limit(1),
    db
      .select({ pageGroupId: pagePublications.pageGroupId })
      .from(pagePublications)
      .where(
        and(
          eq(pagePublications.locale, configuration.primaryLocale),
          optionalContentTypes.length
            ? notInArray(pagePublications.kind, optionalContentTypes)
            : undefined
        )
      ),
    db
      .select({ pageGroupId: pagePublications.pageGroupId })
      .from(pagePublications)
      .where(
        and(
          eq(pagePublications.locale, code),
          optionalContentTypes.length
            ? notInArray(pagePublications.kind, optionalContentTypes)
            : undefined
        )
      ),
    runtime.localeReadiness(code, configuration.primaryLocale)
  ]);
  const missingMessageKeys = messagesRow
    ? missingLocaleMessageKeys(
        fromJsonColumn<Partial<LocaleMessages>>(messagesRow.payload),
        requiredLocaleMessageKeys()
      )
    : missingLocaleMessageKeys(undefined, requiredLocaleMessageKeys());
  const missing: LocaleActivationReadiness['missing'] = [];
  if (!settingsRow) missing.push('siteSettings');
  if (!messagesRow || missingMessageKeys.length) missing.push('messages');
  if (!primaryNavigation) missing.push('navigation');
  missing.push(
    ...moduleReadiness
      .filter((contribution) => contribution.blocking)
      .flatMap((contribution) => contribution.missing ?? [])
  );

  const targetPageGroups = new Set(targetPages.map((item) => item.pageGroupId));
  const missingPageGroupIds = [
    ...new Set(sourcePages.map((item) => item.pageGroupId))
  ].filter((id) => !targetPageGroups.has(id));
  const warnings = [
    ...(missingPageGroupIds.length
      ? [
          `${missingPageGroupIds.length} recommended page translation${missingPageGroupIds.length === 1 ? ' is' : 's are'} not published yet.`
        ]
      : []),
    ...moduleReadiness.flatMap((contribution) => contribution.warnings ?? [])
  ];
  return {
    ready: missing.length === 0,
    missing: [...new Set(missing)],
    missingMessageKeys,
    warnings,
    coverage: {
      recommendedPages: {
        available: sourcePages.length - missingPageGroupIds.length,
        expected: sourcePages.length,
        missingPageGroupIds
      },
      ...Object.fromEntries(
        moduleReadiness.map((contribution) => [
          contribution.coverageKey,
          contribution.coverage
        ])
      )
    }
  };
}

export async function localeHasContent(code: LocaleCode) {
  if (!db) {
    return getFallbackSiteLocales().some((locale) => locale.code === code);
  }
  const checks = await Promise.all([
    db
      .select({ id: pages.id })
      .from(pages)
      .where(eq(pages.locale, code))
      .limit(1),
    db
      .select({ id: pageGroups.id })
      .from(pageGroups)
      .where(eq(pageGroups.defaultLocale, code))
      .limit(1),
    db
      .select({ id: siteSettings.id })
      .from(siteSettings)
      .where(eq(siteSettings.locale, code))
      .limit(1),
    db
      .select({ id: navigationItems.id })
      .from(navigationItems)
      .where(eq(navigationItems.locale, code))
      .limit(1),
    db
      .select({ id: mediaAssetLocalizations.id })
      .from(mediaAssetLocalizations)
      .where(eq(mediaAssetLocalizations.locale, code))
      .limit(1)
  ]);
  return (
    checks.some((rows) => rows.length > 0) ||
    (await getServerApplicationRuntime().localeHasContent(code))
  );
}
