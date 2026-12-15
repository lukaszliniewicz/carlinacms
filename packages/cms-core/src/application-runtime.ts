import type { CorePageContent, NavItem } from './content-types';

export interface PublicLayoutState {
  locale: string;
  messages: Record<string, string | undefined>;
  navigation: NavItem[];
  settings: Record<string, unknown>;
  modules?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface PublicIndexRouteContext {
  locale: string;
  slug: string;
  url: URL;
  layout: PublicLayoutState;
  user: { role?: string | null } | null | undefined;
  editMode: boolean;
  /** The signed-in editor's interface language, for the edit view's chrome. */
  interfaceLanguage?: string;
}

export interface PublicPageModuleContext {
  page: CorePageContent<string>;
  layout?: PublicLayoutState;
  editMode: boolean;
  primaryLocale?: string;
}

export interface AdminNavigationContribution {
  id: string;
  moduleId: string;
  /** The English label, also the fallback. */
  label: string;
  /** The label in other interface languages, by code, for example `pl`. */
  labels?: Readonly<Record<string, string>>;
  href: string;
  icon?: string;
  role: 'editor' | 'publisher' | 'admin';
}

export interface SitemapEntry {
  location: string;
  lastModified?: string;
  alternates?: Array<{ locale: string; location: string }>;
}

export interface ModuleHealthContribution {
  id: string;
  status: 'ok' | 'warning' | 'error';
  summary: string;
  details?: Record<string, unknown>;
}

export interface ModuleMediaUsage {
  moduleId: string;
  providerId: string;
  ownerType: string;
  ownerId: string;
  field: string;
}

export interface ModuleLocaleReadinessContribution {
  moduleId: string;
  coverageKey: string;
  coverage: unknown;
  blocking?: boolean;
  missing?: string[];
  warnings?: string[];
}

export interface ApplicationModuleRuntime {
  readonly moduleId: string;
  decoratePublicLayout?(state: PublicLayoutState): Promise<PublicLayoutState>;
  resolvePublicIndex?(
    context: PublicIndexRouteContext
  ): Promise<unknown | undefined>;
  decoratePage?(
    page: CorePageContent<string>
  ): Promise<CorePageContent<string>>;
  resolvePageData?(
    context: PublicPageModuleContext
  ): Promise<unknown | undefined>;
  adminNavigation?(): Promise<readonly AdminNavigationContribution[]>;
  sitemapEntries?(): Promise<readonly SitemapEntry[]>;
  publicPaths?(): Promise<readonly string[]>;
  health?(): Promise<readonly ModuleHealthContribution[]>;
  mediaUsages?(mediaId: string): Promise<readonly ModuleMediaUsage[]>;
  localeReadiness?(
    locale: string,
    primaryLocale: string
  ): Promise<ModuleLocaleReadinessContribution | undefined>;
  localeHasContent?(locale: string): Promise<boolean>;
  listPublicRecords?(
    locale: string,
    options: { includeDrafts: boolean }
  ): Promise<readonly unknown[]>;
}

export interface ApplicationRuntime {
  readonly modules: readonly ApplicationModuleRuntime[];
  decoratePublicLayout<T extends PublicLayoutState>(state: T): Promise<T>;
  resolvePublicIndex(
    context: PublicIndexRouteContext
  ): Promise<unknown | undefined>;
  decoratePage<T extends CorePageContent<string>>(page: T): Promise<T>;
  decoratePages<T extends CorePageContent<string>>(
    pages: readonly T[]
  ): Promise<T[]>;
  resolvePageModules(
    context: PublicPageModuleContext
  ): Promise<Record<string, unknown>>;
  adminNavigation(): Promise<AdminNavigationContribution[]>;
  sitemapEntries(): Promise<SitemapEntry[]>;
  publicPaths(): Promise<string[]>;
  health(): Promise<ModuleHealthContribution[]>;
  mediaUsages(mediaId: string): Promise<ModuleMediaUsage[]>;
  localeReadiness(
    locale: string,
    primaryLocale: string
  ): Promise<ModuleLocaleReadinessContribution[]>;
  localeHasContent(locale: string): Promise<boolean>;
  listModuleRecords(
    moduleId: string,
    locale: string,
    options?: { includeDrafts?: boolean }
  ): Promise<readonly unknown[]>;
}

export function createApplicationRuntime(
  selectedModules: readonly ApplicationModuleRuntime[]
): ApplicationRuntime {
  const modules = Object.freeze([...selectedModules]);
  return Object.freeze({
    modules,
    async decoratePublicLayout<T extends PublicLayoutState>(
      initial: T
    ): Promise<T> {
      let state: PublicLayoutState = initial;
      for (const module of modules) {
        if (module.decoratePublicLayout)
          state = await module.decoratePublicLayout(state);
      }
      return state as T;
    },
    async resolvePublicIndex(context: PublicIndexRouteContext) {
      for (const module of modules) {
        const resolved = await module.resolvePublicIndex?.(context);
        if (resolved !== undefined) return resolved;
      }
      return undefined;
    },
    async decoratePage<T extends CorePageContent<string>>(page: T): Promise<T> {
      let decorated: CorePageContent<string> = page;
      for (const module of modules) {
        if (module.decoratePage)
          decorated = await module.decoratePage(decorated);
      }
      return decorated as T;
    },
    async decoratePages<T extends CorePageContent<string>>(
      pages: readonly T[]
    ): Promise<T[]> {
      return Promise.all(
        pages.map(async (page) => {
          let decorated: CorePageContent<string> = page;
          for (const module of modules) {
            if (module.decoratePage)
              decorated = await module.decoratePage(decorated);
          }
          return decorated as T;
        })
      );
    },
    async resolvePageModules(context: PublicPageModuleContext) {
      const resolved = await Promise.all(
        modules.map(async (module) => ({
          moduleId: module.moduleId,
          data: await module.resolvePageData?.(context)
        }))
      );
      return Object.fromEntries(
        resolved
          .filter((entry) => entry.data !== undefined)
          .map((entry) => [entry.moduleId, entry.data])
      );
    },
    async adminNavigation() {
      return (
        await Promise.all(
          modules.map(
            (module) => module.adminNavigation?.() ?? Promise.resolve([])
          )
        )
      ).flat();
    },
    async sitemapEntries() {
      return (
        await Promise.all(
          modules.map(
            (module) => module.sitemapEntries?.() ?? Promise.resolve([])
          )
        )
      ).flat();
    },
    async publicPaths() {
      return (
        await Promise.all(
          modules.map((module) => module.publicPaths?.() ?? Promise.resolve([]))
        )
      ).flat();
    },
    async health() {
      return (
        await Promise.all(
          modules.map((module) => module.health?.() ?? Promise.resolve([]))
        )
      ).flat();
    },
    async mediaUsages(mediaId: string) {
      return (
        await Promise.all(
          modules.map(
            (module) => module.mediaUsages?.(mediaId) ?? Promise.resolve([])
          )
        )
      ).flat();
    },
    async localeReadiness(locale: string, primaryLocale: string) {
      const contributions = await Promise.all(
        modules.map(
          (module) =>
            module.localeReadiness?.(locale, primaryLocale) ??
            Promise.resolve(undefined)
        )
      );
      return contributions.filter(
        (contribution): contribution is ModuleLocaleReadinessContribution =>
          contribution !== undefined
      );
    },
    async localeHasContent(locale: string) {
      const results = await Promise.all(
        modules.map(
          (module) =>
            module.localeHasContent?.(locale) ?? Promise.resolve(false)
        )
      );
      return results.some(Boolean);
    },
    async listModuleRecords(
      moduleId: string,
      locale: string,
      options: { includeDrafts?: boolean } = {}
    ) {
      const module = modules.find(
        (candidate) => candidate.moduleId === moduleId
      );
      return (
        module?.listPublicRecords?.(locale, {
          includeDrafts: options.includeDrafts === true
        }) ?? []
      );
    }
  });
}
