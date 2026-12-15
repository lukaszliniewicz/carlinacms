import { createHash } from 'node:crypto';

/**
 * Versioned, provider-neutral evidence committed to a recorded provider
 * event.  Keep this tuple deliberately small: it is a commitment, not a
 * second copy of provider payload or personal data.
 */
export interface PaymentsReconciliationEvidence {
  readonly providerKey: string;
  readonly providerAttemptReference: string;
  readonly outcome: 'settled' | 'failed';
  readonly amountMinor: number;
  readonly currency: string;
}

export const PAYMENTS_RECONCILIATION_FINGERPRINT_VERSION =
  'payments.reconciliation.v1' as const;

/**
 * Computes the stable SHA-256 commitment for normalized reconciliation
 * evidence.  JSON array positions are part of the contract so delimiters or
 * object-key ordering cannot create ambiguous encodings.
 */
export function createPaymentsReconciliationFingerprint(
  evidence: PaymentsReconciliationEvidence
): string {
  const canonicalTuple = [
    PAYMENTS_RECONCILIATION_FINGERPRINT_VERSION,
    evidence.providerKey,
    evidence.providerAttemptReference,
    evidence.outcome,
    evidence.amountMinor,
    evidence.currency
  ] as const;
  return createHash('sha256')
    .update(JSON.stringify(canonicalTuple), 'utf8')
    .digest('hex');
}
