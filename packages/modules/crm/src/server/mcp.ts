import type { McpServer } from '@modelcontextprotocol/server';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import { registerModuleMcpOperations } from '@carlinacms/sveltekit/server/api/mcp/module-operations';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import { crmMcpInputSchemas, type CrmMcpOperationId } from './mcp-schemas';

export interface CrmMcpOptions {
  /** Installation constraints also applied by its other administrative adapters. */
  readonly beforeInvoke?: (
    id: CrmMcpOperationId,
    input: Readonly<Record<string, unknown>>
  ) => Promise<
    { readonly status: number; readonly message: string } | undefined
  >;
}

/**
 * The CRM contribution registers these through its `mcpOperations` hook; call
 * this directly only where CRM is not composed. No public protocol, REST route or
 * provider credential is exposed by the module itself. The default
 * `idempotencyKey` handling applies: the key is removed from the tool input
 * and handed to the operation in its context, where the handlers map it
 * onto the service request ids the admin form supplies directly.
 */
export function registerCrmMcpOperations(
  server: McpServer,
  credential: ApiCredential,
  definition: SiteDefinition,
  registry: ServerOperationRegistry,
  options: CrmMcpOptions = {}
): void {
  registerModuleMcpOperations(server, credential, definition, registry, {
    moduleLabel: 'CRM',
    inputSchemas: crmMcpInputSchemas,
    ...(options.beforeInvoke ? { beforeInvoke: options.beforeInvoke } : {})
  });
}
