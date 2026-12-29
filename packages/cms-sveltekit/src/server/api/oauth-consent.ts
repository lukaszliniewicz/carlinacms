import {
  DEFAULT_AGENT_SCOPES,
  isAdministratorApiScope,
  isApiScope,
  type ApiScope
} from './scopes';

export interface OAuthConsentProjectionInput {
  /** Every scope on offer, from the signed authorisation request. */
  readonly requestedScope: string | null | undefined;
  /** What the client itself asked for; omitted means everything on offer. */
  readonly askedScope?: string | null;
  /** What the person granted this client before, if anything. */
  readonly grantedScopes?: readonly string[];
  readonly clientUri: string | null | undefined;
  readonly isAdmin: boolean;
  /** Publisher capability; omitted means "same as isAdmin". */
  readonly canPublish?: boolean;
}

export interface OAuthConsentProjection {
  readonly requestedScopes: readonly (ApiScope | 'offline_access')[];
  /**
   * The scopes the screen ticks at first: what the person granted before, or
   * the everyday content work the client asked for and staying signed in. The
   * person ticks anything else deliberately.
   */
  readonly preselectedScopes: readonly (ApiScope | 'offline_access')[];
  /** Scopes to mark as asked for; empty when the client asked for them all. */
  readonly askedScopes: readonly (ApiScope | 'offline_access')[];
  readonly privilegedWithheld: boolean;
  readonly clientUri: string | null;
}

function publicClientUri(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
      ? parsed.href
      : null;
  } catch {
    return null;
  }
}

/** Shared, private-safe projection used by every OAuth consent mount. */
export function projectOAuthConsent(
  input: OAuthConsentProjectionInput
): OAuthConsentProjection {
  const canPublish = input.canPublish ?? input.isAdmin;
  const scopeAllowed = (scope: string): boolean =>
    scope === 'offline_access' ||
    !isAdministratorApiScope(scope) ||
    input.isAdmin ||
    (canPublish && scope === 'content:publish');
  const requested = (input.requestedScope ?? '').split(/\s+/);
  const named = (input.askedScope ?? '').split(/\s+/).filter(Boolean);
  // A client that names no scope leaves the choice open.
  const asked = named.length > 0 ? named : requested;
  const allowedScopes = [
    ...new Set(
      requested
        .filter(
          (scope): scope is ApiScope | 'offline_access' =>
            scope === 'offline_access' || isApiScope(scope)
        )
        .filter(scopeAllowed)
    )
  ];
  const preselectedScopes = allowedScopes.filter((scope) =>
    input.grantedScopes
      ? input.grantedScopes.includes(scope)
      : scope === 'offline_access' ||
        (DEFAULT_AGENT_SCOPES.includes(scope) && asked.includes(scope))
  );
  const askedScopes = allowedScopes.filter((scope) => asked.includes(scope));
  // What starts ticked comes first, then what the client asked for, so neither
  // hides far down the list.
  const requestedScopes = [
    ...new Set([...preselectedScopes, ...askedScopes, ...allowedScopes])
  ];
  return Object.freeze({
    requestedScopes: Object.freeze(requestedScopes),
    preselectedScopes: Object.freeze(preselectedScopes),
    askedScopes: Object.freeze(
      allowedScopes.every(
        (scope) => scope === 'offline_access' || asked.includes(scope)
      )
        ? []
        : askedScopes
    ),
    privilegedWithheld: asked.some(
      (scope) =>
        isApiScope(scope) &&
        isAdministratorApiScope(scope) &&
        !scopeAllowed(scope)
    ),
    clientUri: publicClientUri(input.clientUri)
  });
}
