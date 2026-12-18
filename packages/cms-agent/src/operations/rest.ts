import {
  authenticateApiRequest,
  type ApiCredential
} from '@carlinacms/sveltekit/server/api/auth';
import { type ApiScope } from '@carlinacms/sveltekit/server/api/scopes';
import { isApiScope } from '@carlinacms/sveltekit/server/api/scopes';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';

export function operationApiScopes(
  operationId: string,
  registry: ServerOperationRegistry
): ApiScope[] {
  const operation = registry.get(operationId);
  if (!operation)
    throw new Error(
      `REST adapter references inactive operation "${operationId}".`
    );
  if (!operation.definition.policy.audiences.includes('api')) {
    throw new Error(
      `REST adapter references operation "${operationId}" without the API audience.`
    );
  }
  const scopes = operation.definition.policy.scopes;
  const resolved: ApiScope[] = [];
  for (const scope of scopes) {
    if (!isApiScope(scope))
      throw new Error(
        `Operation "${operationId}" declares an unknown API scope.`
      );
    resolved.push(scope);
  }
  return resolved;
}

export async function authorizeRestOperation(
  request: Request,
  ipAddress: string,
  operationId: string,
  registry: ServerOperationRegistry
): Promise<
  { ok: false; response: Response } | { ok: true; credential: ApiCredential }
> {
  if (!registry.has(operationId)) {
    return {
      ok: false,
      response: Response.json(
        {
          error: {
            code: 'operation_not_found',
            message: `Operation "${operationId}" is not active.`
          }
        },
        { status: 404 }
      )
    };
  }
  return authenticateApiRequest(
    request,
    ipAddress,
    operationApiScopes(operationId, registry)
  );
}
