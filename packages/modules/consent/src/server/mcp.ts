import {
  createModuleMcpRegistrar,
  type ModuleMcpOptions
} from '@carlinacms/agent/mcp/module-registration';
import {
  consentMcpInputSchemas,
  type ConsentMcpOperationId
} from './mcp-schemas';

export type ConsentMcpOptions = ModuleMcpOptions<ConsentMcpOperationId>;

/**
 * The Consent contribution registers these through its `mcpOperations` hook;
 * call this directly only where Consent is not composed. Publishing and
 * retiring require the operator attestation.
 */
export const registerConsentMcpOperations = createModuleMcpRegistrar({
  moduleLabel: 'Consent',
  inputSchemas: consentMcpInputSchemas,
  // The catalogue keeps no replay record, so a retry after a lost response
  // gets the stored result instead of a version conflict.
  storeResults: true
});
