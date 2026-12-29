import { createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { storedScopeList } from './oauth-grants';
import {
  API_SCOPES,
  filterApiScopesForRole,
  isAdministratorApiScope,
  isApiScope
} from './scopes';
import { effectiveUserAccess } from './user-access';

/**
 * Carries the client's own request through the signed authorisation query, so
 * the consent screen can mark it. It informs the person and grants nothing.
 */
export const ASKED_SCOPE_PARAMETER = 'carlina_asked_scope';

/**
 * Sent by a consent screen that shows the whole offer and starts with only
 * everyday scopes ticked. A site's own screen may tick whatever the request
 * lists, and a client may ask for everything. Without this header a consent
 * therefore covers only what the client asked for, and no administrator scope.
 */
export const PERSON_CHOSE_SCOPES_HEADER = 'x-carlina-person-chose-scopes';

const scopeList = (value: string | undefined): string[] => [
  ...new Set((value ?? '').split(/\s+/).filter(Boolean))
];

export interface OAuthScopeOfferInput {
  /** The scope the request carries now. */
  readonly scope: string | undefined;
  /** The client's own request, once an earlier pass has recorded it. */
  readonly askedScope: string | undefined;
  /** What the signed-in person has already granted this client. */
  readonly grantedScopes: readonly string[] | undefined;
  /** The request insists on the consent screen (`prompt=consent`). */
  readonly consentRequired: boolean;
  /** The client registered for refresh tokens. */
  readonly mayRefresh: boolean;
}

/**
 * The person decides what a client gets, not the client's request. A first
 * authorisation therefore offers every scope, and a client that asks for no
 * more than it already holds keeps the whole grant without asking again.
 *
 * The provider runs this again after sign-in and after consent. By then the
 * request carries what the person chose, which the grant covers, so the choice
 * stands.
 */
export function offerOAuthScopes(input: OAuthScopeOfferInput): {
  readonly scope: string;
  readonly askedScope: string;
} {
  const requested = scopeList(input.scope);
  const asked =
    input.askedScope === undefined ? requested : scopeList(input.askedScope);
  const askedScope = asked.join(' ');
  const granted = input.grantedScopes ?? [];
  const covered = (scopes: readonly string[]) =>
    scopes.every((scope) => granted.includes(scope));
  if (
    granted.length > 0 &&
    !input.consentRequired &&
    (covered(requested) || covered(asked))
  )
    return { scope: granted.join(' '), askedScope };
  // Unknown scopes stay in the request, so the provider still refuses them.
  return {
    scope: [
      ...new Set([
        ...requested,
        ...API_SCOPES,
        ...(input.mayRefresh ? ['offline_access'] : [])
      ])
    ].join(' '),
    askedScope
  };
}

const parameter = (value: unknown) =>
  typeof value === 'string' ? value : undefined;

export interface OAuthConsentLimitInput {
  /** The scope the screen sent; absent means everything the request lists. */
  readonly scope: string | undefined;
  /** The signed authorisation request the screen answered. */
  readonly oauthQuery: string;
  readonly personChose: boolean;
  readonly isAdmin: boolean;
  readonly canPublish: boolean;
}

/** The scopes a consent may record: what was chosen, within the role. */
export function limitOAuthConsent(input: OAuthConsentLimitInput): string {
  const request = new URLSearchParams(input.oauthQuery);
  const offered = scopeList(request.get('scope') ?? undefined);
  const named = scopeList(request.get(ASKED_SCOPE_PARAMETER) ?? undefined);
  const asked = named.length > 0 ? named : offered;
  const chosen = input.scope === undefined ? asked : scopeList(input.scope);
  const allowed: readonly string[] = filterApiScopesForRole(API_SCOPES, input);
  return chosen
    .filter(
      (scope) =>
        input.personChose ||
        (asked.includes(scope) && !isAdministratorApiScope(scope))
    )
    .filter((scope) => !isApiScope(scope) || allowed.includes(scope))
    .join(' ');
}

const limitConsent = async (
  ctx: Parameters<Parameters<typeof createAuthMiddleware>[0]>[0]
) => {
  const body = ctx.body as Record<string, unknown> | undefined;
  const oauthQuery = parameter(body?.oauth_query);
  if (body?.accept !== true || oauthQuery === undefined) return;
  // The provider refuses a malformed scope; it must not pass as an absent one.
  if (body.scope !== undefined && typeof body.scope !== 'string') return;
  const session = await getSessionFromCtx(ctx);
  if (!session) return;
  const { role, banned, banExpires } = session.user as {
    role?: string | null;
    banned?: boolean | null;
    banExpires?: Date | null;
  };
  const access = effectiveUserAccess(
    role ?? null,
    banned ?? null,
    banExpires ?? null,
    new Date()
  );
  return {
    context: {
      body: {
        ...body,
        scope: limitOAuthConsent({
          scope: parameter(body.scope),
          oauthQuery,
          personChose: ctx.headers?.get(PERSON_CHOSE_SCOPES_HEADER) === '1',
          isAdmin: access.isAdmin,
          canPublish: access.canPublish
        })
      }
    }
  };
};

/**
 * An app may repeat its earlier scopes when it renews its access, and the
 * provider would hold it to them: a permission added since would never arrive,
 * and one removed since would end the connection. Without the list, the new
 * token follows the refresh token, which follows what the person granted.
 */
const renewWholeGrant = (body: unknown) => {
  if (!body || typeof body !== 'object') return;
  const request = body as Record<string, unknown>;
  // A hook can only merge into the request, so the field is removed in place.
  if (request.grant_type === 'refresh_token') delete request.scope;
};

/**
 * Applies {@link offerOAuthScopes} before the provider reads an authorisation
 * request, {@link limitOAuthConsent} before it records a consent, and
 * {@link renewWholeGrant} before it renews a token.
 */
export const offerEveryOAuthScope = createAuthMiddleware(async (ctx) => {
  if (ctx.path === '/oauth2/token') return renewWholeGrant(ctx.body);
  if (ctx.path === '/oauth2/consent') return limitConsent(ctx);
  if (ctx.path !== '/oauth2/authorize') return;
  // A client may post its request; the provider's own passes use the query.
  const source = parameter(ctx.query?.client_id) ? 'query' : 'body';
  const request = (source === 'query' ? ctx.query : ctx.body) as
    Record<string, unknown> | undefined;
  const clientId = parameter(request?.client_id);
  if (!request || !clientId) return;

  const client = await ctx.context.adapter.findOne<{
    disabled?: boolean | null;
    skipConsent?: boolean | null;
    scopes?: unknown;
    grantTypes?: unknown;
  }>({
    model: 'oauthClient',
    where: [{ field: 'clientId', value: clientId }]
  });
  // Nobody chooses the scopes of a client that skips consent, so its own
  // request and registration remain its limit.
  if (!client || client.disabled || client.skipConsent) return;

  const session = await getSessionFromCtx(ctx);
  const consent = session
    ? await ctx.context.adapter.findOne<{ scopes?: unknown }>({
        model: 'oauthConsent',
        where: [
          { field: 'clientId', value: clientId },
          { field: 'userId', value: session.user.id }
        ]
      })
    : null;
  const offer = offerOAuthScopes({
    scope: parameter(request.scope),
    askedScope: parameter(request[ASKED_SCOPE_PARAMETER]),
    grantedScopes: consent ? storedScopeList(consent.scopes) : undefined,
    consentRequired: (parameter(request.prompt) ?? '')
      .split(/\s+/)
      .includes('consent'),
    mayRefresh: storedScopeList(client.grantTypes).includes('refresh_token')
  });

  // A client may have registered for fewer scopes than the person can grant.
  // Registration is open to every scope, so the list it named is no safeguard.
  const registered = storedScopeList(client.scopes);
  const missing = offer.scope
    .split(' ')
    .filter(
      (scope) =>
        !registered.includes(scope) &&
        (scope === 'offline_access' ||
          (API_SCOPES as readonly string[]).includes(scope))
    );
  if (registered.length > 0 && missing.length > 0)
    await ctx.context.adapter.update({
      model: 'oauthClient',
      where: [{ field: 'clientId', value: clientId }],
      update: { scopes: [...registered, ...missing] }
    });

  return {
    context: {
      [source]: {
        ...request,
        scope: offer.scope,
        [ASKED_SCOPE_PARAMETER]: offer.askedScope
      }
    }
  };
});
