import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import {
  agentToolName,
  type SiteDefinition
} from '@carlinacms/core/site-definition';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import { toolEnvelopeSchema } from '@carlinacms/sveltekit/server/api/mcp/tool-result';
import {
  registerMcpOperation,
  mcpOperationAvailable
} from '@carlinacms/sveltekit/server/api/mcp/operation-registration';
import {
  failure,
  success,
  toolResult,
  readableAnnotations,
  updateAnnotations
} from '@carlinacms/sveltekit/server/api/mcp/tool-result';
import { operationContextFromCredential } from '@carlinacms/sveltekit/server/operation-context';
import {
  OperationInvocationError,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations/registry';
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

function envelope(value: unknown) {
  if (!value || typeof value !== 'object' || !('ok' in value)) {
    return failure(503, 'Booking returned an unavailable result.');
  }
  if (value.ok === true) {
    if ('available' in value && value.available === false) {
      return failure(
        503,
        'This installation has not enabled this Booking workflow.',
        undefined,
        'disabled'
      );
    }
    return success(value);
  }
  const code =
    'code' in value && typeof value.code === 'string'
      ? value.code
      : 'unavailable';
  const status =
    'status' in value && typeof value.status === 'number'
      ? value.status
      : code === 'invalid-input'
        ? 400
        : code === 'not-found'
          ? 404
          : code === 'forbidden'
            ? 403
            : code === 'conflict'
              ? 409
              : 503;
  const message =
    'message' in value && typeof value.message === 'string'
      ? value.message
      : `Booking operation failed: ${code}.`;
  return failure(status, message, undefined, code);
}

/** Explicit installation opt-in. No public protocols or provider credentials are exposed. */
export function registerBookingMcpOperations(
  server: McpServer,
  credential: ApiCredential,
  definition: SiteDefinition,
  registry: ServerOperationRegistry,
  options: BookingMcpOptions = {}
): void {
  const ids = Object.keys(bookingMcpInputSchemas) as BookingMcpOperationId[];
  for (const id of ids) {
    const operation = registry.get(id);
    if (!operation) continue;
    const command = operation.definition.kind === 'command';
    const attested =
      id === 'booking.reservation.check-in' ||
      id === 'booking.reservation.complete' ||
      id === 'booking.reservation.cancellation.request' ||
      id === 'booking.reservation-policy.publish';
    registerMcpOperation(
      server,
      credential,
      definition,
      registry,
      id,
      {
        inputSchema: bookingMcpInputSchemas[id],
        outputSchema: toolEnvelopeSchema,
        description: `${operation.definition.description} ${command ? 'Reuse the same requestId only for the exact same command; read current versions before changing records.' : ''} ${attested ? 'operatorAttested must reflect explicit operator authorization or observation, never an assumption by the agent.' : ''}`,
        annotations: command
          ? {
              ...updateAnnotations,
              openWorldHint: id === 'booking.reservation.cancellation.request'
            }
          : readableAnnotations
      },
      async (raw: unknown) => {
        // Parse here too: direct registered callbacks must not bypass the SDK schema.
        const parsed = bookingMcpInputSchemas[id].safeParse(raw);
        if (!parsed.success)
          return toolResult(failure(400, 'Invalid Booking tool input.'));
        const input: Record<string, unknown> = { ...parsed.data };
        delete input.operatorAttested;
        try {
          const denied = await options.beforeInvoke?.(id, input);
          if (denied) return toolResult(failure(denied.status, denied.message));
          const result: unknown = await registry.invoke(
            id,
            input,
            operationContextFromCredential(
              credential,
              'mcp',
              typeof input.requestId === 'string' ? input.requestId : undefined
            )
          );
          // Booking persists request fingerprints and replay receipts in the same
          // transaction as each command. A second transport response cache is unnecessary.
          return toolResult(envelope(result));
        } catch (error) {
          if (error instanceof OperationInvocationError)
            return toolResult(
              failure(error.status, error.message, undefined, error.code)
            );
          // Never return database/provider exceptions, configuration or credentials.
          return toolResult(
            failure(503, 'Booking operation is temporarily unavailable.')
          );
        }
      }
    );
  }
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
