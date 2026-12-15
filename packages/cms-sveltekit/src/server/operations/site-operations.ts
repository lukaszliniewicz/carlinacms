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
