import { redirect, type Cookies } from '@sveltejs/kit';
import type { ApplicationRuntime } from '@carlinacms/core/application-runtime';
import { getConfiguredSiteDefinition } from '@carlinacms/core/application-context';
import {
  createAdminNavigation,
  defaultAdminCapabilities,
  type AdminCapability
} from '@carlinacms/sveltekit/admin/profile';
import {
  adminSidebarStorageKey,
  resolveAdminThemePresentation
} from '@carlinacms/sveltekit/admin/theme';
import type { ResolvedTheme } from '@carlinacms/core/theme';
import { PASSWORD_CHANGE_PATH } from '@carlinacms/sveltekit/auth/user-provisioning';
import { getAllPages } from '@carlinacms/sveltekit/server/content/repository';
import {
  getSiteConfiguration,
  getSiteLocales
} from '@carlinacms/sveltekit/server/locale';
import {
  defaultInterfaceLanguage,
  isInterfaceLanguage
} from '@carlinacms/sveltekit/i18n/interface-languages';
import { resolveInterfaceLanguage } from '@carlinacms/sveltekit/server/interface-language';
import { getMaintenanceStatus } from '@carlinacms/sveltekit/server/maintenance-service';
import { requireEditor } from '@carlinacms/sveltekit/server/permissions';
import {
  readBrandProfile,
  readSiteSeoSettings,
  readThemeSettings
} from '@carlinacms/sveltekit/server/presentation-service';
import { listRedirects } from '@carlinacms/sveltekit/server/redirect-service';
import { getSiteBaselineStatus } from '@carlinacms/sveltekit/server/site-baseline';
import { collectionAdminNavigation } from './collections';

const publicAuthenticationPaths = new Set([
  '/admin/login',
  '/admin/two-factor',
  '/admin/forgot-password',
  '/admin/reset-password'
]);

export interface AdminProfileOptions {
  readonly runtime: ApplicationRuntime;
  readonly editorName?: string;
  readonly capabilities?: readonly AdminCapability[];
}

async function resolveAdminBrand(
  site: ReturnType<typeof getConfiguredSiteDefinition>,
  editorName: string | undefined
) {
  const brandResult = await readBrandProfile(site.localization.primaryLocale);
  const resolvedBrand = brandResult.ok
    ? (brandResult.data.resolved as {
        organization?: { name?: string };
        media?: Record<
          string,
          {
            path: string;
            width?: number;
            height?: number;
          }
        >;
      })
    : undefined;
  const adminLogo =
    resolvedBrand?.media?.['admin-logo'] ??
    resolvedBrand?.media?.['public-logo'];
  return {
    name: resolvedBrand?.organization?.name ?? site.name,
    editorName,
    logo: {
      path: adminLogo?.path ?? site.organization.logo.path,
      width: adminLogo?.width ?? site.organization.logo.width,
      height: adminLogo?.height ?? site.organization.logo.height
    },
    storageKey: adminSidebarStorageKey(site.id)
  };
}

async function resolveAdminTheme(
  site: ReturnType<typeof getConfiguredSiteDefinition>
) {
  const themeResult = await readThemeSettings();
  const resolved = themeResult.ok
    ? (themeResult.data.resolved as ResolvedTheme | undefined)
    : undefined;
  return resolved
    ? resolveAdminThemePresentation(resolved, site.id)
    : undefined;
}

async function resolveAdminPresentation(
  site: ReturnType<typeof getConfiguredSiteDefinition>,
  editorName: string | undefined
) {
  const [adminBrand, adminTheme] = await Promise.all([
    resolveAdminBrand(site, editorName),
    resolveAdminTheme(site)
  ]);
  return { adminBrand, adminTheme };
}

export async function loadAdminProfileLayout(
  event: {
    locals: App.Locals;
    url: URL;
    cookies?: Cookies;
    request?: Request;
  },
  options: AdminProfileOptions
) {
  const site = getConfiguredSiteDefinition();
  // Only an installation's own name; screens otherwise say "{site} editor"
  // in the interface language.
  const editorName = options.editorName;
  const interfaceLanguage = isInterfaceLanguage(event.locals.interfaceLanguage)
    ? event.locals.interfaceLanguage
    : event.cookies && event.request
      ? resolveInterfaceLanguage({
          cookies: event.cookies,
          request: event.request
        })
      : defaultInterfaceLanguage;
  if (publicAuthenticationPaths.has(event.url.pathname)) {
    const presentation = await resolveAdminPresentation(site, editorName);
    return {
      user: event.locals.user,
      session: event.locals.session,
      editorName,
      siteName: site.name,
      interfaceLanguage,
      ...presentation,
      authenticationPage: true
    };
  }
  const access = requireEditor(event.locals);
  if (event.url.pathname === PASSWORD_CHANGE_PATH) {
    if (!event.locals.passwordChangeRequired) redirect(303, '/admin');
    const presentation = await resolveAdminPresentation(site, editorName);
    return {
      user: access.user,
      session: access.session,
      isAdmin: access.isAdmin,
      canPublish: access.canPublish,
      passwordChangeRequired: true,
      editorName,
      siteName: site.name,
      interfaceLanguage,
      ...presentation,
      authenticationPage: true
    };
  }
  const [moduleNavigation, presentation] = await Promise.all([
    options.runtime.adminNavigation(),
    resolveAdminPresentation(site, editorName)
  ]);
  return {
    user: access.user,
    session: access.session,
    isAdmin: access.isAdmin,
    canPublish: access.canPublish,
    navigation: createAdminNavigation(
      options.capabilities ?? defaultAdminCapabilities
    ),
    moduleNavigation: [...collectionAdminNavigation(), ...moduleNavigation],
    editorName,
    siteName: site.name,
    interfaceLanguage,
    ...presentation,
    passwordChangeRequired: false,
    authenticationPage: false
  };
}

export async function loadAdminDashboard() {
  const baseline = await getSiteBaselineStatus();
  if (baseline && !baseline.ready) {
    // Configuration and language reads fail or fall back without these rows,
    // so show an empty workspace whose status says how to set the site up.
    const maintenance = await getMaintenanceStatus({ includeReadiness: false });
    return {
      siteName: getConfiguredSiteDefinition().name,
      pages: [],
      primaryLocale: baseline.primaryLocale,
      locales: [],
      presentation: {
        redirects: { total: 0, active: 0 },
        robotsPath: '/robots.txt',
        sitemapPath: '/sitemap.xml'
      },
      maintenance: maintenance.ok
        ? maintenance.data
        : {
            status: 'unavailable',
            issues: [maintenance.message],
            database: { configured: true, reachable: true }
          }
    };
  }
  const [
    pages,
    configuration,
    locales,
    maintenance,
    brand,
    theme,
    seo,
    redirects
  ] = await Promise.all([
    getAllPages(undefined, true),
    getSiteConfiguration(),
    getSiteLocales({ includeDrafts: true }),
    getMaintenanceStatus({ includeReadiness: false }),
    readBrandProfile(),
    readThemeSettings(),
    readSiteSeoSettings(),
    listRedirects()
  ]);
  return {
    siteName: getConfiguredSiteDefinition().name,
    pages,
    primaryLocale: configuration.primaryLocale,
    locales,
    presentation: {
      brand: brand.ok ? brand.data : undefined,
      theme: theme.ok ? theme.data : undefined,
      seo: seo.ok ? seo.data : undefined,
      redirects: redirects.ok
        ? {
            total: redirects.data.length,
            active: redirects.data.filter((item) => item.active).length
          }
        : { total: 0, active: 0 },
      robotsPath: '/robots.txt',
      sitemapPath: '/sitemap.xml'
    },
    maintenance: maintenance.ok
      ? maintenance.data
      : {
          status: 'unavailable',
          issues: [maintenance.message],
          database: { configured: false, reachable: false }
        }
  };
}
