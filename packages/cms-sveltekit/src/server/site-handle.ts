import { and, eq } from 'drizzle-orm';
import type { RequestEvent } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import {
  PASSWORD_CHANGE_PATH,
  passwordChangeRestrictedRequest
} from '@carlinacms/sveltekit/auth/user-provisioning';
import { createEditorSessionUnavailableResponse } from '@carlinacms/sveltekit/server/auth-session';
import {
  refuseCrossSiteRequest,
  trustedOriginSet
} from '@carlinacms/sveltekit/server/cross-site-requests';
import { db, pool } from '@carlinacms/sveltekit/server/db';
import { redirects } from '@carlinacms/sveltekit/server/db/schema/core';
import {
  editorSessionFailureAffectsRequest,
  shouldLoadEditorSession
} from '@carlinacms/sveltekit/server/edit-mode';
import { resolveInterfaceLanguage } from '@carlinacms/sveltekit/server/interface-language';
import {
  getDefaultSiteLocale,
  getSiteLocale
} from '@carlinacms/sveltekit/server/locale';
import {
  contentSecurityPolicySources,
  siteContentSecurityPolicy,
  sitePermissionsPolicy
} from '@carlinacms/sveltekit/server/security-headers';
import { applyResponsePrivacyPolicy } from '@carlinacms/sveltekit/server/response-policy';
import { withRequestCache } from '@carlinacms/sveltekit/server/request-cache';
import { validateRuntimeConfiguration } from '@carlinacms/sveltekit/server/runtime-config';
import {
  invalidateServerCache,
  memoizeServer
} from '@carlinacms/sveltekit/server/server-cache';
import { mustChangeTemporaryPassword } from '@carlinacms/sveltekit/server/user-provisioning';
import {
  inlineWorkersSettled,
  startInlineWorkers,
  stopInlineWorkers
} from '@carlinacms/sveltekit/server/site-workers';

type SiteHandleAuthHandler = Parameters<typeof svelteKitHandler>[0]['auth'];

export interface SiteHandleAuth extends SiteHandleAuthHandler {
  readonly api: {
    getSession(input: { headers: Headers }): Promise<{
      session: NonNullable<App.Locals['session']>;
      user: NonNullable<App.Locals['user']>;
    } | null>;
  };
}

export interface SiteHandleOptions {
  /** The site's Better Auth instance, as passed to `svelteKitHandler`. */
  readonly auth: SiteHandleAuth;
  /** `building` from `$app/environment`. The engine does not import SvelteKit's virtual modules. */
  readonly building: boolean;
  /** CSP `form-action` sources for a request path. Default: `() => "'self'"`. */
  readonly formActionSources?: (pathname: string) => string;
  /**
   * Extra Content-Security-Policy sources, for example a map's tile origin.
   * Each is an exact `https` origin; the engine appends them to its own
   * `img-src` and `connect-src` sources.
   */
  readonly contentSecurityPolicy?: {
    readonly imageSources?: readonly string[];
    readonly connectSources?: readonly string[];
  };
  /**
   * Other origins whose pages may submit forms to this site, for example
   * `https://payments.example`. It takes the place of SvelteKit's
   * `csrf.trustedOrigins`, which `carlinaCmsCsrf` sets to `*`. Default: none.
   */
  readonly trustedOrigins?: readonly string[];
  /**
   * Answers a request before database redirects, the editor session and
   * routing, for example retired URLs. Return `undefined` to continue. The
   * response is returned as it is, like a database redirect.
   */
  readonly intercept?: (
    event: RequestEvent
  ) => Response | undefined | Promise<Response | undefined>;
  /**
   * Whether the request may be answered from the redirects table. Default:
   * GET or HEAD, `Accept` contains `text/html`, and the path does not start
   * with `/admin`, `/api/` or `/media/`.
   */
  readonly redirectLookup?: (event: RequestEvent) => boolean;
}

let shutdownRegistered = false;

function registerShutdownHook() {
  if (shutdownRegistered || !pool) return;
  shutdownRegistered = true;
  const databasePool = pool;
  const closePool = () => {
    void databasePool.end().catch((cause) => {
      console.error('Unable to close the database pool.', cause);
    });
  };
  process.once('sveltekit:shutdown', () => {
    // Inline workers finish the job in hand before the pool they use closes.
    const stopping = stopInlineWorkers();
    if (!stopping) return closePool();
    void stopping
      .then(async ({ unfinished }) => {
        if (unfinished.length) {
          // Closing the pool under a job would fail its last write and run
          // it again; the process manager's stop timeout is the backstop.
          console.error(
            `Inline workers still finishing their jobs at shutdown: ${unfinished.join(', ')}. The database pool closes when they finish.`
          );
          await inlineWorkersSettled();
        }
      })
      .finally(closePool);
  });
}

const findRedirect = (pathname: string) =>
  memoizeServer(`redirect:${pathname}`, 15_000, async () => {
    if (!db) return undefined;
    const [mapping] = await db
      .select()
      .from(redirects)
      .where(and(eq(redirects.fromPath, pathname), eq(redirects.active, true)))
      .limit(1);
    return mapping;
  });

const defaultRedirectLookup = (event: RequestEvent) =>
  ['GET', 'HEAD'].includes(event.request.method) &&
  (event.request.headers.get('accept') ?? '').includes('text/html') &&
  !event.url.pathname.startsWith('/admin') &&
  !event.url.pathname.startsWith('/api/') &&
  !event.url.pathname.startsWith('/media/');

export function createSiteHandle(options: SiteHandleOptions): Handle {
  const {
    auth,
    building,
    formActionSources = () => "'self'",
    contentSecurityPolicy,
    trustedOrigins,
    intercept,
    redirectLookup = defaultRedirectLookup
  } = options;

  // Built and validated once, so a malformed option fails at composition
  // rather than on the first request.
  const imageSources = contentSecurityPolicySources(
    'createSiteHandle option "contentSecurityPolicy.imageSources"',
    contentSecurityPolicy?.imageSources
  );
  const connectSources = contentSecurityPolicySources(
    'createSiteHandle option "contentSecurityPolicy.connectSources"',
    contentSecurityPolicy?.connectSources
  );
  const formOrigins = trustedOriginSet(trustedOrigins);

  if (!building) {
    registerShutdownHook();
    // Only the web process creates the handle, so worker scripts that import
    // the site's registration never start inline workers.
    startInlineWorkers();
  }

  const handleRequest: Handle = async ({ event, resolve }) => {
    // First, as SvelteKit's own check is: nothing may read or write for a
    // request another site's page sent.
    const refused = refuseCrossSiteRequest(
      event.request,
      event.url,
      formOrigins
    );
    if (refused) return refused;

    if (event.url.pathname !== '/healthz') {
      validateRuntimeConfiguration();
    }
    event.locals.session = null;
    event.locals.user = null;
    event.locals.passwordChangeRequired = false;
    event.locals.interfaceLanguage = resolveInterfaceLanguage(event);
    event.locals.siteLocale = event.params.locale
      ? await getSiteLocale(event.params.locale)
      : undefined;

    const intercepted = await intercept?.(event);
    if (intercepted) return intercepted;

    let passwordGateResponse: Response | undefined;
    let sessionUnavailableResponse: Response | undefined;
    const cookieHeader = event.request.headers.get('cookie') ?? '';
    // A prerendered page has no query string, and both SvelteKit majors throw
    // when url.search or url.searchParams is read while prerendering.
    const search = building ? '' : event.url.search;
    const editMode = building ? null : event.url.searchParams.get('edit');

    if (process.env.DATABASE_URL) {
      try {
        if (db && redirectLookup(event)) {
          const mapping = await findRedirect(event.url.pathname);
          if (mapping && mapping.toPath !== event.url.pathname) {
            const location = new URL(mapping.toPath, event.url.origin);
            location.search = search;
            return new Response(null, {
              status: [301, 302, 307].includes(mapping.statusCode)
                ? (mapping.statusCode as 301 | 302 | 307)
                : 308,
              headers: {
                Location: location.toString(),
                // Browsers keep a permanent redirect indefinitely unless told
                // otherwise. A page move can be undone, and the default
                // lookup answers only HTML requests, so no cache may reuse
                // this answer.
                'Cache-Control': 'no-store',
                ...(process.env.STAGING_NOINDEX === 'true'
                  ? { 'X-Robots-Tag': 'noindex, nofollow' }
                  : {})
              }
            });
          }
        }

        const mayHaveEditorSession = shouldLoadEditorSession(
          event.url.pathname,
          cookieHeader,
          editMode
        );
        if (mayHaveEditorSession) {
          const current = await auth.api.getSession({
            headers: event.request.headers
          });
          if (current) {
            event.locals.session = current.session;
            event.locals.user = current.user;
            event.locals.passwordChangeRequired =
              await mustChangeTemporaryPassword(current.user.id);
            if (
              event.locals.passwordChangeRequired &&
              passwordChangeRestrictedRequest(
                event.url.pathname,
                cookieHeader,
                editMode
              )
            ) {
              const htmlRequest =
                ['GET', 'HEAD'].includes(event.request.method) &&
                (event.request.headers.get('accept') ?? '').includes(
                  'text/html'
                );
              passwordGateResponse = htmlRequest
                ? new Response(null, {
                    status: 303,
                    headers: { Location: PASSWORD_CHANGE_PATH }
                  })
                : Response.json(
                    {
                      error:
                        'Change the temporary password before using the editor.',
                      passwordChangeRequired: true
                    },
                    { status: 403 }
                  );
            }
          }
        }
      } catch (cause) {
        console.error('Unable to read the site editor session.', cause);
        if (
          editorSessionFailureAffectsRequest(
            event.url.pathname,
            cookieHeader,
            editMode
          )
        ) {
          sessionUnavailableResponse = createEditorSessionUnavailableResponse(
            event.request
          );
        }
      }
    }

    const response =
      sessionUnavailableResponse ??
      passwordGateResponse ??
      (await svelteKitHandler({
        event,
        resolve: async (requestEvent) => {
          const pathname = requestEvent.url.pathname;
          const outsideAdmin =
            pathname !== '/admin' && !pathname.startsWith('/admin/');
          // The root, the not-found page and error pages belong to no locale
          // route; they take the site's default locale, not a fixed language.
          // Only an HTML response reads it, and it is read once.
          let defaultLocale:
            ReturnType<typeof getDefaultSiteLocale> | undefined;
          return resolve(requestEvent, {
            transformPageChunk: async ({ html }) => {
              if (!outsideAdmin) {
                return html
                  .replace(
                    '%lang%',
                    requestEvent.locals.interfaceLanguage ??
                      resolveInterfaceLanguage(requestEvent)
                  )
                  .replace('%dir%', 'ltr');
              }
              const locale =
                requestEvent.locals.siteLocale ??
                (await (defaultLocale ??= getDefaultSiteLocale()));
              return html
                .replace('%lang%', locale.code)
                .replace('%dir%', locale.direction);
            }
          });
        },
        auth,
        building
      }));

    if (
      response.status < 400 &&
      !['GET', 'HEAD', 'OPTIONS'].includes(event.request.method) &&
      !event.url.pathname.startsWith('/api/mcp') &&
      ['/admin', '/api/admin', '/api/v1'].some((prefix) =>
        event.url.pathname.startsWith(prefix)
      )
    ) {
      invalidateServerCache();
    }

    response.headers.set('X-Content-Type-Options', 'nosniff');
    applyResponsePrivacyPolicy(
      response,
      process.env.STAGING_NOINDEX === 'true'
    );
    response.headers.set('Permissions-Policy', sitePermissionsPolicy);
    response.headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    // A route that set its own policy keeps it: the media route sandboxes
    // SVG files, and the site policy would let their scripts run.
    if (!response.headers.has('Content-Security-Policy')) {
      response.headers.set(
        'Content-Security-Policy',
        siteContentSecurityPolicy({
          imageSources,
          connectSources,
          formAction: formActionSources(event.url.pathname)
        })
      );
    }
    if (event.url.pathname.startsWith('/admin')) {
      response.headers.set('Cache-Control', 'private, no-store');
    }
    return response;
  };

  return async (input) =>
    await withRequestCache(async () => await handleRequest(input));
}
