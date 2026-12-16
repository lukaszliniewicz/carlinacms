import type { McpServer } from '@modelcontextprotocol/server';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import { registerModuleMcpOperations } from '@carlinacms/sveltekit/server/api/mcp/module-operations';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import {
  consentMcpInputSchemas,
  type ConsentMcpOperationId
} from './mcp-schemas';

export interface ConsentMcpOptions {
  /** Installation constraints also applied by its other administrative adapters. */
  readonly beforeInvoke?: (
    id: ConsentMcpOperationId,
    input: Readonly<Record<string, unknown>>
  ) => Promise<
    { readonly status: number; readonly message: string } | undefined
  >;
}

/**
 * The Consent contribution registers these through its `mcpOperations` hook;
 * call this directly only where Consent is not composed. Publishing and
 * retiring require the operator attestation.
 */
export function registerConsentMcpOperations(
  server: McpServer,
  credential: ApiCredential,
  definition: SiteDefinition,
  registry: ServerOperationRegistry,
  options: ConsentMcpOptions = {}
): void {
  registerModuleMcpOperations(server, credential, definition, registry, {
    moduleLabel: 'Consent',
    inputSchemas: consentMcpInputSchemas,
    // The catalogue keeps no replay record, so a retry after a lost response
    // gets the stored result instead of a version conflict.
    storeResults: true,
    ...(options.beforeInvoke ? { beforeInvoke: options.beforeInvoke } : {})
  });
}
