import type {
  DataSubjectActionEvidenceV2,
  DataSubjectDataClass,
  DataSubjectExportResultV2,
  DataSubjectIdentityResolution,
  DataSubjectInspectionV2,
  DataSubjectRetentionAuditReferenceV2,
  DataSubjectRetentionExecutionContext,
  DataSubjectRetentionParticipantAnonymizationRequestV2,
  DataSubjectRetentionParticipantExportRequestV2,
  DataSubjectRetentionParticipantRegistrationV2,
  DataSubjectRetentionParticipantV2,
  RetentionBlockerCode
} from '@carlinacms/core/data-subject-retention';
import type {
  ConsentCatalogueCode,
  ConsentChannelCode,
  ConsentDocumentKind,
  ConsentDocumentVersionState,
  ConsentPrivacyOperation,
  ConsentPrivacyOutcome,
  ConsentPurposeAction,
  ConsentReceiptKind,
  ConsentSubjectState
} from '../types';
import { createHash } from 'node:crypto';
import type { ConsentDatabase } from './database';

/** Immutable tuple identifying the exact localized document snapshot shown. */
export interface ConsentDocumentSnapshotReference {
  readonly documentCode: ConsentCatalogueCode;
  readonly versionLabel: string;
  readonly locale: string;
  /** Lowercase SHA-256 of the canonical localized snapshot. */
  readonly contentHash: string;
}

/**
 * Input to the installation's canonical snapshot hasher. The hash covers
 * these fields, rather than a mutable page revision or an arbitrary payload.
 */
export interface ConsentLocalizedSnapshot {
  readonly documentCode: ConsentCatalogueCode;
  readonly versionLabel: string;
  readonly locale: string;
  readonly title: string;
  readonly bodyHtml: string;
}

const CONSENT_SNAPSHOT_HASH_DOMAIN =
  'carlinacms:consent-localized-snapshot:v1\n';

/**
 * Canonical, domain-separated representation used for evidence hashes.
 *
 * JSON array order is part of the v1 contract. Values are encoded exactly as
 * supplied (no Unicode, whitespace, or HTML normalization), so callers must
 * hash the same sanitized canonical HTML that is persisted and presented.
 */
export function canonicalizeConsentLocalizedSnapshot(
  snapshot: ConsentLocalizedSnapshot
): string {
  return (
    CONSENT_SNAPSHOT_HASH_DOMAIN +
    JSON.stringify([
      snapshot.documentCode,
      snapshot.versionLabel,
      snapshot.locale,
      snapshot.title,
      snapshot.bodyHtml
    ])
  );
}

/** Lowercase SHA-256 for the canonical v1 localized snapshot contract. */
export function computeConsentContentHash(
  snapshot: ConsentLocalizedSnapshot
): string {
  return createHash('sha256')
    .update(canonicalizeConsentLocalizedSnapshot(snapshot), 'utf8')
    .digest('hex');
}

export interface ConsentContentHasher {
  /** Hash one snapshot using the exact v1 canonicalization above. */
  hash(snapshot: ConsentLocalizedSnapshot): string;
}

/**
 * Installation-owned keyed protection for opaque guest/token subjects. The
 * protector must fail if keyed material is unavailable; an unkeyed digest or
 * raw-token persistence is not a supported fallback.
 */
export interface ConsentSubjectTokenProtector {
  /** Protect with the active key only; new subjects are always stored this way. */
  protect(rawToken: string): Promise<ConsentProtectedSubjectToken>;
  /**
   * Return the active protection first, followed by bounded legacy-key
   * candidates. Repositories resolve the set atomically; route adapters must
   * never try candidates one at a time.
   */
  protectForLookup(
    rawToken: string
  ): Promise<readonly ConsentProtectedSubjectToken[]>;
}

export interface ConsentProtectedSubjectToken {
  readonly tokenHash: string;
  readonly tokenKeyId: string;
}

export interface ConsentDocumentRecord {
  readonly id: string;
  readonly code: ConsentCatalogueCode;
  readonly kind: ConsentDocumentKind;
  readonly enabled: boolean;
  readonly lockVersion: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface ConsentDocumentVersionRecord {
  readonly id: string;
  readonly documentId: string;
  readonly versionLabel: string;
  readonly state: ConsentDocumentVersionState;
  readonly effectiveAt?: Date | null;
  readonly publishedAt?: Date | null;
  readonly publishedBy?: string | null;
  readonly lockVersion: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface ConsentDocumentLocalizationRecord extends ConsentDocumentSnapshotReference {
  readonly id: string;
  readonly versionId: string;
  readonly title: string;
  /** Sanitized canonical HTML; unsafe or presentation-mutated HTML is never evidence. */
  readonly bodyHtml: string;
  readonly lockVersion: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface ConsentPurposeRecord {
  readonly id: string;
  readonly code: ConsentCatalogueCode;
  readonly categoryCode: ConsentCatalogueCode;
  readonly policyCode: ConsentCatalogueCode;
  readonly labelMessageKey: string;
  readonly descriptionMessageKey?: string | null;
  readonly active: boolean;
  readonly sortOrder: number;
  readonly lockVersion: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface ConsentSubjectRecord {
  readonly id: string;
  readonly tokenHash?: string | null;
  readonly tokenKeyId?: string | null;
  /** Opaque, nullable reference; this module never imports CRM or creates an FK. */
  readonly partyId?: string | null;
  readonly state: ConsentSubjectState;
  readonly lockVersion: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Metadata-safe service projection; keyed token material never crosses it. */
export interface ConsentSubjectProjection {
  readonly id: string;
  readonly state: ConsentSubjectState;
  readonly partyBound: boolean;
  readonly lockVersion: number;
}

export interface ConsentDocumentReceiptRecord extends ConsentDocumentSnapshotReference {
  readonly id: string;
  readonly subjectId: string;
  readonly documentLocalizationId: string;
  readonly kind: ConsentReceiptKind;
  readonly channelCode: ConsentChannelCode;
  readonly requestId: string;
  /** Stable workflow trace; unlike requestId this is intentionally non-unique. */
  readonly correlationId: string;
  readonly occurredAt: Date;
  readonly createdAt: Date;
}

export interface ConsentPurposeEventRecord {
  readonly id: string;
  readonly subjectId: string;
  readonly purposeId: string;
  readonly action: ConsentPurposeAction;
  readonly notice?: ConsentDocumentSnapshotReference | null;
  readonly channelCode: ConsentChannelCode;
  readonly requestId: string;
  /** Monotonic acceptance order within one subject, assigned under its lock. */
  readonly subjectSequence: number;
  readonly occurredAt: Date;
  readonly createdAt: Date;
}

/** Current state is a projection, never a mutable flag on the purpose event. */
export interface ConsentPurposeState {
  readonly purposeId: string;
  readonly active: boolean;
  readonly latestEventId?: string;
  readonly latestOccurredAt?: Date;
}

export function projectConsentPurposeState(
  events: readonly ConsentPurposeEventRecord[]
): readonly ConsentPurposeState[] {
  const latest = new Map<string, ConsentPurposeEventRecord>();
  for (const event of events) {
    const previous = latest.get(event.purposeId);
    if (
      !previous ||
      event.occurredAt.getTime() > previous.occurredAt.getTime() ||
      (event.occurredAt.getTime() === previous.occurredAt.getTime() &&
        event.subjectSequence > previous.subjectSequence)
    ) {
      latest.set(event.purposeId, event);
    }
  }
  return Object.freeze(
    [...latest.values()]
      .sort((left, right) => left.purposeId.localeCompare(right.purposeId))
      .map((event) =>
        Object.freeze({
          purposeId: event.purposeId,
          active: event.action === 'granted',
          latestEventId: event.id,
          latestOccurredAt: event.occurredAt
        })
      )
  );
}

export interface ConsentPrivacyActionRecord {
  readonly id: string;
  readonly requestId: string;
  /** Lowercase SHA-256 over the complete domain-separated operation request. */
  readonly requestHash: string;
  readonly operation: ConsentPrivacyOperation;
  readonly outcome: ConsentPrivacyOutcome;
  readonly familyCommitment: string;
  readonly canonicalVersion: number;
  readonly actorId: string;
  readonly auditCorrelationId: string;
  readonly retainEvidence?: boolean | null;
  readonly createdAt: Date;
  readonly completedAt?: Date | null;
}

export interface ConsentPrivacyActionBlockerRecord {
  readonly actionId: string;
  readonly blockerCode: RetentionBlockerCode;
  readonly createdAt: Date;
}

export interface ConsentLegalHoldStateRecord {
  /** Opaque reference; deliberately no CRM FK. */
  readonly partyId: string;
  readonly active: boolean;
  readonly reasonCode?: ConsentCatalogueCode | null;
  readonly placedActionId?: string | null;
  readonly releasedActionId?: string | null;
  readonly placedAt?: Date | null;
  readonly releasedAt?: Date | null;
  readonly lockVersion: number;
  readonly updatedAt: Date;
}

export interface ConsentRetentionParticipantDescriptor {
  readonly participantId: string;
  readonly label: string;
  readonly contractVersion: number;
  readonly dataClasses: readonly DataSubjectDataClass[];
  readonly operations: readonly ConsentPrivacyOperation[];
}

export interface ConsentClock {
  now(): Date;
}

export interface ConsentIdFactory {
  next(): string;
}

export interface ConsentPrivacyHashProvider {
  /** Returns a lowercase SHA-256 hex digest. */
  hash(value: string): string;
}

export interface ConsentPublishedDocumentRequest {
  readonly documentCode: ConsentCatalogueCode;
  readonly locale: string;
  readonly at: Date;
}

/**
 * Server-side request for one immutable, version-pinned localized snapshot.
 * Unlike ConsentPublishedDocumentRequest, this never selects the latest
 * eligible version.
 */
export interface ConsentPublishedDocumentVersionRequest {
  readonly documentCode: ConsentCatalogueCode;
  readonly versionLabel: string;
  readonly locale: string;
  readonly at: Date;
}

export interface ConsentCreateSubjectRequest {
  /** Caller-owned stable identity makes retries deterministic. */
  readonly subjectId: string;
  readonly partyId?: string;
  readonly protectedToken?: ConsentProtectedSubjectToken;
}

export interface ConsentBindSubjectRequest {
  readonly subjectId: string;
  readonly partyId: string;
  readonly expectedLockVersion: number;
}

export interface ConsentRecordDocumentReceiptRequest {
  readonly id: string;
  readonly subjectId: string;
  readonly localization: ConsentDocumentLocalizationRecord;
  readonly kind: ConsentReceiptKind;
  readonly channelCode: ConsentChannelCode;
  readonly requestId: string;
  /** Stable workflow trace; it is part of replay matching but is not unique. */
  readonly correlationId: string;
  readonly occurredAt: Date;
}

export interface ConsentRecordPurposeEventRequest {
  readonly id: string;
  readonly subjectId: string;
  readonly purposeId: string;
  readonly action: ConsentPurposeAction;
  readonly notice?: ConsentDocumentLocalizationRecord | null;
  readonly channelCode: ConsentChannelCode;
  readonly requestId: string;
  readonly occurredAt: Date;
}

export type ConsentWriteOutcome =
  'created' | 'replayed' | 'conflict' | 'changed' | 'not-found' | 'unavailable';

export interface ConsentEvidenceRepository {
  readDocumentReceipt(
    requestId: string
  ): Promise<ConsentDocumentReceiptRecord | null>;
  readPublishedDocument(
    request: ConsentPublishedDocumentRequest
  ): Promise<ConsentDocumentLocalizationRecord | null>;
  readPublishedDocumentVersion(
    request: ConsentPublishedDocumentVersionRequest
  ): Promise<ConsentDocumentLocalizationRecord | null>;
  createSubject(request: ConsentCreateSubjectRequest): Promise<{
    readonly outcome: ConsentWriteOutcome;
    readonly subject?: ConsentSubjectRecord;
  }>;
  bindSubject(request: ConsentBindSubjectRequest): Promise<{
    readonly outcome: ConsentWriteOutcome;
    readonly subject?: ConsentSubjectRecord;
  }>;
  recordDocumentReceipt(request: ConsentRecordDocumentReceiptRequest): Promise<{
    readonly outcome: ConsentWriteOutcome;
    readonly receipt?: ConsentDocumentReceiptRecord;
  }>;
  recordPurposeEvent(request: ConsentRecordPurposeEventRequest): Promise<{
    readonly outcome: ConsentWriteOutcome;
    readonly event?: ConsentPurposeEventRecord;
  }>;
  readPurposeState(
    subjectId: string
  ): Promise<readonly ConsentPurposeState[] | null>;
}

export interface ConsentEvidenceRepositoryOptions {
  readonly database: ConsentDatabase;
  readonly clock?: ConsentClock;
}

export type ConsentEvidenceResult<T> =
  | {
      readonly ok: true;
      readonly status: 200;
      readonly data: T;
      readonly replayed: boolean;
    }
  | {
      readonly ok: false;
      readonly status: 400 | 404 | 409 | 503;
      readonly code:
        | 'invalid-input'
        | 'not-found'
        | 'conflict'
        | 'consent.changed_elsewhere'
        | 'unavailable';
      readonly message: string;
    };

export interface ConsentEvidenceService {
  readDocumentReceipt(
    requestId: string
  ): Promise<ConsentEvidenceResult<ConsentDocumentReceiptRecord>>;
  readPublishedDocument(
    request: Omit<ConsentPublishedDocumentRequest, 'at'>
  ): Promise<ConsentEvidenceResult<ConsentDocumentLocalizationRecord>>;
  readPublishedDocumentVersion(
    request: Omit<ConsentPublishedDocumentVersionRequest, 'at'> & {
      readonly at?: Date;
    }
  ): Promise<ConsentEvidenceResult<ConsentDocumentLocalizationRecord>>;
  createSubject(
    request: ConsentCreateSubjectRequest
  ): Promise<ConsentEvidenceResult<ConsentSubjectProjection>>;
  bindSubject(
    request: ConsentBindSubjectRequest
  ): Promise<ConsentEvidenceResult<ConsentSubjectProjection>>;
  recordDocumentReceipt(
    request: ConsentRecordDocumentReceiptRequest
  ): Promise<ConsentEvidenceResult<ConsentDocumentReceiptRecord>>;
  recordPurposeEvent(
    request: ConsentRecordPurposeEventRequest
  ): Promise<ConsentEvidenceResult<ConsentPurposeEventRecord>>;
  readPurposeState(
    subjectId: string
  ): Promise<ConsentEvidenceResult<readonly ConsentPurposeState[]>>;
}

export interface ConsentEvidenceServiceOptions {
  readonly repository: ConsentEvidenceRepository;
  readonly clock?: ConsentClock;
}

/**
 * Catalogue writes accept HTML only after the installation has sanitized and
 * canonicalized it for its presentation policy. The Consent module hashes and
 * persists that exact value; it is intentionally not an HTML sanitizer.
 */
export interface ConsentTrustedLocalizedContentInput {
  readonly id: string;
  readonly locale: string;
  readonly title: string;
  readonly bodyHtml: string;
  readonly expectedLockVersion?: number;
}

export interface ConsentCatalogueDocumentInput {
  readonly id: string;
  readonly code: ConsentCatalogueCode;
  readonly kind: ConsentDocumentKind;
  readonly enabled: boolean;
  readonly expectedLockVersion?: number;
}

export interface ConsentCatalogueVersionInput {
  readonly id: string;
  readonly documentId: string;
  readonly versionLabel: string;
  readonly expectedDocumentLockVersion: number;
}

export interface ConsentCataloguePublishRequest {
  readonly versionId: string;
  readonly actorId: string;
  readonly expectedLockVersion: number;
  readonly effectiveAt?: Date | null;
  /** Every localization that should be frozen with this exact draft version. */
  readonly localizations: readonly ConsentTrustedLocalizedContentInput[];
}

export interface ConsentCatalogueRetireRequest {
  readonly versionId: string;
  readonly actorId: string;
  readonly expectedLockVersion: number;
}

export interface ConsentPurposeInput {
  readonly id: string;
  readonly code: ConsentCatalogueCode;
  readonly categoryCode: ConsentCatalogueCode;
  readonly policyCode: ConsentCatalogueCode;
  readonly labelMessageKey: string;
  readonly descriptionMessageKey?: string | null;
  readonly active: boolean;
  readonly sortOrder: number;
  readonly expectedLockVersion?: number;
}

export interface ConsentCatalogueSnapshot {
  readonly documents: readonly ConsentDocumentRecord[];
  readonly versions: readonly ConsentDocumentVersionRecord[];
  readonly localizations: readonly ConsentDocumentLocalizationRecord[];
  readonly purposes: readonly ConsentPurposeRecord[];
}

/**
 * A catalogue write answers this instead of a record when the row's lock
 * version moved after the caller read it while its state still allowed the
 * change. A refused state, a reused label or any other refusal stays `null`.
 */
export interface ConsentCatalogueChanged {
  readonly outcome: 'changed';
}

export interface ConsentCatalogueRepository {
  listCatalogue(): Promise<ConsentCatalogueSnapshot>;
  readDocument(
    code: ConsentCatalogueCode
  ): Promise<ConsentDocumentRecord | null>;
  writeDocument(
    input: ConsentCatalogueDocumentInput,
    actor?: ConsentCatalogueAdminActor
  ): Promise<ConsentDocumentRecord | null | ConsentCatalogueChanged>;
  createDraftVersion(
    input: ConsentCatalogueVersionInput,
    actor?: ConsentCatalogueAdminActor
  ): Promise<ConsentDocumentVersionRecord | null | ConsentCatalogueChanged>;
  writeDraftLocalization(
    versionId: string,
    input: ConsentTrustedLocalizedContentInput,
    actor?: ConsentCatalogueAdminActor
  ): Promise<
    ConsentDocumentLocalizationRecord | null | ConsentCatalogueChanged
  >;
  publishVersion(
    request: ConsentCataloguePublishRequest,
    actor?: ConsentCatalogueAdminActor
  ): Promise<ConsentDocumentVersionRecord | null | ConsentCatalogueChanged>;
  retireVersion(
    request: ConsentCatalogueRetireRequest,
    actor?: ConsentCatalogueAdminActor
  ): Promise<ConsentDocumentVersionRecord | null | ConsentCatalogueChanged>;
  writePurpose(
    input: ConsentPurposeInput,
    actor?: ConsentCatalogueAdminActor
  ): Promise<ConsentPurposeRecord | null | ConsentCatalogueChanged>;
}

export type ConsentCatalogueResult<T> = ConsentEvidenceResult<T>;

export interface ConsentCatalogueService {
  listCatalogue(): Promise<ConsentCatalogueResult<ConsentCatalogueSnapshot>>;
  readDocument(
    code: ConsentCatalogueCode
  ): Promise<ConsentCatalogueResult<ConsentDocumentRecord>>;
  writeDocument(
    input: ConsentCatalogueDocumentInput
  ): Promise<ConsentCatalogueResult<ConsentDocumentRecord>>;
  createDraftVersion(
    input: ConsentCatalogueVersionInput
  ): Promise<ConsentCatalogueResult<ConsentDocumentVersionRecord>>;
  writeDraftLocalization(
    versionId: string,
    input: ConsentTrustedLocalizedContentInput
  ): Promise<ConsentCatalogueResult<ConsentDocumentLocalizationRecord>>;
  publishVersion(
    request: ConsentCataloguePublishRequest
  ): Promise<ConsentCatalogueResult<ConsentDocumentVersionRecord>>;
  retireVersion(
    request: ConsentCatalogueRetireRequest
  ): Promise<ConsentCatalogueResult<ConsentDocumentVersionRecord>>;
  writePurpose(
    input: ConsentPurposeInput
  ): Promise<ConsentCatalogueResult<ConsentPurposeRecord>>;
}

export interface ConsentCatalogueServiceOptions {
  readonly repository: ConsentCatalogueRepository;
}

/** Authenticated, private-administration context. Never accepted from a form. */
export interface ConsentCatalogueAdminActor {
  readonly userId: string;
  readonly ipAddress: string;
  readonly surface: 'admin' | 'mcp';
  /** API credential that acted; set only for an API principal. */
  readonly credentialId?: string;
  /** Set when the MCP call passed the operator attestation check. */
  readonly operatorAttested?: true;
}

/**
 * Installation-owned canonicalization boundary for legal prose. The module
 * persists and hashes exactly this returned value, but deliberately does not
 * select an HTML policy for an installation.
 */
export interface ConsentCatalogueLegalContentSanitizer {
  sanitize(input: {
    readonly locale: string;
    readonly title: string;
    readonly bodyHtml: string;
  }):
    | Promise<{ readonly title: string; readonly bodyHtml: string }>
    | {
        readonly title: string;
        readonly bodyHtml: string;
      };
}

/** Explicit private/admin input; it is converted to trusted content only after sanitization. */
export interface ConsentCatalogueAdminLocalizationInput {
  readonly id: unknown;
  readonly locale: unknown;
  readonly title: unknown;
  readonly bodyHtml: unknown;
  readonly expectedLockVersion?: unknown;
}

export interface ConsentCatalogueAdminPublishInput {
  readonly versionId: unknown;
  readonly expectedLockVersion: unknown;
  readonly effectiveAt?: unknown;
}

/**
 * Admin callers use the same transaction-capable catalogue repository, with
 * a validated administrative actor passed to each mutation. Calls without an
 * actor retain the generic, unaudited catalogue behavior.
 */
export interface ConsentCatalogueAdminRepository {
  listCatalogue(): Promise<ConsentCatalogueSnapshot>;
  writeDocument(
    input: ConsentCatalogueDocumentInput,
    actor: ConsentCatalogueAdminActor
  ): Promise<ConsentDocumentRecord | null | ConsentCatalogueChanged>;
  createDraftVersion(
    input: ConsentCatalogueVersionInput,
    actor: ConsentCatalogueAdminActor
  ): Promise<ConsentDocumentVersionRecord | null | ConsentCatalogueChanged>;
  writeDraftLocalization(
    versionId: string,
    input: ConsentTrustedLocalizedContentInput,
    actor: ConsentCatalogueAdminActor
  ): Promise<
    ConsentDocumentLocalizationRecord | null | ConsentCatalogueChanged
  >;
  publishVersion(
    request: ConsentCataloguePublishRequest,
    actor: ConsentCatalogueAdminActor
  ): Promise<ConsentDocumentVersionRecord | null | ConsentCatalogueChanged>;
  retireVersion(
    request: ConsentCatalogueRetireRequest,
    actor: ConsentCatalogueAdminActor
  ): Promise<ConsentDocumentVersionRecord | null | ConsentCatalogueChanged>;
}

export type ConsentCatalogueAdminResult<T> = ConsentEvidenceResult<T>;

/** Private legal-prose projection. Canonical hashes remain repository-only. */
export interface ConsentCatalogueAdminLocalization {
  readonly id: string;
  readonly versionId: string;
  readonly documentCode: ConsentCatalogueCode;
  readonly versionLabel: string;
  readonly locale: string;
  readonly title: string;
  readonly bodyHtml: string;
  readonly lockVersion: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Explicit, redacted private projection. It never includes evidence subjects, events, tokens, or hashes. */
export interface ConsentCatalogueAdminSnapshot {
  readonly documents: readonly ConsentDocumentRecord[];
  readonly versions: readonly ConsentDocumentVersionRecord[];
  readonly localizations: readonly ConsentCatalogueAdminLocalization[];
  readonly purposes: readonly ConsentPurposeRecord[];
}

export interface ConsentCatalogueAdminService {
  listCatalogue(
    actor: ConsentCatalogueAdminActor
  ): Promise<ConsentCatalogueAdminResult<ConsentCatalogueAdminSnapshot>>;
  writeDocument(
    input: ConsentCatalogueDocumentInput,
    actor: ConsentCatalogueAdminActor
  ): Promise<ConsentCatalogueAdminResult<ConsentDocumentRecord>>;
  createDraftVersion(
    input: ConsentCatalogueVersionInput,
    actor: ConsentCatalogueAdminActor
  ): Promise<ConsentCatalogueAdminResult<ConsentDocumentVersionRecord>>;
  writeDraftLocalization(
    versionId: unknown,
    input: ConsentCatalogueAdminLocalizationInput,
    actor: ConsentCatalogueAdminActor
  ): Promise<ConsentCatalogueAdminResult<ConsentDocumentLocalizationRecord>>;
  publishVersion(
    input: ConsentCatalogueAdminPublishInput,
    actor: ConsentCatalogueAdminActor
  ): Promise<ConsentCatalogueAdminResult<ConsentDocumentVersionRecord>>;
  retireVersion(
    input: {
      readonly versionId: unknown;
      readonly expectedLockVersion: unknown;
    },
    actor: ConsentCatalogueAdminActor
  ): Promise<ConsentCatalogueAdminResult<ConsentDocumentVersionRecord>>;
}

export interface ConsentCatalogueAdminServiceOptions {
  readonly repository: ConsentCatalogueAdminRepository;
  readonly sanitizer: ConsentCatalogueLegalContentSanitizer;
  /** Active locales are installation-owned; publishing freezes every stored locale. */
  readonly activeLocales: readonly string[] | (() => readonly string[]);
}

/** Installation-owned policy data; this is not a provider/plugin registry. */
export interface ConsentOptionalPurposePolicyEntry {
  readonly purposeCode: ConsentCatalogueCode;
  readonly expectedPolicyCode: ConsentCatalogueCode;
  readonly legalBasis: 'consent';
  readonly noticeDocumentCode: ConsentCatalogueCode;
  readonly retentionPolicyCode: ConsentCatalogueCode;
  readonly providerGateIds: readonly string[];
}

export interface ConsentPreferencePolicy {
  readonly policyVersion: string;
  /** Registered public-protocol operation this preference transaction belongs to. */
  readonly publicProtocolId: string;
  readonly optionalPurposes: readonly ConsentOptionalPurposePolicyEntry[];
}

/** Server-safe installation binding; provider implementations never cross this boundary. */
export interface ConsentProviderGateBinding {
  readonly gateId: string;
  readonly purposeCode: ConsentCatalogueCode;
}

export type ConsentControllerReadinessMode =
  'necessary-only' | 'optional' | 'invalid';

/** Closed, metadata-only reason vocabulary for controller readiness diagnostics. */
export type ConsentControllerReadinessReasonCode =
  | 'invalid-policy'
  | 'invalid-active-locales'
  | 'invalid-presentation'
  | 'presentation-not-ready'
  | 'invalid-evaluation-date'
  | 'invalid-catalogue'
  | 'malformed-provider-binding'
  | 'duplicate-provider-binding'
  | 'provider-gate-missing'
  | 'provider-gate-purpose-mismatch'
  | 'provider-gate-extra'
  | 'catalogue-purpose-malformed'
  | 'catalogue-purpose-duplicate'
  | 'catalogue-purpose-missing'
  | 'catalogue-purpose-inactive'
  | 'catalogue-purpose-policy-mismatch'
  | 'notice-document-missing'
  | 'notice-document-duplicate'
  | 'notice-document-disabled'
  | 'notice-version-missing'
  | 'notice-version-not-current'
  | 'notice-version-date-invalid'
  | 'notice-localization-missing'
  | 'notice-localization-duplicate'
  | 'notice-localization-mismatch'
  | 'diagnostics-truncated';

/** Bounded identifiers only; legal prose, hashes, subjects, and tokens are excluded. */
export interface ConsentControllerReadinessDiagnostic {
  readonly reasonCode: ConsentControllerReadinessReasonCode;
  readonly purposeCode?: string;
  readonly documentCode?: string;
  readonly locale?: string;
  readonly gateId?: string;
}

export interface ConsentControllerReadinessInput {
  readonly policy: unknown;
  readonly activeLocales: readonly string[];
  readonly catalogue: ConsentCatalogueAdminSnapshot;
  readonly providerGateBindings: readonly ConsentProviderGateBinding[];
  /** Installation assertion only; this is not proof of legal adequacy or provider non-loading. */
  readonly presentationReady: boolean;
  readonly at?: Date;
}

export interface ConsentControllerReadiness {
  readonly ready: boolean;
  readonly mode: ConsentControllerReadinessMode;
  readonly policyVersion: string | null;
  readonly optionalPurposeCount: number;
  readonly diagnostics: readonly ConsentControllerReadinessDiagnostic[];
}

export interface ConsentPreferenceDecision {
  readonly purposeCode: ConsentCatalogueCode;
  readonly granted: boolean;
  /**
   * Public-safe identity of the localized notice actually rendered with this
   * decision. The repository resolves and verifies it before any evidence is
   * written; hashes and database identities remain server-only.
   */
  readonly presentedNotice: {
    readonly documentCode: ConsentCatalogueCode;
    readonly versionLabel: string;
    readonly locale: string;
  };
}

export interface ConsentPreferencePublicPurpose {
  readonly purposeCode: ConsentCatalogueCode;
  readonly categoryCode: ConsentCatalogueCode;
  readonly labelMessageKey: string;
  readonly descriptionMessageKey?: string | null;
  /** Publicly useful notice identity; evidence hashes stay server-side. */
  readonly notice: {
    readonly documentCode: ConsentCatalogueCode;
    readonly versionLabel: string;
    readonly locale: string;
  };
  readonly selected: boolean;
  readonly activeProviderGateIds: readonly string[];
}

/**
 * An empty purpose list is a valid necessary-only projection. Consumers must
 * not manufacture a banner, a subject, or a receipt solely because it is empty.
 */
export interface ConsentPreferencePublicCatalogue {
  readonly policyVersion: string;
  readonly locale: string;
  readonly purposes: readonly ConsentPreferencePublicPurpose[];
}

export interface ConsentReplaceOptionalPreferencesRequest {
  /** Active-key protection used for new subjects and successful reprotection. */
  readonly protectedToken: ConsentProtectedSubjectToken;
  /** Server-generated active-first lookup set; omitted by legacy trusted callers. */
  readonly protectedTokenCandidates?: readonly ConsentProtectedSubjectToken[];
  readonly policyVersion: string;
  readonly locale: string;
  readonly decisions: readonly ConsentPreferenceDecision[];
}

/**
 * Trusted command metadata supplied by the guarded server adapter. Keeping it
 * outside the public preference payload prevents callers from selecting the
 * identifier that binds durable evidence to the public-protocol audit trail.
 */
export interface ConsentPreferenceCommandContext {
  readonly correlationId: string;
  /** Trusted adapter provenance; public preference payloads cannot select it. */
  readonly channelCode: ConsentChannelCode;
}

/**
 * Internal repository request after trusted command metadata is attached.
 * The public command contributes only preference intent. Internal action and
 * event identifiers are generated by the repository and are never caller
 * supplied.
 */
export interface ConsentRecordOptionalPreferencesRequest {
  readonly protectedToken: ConsentProtectedSubjectToken;
  readonly protectedTokenCandidates?: readonly ConsentProtectedSubjectToken[];
  readonly policyVersion: string;
  readonly locale: string;
  readonly decisions: readonly ConsentPreferenceDecision[];
  readonly correlationId: string;
  readonly channelCode: ConsentChannelCode;
}

export interface ConsentPreferenceActionRecord {
  readonly id: string;
  /** Opaque public handoff identifier; distinct from the internal action ID. */
  readonly handoffProofId: string;
  /** Server-generated UUID used only for internal action/event correlation. */
  readonly requestId: string;
  readonly requestHash: string;
  readonly subjectId: string;
  readonly protocolId: string;
  readonly correlationId: string;
  readonly policyVersion: string;
  readonly locale: string;
  readonly channelCode: ConsentChannelCode;
  readonly occurredAt: Date;
  readonly createdAt: Date;
}

/** Durable, public-safe handoff proof for a completed preference action. */
export interface ConsentPreferenceHandoffProof {
  readonly id: string;
  readonly kind: 'consent-preference-replacement-v1';
}

/** Public confirmation; internal action/evidence records never cross this boundary. */
export interface ConsentPreferenceConfirmation {
  readonly policyVersion: string;
  readonly locale: string;
  readonly selectedPurposeCodes: readonly ConsentCatalogueCode[];
  readonly activeProviderGateIds: readonly string[];
  readonly proof: ConsentPreferenceHandoffProof;
}

export interface ConsentPreferenceRepository {
  /** Server-only exact keyed-token lookup; the subject record is never public. */
  readSubjectByProtectedToken(
    protectedToken: ConsentProtectedSubjectToken
  ): Promise<ConsentSubjectRecord | null>;
  readPublicCatalogue(
    protectedToken: ConsentProtectedSubjectToken | undefined,
    policy: ConsentPreferencePolicy,
    locale: string,
    at: Date,
    protectedTokenCandidates?: readonly ConsentProtectedSubjectToken[]
  ): Promise<ConsentPreferencePublicCatalogue | null>;
  replaceOptionalPreferences(
    request: ConsentRecordOptionalPreferencesRequest,
    policy: ConsentPreferencePolicy,
    requestHash: string,
    acceptedRequestHashes?: readonly string[]
  ): Promise<{
    readonly outcome: ConsentWriteOutcome;
    readonly action?: ConsentPreferenceActionRecord;
  }>;
  verifyPreferenceHandoff(input: {
    readonly proofId: string;
    readonly protocolId: string;
    readonly correlationId: string;
  }): Promise<boolean>;
}

export interface ConsentPreferenceService {
  readPublicCatalogue(request: {
    readonly protectedToken?: ConsentProtectedSubjectToken;
    readonly protectedTokenCandidates?: readonly ConsentProtectedSubjectToken[];
    readonly locale: string;
  }): Promise<ConsentEvidenceResult<ConsentPreferencePublicCatalogue>>;
  replaceOptionalPreferences(
    request: ConsentReplaceOptionalPreferencesRequest,
    context: ConsentPreferenceCommandContext
  ): Promise<ConsentEvidenceResult<ConsentPreferenceConfirmation>>;
}

export interface ConsentPreferenceServiceOptions {
  readonly repository: ConsentPreferenceRepository;
  readonly policy: ConsentPreferencePolicy;
  readonly clock?: ConsentClock;
  readonly hashProvider?: ConsentPrivacyHashProvider;
}

export function canonicalizeConsentPreferenceRequest(
  request: ConsentReplaceOptionalPreferencesRequest,
  policy: ConsentPreferencePolicy,
  channelCode: ConsentChannelCode
): string {
  const normalizedPolicy = [...policy.optionalPurposes]
    .map(
      (
        entry
      ): readonly [
        string,
        string,
        string,
        string,
        string,
        readonly string[]
      ] => [
        entry.purposeCode,
        entry.expectedPolicyCode,
        entry.legalBasis,
        entry.noticeDocumentCode,
        entry.retentionPolicyCode,
        [...entry.providerGateIds].sort(compareCodePoints)
      ]
    )
    .sort((left, right) => compareCodePoints(left[0], right[0]));
  return (
    'carlinacms:consent-preference-request:v4\n' +
    JSON.stringify([
      request.protectedToken.tokenHash,
      request.protectedToken.tokenKeyId,
      request.policyVersion,
      request.locale,
      [...request.decisions]
        .map((item): readonly [string, boolean, string, string, string] => [
          item.purposeCode,
          item.granted,
          item.presentedNotice.documentCode,
          item.presentedNotice.versionLabel,
          item.presentedNotice.locale
        ])
        .sort((left, right) => compareCodePoints(left[0], right[0])),
      channelCode,
      policy.policyVersion,
      policy.publicProtocolId,
      normalizedPolicy
    ])
  );
}

/** Locale-independent ordering for canonical evidence and idempotency bytes. */
function compareCodePoints(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export interface ConsentPrivacyRepository {
  inspect(
    identity: DataSubjectIdentityResolution
  ): Promise<DataSubjectInspectionV2>;
  export(
    request: DataSubjectRetentionParticipantExportRequestV2,
    audit: DataSubjectRetentionAuditReferenceV2
  ): Promise<DataSubjectExportResultV2>;
  restrict(
    request: DataSubjectRetentionExecutionContext,
    audit: DataSubjectRetentionAuditReferenceV2
  ): Promise<DataSubjectActionEvidenceV2>;
  anonymize(
    request: DataSubjectRetentionParticipantAnonymizationRequestV2,
    audit: DataSubjectRetentionAuditReferenceV2
  ): Promise<DataSubjectActionEvidenceV2>;
  placeLegalHold(
    request: DataSubjectRetentionExecutionContext,
    audit: DataSubjectRetentionAuditReferenceV2
  ): Promise<DataSubjectActionEvidenceV2>;
  releaseLegalHold(
    request: DataSubjectRetentionExecutionContext,
    audit: DataSubjectRetentionAuditReferenceV2
  ): Promise<DataSubjectActionEvidenceV2>;
}

export interface ConsentPrivacyRepositoryOptions {
  readonly database: ConsentDatabase;
  /** Installation/controller-owned stable code; the module invents no legal basis. */
  readonly legalHoldReasonCode: ConsentCatalogueCode;
  readonly clock?: ConsentClock;
  readonly idFactory?: ConsentIdFactory;
  readonly hashProvider?: ConsentPrivacyHashProvider;
}

export type ConsentPrivacyParticipantOptions = ConsentPrivacyRepositoryOptions;

export interface ConsentPrivacyParticipantComposition {
  readonly participant: DataSubjectRetentionParticipantV2;
  readonly registration: DataSubjectRetentionParticipantRegistrationV2;
  readonly repository: ConsentPrivacyRepository;
}

export type ConsentPrivacyRequest =
  | DataSubjectRetentionParticipantExportRequestV2
  | DataSubjectRetentionExecutionContext
  | DataSubjectRetentionParticipantAnonymizationRequestV2;

/**
 * Stable request fingerprint. The identity commitment is not trusted as a
 * substitute for operation-specific bounds or controller policy.
 */
export function canonicalizeConsentPrivacyRequest(
  operation: ConsentPrivacyOperation,
  request: ConsentPrivacyRequest,
  audit: DataSubjectRetentionAuditReferenceV2,
  legalHoldReasonCode?: ConsentCatalogueCode
): string {
  const exportRequest =
    request as Partial<DataSubjectRetentionParticipantExportRequestV2>;
  const anonymizationRequest =
    request as Partial<DataSubjectRetentionParticipantAnonymizationRequestV2>;
  return (
    'carlinacms:consent-privacy-request:v1\n' +
    JSON.stringify([
      operation,
      request.requestId,
      request.identityResolution.canonicalSubjectId,
      request.identityResolution.canonicalVersion,
      request.identityResolution.familyCommitment,
      request.identityResolution.memberSubjectIds,
      request.identityResolution.correlationId,
      audit.surface,
      audit.actorId,
      audit.auditCorrelationId,
      operation === 'export' ? exportRequest.maxRecords : null,
      operation === 'export' ? exportRequest.maxBytes : null,
      operation === 'anonymize' ? anonymizationRequest.retainEvidence : null,
      operation === 'place-legal-hold' ? (legalHoldReasonCode ?? null) : null
    ])
  );
}
