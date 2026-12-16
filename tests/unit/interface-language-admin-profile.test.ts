import type { Cookies } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';
import { interfaceLanguageCookie } from '@carlinacms/sveltekit/i18n/interface-languages';
import type { ApplicationRuntime } from '@carlinacms/core/application-runtime';

vi.mock('@carlinacms/core/application-context', () => ({
  getConfiguredCmsRegistry: () => ({ collections: [] }),
  getConfiguredSiteDefinition: () => ({
    name: 'Test site',
    id: 'test-site',
    localization: { primaryLocale: 'en', locales: [] },
    organization: {
      logo: { path: '/logo.png', width: 10, height: 10 }
    }
  })
}));
vi.mock('@carlinacms/sveltekit/server/content/repository', () => ({
  getAllPages: vi.fn(async () => [])
}));
vi.mock('@carlinacms/sveltekit/server/locale', () => ({
  getSiteConfiguration: vi.fn(async () => ({ primaryLocale: 'en' })),
  getSiteLocales: vi.fn(async () => [])
}));
vi.mock('@carlinacms/sveltekit/server/maintenance-service', () => ({
  getMaintenanceStatus: vi.fn(async () => ({
    ok: true,
    data: { status: 'ready' }
  }))
}));
vi.mock('@carlinacms/sveltekit/server/presentation-service', () => ({
  readBrandProfile: vi.fn(async () => ({
    ok: true,
    data: {
      resolved: {
        organization: { name: 'Test site' },
        media: {}
      }
    }
  })),
  readSiteSeoSettings: vi.fn(async () => ({ ok: true, data: undefined })),
  readThemeSettings: vi.fn(async () => ({
    ok: true,
    data: { resolved: undefined }
  }))
}));
vi.mock('@carlinacms/sveltekit/server/redirect-service', () => ({
  listRedirects: vi.fn(async () => ({ ok: true, data: [] }))
}));
vi.mock('@carlinacms/sveltekit/server/site-baseline', () => ({
  getSiteBaselineStatus: vi.fn(async () => undefined)
}));

import { loadAdminProfileLayout } from '@carlinacms/sveltekit/server/admin/profile';

const runtime = {
  adminNavigation: vi.fn(async () => [])
} as unknown as ApplicationRuntime;

const editorLocals = {
  user: { id: 'user-1', role: 'editor' },
  session: { id: 'session-1' },
  passwordChangeRequired: false
};

function fakeCookies(saved?: string): Cookies {
  return {
    get: (name: string) =>
      name === interfaceLanguageCookie ? saved : undefined,
    set: vi.fn(),
    delete: vi.fn(),
    getAll: () => [],
    serialize: () => ''
  } as unknown as Cookies;
}

function makeEvent(
  pathname: string,
  locals: Record<string, unknown>,
  options: { savedChoice?: string; acceptLanguage?: string } = {}
) {
  const url = new URL(`https://example.test${pathname}`);
  const headers = new Headers();
  if (options.acceptLanguage) {
    headers.set('accept-language', options.acceptLanguage);
  }
  return {
    locals: locals as unknown as App.Locals,
    url,
    cookies: fakeCookies(options.savedChoice),
    request: new Request(url, { headers })
  };
}

describe('loadAdminProfileLayout interfaceLanguage', () => {
  it('is present on an authentication page', async () => {
    const event = makeEvent('/admin/login', {
      user: null,
      session: null,
      passwordChangeRequired: false,
      interfaceLanguage: 'pl'
    });
    const data = await loadAdminProfileLayout(event, { runtime });
    expect(data).toMatchObject({
      interfaceLanguage: 'pl',
      authenticationPage: true
    });
  });

  it('is present on the password-change page', async () => {
    const event = makeEvent('/admin/change-password', {
      ...editorLocals,
      passwordChangeRequired: true,
      interfaceLanguage: 'de'
    });
    const data = await loadAdminProfileLayout(event, { runtime });
    expect(data).toMatchObject({
      interfaceLanguage: 'de',
      passwordChangeRequired: true,
      authenticationPage: true
    });
  });

  it('is present on a normal admin page', async () => {
    const event = makeEvent('/admin', {
      ...editorLocals,
      interfaceLanguage: 'pl'
    });
    const data = await loadAdminProfileLayout(event, { runtime });
    expect(data).toMatchObject({
      interfaceLanguage: 'pl',
      authenticationPage: false
    });
  });

  it('falls back to negotiation when locals carry no language', async () => {
    const negotiated = await loadAdminProfileLayout(
      makeEvent(
        '/admin',
        { ...editorLocals },
        { acceptLanguage: 'de-AT,de;q=0.9' }
      ),
      { runtime }
    );
    expect(negotiated).toMatchObject({ interfaceLanguage: 'de' });

    const saved = await loadAdminProfileLayout(
      makeEvent(
        '/admin',
        { ...editorLocals },
        { savedChoice: 'pl', acceptLanguage: 'de' }
      ),
      { runtime }
    );
    expect(saved).toMatchObject({ interfaceLanguage: 'pl' });
  });

  it('defaults to English when neither locals nor the request say', async () => {
    const data = await loadAdminProfileLayout(
      makeEvent('/admin/login', {
        user: null,
        session: null,
        passwordChangeRequired: false
      }),
      { runtime }
    );
    expect(data).toMatchObject({ interfaceLanguage: 'en' });
  });
});
