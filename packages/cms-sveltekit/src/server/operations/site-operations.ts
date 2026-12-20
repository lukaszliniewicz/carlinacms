import type { BrandProfilePayload } from '@carlinacms/core/brand';
import type { SiteSeoPayload } from '@carlinacms/core/site-seo';
import type { ThemePayload } from '@carlinacms/core/theme';
import type { SiteActor } from '@carlinacms/sveltekit/server/actor';
import {
  listThemeRevisions,
  readBrandProfile,
  readSiteSeoSettings,
  readThemeSettings,
  restoreThemeRevision,
  updateBrandProfile,
  updateSiteSeoSettings,
  updateThemeSettings,
  validateThemeSettings
} from '@carlinacms/sveltekit/server/presentation-service';
import { getCoreSiteOverview } from '@carlinacms/sveltekit/server/site-configuration-service';
import {
  createLocale,
  getLocaleMessages,
  listLocaleAdministration,
  updateLocale,
  updateLocaleMessages
} from '@carlinacms/sveltekit/server/locale-admin-service';
import {
  createNavigationItem,
  deleteNavigationItem,
  listNavigation,
  reorderNavigation,
  updateNavigationItem
} from '@carlinacms/sveltekit/server/navigation-service';
import {
  createRedirect,
  deleteRedirect,
  listRedirects,
  updateRedirect
} from '@carlinacms/sveltekit/server/redirect-service';
import {
  inviteUser,
  listUsers,
  updateUserAccess,
  type UserInvitationInput
} from '@carlinacms/sveltekit/server/user-admin-service';
import {
  operationActor,
  operationActorSurface,
  type OperationContext
} from './context';
import type { OperationRegistration } from './registry';

export interface SiteOperationContract {
  'site.overview': {
    input: Record<string, never>;
    result: Awaited<ReturnType<typeof getCoreSiteOverview>>;
  };
  'brand.read': {
    input: { locale?: string };
    result: Awaited<ReturnType<typeof readBrandProfile>>;
  };
  'brand.update': {
    input: {
      payload: BrandProfilePayload;
      lockVersion: number;
    };
    result: Awaited<ReturnType<typeof updateBrandProfile>>;
  };
  'theme.read': {
    input: Record<string, never>;
    result: Awaited<ReturnType<typeof readThemeSettings>>;
  };
  'theme.validate': {
    input: { payload: ThemePayload };
    result: ReturnType<typeof validateThemeSettings>;
  };
  'theme.update': {
    input: { payload: ThemePayload; lockVersion: number };
    result: Awaited<ReturnType<typeof updateThemeSettings>>;
  };
  'theme.list-revisions': {
    input: Record<string, never>;
    result: Awaited<ReturnType<typeof listThemeRevisions>>;
  };
  'theme.restore': {
    input: {
      revisionId: string;
      lockVersion: number;
    };
    result: Awaited<ReturnType<typeof restoreThemeRevision>>;
  };
  'site-seo.read': {
    input: Record<string, never>;
    result: Awaited<ReturnType<typeof readSiteSeoSettings>>;
  };
  'site-seo.update': {
    input: { payload: SiteSeoPayload; lockVersion: number };
    result: Awaited<ReturnType<typeof updateSiteSeoSettings>>;
  };
  'navigation.read': {
    input: { locale?: string; area?: string };
    result: Awaited<ReturnType<typeof listNavigation>>;
  };
  'navigation.item.add': {
    input: Record<string, unknown>;
    result: Awaited<ReturnType<typeof createNavigationItem>>;
  };
  'navigation.item.update': {
    input: { id: string; input: Record<string, unknown> };
    result: Awaited<ReturnType<typeof updateNavigationItem>>;
  };
  'navigation.item.move': {
    input: {
      locale: string;
      area: string;
      items: Array<{ id: string; lockVersion: number }>;
    };
    result: Awaited<ReturnType<typeof reorderNavigation>>;
  };
  'navigation.item.remove': {
    input: { id: string; lockVersion: number };
    result: Awaited<ReturnType<typeof deleteNavigationItem>>;
  };
  'locale.list': {
    input: Record<string, never>;
    result: Awaited<ReturnType<typeof listLocaleAdministration>>;
  };
  'locale.messages.read': {
    input: { locale: string };
    result: Awaited<ReturnType<typeof getLocaleMessages>>;
  };
  'locale.create': {
    input: Record<string, unknown>;
    result: Awaited<ReturnType<typeof createLocale>>;
  };
  'locale.update': {
    input: { code: string; input: Record<string, unknown> };
    result: Awaited<ReturnType<typeof updateLocale>>;
  };
  'locale.messages.update': {
    input: { locale: string; input: Record<string, unknown> };
    result: Awaited<ReturnType<typeof updateLocaleMessages>>;
  };
  'redirect.list': {
    input: Record<string, never>;
    result: Awaited<ReturnType<typeof listRedirects>>;
  };
  'redirect.create': {
    input: Record<string, unknown>;
    result: Awaited<ReturnType<typeof createRedirect>>;
  };
  'redirect.update': {
    input: { id: string; input: Record<string, unknown> };
    result: Awaited<ReturnType<typeof updateRedirect>>;
  };
  'redirect.remove': {
    input: { id: string; lockVersion: number };
    result: Awaited<ReturnType<typeof deleteRedirect>>;
  };
  'user.list': {
    input: Record<string, never>;
    result: Awaited<ReturnType<typeof listUsers>>;
  };
  'user.invite': {
    input: UserInvitationInput;
    result: Awaited<ReturnType<typeof inviteUser>>;
  };
  'user.update': {
    input: {
      userId: string;
      input: Record<string, unknown>;
    };
    result: Awaited<ReturnType<typeof updateUserAccess>>;
  };
}

function siteActor(context: OperationContext): SiteActor {
  const actor = operationActor(context);
  const surface = operationActorSurface(context);
  return {
    userId: actor.userId,
    isAdmin: actor.isAdmin,
    canPublish: actor.canPublish ?? actor.isAdmin,
    ipAddress: actor.ipAddress,
    apiKeyId: actor.kind === 'api' ? actor.credentialId : undefined,
    surface: surface === 'frontend' ? 'admin' : surface
  };
}

export function createSiteOperationRegistrations() {
  return [
    {
      id: 'site.overview',
      handler: async () => {
        const overview = await getCoreSiteOverview();
        if (!overview.ok) return overview;
        const [brand, theme, seo] = await Promise.all([
          readBrandProfile(),
          readThemeSettings(),
          readSiteSeoSettings()
        ]);
        return {
          ...overview,
          data: {
            ...overview.data,
            brand: brand.ok ? brand.data : undefined,
            theme: theme.ok ? theme.data : undefined,
            seo: seo.ok ? seo.data : undefined
          }
        };
      }
    },
    {
      id: 'brand.read',
      handler: ({ locale }: { locale?: string }) => readBrandProfile(locale)
    },
    {
      id: 'brand.update',
      handler: (
        input: SiteOperationContract['brand.update']['input'],
        context: OperationContext
      ) =>
        updateBrandProfile(input.payload, input.lockVersion, siteActor(context))
    },
    {
      id: 'theme.read',
      handler: () => readThemeSettings()
    },
    {
      id: 'theme.validate',
      handler: ({
        payload
      }: SiteOperationContract['theme.validate']['input']) =>
        Promise.resolve(validateThemeSettings(payload))
    },
    {
      id: 'theme.update',
      handler: (
        input: SiteOperationContract['theme.update']['input'],
        context: OperationContext
      ) =>
        updateThemeSettings(
          input.payload,
          input.lockVersion,
          siteActor(context)
        )
    },
    {
      id: 'theme.list-revisions',
      handler: () => listThemeRevisions()
    },
    {
      id: 'theme.restore',
      handler: (
        input: SiteOperationContract['theme.restore']['input'],
        context: OperationContext
      ) =>
        restoreThemeRevision(
          input.revisionId,
          input.lockVersion,
          siteActor(context)
        )
    },
    {
      id: 'site-seo.read',
      handler: () => readSiteSeoSettings()
    },
    {
      id: 'site-seo.update',
      handler: (
        input: SiteOperationContract['site-seo.update']['input'],
        context: OperationContext
      ) =>
        updateSiteSeoSettings(
          input.payload,
          input.lockVersion,
          siteActor(context)
        )
    },
    {
      id: 'navigation.read',
      handler: ({
        locale,
        area
      }: SiteOperationContract['navigation.read']['input']) =>
        listNavigation(locale, area)
    },
    {
      id: 'navigation.item.add',
      handler: (
        input: SiteOperationContract['navigation.item.add']['input'],
        context: OperationContext
      ) => createNavigationItem(input, siteActor(context))
    },
    {
      id: 'navigation.item.update',
      handler: (
        { id, input }: SiteOperationContract['navigation.item.update']['input'],
        context: OperationContext
      ) => updateNavigationItem(id, input, siteActor(context))
    },
    {
      id: 'navigation.item.move',
      handler: (
        {
          locale,
          area,
          items
        }: SiteOperationContract['navigation.item.move']['input'],
        context: OperationContext
      ) => reorderNavigation(locale, area, items, siteActor(context))
    },
    {
      id: 'navigation.item.remove',
      handler: (
        {
          id,
          lockVersion
        }: SiteOperationContract['navigation.item.remove']['input'],
        context: OperationContext
      ) => deleteNavigationItem(id, lockVersion, siteActor(context))
    },
    {
      id: 'locale.list',
      handler: () => listLocaleAdministration()
    },
    {
      id: 'locale.messages.read',
      handler: ({
        locale
      }: SiteOperationContract['locale.messages.read']['input']) =>
        getLocaleMessages(locale)
    },
    {
      id: 'locale.create',
      handler: (
        input: SiteOperationContract['locale.create']['input'],
        context: OperationContext
      ) => createLocale(input, siteActor(context))
    },
    {
      id: 'locale.update',
      handler: (
        { code, input }: SiteOperationContract['locale.update']['input'],
        context: OperationContext
      ) => updateLocale(code, input, siteActor(context))
    },
    {
      id: 'locale.messages.update',
      handler: (
        {
          locale,
          input
        }: SiteOperationContract['locale.messages.update']['input'],
        context: OperationContext
      ) => updateLocaleMessages(locale, input, siteActor(context))
    },
    {
      id: 'redirect.list',
      handler: () => listRedirects()
    },
    {
      id: 'redirect.create',
      handler: (
        input: SiteOperationContract['redirect.create']['input'],
        context: OperationContext
      ) => createRedirect(input, siteActor(context))
    },
    {
      id: 'redirect.update',
      handler: (
        { id, input }: SiteOperationContract['redirect.update']['input'],
        context: OperationContext
      ) => updateRedirect(id, input, siteActor(context))
    },
    {
      id: 'redirect.remove',
      handler: (
        { id, lockVersion }: SiteOperationContract['redirect.remove']['input'],
        context: OperationContext
      ) => deleteRedirect(id, lockVersion, siteActor(context))
    },
    {
      id: 'user.list',
      handler: () => listUsers()
    },
    {
      id: 'user.invite',
      handler: (input: UserInvitationInput, context: OperationContext) =>
        inviteUser(input, siteActor(context))
    },
    {
      id: 'user.update',
      handler: (
        { userId, input }: SiteOperationContract['user.update']['input'],
        context: OperationContext
      ) => updateUserAccess(userId, input, siteActor(context))
    }
  ] as const satisfies readonly OperationRegistration[];
}

export function invokeSiteOperation<TId extends keyof SiteOperationContract>(
  id: TId,
  input: SiteOperationContract[TId]['input'],
  context: OperationContext,
  registry: {
    invoke<TResult>(
      id: string,
      input: unknown,
      context: OperationContext
    ): Promise<TResult>;
  }
): Promise<SiteOperationContract[TId]['result']> {
  return registry.invoke<SiteOperationContract[TId]['result']>(
    id,
    input,
    context
  );
}
