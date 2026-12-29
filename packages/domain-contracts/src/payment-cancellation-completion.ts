import {
  defineCapability,
  type CapabilityContract
} from '@carlinacms/core/capabilities';
import {
  normalizePaymentCollectionStopRequest,
  type PaymentCollectionStopRequest
} from './payment-collection-stop';

interface PaymentCancellationCompletionRequestBase extends PaymentCollectionStopRequest {
  readonly policyHash: string;
  readonly evaluatedAt: string;
}
interface PercentageCompletionRequest extends PaymentCancellationCompletionRequestBase {
  readonly refundBasisPoints: number;
}
interface RetentionCompletionRequest extends PaymentCancellationCompletionRequestBase {
  readonly refundRule: {
    readonly mode: 'retain-fixed-minor';
    readonly amountMinor: number;
  };
}
export type PaymentCancellationCompletionRequest =
  PercentageCompletionRequest | RetentionCompletionRequest;

/** Completion evidence for one exact cancellation command after durable refunds. */
interface CompletionProofFields {
  readonly collectionResolvedAt: string;
  readonly completedAt: string;
  readonly settledMinor: number;
  readonly refundedMinor: number;
  readonly policyRefundMinor: number;
  readonly refundsHash: string;
  /**
   * The part of the policy refund whose sending was lost and which a person
   * attested the provider does not have. Staff return it another way. Absent
   * when there is none.
   */
  readonly attestedAbsentMinor?: number;
  /**
   * The part of the policy refund that a provider ended without paying it.
   * The provider holds that money again and staff return it another way.
   * Absent when there is none.
   */
  readonly failedRefundMinor?: number;
}
export type PaymentCancellationCompletionProof = CompletionProofFields &
  (
    | (PercentageCompletionRequest & {
        readonly proofVersion: 'payment-cancellation-completion-v1';
      })
    | (RetentionCompletionRequest & {
        readonly proofVersion: 'payment-cancellation-completion-v2';
      })
  );

export type PaymentCancellationCompletionErrorCode =
  | 'invalid-input'
  | 'not-found'
  | 'conflict'
  | 'unavailable'
  /** A provider accepted a refund and has not finished it; ask again later. */
  | 'refund-pending';

export type PaymentCancellationCompletionResult =
  | { readonly ok: true; readonly proof: PaymentCancellationCompletionProof }
  | {
      readonly ok: false;
      readonly code: PaymentCancellationCompletionErrorCode;
      /**
       * A refund has failed, or was attested absent, whatever the others
       * still wait for.
       */
      readonly refundFailed?: boolean;
      /**
       * With `refund-pending`: refunds that were sent and that the provider
       * says it does not have. They may still turn up.
       */
      readonly absentRefunds?: readonly PaymentCancellationAbsentRefund[];
    };

export interface PaymentCancellationRefund {
  readonly refundId: string;
  readonly amountMinor: number;
  readonly currency: string;
}

export interface PaymentCancellationAbsentRefund extends PaymentCancellationRefund {
  /** When the site claimed its only attempt to send it. */
  readonly sentAt: string;
}

export interface PaymentCancellationAcceptedRefund extends PaymentCancellationRefund {
  /**
   * A person had attested that the provider does not have it, so staff may
   * have returned the money another way.
   */
  readonly attestedAbsentBefore: boolean;
}

/** A refund that did not reach the guest; the provider holds the money. */
export type PaymentCancellationFailedRefund = PaymentCancellationRefund;

/** What the providers now say about the refunds one cancellation created. */
export type PaymentCancellationRefundReviewResult =
  | {
      readonly ok: true;
      /** At least one refund has not ended yet. */
      readonly pending: boolean;
      /** When the latest paid refund was paid; null if none can be returned. */
      readonly paidAt: string | null;
      /** A provider gave no usable answer about at least one refund. */
      readonly unanswered: boolean;
      /** Includes refunds the provider had first reported as paid. */
      readonly failedRefunds: readonly PaymentCancellationFailedRefund[];
      /** Refunds the provider has accepted, whether or not they are paid yet. */
      readonly acceptedRefunds?: readonly PaymentCancellationAcceptedRefund[];
      /**
       * When a person last attested that one of the failed refunds does not
       * exist. It may still turn up; null or absent if there is none.
       */
      readonly attestedAbsentAt?: string | null;
    }
  | { readonly ok: false; readonly code: 'invalid-input' | 'unavailable' };

/** Installation-owned authority for completing an exact payment cancellation. */
export interface PaymentCancellationCompletionContract {
  completeCancellation(
    request: PaymentCancellationCompletionRequest
  ): Promise<PaymentCancellationCompletionResult>;
  /**
   * Ask the providers again about the refunds of a cancellation and record
   * what changed. A bank can return a refund weeks after it was reported as
   * paid. A provider without this method is not watched after completion.
   *
   * Pass `leaveEnded` until the owner has completed the cancellation too. A
   * refund that has ended is then reported as the ledger has it, without a new
   * lookup: the completion relies on that record, and an owner that was
   * interrupted after the completion has to be able to repeat it.
   */
  reviewRefunds?(
    request: PaymentCollectionStopRequest,
    options?: { readonly leaveEnded?: boolean }
  ): Promise<PaymentCancellationRefundReviewResult>;
}

/** Trusted server-provider seam for executing one durable refund. */
export interface PaymentRefundExecutionRequest {
  readonly refundId: string;
  readonly settlementId: string;
  readonly correlationId: string;
}

export type PaymentRefundExecutionResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      /**
       * 'pending' and 'failed' are the provider's own verified answers, and
       * the ledger has recorded a failure by the time it is reported.
       * 'no-provider' means that nothing composed here can make or check the
       * refund, as with money returned by a manual bank transfer. 'absent'
       * means that the refund was sent once before and that the provider,
       * having answered in full, does not have it.
       */
      readonly code:
        | 'conflict'
        | 'unavailable'
        | 'pending'
        | 'failed'
        | 'no-provider'
        | 'absent';
    };

export interface PaymentRefundExecutionContract {
  executeRefund(
    input: PaymentRefundExecutionRequest
  ): Promise<PaymentRefundExecutionResult>;
}

const requestKeys = Object.freeze([
  'cancellationId',
  'bindings',
  'correlationId',
  'refundBasisPoints',
  'policyHash',
  'evaluatedAt'
] as const);

const retentionRequestKeys = Object.freeze(
  requestKeys.map((key) => (key === 'refundBasisPoints' ? 'refundRule' : key))
);

const proofFields = Object.freeze([
  'proofVersion',
  'collectionResolvedAt',
  'completedAt',
  'settledMinor',
  'refundedMinor',
  'policyRefundMinor',
  'refundsHash'
] as const);

/** Parts of the policy refund that no provider paid, stated when not zero. */
const unpaidFields = Object.freeze([
  'attestedAbsentMinor',
  'failedRefundMinor'
] as const);

const policyHashPattern = /^[0-9a-f]{64}$/u;
const timestampPattern = /^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;
const refundsHashPattern = /^[0-9a-f]{64}$/u;

function readExactRecord(
  value: unknown,
  keys: readonly string[]
): Record<string, unknown> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  try {
    if (Object.getPrototypeOf(value) !== Object.prototype) return null;

    const ownKeys = Reflect.ownKeys(value);
    if (
      ownKeys.length !== keys.length ||
      ownKeys.some((key) => typeof key !== 'string' || !keys.includes(key))
    ) {
      return null;
    }

    const snapshot: Record<string, unknown> = Object.create(null) as Record<
      string,
      unknown
    >;
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (
        !descriptor ||
        descriptor.enumerable !== true ||
        !Object.hasOwn(descriptor, 'value')
      ) {
        return null;
      }
      snapshot[key] = descriptor.value;
    }
    return snapshot;
  } catch {
    return null;
  }
}

function isCanonicalTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !timestampPattern.test(value)) return false;
  const timestamp = new Date(value);
  return (
    !Number.isNaN(timestamp.getTime()) && timestamp.toISOString() === value
  );
}

function bindingAmountTotal(
  request: PaymentCollectionStopRequest
): bigint | null {
  const total = request.bindings.reduce(
    (sum, binding) => sum + BigInt(binding.amountMinor),
    0n
  );
  return total <= BigInt(Number.MAX_SAFE_INTEGER) ? total : null;
}

/** Return a detached canonical request, rejecting unsafe aggregate amounts. */
export function normalizePaymentCancellationCompletionRequest(
  value: unknown
): PaymentCancellationCompletionRequest | null {
  try {
    const legacy = readExactRecord(value, requestKeys);
    const input = legacy ?? readExactRecord(value, retentionRequestKeys);
    if (
      !input ||
      (legacy !== null &&
        (typeof input.refundBasisPoints !== 'number' ||
          !Number.isInteger(input.refundBasisPoints) ||
          input.refundBasisPoints < 0 ||
          input.refundBasisPoints > 10_000)) ||
      typeof input.policyHash !== 'string' ||
      !policyHashPattern.test(input.policyHash) ||
      !isCanonicalTimestamp(input.evaluatedAt)
    ) {
      return null;
    }

    const stopRequest = normalizePaymentCollectionStopRequest({
      cancellationId: input.cancellationId,
      bindings: input.bindings,
      correlationId: input.correlationId
    });
    if (!stopRequest || bindingAmountTotal(stopRequest) === null) return null;

    if (!legacy) {
      const rule = readExactRecord(input.refundRule, ['mode', 'amountMinor']);
      if (
        !rule ||
        rule.mode !== 'retain-fixed-minor' ||
        typeof rule.amountMinor !== 'number' ||
        !Number.isSafeInteger(rule.amountMinor) ||
        rule.amountMinor < 0 ||
        BigInt(rule.amountMinor) > bindingAmountTotal(stopRequest)!
      )
        return null;
      return Object.freeze({
        ...stopRequest,
        refundRule: Object.freeze({
          mode: 'retain-fixed-minor' as const,
          amountMinor: rule.amountMinor
        }),
        policyHash: input.policyHash,
        evaluatedAt: input.evaluatedAt
      });
    }
    return Object.freeze({
      ...stopRequest,
      refundBasisPoints: input.refundBasisPoints as number,
      policyHash: input.policyHash,
      evaluatedAt: input.evaluatedAt
    });
  } catch {
    return null;
  }
}

/** Validate a completion proof and its exact canonical request echo. */
export function normalizePaymentCancellationCompletionProof(
  value: unknown,
  expected: PaymentCancellationCompletionRequest
): PaymentCancellationCompletionProof | null {
  try {
    const request = normalizePaymentCancellationCompletionRequest(expected);
    const retained = request && 'refundRule' in request;
    const keys = [
      ...(retained ? retentionRequestKeys : requestKeys),
      ...proofFields
    ];
    const unpaidKeys = unpaidFields.filter((key) =>
      Object.hasOwn(value as object, key)
    );
    const input = readExactRecord(value, [...keys, ...unpaidKeys]);
    if (
      !input ||
      !request ||
      input.proofVersion !==
        (retained
          ? 'payment-cancellation-completion-v2'
          : 'payment-cancellation-completion-v1') ||
      !isCanonicalTimestamp(input.evaluatedAt) ||
      !isCanonicalTimestamp(input.collectionResolvedAt) ||
      !isCanonicalTimestamp(input.completedAt) ||
      request.evaluatedAt > input.collectionResolvedAt ||
      input.collectionResolvedAt > input.completedAt ||
      typeof input.settledMinor !== 'number' ||
      !Number.isSafeInteger(input.settledMinor) ||
      input.settledMinor < 0 ||
      typeof input.refundedMinor !== 'number' ||
      !Number.isSafeInteger(input.refundedMinor) ||
      input.refundedMinor < 0 ||
      typeof input.policyRefundMinor !== 'number' ||
      !Number.isSafeInteger(input.policyRefundMinor) ||
      input.policyRefundMinor < 0 ||
      unpaidKeys.some(
        (key) => !Number.isSafeInteger(input[key]) || Number(input[key]) < 1
      ) ||
      typeof input.refundsHash !== 'string' ||
      !refundsHashPattern.test(input.refundsHash)
    ) {
      return null;
    }

    const echo = normalizePaymentCancellationCompletionRequest({
      cancellationId: input.cancellationId,
      bindings: input.bindings,
      correlationId: input.correlationId,
      ...(retained
        ? { refundRule: input.refundRule }
        : { refundBasisPoints: input.refundBasisPoints }),
      policyHash: input.policyHash,
      evaluatedAt: input.evaluatedAt
    });
    const amountTotal = bindingAmountTotal(request);
    const unpaid = Object.fromEntries(
      unpaidKeys.map((key) => [key, input[key] as number])
    );
    const accountedMinor = Object.values(unpaid).reduce(
      (total, amountMinor) => total + amountMinor,
      input.refundedMinor
    );
    if (
      !echo ||
      // Nothing is refunded beyond the policy to make up for an unpaid part.
      (unpaidKeys.length > 0 && accountedMinor !== input.policyRefundMinor) ||
      JSON.stringify(echo) !== JSON.stringify(request) ||
      amountTotal === null ||
      BigInt(input.settledMinor) > amountTotal ||
      accountedMinor > input.settledMinor ||
      accountedMinor < input.policyRefundMinor
    ) {
      return null;
    }

    const expectedPolicyRefund =
      'refundRule' in request
        ? BigInt(
            Math.max(0, input.settledMinor - request.refundRule.amountMinor)
          )
        : (BigInt(input.settledMinor) * BigInt(request.refundBasisPoints) +
            5_000n) /
          10_000n;
    if (BigInt(input.policyRefundMinor) !== expectedPolicyRefund) return null;

    const fields = {
      collectionResolvedAt: input.collectionResolvedAt,
      completedAt: input.completedAt,
      settledMinor: input.settledMinor,
      refundedMinor: input.refundedMinor,
      policyRefundMinor: input.policyRefundMinor,
      refundsHash: input.refundsHash,
      ...unpaid
    };
    return 'refundRule' in request
      ? Object.freeze({
          ...request,
          proofVersion: 'payment-cancellation-completion-v2' as const,
          ...fields
        })
      : Object.freeze({
          ...request,
          proofVersion: 'payment-cancellation-completion-v1' as const,
          ...fields
        });
  } catch {
    return null;
  }
}

export const paymentCancellationCompletionCapability =
  defineCapability<PaymentCancellationCompletionContract>({
    id: 'payments.cancellation-completion',
    version: 2,
    description:
      'Complete an exact payment cancellation after collection resolution and policy-required refunds are evidenced.'
  });

export type PaymentCancellationCompletionCapability =
  CapabilityContract<PaymentCancellationCompletionContract>;
