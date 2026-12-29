import {
  normalizePaymentCancellationInspectionSnapshot,
  type PaymentCancellationInspectionContract,
  type PaymentCancellationInspectionSnapshot
} from '@carlinacms/domain-contracts';
import {
  assessBookingCancellationPolicy,
  type BookingCancellationPolicyAssessment
} from './cancellation-policy';
import {
  normalizeBookingCancellationResolution,
  bookingCancellationResolutionPolicyHash,
  type BookingCancellationResolution
} from './cancellation-request-model';
import type { BookingDatabase } from './database';
import { readBookingCancellationEvidence } from './repository-internals/cancellation-evidence';
import { hasUnfinishedBookingPriceAdjustment } from './repository-internals/price-adjustment-evidence';

export interface BookingCancellationPreflightRequest {
  readonly reservationId: string;
  readonly expectedVersion: number;
  readonly correlationId: string;
  readonly resolution?: BookingCancellationResolution;
}
export type BookingCancellationPreflightResult =
  | {
      readonly ok: false;
      readonly code:
        | 'invalid-input'
        | 'unavailable'
        | 'changed'
        | 'unsupported-policy'
        /** A price adjustment or its refund is still being carried out. */
        | 'price-adjustment-pending';
    }
  | {
      readonly ok: true;
      readonly executionAvailable: false;
      readonly reservationId: string;
      readonly reservationVersion: number;
      readonly scheduleId: string;
      readonly bookingRecheckedAt: string;
      readonly payments: PaymentCancellationInspectionSnapshot;
      readonly policy: BookingCancellationPolicyAssessment;
      readonly resolution?: BookingCancellationResolution;
      readonly recordedSettledMinor: number;
      readonly recordedRefundedMinor: number;
      /** Refunds of price adjustments that failed. Staff return them; this cancellation does not. */
      readonly failedPriceRefundMinor: number;
      /** A ledger estimate, withheld while a refund or dispute is unresolved; never an instruction. */
      readonly indicatedAdditionalRefundMinor: number | null;
    };

function normalize(
  value: BookingCancellationPreflightRequest
): BookingCancellationPreflightRequest | null {
  try {
    if (
      !value ||
      typeof value !== 'object' ||
      Object.getPrototypeOf(value) !== Object.prototype ||
      Reflect.ownKeys(value).length !==
        (Object.hasOwn(value, 'resolution') ? 4 : 3)
    )
      return null;
    const fields = ['reservationId', 'expectedVersion', 'correlationId'].map(
      (key) => Object.getOwnPropertyDescriptor(value, key)
    );
    if (
      fields.some(
        (field) => !field?.enumerable || !Object.hasOwn(field, 'value')
      )
    )
      return null;
    const [id, version, correlation] = fields.map(
      (field) => field?.value as unknown
    );
    if (
      typeof id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
        id
      ) ||
      typeof version !== 'number' ||
      !Number.isInteger(version) ||
      version < 1 ||
      version > 2_147_483_647 ||
      typeof correlation !== 'string' ||
      correlation.length > 120 ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(correlation)
    )
      return null;
    let resolution: BookingCancellationResolution | null = null;
    if (Object.hasOwn(value, 'resolution')) {
      const field = Object.getOwnPropertyDescriptor(value, 'resolution');
      if (!field?.enumerable || !Object.hasOwn(field, 'value')) return null;
      resolution = normalizeBookingCancellationResolution(field.value);
      if (!resolution) return null;
    }
    return Object.freeze({
      reservationId: id,
      expectedVersion: version,
      correlationId: correlation,
      ...(resolution ? { resolution } : {})
    });
  } catch {
    return null;
  }
}

/**
 * Trusted server-only diagnostic. The installation must authorize staff access.
 * No mutation, collection fence, provider verification, cancellation permission,
 * or availability release follows from a successful read. Re-run before planning;
 * execution requires a separate durable workflow with fresh write-time guards.
 */
export function createBookingCancellationPreflight(options: {
  readonly database: BookingDatabase;
  readonly payments: PaymentCancellationInspectionContract;
}) {
  return async (
    input: BookingCancellationPreflightRequest
  ): Promise<BookingCancellationPreflightResult> => {
    const request = normalize(input);
    if (!request) return { ok: false, code: 'invalid-input' };
    try {
      const before = await readBookingCancellationEvidence(
        options.database,
        request
      );
      if (!before)
        return {
          ok: false,
          code: (await hasUnfinishedBookingPriceAdjustment(
            options.database,
            request.reservationId
          ))
            ? 'price-adjustment-pending'
            : 'unavailable'
        };
      const response = await options.payments.inspectCancellation(
        before.request
      );
      if (!response.ok || response.correlationId !== request.correlationId)
        return { ok: false, code: 'unavailable' };
      const payments = normalizePaymentCancellationInspectionSnapshot(
        response.snapshot,
        before.request
      );
      if (!payments || payments.observedAt < before.readAt)
        return { ok: false, code: 'unavailable' };
      const after = await readBookingCancellationEvidence(
        options.database,
        request
      );
      if (!after || after.fingerprint !== before.fingerprint)
        return { ok: false, code: 'changed' };
      if (after.readAt < payments.observedAt)
        return { ok: false, code: 'unavailable' };
      let recordedSettledMinor = 0;
      let recordedRefundedMinor = 0;
      for (const obligation of payments.obligations) {
        recordedSettledMinor += obligation.settledMinor;
        recordedRefundedMinor += obligation.refundedMinor;
        if (
          !Number.isSafeInteger(recordedSettledMinor) ||
          !Number.isSafeInteger(recordedRefundedMinor)
        )
          return { ok: false, code: 'unavailable' };
      }
      // The policy applies to what the guest paid for the present price, so
      // the refunds of price adjustments stay out of it.
      const { agreedMinor, failedMinor } = before.priceRefunds;
      const policyPaidMinor = recordedSettledMinor - agreedMinor;
      const assessment = assessBookingCancellationPolicy({
        quoteSnapshot: before.quote.snapshot,
        quoteSnapshotHash: before.quote.snapshotHash,
        evaluatedAt: after.readAt,
        amountPaidMinor: policyPaidMinor,
        currency: before.quote.resourceCurrency
      });
      if (
        !assessment.ok ||
        (request.resolution && assessment.value.refundBasisPoints !== null)
      )
        return { ok: false, code: 'unsupported-policy' };
      const policy = request.resolution
        ? Object.freeze({
            ...assessment.value,
            policyHash: bookingCancellationResolutionPolicyHash(
              assessment.value.policyHash,
              request.resolution
            ),
            ...(request.resolution.mode === 'return-all'
              ? {
                  refundRule: Object.freeze({
                    mode: 'retain-fixed-minor' as const,
                    amountMinor: 0
                  }),
                  policyRefundMinor: policyPaidMinor,
                  policyRetainedMinor: 0
                }
              : {})
          })
        : assessment.value;
      // What the site should have returned altogether, as the completion asks
      // Payments for it: a fixed amount is kept from everything paid.
      const refundTargetMinor =
        policy.refundBasisPoints === null
          ? Math.max(
              0,
              recordedSettledMinor -
                (policy.refundRule?.amountMinor ?? 0) -
                failedMinor
            )
          : policy.policyRefundMinor + agreedMinor - failedMinor;
      return Object.freeze({
        ok: true,
        executionAvailable: false,
        reservationId: request.reservationId,
        reservationVersion: request.expectedVersion,
        scheduleId: before.scheduleId,
        bookingRecheckedAt: after.readAt,
        payments,
        policy,
        ...(request.resolution ? { resolution: request.resolution } : {}),
        recordedSettledMinor,
        recordedRefundedMinor,
        failedPriceRefundMinor: failedMinor,
        indicatedAdditionalRefundMinor: payments.obligations.some(
          (row) => row.unresolvedRefundCount > 0 || row.openDisputeCount > 0
        )
          ? null
          : Math.max(0, refundTargetMinor - recordedRefundedMinor)
      });
    } catch {
      return { ok: false, code: 'unavailable' };
    }
  };
}
