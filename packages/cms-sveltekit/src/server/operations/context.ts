import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import type { ApiScope } from '@carlinacms/sveltekit/server/api/scopes';
import type { OperationAudience } from '@carlinacms/core/cms-registry';
import type {
  DataSubjectRetentionAuditReferenceV2,
  TrustedDataSubjectRetentionAuditContextV2
} from '@carlinacms/core/data-subject-retention';

const trustedDataSubjectRetentionAuditContextsV2 = new WeakSet<object>();

function validRetentionAuditIdentifier(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= 128 &&
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    !/[\u0000-\u001f\u007f]/u.test(value)
  );
}

const canonicalPublicProtocolTimestampPattern =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;

function canonicalPublicProtocolTimestamp(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    !canonicalPublicProtocolTimestampPattern.test(value)
  )
    return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString() === value;
}

function trustDataSubjectRetentionAuditContext(
  surface: 'admin' | 'worker',
  actorId: string,
  auditCorrelationId: string
): TrustedDataSubjectRetentionAuditContextV2 {
  if (
    !validRetentionAuditIdentifier(actorId) ||
    !validRetentionAuditIdentifier(auditCorrelationId)
  ) {
    throw new Error('Data-subject retention audit provenance is invalid.');
  }
  const trusted = Object.freeze({
    surface,
    actorId,
    auditCorrelationId
  }) as TrustedDataSubjectRetentionAuditContextV2;
  trustedDataSubjectRetentionAuditContextsV2.add(trusted);
  return trusted;
}

export type OperationSurface =
  'admin' | 'frontend' | 'rest' | 'mcp' | 'public-protocol' | 'guest';

interface AuthenticatedOperationPrincipal {
  readonly userId: string;
  readonly isAdmin: boolean;
  /** True for publishers and administrators; editors may not publish. */
  readonly canPublish: boolean;
  readonly ipAddress: string;
}

export interface StaffOperationPrincipal extends AuthenticatedOperationPrincipal {
  readonly kind: 'staff';
}

export interface ApiOperationPrincipal extends AuthenticatedOperationPrincipal {
  readonly kind: 'api';
  readonly scopes: readonly ApiScope[];
  readonly credentialId: string;
}

export interface PublicProtocolOperationPrincipal {
  readonly kind: 'public-protocol';
  readonly protocolId: string;
  /** Server-owned durable claim correlation, never caller input. */
  readonly correlationId: string;
  readonly ipAddress: string;
}

export interface GuestOperationPrincipal {
  readonly kind: 'guest';
  readonly guestId: string;
  readonly sessionId: string;
  readonly entitlements: readonly string[];
  readonly ipAddress: string;
}

export type OperationActor = StaffOperationPrincipal | ApiOperationPrincipal;
export type OperationPrincipal =
  OperationActor | PublicProtocolOperationPrincipal | GuestOperationPrincipal;

export type OperationContext =
  | {
      readonly surface: Extract<OperationSurface, 'admin' | 'frontend'>;
      readonly principal: StaffOperationPrincipal;
      readonly idempotencyKey?: string;
    }
  | {
      readonly surface: Extract<OperationSurface, 'rest' | 'mcp'>;
      readonly principal: ApiOperationPrincipal;
      readonly idempotencyKey?: string;
      /**
       * Set when the call passed the operator-attestation check (the MCP
       * tool input or the attested REST body), so audit records can say the
       * caller asserted the person's authorisation.
       */
      readonly operatorAttested?: true;
    }
  | {
      readonly surface: 'public-protocol';
      readonly principal: PublicProtocolOperationPrincipal;
      readonly idempotencyKey?: string;
      /** Server-owned first receipt time from the durable public claim. */
      readonly receivedAt?: string;
    }
  | {
      readonly surface: 'guest';
      readonly principal: GuestOperationPrincipal;
      readonly idempotencyKey?: string;
    };

/*
 * Public-protocol contexts are intentionally not a general construction API.
 * The registry checks this private identity at runtime, so an object literal
 * with `{ surface: 'public-protocol' }` cannot cross the operation boundary.
 */
const guardedPublicProtocolContexts = new WeakSet<object>();

export function isGuardedPublicProtocolContext(
  context: OperationContext
): boolean {
  return (
    context.principal.kind === 'public-protocol' &&
    guardedPublicProtocolContexts.has(context)
  );
}

export function operationAudience(
  principal: OperationPrincipal
): OperationAudience {
  return principal.kind;
}

export function operationActor(context: OperationContext): OperationActor {
  if (context.principal.kind === 'staff' || context.principal.kind === 'api') {
    return context.principal;
  }
  throw new Error(
    `Operation surface "${context.surface}" does not have a staff or API actor.`
  );
}

export function operationActorSurface(
  context: OperationContext
): Extract<OperationSurface, 'admin' | 'frontend' | 'rest' | 'mcp'> {
  const actor = operationActor(context);
  if (actor.kind === 'staff') {
    return context.surface === 'frontend' ? 'frontend' : 'admin';
  }
  return context.surface === 'mcp' ? 'mcp' : 'rest';
}

export function operationContextFromCredential(
  credential: ApiCredential,
  surface: Extract<OperationSurface, 'rest' | 'mcp'>,
  idempotencyKey?: string,
  options: { readonly operatorAttested?: boolean } = {}
): OperationContext {
  return {
    surface,
    ...(options.operatorAttested ? { operatorAttested: true as const } : {}),
    principal: {
      kind: 'api',
      userId: credential.userId,
      isAdmin: credential.isAdmin,
      canPublish: credential.canPublish ?? credential.isAdmin,
      scopes: credential.scopes,
      credentialId: credential.id,
      ipAddress: credential.ipAddress
    },
    ...(idempotencyKey ? { idempotencyKey } : {})
  };
}

export function operationContextFromEditor(
  access: {
    user: { id: string };
    isAdmin: boolean;
    /**
     * Publisher capability from `requireEditor`. Omitted by legacy callers,
     * which means "same as isAdmin".
     */
    canPublish?: boolean;
  },
  ipAddress: string,
  surface: Extract<OperationSurface, 'admin' | 'frontend'> = 'admin'
): OperationContext {
  return {
    surface,
    principal: {
      kind: 'staff',
      userId: access.user.id,
      isAdmin: access.isAdmin,
      canPublish: access.canPublish ?? access.isAdmin,
      ipAddress
    }
  };
}

/**
 * Derive privacy-operation audit provenance from an authenticated admin
 * context. Raw form/request fields are deliberately not accepted here.
 */
export function dataSubjectRetentionAuditContextFromOperation(
  context: OperationContext,
  auditCorrelationId: string
): TrustedDataSubjectRetentionAuditContextV2 {
  if (
    context.surface !== 'admin' ||
    context.principal.kind !== 'staff' ||
    !context.principal.isAdmin
  ) {
    throw new Error(
      'Data-subject retention execution requires an administrator context.'
    );
  }
  return trustDataSubjectRetentionAuditContext(
    'admin',
    context.principal.userId,
    auditCorrelationId
  );
}

/** Derive audit provenance for a server worker with a stable system actor. */
export function dataSubjectRetentionAuditContextFromWorker(
  actorId: string,
  auditCorrelationId: string
): TrustedDataSubjectRetentionAuditContextV2 {
  return trustDataSubjectRetentionAuditContext(
    'worker',
    actorId,
    auditCorrelationId
  );
}

export function isTrustedDataSubjectRetentionAuditContextV2(
  value: unknown
): value is TrustedDataSubjectRetentionAuditContextV2 {
  return (
    Boolean(value && typeof value === 'object') &&
    Object.isFrozen(value) &&
    trustedDataSubjectRetentionAuditContextsV2.has(value as object)
  );
}

/** Project only the evidence a participant needs; ingress IP remains local. */
export function dataSubjectRetentionAuditReferenceForParticipant(
  value: TrustedDataSubjectRetentionAuditContextV2
): DataSubjectRetentionAuditReferenceV2 {
  if (!isTrustedDataSubjectRetentionAuditContextV2(value)) {
    throw new Error('Data-subject retention audit context is not trusted.');
  }
  return Object.freeze({
    surface: value.surface,
    actorId: value.actorId,
    auditCorrelationId: value.auditCorrelationId
  });
}

/** @internal Used only by the server public-protocol guard. */
export function createGuardedPublicProtocolContext(
  protocolId: string,
  ipAddress: string,
  idempotencyKey: string | undefined,
  correlationId: string,
  receivedAt?: string
): OperationContext {
  if (
    receivedAt !== undefined &&
    !canonicalPublicProtocolTimestamp(receivedAt)
  ) {
    throw new TypeError('receivedAt must be a canonical ISO UTC timestamp.');
  }
  const context: OperationContext = {
    surface: 'public-protocol',
    principal: {
      kind: 'public-protocol',
      protocolId,
      correlationId,
      ipAddress
    },
    ...(idempotencyKey ? { idempotencyKey } : {}),
    ...(receivedAt !== undefined ? { receivedAt } : {})
  };
  guardedPublicProtocolContexts.add(context);
  return context;
}

export function operationContextFromGuest(
  principal: Omit<GuestOperationPrincipal, 'kind'>,
  idempotencyKey?: string
): OperationContext {
  return {
    surface: 'guest',
    principal: {
      kind: 'guest',
      ...principal,
      entitlements: Object.freeze([...principal.entitlements])
    },
    ...(idempotencyKey ? { idempotencyKey } : {})
  };
}
