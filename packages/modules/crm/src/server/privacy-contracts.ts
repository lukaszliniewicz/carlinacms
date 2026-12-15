import type {
  DataSubjectActionEvidenceV2,
  DataSubjectRectificationActionEvidenceV2,
  DataSubjectExportRecord,
  DataSubjectExportResultV2,
  DataSubjectIdentityResolution,
  DataSubjectInspectionV2,
  DataSubjectRetentionAuditReferenceV2,
  DataSubjectRetentionExecutionContext,
  DataSubjectRetentionParticipantRectificationRequestV2,
  DataSubjectRetentionParticipantAnonymizationRequestV2,
  DataSubjectRetentionParticipantRegistrationV2,
  TrustedDataSubjectRetentionReviewTokenCarrierV2,
  TrustedDataSubjectRetentionAuditContextV2,
  DataSubjectRetentionParticipantV2
} from '@carlinacms/core/private-domain-capabilities';
import type { CrmClock, CrmIdFactory } from './contracts';
import type { CrmDatabase } from './database';

/** The reviewed export flow remains explicitly two-stage and one-use. */
export const CRM_PRIVACY_REVIEW_OPERATION = 'export' as const;
export const CRM_PRIVACY_ANONYMIZATION_OPERATION = 'anonymize' as const;
export const CRM_PRIVACY_REVIEW_TTL_MS = 10 * 60 * 1000;
/** 32 random bytes in the default base64url encoding (43 characters). */
export const CRM_PRIVACY_TOKEN_MIN = 43;
export const CRM_PRIVACY_TOKEN_MAX = 256;
/** The first CRM rectification field is deliberately owner-scoped. */
export const CRM_PRIVACY_RECTIFICATION_FIELD_CODES = Object.freeze([
  'crm.party.preferred-locale'
] as const);
export type CrmPrivacyRectificationFieldCode =
  (typeof CRM_PRIVACY_RECTIFICATION_FIELD_CODES)[number];

export type CrmPrivacyActionOperation =
  'restrict' | 'anonymize' | 'place-legal-hold' | 'release-legal-hold';
export type CrmPrivacyOperation = typeof CRM_PRIVACY_REVIEW_OPERATION;
export type CrmPrivacyRectificationOperation = 'rectify';

export interface CrmPrivacyHashProvider {
  /** Returns a lowercase SHA-256 hex digest. */
  hash(value: string): string;
}

/**
 * Installation-owned keyed protection for low-entropy rectification values.
 * Implementations must return a lowercase 256-bit MAC. There is deliberately
 * no unkeyed fallback: locale candidates are enumerable.
 */
export interface CrmPrivacyRectificationFingerprintProtector {
  protect(canonicalRequest: string): Promise<string>;
}

export interface CrmPrivacyTokenProvider {
  /** Generates a high-entropy token which is returned exactly once. */
  next(): string;
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- Public type extension point retained for declaration merging.
export interface CrmPrivacyAuditContext extends DataSubjectRetentionAuditReferenceV2 {}
export type CrmPrivacyTrustedAuditContext =
  TrustedDataSubjectRetentionAuditContextV2;

export interface CrmPrivacyExportRequest {
  readonly identityResolution: DataSubjectIdentityResolution;
  readonly requestId: string;
  readonly maxRecords: number;
  readonly maxBytes: number;
}

export interface CrmPrivacyConfirmExportRequest extends CrmPrivacyExportRequest {
  readonly reviewToken: string;
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- Public type extension point retained for declaration merging.
export interface CrmPrivacyAnonymizationRequest extends DataSubjectRetentionParticipantAnonymizationRequestV2 {}

export interface CrmPrivacyAnonymizationReviewPreview {
  readonly operation: typeof CRM_PRIVACY_ANONYMIZATION_OPERATION;
  readonly requestId: string;
  readonly canonicalSubjectId: string;
  readonly canonicalVersion: number;
  readonly familyCommitment: string;
  readonly retainEvidence: true;
  /** Returned exactly once; never stored, audited, or returned by confirm. */
  readonly reviewToken: string;
  readonly expiresAt: string;
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- Public type extension point retained for declaration merging.
export interface CrmPrivacyActionRequest extends DataSubjectRetentionExecutionContext {}
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- Public type extension point retained for declaration merging.
export interface CrmPrivacyRectificationRequest extends DataSubjectRetentionParticipantRectificationRequestV2 {}

/** PII-free request fingerprint inputs; the raw review token is never present. */
export interface CrmPrivacyReviewIssueRequest extends CrmPrivacyExportRequest {
  readonly requestHash: string;
  readonly tokenHash: string;
  readonly actorId: string;
  readonly auditCorrelationId: string;
  readonly expiresAt: Date;
  readonly now: Date;
  readonly idFactory: CrmIdFactory;
}

export interface CrmPrivacyReviewConsumeRequest extends CrmPrivacyConfirmExportRequest {
  readonly requestHash: string;
  readonly tokenHash: string;
  readonly actorId: string;
  readonly auditCorrelationId: string;
  readonly now: Date;
}

export interface CrmPrivacyAnonymizationReviewIssueRequest extends CrmPrivacyAnonymizationRequest {
  readonly requestHash: string;
  readonly tokenHash: string;
  readonly actorId: string;
  readonly auditCorrelationId: string;
  readonly expiresAt: Date;
  readonly now: Date;
  readonly idFactory: CrmIdFactory;
}

export interface CrmPrivacyReviewPreview {
  readonly operation: CrmPrivacyOperation;
  readonly requestId: string;
  readonly canonicalSubjectId: string;
  readonly canonicalVersion: number;
  readonly familyCommitment: string;
  readonly maxRecords: number;
  readonly maxBytes: number;
  /** Returned exactly once; never stored, audited, or returned by confirm. */
  readonly reviewToken: string;
  readonly expiresAt: string;
}

export type CrmPrivacyReviewIssueOutcome =
  'issued' | 'duplicate' | 'conflict' | 'unavailable';

/** The consume step never returns records or any other export material. */
export type CrmPrivacyReviewConsumeOutcome =
  'consumed' | 'conflict' | 'unavailable';

export interface CrmPrivacyRepository {
  inspect(
    identity: DataSubjectIdentityResolution
  ): Promise<DataSubjectInspectionV2>;
  issueReview(
    request: CrmPrivacyReviewIssueRequest
  ): Promise<CrmPrivacyReviewIssueOutcome>;
  issueAnonymizationReview(
    request: CrmPrivacyAnonymizationReviewIssueRequest
  ): Promise<CrmPrivacyReviewIssueOutcome>;
  consumeReview(
    request: CrmPrivacyReviewConsumeRequest
  ): Promise<CrmPrivacyReviewConsumeOutcome>;
  /** Trusted coordinator seam; direct calls fail closed before review consumption. */
  export(
    request: CrmPrivacyExportRequest,
    audit: CrmPrivacyAuditContext
  ): Promise<DataSubjectExportResultV2>;
  restrict(
    request: CrmPrivacyActionRequest,
    audit: CrmPrivacyAuditContext
  ): Promise<DataSubjectActionEvidenceV2>;
  placeLegalHold(
    request: CrmPrivacyActionRequest,
    audit: CrmPrivacyAuditContext
  ): Promise<DataSubjectActionEvidenceV2>;
  releaseLegalHold(
    request: CrmPrivacyActionRequest,
    audit: CrmPrivacyAuditContext
  ): Promise<DataSubjectActionEvidenceV2>;
  rectify(
    request: CrmPrivacyRectificationRequest,
    audit: CrmPrivacyAuditContext
  ): Promise<DataSubjectRectificationActionEvidenceV2>;
  anonymize(
    request: CrmPrivacyAnonymizationRequest,
    audit: CrmPrivacyAuditContext,
    reviewToken: string
  ): Promise<DataSubjectActionEvidenceV2>;
}

export interface CrmPrivacyRepositoryOptions {
  readonly database: CrmDatabase;
  readonly rectificationFingerprintProtector: CrmPrivacyRectificationFingerprintProtector;
  readonly idFactory?: CrmIdFactory;
  readonly hashProvider?: CrmPrivacyHashProvider;
  readonly clock?: CrmClock;
}

export interface CrmPrivacyServiceOptions {
  readonly repository: CrmPrivacyRepository;
  readonly clock?: CrmClock;
  readonly idFactory?: CrmIdFactory;
  readonly tokenProvider?: CrmPrivacyTokenProvider;
  readonly hashProvider?: CrmPrivacyHashProvider;
  readonly reviewTtlMs?: number;
}

export type CrmPrivacyResult<T> =
  | { readonly ok: true; readonly status: 200; readonly data: T }
  | {
      readonly ok: false;
      readonly status: 400 | 404 | 409 | 413 | 503;
      readonly code:
        | 'invalid-input'
        | 'not-found'
        | 'conflict'
        | 'limit-exceeded'
        | 'unavailable';
      /** Stable, bounded message. It never includes provider/PII data. */
      readonly message: string;
    };

export interface CrmPrivacyService {
  inspect(
    identity: DataSubjectIdentityResolution
  ): Promise<DataSubjectInspectionV2>;
  prepareExport(
    request: CrmPrivacyExportRequest,
    audit: CrmPrivacyTrustedAuditContext
  ): Promise<CrmPrivacyResult<CrmPrivacyReviewPreview>>;
  confirmExport(
    request: CrmPrivacyConfirmExportRequest,
    audit: CrmPrivacyTrustedAuditContext
  ): Promise<CrmPrivacyResult<DataSubjectExportResultV2>>;
  prepareAnonymization(
    request: CrmPrivacyAnonymizationRequest,
    audit: CrmPrivacyTrustedAuditContext
  ): Promise<CrmPrivacyResult<CrmPrivacyAnonymizationReviewPreview>>;
  confirmAnonymization(
    request: CrmPrivacyAnonymizationRequest,
    audit: CrmPrivacyTrustedAuditContext,
    reviewTokenCarrier: TrustedDataSubjectRetentionReviewTokenCarrierV2
  ): Promise<CrmPrivacyResult<DataSubjectActionEvidenceV2>>;
  restrict(
    request: DataSubjectRetentionExecutionContext,
    audit: CrmPrivacyTrustedAuditContext
  ): Promise<CrmPrivacyResult<DataSubjectActionEvidenceV2>>;
  placeLegalHold(
    request: DataSubjectRetentionExecutionContext,
    audit: CrmPrivacyTrustedAuditContext
  ): Promise<CrmPrivacyResult<DataSubjectActionEvidenceV2>>;
  releaseLegalHold(
    request: DataSubjectRetentionExecutionContext,
    audit: CrmPrivacyTrustedAuditContext
  ): Promise<CrmPrivacyResult<DataSubjectActionEvidenceV2>>;
}

export type CrmPrivacyParticipantOptions = CrmPrivacyRepositoryOptions;

export interface CrmPrivacyParticipantComposition {
  readonly participant: DataSubjectRetentionParticipantV2;
  /** Ready to pass directly to the V2 composition normalizer. */
  readonly registration: DataSubjectRetentionParticipantRegistrationV2;
  readonly service: CrmPrivacyService;
  readonly repository: CrmPrivacyRepository;
}

/** Static contract helper for tests and installation-side export assertions. */
export function isSafeCrmPrivacyExportRecord(
  value: unknown
): value is DataSubjectExportRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<DataSubjectExportRecord>;
  if (
    typeof record.recordType !== 'string' ||
    typeof record.recordId !== 'string' ||
    !record.fields ||
    typeof record.fields !== 'object' ||
    Array.isArray(record.fields)
  )
    return false;
  if (/(?:source|provenance|payload|audit)/iu.test(record.recordType))
    return false;
  return Object.keys(record.fields).every((key) => {
    return !/(?:lookup|source[_-]?key|payload|token|audit)/iu.test(key);
  });
}

/** Canonical operation fingerprint shared by each mutating participant call. */
function canonicalCrmPrivacyIdentityEnvelope(
  operation:
    | CrmPrivacyOperation
    | CrmPrivacyActionOperation
    | CrmPrivacyRectificationOperation,
  request: {
    readonly requestId: string;
    readonly identityResolution: DataSubjectIdentityResolution;
  }
): Record<string, unknown> {
  return {
    domain: 'carlinacms:crm:privacy-operation:v2',
    operation,
    requestId: request.requestId,
    requestedSubjectId: request.identityResolution.requestedSubjectId,
    canonicalSubjectId: request.identityResolution.canonicalSubjectId,
    canonicalState: request.identityResolution.canonicalState,
    canonicalVersion: request.identityResolution.canonicalVersion,
    familyCommitment: request.identityResolution.familyCommitment,
    correlationId: request.identityResolution.correlationId,
    memberSubjectIds: [...request.identityResolution.memberSubjectIds].sort()
  };
}

/** Canonical fingerprint for one owner-scoped rectification request. */
export function canonicalCrmPrivacyRectificationRequest(
  request: CrmPrivacyRectificationRequest
): string {
  return JSON.stringify({
    ...canonicalCrmPrivacyIdentityEnvelope('rectify', request),
    expectedCanonicalVersion: request.expectedCanonicalVersion,
    fields: [...request.fields]
      .map((field) => ({ fieldCode: field.fieldCode, value: field.value }))
      .sort((left, right) =>
        left.fieldCode < right.fieldCode
          ? -1
          : left.fieldCode > right.fieldCode
            ? 1
            : 0
      )
  });
}

export function canonicalCrmPrivacyActionRequest(
  operation: CrmPrivacyActionOperation,
  request: CrmPrivacyActionRequest
): string {
  return JSON.stringify(
    canonicalCrmPrivacyIdentityEnvelope(operation, request)
  );
}

export function canonicalCrmPrivacyExportRequest(
  request: CrmPrivacyExportRequest
): string {
  return JSON.stringify({
    domain: 'carlinacms:crm:privacy-export-review:v1',
    requestId: request.requestId,
    canonicalSubjectId: request.identityResolution.canonicalSubjectId,
    canonicalVersion: request.identityResolution.canonicalVersion,
    familyCommitment: request.identityResolution.familyCommitment,
    correlationId: request.identityResolution.correlationId,
    memberSubjectIds: [...request.identityResolution.memberSubjectIds].sort(),
    maxRecords: request.maxRecords,
    maxBytes: request.maxBytes
  });
}

export function canonicalCrmPrivacyAnonymizationRequest(
  request: CrmPrivacyAnonymizationRequest
): string {
  return JSON.stringify({
    domain: 'carlinacms:crm:privacy-anonymization-review:v1',
    requestId: request.requestId,
    requestedSubjectId: request.identityResolution.requestedSubjectId,
    canonicalSubjectId: request.identityResolution.canonicalSubjectId,
    canonicalState: request.identityResolution.canonicalState,
    canonicalVersion: request.identityResolution.canonicalVersion,
    familyCommitment: request.identityResolution.familyCommitment,
    correlationId: request.identityResolution.correlationId,
    memberSubjectIds: [...request.identityResolution.memberSubjectIds].sort(),
    expectedCanonicalVersion: request.expectedCanonicalVersion,
    retainEvidence: request.retainEvidence
  });
}
