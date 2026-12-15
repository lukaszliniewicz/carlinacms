import { fail } from '@sveltejs/kit';
import { getConfiguredSiteDefinition } from '@carlinacms/core/application-context';
import { getAllPages } from '@carlinacms/sveltekit/server/content/repository';
import {
  getSiteConfiguration,
  getSiteLocales
} from '@carlinacms/sveltekit/server/locale';
import {
  configuredNavigationAreas,
  createNavigationItem,
  deleteNavigationItem,
  listNavigation,
  reorderNavigation,
  updateNavigationItem
} from '@carlinacms/sveltekit/server/navigation-service';
import { requireAdmin } from '@carlinacms/sveltekit/server/permissions';
import type { SiteActor } from '@carlinacms/sveltekit/server/actor';
import { localizedPath } from '@carlinacms/sveltekit/seo';

const actorFor = (
  access: ReturnType<typeof requireAdmin>,
  ipAddress: string
): SiteActor => ({
  userId: access.user.id,
  isAdmin: true,
  ipAddress,
  surface: 'admin'
});

const errorResult = (result: {
  status: number;
  message: string;
  code?: string;
  params?: Readonly<Record<string, string | number>>;
  details?: Record<string, unknown>;
}) =>
  fail(result.status, {
    success: false,
    message: result.message,
    ...(result.code ? { code: result.code } : {}),
    ...(result.params ? { params: result.params } : {}),
    details: result.details
  });

export async function loadAdminNavigation(event: {
  locals: App.Locals;
  url: URL;
}) {
  requireAdmin(event.locals);
  const [listed, locales, configuration, pages] = await Promise.all([
    listNavigation(),
    getSiteLocales({ includeDrafts: true }),
    getSiteConfiguration(),
    getAllPages(undefined, true)
  ]);
  const targetLocales = locales.filter(
    (locale) => locale.code !== configuration.primaryLocale
  );
  const targetLocale =
    targetLocales.find(
      (locale) => locale.code === event.url.searchParams.get('target')
    )?.code ?? targetLocales[0]?.code;
  return {
    siteName: getConfiguredSiteDefinition().name,
    navigation: listed.ok ? listed.data : [],
    areas: configuredNavigationAreas(),
    locales,
    primaryLocale: configuration.primaryLocale,
    targetLocales,
    targetLocale,
    pageOptions: pages
      .filter((page) => page.isLive)
      .map((page) => ({
        id: page.id,
        locale: page.locale,
        label: page.h1,
        href: localizedPath(page)
      }))
  };
}

export const adminNavigationActions = {
  save: async (event: {
    request: Request;
    locals: App.Locals;
    getClientAddress(): string;
  }) => {
    const access = requireAdmin(event.locals);
    const data = await event.request.formData();
    const result = await updateNavigationItem(
      String(data.get('id') ?? ''),
      {
        lockVersion: Number(data.get('lockVersion')),
        label: data.get('label'),
        href: data.get('href')
      },
      actorFor(access, event.getClientAddress())
    );
    if (!result.ok) return errorResult(result);
    return {
      success: true,
      message: `${result.data.label} was updated on the website.`,
      code: 'menus.updated',
      params: { label: result.data.label }
    };
  },
  add: async (event: {
    request: Request;
    locals: App.Locals;
    getClientAddress(): string;
  }) => {
    const access = requireAdmin(event.locals);
    const data = await event.request.formData();
    const result = await createNavigationItem(
      {
        locale: data.get('locale'),
        area: data.get('area'),
        label: data.get('label'),
        href: data.get('href'),
        translationGroupId: data.get('translationGroupId')
      },
      actorFor(access, event.getClientAddress())
    );
    if (!result.ok) return errorResult(result);
    return {
      success: true,
      message: `${result.data.label} was added to ${result.data.locale.toUpperCase()} navigation.`,
      code: 'menus.added',
      params: { label: result.data.label }
    };
  },
  move: async (event: {
    request: Request;
    locals: App.Locals;
    getClientAddress(): string;
  }) => {
    const access = requireAdmin(event.locals);
    const data = await event.request.formData();
    const id = String(data.get('id') ?? '');
    const direction = data.get('direction') === 'up' ? -1 : 1;
    const listed = await listNavigation();
    if (!listed.ok) return errorResult(listed);
    const current = listed.data.find((item) => item.id === id);
    if (!current) {
      return fail(404, {
        success: false,
        message: 'Navigation item not found.',
        code: 'menus.not_found'
      });
    }
    const siblings = listed.data
      .filter(
        (item) => item.locale === current.locale && item.area === current.area
      )
      .sort((left, right) => left.order - right.order);
    const index = siblings.findIndex((item) => item.id === current.id);
    const target = index + direction;
    if (target < 0 || target >= siblings.length) {
      return {
        success: true,
        message: `${current.label} is already at the ${direction < 0 ? 'start' : 'end'} of this menu.`,
        code: direction < 0 ? 'menus.at_start' : 'menus.at_end',
        params: { label: current.label }
      };
    }
    [siblings[index], siblings[target]] = [siblings[target], siblings[index]];
    const result = await reorderNavigation(
      current.locale,
      current.area,
      siblings.map((item) => ({
        id: item.id,
        lockVersion: item.lockVersion
      })),
      actorFor(access, event.getClientAddress())
    );
    if (!result.ok) return errorResult(result);
    return {
      success: true,
      message: `${current.label} was moved ${direction < 0 ? 'up' : 'down'}.`,
      code: direction < 0 ? 'menus.moved_up' : 'menus.moved_down',
      params: { label: current.label }
    };
  },
  remove: async (event: {
    request: Request;
    locals: App.Locals;
    getClientAddress(): string;
  }) => {
    const access = requireAdmin(event.locals);
    const data = await event.request.formData();
    const result = await deleteNavigationItem(
      String(data.get('id') ?? ''),
      Number(data.get('lockVersion')),
      actorFor(access, event.getClientAddress())
    );
    if (!result.ok) return errorResult(result);
    return {
      success: true,
      message: `${result.data.label} was removed from website navigation.`,
      code: 'menus.removed',
      params: { label: result.data.label }
    };
  }
};
