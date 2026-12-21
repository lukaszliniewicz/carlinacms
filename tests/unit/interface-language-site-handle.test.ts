import type { Cookies, RequestEvent } from '@sveltejs/kit';
import type { Handle } from '@carlinacms/sveltekit/kit-compat';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { interfaceLanguageCookie } from '@carlinacms/sveltekit/i18n/interface-languages';
import type { SiteHandleAuth } from '@carlinacms/sveltekit/server/site-handle';

const fixture = vi.hoisted(() => {
  const state = {
    pageHtml: '<html lang="%lang%" dir="%dir%">',
    redirectRows: [] as unknown[][]
  };
  const redirectBuilder = {
    from: () => redirectBuilder,
    where: () => redirectBuilder,
    limit: async () => state.redirectRows.shift() ?? []
  };
  const db = { select: () => redirectBuilder };
  const pool = { end: vi.fn(async () => undefined) };
  const auth = {
    handler: vi.fn(async () => new Response(null)),
    options: {},
    api: { getSession: vi.fn(async () => null) }
  };
  return {
    state,
    db,
    pool,
    auth,
    redirects: {
      fromPath: 'from_path',
      active: 'active',
      toPath: 'to_path',
      statusCode: 'status_code'
    }
  };
});

vi.mock('@carlinacms/sveltekit/server/db', () => ({
  db: fixture.db,
  pool: fixture.pool
}));
vi.mock('@carlinacms/sveltekit/server/db/schema/core', () => ({
  redirects: fixture.redirects
}));
vi.mock('@carlinacms/sveltekit/server/edit-mode', () => ({
  shouldLoadEditorSession: () => false,
  editorSessionFailureAffectsRequest: () => false
}));
vi.mock('@carlinacms/sveltekit/server/auth-session', () => ({
  createEditorSessionUnavailableResponse: vi.fn(
    () => new Response(null, { status: 503 })
  )
}));
vi.mock('@carlinacms/sveltekit/server/user-provisioning', () => ({
  mustChangeTemporaryPassword: vi.fn(async () => false)
}));
vi.mock('@carlinacms/sveltekit/auth/user-provisioning', () => ({
  PASSWORD_CHANGE_PATH: '/admin/change-password',
  passwordChangeRestrictedRequest: () => false
}));
vi.mock('@carlinacms/sveltekit/server/runtime-config', () => ({
  validateRuntimeConfiguration: vi.fn(() => undefined)
}));
vi.mock('@carlinacms/sveltekit/server/locale', () => ({
  getDefaultSiteLocale: vi.fn(async () => ({ code: 'en', direction: 'ltr' })),
  getSiteLocale: vi.fn(async (code: string) => ({
    code,
    direction: code === 'ar' ? 'rtl' : 'ltr'
  }))
}));
vi.mock('@carlinacms/sveltekit/server/server-cache', () => ({
  memoizeServer: async (
    _key: string,
    _ttl: number,
    load: () => Promise<unknown>
  ) => await load(),
  invalidateServerCache: vi.fn(() => undefined)
}));
vi.mock('better-auth/svelte-kit', () => ({
  svelteKitHandler: async ({
    event,
    resolve
  }: {
    event: RequestEvent;
    resolve: (event: RequestEvent) => Promise<Response>;
  }) => await resolve(event)
}));

import { createSiteHandle } from '@carlinacms/sveltekit/server/site-handle';

const auth = fixture.auth as unknown as SiteHandleAuth;

interface EventOptions {
  path?: string;
  locale?: string;
  acceptLanguage?: string;
  savedChoice?: string;
}

function createEvent({
  path = '/',
  locale,
  acceptLanguage,
  savedChoice
}: EventOptions = {}) {
  const url = new URL(path, 'http://localhost:4173');
  const headers = new Headers({ accept: 'text/html' });
  if (acceptLanguage) headers.set('accept-language', acceptLanguage);
  const cookies = {
    get: (name: string) =>
      name === interfaceLanguageCookie ? savedChoice : undefined,
    set: vi.fn(),
    delete: vi.fn(),
    getAll: () => [],
    serialize: () => ''
  } as unknown as Cookies;
  return {
    url,
    cookies,
    request: new Request(url, { method: 'GET', headers }),
    params: locale ? { locale } : {},
    locals: {} as App.Locals
  } as unknown as RequestEvent;
}

const resolve = vi.fn(
  async (
    _event: RequestEvent,
    options?: {
      transformPageChunk?: (input: {
        html: string;
      }) => string | Promise<string>;
    }
  ) =>
    new Response(
      options?.transformPageChunk
        ? await options.transformPageChunk({ html: fixture.state.pageHtml })
        : fixture.state.pageHtml
    )
);

type Resolve = Parameters<Handle>[0]['resolve'];

async function run(options: EventOptions = {}) {
  const event = createEvent(options);
  const handle = createSiteHandle({ auth, building: true });
  const response = await handle({
    event,
    resolve: resolve as unknown as Resolve
  });
  return { event, response };
}

beforeEach(() => {
  process.env.DATABASE_URL = 'mysql://localhost/carlinacms';
  fixture.state.pageHtml = '<html lang="%lang%" dir="%dir%">';
  fixture.state.redirectRows = [];
  resolve.mockClear();
});

afterEach(() => {
  delete process.env.DATABASE_URL;
  vi.restoreAllMocks();
});

describe('createSiteHandle interface language', () => {
  it('renders an admin path in the negotiated interface language', async () => {
    const { event, response } = await run({
      path: '/admin/pages',
      acceptLanguage: 'pl'
    });
    await expect(response.text()).resolves.toBe('<html lang="pl" dir="ltr">');
    expect(event.locals.interfaceLanguage).toBe('pl');
  });

  it('lets a saved choice win on admin paths, including /admin itself', async () => {
    const { event, response } = await run({
      path: '/admin',
      acceptLanguage: 'pl',
      savedChoice: 'de'
    });
    await expect(response.text()).resolves.toBe('<html lang="de" dir="ltr">');
    expect(event.locals.interfaceLanguage).toBe('de');
  });

  it('keeps a public page in its content locale', async () => {
    const { event, response } = await run({
      path: '/pl/strona',
      locale: 'pl',
      acceptLanguage: 'de'
    });
    await expect(response.text()).resolves.toBe('<html lang="pl" dir="ltr">');
    expect(event.locals.interfaceLanguage).toBe('de');
    expect(event.locals.siteLocale).toEqual({ code: 'pl', direction: 'ltr' });
  });

  it('keeps the default locale on a public page without a locale, whatever the interface language', async () => {
    const { event, response } = await run({
      path: '/',
      acceptLanguage: 'pl'
    });
    await expect(response.text()).resolves.toBe('<html lang="en" dir="ltr">');
    expect(event.locals.interfaceLanguage).toBe('pl');
  });

  it('carries the interface language in locals on every request', async () => {
    for (const path of ['/healthz', '/api/v1/openapi.json', '/en/about']) {
      const { event } = await run({ path, acceptLanguage: 'pl;q=0.8' });
      expect(event.locals.interfaceLanguage).toBe('pl');
    }
  });
});
