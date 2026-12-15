import {
  isValidDataSubjectRetentionRequestId,
  type DataSubjectRetentionReviewTokenCarrierReferenceV2,
  type TrustedDataSubjectRetentionAuditContextV2,
  type TrustedDataSubjectRetentionReviewTokenCarrierV2
} from '@carlinacms/core/private-domain-capabilities';
import { isTrustedDataSubjectRetentionAuditContextV2 } from './privacy-audit';

/**
 * The default CRM review token is 32 random bytes in base64url form. Keep the
 * platform boundary compatible with that contract while allowing a bounded
 * installation-owned token provider.
 */
export const DATA_SUBJECT_RETENTION_REVIEW_TOKEN_MIN = 43;
export const DATA_SUBJECT_RETENTION_REVIEW_TOKEN_MAX = 256;

const trustedReviewTokenCarriers = new WeakSet<object>();
const reviewTokenCarrierTokens = new WeakMap<object, string>();

function validRequestId(value: unknown): value is string {
  return (
    isValidDataSubjectRetentionRequestId(value) &&
    value.trim() === value &&
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    !/[\u0000-\u001f\u007f]/u.test(value)
  );
}

function validReviewToken(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= DATA_SUBJECT_RETENTION_REVIEW_TOKEN_MIN &&
    value.length <= DATA_SUBJECT_RETENTION_REVIEW_TOKEN_MAX &&
    value.trim() === value &&
    /^[A-Za-z0-9_-]+$/u.test(value)
  );
}

/**
 * Validate the carrier reference without invoking getters or accepting hidden
 * request fields. The issuer copies only these two values into its own frozen
 * object, so a caller cannot smuggle a token into the safe carrier.
 */
function validatedReviewTokenCarrierRequestId(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null;
  try {
    const keys = Reflect.ownKeys(value);
    if (
      keys.length !== 2 ||
      !keys.includes('operation') ||
      !keys.includes('requestId')
    ) {
      return null;
    }
    const operation = Object.getOwnPropertyDescriptor(value, 'operation');
    const requestId = Object.getOwnPropertyDescriptor(value, 'requestId');
    if (
      !operation ||
      !('value' in operation) ||
      operation.value !== 'anonymize' ||
      !requestId ||
      !('value' in requestId) ||
      !validRequestId(requestId.value)
    ) {
      return null;
    }
    return requestId.value;
  } catch {
    return null;
  }
}

/**
 * Issue a transient, non-consuming token carrier after the request has crossed
 * the trusted staff/admin boundary. The raw token is retained only in a
 * module-private WeakMap keyed by the frozen safe carrier and is never part of
 * that object. Carrier authenticity is not ledger validity or a permission
 * decision; the review-owning finalizer must atomically validate and consume its own
 * persisted review record before mutation.
 */
export function issueDataSubjectRetentionReviewTokenCarrierV2(
  audit: TrustedDataSubjectRetentionAuditContextV2,
  reference: DataSubjectRetentionReviewTokenCarrierReferenceV2,
  rawToken: string
): TrustedDataSubjectRetentionReviewTokenCarrierV2 {
  const requestId = validatedReviewTokenCarrierRequestId(reference);
  if (
    !isTrustedDataSubjectRetentionAuditContextV2(audit) ||
    audit.surface !== 'admin' ||
    requestId === null ||
    !validReviewToken(rawToken)
  ) {
    throw new Error(
      'Data-subject retention review token carrier input is invalid.'
    );
  }
  const carrier = Object.freeze({
    operation: 'anonymize' as const,
    requestId
  }) as TrustedDataSubjectRetentionReviewTokenCarrierV2;
  trustedReviewTokenCarriers.add(carrier);
  reviewTokenCarrierTokens.set(carrier, rawToken);
  return carrier;
}

/**
 * Runtime carrier-authenticity check. A frozen structural clone is
 * intentionally not trusted because it cannot carry the module-private
 * identity. Authenticity says only that the exact raw token crossed the
 * trusted server/admin boundary; it does not prove ledger existence, validity,
 * actor, fingerprint, family, version, correlation, expiry, or consumption.
 */
export function isTrustedDataSubjectRetentionReviewTokenCarrierV2(
  value: unknown
): value is TrustedDataSubjectRetentionReviewTokenCarrierV2 {
  try {
    return (
      Boolean(value && typeof value === 'object') &&
      Object.isFrozen(value) &&
      trustedReviewTokenCarriers.has(value as object)
    );
  } catch {
    return false;
  }
}

/**
 * Retrieve the carried raw token without consuming it. Invalid or counterfeit
 * values return `undefined` and never echo or expose input data. The finalizer
 * remains responsible for atomic persisted-review validation and consumption.
 */
export function dataSubjectRetentionReviewTokenFromCarrierV2(
  value: unknown
): string | undefined {
  try {
    if (!isTrustedDataSubjectRetentionReviewTokenCarrierV2(value))
      return undefined;
    return reviewTokenCarrierTokens.get(value as object);
  } catch {
    return undefined;
  }
}
