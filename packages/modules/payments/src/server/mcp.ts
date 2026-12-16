import type { McpServer } from '@modelcontextprotocol/server';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import { registerModuleMcpOperations } from '@carlinacms/sveltekit/server/api/mcp/module-operations';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import {
  paymentsMcpInputSchemas,
  type PaymentsMcpOperationId
} from './mcp-schemas';

export interface PaymentsMcpOptions {
  /** Installation constraints also applied by its other administrative adapters. */
  readonly beforeInvoke?: (
    id: PaymentsMcpOperationId,
    input: Readonly<Record<string, unknown>>
  ) => Promise<
    { readonly status: number; readonly message: string } | undefined
  >;
}

/**
 * The Payments contribution registers these through its `mcpOperations` hook;
 * call this directly only where Payments is not composed. No tool calls the
 * payment provider:
 * `collection-attempt.begin` records an attempt before provider handoff,
 * `refund.request` records a request the installation dispatcher executes
 * afterwards, and `dispute.record` records provider evidence state.
 */
export function registerPaymentsMcpOperations(
  server: McpServer,
  credential: ApiCredential,
  siteDefinition: SiteDefinition,
  registry: ServerOperationRegistry,
  options: PaymentsMcpOptions = {}
): void {
  // Payments persists requestId/requestHash receipts in the same transaction
  // as each command, so `requestId` stays in the input and doubles as the
  // invocation idempotency key. The collection attempt's own `idempotencyKey`
  // is provider domain evidence and also stays.
  registerModuleMcpOperations(server, credential, siteDefinition, registry, {
    moduleLabel: 'Payments',
    inputSchemas: paymentsMcpInputSchemas,
    idempotencyKeyField: 'requestId',
    ...(options.beforeInvoke ? { beforeInvoke: options.beforeInvoke } : {})
  });
}
