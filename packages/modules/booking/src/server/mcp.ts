import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import {
  agentToolName,
  type SiteDefinition
} from '@carlinacms/core/site-definition';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import { mcpOperationAvailable } from '@carlinacms/sveltekit/server/api/mcp/operation-registration';
import { registerModuleMcpOperations } from '@carlinacms/sveltekit/server/api/mcp/module-operations';
import {
  readableAnnotations,
  success,
  toolEnvelopeSchema,
  toolResult
} from '@carlinacms/sveltekit/server/api/mcp/tool-result';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import {
  bookingMcpInputSchemas,
  type BookingMcpOperationId
} from './mcp-schemas';

export interface BookingMcpOptions {
  /** Installation constraints also applied by its other administrative adapters. */
  readonly beforeInvoke?: (
    id: BookingMcpOperationId,
    input: Readonly<Record<string, unknown>>
  ) => Promise<
    { readonly status: number; readonly message: string } | undefined
  >;
}

/**
 * The Booking contribution registers these through its `mcpOperations` hook;
 * call this directly only where Booking is not composed. No public protocols
 * or provider credentials are exposed.
 */
export function registerBookingMcpOperations(
  server: McpServer,
  credential: ApiCredential,
  definition: SiteDefinition,
  registry: ServerOperationRegistry,
  options: BookingMcpOptions = {}
): void {
  const ids = Object.keys(bookingMcpInputSchemas) as BookingMcpOperationId[];
  // Booking persists request fingerprints and replay receipts in the same
  // transaction as each command, so `requestId` stays in the input and no
  // second transport response cache is needed.
  registerModuleMcpOperations(server, credential, definition, registry, {
    moduleLabel: 'Booking',
    inputSchemas: bookingMcpInputSchemas,
    idempotencyKeyField: 'requestId',
    openWorld: (id) => id === 'booking.reservation.cancellation.request',
    ...(options.beforeInvoke ? { beforeInvoke: options.beforeInvoke } : {})
  });
  if (mcpOperationAvailable(credential, 'booking.resource.list', registry)) {
    server.registerTool(
      agentToolName(definition.agent, 'booking_capabilities'),
      {
        title: 'Booking capabilities',
        description:
          'Discover available Booking tools, authorization and workflow limits before editing.',
        inputSchema: z.strictObject({}),
        outputSchema: toolEnvelopeSchema,
        annotations: readableAnnotations
      },
      () =>
        toolResult(
          success({
            operations: ids.filter((id) =>
              mcpOperationAvailable(credential, id, registry)
            ),
            operatingModel:
              'One administrator by default; additional authorized administrators supported.',
            rules: [
              'Read current records and lock versions before mutations. Amounts use integer minor currency units; refunds use basis points.',
              'Policy and pricing drafts require separate publication. Existing quotes and reservations retain immutable snapshots.',
              'Reservation confirmation requires an already prepared intake with trusted identity and legal evidence; these tools cannot fabricate guest consent.',
              'Cancellation requires preview, matching reservation version and reviewed refund basis points. Completion and inventory release follow the durable workflow.',
              'Check-in and stay completion require an explicit operator observation.',
              'Calendar channels, payment settlement and communications are installation integrations. Invoice generation requires a separately enabled provider.'
            ]
          })
        )
    );
  }
}
