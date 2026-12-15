import {
  freezePaymentObligationProvisioningRequest,
  normalizePaymentObligationProvisioningResult,
  type PaymentObligationProvisioningContract,
  type PaymentObligationProvisioningRequest,
  type PaymentObligationProvisioningResult
} from '@carlinacms/core/private-domain-capabilities';

import {
  PAYMENTS_MAX_CORRELATION_ID,
  type PaymentsSystemActor
} from './contracts';
import { createPaymentsService } from './service';

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;

type ObligationProvisioningService = Pick<
  ReturnType<typeof createPaymentsService>,
  'createObligation' | 'recoverProvisionedObligation'
>;

/** Installation composition options for the provider-neutral Core capability. */
export interface PaymentsObligationProvisioningProviderOptions {
  /** A Payments service constructed with its transaction-backed repository. */
  readonly service: ObligationProvisioningService;
  /** Bounded, non-personal audit identity for this installation-owned bridge. */
  readonly systemActorId: string;
}

function validToken(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    value.trim() === value &&
    TOKEN.test(value)
  );
}

function validSystemActorId(value: unknown): value is string {
  return validToken(value, 120);
}

function safeError(
  request: unknown,
  code:
    'invalid-input' | 'conflict' | 'unavailable' | 'expired' | 'not-provisioned'
): PaymentObligationProvisioningResult {
  const correlationId =
    request &&
    typeof request === 'object' &&
    validToken(
      (request as { correlationId?: unknown }).correlationId,
      PAYMENTS_MAX_CORRELATION_ID
    )
      ? (request as { correlationId: string }).correlationId
      : 'invalid-input';
  return normalizePaymentObligationProvisioningResult({
    ok: false,
    error: {
      code,
      retryable: code === 'unavailable',
      correlationId
    }
  });
}

function exactDate(value: unknown, expected: Date | undefined): boolean {
  return expected === undefined
    ? value === undefined
    : value instanceof Date && value.getTime() === expected.getTime();
}

function exactObligation(
  value: unknown,
  request: PaymentObligationProvisioningRequest,
  dueAt: Date | undefined,
  expiresAt: Date | undefined
): value is { readonly id: string } {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    UUID_V4.test(candidate.id as string) &&
    candidate.ownerReference === request.ownerReference &&
    candidate.kind === request.kind &&
    candidate.amountMinor === request.amountMinor &&
    candidate.currency === request.currency &&
    exactDate(candidate.dueAt, dueAt) &&
    exactDate(candidate.expiresAt, expiresAt)
  );
}

/**
 * Build the Payments implementation of Core's obligation-provisioning port.
 * This bridge does not expose collection, provider, audit, or customer data.
 */
export function createPaymentsObligationProvisioningProvider(
  options: PaymentsObligationProvisioningProviderOptions
): PaymentObligationProvisioningContract {
  if (
    !options ||
    typeof options !== 'object' ||
    !validSystemActorId(options.systemActorId) ||
    !options.service ||
    typeof options.service.createObligation !== 'function'
  ) {
    throw new TypeError(
      'Payments obligation provisioning requires a service and system actor id.'
    );
  }
  const service = options.service;
  const actor: PaymentsSystemActor = Object.freeze({
    surface: 'system',
    systemActorId: options.systemActorId
  });

  return Object.freeze({
    async provisionObligation(request: PaymentObligationProvisioningRequest) {
      let normalized: PaymentObligationProvisioningRequest;
      try {
        normalized = freezePaymentObligationProvisioningRequest(request);
      } catch {
        return safeError(request, 'invalid-input');
      }
      const dueAt =
        normalized.dueAt === undefined ? undefined : new Date(normalized.dueAt);
      const expiresAt =
        normalized.expiresAt === undefined
          ? undefined
          : new Date(normalized.expiresAt);
      const provisioningDeadlineAt = new Date(
        normalized.provisioningDeadlineAt
      );
      try {
        const result = await service.createObligation(
          {
            ownerReference: normalized.ownerReference,
            kind: normalized.kind,
            amountMinor: normalized.amountMinor,
            currency: normalized.currency,
            ownerRequestHash: normalized.ownerRequestHash,
            provisioningDeadlineAt,
            requestId: normalized.idempotencyKey,
            correlationId: normalized.correlationId,
            ...(dueAt === undefined ? {} : { dueAt }),
            ...(expiresAt === undefined ? {} : { expiresAt })
          },
          actor
        );
        if (!result.ok) {
          if (result.code === 'invalid-input')
            return safeError(normalized, 'invalid-input');
          if (result.code === 'conflict')
            return safeError(normalized, 'conflict');
          if (result.code === 'expired')
            return safeError(normalized, 'expired');
          return safeError(normalized, 'unavailable');
        }
        const expectedKind = result.replayed ? 'replay' : 'applied';
        if (
          result.status !== (result.replayed ? 200 : 201) ||
          result.data.kind !== expectedKind ||
          !exactObligation(result.data.obligation, normalized, dueAt, expiresAt)
        ) {
          return safeError(normalized, 'unavailable');
        }
        return normalizePaymentObligationProvisioningResult({
          ok: true,
          outcome: result.replayed ? 'replayed' : 'provisioned',
          proof: {
            proofVersion: 'payment-obligation-proof-v1',
            obligationId: result.data.obligation.id,
            ...normalized
          }
        });
      } catch {
        return safeError(normalized, 'unavailable');
      }
    },
    async recoverObligation(request: PaymentObligationProvisioningRequest) {
      let normalized: PaymentObligationProvisioningRequest;
      try {
        normalized = freezePaymentObligationProvisioningRequest(request);
      } catch {
        return safeError(request, 'invalid-input');
      }
      const dueAt =
        normalized.dueAt === undefined ? undefined : new Date(normalized.dueAt);
      const expiresAt =
        normalized.expiresAt === undefined
          ? undefined
          : new Date(normalized.expiresAt);
      const provisioningDeadlineAt = new Date(
        normalized.provisioningDeadlineAt
      );
      try {
        if (
          typeof (service as Partial<ObligationProvisioningService>)
            .recoverProvisionedObligation !== 'function'
        ) {
          return safeError(normalized, 'unavailable');
        }
        const result = await service.recoverProvisionedObligation(
          {
            ownerReference: normalized.ownerReference,
            kind: normalized.kind,
            amountMinor: normalized.amountMinor,
            currency: normalized.currency,
            ownerRequestHash: normalized.ownerRequestHash,
            provisioningDeadlineAt,
            requestId: normalized.idempotencyKey,
            correlationId: normalized.correlationId,
            ...(dueAt === undefined ? {} : { dueAt }),
            ...(expiresAt === undefined ? {} : { expiresAt })
          },
          actor
        );
        if (result.kind === 'not-provisioned')
          return safeError(normalized, 'not-provisioned');
        if (result.kind === 'changed-evidence')
          return safeError(normalized, 'conflict');
        if (result.kind === 'unavailable')
          return safeError(normalized, 'unavailable');
        if (result.kind !== 'replay')
          return safeError(normalized, 'unavailable');
        if (!exactObligation(result.obligation, normalized, dueAt, expiresAt))
          return safeError(normalized, 'unavailable');
        return normalizePaymentObligationProvisioningResult({
          ok: true,
          outcome: 'replayed',
          proof: {
            proofVersion: 'payment-obligation-proof-v1',
            obligationId: result.obligation.id,
            ...normalized
          }
        });
      } catch {
        return safeError(normalized, 'unavailable');
      }
    }
  });
}
