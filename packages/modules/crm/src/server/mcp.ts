import {
  createModuleMcpRegistrar,
  type ModuleMcpOptions
} from '@carlinacms/agent/mcp/module-registration';
import { crmMcpInputSchemas, type CrmMcpOperationId } from './mcp-schemas';

export type CrmMcpOptions = ModuleMcpOptions<CrmMcpOperationId>;

/**
 * The CRM contribution registers these through its `mcpOperations` hook; call
 * this directly only where CRM is not composed. No public protocol, REST route or
 * provider credential is exposed by the module itself. The default
 * `idempotencyKey` handling applies: the key is removed from the tool input
 * and handed to the operation in its context, where the handlers map it
 * onto the service request ids the admin form supplies directly.
 */
export const registerCrmMcpOperations = createModuleMcpRegistrar({
  moduleLabel: 'CRM',
  inputSchemas: crmMcpInputSchemas
});
