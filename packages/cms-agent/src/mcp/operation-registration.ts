import type { McpServer } from '@modelcontextprotocol/server';
import {
  agentToolName,
  type SiteDefinition
} from '@carlinacms/core/site-definition';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import { failure, toolResult } from './tool-result';

type McpToolHandler = (input: any, extra: any) => any;

/**
 * The input field an operation with `policy.attestation: 'operator'`
 * requires. Its tool schema declares it as `z.literal(true)`; the server
 * cannot verify it, so the credential's scopes remain the control.
 */
export const OPERATOR_ATTESTATION_FIELD = 'operatorAttested';

const attestationGuidance = `Human-confirmed: set ${OPERATOR_ATTESTATION_FIELD} to true only when the person you act for has explicitly authorised this exact action, never on your own assumption.`;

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

  const attested = operation.definition.policy.attestation === 'operator';
  const description =
    typeof options.description === 'string'
      ? options.description
      : operation.definition.description;
  (server.registerTool as any)(
    agentToolName(siteDefinition.agent, adapter.name),
    {
      title: adapter.title,
      ...options,
      description: attested
        ? `${description} ${attestationGuidance}`
        : description
    },
    attested
      ? (input: unknown, extra: unknown) => {
          // Checked here for every registry tool, before its own handler, so
          // no tool can leave the attestation out.
          const record =
            input && typeof input === 'object'
              ? (input as Record<string, unknown>)
              : {};
          if (record[OPERATOR_ATTESTATION_FIELD] !== true) {
            return toolResult(
              failure(
                400,
                `This operation requires ${OPERATOR_ATTESTATION_FIELD}: true, stating that the person you act for authorised it.`,
                undefined,
                'attestation-required'
              )
            );
          }
          return handler(input, extra);
        }
      : handler
  );
  return true;
}
