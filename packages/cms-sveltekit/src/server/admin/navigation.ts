import { fail } from '@sveltejs/kit';
import { getConfiguredSiteDefinition } from '@carlinacms/core/application-context';
import { siteNavigationAreas } from '@carlinacms/core/site-definition';
import { getAllPages } from '@carlinacms/sveltekit/server/content/repository';
import {
  getSiteConfiguration,
  getSiteLocales
} from '@carlinacms/sveltekit/server/locale';
import { requireAdmin } from '@carlinacms/sveltekit/server/permissions';
import {
  operationContextFromEditor,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';
import { localizedPath } from '@carlinacms/sveltekit/seo';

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

type AdminEvent = {
  request: Request;
  locals: App.Locals;
  getClientAddress(): string;
};

function adminContext(event: AdminEvent) {
  const access = requireAdmin(event.locals);
  return operationContextFromEditor(access, event.getClientAddress(), 'admin');
}

export async function loadAdminNavigation(
  event: {
    locals: App.Locals;
    url: URL;
    getClientAddress(): string;
  },
  registry: ServerOperationRegistry
) {
  const access = requireAdmin(event.locals);
  const navigation = await registry.invoke<any>(
    'navigation.read',
    {},
    operationContextFromEditor(access, event.getClientAddress(), 'admin')
  );
  const [locales, configuration, pages] = await Promise.all([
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
    navigation: navigation.ok ? navigation.data : [],
    areas: siteNavigationAreas(getConfiguredSiteDefinition()),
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

export function createAdminNavigationActions(
  registry: ServerOperationRegistry
) {
  return {
    save: async (event: AdminEvent) => {
      const data = await event.request.formData();
      const result = await registry.invoke<any>(
        'navigation.item.update',
        {
          id: String(data.get('id') ?? ''),
          input: {
            lockVersion: Number(data.get('lockVersion')),
            label: data.get('label'),
            href: data.get('href')
          }
        },
        adminContext(event)
      );
      if (!result.ok) return errorResult(result);
      return {
        success: true,
        message: `${result.data.label} was updated on the website.`,
        code: 'menus.updated',
        params: { label: result.data.label }
      };
    },
    add: async (event: AdminEvent) => {
      const data = await event.request.formData();
      const translationGroupId = data.get('translationGroupId');
      const result = await registry.invoke<any>(
        'navigation.item.add',
        {
          locale: data.get('locale'),
          area: data.get('area'),
          label: data.get('label'),
          href: data.get('href'),
          // An absent field is left out: the operation's schema takes a
          // string ID, never null, and the service generates a group.
          ...(translationGroupId
            ? { translationGroupId: String(translationGroupId) }
            : {})
        },
        adminContext(event)
      );
      if (!result.ok) return errorResult(result);
      return {
        success: true,
        message: `${result.data.label} was added to ${result.data.locale.toUpperCase()} navigation.`,
        code: 'menus.added',
        params: { label: result.data.label }
      };
    },
    move: async (event: AdminEvent) => {
      const context = adminContext(event);
      const data = await event.request.formData();
      const id = String(data.get('id') ?? '');
      const direction = data.get('direction') === 'up' ? -1 : 1;
      const listed = await registry.invoke<any>('navigation.read', {}, context);
      if (!listed.ok) return errorResult(listed);
      const current = listed.data.find(
        (item: { id: string }) => item.id === id
      );
      if (!current) {
        return fail(404, {
          success: false,
          message: 'Navigation item not found.',
          code: 'menus.not_found'
        });
      }
      const siblings = listed.data
        .filter(
          (item: { locale: string; area: string }) =>
            item.locale === current.locale && item.area === current.area
        )
        .sort(
          (left: { order: number }, right: { order: number }) =>
            left.order - right.order
        );
      const index = siblings.findIndex(
        (item: { id: string }) => item.id === current.id
      );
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
      const result = await registry.invoke<any>(
        'navigation.item.move',
        {
          locale: current.locale,
          area: current.area,
          items: siblings.map((item: { id: string; lockVersion: number }) => ({
            id: item.id,
            lockVersion: item.lockVersion
          }))
        },
        context
      );
      if (!result.ok) return errorResult(result);
      return {
        success: true,
        message: `${current.label} was moved ${direction < 0 ? 'up' : 'down'}.`,
        code: direction < 0 ? 'menus.moved_up' : 'menus.moved_down',
        params: { label: current.label }
      };
    },
    remove: async (event: AdminEvent) => {
      const data = await event.request.formData();
      const result = await registry.invoke<any>(
        'navigation.item.remove',
        {
          id: String(data.get('id') ?? ''),
          lockVersion: Number(data.get('lockVersion'))
        },
        adminContext(event)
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
}
