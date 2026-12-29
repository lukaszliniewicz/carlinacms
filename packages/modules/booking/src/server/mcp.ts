import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import {
  agentToolName,
  type SiteDefinition
} from '@carlinacms/core/site-definition';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import {
  createModuleMcpRegistrar,
  type ModuleMcpOptions
} from '@carlinacms/agent/mcp/module-registration';
import { mcpOperationAvailable } from '@carlinacms/agent/mcp/operation-registration';
import {
  readableAnnotations,
  success,
  toolEnvelopeSchema,
  toolResult
} from '@carlinacms/agent/mcp/tool-result';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import {
  bookingMcpInputSchemas,
  type BookingMcpOperationId
} from './mcp-schemas';

export type BookingMcpOptions = ModuleMcpOptions<BookingMcpOperationId>;

const registerOperations = createModuleMcpRegistrar({
  moduleLabel: 'Booking',
  inputSchemas: bookingMcpInputSchemas,
  // Booking persists request fingerprints and replay receipts in the same
  // transaction as each command, so `requestId` stays in the input and no
  // second transport response cache is needed.
  idempotencyKeyField: 'requestId',
  openWorld: (id) =>
    id === 'booking.reservation.cancellation.request' ||
    id === 'booking.reservation.price.adjust' ||
    id === 'booking.reservation.refund.check' ||
    id === 'booking.reservation.refund.settle'
});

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
  registerOperations(server, credential, definition, registry, options);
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
              'A price adjustment requires a preview; pass its totalMinor and refundMinor on. A reduction first lowers what the guest still owes and refunds the rest, an increase is added to what the guest owes, and a mistake is corrected with the opposite adjustment. The guest is not notified.',
              'A booking whose first payment has not arrived has an intake and no reservation yet. Its price can change through intakeId, except for the first payment, whose amount the guest already has.',
              'The site sends each refund once. One that the payment provider has not confirmed for a day holds back the cancellation of its booking. Check it first. If it is absent, a person has to look up its paymentReference in the provider dashboard and find no refund before it is settled as failed; the guest is then paid another way, which these tools cannot do.',
              'Check-in and stay completion require an explicit operator observation.',
              'Calendar channels, payment settlement and communications are installation integrations. Invoice generation requires a separately enabled provider.'
            ]
          })
        )
    );
  }
}
