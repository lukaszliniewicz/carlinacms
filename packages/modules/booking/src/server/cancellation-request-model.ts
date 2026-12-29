import { createHash } from 'node:crypto';
import {
  normalizePaymentCollectionStopRequest,
  normalizePaymentCancellationCompletionRequest,
  normalizePaymentCancellationCompletionProof
} from '@carlinacms/domain-contracts';
import { bookingCancellationRequests } from './db-schema';

export type BookingCancellationResolution =
  | { readonly mode: 'policy' }
  | {
      readonly mode: 'return-all';
      readonly reason:
        | 'mutual-agreement'
        | 'neither-party-responsible'
        | 'operator-non-performance';
      readonly evidenceReference: string;
    };

export function normalizeBookingCancellationResolution(
  value: unknown
): BookingCancellationResolution | null {
  try {
    if (
      !value ||
      typeof value !== 'object' ||
      Object.getPrototypeOf(value) !== Object.prototype
    )
      return null;
    const descriptors = Object.getOwnPropertyDescriptors(value);
    const mode = descriptors.mode;
    if (!mode?.enumerable || !Object.hasOwn(mode, 'value')) return null;
    const keys =
      mode.value === 'policy'
        ? ['mode']
        : ['mode', 'reason', 'evidenceReference'];
    if (
      Reflect.ownKeys(value).length !== keys.length ||
      !Reflect.ownKeys(value).every(
        (key) => typeof key === 'string' && keys.includes(key)
      )
    )
      return null;
    for (const key of keys)
      if (
        !descriptors[key]?.enumerable ||
        !Object.hasOwn(descriptors[key]!, 'value')
      )
        return null;
    if (mode.value === 'policy') return Object.freeze({ mode: 'policy' });
    const reason: unknown = descriptors.reason!.value;
    const evidenceReference: unknown = descriptors.evidenceReference!.value;
    if (
      mode.value !== 'return-all' ||
      (reason !== 'mutual-agreement' &&
        reason !== 'neither-party-responsible' &&
        reason !== 'operator-non-performance') ||
      !token(evidenceReference, 120) ||
      evidenceReference.length < 4
    )
      return null;
    return Object.freeze({ mode: 'return-all', reason, evidenceReference });
  } catch {
    return null;
  }
}

export function bookingCancellationResolutionPolicyHash(
  policyHash: string,
  resolution: BookingCancellationResolution
): string {
  return createHash('sha256')
    .update('carlinacms.booking.cancellation.resolution.v1\u0000')
    .update(JSON.stringify({ policyHash, resolution }))
    .digest('hex');
}

export interface BookingCancellationRequestInput {
  readonly reservationId: string;
  readonly expectedVersion: number;
  readonly requestId: string;
  readonly correlationId: string;
  readonly reviewedRefundBasisPoints?: number;
  readonly reviewedRetentionMinor?: number;
  readonly resolution?: BookingCancellationResolution;
}
export interface BookingCancellationRequestSummary {
  readonly id: string;
  readonly reservationId: string;
  readonly state: 'requested' | 'collection-stopped' | 'completed';
  readonly version: number;
  readonly requestedAt: string;
  readonly collectionStoppedAt: string | null;
  readonly cancellationComplete: boolean;
  readonly completedAt: string | null;
}
export type BookingCancellationRequestResult =
  | { readonly ok: true; readonly value: BookingCancellationRequestSummary }
  | {
      readonly ok: false;
      readonly code: 'invalid-input' | 'not-found' | 'conflict' | 'unavailable';
    };
/** What one run of the cancellation worker achieved. */
export type BookingCancellationAdvanceResult =
  | BookingCancellationRequestResult
  /** The bank has not finished the refund, or the provider does not have it. */
  | {
      readonly ok: false;
      readonly code: 'refund-pending';
      readonly requestedAt: string;
    }
  /** The refund ended without reaching the guest. */
  | { readonly ok: false; readonly code: 'refund-failed' };
export const BOOKING_CANCELLATION_OWNER = 'carlinacms.booking';
export const BOOKING_CANCELLATION_TOPIC =
  'reservation-cancellation-collection-stop';
export const BOOKING_CANCELLATION_CONTRACT =
  'booking-cancellation-collection-stop-v1';
export const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
export const hash = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const token = (value: unknown, max: number): value is string =>
  typeof value === 'string' &&
  value.length <= max &&
  /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(value);
export function normalize(
  input: unknown
): BookingCancellationRequestInput | null {
  try {
    if (
      !input ||
      typeof input !== 'object' ||
      Object.getPrototypeOf(input) !== Object.prototype
    )
      return null;
    const keys = Reflect.ownKeys(input);
    const allowed = [
      'reservationId',
      'expectedVersion',
      'requestId',
      'correlationId',
      'reviewedRefundBasisPoints',
      'reviewedRetentionMinor',
      'resolution'
    ];
    if (
      !keys.every((key) => typeof key === 'string' && allowed.includes(key)) ||
      (keys.includes('reviewedRefundBasisPoints') &&
        keys.includes('reviewedRetentionMinor'))
    )
      return null;
    const result: Record<string, unknown> = {};
    for (const key of [
      'reservationId',
      'expectedVersion',
      'requestId',
      'correlationId'
    ]) {
      const field = Object.getOwnPropertyDescriptor(input, key);
      if (!field?.enumerable || !Object.hasOwn(field, 'value')) return null;
      result[key] = field.value;
    }
    if (keys.includes('resolution')) {
      const field = Object.getOwnPropertyDescriptor(input, 'resolution');
      if (!field?.enumerable || !Object.hasOwn(field, 'value')) return null;
      const resolution = normalizeBookingCancellationResolution(field.value);
      if (!resolution) return null;
      result.resolution = resolution;
    }
    if (
      keys.includes('reviewedRefundBasisPoints') ||
      keys.includes('reviewedRetentionMinor')
    ) {
      const retention = keys.includes('reviewedRetentionMinor');
      const reviewKey = retention
        ? 'reviewedRetentionMinor'
        : 'reviewedRefundBasisPoints';
      const field = Object.getOwnPropertyDescriptor(input, reviewKey);
      if (!field?.enumerable || !Object.hasOwn(field, 'value')) return null;
      if (
        typeof field.value !== 'number' ||
        !Number.isSafeInteger(field.value) ||
        field.value < 0 ||
        field.value > (retention ? Number.MAX_SAFE_INTEGER : 10000)
      )
        return null;
      result[reviewKey] = field.value;
    }
    if (
      typeof result.reservationId !== 'string' ||
      !uuid.test(result.reservationId) ||
      typeof result.expectedVersion !== 'number' ||
      !Number.isInteger(result.expectedVersion) ||
      result.expectedVersion < 1 ||
      result.expectedVersion > 2147483647 ||
      typeof result.requestId !== 'string' ||
      !uuid.test(result.requestId) ||
      !token(result.correlationId, 120)
    )
      return null;
    return Object.freeze(result as unknown as BookingCancellationRequestInput);
  } catch {
    return null;
  }
}
export type RequestRow = typeof bookingCancellationRequests.$inferSelect;
export function stopRequest(row: RequestRow) {
  const request = normalizePaymentCollectionStopRequest({
    cancellationId: row.id,
    bindings: row.bindings,
    correlationId: row.correlationId
  });
  if (
    !request ||
    hash(request.bindings) !== row.bindingsHash ||
    !uuid.test(row.reservationId) ||
    !uuid.test(row.scheduleId) ||
    !/^[a-f0-9]{64}$/u.test(row.quoteSnapshotHash) ||
    !/^[a-f0-9]{64}$/u.test(row.scheduleSnapshotHash) ||
    !normalize({
      reservationId: row.reservationId,
      expectedVersion: row.reservationVersion,
      requestId: row.requestId,
      correlationId: row.correlationId
    }) ||
    !token(row.actorReference, 36)
  )
    throw new Error('Invalid cancellation request evidence.');
  const resolution =
    row.resolution == null
      ? null
      : normalizeBookingCancellationResolution(row.resolution);
  if (row.resolution != null && !resolution)
    throw new Error('Invalid cancellation resolution evidence.');
  const expectedHash = hash({
    reservationId: row.reservationId,
    expectedVersion: row.reservationVersion,
    requestId: row.requestId,
    correlationId: row.correlationId,
    actorReference: row.actorReference,
    bindingsHash: row.bindingsHash,
    quoteSnapshotHash: row.quoteSnapshotHash,
    scheduleSnapshotHash: row.scheduleSnapshotHash,
    ...(resolution ? { resolution } : {})
  });
  if (row.requestHash !== expectedHash)
    throw new Error('Cancellation request fingerprint mismatch.');
  summary(row);
  return request;
}
function storedProofHash(row: RequestRow): string | null {
  if (!row.financialProof || typeof row.financialProof !== 'object')
    return null;
  const fields = Object.getOwnPropertyDescriptors(row.financialProof);
  const request = normalizePaymentCancellationCompletionRequest({
    cancellationId: row.id,
    bindings: row.bindings,
    correlationId: row.correlationId,
    evaluatedAt: row.requestedAt.toISOString(),
    ...(Object.hasOwn(fields, 'refundRule')
      ? { refundRule: fields.refundRule?.value as unknown }
      : { refundBasisPoints: fields.refundBasisPoints?.value as unknown }),
    policyHash: fields.policyHash?.value as unknown
  });
  const proof =
    request &&
    normalizePaymentCancellationCompletionProof(row.financialProof, request);
  return proof ? hash(proof) : null;
}
export function summary(row: RequestRow): BookingCancellationRequestSummary {
  const validDate = (value: unknown): value is Date =>
    value instanceof Date && Number.isFinite(value.getTime());
  if (!validDate(row.requestedAt) || !validDate(row.updatedAt))
    throw new Error('Invalid cancellation request timestamps.');
  const unfinished =
    row.completedAt === null &&
    row.financialProof === null &&
    row.financialProofHash === null;
  const stopped =
    validDate(row.collectionStoppedAt) &&
    row.collectionStoppedAt >= row.requestedAt &&
    row.updatedAt >= row.collectionStoppedAt;
  const valid =
    row.state === 'requested'
      ? row.lockVersion === 1 &&
        row.collectionStoppedAt === null &&
        row.updatedAt.getTime() === row.requestedAt.getTime() &&
        unfinished
      : row.state === 'collection-stopped'
        ? row.lockVersion === 2 && stopped && unfinished
        : row.state === 'completed' &&
          row.lockVersion === 3 &&
          stopped &&
          validDate(row.completedAt) &&
          row.completedAt >= row.collectionStoppedAt! &&
          row.updatedAt.getTime() === row.completedAt.getTime() &&
          row.financialProof !== null &&
          row.financialProofHash !== null &&
          row.financialProofHash === storedProofHash(row);
  if (!valid) throw new Error('Invalid cancellation request lifecycle.');
  return Object.freeze({
    id: row.id,
    reservationId: row.reservationId,
    state: row.state as BookingCancellationRequestSummary['state'],
    version: row.lockVersion,
    requestedAt: row.requestedAt.toISOString(),
    collectionStoppedAt: row.collectionStoppedAt?.toISOString() ?? null,
    cancellationComplete: row.state === 'completed',
    completedAt: row.completedAt?.toISOString() ?? null
  });
}
export const failure = (
  code: Extract<BookingCancellationRequestResult, { ok: false }>['code']
): BookingCancellationRequestResult => ({ ok: false, code });
