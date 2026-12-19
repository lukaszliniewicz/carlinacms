import type { McpServer } from '@modelcontextprotocol/server';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import {
  registerModuleMcpOperations,
  type ModuleMcpOperationsOptions
} from './module-operations';

/** The installation guard a module's MCP registrar accepts. */
export interface ModuleMcpOptions<TId extends string> {
  /** Installation constraints also applied by its other administrative adapters. */
  readonly beforeInvoke?: (
    id: TId,
    input: Readonly<Record<string, unknown>>
  ) => Promise<
    { readonly status: number; readonly message: string } | undefined
  >;
}

/** A module's fixed MCP registration, without the installation guard. */
export type ModuleMcpRegistration<TId extends string> = Omit<
  ModuleMcpOperationsOptions<TId>,
  'beforeInvoke'
>;

/** Registers one module's MCP tools for a server, credential and registry. */
export type ModuleMcpRegistrar<TId extends string> = (
  server: McpServer,
  credential: ApiCredential,
  definition: SiteDefinition,
  registry: ServerOperationRegistry,
  options?: ModuleMcpOptions<TId>
) => void;

/**
 * Build a module's MCP registrar from its fixed registration. The registrar
 * adds the installation's optional guard only when one is given, so a module
 * without one keeps the engine's default behaviour.
 */
export function createModuleMcpRegistrar<TId extends string>(
  module: ModuleMcpRegistration<TId>
): ModuleMcpRegistrar<TId> {
  return (server, credential, definition, registry, options = {}) => {
    registerModuleMcpOperations(server, credential, definition, registry, {
      ...module,
      ...(options.beforeInvoke ? { beforeInvoke: options.beforeInvoke } : {})
    });
  };
}
