import {
  defineCapability,
  defineCapabilityCollection,
  type CapabilityContract
} from './capabilities';

/** A data subject's, participant record's or audit record's identifier. */
type DataSubjectRecordId = string;
type DataSubjectCorrelationId = string;

/**
 * The limits are part of the retention wire contract. Participants and the
 * coordinator validate them before accepting input or returning a DTO and
 * must not silently widen them.
 */
export const dataSubjectRetentionBounds = Object.freeze({
  idCharacters: 256,
  correlationIdCharacters: 128,
  fieldCodeCharacters: 128,
  participantLabelCharacters: 128,
  blockerCodes: 16,
  participantDataClasses: 16,
  participantOperations: 16,
  participants: 64,
  identityFamilyMembers: 128,
  identityRedirectDepth: 16,
  familyCommitmentCharacters: 64,
  retentionRequestIdCharacters: 128,
  exportRecords: 5_000,
  exportFieldsPerRecord: 128,
  exportJsonObjectKeys: 128,
  exportJsonArrayItems: 256,
  exportJsonDepth: 8,
  exportJsonStringCharacters: 4_096,
  exportMaxBytes: 10_000_000,
  rectificationFields: 128
} as const);

export type DataSubjectDataClass =
  | 'party'
  | 'booking'
  | 'communication'
  | 'payment'
  | 'invoice'
  | 'integration'
  | 'audit'
  | 'consent';

export type DataSubjectRetentionOperation =
  | 'export'
  | 'restrict'
  | 'rectify'
  | 'anonymize'
  | 'redact'
  | 'place-legal-hold'
  | 'release-legal-hold';

export type RetentionBlockerCode =
  | 'participant-not-configured'
  | 'participant-unavailable'
  | 'subject-not-found'
  | 'legal-hold-active'
  | 'statutory-retention'
  | 'external-retention'
  | 'unsupported-operation'
  | 'conflict'
  | 'validation';

export type DataSubjectCoverageBlockerCode = Extract<
  RetentionBlockerCode,
  | 'participant-not-configured'
  | 'participant-unavailable'
  | 'unsupported-operation'
  | 'validation'
>;

export type RetentionCompletionOutcome =
  'completed' | 'pending' | 'blocked' | 'unavailable' | 'not-found';

export interface DataSubjectReference {
  readonly subjectId: DataSubjectRecordId;
  readonly correlationId: DataSubjectCorrelationId;
}

/**
 * The canonical state exposed by the identity-family port. `merged` is
 * intentionally absent: a provider must resolve a merged subject to its
 * canonical survivor before returning a successful family.
 */
export type DataSubjectIdentityCanonicalState =
  'active' | 'restricted' | 'anonymized';

export interface DataSubjectIdentityRequest extends DataSubjectReference {
  /**
   * Optional caller limits must be positive integers no greater than
   * dataSubjectRetentionBounds.identityFamilyMembers. Providers reject a wider
   * value; they must not silently widen the published contract bound.
   */
  readonly maxFamilyMembers?: number;
  /**
   * Optional caller limits must be positive integers no greater than
   * dataSubjectRetentionBounds.identityRedirectDepth. Providers reject a wider
   * value; they must not silently widen the published contract bound.
   */
  readonly maxRedirectDepth?: number;
}

/**
 * A complete, provider-neutral identity family. Member IDs are unique and
 * sorted in ascending deterministic order and contain both the requested and
 * canonical subject IDs. A successful result is never a partial traversal.
 */
export interface DataSubjectIdentityResolution {
  readonly requestedSubjectId: DataSubjectRecordId;
  readonly canonicalSubjectId: DataSubjectRecordId;
  readonly memberSubjectIds: readonly DataSubjectRecordId[];
  /**
   * Lowercase SHA-256 hex (exactly dataSubjectRetentionBounds.familyCommitmentCharacters
   * characters) over a provider-defined, domain-separated canonical family
   * snapshot. It must change whenever the canonical ID, state, version, or
   * member IDs change.
   */
  readonly familyCommitment: string;
  readonly canonicalState: DataSubjectIdentityCanonicalState;
  readonly canonicalVersion: number;
  readonly correlationId: DataSubjectCorrelationId;
}

export type DataSubjectIdentityErrorCode =
  | 'invalid-input'
  | 'not-found'
  | 'cycle-detected'
  | 'missing-redirect'
  | 'topology-conflict'
  | 'limit-exceeded'
  | 'unavailable';

/** Stable non-PII failure data for identity-family resolution. */
export interface DataSubjectIdentityError {
  readonly code: DataSubjectIdentityErrorCode;
  readonly retryable: boolean;
  readonly correlationId: DataSubjectCorrelationId;
}

export type DataSubjectIdentityResolutionResult =
  | {
      readonly ok: true;
      readonly value: DataSubjectIdentityResolution;
    }
  | {
      readonly ok: false;
      readonly error: DataSubjectIdentityError;
    };

/**
 * Installation-owned provider boundary for resolving a complete subject
 * identity family. Implementations must fail closed for cycles, missing
 * redirects, topology conflicts, limits, and unavailability rather than
 * returning partial member lists.
 */
export interface DataSubjectIdentityResolver {
  resolveIdentityFamily(
    request: DataSubjectIdentityRequest
  ): Promise<DataSubjectIdentityResolutionResult>;
}

export interface DataSubjectParticipantDescriptor {
  readonly participantId: DataSubjectRecordId;
  /** Bounded display text; not a provider error or arbitrary diagnostic. */
  readonly label: string;
  readonly contractVersion: number;
  /** At most dataSubjectRetentionBounds.participantDataClasses entries. */
  readonly dataClasses: readonly DataSubjectDataClass[];
  /** At most dataSubjectRetentionBounds.participantOperations entries. */
  readonly operations: readonly DataSubjectRetentionOperation[];
}

export interface DataSubjectParticipantObservation {
  readonly participantId: DataSubjectRecordId;
  readonly configured: boolean;
  readonly available: boolean;
  /** At most dataSubjectRetentionBounds.participantDataClasses entries. */
  readonly coveredDataClasses: readonly DataSubjectDataClass[];
  /** At most dataSubjectRetentionBounds.participantOperations entries. */
  readonly supportedOperations: readonly DataSubjectRetentionOperation[];
  /** At most dataSubjectRetentionBounds.blockerCodes stable codes. */
  readonly blockerCodes: readonly DataSubjectCoverageBlockerCode[];
}

export interface DataSubjectCoverageReport {
  readonly complete: boolean;
  readonly operation: DataSubjectRetentionOperation;
  /** At most dataSubjectRetentionBounds.participants configured participants. */
  readonly expectedParticipantIds: readonly DataSubjectRecordId[];
  readonly missingParticipantIds: readonly DataSubjectRecordId[];
  /** Observations not present in the installation's explicit composition. */
  readonly unexpectedParticipantIds: readonly DataSubjectRecordId[];
  readonly unavailableParticipantIds: readonly DataSubjectRecordId[];
  readonly blockedParticipantIds: readonly DataSubjectRecordId[];
  /** Participants that did not declare a bounded data footprint. */
  readonly uncoveredParticipantIds: readonly DataSubjectRecordId[];
  /** Participants that cannot perform the assessed operation. */
  readonly unsupportedParticipantIds: readonly DataSubjectRecordId[];
  /** Duplicate configuration or observations make coverage ambiguous. */
  readonly duplicateParticipantIds: readonly DataSubjectRecordId[];
}

/**
 * Deterministically assesses the installation's explicit participant set.
 * An empty set is not considered complete: a coordinator must deliberately
 * establish that at least one configured participant covers the subject.
 * Unknown, unavailable, duplicate, or blocked configured participants fail
 * closed and cannot support a completed anonymization.
 */
export function evaluateDataSubjectCoverage(
  expectedParticipantIds: readonly DataSubjectRecordId[],
  observations: readonly DataSubjectParticipantObservation[],
  operation: DataSubjectRetentionOperation
): DataSubjectCoverageReport {
  const duplicateExpectedIds = expectedParticipantIds.filter(
    (id, index) => expectedParticipantIds.indexOf(id) !== index
  );
  const expected = [...new Set(expectedParticipantIds)].sort();
  const byId = new Map<string, DataSubjectParticipantObservation>();
  const duplicateIds = new Set<string>();
  for (const observation of observations) {
    if (byId.has(observation.participantId))
      duplicateIds.add(observation.participantId);
    byId.set(observation.participantId, observation);
  }
  const missing = expected.filter((id) => !byId.has(id));
  const unexpected = [...byId.keys()]
    .filter((id) => !expected.includes(id))
    .sort();
  const unavailable = expected.filter((id) => {
    const observation = byId.get(id);
    return Boolean(
      observation && (!observation.configured || !observation.available)
    );
  });
  const blocked = expected.filter((id) => {
    const observation = byId.get(id);
    return Boolean(
      observation &&
      observation.configured &&
      observation.available &&
      (observation.blockerCodes.length > 0 || duplicateIds.has(id))
    );
  });
  const uncovered = expected.filter((id) => {
    const observation = byId.get(id);
    return Boolean(
      observation &&
      observation.configured &&
      observation.available &&
      observation.coveredDataClasses.length === 0
    );
  });
  const unsupported = expected.filter((id) => {
    const observation = byId.get(id);
    return Boolean(
      observation &&
      observation.configured &&
      observation.available &&
      !observation.supportedOperations.includes(operation)
    );
  });
  const duplicates = [
    ...new Set([...duplicateExpectedIds, ...duplicateIds])
  ].sort();
  return Object.freeze({
    complete:
      expected.length > 0 &&
      missing.length === 0 &&
      unexpected.length === 0 &&
      unavailable.length === 0 &&
      blocked.length === 0 &&
      uncovered.length === 0 &&
      unsupported.length === 0 &&
      duplicates.length === 0,
    operation,
    expectedParticipantIds: Object.freeze(expected),
    missingParticipantIds: Object.freeze(missing),
    unexpectedParticipantIds: Object.freeze(unexpected),
    unavailableParticipantIds: Object.freeze(unavailable),
    blockedParticipantIds: Object.freeze(blocked),
    uncoveredParticipantIds: Object.freeze(uncovered),
    unsupportedParticipantIds: Object.freeze(unsupported),
    duplicateParticipantIds: Object.freeze(duplicates)
  });
}

export type DataSubjectJsonValue =
  | string
  | number
  | boolean
  | null
  | readonly DataSubjectJsonValue[]
  | { readonly [key: string]: DataSubjectJsonValue };

/**
 * Export records are typed JSON only, never raw provider payloads. Keys,
 * strings, nesting, object members, arrays, record count, and total bytes must
 * stay within the corresponding dataSubjectRetentionBounds values.
 */
export interface DataSubjectExportRecord {
  /** Bounded stable data-class record type, not a database table name. */
  readonly recordType: string;
  readonly recordId: DataSubjectRecordId;
  /** At most dataSubjectRetentionBounds.exportFieldsPerRecord named fields. */
  readonly fields: { readonly [key: string]: DataSubjectJsonValue };
}

export interface DataSubjectExportRequest extends DataSubjectReference {
  /** Must be between 1 and dataSubjectRetentionBounds.exportRecords. */
  readonly maxRecords: number;
  /** Must be between 1 and dataSubjectRetentionBounds.exportMaxBytes. */
  readonly maxBytes: number;
}

export interface DataSubjectExportResult {
  readonly participantId: DataSubjectRecordId;
  readonly subjectId: DataSubjectRecordId;
  /** At most the requested maxRecords and dataSubjectRetentionBounds.exportRecords. */
  readonly records: readonly DataSubjectExportRecord[];
  readonly truncated: boolean;
  readonly completed: boolean;
  readonly outcome: RetentionCompletionOutcome;
  /** At most dataSubjectRetentionBounds.blockerCodes stable codes. */
  readonly blockerCodes: readonly RetentionBlockerCode[];
  readonly correlationId: DataSubjectCorrelationId;
}

/** Aggregate export result retaining explicit participant provenance. */
export interface DataSubjectRetentionExportResult {
  readonly completed: boolean;
  readonly outcome: RetentionCompletionOutcome;
  readonly coverage: DataSubjectCoverageReport;
  /** Exactly one result for every expected participant when completed. */
  readonly participantResults: readonly DataSubjectExportResult[];
  readonly correlationId: DataSubjectCorrelationId;
}

function validCoverageForCompletion(
  coverage: DataSubjectCoverageReport,
  operation: DataSubjectRetentionOperation
): boolean {
  const expectedIds = coverage.expectedParticipantIds;
  return (
    coverage.complete &&
    coverage.operation === operation &&
    expectedIds.length > 0 &&
    expectedIds.length <= dataSubjectRetentionBounds.participants &&
    new Set(expectedIds).size === expectedIds.length &&
    expectedIds.every(
      (id) =>
        id.length > 0 && id.length <= dataSubjectRetentionBounds.idCharacters
    ) &&
    coverage.missingParticipantIds.length === 0 &&
    coverage.unexpectedParticipantIds.length === 0 &&
    coverage.unavailableParticipantIds.length === 0 &&
    coverage.blockedParticipantIds.length === 0 &&
    coverage.uncoveredParticipantIds.length === 0 &&
    coverage.unsupportedParticipantIds.length === 0 &&
    coverage.duplicateParticipantIds.length === 0
  );
}

function validExportJsonValue(
  value: DataSubjectJsonValue,
  depth: number
): boolean {
  if (depth > dataSubjectRetentionBounds.exportJsonDepth) return false;
  if (value === null || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'string') {
    return (
      value.length <= dataSubjectRetentionBounds.exportJsonStringCharacters
    );
  }
  if (Array.isArray(value)) {
    return (
      value.length <= dataSubjectRetentionBounds.exportJsonArrayItems &&
      value.every((item) => validExportJsonValue(item, depth + 1))
    );
  }
  if (typeof value !== 'object') return false;
  const entries = Object.entries(value);
  return (
    entries.length <= dataSubjectRetentionBounds.exportJsonObjectKeys &&
    entries.every(([key, item]) => {
      return (
        key.length <= dataSubjectRetentionBounds.fieldCodeCharacters &&
        validExportJsonValue(item, depth + 1)
      );
    })
  );
}

function validExportRecord(record: DataSubjectExportRecord): boolean {
  const fields = Object.entries(record.fields);
  return (
    record.recordType.length > 0 &&
    record.recordType.length <=
      dataSubjectRetentionBounds.fieldCodeCharacters &&
    record.recordId.length > 0 &&
    record.recordId.length <= dataSubjectRetentionBounds.idCharacters &&
    fields.length <= dataSubjectRetentionBounds.exportFieldsPerRecord &&
    fields.every(([key, value]) => {
      return (
        key.length > 0 &&
        key.length <= dataSubjectRetentionBounds.fieldCodeCharacters &&
        validExportJsonValue(value, 1)
      );
    })
  );
}

function validExportJsonValueV2(
  value: unknown,
  depth: number,
  ancestors = new Set<object>()
): boolean {
  if (depth > dataSubjectRetentionBounds.exportJsonDepth) return false;
  if (value === null || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'string') {
    return (
      value.length <= dataSubjectRetentionBounds.exportJsonStringCharacters
    );
  }
  if (Array.isArray(value)) {
    if (
      ancestors.has(value) ||
      value.length > dataSubjectRetentionBounds.exportJsonArrayItems
    )
      return false;
    ancestors.add(value);
    const valid = value.every((item) =>
      validExportJsonValueV2(item, depth + 1, ancestors)
    );
    ancestors.delete(value);
    return valid;
  }
  if (!value || typeof value !== 'object' || ancestors.has(value)) return false;
  ancestors.add(value);
  try {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      ancestors.delete(value);
      return false;
    }
    const entries = Object.entries(value);
    const valid =
      entries.length <= dataSubjectRetentionBounds.exportJsonObjectKeys &&
      entries.every(([key, item]) => {
        return (
          key.length > 0 &&
          key.length <= dataSubjectRetentionBounds.fieldCodeCharacters &&
          validExportJsonValueV2(item, depth + 1, ancestors)
        );
      });
    ancestors.delete(value);
    return valid;
  } catch {
    ancestors.delete(value);
    return false;
  }
}

function validExportRecordV2(record: DataSubjectExportRecord): boolean {
  if (
    !record ||
    typeof record !== 'object' ||
    typeof record.recordType !== 'string' ||
    typeof record.recordId !== 'string' ||
    !record.fields ||
    typeof record.fields !== 'object' ||
    Array.isArray(record.fields)
  )
    return false;
  let fields: [string, unknown][];
  try {
    const prototype = Object.getPrototypeOf(record.fields);
    if (prototype !== Object.prototype && prototype !== null) return false;
    fields = Object.entries(record.fields);
  } catch {
    return false;
  }
  return (
    record.recordType.length > 0 &&
    record.recordType.length <=
      dataSubjectRetentionBounds.fieldCodeCharacters &&
    record.recordId.length > 0 &&
    record.recordId.length <= dataSubjectRetentionBounds.idCharacters &&
    fields.length <= dataSubjectRetentionBounds.exportFieldsPerRecord &&
    fields.every(([key, value]) => {
      return (
        key.length > 0 &&
        key.length <= dataSubjectRetentionBounds.fieldCodeCharacters &&
        validExportJsonValueV2(value, 1)
      );
    })
  );
}

/**
 * Builds the only trustworthy aggregate export completion result. It requires
 * one bounded, correlated result per configured participant and fails closed
 * for truncation, provider failure, unknown provenance, or invalid JSON data.
 */
export function evaluateDataSubjectExport(
  coverage: DataSubjectCoverageReport,
  participantResults: readonly DataSubjectExportResult[],
  request: DataSubjectExportRequest
): DataSubjectRetentionExportResult {
  const validCoverage = validCoverageForCompletion(coverage, 'export');
  const expectedIds = new Set(coverage.expectedParticipantIds);
  const resultIds = participantResults.map((result) => result.participantId);
  const resultIdSet = new Set(resultIds);
  const missing = coverage.expectedParticipantIds.some(
    (id) => !resultIdSet.has(id)
  );
  const unexpected = resultIds.some((id) => !expectedIds.has(id));
  const duplicate = resultIds.some(
    (id, index) => resultIds.indexOf(id) !== index
  );
  const wrongIdentity = participantResults.some((result) => {
    return (
      result.subjectId !== request.subjectId ||
      result.correlationId !== request.correlationId
    );
  });
  const invalidResult = participantResults.some((result) => {
    return (
      !result.completed ||
      result.outcome !== 'completed' ||
      result.truncated ||
      result.blockerCodes.length > 0 ||
      result.records.length > dataSubjectRetentionBounds.exportRecords ||
      result.records.some((record) => !validExportRecord(record))
    );
  });
  const recordCount = participantResults.reduce(
    (total, result) => total + result.records.length,
    0
  );
  const serializedBytes = new TextEncoder().encode(
    JSON.stringify(participantResults.map((result) => result.records))
  ).byteLength;
  const exceedsBounds =
    request.maxRecords < 1 ||
    request.maxRecords > dataSubjectRetentionBounds.exportRecords ||
    request.maxBytes < 1 ||
    request.maxBytes > dataSubjectRetentionBounds.exportMaxBytes ||
    recordCount > request.maxRecords ||
    recordCount > dataSubjectRetentionBounds.exportRecords ||
    serializedBytes > request.maxBytes ||
    serializedBytes > dataSubjectRetentionBounds.exportMaxBytes;
  const hasNotFound = participantResults.some(
    (result) => result.outcome === 'not-found'
  );
  const hasUnavailable = participantResults.some(
    (result) => result.outcome === 'unavailable'
  );
  const hasPending = participantResults.some(
    (result) => result.outcome === 'pending' || result.truncated
  );
  let outcome: RetentionCompletionOutcome;
  if (hasNotFound) {
    outcome = 'not-found';
  } else if (hasUnavailable || missing) {
    outcome = 'unavailable';
  } else if (hasPending) {
    outcome = 'pending';
  } else if (
    !validCoverage ||
    unexpected ||
    duplicate ||
    wrongIdentity ||
    invalidResult ||
    exceedsBounds
  ) {
    outcome = 'blocked';
  } else {
    outcome = 'completed';
  }
  return Object.freeze({
    completed: outcome === 'completed',
    outcome,
    coverage,
    participantResults: Object.freeze([...participantResults]),
    correlationId: request.correlationId
  });
}

/** Non-identifying evidence for an operation; it contains no exported fields. */
export interface DataSubjectActionEvidence {
  readonly participantId: DataSubjectRecordId;
  readonly operation: DataSubjectRetentionOperation;
  readonly completed: boolean;
  readonly outcome: RetentionCompletionOutcome;
  readonly subjectVersion?: number;
  readonly correlationId: DataSubjectCorrelationId;
  /** At most dataSubjectRetentionBounds.blockerCodes stable codes. */
  readonly blockerCodes: readonly RetentionBlockerCode[];
}

export interface DataSubjectInspection {
  readonly participantId: DataSubjectRecordId;
  readonly subjectId: DataSubjectRecordId;
  readonly available: boolean;
  readonly subjectExists: boolean;
  readonly subjectVersion?: number;
  readonly restricted: boolean;
  readonly legalHold: boolean;
  /** At most dataSubjectRetentionBounds.blockerCodes stable codes. */
  readonly blockerCodes: readonly RetentionBlockerCode[];
  readonly correlationId: DataSubjectCorrelationId;
}

export interface DataSubjectRectificationField {
  /** Bounded stable field code, never an arbitrary path or SQL expression. */
  readonly fieldCode: string;
  readonly value: DataSubjectJsonValue;
}

export interface DataSubjectRectificationRequest extends DataSubjectReference {
  /** At most dataSubjectRetentionBounds.rectificationFields declared fields. */
  readonly fields: readonly DataSubjectRectificationField[];
  readonly expectedVersion?: number;
}

export interface DataSubjectAnonymizationRequest extends DataSubjectReference {
  readonly expectedVersion?: number;
  readonly retainEvidence: boolean;
}

export interface DataSubjectRetentionParticipant {
  readonly descriptor: DataSubjectParticipantDescriptor;
  inspect(subject: DataSubjectReference): Promise<DataSubjectInspection>;
  export(request: DataSubjectExportRequest): Promise<DataSubjectExportResult>;
  restrict(subject: DataSubjectReference): Promise<DataSubjectActionEvidence>;
  rectify(
    request: DataSubjectRectificationRequest
  ): Promise<DataSubjectActionEvidence>;
  anonymize(
    request: DataSubjectAnonymizationRequest
  ): Promise<DataSubjectActionEvidence>;
  redact(subject: DataSubjectReference): Promise<DataSubjectActionEvidence>;
  placeLegalHold(
    subject: DataSubjectReference
  ): Promise<DataSubjectActionEvidence>;
  releaseLegalHold(
    subject: DataSubjectReference
  ): Promise<DataSubjectActionEvidence>;
}

export interface DataSubjectRetentionOperationResult {
  readonly operation: DataSubjectRetentionOperation;
  readonly completed: boolean;
  readonly outcome: RetentionCompletionOutcome;
  readonly coverage: DataSubjectCoverageReport;
  /** Non-identifying, bounded evidence from explicitly configured participants. */
  readonly evidence: readonly DataSubjectActionEvidence[];
  readonly correlationId: DataSubjectCorrelationId;
}

/**
 * Reduces participant evidence to a fail-closed operation result. In
 * particular, incomplete coverage can never produce `completed: true`, even
 * if every participant that did respond reported success.
 */
export function evaluateDataSubjectOperation(
  operation: DataSubjectRetentionOperation,
  coverage: DataSubjectCoverageReport,
  evidence: readonly DataSubjectActionEvidence[],
  correlationId: DataSubjectCorrelationId
): DataSubjectRetentionOperationResult {
  const hasIncompleteCoverage = !validCoverageForCompletion(
    coverage,
    operation
  );
  const expectedIds = new Set(coverage.expectedParticipantIds);
  const evidenceIds = evidence.map((item) => item.participantId);
  const evidenceIdSet = new Set(evidenceIds);
  const duplicateEvidenceIds = evidenceIds.filter(
    (id, index) => evidenceIds.indexOf(id) !== index
  );
  const missingEvidence = coverage.expectedParticipantIds.some(
    (id) => !evidenceIdSet.has(id)
  );
  const unexpectedEvidence = evidenceIds.some((id) => !expectedIds.has(id));
  const mismatchedEvidence = evidence.some(
    (item) =>
      item.operation !== operation || item.correlationId !== correlationId
  );
  const hasIncompleteEvidence =
    missingEvidence ||
    unexpectedEvidence ||
    duplicateEvidenceIds.length > 0 ||
    mismatchedEvidence;
  const hasEvidenceFailure = evidence.some((item) => {
    return (
      !item.completed ||
      item.outcome !== 'completed' ||
      item.blockerCodes.length > 0
    );
  });
  const hasNotFound = evidence.some((item) => item.outcome === 'not-found');
  const hasUnavailable = evidence.some(
    (item) => item.outcome === 'unavailable'
  );
  const hasPending = evidence.some((item) => item.outcome === 'pending');
  let outcome: RetentionCompletionOutcome;
  if (hasNotFound) {
    outcome = 'not-found';
  } else if (hasUnavailable) {
    outcome = 'unavailable';
  } else if (
    hasIncompleteCoverage &&
    (coverage.missingParticipantIds.length > 0 ||
      coverage.unavailableParticipantIds.length > 0)
  ) {
    outcome = 'unavailable';
  } else if (missingEvidence) {
    outcome = 'unavailable';
  } else if (hasPending) {
    outcome = 'pending';
  } else if (
    hasIncompleteCoverage ||
    hasIncompleteEvidence ||
    hasEvidenceFailure
  ) {
    outcome = 'blocked';
  } else {
    outcome = 'completed';
  }
  return Object.freeze({
    operation,
    completed:
      outcome === 'completed' &&
      !hasIncompleteCoverage &&
      !hasIncompleteEvidence &&
      !hasEvidenceFailure,
    outcome,
    coverage,
    evidence: Object.freeze([...evidence]),
    correlationId
  });
}

/** Installation-owned orchestration boundary for cross-domain retention. */
export interface DataSubjectRetentionCoordinator {
  /** Participants are explicitly composed by the installation, never discovered globally. */
  discoverParticipants(
    subject: DataSubjectReference
  ): Promise<readonly DataSubjectParticipantObservation[]>;
  inspect(
    subject: DataSubjectReference,
    operation: DataSubjectRetentionOperation
  ): Promise<DataSubjectCoverageReport>;
  export(
    request: DataSubjectExportRequest
  ): Promise<DataSubjectRetentionExportResult>;
  restrict(
    subject: DataSubjectReference
  ): Promise<DataSubjectRetentionOperationResult>;
  rectify(
    request: DataSubjectRectificationRequest
  ): Promise<DataSubjectRetentionOperationResult>;
  anonymize(
    request: DataSubjectAnonymizationRequest
  ): Promise<DataSubjectRetentionOperationResult>;
  redact(
    subject: DataSubjectReference
  ): Promise<DataSubjectRetentionOperationResult>;
  placeLegalHold(
    subject: DataSubjectReference
  ): Promise<DataSubjectRetentionOperationResult>;
  releaseLegalHold(
    subject: DataSubjectReference
  ): Promise<DataSubjectRetentionOperationResult>;
}

/**
 * Version 2 retention contracts carry one opaque operation identity through
 * every participant that can export or mutate data. It is deliberately not a
 * party identifier and must never be used to look up a subject.
 */
export type DataSubjectRetentionRequestId = string;

/** Participant-minimal accountable execution evidence; no ingress IP or token. */
export interface DataSubjectRetentionAuditReferenceV2 {
  readonly surface: 'admin' | 'worker';
  readonly actorId: DataSubjectRecordId;
  readonly auditCorrelationId: DataSubjectCorrelationId;
}

declare const dataSubjectRetentionAuditBrand: unique symbol;

/**
 * Opaque server execution evidence. Only a trusted operation/worker adapter
 * creates this value; structural form data cannot survive the runtime brand.
 */
export type TrustedDataSubjectRetentionAuditContextV2 =
  DataSubjectRetentionAuditReferenceV2 & {
    readonly [dataSubjectRetentionAuditBrand]: true;
  };

export interface DataSubjectRetentionReviewTokenCarrierReferenceV2 {
  readonly operation: 'anonymize';
  readonly requestId: DataSubjectRetentionRequestId;
}

declare const dataSubjectRetentionReviewTokenCarrierBrand: unique symbol;

/**
 * Opaque, non-consuming server carrier issued by the trusted admin review
 * boundary. Its authenticity says only that the exact raw token crossed that
 * boundary. The review-owning finalizer must atomically validate and consume
 * its persisted review record, reject random well-formed tokens, and perform
 * no mutation when that validation fails. This carrier is not proof of actor,
 * fingerprint, family, version, correlation, expiry, or consumption.
 */
export type TrustedDataSubjectRetentionReviewTokenCarrierV2 =
  DataSubjectRetentionReviewTokenCarrierReferenceV2 & {
    readonly [dataSubjectRetentionReviewTokenCarrierBrand]: true;
  };

export interface DataSubjectRetentionRequestBase extends DataSubjectReference {
  readonly requestId: DataSubjectRetentionRequestId;
}

/** A complete identity-family snapshot shared with one participant call. */
export interface DataSubjectRetentionParticipantContext {
  readonly identityResolution: DataSubjectIdentityResolution;
}

/** A participant context for one mutating or export operation. */
export interface DataSubjectRetentionExecutionContext extends DataSubjectRetentionParticipantContext {
  readonly requestId: DataSubjectRetentionRequestId;
}

export interface DataSubjectRetentionParticipantExportRequestV2 extends DataSubjectRetentionExecutionContext {
  readonly maxRecords: number;
  readonly maxBytes: number;
}

export interface DataSubjectRetentionParticipantRectificationRequestV2 extends DataSubjectRetentionExecutionContext {
  /** At most dataSubjectRetentionBounds.rectificationFields declared fields. */
  readonly fields: readonly DataSubjectRectificationField[];
  readonly expectedCanonicalVersion?: number;
}

export interface DataSubjectRetentionParticipantAnonymizationRequestV2 extends DataSubjectRetentionExecutionContext {
  readonly expectedCanonicalVersion?: number;
  readonly retainEvidence: boolean;
}

export interface DataSubjectRetentionExportRequestV2 extends DataSubjectRetentionRequestBase {
  readonly maxRecords: number;
  readonly maxBytes: number;
}

export interface DataSubjectRetentionRectificationRequestV2 extends DataSubjectRetentionRequestBase {
  readonly fields: readonly DataSubjectRectificationField[];
  readonly expectedCanonicalVersion?: number;
}

export interface DataSubjectRetentionAnonymizationRequestV2 extends DataSubjectRetentionRequestBase {
  readonly expectedCanonicalVersion?: number;
  readonly retainEvidence: boolean;
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- This versioned public interface deliberately preserves declaration merging for downstream extensions.
export interface DataSubjectRetentionRestrictRequestV2 extends DataSubjectRetentionRequestBase {}
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- This versioned public interface deliberately preserves declaration merging for downstream extensions.
export interface DataSubjectRetentionRedactRequestV2 extends DataSubjectRetentionRequestBase {}
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- This versioned public interface deliberately preserves declaration merging for downstream extensions.
export interface DataSubjectRetentionLegalHoldRequestV2 extends DataSubjectRetentionRequestBase {}

/** Full v2 request map; generic mutation evaluation uses the restricted Pick below. */
export type DataSubjectRetentionOperationRequestV2 = {
  readonly export: DataSubjectRetentionExportRequestV2;
  readonly restrict: DataSubjectRetentionRestrictRequestV2;
  readonly rectify: DataSubjectRetentionRectificationRequestV2;
  readonly anonymize: DataSubjectRetentionAnonymizationRequestV2;
  readonly redact: DataSubjectRetentionRedactRequestV2;
  readonly 'place-legal-hold': DataSubjectRetentionLegalHoldRequestV2;
  readonly 'release-legal-hold': DataSubjectRetentionLegalHoldRequestV2;
};

/** Action operations exclude export; rectification has a specialized evaluator. */
export type DataSubjectRetentionActionOperation = Exclude<
  DataSubjectRetentionOperation,
  'export'
>;

/** Generic mutation aggregate operations; rectification is ownership-bound. */
export type DataSubjectRetentionMutationOperation = Exclude<
  DataSubjectRetentionActionOperation,
  'rectify'
>;

export type DataSubjectRetentionMutationRequestV2 = Pick<
  DataSubjectRetentionOperationRequestV2,
  DataSubjectRetentionMutationOperation
>;

type DataSubjectRetentionActionRequestV2 =
  DataSubjectRetentionOperationRequestV2[DataSubjectRetentionActionOperation];

/** Shared identity evidence. Requested IDs are intentionally absent. */
export interface DataSubjectRetentionIdentityEvidenceV2 {
  readonly canonicalSubjectId: DataSubjectRecordId;
  readonly canonicalVersion: number;
  readonly familyCommitment: string;
  readonly correlationId: DataSubjectCorrelationId;
}

export interface DataSubjectInspectionV2 extends DataSubjectRetentionIdentityEvidenceV2 {
  readonly participantId: DataSubjectRecordId;
  readonly available: boolean;
  readonly subjectExists: boolean;
  readonly subjectVersion?: number;
  readonly restricted: boolean;
  readonly legalHold: boolean;
  readonly blockerCodes: readonly RetentionBlockerCode[];
}

export interface DataSubjectExportResultV2 extends DataSubjectRetentionIdentityEvidenceV2 {
  readonly participantId: DataSubjectRecordId;
  readonly requestId: DataSubjectRetentionRequestId;
  readonly records: readonly DataSubjectExportRecord[];
  readonly truncated: boolean;
  readonly completed: boolean;
  readonly outcome: RetentionCompletionOutcome;
  readonly blockerCodes: readonly RetentionBlockerCode[];
}

export interface DataSubjectActionEvidenceV2 extends DataSubjectRetentionIdentityEvidenceV2 {
  readonly participantId: DataSubjectRecordId;
  readonly requestId: DataSubjectRetentionRequestId;
  readonly operation: DataSubjectRetentionActionOperation;
  readonly completed: boolean;
  readonly outcome: RetentionCompletionOutcome;
  readonly subjectVersion?: number;
  readonly blockerCodes: readonly RetentionBlockerCode[];
}

export interface DataSubjectRetentionInspectionResultV2 {
  readonly identityResolution: DataSubjectIdentityResolution | null;
  readonly operation: DataSubjectRetentionOperation;
  readonly completed: boolean;
  readonly outcome: RetentionCompletionOutcome;
  readonly coverage: DataSubjectCoverageReport;
  readonly participantResults: readonly DataSubjectInspectionV2[];
  readonly unexecutedParticipantIds: readonly DataSubjectRecordId[];
  readonly correlationId: DataSubjectCorrelationId;
}

export interface DataSubjectRetentionExportResultV2 {
  readonly identityResolution: DataSubjectIdentityResolution | null;
  readonly requestId: DataSubjectRetentionRequestId;
  readonly completed: boolean;
  readonly outcome: RetentionCompletionOutcome;
  readonly coverage: DataSubjectCoverageReport;
  readonly participantResults: readonly DataSubjectExportResultV2[];
  readonly unexecutedParticipantIds: readonly DataSubjectRecordId[];
  readonly correlationId: DataSubjectCorrelationId;
}

export interface DataSubjectRetentionOperationResultV2 {
  readonly identityResolution: DataSubjectIdentityResolution | null;
  readonly operation: DataSubjectRetentionMutationOperation;
  readonly requestId: DataSubjectRetentionRequestId;
  readonly completed: boolean;
  readonly outcome: RetentionCompletionOutcome;
  readonly coverage: DataSubjectCoverageReport;
  readonly evidence: readonly DataSubjectActionEvidenceV2[];
  /** Missing calls are explicit; a failed call remains participant evidence. */
  readonly unexecutedParticipantIds: readonly DataSubjectRecordId[];
  readonly correlationId: DataSubjectCorrelationId;
}

/** Rectification evidence names the bounded fields actually applied by a participant. */
export interface DataSubjectRectificationActionEvidenceV2 extends DataSubjectActionEvidenceV2 {
  readonly operation: 'rectify';
  readonly appliedFieldCodes: readonly string[];
}

export type DataSubjectAnonymizationRole = 'dependent' | 'identity-finalizer';

export interface DataSubjectRetentionParticipantRegistrationV2 {
  readonly participant: DataSubjectRetentionParticipantV2;
  readonly anonymizationRole: DataSubjectAnonymizationRole;
  /** Explicit field ownership; an empty list means this participant owns none. */
  readonly rectificationFieldCodes: readonly string[];
}

export interface DataSubjectRetentionParticipantSnapshotV2 {
  readonly participantId: DataSubjectRecordId;
  readonly label: string;
  readonly contractVersion: number;
  readonly dataClasses: readonly DataSubjectDataClass[];
  readonly operations: readonly DataSubjectRetentionOperation[];
  readonly rectificationFieldCodes: readonly string[];
  readonly anonymizationRole: DataSubjectAnonymizationRole;
}

export interface DataSubjectRetentionCompositionV2 {
  readonly registrations: readonly DataSubjectRetentionParticipantRegistrationV2[];
  readonly participantSnapshots: readonly DataSubjectRetentionParticipantSnapshotV2[];
  readonly finalizerParticipantId: DataSubjectRecordId;
  readonly rectificationFieldCodes: readonly string[];
  readonly rectificationFieldOwners: Readonly<
    Record<string, DataSubjectRecordId>
  >;
}

export interface DataSubjectRetentionCoordinatorV2Options {
  readonly participants: readonly DataSubjectRetentionParticipantRegistrationV2[];
}

export interface DataSubjectRetentionRectificationDispatchGroupV2 {
  readonly participantId: DataSubjectRecordId;
  readonly request: DataSubjectRetentionParticipantRectificationRequestV2;
}

/**
 * A deterministic, frozen field-to-participant route. The outer request and
 * complete identity are retained so a coordinator cannot silently substitute
 * either while dispatching rectification.
 */
export interface DataSubjectRetentionRectificationDispatchPlanV2 {
  readonly identityResolution: DataSubjectIdentityResolution;
  readonly request: DataSubjectRetentionRectificationRequestV2;
  readonly groups: readonly DataSubjectRetentionRectificationDispatchGroupV2[];
}

export interface DataSubjectRetentionRectificationResultV2 {
  readonly identityResolution: DataSubjectIdentityResolution | null;
  readonly operation: 'rectify';
  readonly requestId: DataSubjectRetentionRequestId;
  readonly completed: boolean;
  readonly outcome: RetentionCompletionOutcome;
  readonly coverage: DataSubjectCoverageReport;
  readonly evidence: readonly DataSubjectRectificationActionEvidenceV2[];
  readonly dispatchPlan: DataSubjectRetentionRectificationDispatchPlanV2 | null;
  readonly unexecutedParticipantIds: readonly DataSubjectRecordId[];
  readonly correlationId: DataSubjectCorrelationId;
}

const dataSubjectDataClasses: readonly DataSubjectDataClass[] = Object.freeze([
  'party',
  'booking',
  'communication',
  'payment',
  'invoice',
  'integration',
  'audit',
  'consent'
]);
const dataSubjectRetentionOperations: readonly DataSubjectRetentionOperation[] =
  Object.freeze([
    'export',
    'restrict',
    'rectify',
    'anonymize',
    'redact',
    'place-legal-hold',
    'release-legal-hold'
  ]);

function stableRectificationFieldCode(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= dataSubjectRetentionBounds.fieldCodeCharacters &&
    /^[a-z][a-z0-9]*(?:[-_.][a-z0-9]+)*$/u.test(value)
  );
}

function boundedRectificationFieldCodes(
  value: unknown
): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.length <= dataSubjectRetentionBounds.rectificationFields &&
    value.every(stableRectificationFieldCode) &&
    new Set(value).size === value.length
  );
}

function boundedParticipantDescriptor(
  descriptor: DataSubjectParticipantDescriptor
): boolean {
  return (
    typeof descriptor.label === 'string' &&
    descriptor.label.trim().length > 0 &&
    descriptor.label.length <=
      dataSubjectRetentionBounds.participantLabelCharacters &&
    Array.isArray(descriptor.dataClasses) &&
    descriptor.dataClasses.length <=
      dataSubjectRetentionBounds.participantDataClasses &&
    descriptor.dataClasses.every((value) =>
      dataSubjectDataClasses.includes(value)
    ) &&
    new Set(descriptor.dataClasses).size === descriptor.dataClasses.length &&
    Array.isArray(descriptor.operations) &&
    descriptor.operations.length <=
      dataSubjectRetentionBounds.participantOperations &&
    descriptor.operations.every((value) =>
      dataSubjectRetentionOperations.includes(value)
    ) &&
    new Set(descriptor.operations).size === descriptor.operations.length
  );
}

const dataSubjectRetentionParticipantMethods = Object.freeze([
  'inspect',
  'export',
  'restrict',
  'rectify',
  'anonymize',
  'redact',
  'placeLegalHold',
  'releaseLegalHold'
] as const);

function validDataSubjectRetentionParticipantMethods(
  value: unknown
): value is DataSubjectRetentionParticipantV2 {
  if (!value || typeof value !== 'object') return false;
  try {
    const candidate = value as Record<string, unknown>;
    return dataSubjectRetentionParticipantMethods.every(
      (method) => typeof candidate[method] === 'function'
    );
  } catch {
    return false;
  }
}

function freezeNormalizedDataSubjectRetentionParticipant(
  participant: DataSubjectRetentionParticipantV2,
  descriptor: DataSubjectRetentionParticipantSnapshotV2
): DataSubjectRetentionParticipantV2 {
  const frozenDescriptor = Object.freeze({
    participantId: descriptor.participantId,
    label: descriptor.label,
    contractVersion: descriptor.contractVersion,
    dataClasses: descriptor.dataClasses,
    operations: descriptor.operations
  });
  return Object.freeze({
    descriptor: frozenDescriptor,
    inspect: participant.inspect.bind(participant),
    export: participant.export.bind(participant),
    restrict: participant.restrict.bind(participant),
    rectify: participant.rectify.bind(participant),
    anonymize: participant.anonymize.bind(participant),
    redact: participant.redact.bind(participant),
    placeLegalHold: participant.placeLegalHold.bind(participant),
    releaseLegalHold: participant.releaseLegalHold.bind(participant)
  });
}

/** Module-private provenance for compositions produced by the normalizer. */
const normalizedDataSubjectRetentionCompositionsV2 = new WeakSet<object>();

/**
 * Validate and freeze an installation's explicit participant composition.
 * Exactly one identity finalizer is required; this is a composition
 * invariant, not an orchestration side effect.
 */
export function normalizeDataSubjectRetentionCompositionV2(
  input:
    | readonly DataSubjectRetentionParticipantRegistrationV2[]
    | DataSubjectRetentionCoordinatorV2Options
): DataSubjectRetentionCompositionV2 {
  const registrations = Array.isArray(input)
    ? (input as readonly DataSubjectRetentionParticipantRegistrationV2[])
    : (input as DataSubjectRetentionCoordinatorV2Options).participants;
  if (
    !Array.isArray(registrations) ||
    registrations.length === 0 ||
    registrations.length > dataSubjectRetentionBounds.participants
  ) {
    throw new Error(
      'Data-subject retention composition must contain bounded participants.'
    );
  }
  const participantIds: string[] = [];
  const rectificationFieldCodes: string[] = [];
  const rectificationFieldOwners = Object.create(null) as Record<
    string,
    DataSubjectRecordId
  >;
  let finalizerParticipantId: string | undefined;
  const participantSnapshots = registrations.map((registration) => {
    const participant = registration?.participant;
    const descriptor = participant?.descriptor;
    const participantId = participant?.descriptor?.participantId;
    if (
      !participant ||
      !validDataSubjectRetentionParticipantMethods(participant) ||
      !participantId ||
      !boundedNonblankId(participantId) ||
      participantIds.includes(participantId) ||
      (registration.anonymizationRole !== 'dependent' &&
        registration.anonymizationRole !== 'identity-finalizer') ||
      !descriptor ||
      descriptor.contractVersion !== 2 ||
      !boundedParticipantDescriptor(descriptor) ||
      !boundedRectificationFieldCodes(registration.rectificationFieldCodes) ||
      (registration.rectificationFieldCodes.length > 0 &&
        !descriptor.operations.includes('rectify')) ||
      rectificationFieldCodes.length +
        registration.rectificationFieldCodes.length >
        dataSubjectRetentionBounds.rectificationFields
    ) {
      throw new Error(
        'Data-subject retention participant composition is invalid.'
      );
    }
    if (
      registration.anonymizationRole === 'identity-finalizer' &&
      !descriptor.operations.includes('anonymize')
    ) {
      throw new Error('The identity finalizer must declare anonymize support.');
    }
    for (const fieldCode of registration.rectificationFieldCodes) {
      if (
        Object.prototype.hasOwnProperty.call(
          rectificationFieldOwners,
          fieldCode
        )
      ) {
        throw new Error(
          'Data-subject rectification field ownership is ambiguous.'
        );
      }
      rectificationFieldCodes.push(fieldCode);
      rectificationFieldOwners[fieldCode] = participantId;
    }
    participantIds.push(participantId);
    if (registration.anonymizationRole === 'identity-finalizer') {
      if (finalizerParticipantId !== undefined) {
        throw new Error(
          'Data-subject retention composition needs exactly one identity finalizer.'
        );
      }
      finalizerParticipantId = participantId;
    }
    return Object.freeze({
      participantId,
      label: descriptor.label,
      contractVersion: descriptor.contractVersion,
      dataClasses: Object.freeze([...descriptor.dataClasses]),
      operations: Object.freeze([...descriptor.operations]),
      rectificationFieldCodes: Object.freeze([
        ...registration.rectificationFieldCodes
      ]),
      anonymizationRole: registration.anonymizationRole
    });
  });
  if (finalizerParticipantId === undefined) {
    throw new Error(
      'Data-subject retention composition needs exactly one identity finalizer.'
    );
  }
  const composition = Object.freeze({
    registrations: Object.freeze(
      registrations.map((registration, index) => {
        const participantSnapshot = participantSnapshots[index];
        return Object.freeze({
          participant: freezeNormalizedDataSubjectRetentionParticipant(
            registration.participant,
            participantSnapshot
          ),
          anonymizationRole: registration.anonymizationRole,
          rectificationFieldCodes: Object.freeze([
            ...registration.rectificationFieldCodes
          ])
        });
      })
    ),
    participantSnapshots: Object.freeze(participantSnapshots),
    finalizerParticipantId,
    rectificationFieldCodes: Object.freeze([...rectificationFieldCodes]),
    rectificationFieldOwners: Object.freeze(rectificationFieldOwners)
  });
  normalizedDataSubjectRetentionCompositionsV2.add(composition);
  return composition;
}

/**
 * The v2 participant boundary receives resolved identity context only. A
 * participant cannot silently replace it with the requested ID.
 */
export interface DataSubjectRetentionParticipantV2 {
  readonly descriptor: DataSubjectParticipantDescriptor;
  inspect(
    context: DataSubjectRetentionParticipantContext
  ): Promise<DataSubjectInspectionV2>;
  export(
    request: DataSubjectRetentionParticipantExportRequestV2,
    audit: DataSubjectRetentionAuditReferenceV2
  ): Promise<DataSubjectExportResultV2>;
  restrict(
    context: DataSubjectRetentionExecutionContext,
    audit: DataSubjectRetentionAuditReferenceV2
  ): Promise<DataSubjectActionEvidenceV2>;
  rectify(
    request: DataSubjectRetentionParticipantRectificationRequestV2,
    audit: DataSubjectRetentionAuditReferenceV2
  ): Promise<DataSubjectRectificationActionEvidenceV2>;
  anonymize(
    request: DataSubjectRetentionParticipantAnonymizationRequestV2,
    audit: DataSubjectRetentionAuditReferenceV2,
    reviewTokenCarrier?: TrustedDataSubjectRetentionReviewTokenCarrierV2
  ): Promise<DataSubjectActionEvidenceV2>;
  redact(
    context: DataSubjectRetentionExecutionContext,
    audit: DataSubjectRetentionAuditReferenceV2
  ): Promise<DataSubjectActionEvidenceV2>;
  placeLegalHold(
    context: DataSubjectRetentionExecutionContext,
    audit: DataSubjectRetentionAuditReferenceV2
  ): Promise<DataSubjectActionEvidenceV2>;
  releaseLegalHold(
    context: DataSubjectRetentionExecutionContext,
    audit: DataSubjectRetentionAuditReferenceV2
  ): Promise<DataSubjectActionEvidenceV2>;
}

export interface DataSubjectRetentionCoordinatorV2 {
  /** Discovery and inspection do not consume a mutating request identity. */
  discoverParticipants(
    subject: DataSubjectReference
  ): Promise<readonly DataSubjectParticipantObservation[]>;
  inspect(
    subject: DataSubjectReference,
    operation: DataSubjectRetentionOperation
  ): Promise<DataSubjectRetentionInspectionResultV2>;
  export(
    request: DataSubjectRetentionExportRequestV2,
    audit: TrustedDataSubjectRetentionAuditContextV2
  ): Promise<DataSubjectRetentionExportResultV2>;
  restrict(
    request: DataSubjectRetentionRestrictRequestV2,
    audit: TrustedDataSubjectRetentionAuditContextV2
  ): Promise<DataSubjectRetentionOperationResultV2>;
  rectify(
    request: DataSubjectRetentionRectificationRequestV2,
    audit: TrustedDataSubjectRetentionAuditContextV2
  ): Promise<DataSubjectRetentionRectificationResultV2>;
  anonymize(
    request: DataSubjectRetentionAnonymizationRequestV2,
    audit: TrustedDataSubjectRetentionAuditContextV2,
    reviewTokenCarrier?: TrustedDataSubjectRetentionReviewTokenCarrierV2
  ): Promise<DataSubjectRetentionOperationResultV2>;
  redact(
    request: DataSubjectRetentionRedactRequestV2,
    audit: TrustedDataSubjectRetentionAuditContextV2
  ): Promise<DataSubjectRetentionOperationResultV2>;
  placeLegalHold(
    request: DataSubjectRetentionLegalHoldRequestV2,
    audit: TrustedDataSubjectRetentionAuditContextV2
  ): Promise<DataSubjectRetentionOperationResultV2>;
  releaseLegalHold(
    request: DataSubjectRetentionLegalHoldRequestV2,
    audit: TrustedDataSubjectRetentionAuditContextV2
  ): Promise<DataSubjectRetentionOperationResultV2>;
}

function boundedNonblankId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= dataSubjectRetentionBounds.idCharacters
  );
}

function boundedRequestId(
  value: unknown
): value is DataSubjectRetentionRequestId {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= dataSubjectRetentionBounds.retentionRequestIdCharacters
  );
}

export function isValidDataSubjectRetentionRequestId(
  value: unknown
): value is DataSubjectRetentionRequestId {
  return boundedRequestId(value);
}

export function validateDataSubjectRetentionRequestId(
  value: unknown
): DataSubjectRetentionRequestId {
  if (!boundedRequestId(value)) {
    throw new Error('Data-subject retention request identity is invalid.');
  }
  return value;
}

function safeCanonicalVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function validIdentityState(
  value: unknown
): value is DataSubjectIdentityCanonicalState {
  return value === 'active' || value === 'restricted' || value === 'anonymized';
}

/** Boolean form used by fail-closed evaluators without throwing. */
export function isValidDataSubjectIdentityResolution(
  resolution: DataSubjectIdentityResolution,
  expectedCorrelationId = resolution?.correlationId
): boolean {
  if (!resolution || typeof resolution !== 'object') return false;
  const members = resolution.memberSubjectIds;
  return (
    boundedNonblankId(resolution.requestedSubjectId) &&
    boundedNonblankId(resolution.canonicalSubjectId) &&
    Array.isArray(members) &&
    members.length > 0 &&
    members.length <= dataSubjectRetentionBounds.identityFamilyMembers &&
    members.every(boundedNonblankId) &&
    new Set(members).size === members.length &&
    members.every((id, index) => index === 0 || members[index - 1] < id) &&
    members.includes(resolution.requestedSubjectId) &&
    members.includes(resolution.canonicalSubjectId) &&
    validIdentityState(resolution.canonicalState) &&
    safeCanonicalVersion(resolution.canonicalVersion) &&
    typeof resolution.familyCommitment === 'string' &&
    new RegExp(
      `^[0-9a-f]{${dataSubjectRetentionBounds.familyCommitmentCharacters}}$`
    ).test(resolution.familyCommitment) &&
    boundedNonblankCorrelation(resolution.correlationId) &&
    boundedNonblankCorrelation(expectedCorrelationId) &&
    resolution.correlationId === expectedCorrelationId
  );
}

function boundedNonblankCorrelation(
  value: unknown
): value is DataSubjectCorrelationId {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= dataSubjectRetentionBounds.correlationIdCharacters
  );
}

/** Validate and freeze a defensive identity-family snapshot. */
export function freezeDataSubjectIdentityResolution(
  resolution: DataSubjectIdentityResolution,
  expectedCorrelationId = resolution?.correlationId
): DataSubjectIdentityResolution {
  if (
    !isValidDataSubjectIdentityResolution(resolution, expectedCorrelationId)
  ) {
    throw new Error('Data-subject identity resolution is invalid.');
  }
  return Object.freeze({
    ...resolution,
    memberSubjectIds: Object.freeze([...resolution.memberSubjectIds])
  });
}

/** Throwing validation form matching other core contract validators. */
export function validateDataSubjectIdentityResolution(
  resolution: DataSubjectIdentityResolution,
  expectedCorrelationId = resolution?.correlationId
): DataSubjectIdentityResolution {
  return freezeDataSubjectIdentityResolution(resolution, expectedCorrelationId);
}

/** Freeze the identity context handed to a participant. */
export function freezeDataSubjectRetentionParticipantContext(
  context: DataSubjectRetentionParticipantContext,
  expectedCorrelationId = context?.identityResolution?.correlationId
): DataSubjectRetentionParticipantContext {
  return Object.freeze({
    identityResolution: freezeDataSubjectIdentityResolution(
      context?.identityResolution,
      expectedCorrelationId
    )
  });
}

/** Freeze the request identity together with a complete participant context. */
export function freezeDataSubjectRetentionExecutionContext(
  context: DataSubjectRetentionExecutionContext,
  expectedCorrelationId = context?.identityResolution?.correlationId
): DataSubjectRetentionExecutionContext {
  if (!boundedRequestId(context?.requestId)) {
    throw new Error('Data-subject retention request identity is invalid.');
  }
  return Object.freeze({
    ...freezeDataSubjectRetentionParticipantContext(
      context,
      expectedCorrelationId
    ),
    requestId: context.requestId
  });
}

function freezeRectificationJsonValueV2(
  value: DataSubjectJsonValue,
  ancestors = new Set<object>()
): DataSubjectJsonValue {
  if (
    value === null ||
    typeof value === 'boolean' ||
    typeof value === 'number' ||
    typeof value === 'string'
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    if (ancestors.has(value)) {
      throw new Error('Rectification value contains a cycle.');
    }
    ancestors.add(value);
    const copy = value.map((item) =>
      freezeRectificationJsonValueV2(item, ancestors)
    );
    ancestors.delete(value);
    return Object.freeze(copy);
  }
  if (!value || typeof value !== 'object' || ancestors.has(value)) {
    throw new Error('Rectification value is not bounded JSON.');
  }
  ancestors.add(value);
  const copy = Object.create(null) as { [key: string]: DataSubjectJsonValue };
  for (const [key, item] of Object.entries(value)) {
    copy[key] = freezeRectificationJsonValueV2(item, ancestors);
  }
  ancestors.delete(value);
  return Object.freeze(copy);
}

function freezeRectificationFieldV2(
  field: DataSubjectRectificationField
): DataSubjectRectificationField {
  return Object.freeze({
    fieldCode: field.fieldCode,
    value: freezeRectificationJsonValueV2(field.value)
  });
}

function validFrozenRectificationCompositionV2(
  composition: DataSubjectRetentionCompositionV2
): boolean {
  if (
    !composition ||
    typeof composition !== 'object' ||
    !normalizedDataSubjectRetentionCompositionsV2.has(composition) ||
    !Object.isFrozen(composition) ||
    !Array.isArray(composition.registrations) ||
    !Object.isFrozen(composition.registrations) ||
    !Array.isArray(composition.participantSnapshots) ||
    !Object.isFrozen(composition.participantSnapshots) ||
    !Array.isArray(composition.rectificationFieldCodes) ||
    !Object.isFrozen(composition.rectificationFieldCodes)
  ) {
    return false;
  }
  try {
    if (
      !Object.isFrozen(composition.rectificationFieldOwners) ||
      Object.getPrototypeOf(composition.rectificationFieldOwners) !== null ||
      !boundedRectificationFieldCodes(composition.rectificationFieldCodes) ||
      composition.registrations.length === 0 ||
      composition.registrations.length >
        dataSubjectRetentionBounds.participants ||
      composition.registrations.length !==
        composition.participantSnapshots.length ||
      !boundedNonblankId(composition.finalizerParticipantId)
    )
      return false;
    const participantIds = new Set<string>();
    const ownedFieldCodes = new Set<string>();
    let finalizerCount = 0;
    for (const [index, registration] of composition.registrations.entries()) {
      const snapshot = composition.participantSnapshots[index];
      const participant = registration?.participant;
      const descriptor = participant?.descriptor;
      if (
        !registration ||
        !participant ||
        !descriptor ||
        !snapshot ||
        !Object.isFrozen(registration) ||
        !Object.isFrozen(participant) ||
        !Object.isFrozen(descriptor) ||
        !Object.isFrozen(descriptor.dataClasses) ||
        !Object.isFrozen(descriptor.operations) ||
        !Object.isFrozen(registration.rectificationFieldCodes) ||
        !validDataSubjectRetentionParticipantMethods(participant) ||
        !Object.isFrozen(snapshot) ||
        !Object.isFrozen(snapshot.dataClasses) ||
        !Object.isFrozen(snapshot.operations) ||
        !Object.isFrozen(snapshot.rectificationFieldCodes) ||
        !boundedNonblankId(snapshot.participantId) ||
        !participantIds.add(snapshot.participantId) ||
        snapshot.participantId !== descriptor.participantId ||
        snapshot.label !== descriptor.label ||
        snapshot.contractVersion !== descriptor.contractVersion ||
        snapshot.anonymizationRole !== registration.anonymizationRole ||
        !boundedParticipantDescriptor(descriptor) ||
        !boundedRectificationFieldCodes(registration.rectificationFieldCodes) ||
        !boundedRectificationFieldCodes(snapshot.rectificationFieldCodes) ||
        snapshot.dataClasses.length !== descriptor.dataClasses.length ||
        snapshot.operations.length !== descriptor.operations.length ||
        snapshot.dataClasses.some(
          (value: DataSubjectDataClass, itemIndex: number) =>
            value !== descriptor.dataClasses[itemIndex]
        ) ||
        snapshot.operations.some(
          (value: DataSubjectRetentionOperation, itemIndex: number) =>
            value !== descriptor.operations[itemIndex]
        ) ||
        snapshot.rectificationFieldCodes.length !==
          registration.rectificationFieldCodes.length ||
        snapshot.rectificationFieldCodes.some(
          (value: string, itemIndex: number) =>
            value !== registration.rectificationFieldCodes[itemIndex]
        )
      )
        return false;
      if (registration.anonymizationRole === 'identity-finalizer')
        finalizerCount += 1;
      if (
        registration.rectificationFieldCodes.length > 0 &&
        !descriptor.operations.includes('rectify')
      )
        return false;
      for (const fieldCode of registration.rectificationFieldCodes) {
        if (
          !ownedFieldCodes.add(fieldCode) ||
          composition.rectificationFieldOwners[fieldCode] !==
            snapshot.participantId
        ) {
          return false;
        }
      }
    }
    const ownerCodes = Object.keys(composition.rectificationFieldOwners);
    return (
      finalizerCount === 1 &&
      composition.participantSnapshots.some(
        (snapshot) =>
          snapshot.participantId === composition.finalizerParticipantId &&
          snapshot.anonymizationRole === 'identity-finalizer'
      ) &&
      ownerCodes.length === ownedFieldCodes.size &&
      ownerCodes.every((fieldCode) => ownedFieldCodes.has(fieldCode)) &&
      ownedFieldCodes.size === composition.rectificationFieldCodes.length
    );
  } catch {
    return false;
  }
}

/**
 * Runtime provenance guard for the only composition shape accepted by the
 * V2 coordinator. A structurally identical clone is intentionally rejected:
 * normalization is the trust boundary for participant methods and frozen
 * field ownership.
 */
export function isNormalizedDataSubjectRetentionCompositionV2(
  composition: unknown
): composition is DataSubjectRetentionCompositionV2 {
  return validFrozenRectificationCompositionV2(
    composition as DataSubjectRetentionCompositionV2
  );
}

/** Throwing form for server-side construction and other trust boundaries. */
export function validateNormalizedDataSubjectRetentionCompositionV2(
  composition: unknown
): DataSubjectRetentionCompositionV2 {
  if (!isNormalizedDataSubjectRetentionCompositionV2(composition)) {
    throw new Error(
      'Data-subject retention coordinator requires normalized composition.'
    );
  }
  return composition;
}

function rectificationParticipantSnapshot(
  composition: DataSubjectRetentionCompositionV2,
  participantId: DataSubjectRecordId
): DataSubjectRetentionParticipantSnapshotV2 | undefined {
  return composition.participantSnapshots.find(
    (snapshot) => snapshot.participantId === participantId
  );
}

function compareStableStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Derive the only supported rectification route from normalized composition,
 * identity context, and the complete outer request. This function throws for
 * invalid input so a coordinator can reject before calling any participant.
 */
export function createDataSubjectRetentionRectificationDispatchPlanV2(
  composition: DataSubjectRetentionCompositionV2,
  identity: DataSubjectIdentityResolution,
  request: DataSubjectRetentionRectificationRequestV2
): DataSubjectRetentionRectificationDispatchPlanV2 {
  if (!validFrozenRectificationCompositionV2(composition)) {
    throw new Error('Rectification dispatch requires normalized composition.');
  }
  if (
    !request ||
    typeof request !== 'object' ||
    !boundedNonblankId(request.subjectId) ||
    !boundedRequestId(request.requestId) ||
    !boundedNonblankCorrelation(request.correlationId) ||
    request.subjectId !== identity?.requestedSubjectId ||
    !isValidDataSubjectIdentityResolution(identity, request.correlationId) ||
    !validExpectedCanonicalVersion(
      request.expectedCanonicalVersion,
      identity.canonicalVersion
    ) ||
    !Array.isArray(request.fields) ||
    request.fields.length === 0 ||
    !validRectificationFields(request.fields)
  ) {
    throw new Error('Rectification dispatch request is invalid.');
  }

  const identityResolution = freezeDataSubjectIdentityResolution(
    identity,
    request.correlationId
  );
  const fields = request.fields
    .map(freezeRectificationFieldV2)
    .sort((left, right) =>
      compareStableStrings(left.fieldCode, right.fieldCode)
    );
  const groupedFields = new Map<
    DataSubjectRecordId,
    DataSubjectRectificationField[]
  >();
  for (const field of fields) {
    const owner = composition.rectificationFieldOwners[field.fieldCode];
    const snapshot = boundedNonblankId(owner)
      ? rectificationParticipantSnapshot(composition, owner)
      : undefined;
    if (
      !snapshot ||
      !composition.rectificationFieldCodes.includes(field.fieldCode) ||
      !snapshot.rectificationFieldCodes.includes(field.fieldCode) ||
      !snapshot.operations.includes('rectify')
    ) {
      throw new Error(
        'Rectification field is not owned by a rectifying participant.'
      );
    }
    const ownedFields = groupedFields.get(owner) ?? [];
    ownedFields.push(field);
    groupedFields.set(owner, ownedFields);
  }

  const context = freezeDataSubjectRetentionExecutionContext(
    {
      identityResolution,
      requestId: request.requestId
    },
    request.correlationId
  );
  const frozenRequest = Object.freeze({
    subjectId: request.subjectId,
    requestId: request.requestId,
    correlationId: request.correlationId,
    fields: Object.freeze(fields),
    ...(request.expectedCanonicalVersion === undefined
      ? {}
      : { expectedCanonicalVersion: request.expectedCanonicalVersion })
  });
  const groups = [...groupedFields.entries()]
    .sort(([left], [right]) => compareStableStrings(left, right))
    .map(([participantId, ownedFields]) =>
      Object.freeze({
        participantId,
        request: Object.freeze({
          ...context,
          fields: Object.freeze([...ownedFields]),
          ...(request.expectedCanonicalVersion === undefined
            ? {}
            : { expectedCanonicalVersion: request.expectedCanonicalVersion })
        })
      })
    );

  return Object.freeze({
    identityResolution: context.identityResolution,
    request: frozenRequest,
    groups: Object.freeze(groups)
  });
}

function boundedParticipantIdList(
  ids: readonly DataSubjectRecordId[] | undefined
): { readonly valid: boolean; readonly ids: readonly DataSubjectRecordId[] } {
  if (ids === undefined) return { valid: true, ids: Object.freeze([]) };
  if (
    !Array.isArray(ids) ||
    ids.length > dataSubjectRetentionBounds.participants
  ) {
    return { valid: false, ids: Object.freeze([]) };
  }
  const sorted = [...ids].sort();
  return {
    valid:
      sorted.every(boundedNonblankId) && new Set(sorted).size === sorted.length,
    ids: Object.freeze(sorted)
  };
}

function sameIdentityEvidence(
  evidence: DataSubjectRetentionIdentityEvidenceV2,
  identity: DataSubjectIdentityResolution,
  correlationId: DataSubjectCorrelationId,
  requestId?: DataSubjectRetentionRequestId
): boolean {
  return (
    evidence.canonicalSubjectId === identity.canonicalSubjectId &&
    evidence.canonicalVersion === identity.canonicalVersion &&
    evidence.familyCommitment === identity.familyCommitment &&
    evidence.correlationId === correlationId &&
    (requestId === undefined ||
      ('requestId' in evidence && evidence.requestId === requestId)) &&
    !Object.prototype.hasOwnProperty.call(evidence, 'subjectId')
  );
}

function normalizeIdentityForResult(
  identity: DataSubjectIdentityResolution,
  correlationId: DataSubjectCorrelationId
): DataSubjectIdentityResolution | null {
  return isValidDataSubjectIdentityResolution(identity, correlationId)
    ? freezeDataSubjectIdentityResolution(identity, correlationId)
    : null;
}

function resultParticipantIds(
  ids: readonly DataSubjectRecordId[],
  expected: ReadonlySet<string>
): {
  readonly missing: readonly DataSubjectRecordId[];
  readonly unexpected: boolean;
  readonly duplicate: boolean;
} {
  const resultIdSet = new Set(ids);
  return {
    missing: [...expected].filter((id) => !resultIdSet.has(id)),
    unexpected: ids.some((id) => !expected.has(id)),
    duplicate: ids.some((id, index) => ids.indexOf(id) !== index)
  };
}

function validV2RequestBounds(
  request: DataSubjectRetentionExportRequestV2
): boolean {
  return (
    Boolean(request && typeof request === 'object') &&
    boundedNonblankId(request.subjectId) &&
    boundedNonblankCorrelation(request.correlationId) &&
    boundedRequestId(request.requestId) &&
    Number.isSafeInteger(request.maxRecords) &&
    request.maxRecords > 0 &&
    request.maxRecords <= dataSubjectRetentionBounds.exportRecords &&
    Number.isSafeInteger(request.maxBytes) &&
    request.maxBytes > 0 &&
    request.maxBytes <= dataSubjectRetentionBounds.exportMaxBytes
  );
}

const retentionBlockerCodeValues: readonly RetentionBlockerCode[] =
  Object.freeze([
    'participant-not-configured',
    'participant-unavailable',
    'subject-not-found',
    'legal-hold-active',
    'statutory-retention',
    'external-retention',
    'unsupported-operation',
    'conflict',
    'validation'
  ]);

function validRetentionBlockerCode(
  value: unknown
): value is RetentionBlockerCode {
  return retentionBlockerCodeValues.includes(value as RetentionBlockerCode);
}

function validRetentionBlockers(
  value: unknown
): value is readonly RetentionBlockerCode[] {
  return (
    Array.isArray(value) &&
    value.length <= dataSubjectRetentionBounds.blockerCodes &&
    value.every(validRetentionBlockerCode) &&
    new Set(value).size === value.length
  );
}

function validExpectedCanonicalVersion(
  value: unknown,
  canonicalVersion: number
): boolean {
  return (
    value === undefined ||
    (safeCanonicalVersion(value) && value === canonicalVersion)
  );
}

function validRectificationFields(
  value: unknown
): value is readonly DataSubjectRectificationField[] {
  return (
    Array.isArray(value) &&
    value.length <= dataSubjectRetentionBounds.rectificationFields &&
    value.every(
      (field) =>
        field &&
        typeof field === 'object' &&
        stableRectificationFieldCode(field.fieldCode) &&
        validExportJsonValueV2(field.value, 1)
    ) &&
    new Set(value.map((field) => field.fieldCode)).size === value.length
  );
}

function deeplyFrozenRectificationJsonValue(
  value: DataSubjectJsonValue,
  ancestors = new Set<object>()
): boolean {
  if (
    value === null ||
    typeof value === 'boolean' ||
    typeof value === 'number' ||
    typeof value === 'string'
  )
    return true;
  if (
    typeof value !== 'object' ||
    !Object.isFrozen(value) ||
    ancestors.has(value)
  ) {
    return false;
  }
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return value.every((item) =>
        deeplyFrozenRectificationJsonValue(item, ancestors)
      );
    }
    if (Object.getPrototypeOf(value) !== null) return false;
    return Object.values(value).every((item) => {
      return deeplyFrozenRectificationJsonValue(item, ancestors);
    });
  } finally {
    ancestors.delete(value);
  }
}

function sameRectificationJsonValue(
  left: DataSubjectJsonValue,
  right: DataSubjectJsonValue
): boolean {
  if (left === right) return true;
  if (left === null || right === null || typeof left !== typeof right)
    return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((item, index) =>
        sameRectificationJsonValue(item, right[index])
      )
    );
  }
  if (typeof left !== 'object' || typeof right !== 'object') return false;
  const leftEntries = Object.entries(left).sort(([a], [b]) =>
    compareStableStrings(a, b)
  );
  const rightEntries = Object.entries(right).sort(([a], [b]) =>
    compareStableStrings(a, b)
  );
  return (
    leftEntries.length === rightEntries.length &&
    leftEntries.every(([key, value], index) => {
      const [rightKey, rightValue] = rightEntries[index];
      return key === rightKey && sameRectificationJsonValue(value, rightValue);
    })
  );
}

function sameRectificationField(
  left: DataSubjectRectificationField,
  right: DataSubjectRectificationField
): boolean {
  return (
    left.fieldCode === right.fieldCode &&
    sameRectificationJsonValue(left.value, right.value)
  );
}

function sameIdentityResolution(
  left: DataSubjectIdentityResolution,
  right: DataSubjectIdentityResolution
): boolean {
  return (
    left.requestedSubjectId === right.requestedSubjectId &&
    left.canonicalSubjectId === right.canonicalSubjectId &&
    left.familyCommitment === right.familyCommitment &&
    left.canonicalState === right.canonicalState &&
    left.canonicalVersion === right.canonicalVersion &&
    left.correlationId === right.correlationId &&
    left.memberSubjectIds.length === right.memberSubjectIds.length &&
    left.memberSubjectIds.every(
      (id, index) => id === right.memberSubjectIds[index]
    )
  );
}

function sameRectificationFields(
  left: readonly DataSubjectRectificationField[],
  right: readonly DataSubjectRectificationField[]
): boolean {
  return (
    left.length === right.length &&
    left.every((field, index) => sameRectificationField(field, right[index]))
  );
}

function sameRectificationRequest(
  left: DataSubjectRetentionRectificationRequestV2,
  right: DataSubjectRetentionRectificationRequestV2
): boolean {
  return (
    left.subjectId === right.subjectId &&
    left.requestId === right.requestId &&
    left.correlationId === right.correlationId &&
    left.expectedCanonicalVersion === right.expectedCanonicalVersion &&
    sameRectificationFields(left.fields, right.fields)
  );
}

function sameParticipantRectificationRequest(
  left: DataSubjectRetentionParticipantRectificationRequestV2,
  right: DataSubjectRetentionParticipantRectificationRequestV2
): boolean {
  return (
    left.requestId === right.requestId &&
    left.expectedCanonicalVersion === right.expectedCanonicalVersion &&
    sameIdentityResolution(left.identityResolution, right.identityResolution) &&
    sameRectificationFields(left.fields, right.fields)
  );
}

function validFrozenRectificationDispatchPlan(
  plan: DataSubjectRetentionRectificationDispatchPlanV2
): boolean {
  if (
    !plan ||
    typeof plan !== 'object' ||
    !Object.isFrozen(plan) ||
    !Object.isFrozen(plan.identityResolution) ||
    !Object.isFrozen(plan.identityResolution.memberSubjectIds) ||
    !Object.isFrozen(plan.request) ||
    !Object.isFrozen(plan.request.fields) ||
    !Object.isFrozen(plan.groups)
  )
    return false;
  try {
    return (
      plan.request.fields.every(
        (field) =>
          Object.isFrozen(field) &&
          deeplyFrozenRectificationJsonValue(field.value)
      ) &&
      plan.groups.every(
        (group) =>
          Object.isFrozen(group) &&
          Object.isFrozen(group.request) &&
          Object.isFrozen(group.request.identityResolution) &&
          Object.isFrozen(group.request.identityResolution.memberSubjectIds) &&
          Object.isFrozen(group.request.fields) &&
          group.request.fields.every(
            (field) =>
              Object.isFrozen(field) &&
              deeplyFrozenRectificationJsonValue(field.value)
          )
      )
    );
  } catch {
    return false;
  }
}

function sameRectificationDispatchPlan(
  actual: DataSubjectRetentionRectificationDispatchPlanV2,
  expected: DataSubjectRetentionRectificationDispatchPlanV2
): boolean {
  if (
    !validFrozenRectificationDispatchPlan(actual) ||
    !sameIdentityResolution(
      actual.identityResolution,
      expected.identityResolution
    ) ||
    !sameRectificationRequest(actual.request, expected.request) ||
    actual.groups.length !== expected.groups.length
  )
    return false;
  return actual.groups.every((group, index) => {
    const expectedGroup = expected.groups[index];
    return (
      group.participantId === expectedGroup.participantId &&
      sameParticipantRectificationRequest(group.request, expectedGroup.request)
    );
  });
}

function validV2ActionRequest<
  TOperation extends DataSubjectRetentionActionOperation
>(
  operation: TOperation,
  request: DataSubjectRetentionActionRequestV2,
  identity: DataSubjectIdentityResolution
): boolean {
  if (
    !identity ||
    typeof identity !== 'object' ||
    !request ||
    typeof request !== 'object' ||
    !boundedNonblankId(request.subjectId) ||
    request.subjectId !== identity.requestedSubjectId ||
    !boundedNonblankCorrelation(request.correlationId) ||
    !boundedRequestId(request.requestId)
  )
    return false;
  if (operation === 'rectify') {
    const rectify = request as DataSubjectRetentionRectificationRequestV2;
    return (
      validExpectedCanonicalVersion(
        rectify.expectedCanonicalVersion,
        identity.canonicalVersion
      ) && validRectificationFields(rectify.fields)
    );
  }
  if (operation === 'anonymize') {
    const anonymize = request as DataSubjectRetentionAnonymizationRequestV2;
    return (
      validExpectedCanonicalVersion(
        anonymize.expectedCanonicalVersion,
        identity.canonicalVersion
      ) && typeof anonymize.retainEvidence === 'boolean'
    );
  }
  return true;
}

function validV2ParticipantExportResult(
  result: DataSubjectExportResultV2,
  identity: DataSubjectIdentityResolution,
  request: DataSubjectRetentionExportRequestV2
): boolean {
  return (
    Boolean(result && typeof result === 'object') &&
    boundedNonblankId(result.participantId) &&
    sameIdentityEvidence(
      result,
      identity,
      request.correlationId,
      request.requestId
    ) &&
    Array.isArray(result.records) &&
    result.records.length <= dataSubjectRetentionBounds.exportRecords &&
    typeof result.truncated === 'boolean' &&
    typeof result.completed === 'boolean' &&
    result.completed &&
    result.outcome === 'completed' &&
    !result.truncated &&
    Array.isArray(result.blockerCodes) &&
    validRetentionBlockers(result.blockerCodes) &&
    result.blockerCodes.length === 0 &&
    result.records.every(validExportRecordV2)
  );
}

function validV2ParticipantActionEvidence(
  evidence: DataSubjectActionEvidenceV2,
  identity: DataSubjectIdentityResolution,
  operation: DataSubjectRetentionActionOperation,
  correlationId: DataSubjectCorrelationId,
  requestId: DataSubjectRetentionRequestId
): boolean {
  return (
    Boolean(evidence && typeof evidence === 'object') &&
    boundedNonblankId(evidence.participantId) &&
    sameIdentityEvidence(evidence, identity, correlationId, requestId) &&
    evidence.operation === operation &&
    typeof evidence.completed === 'boolean' &&
    Array.isArray(evidence.blockerCodes) &&
    validRetentionBlockers(evidence.blockerCodes)
  );
}

function validV2Inspection(
  inspection: DataSubjectInspectionV2,
  identity: DataSubjectIdentityResolution,
  correlationId: DataSubjectCorrelationId
): boolean {
  return (
    Boolean(inspection && typeof inspection === 'object') &&
    boundedNonblankId(inspection.participantId) &&
    sameIdentityEvidence(inspection, identity, correlationId) &&
    typeof inspection.available === 'boolean' &&
    typeof inspection.subjectExists === 'boolean' &&
    typeof inspection.restricted === 'boolean' &&
    typeof inspection.legalHold === 'boolean' &&
    Array.isArray(inspection.blockerCodes) &&
    validRetentionBlockers(inspection.blockerCodes)
  );
}

function operationUnexecutedIds(
  expectedIds: readonly DataSubjectRecordId[],
  supplied: readonly DataSubjectRecordId[] | undefined,
  missingEvidence: readonly DataSubjectRecordId[]
): { readonly valid: boolean; readonly ids: readonly DataSubjectRecordId[] } {
  const listed = supplied === undefined ? missingEvidence : supplied;
  const normalized = boundedParticipantIdList(listed);
  if (!normalized.valid) return normalized;
  const expected = new Set(expectedIds);
  return {
    valid: normalized.ids.every((id) => expected.has(id)),
    ids: Object.freeze(
      [...new Set([...normalized.ids, ...missingEvidence])].sort()
    )
  };
}

function v2RetentionResultOutcome(
  hasNotFound: boolean,
  hasUnavailable: boolean,
  hasPending: boolean,
  invalid: boolean
): RetentionCompletionOutcome {
  if (hasNotFound) return 'not-found';
  if (hasUnavailable) return 'unavailable';
  if (hasPending) return 'pending';
  return invalid ? 'blocked' : 'completed';
}

function safeRetentionBlockers(
  blockers: readonly RetentionBlockerCode[] | undefined
): readonly RetentionBlockerCode[] {
  if (
    !Array.isArray(blockers) ||
    blockers.length > dataSubjectRetentionBounds.blockerCodes
  ) {
    return Object.freeze([]);
  }
  if (!validRetentionBlockers(blockers)) return Object.freeze(['validation']);
  return Object.freeze([...blockers]);
}

function safeRetentionOutcome(value: unknown): RetentionCompletionOutcome {
  return value === 'completed' ||
    value === 'pending' ||
    value === 'blocked' ||
    value === 'unavailable' ||
    value === 'not-found'
    ? value
    : 'blocked';
}

function boundedSerializedBytes(value: unknown): number {
  try {
    const serialized = JSON.stringify(value);
    return serialized === undefined
      ? Number.POSITIVE_INFINITY
      : new TextEncoder().encode(serialized).byteLength;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

function sanitizedExportResults(
  results: readonly DataSubjectExportResultV2[],
  request: DataSubjectRetentionExportRequestV2,
  identity: DataSubjectIdentityResolution | null,
  exposeRecords: boolean,
  requestId: DataSubjectRetentionRequestId
): readonly DataSubjectExportResultV2[] {
  return Object.freeze(
    results.map((result) =>
      Object.freeze({
        participantId: boundedNonblankId(result?.participantId)
          ? result.participantId
          : '',
        requestId,
        canonicalSubjectId: identity?.canonicalSubjectId ?? '',
        canonicalVersion: identity?.canonicalVersion ?? 0,
        familyCommitment: identity?.familyCommitment ?? '',
        correlationId: boundedNonblankCorrelation(request.correlationId)
          ? request.correlationId
          : '',
        records: Object.freeze(
          exposeRecords && Array.isArray(result?.records)
            ? [...result.records]
            : []
        ),
        truncated: exposeRecords && result?.truncated === true,
        completed: exposeRecords && result?.completed === true,
        outcome: safeRetentionOutcome(result?.outcome),
        blockerCodes: safeRetentionBlockers(result?.blockerCodes)
      })
    )
  );
}

function sanitizedInspectionResults(
  results: readonly DataSubjectInspectionV2[],
  identity: DataSubjectIdentityResolution | null,
  correlationId: DataSubjectCorrelationId
): readonly DataSubjectInspectionV2[] {
  return Object.freeze(
    results.map((result) =>
      Object.freeze({
        participantId: boundedNonblankId(result?.participantId)
          ? result.participantId
          : '',
        canonicalSubjectId: identity?.canonicalSubjectId ?? '',
        canonicalVersion: identity?.canonicalVersion ?? 0,
        familyCommitment: identity?.familyCommitment ?? '',
        correlationId: boundedNonblankCorrelation(correlationId)
          ? correlationId
          : '',
        available: result?.available === true,
        subjectExists: result?.subjectExists === true,
        ...(safeCanonicalVersion(result?.subjectVersion)
          ? { subjectVersion: result.subjectVersion }
          : {}),
        restricted: result?.restricted === true,
        legalHold: result?.legalHold === true,
        blockerCodes: safeRetentionBlockers(result?.blockerCodes)
      })
    )
  );
}

function sanitizedActionEvidence(
  evidence: readonly DataSubjectActionEvidenceV2[],
  identity: DataSubjectIdentityResolution | null,
  operation: DataSubjectRetentionMutationOperation,
  requestId: DataSubjectRetentionRequestId,
  correlationId: DataSubjectCorrelationId
): readonly DataSubjectActionEvidenceV2[] {
  return Object.freeze(
    evidence.map((item) =>
      Object.freeze({
        participantId: boundedNonblankId(item?.participantId)
          ? item.participantId
          : '',
        canonicalSubjectId: identity?.canonicalSubjectId ?? '',
        canonicalVersion: identity?.canonicalVersion ?? 0,
        familyCommitment: identity?.familyCommitment ?? '',
        correlationId: boundedNonblankCorrelation(correlationId)
          ? correlationId
          : '',
        requestId,
        operation,
        completed: item?.completed === true,
        outcome: safeRetentionOutcome(item?.outcome),
        ...(safeCanonicalVersion(item?.subjectVersion)
          ? { subjectVersion: item.subjectVersion }
          : {}),
        blockerCodes: safeRetentionBlockers(item?.blockerCodes)
      })
    )
  );
}

function validRectificationAppliedFieldCodes(
  value: unknown
): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.length <= dataSubjectRetentionBounds.rectificationFields &&
    value.every(stableRectificationFieldCode) &&
    new Set(value).size === value.length
  );
}

function exactRectificationParticipantIds(
  expected: readonly DataSubjectRecordId[],
  actual: unknown
): boolean {
  if (!Array.isArray(actual)) return false;
  const normalizedExpected = boundedParticipantIdList(expected);
  const normalizedActual = boundedParticipantIdList(actual);
  return (
    normalizedExpected.valid &&
    normalizedActual.valid &&
    normalizedExpected.ids.length === normalizedActual.ids.length &&
    normalizedExpected.ids.every(
      (id, index) => id === normalizedActual.ids[index]
    )
  );
}

function validRectificationCoverageForOwners(
  coverage: DataSubjectCoverageReport,
  ownerIds: readonly DataSubjectRecordId[]
): boolean {
  try {
    return (
      validCoverageForCompletion(coverage, 'rectify') &&
      exactRectificationParticipantIds(
        ownerIds,
        coverage.expectedParticipantIds
      )
    );
  } catch {
    return false;
  }
}

function sanitizedRectificationEvidence(
  evidence: readonly DataSubjectRectificationActionEvidenceV2[],
  identity: DataSubjectIdentityResolution | null,
  requestId: DataSubjectRetentionRequestId,
  correlationId: DataSubjectCorrelationId,
  allowedFieldCodes: ReadonlySet<string>
): readonly DataSubjectRectificationActionEvidenceV2[] {
  return Object.freeze(
    evidence.map((item) => {
      const appliedFieldCodes = Array.isArray(item?.appliedFieldCodes)
        ? [
            ...new Set(
              item.appliedFieldCodes.filter(
                (code) =>
                  stableRectificationFieldCode(code) &&
                  allowedFieldCodes.has(code)
              )
            )
          ].sort(compareStableStrings)
        : [];
      return Object.freeze({
        participantId: boundedNonblankId(item?.participantId)
          ? item.participantId
          : '',
        canonicalSubjectId: identity?.canonicalSubjectId ?? '',
        canonicalVersion: identity?.canonicalVersion ?? 0,
        familyCommitment: identity?.familyCommitment ?? '',
        correlationId: boundedNonblankCorrelation(correlationId)
          ? correlationId
          : '',
        requestId,
        operation: 'rectify' as const,
        completed: item?.completed === true,
        outcome: safeRetentionOutcome(item?.outcome),
        ...(safeCanonicalVersion(item?.subjectVersion)
          ? { subjectVersion: item.subjectVersion }
          : {}),
        blockerCodes: safeRetentionBlockers(item?.blockerCodes),
        appliedFieldCodes: Object.freeze(appliedFieldCodes)
      });
    })
  );
}

/**
 * Evaluate rectification against a trusted composition and a recomputed plan.
 * A caller-supplied plan is only accepted when it is frozen and exactly equal
 * to the plan derived from the complete identity and outer request.
 */
export function evaluateDataSubjectRectificationV2(
  composition: DataSubjectRetentionCompositionV2,
  identity: DataSubjectIdentityResolution,
  request: DataSubjectRetentionRectificationRequestV2,
  plan: DataSubjectRetentionRectificationDispatchPlanV2,
  coverage: DataSubjectCoverageReport,
  evidence: readonly DataSubjectRectificationActionEvidenceV2[],
  suppliedUnexecutedParticipantIds?: readonly DataSubjectRecordId[]
): DataSubjectRetentionRectificationResultV2 {
  const safeRequest =
    request && typeof request === 'object'
      ? request
      : ({
          subjectId: '',
          requestId: '',
          correlationId: '',
          fields: []
        } as unknown as DataSubjectRetentionRectificationRequestV2);
  const requestId = boundedRequestId(safeRequest.requestId)
    ? safeRequest.requestId
    : '';
  const correlationId = boundedNonblankCorrelation(safeRequest.correlationId)
    ? safeRequest.correlationId
    : '';
  const identityResolution = normalizeIdentityForResult(
    identity,
    correlationId
  );
  let recomputedPlan: DataSubjectRetentionRectificationDispatchPlanV2 | null;
  try {
    recomputedPlan = createDataSubjectRetentionRectificationDispatchPlanV2(
      composition,
      identity,
      safeRequest
    );
  } catch {
    recomputedPlan = null;
  }
  const planValid =
    recomputedPlan !== null &&
    Boolean(plan) &&
    sameRectificationDispatchPlan(plan, recomputedPlan);
  const ownerIds =
    recomputedPlan?.groups.map((group) => group.participantId) ?? [];
  const expectedFields = recomputedPlan?.request.fields ?? [];
  const expectedFieldOwners = new Map<string, DataSubjectRecordId>();
  for (const group of recomputedPlan?.groups ?? []) {
    for (const field of group.request.fields) {
      expectedFieldOwners.set(field.fieldCode, group.participantId);
    }
  }
  const expectedFieldCodes = new Set(expectedFieldOwners.keys());
  const evidenceAreArray = Array.isArray(evidence);
  const evidenceItems = evidenceAreArray ? evidence : [];
  const ids = evidenceItems.map((item) => item?.participantId ?? '');
  const resultShape = resultParticipantIds(ids, new Set(ownerIds));
  const missingEvidence = resultShape.missing;
  const unexecuted = operationUnexecutedIds(
    ownerIds,
    suppliedUnexecutedParticipantIds,
    missingEvidence
  );
  const identityValid =
    identityResolution !== null &&
    safeRequest.subjectId === identity?.requestedSubjectId;
  const requestValid =
    identityValid &&
    validV2ActionRequest('rectify', safeRequest, identity) &&
    Array.isArray(safeRequest.fields) &&
    safeRequest.fields.length > 0;
  const coverageValid = validRectificationCoverageForOwners(coverage, ownerIds);
  const invalidEvidence =
    !evidenceAreArray ||
    evidenceItems.some(
      (item) =>
        !identityResolution ||
        !validV2ParticipantActionEvidence(
          item,
          identityResolution,
          'rectify',
          correlationId,
          requestId
        ) ||
        !validRectificationAppliedFieldCodes(item?.appliedFieldCodes)
    );
  const appliedFieldOwner = new Map<string, DataSubjectRecordId>();
  let duplicateAppliedField = false;
  let wrongAppliedFieldOwner = false;
  for (const item of evidenceItems) {
    const appliedCodes = Array.isArray(item?.appliedFieldCodes)
      ? item.appliedFieldCodes
      : [];
    for (const fieldCode of appliedCodes) {
      if (appliedFieldOwner.has(fieldCode)) duplicateAppliedField = true;
      appliedFieldOwner.set(fieldCode, item?.participantId ?? '');
      if (expectedFieldOwners.get(fieldCode) !== item?.participantId) {
        wrongAppliedFieldOwner = true;
      }
    }
  }
  const missingAppliedField = expectedFields.some(
    (field) => !appliedFieldOwner.has(field.fieldCode)
  );
  const hasNotFound = evidenceItems.some(
    (item) => item?.outcome === 'not-found'
  );
  const hasUnavailable =
    evidenceItems.some((item) => item?.outcome === 'unavailable') ||
    missingEvidence.length > 0 ||
    unexecuted.ids.length > 0;
  const hasPending = evidenceItems.some((item) => item?.outcome === 'pending');
  const hasFailure = evidenceItems.some(
    (item) =>
      !item?.completed ||
      item?.outcome !== 'completed' ||
      !validRetentionBlockers(item?.blockerCodes) ||
      item.blockerCodes.length > 0
  );
  const invalidFieldCoverage =
    !planValid ||
    missingAppliedField ||
    duplicateAppliedField ||
    wrongAppliedFieldOwner ||
    [...appliedFieldOwner.keys()].some(
      (fieldCode) => !expectedFieldCodes.has(fieldCode)
    );
  const outcome = v2RetentionResultOutcome(
    hasNotFound,
    hasUnavailable,
    hasPending,
    !identityValid ||
      !requestValid ||
      !coverageValid ||
      !planValid ||
      resultShape.unexpected ||
      resultShape.duplicate ||
      invalidEvidence ||
      hasFailure ||
      invalidFieldCoverage ||
      !unexecuted.valid
  );
  return Object.freeze({
    identityResolution,
    operation: 'rectify' as const,
    requestId,
    completed: outcome === 'completed',
    outcome,
    coverage,
    evidence: sanitizedRectificationEvidence(
      evidenceItems,
      identityResolution,
      requestId,
      correlationId,
      expectedFieldCodes
    ),
    dispatchPlan: planValid ? recomputedPlan : null,
    unexecutedParticipantIds: unexecuted.ids,
    correlationId: boundedNonblankCorrelation(correlationId)
      ? correlationId
      : ''
  });
}

export function evaluateDataSubjectInspectionV2(
  identity: DataSubjectIdentityResolution,
  request: DataSubjectReference,
  operation: DataSubjectRetentionOperation,
  coverage: DataSubjectCoverageReport,
  participantResults: readonly DataSubjectInspectionV2[]
): DataSubjectRetentionInspectionResultV2 {
  const identityResolution = normalizeIdentityForResult(
    identity,
    request?.correlationId
  );
  const expectedIds = new Set(coverage.expectedParticipantIds);
  const resultsAreArray = Array.isArray(participantResults);
  const results = resultsAreArray ? participantResults : [];
  const ids = results.map((result) => result?.participantId ?? '');
  const identityValid =
    identityResolution !== null &&
    request?.subjectId === identity.requestedSubjectId;
  const coverageValid = validCoverageForCompletion(coverage, operation);
  const resultShape = resultParticipantIds(ids, expectedIds);
  const missing = resultShape.missing;
  const invalidResults =
    !resultsAreArray ||
    results.some(
      (result) =>
        !identityResolution ||
        !validV2Inspection(
          result,
          identityResolution,
          request?.correlationId ?? ''
        )
    );
  const hasNotFound = results.some((result) => !result?.subjectExists);
  const hasUnavailable =
    results.some((result) => !result?.available) || missing.length > 0;
  const hasBlocker = results.some(
    (result) =>
      !validRetentionBlockers(result?.blockerCodes) ||
      result.blockerCodes.length > 0
  );
  const outcome = v2RetentionResultOutcome(
    hasNotFound,
    hasUnavailable,
    false,
    !identityValid ||
      !coverageValid ||
      resultShape.unexpected ||
      resultShape.duplicate ||
      invalidResults ||
      hasBlocker
  );
  return Object.freeze({
    identityResolution,
    operation,
    completed: outcome === 'completed',
    outcome,
    coverage,
    participantResults: sanitizedInspectionResults(
      results,
      identityResolution,
      request?.correlationId ?? ''
    ),
    unexecutedParticipantIds: Object.freeze([...missing]),
    correlationId: boundedNonblankCorrelation(request?.correlationId)
      ? request.correlationId
      : ''
  });
}

function evaluateDataSubjectExportV2Internal(
  identity: DataSubjectIdentityResolution,
  coverage: DataSubjectCoverageReport,
  participantResults: readonly DataSubjectExportResultV2[],
  request: DataSubjectRetentionExportRequestV2,
  suppliedUnexecutedParticipantIds?: readonly DataSubjectRecordId[]
): DataSubjectRetentionExportResultV2 {
  const safeRequest =
    request && typeof request === 'object'
      ? request
      : ({
          subjectId: '',
          requestId: '',
          correlationId: '',
          maxRecords: 0,
          maxBytes: 0
        } as DataSubjectRetentionExportRequestV2);
  const identityResolution = normalizeIdentityForResult(
    identity,
    safeRequest.correlationId
  );
  const resultsAreArray = Array.isArray(participantResults);
  const results = resultsAreArray ? participantResults : [];
  const expectedIds = new Set(coverage.expectedParticipantIds);
  const ids = results.map((result) => result?.participantId ?? '');
  const resultShape = resultParticipantIds(ids, expectedIds);
  const missing = resultShape.missing;
  const unexecuted = operationUnexecutedIds(
    coverage.expectedParticipantIds,
    suppliedUnexecutedParticipantIds,
    missing
  );
  const identityValid =
    identityResolution !== null &&
    safeRequest.subjectId === identity.requestedSubjectId;
  const coverageValid = validCoverageForCompletion(coverage, 'export');
  const requestValid = validV2RequestBounds(safeRequest);
  const invalidResults =
    !resultsAreArray ||
    results.some(
      (result) =>
        !identityResolution ||
        !validV2ParticipantExportResult(result, identityResolution, safeRequest)
    );
  const hasNotFound = results.some((result) => result?.outcome === 'not-found');
  const hasUnavailable =
    results.some((result) => result?.outcome === 'unavailable') ||
    missing.length > 0;
  const hasPending = results.some(
    (result) => result?.outcome === 'pending' || result?.truncated
  );
  const recordCount = results.reduce(
    (total, result) =>
      total + (Array.isArray(result?.records) ? result.records.length : 0),
    0
  );
  const serializedBytes = boundedSerializedBytes(
    results.map((result) =>
      Array.isArray(result?.records) ? result.records : []
    )
  );
  const exceedsBounds =
    recordCount > (safeRequest.maxRecords ?? 0) ||
    recordCount > dataSubjectRetentionBounds.exportRecords ||
    serializedBytes > (safeRequest.maxBytes ?? 0) ||
    serializedBytes > dataSubjectRetentionBounds.exportMaxBytes;
  const hasBlocker = results.some(
    (result) =>
      !validRetentionBlockers(result?.blockerCodes) ||
      result.blockerCodes.length > 0
  );
  const outcome = v2RetentionResultOutcome(
    hasNotFound,
    hasUnavailable,
    hasPending,
    !identityValid ||
      !coverageValid ||
      !requestValid ||
      resultShape.unexpected ||
      resultShape.duplicate ||
      invalidResults ||
      hasBlocker ||
      exceedsBounds ||
      !unexecuted.valid ||
      unexecuted.ids.length > 0
  );
  const exposeRecords = outcome === 'completed';
  return Object.freeze({
    identityResolution,
    requestId: boundedRequestId(safeRequest.requestId)
      ? safeRequest.requestId
      : '',
    completed: outcome === 'completed',
    outcome,
    coverage,
    participantResults: sanitizedExportResults(
      results,
      safeRequest,
      identityResolution,
      exposeRecords,
      boundedRequestId(safeRequest.requestId) ? safeRequest.requestId : ''
    ),
    unexecutedParticipantIds: unexecuted.ids,
    correlationId: boundedNonblankCorrelation(safeRequest.correlationId)
      ? safeRequest.correlationId
      : ''
  });
}

export function evaluateDataSubjectExportV2(
  identity: DataSubjectIdentityResolution,
  coverage: DataSubjectCoverageReport,
  participantResults: readonly DataSubjectExportResultV2[],
  request: DataSubjectRetentionExportRequestV2,
  unexecutedParticipantIds?: readonly DataSubjectRecordId[]
): DataSubjectRetentionExportResultV2 {
  return evaluateDataSubjectExportV2Internal(
    identity,
    coverage,
    participantResults,
    request,
    unexecutedParticipantIds
  );
}

function evaluateDataSubjectOperationV2Internal<
  TOperation extends DataSubjectRetentionMutationOperation
>(
  identity: DataSubjectIdentityResolution,
  operation: TOperation,
  coverage: DataSubjectCoverageReport,
  evidence: readonly DataSubjectActionEvidenceV2[],
  request: DataSubjectRetentionMutationRequestV2[TOperation],
  suppliedUnexecutedParticipantIds?: readonly DataSubjectRecordId[]
): DataSubjectRetentionOperationResultV2 {
  const requestId = boundedRequestId(request?.requestId)
    ? request.requestId
    : '';
  const correlationId = boundedNonblankCorrelation(request?.correlationId)
    ? request.correlationId
    : '';
  const identityResolution = normalizeIdentityForResult(
    identity,
    correlationId
  );
  const evidenceAreArray = Array.isArray(evidence);
  const evidenceItems = evidenceAreArray ? evidence : [];
  const expectedIds = new Set(coverage.expectedParticipantIds);
  const ids = evidenceItems.map((item) => item?.participantId ?? '');
  const resultShape = resultParticipantIds(ids, expectedIds);
  const missing = resultShape.missing;
  const unexecuted = operationUnexecutedIds(
    coverage.expectedParticipantIds,
    suppliedUnexecutedParticipantIds,
    missing
  );
  const identityValid = identityResolution !== null;
  const coverageValid = validCoverageForCompletion(coverage, operation);
  const requestValid = validV2ActionRequest(operation, request, identity);
  const invalidEvidence =
    !evidenceAreArray ||
    evidenceItems.some(
      (item) =>
        !identityResolution ||
        !validV2ParticipantActionEvidence(
          item,
          identityResolution,
          operation,
          correlationId,
          requestId
        )
    );
  const hasNotFound = evidenceItems.some(
    (item) => item?.outcome === 'not-found'
  );
  const hasUnavailable =
    evidenceItems.some((item) => item?.outcome === 'unavailable') ||
    missing.length > 0;
  const hasPending = evidenceItems.some((item) => item?.outcome === 'pending');
  const hasFailure = evidenceItems.some(
    (item) =>
      !item?.completed ||
      item?.outcome !== 'completed' ||
      !validRetentionBlockers(item?.blockerCodes) ||
      item.blockerCodes.length > 0
  );
  const outcome = v2RetentionResultOutcome(
    hasNotFound,
    hasUnavailable,
    hasPending,
    !identityValid ||
      !coverageValid ||
      !requestValid ||
      resultShape.unexpected ||
      resultShape.duplicate ||
      invalidEvidence ||
      hasFailure ||
      !unexecuted.valid ||
      unexecuted.ids.length > 0
  );
  return Object.freeze({
    identityResolution,
    operation,
    requestId,
    completed: outcome === 'completed',
    outcome,
    coverage,
    evidence: sanitizedActionEvidence(
      evidenceItems,
      identityResolution,
      operation,
      requestId,
      correlationId
    ),
    unexecutedParticipantIds: unexecuted.ids,
    correlationId: boundedNonblankCorrelation(correlationId)
      ? correlationId
      : ''
  });
}

export function evaluateDataSubjectOperationV2<
  TOperation extends DataSubjectRetentionMutationOperation
>(
  operation: TOperation,
  identity: DataSubjectIdentityResolution,
  coverage: DataSubjectCoverageReport,
  evidence: readonly DataSubjectActionEvidenceV2[],
  request: DataSubjectRetentionMutationRequestV2[TOperation],
  unexecutedParticipantIds?: readonly DataSubjectRecordId[]
): DataSubjectRetentionOperationResultV2 {
  return evaluateDataSubjectOperationV2Internal(
    identity,
    operation,
    coverage,
    evidence,
    request,
    unexecutedParticipantIds
  );
}

export const dataSubjectIdentityCapability =
  defineCapability<DataSubjectIdentityResolver>({
    id: 'privacy.data-subject-identity',
    version: 1,
    description:
      'Resolve complete, bounded data-subject identity families with fail-closed topology errors.'
  });

export const dataSubjectRetentionCapability =
  defineCapability<DataSubjectRetentionCoordinatorV2>({
    id: 'privacy.data-subject-retention',
    version: 2,
    description:
      'Coordinate contextual, fail-closed data-subject export, restriction, rectification, and anonymization.'
  });

/** Participants are explicitly composed; this collection registers each one. */
export const dataSubjectRetentionParticipantCollection =
  defineCapabilityCollection<DataSubjectRetentionParticipantRegistrationV2>({
    id: 'privacy.data-subject-retention-participant',
    version: 2,
    description: 'Register a data-subject retention participant.'
  });

export type DataSubjectIdentityCapability =
  CapabilityContract<DataSubjectIdentityResolver>;
export type DataSubjectRetentionCapability =
  CapabilityContract<DataSubjectRetentionCoordinatorV2>;
