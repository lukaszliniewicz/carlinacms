import { error, redirect } from '@sveltejs/kit';
import type { NavItem } from '@carlinacms/core/content-types';
import { resolveEditMode } from '@carlinacms/sveltekit/server/edit-mode';
import { getSiteLocales } from '@carlinacms/sveltekit/server/locale';
import { projectAnonymousPublicData } from '@carlinacms/sveltekit/server/public-data';
import {
  buildDocumentationNavigation,
  searchDocumentationRecords
} from '../navigation';
import {
  DEFAULT_DOCUMENTATION_SLUG,
  documentationIndexPath,
  documentationPagePath,
  isDocumentationModulePath,
  normalizeDocumentationSegments
} from '../paths';
import { withDocumentationLocaleMessages } from '../messages';
import { buildDocumentationIndexSeoPage } from '../seo';
import type { DocumentationIndexData } from '../types';
import { getDocumentationConfiguration } from './configuration';
import { getDocumentationRecords } from './repository';
import { buildDocumentationPageData } from './service';

type LayoutData = Record<string, any> & {
  locale: string;
  messages: Record<string, string | undefined>;
  navigation: NavItem[];
  settings: Record<string, unknown>;
};

export async function decorateDocumentationPublicLayout<T extends LayoutData>(
  layout: T
): Promise<T> {
  const configuration = await getDocumentationConfiguration();
  const messages = withDocumentationLocaleMessages(
    layout.messages,
    layout.locale
  );
  const configuredHref = documentationIndexPath(
    layout.locale,
    configuration.slug
  );
  const defaultHref = documentationIndexPath(
    layout.locale,
    DEFAULT_DOCUMENTATION_SLUG
  );
  const navigation = configuration.enabled
    ? layout.navigation.map((item) => {
        if (
          item.external ||
          !isDocumentationModulePath(
            item.href,
            layout.locale,
            configuration.slug
          )
        )
          return item;
        const suffix =
          item.href === defaultHref || item.href.startsWith(`${defaultHref}/`)
            ? item.href.slice(defaultHref.length)
            : item.href.slice(configuredHref.length);
        return {
          ...item,
          moduleId: 'documentation',
          href: `${configuredHref}${suffix}`
        };
      })
    : layout.navigation.filter(
        (item) =>
          item.external ||
          !isDocumentationModulePath(
            item.href,
            layout.locale,
            configuration.slug
          )
      );
  const visibleNavigation =
    !configuration.enabled ||
    navigation.some((item) => item.href === configuredHref)
      ? navigation
      : [
          ...navigation,
          {
            id: `builtin-documentation-${layout.locale}`,
            moduleId: 'documentation',
            locale: layout.locale,
            area: 'primary',
            label: messages.documentation,
            href: configuredHref,
            order: Number.MAX_SAFE_INTEGER
          }
        ];
  return {
    ...layout,
    messages,
    navigation: visibleNavigation,
    modules: {
      ...(layout.modules ?? {}),
      documentation: {
        enabled: configuration.enabled,
        slug: configuration.slug
      }
    }
  };
}

export async function buildDocumentationIndexData(options: {
  locale: string;
  layout: LayoutData;
  query?: string;
  includeDrafts?: boolean;
  /** The signed-in editor's interface language, for the edit view's chrome. */
  interfaceLanguage?: string;
}): Promise<DocumentationIndexData | undefined> {
  const [locales, configuration, records] = await Promise.all([
    getSiteLocales({ includeDrafts: options.includeDrafts }),
    getDocumentationConfiguration(),
    getDocumentationRecords({
      locale: options.locale,
      includeDrafts: options.includeDrafts === true
    })
  ]);
  if (
    !locales.some((locale) => locale.code === options.locale) ||
    !configuration.enabled
  )
    return undefined;
  const messages = withDocumentationLocaleMessages(
    options.layout.messages,
    options.locale
  );
  const navigation = buildDocumentationNavigation(records, configuration.slug);
  const latestUpdate = records
    .map((record) => record.page.updatedAt)
    .sort()
    .at(-1);
  const seoVariants = locales.map((locale) =>
    buildDocumentationIndexSeoPage({
      locale: locale.code,
      slug: configuration.slug,
      messages:
        locale.code === options.locale
          ? messages
          : withDocumentationLocaleMessages({}, locale.code),
      updatedAt: latestUpdate
    })
  );
  return {
    kind: 'documentation-index' as const,
    locale: options.locale,
    configuration,
    messages,
    tree: navigation.tree,
    searchQuery: options.query?.trim() ?? '',
    searchResults: options.query?.trim()
      ? searchDocumentationRecords(records, options.query, configuration.slug)
      : [],
    seoPage: seoVariants.find((page) => page.locale === options.locale)!,
    seoVariants,
    editMode: options.includeDrafts === true,
    // Callers pass the language only for a signed-in user (see the loaders
    // below); anonymous pages are cached and never carry it.
    ...(options.interfaceLanguage
      ? { interfaceLanguage: options.interfaceLanguage }
      : {})
  };
}

export async function loadDocumentationIndexRoute(options: {
  locale: string;
  section: string;
  legacyDefaultSection?: boolean;
  url: URL;
  layout: LayoutData;
  user: { role?: string | null } | null | undefined;
  cookies: Parameters<typeof resolveEditMode>[2];
  /** The signed-in editor's interface language (`event.locals.interfaceLanguage`). */
  interfaceLanguage?: string;
}) {
  const configuration = await getDocumentationConfiguration();
  if (!configuration.enabled) error(404, 'Documentation is not available.');
  if (
    options.legacyDefaultSection &&
    configuration.slug !== DEFAULT_DOCUMENTATION_SLUG
  ) {
    redirect(
      308,
      `${documentationIndexPath(
        options.locale,
        configuration.slug
      )}${options.url.search}`
    );
  }
  if (options.section !== configuration.slug) {
    error(404, 'Page not found.');
  }
  const editMode = resolveEditMode(options.user, options.url, options.cookies);
  const data = await buildDocumentationIndexData({
    locale: options.locale,
    layout: options.layout,
    query: options.url.searchParams.get('q') ?? '',
    includeDrafts: editMode,
    // Editor-only: anonymous loads carry no interface language.
    ...(options.user && options.interfaceLanguage
      ? { interfaceLanguage: options.interfaceLanguage }
      : {})
  });
  if (!data) error(404, 'Documentation is not available.');
  return options.user ? data : projectAnonymousPublicData(data);
}

export async function loadDocumentationPageRoute<
  TLayout extends LayoutData
>(options: {
  locale: string;
  section: string;
  documentationPath: string | readonly string[];
  legacyDefaultSection?: boolean;
  url: URL;
  layout: TLayout;
  user: { role?: string | null } | null | undefined;
  cookies: Parameters<typeof resolveEditMode>[2];
  /** The signed-in editor's interface language (`event.locals.interfaceLanguage`). */
  interfaceLanguage?: string;
}) {
  const segments = normalizeDocumentationSegments(options.documentationPath);
  if (!segments.length) error(404, 'Documentation page not found.');
  const configuration = await getDocumentationConfiguration();
  if (!configuration.enabled) {
    error(404, 'Documentation page not found.');
  }
  if (
    options.legacyDefaultSection &&
    configuration.slug !== DEFAULT_DOCUMENTATION_SLUG
  ) {
    redirect(
      308,
      `${documentationPagePath(
        options.locale,
        segments,
        configuration.slug
      )}${options.url.search}`
    );
  }
  if (options.section !== configuration.slug) {
    error(404, 'Documentation page not found.');
  }
  const editMode = resolveEditMode(options.user, options.url, options.cookies);
  const records = await getDocumentationRecords({
    includeDrafts: editMode
  });
  const localeRecords = records.filter(
    (record) => record.page.locale === options.locale
  );
  const navigation = buildDocumentationNavigation(
    localeRecords,
    configuration.slug
  );
  const expectedHref = documentationPagePath(
    options.locale,
    segments,
    configuration.slug
  );
  const node = navigation.flat.find(
    (candidate) => candidate.href === expectedHref
  );
  if (!node || !navigation.routablePageGroupIds.includes(node.pageGroupId)) {
    error(404, 'Documentation page not found.');
  }
  const target = localeRecords.find(
    (record) => record.page.pageGroupId === node.pageGroupId
  );
  if (!target) error(404, 'Documentation page not found.');
  const data = await buildDocumentationPageData(target, records, configuration);
  if (!data) error(404, 'Documentation page not found.');
  const response = {
    kind: 'documentation-page' as const,
    ...data,
    messages: withDocumentationLocaleMessages(
      options.layout.messages,
      options.locale
    ),
    editMode,
    isAdmin: String(options.user?.role ?? '')
      .split(',')
      .includes('admin'),
    // Editor-only: anonymous loads carry no interface language.
    ...(options.user && options.interfaceLanguage
      ? { interfaceLanguage: options.interfaceLanguage }
      : {})
  };
  return options.user ? response : projectAnonymousPublicData(response);
}
