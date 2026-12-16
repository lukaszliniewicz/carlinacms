import type { McpServer } from '@modelcontextprotocol/server';
import type { z } from 'zod';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import {
  OPERATOR_ATTESTATION_FIELD,
  registerMcpOperation,
  mcpOperationAvailable
} from '@carlinacms/sveltekit/server/api/mcp/operation-registration';
import {
  failure,
  readableAnnotations,
  success,
  toolEnvelopeSchema,
  toolResult,
  updateAnnotations,
  type ToolEnvelope
} from '@carlinacms/sveltekit/server/api/mcp/tool-result';
import { operationContextFromCredential } from '@carlinacms/sveltekit/server/operation-context';
import {
  OperationInvocationError,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations/registry';

export interface ModuleMcpOperationsOptions<TId extends string> {
  /** The module's name in tool failures, such as "Booking". */
  readonly moduleLabel: string;
  /**
   * One strict input schema per operation the module offers as a tool. An
   * operation with `policy.attestation: 'operator'` must require
   * `operatorAttested: z.literal(true)` in its schema.
   */
  readonly inputSchemas: Readonly<Record<TId, z.ZodType>>;
  /**
   * The input field that carries a command's idempotency key. The default,
   * `idempotencyKey`, is removed from the input before the operation runs;
   * a field the operation reads itself (Booking's `requestId`) stays.
   */
  readonly idempotencyKeyField?: string;
  /** Tools that reach a service outside the installation, such as a payment provider. */
  readonly openWorld?: (id: TId) => boolean;
  /** Installation constraints also applied by its other administrative adapters. */
  readonly beforeInvoke?: (
    id: TId,
    input: Readonly<Record<string, unknown>>
  ) => Promise<
    { readonly status: number; readonly message: string } | undefined
  >;
}

/** Map a module operation result to the tool envelope without exposing internals. */
export function moduleResultEnvelope(
  value: unknown,
  moduleLabel: string
): ToolEnvelope {
  if (!value || typeof value !== 'object' || !('ok' in value)) {
    return failure(503, `${moduleLabel} returned an unavailable result.`);
  }
  if (value.ok === true) {
    if ('available' in value && value.available === false) {
      return failure(
        503,
        `This installation has not enabled this ${moduleLabel} workflow.`,
        undefined,
        'disabled'
      );
    }
    return success(value);
  }
  // Modules report a failure as `{ code }` or as `{ error: { code, field } }`.
  const nested =
    'error' in value && value.error && typeof value.error === 'object'
      ? (value.error as { code?: unknown; field?: unknown })
      : undefined;
  const code =
    'code' in value && typeof value.code === 'string'
      ? value.code
      : typeof nested?.code === 'string'
        ? nested.code
        : 'unavailable';
  const details =
    typeof nested?.field === 'string' ? { field: nested.field } : undefined;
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
      : `${moduleLabel} operation failed: ${code}.`;
  return failure(status, message, details, code);
}

/**
 * Register a module's operations as MCP tools through the registry. Each
 * tool appears only when the credential may run its operation (audience,
 * role and scopes), parses its input again before anything runs, and invokes
 * the operation as that credential. `registerMcpOperation` requires
 * `operatorAttested: true` for an operation that declares an operator
 * attestation; this removes the field, so neither an installation guard nor
 * the operation sees it. Returns the ids offered to this credential.
 */
export function registerModuleMcpOperations<TId extends string>(
  server: McpServer,
  credential: ApiCredential,
  definition: SiteDefinition,
  registry: ServerOperationRegistry,
  options: ModuleMcpOperationsOptions<TId>
): TId[] {
  const { moduleLabel, inputSchemas } = options;
  const keyField = options.idempotencyKeyField ?? 'idempotencyKey';
  const keepKeyInInput = options.idempotencyKeyField !== undefined;
  const offered: TId[] = [];
  for (const id of Object.keys(inputSchemas) as TId[]) {
    const operation = registry.get(id);
    if (!operation) continue;
    const schema = inputSchemas[id];
    const command = operation.definition.kind === 'command';
    const guidance = command
      ? `${operation.definition.description} Reuse the same ${keyField} only for the exact same command; read current versions before changing records.`
      : operation.definition.description;
    const registered = registerMcpOperation(
      server,
      credential,
      definition,
      registry,
      id,
      {
        inputSchema: schema,
        outputSchema: toolEnvelopeSchema,
        description: guidance,
        annotations: command
          ? {
              ...updateAnnotations,
              openWorldHint: options.openWorld?.(id) ?? false
            }
          : readableAnnotations
      },
      async (raw: unknown) => {
        // Parse here too: direct registered callbacks must not bypass the SDK schema.
        const parsed = schema.safeParse(raw);
        if (!parsed.success)
          return toolResult(failure(400, `Invalid ${moduleLabel} tool input.`));
        const input: Record<string, unknown> = {
          ...(parsed.data as Record<string, unknown>)
        };
        delete input[OPERATOR_ATTESTATION_FIELD];
        const key =
          typeof input[keyField] === 'string'
            ? (input[keyField] as string)
            : undefined;
        if (!keepKeyInInput) delete input[keyField];
        try {
          const denied = await options.beforeInvoke?.(id, input);
          if (denied) return toolResult(failure(denied.status, denied.message));
          const result: unknown = await registry.invoke(
            id,
            input,
            operationContextFromCredential(credential, 'mcp', key, {
              // registerMcpOperation refused the call unless it was attested.
              operatorAttested:
                operation.definition.policy.attestation === 'operator'
            })
          );
          return toolResult(moduleResultEnvelope(result, moduleLabel));
        } catch (error) {
          if (error instanceof OperationInvocationError)
            return toolResult(
              failure(error.status, error.message, undefined, error.code)
            );
          // Never return database or provider exceptions, configuration or credentials.
          return toolResult(
            failure(503, `${moduleLabel} operation is temporarily unavailable.`)
          );
        }
      }
    );
    if (registered) offered.push(id);
  }
  return offered;
}

/** The ids of a module's tools this credential may use, for a discovery tool. */
export function availableModuleMcpOperations<TId extends string>(
  credential: ApiCredential,
  registry: ServerOperationRegistry,
  ids: readonly TId[]
): TId[] {
  return ids.filter((id) => mcpOperationAvailable(credential, id, registry));
}
