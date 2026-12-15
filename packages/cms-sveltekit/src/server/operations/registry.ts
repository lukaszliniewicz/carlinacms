import type {
  CmsRegistry,
  OperationDefinition
} from '@carlinacms/core/cms-registry';
import {
  operationActor,
  operationAudience,
  isGuardedPublicProtocolContext,
  type OperationContext
} from './context';

export type OperationHandler<TInput = any, TResult = unknown> = (
  input: TInput,
  context: OperationContext
) => Promise<TResult>;

export interface OperationRegistration<TInput = any, TResult = unknown> {
  readonly id: string;
  readonly handler: OperationHandler<TInput, TResult>;
}

export interface RegisteredOperation {
  readonly definition: OperationDefinition & {
    readonly policy: NonNullable<OperationDefinition['policy']>;
  };
  invoke(input: unknown, context: OperationContext): Promise<unknown>;
}

export interface ServerOperationRegistry {
  readonly cmsRegistry: CmsRegistry;
  readonly operations: readonly RegisteredOperation[];
  has(id: string): boolean;
  get(id: string): RegisteredOperation | undefined;
  invoke<TResult = unknown>(
    id: string,
    input: unknown,
    context: OperationContext
  ): Promise<TResult>;
}

const serverOperationRegistries = new WeakSet<object>();

/** @internal Used by the public-protocol guard to reject fabricated registries. */
export function isCanonicalServerOperationRegistry(
  registry: ServerOperationRegistry
): boolean {
  return serverOperationRegistries.has(registry);
}

export class OperationInvocationError extends Error {
  constructor(
    readonly status: 400 | 403 | 404,
    readonly code:
      | 'operation_not_found'
      | 'operation_forbidden'
      | 'missing_scope'
      | 'missing_idempotency_key'
      | 'missing_lock_version',
    message: string
  ) {
    super(message);
    this.name = 'OperationInvocationError';
  }
}

function assertInvocationAllowed(
  definition: RegisteredOperation['definition'],
  input: unknown,
  context: OperationContext
) {
  const { policy } = definition;
  const audience = operationAudience(context.principal);
  if (!policy.audiences.includes(audience)) {
    throw new OperationInvocationError(
      403,
      'operation_forbidden',
      `Operation "${definition.id}" is not available to this audience.`
    );
  }

  if (
    context.principal.kind === 'public-protocol' &&
    (!isGuardedPublicProtocolContext(context) ||
      policy.publicProtocol?.id !== context.principal.protocolId)
  ) {
    throw new OperationInvocationError(
      403,
      'operation_forbidden',
      'Operation invocation is not permitted.'
    );
  }

  if (
    policy.automation === 'human-only' &&
    (context.principal.kind !== 'staff' ||
      (context.surface !== 'admin' && context.surface !== 'frontend'))
  ) {
    throw new OperationInvocationError(
      403,
      'operation_forbidden',
      'Operation invocation is not permitted.'
    );
  }

  const actor =
    context.principal.kind === 'staff' || context.principal.kind === 'api'
      ? operationActor(context)
      : undefined;
  if (policy.role && actor) {
    // Hierarchy: admin > publisher > editor. Legacy literal principals may
    // omit canPublish; an administrator still ranks highest.
    const actorRank = actor.isAdmin
      ? 2
      : (actor.canPublish ?? actor.isAdmin)
        ? 1
        : 0;
    const requiredRank =
      policy.role === 'admin' ? 2 : policy.role === 'publisher' ? 1 : 0;
    if (actorRank < requiredRank) {
      throw new OperationInvocationError(
        403,
        'operation_forbidden',
        policy.role === 'admin'
          ? `Operation "${definition.id}" requires administrator access.`
          : `Operation "${definition.id}" requires publisher access.`
      );
    }
  }

  if (context.principal.kind === 'api') {
    const granted = context.principal.scopes as readonly string[];
    const missing = policy.scopes.filter((scope) => {
      if (granted.includes(scope)) return false;
      const [domain, permission] = scope.split(':');
      return permission !== 'read' || !granted.includes(`${domain}:write`);
    });
    if (missing.length) {
      throw new OperationInvocationError(
        403,
        'missing_scope',
        `Operation "${definition.id}" requires scope: ${missing.join(', ')}.`
      );
    }
  }

  if (context.principal.kind === 'guest') {
    const granted = context.principal.entitlements;
    const missing = (policy.guestEntitlements ?? []).filter(
      (entitlement) => !granted.includes(entitlement)
    );
    if (missing.length) {
      throw new OperationInvocationError(
        403,
        'operation_forbidden',
        `Operation "${definition.id}" is not available to this guest session.`
      );
    }
  }

  if (
    policy.idempotency === 'required' &&
    context.surface !== 'admin' &&
    context.surface !== 'frontend' &&
    !context.idempotencyKey
  ) {
    throw new OperationInvocationError(
      400,
      'missing_idempotency_key',
      `Operation "${definition.id}" requires an idempotency key.`
    );
  }

  const optimisticInput =
    input && typeof input === 'object'
      ? (input as Record<string, unknown>)
      : undefined;
  const nestedInput =
    optimisticInput?.input && typeof optimisticInput.input === 'object'
      ? (optimisticInput.input as Record<string, unknown>)
      : undefined;
  const itemLocks =
    Array.isArray(optimisticInput?.items) &&
    optimisticInput.items.length > 0 &&
    optimisticInput.items.every(
      (item) => item && typeof item === 'object' && 'lockVersion' in item
    );
  const hasOptimisticLock = Boolean(
    optimisticInput &&
    ('lockVersion' in optimisticInput ||
      (nestedInput && 'lockVersion' in nestedInput) ||
      itemLocks)
  );
  if (policy.optimisticLock && !hasOptimisticLock) {
    throw new OperationInvocationError(
      400,
      'missing_lock_version',
      `Operation "${definition.id}" requires lockVersion.`
    );
  }
}

export function createServerOperationRegistry(
  cmsRegistry: CmsRegistry,
  registrations: readonly OperationRegistration[]
): ServerOperationRegistry {
  const handlers = new Map<string, OperationHandler>();
  for (const registration of registrations) {
    if (handlers.has(registration.id))
      throw new Error(
        `Duplicate server operation handler "${registration.id}".`
      );
    handlers.set(registration.id, registration.handler as OperationHandler);
  }

  const operations = Object.freeze(
    cmsRegistry.operations.flatMap((definition): RegisteredOperation[] => {
      if (!definition.policy) return [];
      const handler = handlers.get(definition.id);
      if (!handler)
        throw new Error(
          `Active operation "${definition.id}" has policy metadata but no server handler.`
        );
      const registeredDefinition =
        definition as RegisteredOperation['definition'];
      return [
        Object.freeze({
          definition: registeredDefinition,
          invoke: async (input: unknown, context: OperationContext) => {
            assertInvocationAllowed(registeredDefinition, input, context);
            return handler(input, context);
          }
        })
      ];
    })
  );
  const byId = new Map(
    operations.map((operation) => [operation.definition.id, operation])
  );

  const registry = Object.freeze({
    cmsRegistry,
    operations,
    has: (id: string) => byId.has(id),
    get: (id: string) => byId.get(id),
    invoke: async <TResult = unknown>(
      id: string,
      input: unknown,
      context: OperationContext
    ) => {
      const operation = byId.get(id);
      if (!operation)
        throw new OperationInvocationError(
          404,
          'operation_not_found',
          `Operation "${id}" is not active.`
        );
      return operation.invoke(input, context) as Promise<TResult>;
    }
  });
  serverOperationRegistries.add(registry);
  return registry;
}
