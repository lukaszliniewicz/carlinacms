import {
  createModuleMcpRegistrar,
  type ModuleMcpOptions
} from '@carlinacms/agent/mcp/module-registration';
import {
  calendarMcpInputSchemas,
  type CalendarMcpOperationId
} from './mcp-schemas';

export type CalendarMcpOptions = ModuleMcpOptions<CalendarMcpOperationId>;

/**
 * The Calendar contribution registers these through its `mcpOperations` hook;
 * call this directly only where Calendar is not composed. Changing connection
 * state requires the operator attestation.
 */
export const registerCalendarMcpOperations = createModuleMcpRegistrar({
  moduleLabel: 'Calendar',
  inputSchemas: calendarMcpInputSchemas
});
