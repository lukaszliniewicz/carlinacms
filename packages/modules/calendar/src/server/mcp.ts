import type { McpServer } from '@modelcontextprotocol/server';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import { registerModuleMcpOperations } from '@carlinacms/sveltekit/server/api/mcp/module-operations';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import {
  calendarMcpInputSchemas,
  type CalendarMcpOperationId
} from './mcp-schemas';

export interface CalendarMcpOptions {
  /** Installation constraints also applied by its other administrative adapters. */
  readonly beforeInvoke?: (
    id: CalendarMcpOperationId,
    input: Readonly<Record<string, unknown>>
  ) => Promise<
    { readonly status: number; readonly message: string } | undefined
  >;
}

/**
 * The Calendar contribution registers these through its `mcpOperations` hook;
 * call this directly only where Calendar is not composed. Changing connection
 * state requires the operator attestation.
 */
export function registerCalendarMcpOperations(
  server: McpServer,
  credential: ApiCredential,
  definition: SiteDefinition,
  registry: ServerOperationRegistry,
  options: CalendarMcpOptions = {}
): void {
  registerModuleMcpOperations(server, credential, definition, registry, {
    moduleLabel: 'Calendar',
    inputSchemas: calendarMcpInputSchemas,
    ...(options.beforeInvoke ? { beforeInvoke: options.beforeInvoke } : {})
  });
}
