import {
  validateBrandProfileDefinition,
  type BrandProfileDefinition
} from './brand';
import { validateSiteSeoDefinition, type SiteSeoDefinition } from './site-seo';
import { validateThemeDefinition, type ThemeDefinition } from './theme';

export interface SiteOrganizationDefinition {
  readonly name: string;
  readonly countryCode: string;
  readonly logo: {
    readonly path: string;
    readonly width: number;
    readonly height: number;
  };
  readonly contactType: string;
}

export interface SiteLocaleDefinition {
  readonly code: string;
  readonly englishName: string;
  readonly nativeName: string;
  readonly direction: 'ltr' | 'rtl';
  readonly ogLocale: string;
  readonly status: 'active' | 'draft';
  readonly sortOrder: number;
}

export interface SiteLocalizationDefinition {
  readonly primaryLocale: string;
  readonly fallbackLocale: string;
  readonly locales: readonly SiteLocaleDefinition[];
}

export interface SiteAgentDefinition {
  readonly serverName: string;
  readonly apiName: string;
  readonly toolPrefix: string;
  readonly resourceScheme: string;
  readonly appPasswordHeader: string;
}

export interface SiteAuthDefinition {
  readonly cookiePrefix: string;
  readonly editModeCookie: string;
}

export interface SiteMailDefinition {
  readonly defaultFrom: string;
}

export interface SiteNavigationAreaDefinition {
  /**
   * Stable persisted identifier. Changing it requires migrating existing
   * navigation items.
   */
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  readonly maxItems?: number;
  readonly allowExternal?: boolean;
}

export interface SiteNavigationDefinition {
  /**
   * Public menu locations rendered by this implementation. CarlinaCMS owns
   * their content lifecycle; the implementation owns where and how they are
   * displayed.
   */
  readonly areas: readonly SiteNavigationAreaDefinition[];
}

export interface SiteDefinition {
  readonly id: string;
  readonly name: string;
  readonly organization: SiteOrganizationDefinition;
  readonly localization: SiteLocalizationDefinition;
  readonly navigation?: SiteNavigationDefinition;
  /**
   * Code-owned editability policy and immutable brand fallbacks. Persisted
   * values may change only the roles and organization fields declared here.
   */
  readonly brand?: BrandProfileDefinition;
  /**
   * Code-owned presentation vocabulary. Persisted values contain only
   * validated token values, never CSS fragments or remote font URLs.
   */
  readonly theme?: ThemeDefinition;
  /**
   * Code-owned policy for global SEO defaults. Per-page SEO remains part of
   * each page's editorial lifecycle.
   */
  readonly seo?: SiteSeoDefinition;
  readonly agent: SiteAgentDefinition;
  readonly auth: SiteAuthDefinition;
  readonly mail: SiteMailDefinition;
}

const defaultNavigationAreas: readonly SiteNavigationAreaDefinition[] =
  Object.freeze([
    Object.freeze({
      id: 'primary',
      label: 'Main menu',
      description: 'The main menu of the website.'
    }),
    Object.freeze({
      id: 'footer',
      label: 'Footer menu',
      description: 'Links displayed in the website footer.'
    })
  ]);

export function siteNavigationAreas(
  site: SiteDefinition
): readonly SiteNavigationAreaDefinition[] {
  const areas = site.navigation?.areas ?? defaultNavigationAreas;
  if (!areas.length) {
    throw new Error('A site must declare at least one navigation area.');
  }
  const ids = new Set<string>();
  for (const area of areas) {
    if (!/^[a-z][a-z0-9-]{0,19}$/.test(area.id)) {
      throw new Error(
        `Navigation area "${area.id}" must be a lowercase identifier of at most 20 characters.`
      );
    }
    if (!area.label.trim()) {
      throw new Error(`Navigation area "${area.id}" needs a label.`);
    }
    if (ids.has(area.id)) {
      throw new Error(
        `Navigation area "${area.id}" is declared more than once.`
      );
    }
    if (
      area.maxItems !== undefined &&
      (!Number.isInteger(area.maxItems) ||
        area.maxItems < 1 ||
        area.maxItems > 100)
    ) {
      throw new Error(
        `Navigation area "${area.id}" maxItems must be an integer from 1 to 100.`
      );
    }
    ids.add(area.id);
  }
  return areas;
}

export function siteNavigationArea(
  site: SiteDefinition,
  id: string
): SiteNavigationAreaDefinition | undefined {
  return siteNavigationAreas(site).find((area) => area.id === id);
}

export function validateSiteDefinition(site: SiteDefinition): void {
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(site.id)) {
    throw new Error(
      'Site ID must be a lowercase identifier of at most 40 characters.'
    );
  }
  if (!site.name.trim() || !site.organization.name.trim()) {
    throw new Error('Site and organization names are required.');
  }
  if (!/^[A-Z]{2}$/.test(site.organization.countryCode)) {
    throw new Error('Organization countryCode must be ISO 3166-1 alpha-2.');
  }
  const localeCodes = new Set<string>();
  for (const locale of site.localization.locales) {
    if (
      !/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(locale.code) ||
      localeCodes.has(locale.code)
    ) {
      throw new Error(
        `Locale "${locale.code}" must be a unique BCP 47 identifier.`
      );
    }
    localeCodes.add(locale.code);
  }
  if (
    !localeCodes.has(site.localization.primaryLocale) ||
    !localeCodes.has(site.localization.fallbackLocale)
  ) {
    throw new Error(
      'Primary and fallback locales must be declared by the site.'
    );
  }
  siteNavigationAreas(site);
  if (site.brand) validateBrandProfileDefinition(site.brand);
  if (site.theme) validateThemeDefinition(site.theme, site.id);
  if (site.seo) validateSiteSeoDefinition(site.seo);
}

export function agentToolName(agent: SiteAgentDefinition, operation: string) {
  return `${agent.toolPrefix}_${operation}`;
}

export function agentResourceName(
  agent: SiteAgentDefinition,
  resource: string
) {
  return `${agent.toolPrefix}-${resource}`;
}

export function agentResourceUri(agent: SiteAgentDefinition, path: string) {
  return `${agent.resourceScheme}://${path.replace(/^\/+/, '')}`;
}
