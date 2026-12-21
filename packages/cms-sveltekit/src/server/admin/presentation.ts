import { fail } from '@sveltejs/kit';
import { publicSiteOrigin } from '@carlinacms/sveltekit/server/public-origin';
import { getConfiguredSiteDefinition } from '@carlinacms/core/application-context';
import type { BrandProfilePayload } from '@carlinacms/core/brand';
import type { SiteSeoPayload } from '@carlinacms/core/site-seo';
import type { ThemePayload } from '@carlinacms/core/theme';
import {
  operationContextFromEditor,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';
import { requireAdmin } from '@carlinacms/sveltekit/server/permissions';

type AdminEvent = {
  locals: App.Locals;
  request: Request;
  url: URL;
  getClientAddress(): string;
};

function parsePayload<T>(data: FormData, code: string) {
  try {
    return {
      ok: true as const,
      value: JSON.parse(String(data.get('payload') ?? '')) as T
    };
  } catch {
    return {
      ok: false as const,
      response: fail(400, {
        success: false,
        message: 'The submitted settings payload is not valid JSON.',
        code
      })
    };
  }
}

function adminContext(event: AdminEvent) {
  const access = requireAdmin(event.locals);
  return operationContextFromEditor(access, event.getClientAddress(), 'admin');
}

function formResult(
  result: {
    ok: boolean;
    status: number;
    data?: unknown;
    message?: string;
    code?: string;
    params?: Readonly<Record<string, string | number>>;
    details?: Record<string, unknown>;
  },
  successMessage: string,
  successCode?: string
) {
  return result.ok
    ? {
        success: true,
        message: successMessage,
        ...(successCode ? { code: successCode } : {}),
        data: result.data
      }
    : fail(result.status, {
        success: false,
        message: result.message ?? 'The settings could not be saved.',
        ...(result.code ? { code: result.code } : {}),
        ...(result.params ? { params: result.params } : {}),
        ...(result.details ? { details: result.details } : {})
      });
}

/**
 * A failed read as the screen shows it: `error` stays the English message
 * that installations' own screens may render, and `errorCode` and
 * `errorParams` let the engine's screens translate it.
 */
function loadError(result: {
  ok: boolean;
  message?: string;
  code?: string;
  params?: Readonly<Record<string, string | number>>;
}) {
  if (result.ok) return { error: undefined };
  return {
    error: result.message ?? 'The settings could not be read.',
    ...(result.code ? { errorCode: result.code } : {}),
    ...(result.params ? { errorParams: result.params } : {})
  };
}

export async function loadAdminBrand(
  event: Pick<AdminEvent, 'locals' | 'url' | 'getClientAddress'>,
  registry: ServerOperationRegistry
) {
  const context = adminContext(event as AdminEvent);
  const site = getConfiguredSiteDefinition();
  const result = await registry.invoke<any>(
    'brand.read',
    { locale: site.localization.primaryLocale },
    context
  );
  return {
    siteName: site.name,
    primaryLocale: site.localization.primaryLocale,
    locales: site.localization.locales,
    brand: result.ok ? result.data : undefined,
    ...loadError(result)
  };
}

export function createAdminBrandActions(registry: ServerOperationRegistry) {
  return {
    save: async (event: AdminEvent) => {
      const context = adminContext(event);
      const data = await event.request.formData();
      const payload = parsePayload<BrandProfilePayload>(
        data,
        'brand.invalid_payload'
      );
      if (!payload.ok) return payload.response;
      const result = await registry.invoke<any>(
        'brand.update',
        {
          payload: payload.value,
          lockVersion: Number(data.get('lockVersion'))
        },
        context
      );
      return formResult(result, 'Brand profile saved.', 'brand.saved');
    }
  };
}

export async function loadAdminTheme(
  event: Pick<AdminEvent, 'locals' | 'url' | 'getClientAddress'>,
  registry: ServerOperationRegistry
) {
  const context = adminContext(event as AdminEvent);
  const site = getConfiguredSiteDefinition();
  const [theme, revisions] = await Promise.all([
    registry.invoke<any>('theme.read', {}, context),
    registry.invoke<any>('theme.list-revisions', {}, context)
  ]);
  return {
    siteName: site.name,
    theme: theme.ok ? theme.data : undefined,
    revisions: revisions.ok ? revisions.data : [],
    ...loadError(theme)
  };
}

export function createAdminThemeActions(registry: ServerOperationRegistry) {
  return {
    save: async (event: AdminEvent) => {
      const context = adminContext(event);
      const data = await event.request.formData();
      const payload = parsePayload<ThemePayload>(data, 'theme.invalid_payload');
      if (!payload.ok) return payload.response;
      const result = await registry.invoke<any>(
        'theme.update',
        {
          payload: payload.value,
          lockVersion: Number(data.get('lockVersion'))
        },
        context
      );
      return formResult(result, 'Theme settings saved.', 'theme.saved');
    },
    restore: async (event: AdminEvent) => {
      const context = adminContext(event);
      const data = await event.request.formData();
      const result = await registry.invoke<any>(
        'theme.restore',
        {
          revisionId: String(data.get('revisionId') ?? ''),
          lockVersion: Number(data.get('lockVersion'))
        },
        context
      );
      return formResult(
        result,
        'Theme revision restored as the current settings.',
        'theme.restored'
      );
    }
  };
}

export async function loadAdminSiteSeo(
  event: Pick<AdminEvent, 'locals' | 'url' | 'getClientAddress'>,
  registry: ServerOperationRegistry
) {
  const context = adminContext(event as AdminEvent);
  const site = getConfiguredSiteDefinition();
  const result = await registry.invoke<any>('site-seo.read', {}, context);
  const publicOrigin = new URL(publicSiteOrigin()).origin;
  return {
    siteName: site.name,
    locales: site.localization.locales,
    seo: result.ok ? result.data : undefined,
    status: {
      origin: publicOrigin,
      canonicalPattern: `${publicOrigin}/{locale}/{slug}`,
      robots: `${publicOrigin}/robots.txt`,
      sitemap: `${publicOrigin}/sitemap.xml`,
      redirects: '/admin/redirects'
    },
    ...loadError(result)
  };
}

export function createAdminSiteSeoActions(registry: ServerOperationRegistry) {
  return {
    save: async (event: AdminEvent) => {
      const context = adminContext(event);
      const data = await event.request.formData();
      const payload = parsePayload<SiteSeoPayload>(data, 'seo.invalid_payload');
      if (!payload.ok) return payload.response;
      const result = await registry.invoke<any>(
        'site-seo.update',
        {
          payload: payload.value,
          lockVersion: Number(data.get('lockVersion'))
        },
        context
      );
      return formResult(result, 'Site SEO settings saved.', 'seo.saved');
    }
  };
}
