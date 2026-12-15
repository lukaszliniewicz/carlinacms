import { isAdministratorApiScope, isApiScope, type ApiScope } from './scopes';

export interface OAuthConsentProjectionInput {
  readonly requestedScope: string | null | undefined;
  readonly clientUri: string | null | undefined;
  readonly isAdmin: boolean;
  /** Publisher capability; omitted means "same as isAdmin". */
  readonly canPublish?: boolean;
}

export interface OAuthConsentProjection {
  readonly requestedScopes: readonly (ApiScope | 'offline_access')[];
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
  const requestedScopes = [
    ...new Set(
      requested
        .filter(
          (scope): scope is ApiScope | 'offline_access' =>
            scope === 'offline_access' || isApiScope(scope)
        )
        .filter(scopeAllowed)
    )
  ];
  return Object.freeze({
    requestedScopes: Object.freeze(requestedScopes),
    privilegedWithheld: requested.some(
      (scope) =>
        isApiScope(scope) &&
        isAdministratorApiScope(scope) &&
        !scopeAllowed(scope)
    ),
    clientUri: publicClientUri(input.clientUri)
  });
}
