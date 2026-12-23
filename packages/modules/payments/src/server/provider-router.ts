import { eq } from 'drizzle-orm';
import {
  normalizePaymentAttemptResolutionRequest,
  type PaymentAttemptResolutionContract,
  type PaymentAttemptResolutionRequest,
  type PaymentAttemptResolutionResult,
  type PaymentProviderAdapter,
  type PaymentRefundExecutionContract,
  type PaymentRefundExecutionRequest,
  type PaymentRefundExecutionResult
} from '@carlinacms/domain-contracts';
import type { PaymentsDatabase } from './database';
import { paymentsRefunds } from './db-schema';

const MAXIMUM_PROVIDER_KEY_CHARACTERS = 64;

function hasMethod(value: unknown, name: string): boolean {
  if (value === null || typeof value !== 'object') return false;
  // The runtime shape is what a contribution registered, not the declared type.
  return typeof (value as Record<string, unknown>)[name] === 'function';
}

function unavailable(): PaymentAttemptResolutionResult {
  return Object.freeze({ ok: false, code: 'unavailable' });
}

function conflict(): PaymentRefundExecutionResult {
  return Object.freeze({ ok: false, code: 'conflict' });
}

/**
 * Route attempt resolution and refund execution to the adapter registered for
 * a payment's provider key. One key, one adapter; nothing falls back to another
 * provider and no attempt is ever recreated here.
 */
export function createPaymentProviderRouter(options: {
  readonly database: PaymentsDatabase;
  readonly adapters: readonly PaymentProviderAdapter[];
}): {
  readonly attemptResolution: PaymentAttemptResolutionContract;
  readonly refundExecution: PaymentRefundExecutionContract;
} {
  const adaptersByKey = new Map<string, PaymentProviderAdapter>();
  for (const adapter of options.adapters) {
    // Contributions register this value at runtime; validate it before use.
    const candidate = adapter as unknown as {
      readonly providerKey?: unknown;
      readonly attemptResolution?: unknown;
      readonly refundExecution?: unknown;
    } | null;
    const providerKey = candidate?.providerKey;
    if (
      typeof providerKey !== 'string' ||
      providerKey.length === 0 ||
      providerKey.length > MAXIMUM_PROVIDER_KEY_CHARACTERS ||
      (candidate?.attemptResolution !== undefined &&
        !hasMethod(candidate.attemptResolution, 'resolveAttempt')) ||
      (candidate?.refundExecution !== undefined &&
        !hasMethod(candidate.refundExecution, 'executeRefund'))
    ) {
      throw new Error(
        `Payment provider "${String(providerKey)}" has an invalid adapter.`
      );
    }
    if (adaptersByKey.has(providerKey)) {
      throw new Error(`Payment provider "${providerKey}" is registered twice.`);
    }
    adaptersByKey.set(providerKey, adapter);
  }

  const attemptResolution: PaymentAttemptResolutionContract = Object.freeze({
    async resolveAttempt(
      input: PaymentAttemptResolutionRequest
    ): Promise<PaymentAttemptResolutionResult> {
      const request = normalizePaymentAttemptResolutionRequest(input);
      if (!request) return Object.freeze({ ok: false, code: 'invalid-input' });
      const adapter = adaptersByKey.get(request.providerKey);
      if (!adapter?.attemptResolution) return unavailable();
      return adapter.attemptResolution.resolveAttempt(request);
    }
  });

  const refundExecution: PaymentRefundExecutionContract = Object.freeze({
    async executeRefund(
      input: PaymentRefundExecutionRequest
    ): Promise<PaymentRefundExecutionResult> {
      const [refund] = await options.database
        .select({
          settlementId: paymentsRefunds.settlementId,
          providerKey: paymentsRefunds.providerKey
        })
        .from(paymentsRefunds)
        .where(eq(paymentsRefunds.id, input.refundId))
        .limit(1);
      if (!refund || refund.settlementId !== input.settlementId)
        return conflict();
      const adapter = adaptersByKey.get(refund.providerKey);
      if (!adapter) return Object.freeze({ ok: false, code: 'no-provider' });
      if (!adapter.refundExecution) {
        return Object.freeze({ ok: false, code: 'unavailable' });
      }
      return adapter.refundExecution.executeRefund(input);
    }
  });

  return Object.freeze({ attemptResolution, refundExecution });
}
