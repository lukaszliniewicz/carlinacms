import type { OperationContext } from './context';

/**
 * The administrator facts a module operation adapter audits.
 *
 * Modules keep their own actor record shape: Booking reads `userId`, Payments
 * and Calendar rename it to `actorId`, and some records add the MCP credential
 * and operator attestation. This is the shared source for all of them.
 */
export interface AdminOperationActor {
  readonly surface: 'admin' | 'mcp';
  readonly userId: string;
  readonly ipAddress: string;
  /** API credential that acted; present only for an MCP API principal. */
  readonly credentialId?: string;
  /** Set when the MCP call passed the operator attestation check. */
  readonly operatorAttested?: true;
}

export interface AdminOperationActorOptions {
  /** Error thrown when the call is not an authenticated administrator. */
  readonly message: string;
  /** Rejects an administrator id the module's actor contract will not take. */
  readonly validUserId?: (value: unknown) => boolean;
  /** Rejects an MCP credential id the module will not record; without it the credential is recorded as-is. */
  readonly validCredentialId?: (value: unknown) => boolean;
}

/**
 * Resolve the administrator facts for one operation call.
 *
 * A module accepts its administrator on the admin surface with a staff
 * principal, and over MCP with an API principal. The caller keeps its own
 * denial message and any id validation its actor contract requires, then maps
 * these facts into its actor record.
 */
export function adminOperationActor(
  context: OperationContext,
  options: AdminOperationActorOptions
): AdminOperationActor {
  const denied = (): never => {
    throw new Error(options.message);
  };
  if (
    !context ||
    typeof context !== 'object' ||
    !context.principal ||
    typeof context.principal !== 'object'
  ) {
    return denied();
  }
  const principal = context.principal;
  const surface =
    context.surface === 'admin' &&
    principal.kind === 'staff' &&
    principal.isAdmin === true
      ? ('admin' as const)
      : context.surface === 'mcp' &&
          principal.kind === 'api' &&
          principal.isAdmin === true
        ? ('mcp' as const)
        : undefined;
  if (!surface) return denied();
  const actorPrincipal =
    principal.kind === 'staff' || principal.kind === 'api'
      ? principal
      : denied();
  if (options.validUserId && !options.validUserId(actorPrincipal.userId))
    return denied();
  const credentialId =
    actorPrincipal.kind === 'api' ? actorPrincipal.credentialId : undefined;
  return {
    surface,
    userId: actorPrincipal.userId,
    ipAddress: actorPrincipal.ipAddress,
    ...(surface === 'mcp' &&
    credentialId !== undefined &&
    (!options.validCredentialId || options.validCredentialId(credentialId))
      ? { credentialId }
      : {}),
    ...(context.surface === 'mcp' && context.operatorAttested === true
      ? { operatorAttested: true as const }
      : {})
  };
}
