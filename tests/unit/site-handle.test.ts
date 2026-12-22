import type { RequestEvent } from '@sveltejs/kit';
import type { Handle } from '@carlinacms/sveltekit/kit-compat';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SiteHandleAuth } from '@carlinacms/sveltekit/server/site-handle';

const fixture = vi.hoisted(() => {
  const state = {
    status: 200,
    pageHtml: '<html lang="%lang%" dir="%dir%">',
    redirectRows: [] as unknown[][],
    selectCalls: 0,
    invalidateCalls: 0,
    validateCalls: 0,
    editorSessionAllowed: false,
    sessionFailureAffects: false,
    passwordRequired: false,
    passwordRestricted: false,
    session: null as unknown,
    sessionReads: 0,
    defaultLocale: { code: 'en', direction: 'ltr' }
  };
  const redirectBuilder = {
    from: () => redirectBuilder,
    where: () => redirectBuilder,
    limit: async () => state.redirectRows.shift() ?? []
  };
  const db = {
    select: () => {
      state.selectCalls += 1;
      return redirectBuilder;
    }
  };
  const pool = { end: vi.fn(async () => undefined) };
  const auth = {
    handler: vi.fn(async () => new Response(null)),
    options: {},
    api: {
      getSession: vi.fn(async () => {
        state.sessionReads += 1;
        return state.session;
      })
    }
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
  shouldLoadEditorSession: () => fixture.state.editorSessionAllowed,
  editorSessionFailureAffectsRequest: () => fixture.state.sessionFailureAffects
}));
vi.mock('@carlinacms/sveltekit/server/auth-session', () => ({
  createEditorSessionUnavailableResponse: vi.fn(
    () =>
      new Response(null, {
        status: 503,
        headers: { 'x-editor-session': 'unavailable' }
      })
  )
}));
vi.mock('@carlinacms/sveltekit/server/user-provisioning', () => ({
  mustChangeTemporaryPassword: vi.fn(async () => fixture.state.passwordRequired)
}));
vi.mock('@carlinacms/sveltekit/auth/user-provisioning', () => ({
  PASSWORD_CHANGE_PATH: '/admin/change-password',
  passwordChangeRestrictedRequest: () => fixture.state.passwordRestricted
}));
vi.mock('@carlinacms/sveltekit/server/runtime-config', () => ({
  validateRuntimeConfiguration: vi.fn(() => {
    fixture.state.validateCalls += 1;
  })
}));
vi.mock('@carlinacms/sveltekit/server/locale', () => ({
  getDefaultSiteLocale: vi.fn(async () => fixture.state.defaultLocale),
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
  invalidateServerCache: vi.fn(() => {
    fixture.state.invalidateCalls += 1;
  })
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

/** The engine's CSP header, which must not change when the option is absent. */
const baseCsp =
  "default-src 'self'; img-src 'self' data:; font-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; worker-src 'self' blob:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'";

interface EventOptions {
  path?: string;
  method?: string;
  accept?: string;
  cookie?: string;
  edit?: string;
  locale?: string;
  /** Default: the site's own origin, as a browser sends it. */
  origin?: string;
  /** Shadow the query getters with the error SvelteKit throws while prerendering. */
  prerendering?: boolean;
}

function createEvent({
  path = '/',
  method = 'GET',
  accept = 'text/html',
  cookie,
  edit,
  locale,
  origin = 'http://localhost:4173',
  prerendering = false
}: EventOptions = {}) {
  const url = new URL(path, 'http://localhost:4173');
  if (edit) url.searchParams.set('edit', edit);
  const headers = new Headers({ accept });
  if (cookie) headers.set('cookie', cookie);
  if (method !== 'GET' && method !== 'HEAD') headers.set('origin', origin);
  const request = new Request(url, { method, headers });
  if (prerendering) {
    for (const name of ['search', 'searchParams'] as const) {
      Object.defineProperty(url, name, {
        configurable: true,
        get() {
          throw new Error(`Cannot access url.${name} during prerendering`);
        }
      });
    }
  }
  return {
    url,
    request,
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
        : fixture.state.pageHtml,
      { status: fixture.state.status }
    )
);

type Resolve = Parameters<Handle>[0]['resolve'];

async function run(
  options: EventOptions = {},
  handleOptions: Partial<Parameters<typeof createSiteHandle>[0]> = {}
) {
  const event = createEvent(options);
  const handle = createSiteHandle({
    auth,
    building: false,
    ...handleOptions
  });
  const response = await handle({
    event,
    resolve: resolve as unknown as Resolve
  });
  return { event, response };
}

beforeEach(() => {
  process.env.DATABASE_URL = 'mysql://localhost/carlinacms';
  delete process.env.STAGING_NOINDEX;
  fixture.state.status = 200;
  fixture.state.pageHtml = '<html lang="%lang%" dir="%dir%">';
  fixture.state.redirectRows = [];
  fixture.state.selectCalls = 0;
  fixture.state.invalidateCalls = 0;
  fixture.state.validateCalls = 0;
  fixture.state.editorSessionAllowed = false;
  fixture.state.sessionFailureAffects = false;
  fixture.state.passwordRequired = false;
  fixture.state.passwordRestricted = false;
  fixture.state.session = null;
  fixture.state.sessionReads = 0;
  fixture.state.defaultLocale = { code: 'en', direction: 'ltr' };
  resolve.mockClear();
});

afterEach(() => {
  delete process.env.DATABASE_URL;
  delete process.env.STAGING_NOINDEX;
  vi.restoreAllMocks();
});

describe('createSiteHandle', () => {
  it('does not register the shutdown hook while building', () => {
    const before = process.listenerCount('sveltekit:shutdown');
    createSiteHandle({ auth, building: true });
    expect(process.listenerCount('sveltekit:shutdown')).toBe(before);
  });

  it('does not read the query string while prerendering', async () => {
    // Both majors throw when url.search or url.searchParams is read during
    // prerendering. A prerender is a build, and it may still have a database.
    fixture.state.editorSessionAllowed = true;
    const session = await run(
      { path: '/page', prerendering: true },
      { building: true }
    );
    expect(session.response.status).toBe(200);
    expect(fixture.state.sessionReads).toBe(1);

    fixture.state.redirectRows = [
      [{ toPath: '/new', statusCode: 302, active: true }]
    ];
    const redirected = await run(
      { path: '/old', prerendering: true },
      { building: true }
    );
    expect(redirected.response.status).toBe(302);
    expect(redirected.response.headers.get('Location')).toBe(
      'http://localhost:4173/new'
    );
  });

  it('initialises request locals and validates configuration except on /healthz', async () => {
    const { event } = await run();
    expect(fixture.state.validateCalls).toBe(1);
    expect(event.locals.session).toBeNull();
    expect(event.locals.user).toBeNull();
    expect(event.locals.passwordChangeRequired).toBe(false);
    expect(event.locals.siteLocale).toBeUndefined();

    const healthz = await run({ path: '/healthz' });
    expect(fixture.state.validateCalls).toBe(1);
    expect(healthz.response.status).toBe(200);

    await run({ path: '/healthz/extended' });
    expect(fixture.state.validateCalls).toBe(2);

    const localized = await run({ locale: 'ar' });
    expect(localized.event.locals.siteLocale).toEqual({
      code: 'ar',
      direction: 'rtl'
    });
  });

  it('refuses a cross-site form before anything reads or answers it', async () => {
    fixture.state.editorSessionAllowed = true;
    const intercept = vi.fn(() => new Response('intercepted'));
    const { response } = await run(
      {
        path: '/admin/users',
        method: 'POST',
        cookie: 'session=1',
        origin: 'https://elsewhere.example'
      },
      { intercept }
    );
    expect(response.status).toBe(403);
    expect(intercept).not.toHaveBeenCalled();
    expect(resolve).not.toHaveBeenCalled();
    expect(fixture.state.sessionReads).toBe(0);
    expect(fixture.state.invalidateCalls).toBe(0);
  });

  it('accepts forms from a trusted origin and refuses a malformed one', async () => {
    const trustedOrigins = ['https://payments.example'];
    const { response } = await run(
      { path: '/return', method: 'POST', origin: trustedOrigins[0] },
      { trustedOrigins }
    );
    expect(response.status).toBe(200);
    expect(() =>
      createSiteHandle({ auth, building: true, trustedOrigins: ['*'] })
    ).toThrow(/trustedOrigins/u);
  });

  it('returns an intercept response before redirects and the editor session', async () => {
    fixture.state.redirectRows = [
      [{ toPath: '/new', statusCode: 301, active: true }]
    ];
    fixture.state.editorSessionAllowed = true;
    const intercept = vi.fn(() => new Response('retired', { status: 410 }));
    const { response } = await run({ path: '/old' }, { intercept });
    expect(response.status).toBe(410);
    await expect(response.text()).resolves.toBe('retired');
    expect(intercept).toHaveBeenCalledTimes(1);
    expect(fixture.state.selectCalls).toBe(0);
    expect(fixture.state.sessionReads).toBe(0);
  });

  it('continues when intercept returns undefined', async () => {
    const { response } = await run(
      { path: '/page' },
      { intercept: () => undefined }
    );
    expect(response.status).toBe(200);
  });

  it.each([301, 302, 307])(
    'answers a redirect with the stored %i status',
    async (statusCode) => {
      fixture.state.redirectRows = [
        [{ toPath: '/new', statusCode, active: true }]
      ];
      const { response } = await run({ path: '/old?keep=1' });
      expect(response.status).toBe(statusCode);
      expect(response.headers.get('Location')).toBe(
        'http://localhost:4173/new?keep=1'
      );
      expect(response.headers.has('X-Robots-Tag')).toBe(false);
    }
  );

  it('uses 308 for any other stored status', async () => {
    fixture.state.redirectRows = [
      [{ toPath: '/new', statusCode: 410, active: true }]
    ];
    const { response } = await run({ path: '/old' });
    expect(response.status).toBe(308);
  });

  it('adds the staging robots header to redirects', async () => {
    process.env.STAGING_NOINDEX = 'true';
    fixture.state.redirectRows = [
      [{ toPath: '/new', statusCode: 302, active: true }]
    ];
    const { response } = await run({ path: '/old' });
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
  });

  it('skips the redirect lookup for non-HTML requests', async () => {
    fixture.state.redirectRows = [
      [{ toPath: '/new', statusCode: 302, active: true }]
    ];
    const { response } = await run({
      path: '/old',
      accept: 'application/json'
    });
    expect(response.status).toBe(200);
    expect(fixture.state.selectCalls).toBe(0);
  });

  it('honours a custom redirect lookup', async () => {
    const custom = await run(
      { path: '/admin/page' },
      { redirectLookup: () => true }
    );
    expect(custom.response.status).toBe(200);
    expect(fixture.state.selectCalls).toBe(1);

    const skipped = await run(
      { path: '/old' },
      { redirectLookup: () => false }
    );
    expect(skipped.response.status).toBe(200);
    expect(fixture.state.selectCalls).toBe(1);
  });

  it('does not touch the database without DATABASE_URL', async () => {
    delete process.env.DATABASE_URL;
    fixture.state.editorSessionAllowed = true;
    fixture.state.redirectRows = [
      [{ toPath: '/new', statusCode: 302, active: true }]
    ];
    const { response } = await run({ path: '/old' });
    expect(response.status).toBe(200);
    expect(fixture.state.selectCalls).toBe(0);
    expect(fixture.state.sessionReads).toBe(0);
  });

  it('reads the editor session only when it may be signed in', async () => {
    await run({ path: '/page' });
    expect(fixture.state.sessionReads).toBe(0);

    fixture.state.editorSessionAllowed = true;
    await run({ path: '/page' });
    expect(fixture.state.sessionReads).toBe(1);
  });

  it('sends HTML password changes to the change page', async () => {
    fixture.state.editorSessionAllowed = true;
    fixture.state.passwordRequired = true;
    fixture.state.passwordRestricted = true;
    fixture.state.session = {
      session: { id: 'session-1' },
      user: { id: 'user-1' }
    };
    const { response } = await run({ path: '/admin/pages' });
    expect(response.status).toBe(303);
    expect(response.headers.get('Location')).toBe('/admin/change-password');
  });

  it('answers JSON password gates with 403', async () => {
    fixture.state.editorSessionAllowed = true;
    fixture.state.passwordRequired = true;
    fixture.state.passwordRestricted = true;
    fixture.state.session = {
      session: { id: 'session-1' },
      user: { id: 'user-1' }
    };
    const { response } = await run({
      path: '/api/admin/pages',
      accept: 'application/json'
    });
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      error: 'Change the temporary password before using the editor.',
      passwordChangeRequired: true
    });
  });

  it('returns the session unavailable response when a failure affects the request', async () => {
    fixture.state.editorSessionAllowed = true;
    fixture.state.sessionFailureAffects = true;
    fixture.auth.api.getSession.mockRejectedValueOnce(new Error('auth down'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { response } = await run({ path: '/admin/pages' });
    expect(response.status).toBe(503);
    expect(response.headers.get('x-editor-session')).toBe('unavailable');
    expect(spy).toHaveBeenCalledWith(
      'Unable to read the site editor session.',
      expect.any(Error)
    );
  });

  it('continues routing when a session failure does not affect the request', async () => {
    fixture.state.editorSessionAllowed = true;
    fixture.state.sessionFailureAffects = false;
    fixture.auth.api.getSession.mockRejectedValueOnce(new Error('auth down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { response } = await run({ path: '/page' });
    expect(response.status).toBe(200);
  });

  it('replaces the locale placeholders for the resolved site locale', async () => {
    const localized = await run({ path: '/pl', locale: 'pl' });
    await expect(localized.response.text()).resolves.toBe(
      '<html lang="pl" dir="ltr">'
    );

    const fallback = await run({ path: '/' });
    await expect(fallback.response.text()).resolves.toBe(
      '<html lang="en" dir="ltr">'
    );
  });

  it('uses the default locale for pages outside a locale route', async () => {
    fixture.state.defaultLocale = { code: 'ar', direction: 'rtl' };
    for (const path of ['/', '/not-found', '/missing']) {
      const { response } = await run({ path });
      await expect(response.text()).resolves.toBe('<html lang="ar" dir="rtl">');
    }
    const localized = await run({ path: '/pl', locale: 'pl' });
    await expect(localized.response.text()).resolves.toBe(
      '<html lang="pl" dir="ltr">'
    );
  });

  it.each([
    ['POST', '/admin/pages', 200, 1],
    ['POST', '/api/admin/pages', 200, 1],
    ['PUT', '/api/v1/pages', 200, 1],
    ['DELETE', '/admin/pages', 404, 0],
    ['GET', '/admin/pages', 200, 0],
    ['HEAD', '/admin/pages', 200, 0],
    ['OPTIONS', '/admin/pages', 200, 0],
    ['POST', '/api/mcp/rpc', 200, 0],
    ['POST', '/blog', 200, 0]
  ])(
    'invalidates the server cache for %s %s at %i only when expected',
    async (method, path, status, expected) => {
      fixture.state.status = status;
      await run({ path, method });
      expect(fixture.state.invalidateCalls).toBe(expected);
    }
  );

  it('sets the shared response and security headers', async () => {
    const { response } = await run({ path: '/page' });
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(response.headers.get('Referrer-Policy')).toBe(
      'strict-origin-when-cross-origin'
    );
    expect(response.headers.get('Permissions-Policy')).toBe(
      'camera=(), microphone=(), geolocation=()'
    );
    expect(response.headers.get('Cross-Origin-Opener-Policy')).toBe(
      'same-origin'
    );
    const csp = response.headers.get('Content-Security-Policy');
    expect(csp).toContain("worker-src 'self' blob:;");
    expect(csp).toContain("script-src 'self' 'unsafe-inline';");
    expect(csp).toMatch(/form-action 'self';/u);
    expect(csp).not.toMatch(/script-src[^;]*blob:/u);
    expect(response.headers.has('Cache-Control')).toBe(false);
  });

  it('sends a page response the headers a static site writes to _headers', async () => {
    const { staticHostHeaders } =
      await import('@carlinacms/sveltekit/server/security-headers');
    const parse = (file: string) => {
      const blocks = new Map<string, Map<string, string>>();
      let current: Map<string, string> | undefined;
      for (const line of file.split('\n')) {
        if (!line.trim()) continue;
        if (!line.startsWith(' ')) {
          current = new Map();
          blocks.set(line, current);
          continue;
        }
        const separator = line.indexOf(':');
        current?.set(
          line.slice(0, separator).trim(),
          line.slice(separator + 1).trim()
        );
      }
      return blocks;
    };
    for (const staging of [false, true]) {
      if (staging) process.env.STAGING_NOINDEX = 'true';
      const { response } = await run({ path: '/en/about' });
      const site = parse(staticHostHeaders({ stagingNoindex: staging }));
      const all = site.get('/*');
      expect(all?.size).toBe(staging ? 6 : 5);
      for (const [name, value] of all ?? []) {
        expect(response.headers.get(name)).toBe(value);
      }
      expect([...(site.get('/_app/immutable/*') ?? [])]).toEqual([
        ['Cache-Control', 'public, max-age=31536000, immutable']
      ]);
    }
    const sources = {
      imageSources: ['https://tile.openstreetmap.org'],
      connectSources: ['https://api.example']
    };
    delete process.env.STAGING_NOINDEX;
    const { response } = await run(
      { path: '/en' },
      { contentSecurityPolicy: sources }
    );
    expect(
      parse(staticHostHeaders(sources))
        .get('/*')
        ?.get('Content-Security-Policy')
    ).toBe(response.headers.get('Content-Security-Policy'));
  });

  it('adds staging noindex to the response privacy policy', async () => {
    process.env.STAGING_NOINDEX = 'true';
    const { response } = await run({ path: '/page' });
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
  });

  it("keeps a route's own Content-Security-Policy, such as a sandboxed SVG's", async () => {
    const svgPolicy =
      "default-src 'none'; script-src 'none'; object-src 'none'; base-uri 'none'; sandbox";
    resolve.mockImplementationOnce(
      async () =>
        new Response('<svg/>', {
          headers: {
            'content-type': 'image/svg+xml',
            'content-security-policy': svgPolicy
          }
        })
    );
    const { response } = await run({ path: '/media/logo-svg' });
    expect(response.headers.get('Content-Security-Policy')).toBe(svgPolicy);
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });

  it('keeps the CSP header byte-identical without extra sources', async () => {
    const { response } = await run({ path: '/page' });
    expect(response.headers.get('Content-Security-Policy')).toBe(baseCsp);
  });

  it('appends the extra CSP sources after the engine sources', async () => {
    const { response } = await run(
      { path: '/page' },
      {
        contentSecurityPolicy: {
          imageSources: ['https://tile.openstreetmap.org'],
          connectSources: ['https://tile.openstreetmap.org']
        }
      }
    );
    expect(response.headers.get('Content-Security-Policy')).toBe(
      baseCsp
        .replace(
          "img-src 'self' data:;",
          "img-src 'self' data: https://tile.openstreetmap.org;"
        )
        .replace(
          "connect-src 'self';",
          "connect-src 'self' https://tile.openstreetmap.org;"
        )
    );
  });

  it('keeps each list’s own order', async () => {
    const { response } = await run(
      { path: '/page' },
      {
        contentSecurityPolicy: {
          imageSources: ['https://tiles.example', 'https://images.example'],
          connectSources: ['https://images.example', 'https://tiles.example']
        }
      }
    );
    const csp = response.headers.get('Content-Security-Policy');
    expect(csp).toContain(
      "img-src 'self' data: https://tiles.example https://images.example;"
    );
    expect(csp).toContain(
      "connect-src 'self' https://images.example https://tiles.example;"
    );
  });

  it.each([
    'http://a.example',
    'https://a.example/',
    'https://a.example/path',
    '*.example.com',
    "https://a.example'",
    'https://a.example;',
    'https://user@a.example'
  ])('refuses the CSP source %s when the handle is created', (value) => {
    expect(() =>
      createSiteHandle({
        auth,
        building: true,
        contentSecurityPolicy: { imageSources: [value] }
      })
    ).toThrow('contentSecurityPolicy.imageSources');
    expect(() =>
      createSiteHandle({
        auth,
        building: true,
        contentSecurityPolicy: { connectSources: [value] }
      })
    ).toThrow('contentSecurityPolicy.connectSources');
  });

  it('refuses a CSP source repeated within one list', () => {
    expect(() =>
      createSiteHandle({
        auth,
        building: true,
        contentSecurityPolicy: {
          imageSources: ['https://a.example', 'https://a.example']
        }
      })
    ).toThrow('lists "https://a.example" more than once');
  });

  it('uses the form-action sources for the request path', async () => {
    const formActionSources = vi.fn((pathname: string) =>
      pathname.startsWith('/booking')
        ? "'self' https://checkout.stripe.com"
        : "'self'"
    );
    const { response } = await run(
      { path: '/booking/payment' },
      { formActionSources }
    );
    expect(formActionSources).toHaveBeenCalledWith('/booking/payment');
    expect(response.headers.get('Content-Security-Policy')).toContain(
      "form-action 'self' https://checkout.stripe.com;"
    );
  });

  it('marks admin responses as private and uncached', async () => {
    const { response } = await run({ path: '/admin/pages' });
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('registers one shutdown hook per process and closes the pool', () => {
    const before = process.listenerCount('sveltekit:shutdown');
    expect(before).toBe(1);
    createSiteHandle({ auth, building: false });
    createSiteHandle({ auth, building: true });
    expect(process.listenerCount('sveltekit:shutdown')).toBe(before);

    process.emit('sveltekit:shutdown');
    expect(fixture.pool.end).toHaveBeenCalledTimes(1);
    expect(process.listenerCount('sveltekit:shutdown')).toBe(0);
  });
});
