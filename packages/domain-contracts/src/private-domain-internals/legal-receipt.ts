import {
  defineCapability,
  type CapabilityContract
} from '@carlinacms/core/capabilities';
import type { PrivateDomainCorrelationId, PrivateDomainId } from './shared';

/** A required contract/policy evidence receipt, not optional-purpose state. */
export type LegalReceiptKind = 'presented' | 'acknowledged';

/** Closed provenance channels accepted by the legal-evidence capability. */
export type LegalReceiptChannel =
  'web' | 'admin' | 'api' | 'email' | 'sms' | 'system' | 'import';

/**
 * Request for one exact localized legal-document receipt. The provider, not
 * the caller, resolves the trusted localized snapshot and its content hash.
 * This prevents a caller from asserting a hash for content it did not show.
 */
export interface LegalReceiptRequest {
  /** Caller-owned stable subject identity, at most legalReceiptSubjectIdCharacters. */
  readonly subjectId: PrivateDomainId;
  /** Caller-owned party identity, at most legalReceiptPartyIdCharacters. */
  readonly partyId: PrivateDomainId;
  /** Caller-owned stable receipt identity, at most legalReceiptIdCharacters, reused on an idempotent retry. */
  readonly receiptId: PrivateDomainId;
  /** Stable document code, at most legalDocumentCodeCharacters. */
  readonly documentCode: string;
  /** Immutable version label, at most legalDocumentVersionLabelCharacters. */
  readonly versionLabel: string;
  /** Requested locale, at most legalDocumentLocaleCharacters. */
  readonly locale: string;
  readonly kind: LegalReceiptKind;
  readonly channel: LegalReceiptChannel;
  /** Idempotency key, at most legalReceiptRequestIdCharacters. */
  readonly requestId: string;
  /** Caller-supplied occurrence time; providers must validate it. */
  readonly occurredAt: Date;
  readonly correlationId: PrivateDomainCorrelationId;
}

export type LegalReceiptOutcome = 'recorded' | 'replayed';

/** Immutable provider result containing the exact trusted document snapshot. */
export interface LegalReceiptSnapshot {
  readonly receiptId: PrivateDomainId;
  readonly subjectId: PrivateDomainId;
  readonly partyId: PrivateDomainId;
  readonly documentCode: string;
  readonly versionLabel: string;
  readonly locale: string;
  /** Lowercase SHA-256 hex; exactly legalReceiptContentHashCharacters long. */
  readonly contentHash: string;
  readonly kind: LegalReceiptKind;
  readonly channel: LegalReceiptChannel;
  readonly requestId: string;
  /** Canonical UTC ISO-8601 timestamp returned as an immutable string. */
  readonly occurredAt: string;
  /** Persistence timestamp assigned by the provider, distinct from occurredAt. */
  readonly recordedAt: string;
  readonly correlationId: PrivateDomainCorrelationId;
}

export type LegalReceiptErrorCode =
  'invalid-input' | 'not-found' | 'conflict' | 'unavailable';

/** Stable failure data; providers must not put provider messages here. */
export interface LegalReceiptError {
  readonly code: LegalReceiptErrorCode;
  readonly retryable: boolean;
  readonly correlationId: PrivateDomainCorrelationId;
}

export type LegalReceiptResult =
  | {
      readonly ok: true;
      readonly value: LegalReceiptSnapshot;
      readonly outcome: LegalReceiptOutcome;
    }
  | {
      readonly ok: false;
      readonly error: LegalReceiptError;
    };

/**
 * Installation-owned provider boundary for required legal-document evidence.
 * It intentionally does not expose optional consent state, legal prose,
 * database IDs, ORM types, or provider SDK payloads.
 */
export interface LegalReceiptContract {
  recordReceipt(request: LegalReceiptRequest): Promise<LegalReceiptResult>;
}

export const legalReceiptCapability = defineCapability<LegalReceiptContract>({
  id: 'legal.document-receipt',
  version: 1,
  description:
    'Record exact localized legal-document presentation and acknowledgement evidence.'
});

export type LegalReceiptCapability = CapabilityContract<LegalReceiptContract>;
