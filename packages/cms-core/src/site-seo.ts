import type { SiteDefinition } from './site-definition';

export interface SiteSeoDefinition {
  readonly schemaVersion: 1;
  readonly indexingEditable: boolean;
  readonly siteNameEditable: boolean;
  readonly titleTemplateEditable: boolean;
  readonly defaultDescriptionEditable: boolean;
  readonly socialDefaultsEditable: boolean;
}

export interface SiteSeoLocalization {
  readonly siteName: string;
  readonly titleTemplate: string;
  readonly defaultDescription: string;
  readonly defaultSocialTitle: string;
  readonly defaultSocialDescription: string;
}

export interface SiteSeoPayload {
  readonly schemaVersion: 1;
  readonly indexingEnabled: boolean;
  readonly localizations: Readonly<Record<string, SiteSeoLocalization>>;
}

export interface SiteSeoValidationIssue {
  readonly severity: 'error' | 'warning';
  readonly path: string;
  readonly code: string;
  readonly message: string;
  /** Values for the translated message's `{name}` placeholders. */
  readonly params?: Readonly<Record<string, string | number>>;
}

export const defaultSiteSeoDefinition: SiteSeoDefinition = Object.freeze({
  schemaVersion: 1,
  indexingEditable: true,
  siteNameEditable: true,
  titleTemplateEditable: true,
  defaultDescriptionEditable: true,
  socialDefaultsEditable: true
});

export function validateSiteSeoDefinition(definition: SiteSeoDefinition) {
  if (definition.schemaVersion !== 1) {
    throw new Error('Site SEO definitions must use schema version 1.');
  }
  for (const [name, value] of Object.entries(definition)) {
    if (name !== 'schemaVersion' && typeof value !== 'boolean') {
      throw new Error(`Site SEO policy "${name}" must be boolean.`);
    }
  }
}

export function siteSeoDefinition(site: SiteDefinition): SiteSeoDefinition {
  return site.seo ?? defaultSiteSeoDefinition;
}

export function fallbackSiteSeo(site: SiteDefinition): SiteSeoPayload {
  return {
    schemaVersion: 1,
    indexingEnabled: true,
    localizations: Object.fromEntries(
      site.localization.locales.map((locale) => [
        locale.code,
        {
          siteName: site.name,
          titleTemplate: '{title}',
          defaultDescription: '',
          defaultSocialTitle: site.name,
          defaultSocialDescription: ''
        }
      ])
    )
  };
}

export function normalizeSiteSeoPayload(
  site: SiteDefinition,
  input?: SiteSeoPayload
): SiteSeoPayload {
  const fallback = fallbackSiteSeo(site);
  const candidate =
    input && typeof input === 'object'
      ? (input as Partial<SiteSeoPayload>)
      : undefined;
  const localizations =
    candidate?.localizations && typeof candidate.localizations === 'object'
      ? candidate.localizations
      : {};
  return {
    schemaVersion: 1,
    indexingEnabled:
      typeof candidate?.indexingEnabled === 'boolean'
        ? candidate.indexingEnabled
        : fallback.indexingEnabled,
    localizations: Object.fromEntries(
      site.localization.locales.map((locale) => {
        const current = localizations[locale.code];
        const base = fallback.localizations[locale.code];
        const value = (field: keyof SiteSeoLocalization) =>
          typeof current?.[field] === 'string' ? current[field] : base[field];
        return [
          locale.code,
          {
            siteName: value('siteName'),
            titleTemplate: value('titleTemplate'),
            defaultDescription: value('defaultDescription'),
            defaultSocialTitle: value('defaultSocialTitle'),
            defaultSocialDescription: value('defaultSocialDescription')
          }
        ];
      })
    )
  };
}

const plainText = (value: unknown, maximum: number) =>
  typeof value === 'string' && value.length <= maximum && !/[<>]/.test(value);

export function validateSiteSeoPayload(
  definition: SiteSeoDefinition,
  site: SiteDefinition,
  input: SiteSeoPayload
) {
  const issues: SiteSeoValidationIssue[] = [];
  const candidate =
    input && typeof input === 'object'
      ? (input as Partial<SiteSeoPayload>)
      : undefined;
  const localizations =
    candidate?.localizations && typeof candidate.localizations === 'object'
      ? candidate.localizations
      : {};
  if (candidate?.schemaVersion !== definition.schemaVersion) {
    issues.push({
      severity: 'error',
      path: 'schemaVersion',
      code: 'unsupported_schema',
      message: `Site SEO must use schema version ${definition.schemaVersion}.`
    });
  }
  if (typeof candidate?.indexingEnabled !== 'boolean') {
    issues.push({
      severity: 'error',
      path: 'indexingEnabled',
      code: 'invalid_indexing_state',
      message: 'Indexing state must be enabled or disabled.'
    });
  }
  const configuredLocales = new Set(
    site.localization.locales.map((locale) => locale.code)
  );
  for (const locale of configuredLocales) {
    const value = localizations[locale];
    if (!value) {
      issues.push({
        severity: 'error',
        path: `localizations.${locale}`,
        code: 'missing_localization',
        message: `SEO defaults are required for ${locale}.`,
        params: { language: locale }
      });
      continue;
    }
    if (!plainText(value.siteName, 120) || !value.siteName.trim()) {
      issues.push({
        severity: 'error',
        path: `localizations.${locale}.siteName`,
        code: 'invalid_site_name',
        message: 'Site name must be plain text of at most 120 characters.'
      });
    }
    if (
      !plainText(value.titleTemplate, 180) ||
      !value.titleTemplate.includes('{title}') ||
      /\{(?!title\}|site\})[^}]+\}/.test(value.titleTemplate)
    ) {
      issues.push({
        severity: 'error',
        path: `localizations.${locale}.titleTemplate`,
        code: 'invalid_title_template',
        message:
          'Title template must be plain text, contain {title}, and may also use {site}.'
      });
    }
    for (const [field, maximum] of [
      ['defaultDescription', 500],
      ['defaultSocialTitle', 255],
      ['defaultSocialDescription', 500]
    ] as const) {
      if (!plainText(value[field], maximum)) {
        issues.push({
          severity: 'error',
          path: `localizations.${locale}.${field}`,
          code: 'invalid_plain_text',
          message: `${field} must be plain text of at most ${maximum} characters.`,
          params: { label: field, maximum }
        });
      }
    }
    if (!value.defaultDescription.trim()) {
      issues.push({
        severity: 'warning',
        path: `localizations.${locale}.defaultDescription`,
        code: 'missing_default_description',
        message:
          'Pages without their own description will fall back to their introduction.'
      });
    }
  }
  for (const locale of Object.keys(localizations)) {
    if (!configuredLocales.has(locale)) {
      issues.push({
        severity: 'error',
        path: `localizations.${locale}`,
        code: 'unknown_locale',
        message: 'SEO settings may use only configured locales.'
      });
    }
  }
  return {
    valid: !issues.some((issue) => issue.severity === 'error'),
    issues
  };
}

export function applySiteTitleTemplate(
  template: string,
  title: string,
  siteName: string
) {
  return template.replaceAll('{title}', title).replaceAll('{site}', siteName);
}
