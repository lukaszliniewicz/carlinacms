import type {
  DataSubjectActionEvidenceV2,
  DataSubjectInspectionV2,
  DataSubjectRectificationActionEvidenceV2,
  DataSubjectRetentionAuditReferenceV2,
  DataSubjectRetentionExecutionContext,
  DataSubjectRetentionParticipantAnonymizationRequestV2,
  DataSubjectRetentionParticipantContext,
  DataSubjectRetentionParticipantExportRequestV2,
  DataSubjectRetentionParticipantRectificationRequestV2,
  DataSubjectRetentionParticipantRegistrationV2,
  DataSubjectRetentionParticipantV2
} from '@carlinacms/core/private-domain-capabilities';

/**
 * Payments deliberately retain no direct data-subject reference in this
 * foundation: owner_reference is an installation-owned opaque capability, not
 * an identity mapping. The participant therefore fails closed until a future
 * composed identity bridge supplies a reviewed, transaction-backed policy for
 * legal payment evidence. It must still be registered so a coordinator cannot
 * silently claim payment-data coverage.
 */
export const paymentsPrivacyDescriptor = Object.freeze({
  participantId: 'payments',
  label: 'Payment and reconciliation evidence',
  contractVersion: 2,
  dataClasses: Object.freeze(['payment', 'audit'] as const),
  operations: Object.freeze([
    'export',
    'restrict',
    'anonymize',
    'place-legal-hold',
    'release-legal-hold'
  ] as const)
});

function blocked(
  context: DataSubjectRetentionExecutionContext,
  operation: DataSubjectActionEvidenceV2['operation']
): DataSubjectActionEvidenceV2 {
  return Object.freeze({
    participantId: 'payments',
    requestId: context.requestId,
    operation,
    canonicalSubjectId: context.identityResolution.canonicalSubjectId,
    canonicalVersion: context.identityResolution.canonicalVersion,
    familyCommitment: context.identityResolution.familyCommitment,
    correlationId: context.identityResolution.correlationId,
    completed: false,
    outcome: 'blocked',
    blockerCodes: Object.freeze(['unsupported-operation' as const])
  });
}

function blockedExport(
  request: DataSubjectRetentionParticipantExportRequestV2
) {
  return Object.freeze({
    participantId: 'payments',
    requestId: request.requestId,
    canonicalSubjectId: request.identityResolution.canonicalSubjectId,
    canonicalVersion: request.identityResolution.canonicalVersion,
    familyCommitment: request.identityResolution.familyCommitment,
    correlationId: request.identityResolution.correlationId,
    records: Object.freeze([]),
    truncated: false,
    completed: false,
    outcome: 'blocked' as const,
    blockerCodes: Object.freeze(['unsupported-operation' as const])
  });
}

/** A v2 participant which exposes the current privacy boundary truthfully. */
export function createPaymentsPrivacyParticipant(): DataSubjectRetentionParticipantV2 {
  return Object.freeze({
    descriptor: paymentsPrivacyDescriptor,
    async inspect(
      context: DataSubjectRetentionParticipantContext
    ): Promise<DataSubjectInspectionV2> {
      return Object.freeze({
        participantId: 'payments',
        canonicalSubjectId: context.identityResolution.canonicalSubjectId,
        canonicalVersion: context.identityResolution.canonicalVersion,
        familyCommitment: context.identityResolution.familyCommitment,
        correlationId: context.identityResolution.correlationId,
        available: false,
        subjectExists: false,
        restricted: false,
        legalHold: false,
        blockerCodes: Object.freeze(['unsupported-operation' as const])
      });
    },
    async export(
      request: DataSubjectRetentionParticipantExportRequestV2,
      _audit: DataSubjectRetentionAuditReferenceV2
    ) {
      return blockedExport(request);
    },
    async restrict(
      context: DataSubjectRetentionExecutionContext,
      _audit: DataSubjectRetentionAuditReferenceV2
    ) {
      return blocked(context, 'restrict');
    },
    async rectify(
      request: DataSubjectRetentionParticipantRectificationRequestV2,
      _audit: DataSubjectRetentionAuditReferenceV2
    ): Promise<DataSubjectRectificationActionEvidenceV2> {
      return Object.freeze({
        ...blocked(request, 'rectify'),
        operation: 'rectify',
        appliedFieldCodes: Object.freeze([])
      });
    },
    async anonymize(
      request: DataSubjectRetentionParticipantAnonymizationRequestV2,
      _audit: DataSubjectRetentionAuditReferenceV2
    ) {
      return blocked(request, 'anonymize');
    },
    async redact(context: DataSubjectRetentionExecutionContext) {
      return blocked(context, 'redact');
    },
    async placeLegalHold(context: DataSubjectRetentionExecutionContext) {
      return blocked(context, 'place-legal-hold');
    },
    async releaseLegalHold(context: DataSubjectRetentionExecutionContext) {
      return blocked(context, 'release-legal-hold');
    }
  });
}

export function createPaymentsPrivacyParticipantRegistration(): DataSubjectRetentionParticipantRegistrationV2 {
  return Object.freeze({
    participant: createPaymentsPrivacyParticipant(),
    anonymizationRole: 'dependent',
    rectificationFieldCodes: Object.freeze([])
  });
}
