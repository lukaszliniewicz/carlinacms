import {
  createModuleMcpRegistrar,
  type ModuleMcpOptions
} from '@carlinacms/agent/mcp/module-registration';
import {
  paymentsMcpInputSchemas,
  type PaymentsMcpOperationId
} from './mcp-schemas';

export type PaymentsMcpOptions = ModuleMcpOptions<PaymentsMcpOperationId>;

/**
 * The Payments contribution registers these through its `mcpOperations` hook;
 * call this directly only where Payments is not composed. No tool calls the
 * payment provider:
 * `collection-attempt.begin` records an attempt before provider handoff,
 * `refund.request` records a request the installation dispatcher executes
 * afterwards, and `dispute.record` records provider evidence state.
 */
export const registerPaymentsMcpOperations = createModuleMcpRegistrar({
  moduleLabel: 'Payments',
  inputSchemas: paymentsMcpInputSchemas,
  // Payments persists requestId/requestHash receipts in the same transaction
  // as each command, so `requestId` stays in the input and doubles as the
  // invocation idempotency key. The collection attempt's own `idempotencyKey`
  // is provider domain evidence and also stays.
  idempotencyKeyField: 'requestId'
});
