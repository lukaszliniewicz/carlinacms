import type { McpServer } from '@modelcontextprotocol/server';
import {
  agentToolName,
  type SiteDefinition
} from '@carlinacms/core/site-definition';
import type { ApiCredential } from '../auth';
import type { ServerOperationRegistry } from '../../operations/registry';

type McpToolHandler = (input: any, extra: any) => any;

export function mcpOperationAvailable(
  credential: ApiCredential,
  operationId: string,
  registry: ServerOperationRegistry
) {
  const operation = registry.get(operationId);
  if (!operation) return false;
  if (!operation.definition.policy.audiences.includes('api')) return false;
  const requiredRole = operation.definition.policy.role;
  if (requiredRole === 'admin' && !credential.isAdmin) return false;
  if (
    requiredRole === 'publisher' &&
    !(credential.canPublish ?? credential.isAdmin)
  )
    return false;
  const granted = credential.scopes as readonly string[];
  return operation.definition.policy.scopes.every((scope) => {
    if (granted.includes(scope)) return true;
    const [domain, permission] = scope.split(':');
    return permission === 'read' && granted.includes(`${domain}:write`);
  });
}

export function mcpOperationToolName(
  siteDefinition: SiteDefinition,
  operationId: string,
  registry: ServerOperationRegistry
) {
  const operation = registry.get(operationId);
  const adapter = operation?.definition.adapters?.mcp;
  if (!operation || !adapter)
    throw new Error(`Operation "${operationId}" has no active MCP adapter.`);
  return agentToolName(siteDefinition.agent, adapter.name);
}

export function registerMcpOperation(
  server: McpServer,
  credential: ApiCredential,
  siteDefinition: SiteDefinition,
  registry: ServerOperationRegistry,
  operationId: string,
  options: Record<string, unknown>,
  handler: McpToolHandler
) {
  const operation = registry.get(operationId);
  const adapter = operation?.definition.adapters?.mcp;
  if (
    !operation ||
    !adapter ||
    !mcpOperationAvailable(credential, operationId, registry)
  )
    return false;

  (server.registerTool as any)(
    agentToolName(siteDefinition.agent, adapter.name),
    {
      title: adapter.title,
      description: operation.definition.description,
      ...options
    },
    handler
  );
  return true;
}
