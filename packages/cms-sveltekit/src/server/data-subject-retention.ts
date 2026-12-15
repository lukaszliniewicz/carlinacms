import {
  createDataSubjectRetentionRectificationDispatchPlanV2,
  evaluateDataSubjectCoverage,
  evaluateDataSubjectExportV2,
  evaluateDataSubjectInspectionV2,
  evaluateDataSubjectOperationV2,
  evaluateDataSubjectRectificationV2,
  freezeDataSubjectIdentityResolution,
  freezeDataSubjectRetentionExecutionContext,
  freezeDataSubjectRetentionParticipantContext,
  isNormalizedDataSubjectRetentionCompositionV2,
  type DataSubjectActionEvidenceV2,
  type DataSubjectCoverageReport,
  type DataSubjectExportResultV2,
  type DataSubjectIdentityResolution,
  type DataSubjectIdentityResolver,
  type DataSubjectInspectionV2,
  type DataSubjectParticipantObservation,
  type DataSubjectReference,
  type DataSubjectRectificationActionEvidenceV2,
  type DataSubjectRetentionAnonymizationRequestV2,
  type DataSubjectRetentionCompositionV2,
  type DataSubjectRetentionCoordinatorV2,
  type DataSubjectRetentionExportRequestV2,
  type DataSubjectRetentionExportResultV2,
  type DataSubjectRetentionExecutionContext,
  type DataSubjectRetentionMutationOperation,
  type DataSubjectRetentionOperation,
  type DataSubjectRetentionOperationResultV2,
  type DataSubjectRetentionParticipantAnonymizationRequestV2,
  type DataSubjectRetentionParticipantRegistrationV2,
  type DataSubjectRetentionParticipantSnapshotV2,
  type DataSubjectRetentionRectificationRequestV2,
  type DataSubjectRetentionRectificationResultV2,
  type TrustedDataSubjectRetentionReviewTokenCarrierV2,
  type DataSubjectRetentionRequestId,
  type DataSubjectRetentionParticipantV2,
  type DataSubjectIdentityRequest,
  type DataSubjectRetentionParticipantContext,
  type DataSubjectRetentionParticipantExportRequestV2,
  type DataSubjectRetentionRectificationDispatchPlanV2,
  type DataSubjectRetentionActionOperation,
  type DataSubjectRetentionMutationRequestV2,
  type DataSubjectJsonValue,
  type RetentionBlockerCode,
  type TrustedDataSubjectRetentionAuditContextV2
} from '@carlinacms/core/private-domain-capabilities';
import { isTrustedDataSubjectRetentionAuditContextV2 } from './privacy-audit';
import { isTrustedDataSubjectRetentionReviewTokenCarrierV2 } from './privacy-review-token';

const retentionOperations: readonly DataSubjectRetentionOperation[] =
  Object.freeze([
    'export',
    'restrict',
    'rectify',
    'anonymize',
    'redact',
    'place-legal-hold',
    'release-legal-hold'
  ]);
const coverageBlockers: readonly RetentionBlockerCode[] = Object.freeze([
  'participant-not-configured',
  'participant-unavailable',
  'unsupported-operation',
  'validation'
]);

export interface CreateDataSubjectRetentionCoordinatorV2Options {
  readonly identityResolver: DataSubjectIdentityResolver;
  readonly composition: DataSubjectRetentionCompositionV2;
}

type RetentionSubject = DataSubjectReference;
type RetentionAudit = TrustedDataSubjectRetentionAuditContextV2;
type Registration = DataSubjectRetentionParticipantRegistrationV2;
type Snapshot = DataSubjectRetentionParticipantSnapshotV2;

interface InspectionRun {
  readonly identity: DataSubjectIdentityResolution;
  readonly results: readonly DataSubjectInspectionV2[];
  readonly observations: readonly DataSubjectParticipantObservation[];
  readonly coverage: DataSubjectCoverageReport;
}

interface ResolvedInspection {
  readonly identity: DataSubjectIdentityResolution | null;
  readonly run: InspectionRun | null;
}

function stableError(message: string): Error {
  return new Error(message);
}

function boundedId(value: unknown): value is string {
  return (
    typeof value === 'string' && value.trim().length > 0 && value.length <= 256
  );
}

function boundedCorrelation(value: unknown): value is string {
  return (
    typeof value === 'string' && value.trim().length > 0 && value.length <= 128
  );
}

function boundedRequestId(
  value: unknown
): value is DataSubjectRetentionRequestId {
  return (
    typeof value === 'string' && value.trim().length > 0 && value.length <= 128
  );
}

function validOperation(
  value: unknown
): value is DataSubjectRetentionOperation {
  return retentionOperations.includes(value as DataSubjectRetentionOperation);
}

function assertReference(
  value: unknown,
  name = 'subject'
): asserts value is RetentionSubject {
  if (
    !value ||
    typeof value !== 'object' ||
    !boundedId((value as RetentionSubject).subjectId) ||
    !boundedCorrelation((value as RetentionSubject).correlationId)
  ) {
    throw stableError(`Data-subject retention ${name} is invalid.`);
  }
}

function assertRequestIdentity(
  value: unknown,
  name = 'request'
): asserts value is {
  readonly subjectId: string;
  readonly correlationId: string;
  readonly requestId: DataSubjectRetentionRequestId;
} {
  if (
    !value ||
    typeof value !== 'object' ||
    !boundedId((value as RetentionSubject).subjectId) ||
    !boundedCorrelation((value as RetentionSubject).correlationId) ||
    !boundedRequestId((value as { readonly requestId?: unknown }).requestId)
  ) {
    throw stableError(`Data-subject retention ${name} is invalid.`);
  }
}

function assertAudit(audit: unknown): asserts audit is RetentionAudit {
  if (!isTrustedDataSubjectRetentionAuditContextV2(audit)) {
    throw stableError('Data-subject retention audit context is not trusted.');
  }
}

function assertAnonymizationRequest(
  request: unknown
): asserts request is DataSubjectRetentionAnonymizationRequestV2 {
  assertRequestIdentity(request, 'anonymization request');
  const candidate = request as DataSubjectRetentionAnonymizationRequestV2;
  if (
    typeof candidate.retainEvidence !== 'boolean' ||
    (candidate.expectedCanonicalVersion !== undefined &&
      (!Number.isSafeInteger(candidate.expectedCanonicalVersion) ||
        candidate.expectedCanonicalVersion <= 0))
  ) {
    throw stableError(
      'Data-subject retention anonymization request is invalid.'
    );
  }
}

function assertExportRequest(
  request: unknown
): asserts request is DataSubjectRetentionExportRequestV2 {
  assertRequestIdentity(request, 'export request');
  const candidate = request as DataSubjectRetentionExportRequestV2;
  if (
    !Number.isSafeInteger(candidate.maxRecords) ||
    candidate.maxRecords <= 0 ||
    candidate.maxRecords > 5_000 ||
    !Number.isSafeInteger(candidate.maxBytes) ||
    candidate.maxBytes <= 0 ||
    candidate.maxBytes > 10_000_000
  ) {
    throw stableError('Data-subject retention export request is invalid.');
  }
}

function assertMutationRequest(
  request: unknown,
  name: string
): asserts request is {
  readonly subjectId: string;
  readonly correlationId: string;
  readonly requestId: DataSubjectRetentionRequestId;
} {
  assertRequestIdentity(request, `${name} request`);
}

function assertRectificationRequest(
  request: unknown
): asserts request is DataSubjectRetentionRectificationRequestV2 {
  assertRequestIdentity(request, 'rectification request');
  const fields = (request as DataSubjectRetentionRectificationRequestV2).fields;
  if (!Array.isArray(fields) || fields.length === 0 || fields.length > 128) {
    throw stableError(
      'Data-subject retention rectification request is invalid.'
    );
  }
}

function referenceOf(value: RetentionSubject): RetentionSubject {
  return Object.freeze({
    subjectId: value.subjectId,
    correlationId: value.correlationId
  });
}

function expectedIds(
  composition: DataSubjectRetentionCompositionV2
): readonly string[] {
  return Object.freeze(
    composition.registrations.map(
      ({ participant }) => participant.descriptor.participantId
    )
  );
}

function snapshotFor(
  composition: DataSubjectRetentionCompositionV2,
  participantId: string
): Snapshot {
  const snapshot = composition.participantSnapshots.find(
    (candidate) => candidate.participantId === participantId
  );
  if (!snapshot)
    throw stableError('Data-subject retention composition is inconsistent.');
  return snapshot;
}

function registrationFor(
  composition: DataSubjectRetentionCompositionV2,
  participantId: string
): Registration {
  const registration = composition.registrations.find(
    (candidate) =>
      candidate.participant.descriptor.participantId === participantId
  );
  if (!registration)
    throw stableError('Data-subject retention composition is inconsistent.');
  return registration;
}

function participantId(participant: DataSubjectRetentionParticipantV2): string {
  return participant.descriptor.participantId;
}

function isIdentityEvidence(
  value: unknown,
  identity: DataSubjectIdentityResolution
): value is {
  readonly canonicalSubjectId: string;
  readonly canonicalVersion: number;
  readonly familyCommitment: string;
  readonly correlationId: string;
} {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    candidate.canonicalSubjectId === identity.canonicalSubjectId &&
    candidate.canonicalVersion === identity.canonicalVersion &&
    candidate.familyCommitment === identity.familyCommitment &&
    candidate.correlationId === identity.correlationId
  );
}

function validBlockers(
  value: unknown
): value is readonly RetentionBlockerCode[] {
  return (
    Array.isArray(value) &&
    value.length <= 16 &&
    value.every(
      (item) =>
        coverageBlockers.includes(item as RetentionBlockerCode) ||
        [
          'subject-not-found',
          'legal-hold-active',
          'statutory-retention',
          'external-retention',
          'conflict',
          'validation'
        ].includes(item as string)
    ) &&
    new Set(value).size === value.length
  );
}

function boundedInspection(
  value: unknown,
  identity: DataSubjectIdentityResolution,
  expectedParticipantId: string
): value is DataSubjectInspectionV2 {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as DataSubjectInspectionV2;
  return (
    candidate.participantId === expectedParticipantId &&
    isIdentityEvidence(candidate, identity) &&
    typeof candidate.available === 'boolean' &&
    typeof candidate.subjectExists === 'boolean' &&
    typeof candidate.restricted === 'boolean' &&
    typeof candidate.legalHold === 'boolean' &&
    validBlockers(candidate.blockerCodes) &&
    (candidate.subjectVersion === undefined ||
      (Number.isSafeInteger(candidate.subjectVersion) &&
        candidate.subjectVersion > 0))
  );
}

function unavailableInspection(
  identity: DataSubjectIdentityResolution,
  participantId: string
): DataSubjectInspectionV2 {
  return Object.freeze({
    participantId,
    canonicalSubjectId: identity.canonicalSubjectId,
    canonicalVersion: identity.canonicalVersion,
    familyCommitment: identity.familyCommitment,
    correlationId: identity.correlationId,
    available: false,
    subjectExists: true,
    restricted: false,
    legalHold: false,
    blockerCodes: Object.freeze(['participant-unavailable' as const])
  });
}

function observationFor(
  snapshot: Snapshot,
  inspection: DataSubjectInspectionV2
): DataSubjectParticipantObservation {
  const blockerCodes = inspection.available
    ? inspection.blockerCodes.filter(
        (
          code
        ): code is Extract<
          RetentionBlockerCode,
          | 'participant-not-configured'
          | 'participant-unavailable'
          | 'unsupported-operation'
          | 'validation'
        > =>
          coverageBlockers.includes(
            code as Extract<
              RetentionBlockerCode,
              | 'participant-not-configured'
              | 'participant-unavailable'
              | 'unsupported-operation'
              | 'validation'
            >
          )
      )
    : ['participant-unavailable' as const];
  return Object.freeze({
    participantId: snapshot.participantId,
    configured: true,
    available: inspection.available,
    coveredDataClasses: Object.freeze([...snapshot.dataClasses]),
    supportedOperations: Object.freeze([...snapshot.operations]),
    blockerCodes: Object.freeze([...blockerCodes])
  });
}

function unavailableObservation(
  snapshot: Snapshot
): DataSubjectParticipantObservation {
  return Object.freeze({
    participantId: snapshot.participantId,
    configured: true,
    available: false,
    coveredDataClasses: Object.freeze([...snapshot.dataClasses]),
    supportedOperations: Object.freeze([...snapshot.operations]),
    blockerCodes: Object.freeze(['participant-unavailable' as const])
  });
}

function coverageFor(
  participantIds: readonly string[],
  observations: readonly DataSubjectParticipantObservation[],
  operation: DataSubjectRetentionOperation
): DataSubjectCoverageReport {
  return evaluateDataSubjectCoverage(participantIds, observations, operation);
}

function sameIdentity(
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

function actionCompleted(
  evidence: DataSubjectActionEvidenceV2,
  identity: DataSubjectIdentityResolution,
  operation: DataSubjectRetentionActionOperation,
  expectedParticipantId: string,
  requestId: string
): boolean {
  if (
    !evidence ||
    typeof evidence !== 'object' ||
    !Array.isArray(evidence.blockerCodes) ||
    Object.prototype.hasOwnProperty.call(evidence, 'subjectId') ||
    (evidence.subjectVersion !== undefined &&
      (!Number.isSafeInteger(evidence.subjectVersion) ||
        evidence.subjectVersion <= 0))
  )
    return false;
  return (
    evidence.participantId === expectedParticipantId &&
    evidence.operation === operation &&
    evidence.requestId === requestId &&
    evidence.completed &&
    evidence.outcome === 'completed' &&
    evidence.blockerCodes.length === 0 &&
    isIdentityEvidence(evidence, identity)
  );
}

function unavailableAction(
  identity: DataSubjectIdentityResolution,
  participantId: string,
  operation: DataSubjectRetentionActionOperation,
  requestId: string
): DataSubjectActionEvidenceV2 {
  return Object.freeze({
    participantId,
    requestId,
    operation,
    canonicalSubjectId: identity.canonicalSubjectId,
    canonicalVersion: identity.canonicalVersion,
    familyCommitment: identity.familyCommitment,
    correlationId: identity.correlationId,
    completed: false,
    outcome: 'unavailable' as const,
    blockerCodes: Object.freeze(['participant-unavailable' as const])
  });
}

function unavailableExport(
  identity: DataSubjectIdentityResolution,
  participantId: string,
  requestId: string
): DataSubjectExportResultV2 {
  return Object.freeze({
    participantId,
    requestId,
    canonicalSubjectId: identity.canonicalSubjectId,
    canonicalVersion: identity.canonicalVersion,
    familyCommitment: identity.familyCommitment,
    correlationId: identity.correlationId,
    records: Object.freeze([]),
    truncated: false,
    completed: false,
    outcome: 'unavailable' as const,
    blockerCodes: Object.freeze(['participant-unavailable' as const])
  });
}

function unavailableRectification(
  identity: DataSubjectIdentityResolution,
  participantId: string,
  requestId: string,
  fields: readonly string[] = []
): DataSubjectRectificationActionEvidenceV2 {
  return Object.freeze({
    participantId,
    requestId,
    operation: 'rectify' as const,
    canonicalSubjectId: identity.canonicalSubjectId,
    canonicalVersion: identity.canonicalVersion,
    familyCommitment: identity.familyCommitment,
    correlationId: identity.correlationId,
    completed: false,
    outcome: 'unavailable' as const,
    blockerCodes: Object.freeze(['participant-unavailable' as const]),
    appliedFieldCodes: Object.freeze([...fields])
  });
}

function noIdentityCoverage(
  composition: DataSubjectRetentionCompositionV2,
  operation: DataSubjectRetentionOperation,
  participantIds = expectedIds(composition)
): DataSubjectCoverageReport {
  return coverageFor(
    participantIds,
    participantIds.map((id) =>
      unavailableObservation(snapshotFor(composition, id))
    ),
    operation
  );
}

function noIdentityOperation(
  composition: DataSubjectRetentionCompositionV2,
  request: DataSubjectRetentionMutationRequestV2[DataSubjectRetentionMutationOperation],
  operation: DataSubjectRetentionMutationOperation,
  participantIds = expectedIds(composition)
): DataSubjectRetentionOperationResultV2 {
  const coverage = noIdentityCoverage(composition, operation, participantIds);
  return evaluateDataSubjectOperationV2(
    operation,
    null as unknown as DataSubjectIdentityResolution,
    coverage,
    [],
    request,
    participantIds
  );
}

function noIdentityExport(
  composition: DataSubjectRetentionCompositionV2,
  request: DataSubjectRetentionExportRequestV2
): DataSubjectRetentionExportResultV2 {
  const coverage = noIdentityCoverage(composition, 'export');
  return evaluateDataSubjectExportV2(
    null as unknown as DataSubjectIdentityResolution,
    coverage,
    [],
    request,
    expectedIds(composition)
  );
}

function noIdentityInspection(
  composition: DataSubjectRetentionCompositionV2,
  subject: RetentionSubject,
  operation: DataSubjectRetentionOperation
): ReturnType<typeof evaluateDataSubjectInspectionV2> {
  const participantIds = expectedIds(composition);
  const coverage = noIdentityCoverage(composition, operation);
  return Object.freeze({
    identityResolution: null,
    operation,
    completed: false,
    outcome: 'unavailable' as const,
    coverage,
    participantResults: Object.freeze([]),
    unexecutedParticipantIds: Object.freeze([...participantIds]),
    correlationId: subject.correlationId
  });
}

function noIdentityRectification(
  composition: DataSubjectRetentionCompositionV2,
  request: DataSubjectRetentionRectificationRequestV2,
  coverage = noIdentityCoverage(
    composition,
    'rectify',
    composition.rectificationFieldCodes.map(
      (code) => composition.rectificationFieldOwners[code]
    )
  )
): DataSubjectRetentionRectificationResultV2 {
  const ownerIds = [...new Set(coverage.expectedParticipantIds)].sort();
  return Object.freeze({
    identityResolution: null,
    operation: 'rectify' as const,
    requestId: request.requestId,
    completed: false,
    outcome: 'unavailable' as const,
    coverage,
    evidence: Object.freeze([]),
    dispatchPlan: null,
    unexecutedParticipantIds: Object.freeze(ownerIds),
    correlationId: request.correlationId
  });
}

function safeRectificationFailure(
  request: DataSubjectRetentionRectificationRequestV2,
  coverage: DataSubjectCoverageReport,
  unexecuted: readonly string[]
): DataSubjectRetentionRectificationResultV2 {
  return Object.freeze({
    identityResolution: null,
    operation: 'rectify' as const,
    requestId: request.requestId,
    completed: false,
    outcome: 'blocked' as const,
    coverage,
    evidence: Object.freeze([]),
    dispatchPlan: null,
    unexecutedParticipantIds: Object.freeze([...unexecuted].sort()),
    correlationId: request.correlationId
  });
}

function operationRequestContext(
  identity: DataSubjectIdentityResolution,
  requestId: string
): DataSubjectRetentionExecutionContext {
  return freezeDataSubjectRetentionExecutionContext(
    {
      identityResolution: identity,
      requestId
    },
    identity.correlationId
  );
}

function actionRequestContext(
  context: DataSubjectRetentionExecutionContext,
  operation: DataSubjectRetentionActionOperation,
  request: DataSubjectRetentionMutationRequestV2[DataSubjectRetentionMutationOperation]
):
  | DataSubjectRetentionExecutionContext
  | DataSubjectRetentionParticipantAnonymizationRequestV2 {
  if (operation === 'anonymize') {
    const candidate = request as DataSubjectRetentionAnonymizationRequestV2;
    return Object.freeze({
      ...context,
      ...(candidate.expectedCanonicalVersion === undefined
        ? {}
        : { expectedCanonicalVersion: candidate.expectedCanonicalVersion }),
      retainEvidence: candidate.retainEvidence
    });
  }
  return context;
}

function validRectificationJson(
  value: unknown,
  depth = 1,
  ancestors = new Set<object>()
): value is DataSubjectJsonValue {
  if (depth > 8) return false;
  if (value === null || typeof value === 'boolean') return true;
  if (typeof value === 'string') return value.length <= 4_096;
  if (typeof value === 'number') return Number.isFinite(value);
  if (!value || typeof value !== 'object' || ancestors.has(value)) return false;
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      if (value.length > 256) return false;
      for (let index = 0; index < value.length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(
          value,
          String(index)
        );
        if (
          !descriptor ||
          !('value' in descriptor) ||
          !validRectificationJson(descriptor.value, depth + 1, ancestors)
        )
          return false;
      }
      return true;
    }
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return false;
    const descriptors = Object.getOwnPropertyDescriptors(value);
    const keys = Reflect.ownKeys(descriptors);
    if (keys.some((key) => typeof key !== 'string') || keys.length > 128)
      return false;
    return keys
      .filter((key): key is string => typeof key === 'string')
      .every((key) => {
        if (key.length === 0 || key.length > 128) return false;
        const descriptor = descriptors[key];
        return Boolean(
          descriptor &&
          'value' in descriptor &&
          validRectificationJson(descriptor.value, depth + 1, ancestors)
        );
      });
  } catch {
    return false;
  } finally {
    ancestors.delete(value);
  }
}

function validRectificationFields(value: unknown): boolean {
  if (!Array.isArray(value) || value.length === 0 || value.length > 128)
    return false;
  try {
    const fields = value.map((field) => {
      if (!field || typeof field !== 'object' || Array.isArray(field))
        return null;
      const prototype = Object.getPrototypeOf(field);
      if (prototype !== Object.prototype && prototype !== null) return null;
      const descriptors = Object.getOwnPropertyDescriptors(field);
      const code = descriptors.fieldCode;
      const fieldValue = descriptors.value;
      if (
        !code ||
        !('value' in code) ||
        !fieldValue ||
        !('value' in fieldValue)
      )
        return null;
      return { code: code.value, value: fieldValue.value };
    });
    if (fields.some((field) => field === null)) return false;
    const codes = fields.map((field) => field!.code);
    return (
      codes.every(
        (code) =>
          typeof code === 'string' &&
          code.length > 0 &&
          code.length <= 128 &&
          /^[a-z][a-z0-9]*(?:[-_.][a-z0-9]+)*$/u.test(code)
      ) &&
      new Set(codes).size === codes.length &&
      fields.every((field) => validRectificationJson(field!.value))
    );
  } catch {
    return false;
  }
}

function inspectComplete(
  run: InspectionRun,
  operation: DataSubjectRetentionOperation,
  coverage = run.coverage
): boolean {
  const expected = new Set(coverage.expectedParticipantIds);
  const result = evaluateDataSubjectInspectionV2(
    run.identity,
    {
      subjectId: run.identity.requestedSubjectId,
      correlationId: run.identity.correlationId
    },
    operation,
    coverage,
    run.results.filter((candidate) => expected.has(candidate.participantId))
  );
  return result.completed && result.outcome === 'completed';
}

function rectificationOwnerIds(
  composition: DataSubjectRetentionCompositionV2
): readonly string[] {
  return Object.freeze(
    [
      ...new Set(
        composition.rectificationFieldCodes.map(
          (fieldCode) => composition.rectificationFieldOwners[fieldCode]
        )
      )
    ].sort()
  );
}

/**
 * Construct the installation-owned, server-only V2 retention coordinator.
 * Composition normalization remains the trust boundary; this factory never
 * discovers or merges participants implicitly.
 */
export function createDataSubjectRetentionCoordinatorV2(
  options: CreateDataSubjectRetentionCoordinatorV2Options
): DataSubjectRetentionCoordinatorV2 {
  if (
    !options ||
    typeof options !== 'object' ||
    !options.identityResolver ||
    typeof options.identityResolver.resolveIdentityFamily !== 'function' ||
    !isNormalizedDataSubjectRetentionCompositionV2(options.composition)
  ) {
    throw stableError(
      'Data-subject retention coordinator construction is invalid.'
    );
  }

  const resolver = options.identityResolver;
  const composition = options.composition;
  const registrations = composition.registrations;
  const participantIds = expectedIds(composition);

  async function resolve(
    subject: RetentionSubject
  ): Promise<DataSubjectIdentityResolution | null> {
    try {
      const request: DataSubjectIdentityRequest = Object.freeze({
        subjectId: subject.subjectId,
        correlationId: subject.correlationId
      });
      const result = await resolver.resolveIdentityFamily(request);
      if (!result || !result.ok) return null;
      return freezeDataSubjectIdentityResolution(
        result.value,
        subject.correlationId
      );
    } catch {
      return null;
    }
  }

  async function inspectIdentity(
    identity: DataSubjectIdentityResolution,
    operation: DataSubjectRetentionOperation,
    selectedRegistrations: readonly Registration[] = registrations
  ): Promise<InspectionRun> {
    const selectedParticipantIds = Object.freeze(
      selectedRegistrations.map(({ participant }) => participantId(participant))
    );
    const results: DataSubjectInspectionV2[] = [];
    const observations: DataSubjectParticipantObservation[] = [];
    const context: DataSubjectRetentionParticipantContext =
      freezeDataSubjectRetentionParticipantContext(
        { identityResolution: identity },
        identity.correlationId
      );
    for (const registration of selectedRegistrations) {
      const id = participantId(registration.participant);
      const snapshot = snapshotFor(composition, id);
      let result: DataSubjectInspectionV2;
      try {
        const candidate = await registration.participant.inspect(context);
        result = boundedInspection(candidate, identity, id)
          ? Object.freeze({
              ...candidate,
              blockerCodes: Object.freeze([...candidate.blockerCodes])
            })
          : unavailableInspection(identity, id);
      } catch {
        result = unavailableInspection(identity, id);
      }
      results.push(result);
      observations.push(observationFor(snapshot, result));
    }
    return Object.freeze({
      identity,
      results: Object.freeze(results),
      observations: Object.freeze(observations),
      coverage: coverageFor(selectedParticipantIds, observations, operation)
    });
  }

  async function inspectSubject(
    subject: RetentionSubject,
    operation: DataSubjectRetentionOperation
  ): Promise<ReturnType<typeof evaluateDataSubjectInspectionV2>> {
    const identity = await resolve(subject);
    if (!identity) return noIdentityInspection(composition, subject, operation);
    const run = await inspectIdentity(identity, operation);
    return evaluateDataSubjectInspectionV2(
      identity,
      referenceOf(subject),
      operation,
      run.coverage,
      run.results
    );
  }

  async function inspectForOperation(
    subject: RetentionSubject,
    operation: DataSubjectRetentionOperation
  ): Promise<ResolvedInspection> {
    const identity = await resolve(subject);
    if (!identity) return Object.freeze({ identity: null, run: null });
    return Object.freeze({
      identity,
      run: await inspectIdentity(identity, operation)
    });
  }

  async function dispatchMutation<
    TOperation extends DataSubjectRetentionMutationOperation
  >(
    operation: TOperation,
    request: DataSubjectRetentionMutationRequestV2[TOperation],
    audit: RetentionAudit
  ): Promise<DataSubjectRetentionOperationResultV2> {
    const resolved = await inspectForOperation(request, operation);
    if (!resolved.identity || !resolved.run)
      return noIdentityOperation(composition, request, operation);
    const run = resolved.run;
    if (!inspectComplete(run, operation) || !run.coverage.complete) {
      return evaluateDataSubjectOperationV2(
        operation,
        resolved.identity,
        run.coverage,
        [],
        request,
        participantIds
      );
    }
    const context = operationRequestContext(
      resolved.identity,
      request.requestId
    );
    const evidence: DataSubjectActionEvidenceV2[] = [];
    for (const registration of registrations) {
      const id = participantId(registration.participant);
      try {
        const candidate =
          operation === 'anonymize'
            ? await registration.participant.anonymize(
                actionRequestContext(
                  context,
                  operation,
                  request
                ) as DataSubjectRetentionParticipantAnonymizationRequestV2,
                audit
              )
            : operation === 'restrict'
              ? await registration.participant.restrict(context, audit)
              : operation === 'redact'
                ? await registration.participant.redact(context, audit)
                : operation === 'place-legal-hold'
                  ? await registration.participant.placeLegalHold(
                      context,
                      audit
                    )
                  : await registration.participant.releaseLegalHold(
                      context,
                      audit
                    );
        evidence.push(candidate);
      } catch {
        evidence.push(
          unavailableAction(resolved.identity, id, operation, request.requestId)
        );
      }
    }
    return evaluateDataSubjectOperationV2(
      operation,
      resolved.identity,
      run.coverage,
      evidence,
      request
    );
  }

  async function exportData(
    request: DataSubjectRetentionExportRequestV2,
    audit: RetentionAudit
  ): Promise<DataSubjectRetentionExportResultV2> {
    const resolved = await inspectForOperation(request, 'export');
    if (!resolved.identity || !resolved.run)
      return noIdentityExport(composition, request);
    const run = resolved.run;
    if (!inspectComplete(run, 'export') || !run.coverage.complete) {
      return evaluateDataSubjectExportV2(
        resolved.identity,
        run.coverage,
        [],
        request,
        participantIds
      );
    }
    const context = operationRequestContext(
      resolved.identity,
      request.requestId
    );
    const results: DataSubjectExportResultV2[] = [];
    for (const registration of registrations) {
      const id = participantId(registration.participant);
      try {
        const candidate = await registration.participant.export(
          Object.freeze({
            ...context,
            maxRecords: request.maxRecords,
            maxBytes: request.maxBytes
          }) as DataSubjectRetentionParticipantExportRequestV2,
          audit
        );
        results.push(candidate);
      } catch {
        results.push(
          unavailableExport(resolved.identity, id, request.requestId)
        );
      }
    }
    return evaluateDataSubjectExportV2(
      resolved.identity,
      run.coverage,
      results,
      request
    );
  }

  async function rectify(
    request: DataSubjectRetentionRectificationRequestV2,
    audit: RetentionAudit
  ): Promise<DataSubjectRetentionRectificationResultV2> {
    const ownerIds = rectificationOwnerIds(composition);
    const identity = await resolve(request);
    if (!identity) return noIdentityRectification(composition, request);
    let plan: DataSubjectRetentionRectificationDispatchPlanV2;
    try {
      plan = createDataSubjectRetentionRectificationDispatchPlanV2(
        composition,
        identity,
        request
      );
    } catch {
      return safeRectificationFailure(
        request,
        noIdentityCoverage(composition, 'rectify', ownerIds),
        ownerIds
      );
    }
    const ownerSet = new Set(ownerIds);
    const ownerRegistrations = registrations.filter(({ participant }) =>
      ownerSet.has(participantId(participant))
    );
    const run = await inspectIdentity(identity, 'rectify', ownerRegistrations);
    const ownerCoverage = run.coverage;
    if (
      !inspectComplete(run, 'rectify', ownerCoverage) ||
      !ownerCoverage.complete
    ) {
      return evaluateDataSubjectRectificationV2(
        composition,
        identity,
        request,
        plan,
        ownerCoverage,
        [],
        ownerIds
      );
    }
    const evidence: DataSubjectRectificationActionEvidenceV2[] = [];
    for (const group of plan.groups) {
      const registration = registrationFor(composition, group.participantId);
      try {
        evidence.push(
          await registration.participant.rectify(group.request, audit)
        );
      } catch {
        evidence.push(
          unavailableRectification(
            identity,
            group.participantId,
            request.requestId,
            []
          )
        );
      }
    }
    return evaluateDataSubjectRectificationV2(
      composition,
      identity,
      request,
      plan,
      ownerCoverage,
      evidence
    );
  }

  async function anonymize(
    request: DataSubjectRetentionAnonymizationRequestV2,
    audit: RetentionAudit,
    reviewTokenCarrier?: TrustedDataSubjectRetentionReviewTokenCarrierV2
  ): Promise<DataSubjectRetentionOperationResultV2> {
    if (
      !isTrustedDataSubjectRetentionReviewTokenCarrierV2(reviewTokenCarrier) ||
      reviewTokenCarrier.operation !== 'anonymize' ||
      reviewTokenCarrier.requestId !== request.requestId
    ) {
      throw stableError(
        'Data-subject retention anonymization review carrier is invalid.'
      );
    }
    const identity = await resolve(request);
    if (!identity)
      return noIdentityOperation(composition, request, 'anonymize');
    if (
      request.expectedCanonicalVersion !== undefined &&
      request.expectedCanonicalVersion !== identity.canonicalVersion
    ) {
      throw stableError(
        'Data-subject retention anonymization request is stale.'
      );
    }
    const run = await inspectIdentity(identity, 'anonymize');
    if (!inspectComplete(run, 'anonymize') || !run.coverage.complete) {
      return evaluateDataSubjectOperationV2(
        'anonymize',
        identity,
        run.coverage,
        [],
        request,
        participantIds
      );
    }
    const context = operationRequestContext(identity, request.requestId);
    const evidence: DataSubjectActionEvidenceV2[] = [];
    const dependents = registrations.filter(
      ({ anonymizationRole }) => anonymizationRole === 'dependent'
    );
    for (const registration of dependents) {
      const id = participantId(registration.participant);
      try {
        evidence.push(
          await registration.participant.anonymize(
            actionRequestContext(
              context,
              'anonymize',
              request
            ) as DataSubjectRetentionParticipantAnonymizationRequestV2,
            audit
          )
        );
      } catch {
        evidence.push(
          unavailableAction(identity, id, 'anonymize', request.requestId)
        );
      }
    }
    const dependentsSucceeded = dependents.every((registration) => {
      const id = participantId(registration.participant);
      const result = evidence.find(
        (candidate) => candidate.participantId === id
      );
      return (
        result !== undefined &&
        actionCompleted(result, identity, 'anonymize', id, request.requestId)
      );
    });
    if (!dependentsSucceeded) {
      return evaluateDataSubjectOperationV2(
        'anonymize',
        identity,
        run.coverage,
        evidence,
        request,
        [composition.finalizerParticipantId]
      );
    }
    const reResolved = await resolve(request);
    if (!reResolved || !sameIdentity(identity, reResolved)) {
      return evaluateDataSubjectOperationV2(
        'anonymize',
        identity,
        run.coverage,
        evidence,
        request,
        [composition.finalizerParticipantId]
      );
    }
    const finalizer = registrationFor(
      composition,
      composition.finalizerParticipantId
    );
    try {
      evidence.push(
        await finalizer.participant.anonymize(
          actionRequestContext(
            operationRequestContext(reResolved, request.requestId),
            'anonymize',
            request
          ) as DataSubjectRetentionParticipantAnonymizationRequestV2,
          audit,
          reviewTokenCarrier
        )
      );
    } catch {
      evidence.push(
        unavailableAction(
          reResolved,
          composition.finalizerParticipantId,
          'anonymize',
          request.requestId
        )
      );
    }
    return evaluateDataSubjectOperationV2(
      'anonymize',
      reResolved,
      run.coverage,
      evidence,
      request
    );
  }

  const coordinator: DataSubjectRetentionCoordinatorV2 = {
    async discoverParticipants(subject) {
      assertReference(subject);
      const identity = await resolve(subject);
      if (!identity)
        return Object.freeze(
          expectedIds(composition).map((id) =>
            unavailableObservation(snapshotFor(composition, id))
          )
        );
      const run = await inspectIdentity(identity, 'export');
      return run.observations;
    },
    async inspect(subject, operation) {
      assertReference(subject);
      if (!validOperation(operation))
        throw stableError('Data-subject retention operation is invalid.');
      return inspectSubject(referenceOf(subject), operation);
    },
    async export(request, audit) {
      assertExportRequest(request);
      assertAudit(audit);
      return exportData(request, audit);
    },
    async restrict(request, audit) {
      assertMutationRequest(request, 'restriction');
      assertAudit(audit);
      return dispatchMutation('restrict', request, audit);
    },
    async rectify(request, audit) {
      assertRectificationRequest(request);
      if (!validRectificationFields(request.fields)) {
        throw stableError(
          'Data-subject retention rectification request is invalid.'
        );
      }
      if (
        request.fields.some(
          (field) =>
            !composition.rectificationFieldCodes.includes(field.fieldCode)
        )
      ) {
        throw stableError(
          'Data-subject retention rectification field is not owned.'
        );
      }
      assertAudit(audit);
      return rectify(request, audit);
    },
    async anonymize(request, audit, reviewTokenCarrier) {
      assertAnonymizationRequest(request);
      assertAudit(audit);
      return anonymize(request, audit, reviewTokenCarrier);
    },
    async redact(request, audit) {
      assertMutationRequest(request, 'redaction');
      assertAudit(audit);
      return dispatchMutation('redact', request, audit);
    },
    async placeLegalHold(request, audit) {
      assertMutationRequest(request, 'legal-hold');
      assertAudit(audit);
      return dispatchMutation('place-legal-hold', request, audit);
    },
    async releaseLegalHold(request, audit) {
      assertMutationRequest(request, 'legal-hold release');
      assertAudit(audit);
      return dispatchMutation('release-legal-hold', request, audit);
    }
  };
  return Object.freeze(coordinator);
}
