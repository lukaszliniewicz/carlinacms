import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import type { SiteDefinition } from '@carlinacms/core/site-definition';

export function findOpenApiOperationMetadata(
  operationId: string,
  registry: ServerOperationRegistry
) {
  const operation = registry.get(operationId);
  const rest = operation?.definition.adapters?.rest;
  if (
    !operation ||
    !rest ||
    !operation.definition.policy.audiences.includes('api')
  )
    return undefined;
  return {
    operationId: rest.operationId,
    summary: operation.definition.description,
    audiences: [...operation.definition.policy.audiences],
    scopes: [...operation.definition.policy.scopes],
    method: rest.method,
    path: rest.path,
    role: operation.definition.policy.role,
    sideEffect: operation.definition.policy.sideEffect,
    idempotency: operation.definition.policy.idempotency,
    optimisticLock: operation.definition.policy.optimisticLock,
    audit: operation.definition.policy.audit
  };
}

export function openApiOperationMetadata(
  operationId: string,
  registry: ServerOperationRegistry
) {
  const metadata = findOpenApiOperationMetadata(operationId, registry);
  if (!metadata)
    throw new Error(`Operation "${operationId}" has no active REST adapter.`);
  return metadata;
}

const pathParameters = (path: string) =>
  [...path.matchAll(/\{([^}]+)\}/g)].map((match) => ({
    name: match[1],
    in: 'path' as const,
    required: true,
    schema: { type: 'string' as const }
  }));

export function createOpenApiDocument(
  site: SiteDefinition,
  registry: ServerOperationRegistry,
  options: {
    readonly mountedOperationIds?: readonly string[];
  } = {}
) {
  const mounted = options.mountedOperationIds
    ? new Set(options.mountedOperationIds)
    : undefined;
  if (mounted?.size !== options.mountedOperationIds?.length) {
    throw new Error(
      'The OpenAPI mount manifest contains duplicate operation IDs.'
    );
  }
  for (const operationId of mounted ?? []) {
    const operation = registry.get(operationId);
    if (!operation?.definition.adapters?.rest) {
      throw new Error(
        `Mounted REST operation "${operationId}" is inactive or has no REST adapter.`
      );
    }
  }
  const paths: Record<string, Record<string, Record<string, unknown>>> = {};
  for (const operation of registry.operations) {
    if (mounted && !mounted.has(operation.definition.id)) continue;
    const rest = operation.definition.adapters?.rest;
    if (!rest) continue;
    const method = rest.method.toLowerCase();
    const path = paths[rest.path] ?? {};
    path[method] = {
      operationId: rest.operationId,
      summary: operation.definition.description,
      tags: [operation.definition.moduleId],
      parameters: pathParameters(rest.path),
      security: [{ bearerAuth: [] }, { applicationPassword: [] }],
      'x-carlinacms-operation-id': operation.definition.id,
      'x-carlinacms-audiences': [...operation.definition.policy.audiences],
      'x-carlinacms-role': operation.definition.policy.role,
      'x-carlinacms-scopes': [...operation.definition.policy.scopes],
      'x-carlinacms-side-effect': operation.definition.policy.sideEffect,
      'x-carlinacms-idempotency': operation.definition.policy.idempotency,
      'x-carlinacms-optimistic-lock':
        operation.definition.policy.optimisticLock,
      ...(rest.method === 'GET'
        ? {}
        : {
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    additionalProperties: true
                  }
                }
              }
            }
          }),
      responses: {
        '200': {
          description: 'Operation completed successfully.',
          content: {
            'application/json': {
              schema: {}
            }
          }
        },
        '400': {
          description: 'The request is invalid.'
        },
        '401': {
          description: 'Authentication is required.'
        },
        '403': {
          description: 'The credential lacks permission.'
        },
        '409': {
          description: 'The resource changed or idempotency conflicted.'
        }
      }
    };
    paths[rest.path] = path;
  }
  return {
    openapi: '3.1.0',
    info: {
      title: site.agent.apiName,
      version: '2.2.0',
      description: `${site.name} CarlinaCMS operation contract. Registered operations are the authoritative source for REST and MCP discovery.`
    },
    servers: [{ url: '/' }],
    paths,
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'OAuth 2.1 access token'
        },
        applicationPassword: {
          type: 'apiKey',
          in: 'header',
          name: site.agent.appPasswordHeader
        }
      }
    }
  };
}
