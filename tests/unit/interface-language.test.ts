import type { Cookies } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';
import { interfaceLanguageCookie } from '@carlinacms/sveltekit/i18n/interface-languages';
import {
  createApiRouter,
  type ApiRouteEvent
} from '@carlinacms/sveltekit/server/api/router';
import { createEngineApiRoutes } from '@carlinacms/sveltekit/server/api/routes';
import {
  handleSetInterfaceLanguage,
  resolveInterfaceLanguage
} from '@carlinacms/sveltekit/server/interface-language';
import { projectAnonymousPublicData } from '@carlinacms/sveltekit/server/public-data';

function fakeCookies(saved?: string) {
  const set = vi.fn();
  const cookies = {
    get: vi.fn((name: string) =>
      name === interfaceLanguageCookie ? saved : undefined
    ),
    set,
    delete: vi.fn(),
    getAll: vi.fn(() => []),
    serialize: vi.fn(() => '')
  } as unknown as Cookies;
  return { cookies, set };
}

function negotiationEvent(saved: string | undefined, acceptLanguage?: string) {
  const { cookies } = fakeCookies(saved);
  const headers = new Headers();
  if (acceptLanguage) headers.set('accept-language', acceptLanguage);
  return {
    cookies,
    request: new Request('https://example.test/admin', { headers })
  };
}

describe('resolveInterfaceLanguage', () => {
  it('lets a saved choice win over Accept-Language', () => {
    expect(resolveInterfaceLanguage(negotiationEvent('pl', 'de'))).toBe('pl');
  });

  it('ignores an invalid saved choice', () => {
    expect(resolveInterfaceLanguage(negotiationEvent('fr', 'de-AT'))).toBe(
      'de'
    );
  });

  it('honours q-values and region subtags', () => {
    expect(
      resolveInterfaceLanguage(
        negotiationEvent(undefined, 'de-AT;q=0.9, pl;q=0.95')
      )
    ).toBe('pl');
    expect(
      resolveInterfaceLanguage(negotiationEvent(undefined, 'de-AT, en;q=0.5'))
    ).toBe('de');
  });

  it('ignores q=0 entries', () => {
    expect(
      resolveInterfaceLanguage(negotiationEvent(undefined, 'pl;q=0, de;q=0.5'))
    ).toBe('de');
    expect(
      resolveInterfaceLanguage(negotiationEvent(undefined, 'pl;q=0'))
    ).toBe('en');
  });

  it('falls back to English when nothing supported is offered', () => {
    expect(
      resolveInterfaceLanguage(negotiationEvent(undefined, 'fr, es'))
    ).toBe('en');
    expect(resolveInterfaceLanguage(negotiationEvent(undefined))).toBe('en');
  });
});

function jsonEvent(
  body: unknown,
  url = 'https://example.test/api/interface-language'
) {
  const { cookies, set } = fakeCookies();
  return {
    cookies,
    set,
    event: {
      cookies,
      url: new URL(url),
      request: new Request(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      })
    }
  };
}

function formEvent(
  fields: Record<string, string>,
  url = 'https://example.test/api/interface-language'
) {
  const { cookies, set } = fakeCookies();
  return {
    cookies,
    set,
    event: {
      cookies,
      url: new URL(url),
      request: new Request(url, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(fields).toString()
      })
    }
  };
}

const oneYear = 60 * 60 * 24 * 365;

describe('handleSetInterfaceLanguage', () => {
  it('answers JSON with 204 and sets the cookie over https', async () => {
    const { event, set } = jsonEvent({ language: 'pl' });
    const response = await handleSetInterfaceLanguage(event);
    expect(response.status).toBe(204);
    expect(set).toHaveBeenCalledWith(interfaceLanguageCookie, 'pl', {
      path: '/',
      maxAge: oneYear,
      sameSite: 'lax',
      httpOnly: true,
      secure: true
    });
  });

  it('does not mark the cookie secure over http', async () => {
    const { event, set } = jsonEvent(
      { language: 'de' },
      'http://example.test/api/interface-language'
    );
    const response = await handleSetInterfaceLanguage(event);
    expect(response.status).toBe(204);
    expect(set).toHaveBeenCalledWith(
      interfaceLanguageCookie,
      'de',
      expect.objectContaining({ secure: false })
    );
  });

  it('answers a form post with 303 to a safe return path', async () => {
    const { event, set } = formEvent({
      language: 'de',
      return: '/admin/pages?edit=1'
    });
    const response = await handleSetInterfaceLanguage(event);
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/admin/pages?edit=1');
    expect(set).toHaveBeenCalledWith(
      interfaceLanguageCookie,
      'de',
      expect.objectContaining({ path: '/', sameSite: 'lax', httpOnly: true })
    );
  });

  it.each([
    ['protocol-relative', '//evil.example'],
    ['full URL', 'https://evil.example'],
    ['backslash form', '/\\evil.example'],
    ['tab inside', '/\t/evil.example'],
    ['undecoded non-ASCII', '/admin/strony/łąka'],
    ['missing return', undefined]
  ])(
    'redirects a form post with a %s return to /admin',
    async (_label, ret) => {
      const fields: Record<string, string> = { language: 'pl' };
      if (ret !== undefined) fields.return = ret;
      const { event } = formEvent(fields);
      const response = await handleSetInterfaceLanguage(event);
      expect(response.status).toBe(303);
      expect(response.headers.get('location')).toBe('/admin');
    }
  );

  it.each([
    ['an unsupported JSON language', () => jsonEvent({ language: 'fr' })],
    ['a missing JSON language', () => jsonEvent({})],
    [
      'an unsupported form language',
      () => formEvent({ language: 'fr', return: '/admin' })
    ],
    ['a missing form language', () => formEvent({ return: '/admin' })],
    [
      'JSON sent without its content type',
      () => {
        const made = jsonEvent({ language: 'de' });
        made.event.request = new Request(made.event.url, {
          method: 'POST',
          body: JSON.stringify({ language: 'de' })
        });
        return made;
      }
    ]
  ])('answers %s with 400 and no cookie', async (_label, make) => {
    const { event, set } = make();
    const response = await handleSetInterfaceLanguage(event);
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: 'invalid_interface_language',
        message: expect.any(String)
      }
    });
    expect(set).not.toHaveBeenCalled();
  });
});

describe('anonymous public data projection', () => {
  it('never carries interfaceLanguage to an anonymous visitor', () => {
    const projected = projectAnonymousPublicData({
      page: { id: 'page-1', h1: 'Public heading' },
      interfaceLanguage: 'pl'
    }) as Record<string, unknown>;
    expect(projected).not.toHaveProperty('interfaceLanguage');
    expect(projected.page).toEqual({ id: 'page-1', h1: 'Public heading' });
  });
});

describe('engine route mount', () => {
  const routes = createEngineApiRoutes({
    registry: {} as never,
    siteDefinition: {} as never
  });

  it('mounts POST interface-language below /api without MCP', () => {
    const route = routes.find(
      (candidate) => candidate.path === 'interface-language'
    );
    expect(route?.methods.POST).toBeDefined();
    expect(route?.methods.GET).toBeUndefined();
  });

  it('serves the choice through the API router with no credentials', async () => {
    const { cookies, set } = fakeCookies();
    const url = new URL('https://example.test/api/interface-language');
    const event = {
      params: { path: 'interface-language' },
      route: { id: '/api/[...path]' },
      cookies,
      url,
      request: new Request(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ language: 'pl' })
      })
    } as unknown as ApiRouteEvent;
    const response = await createApiRouter(routes).POST(event);
    expect(response.status).toBe(204);
    expect(set).toHaveBeenCalledWith(
      interfaceLanguageCookie,
      'pl',
      expect.objectContaining({ secure: true })
    );
  });
});
