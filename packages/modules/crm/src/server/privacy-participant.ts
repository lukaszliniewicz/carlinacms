import type {
  DataSubjectActionEvidenceV2,
  DataSubjectRetentionAuditReferenceV2,
  DataSubjectRetentionParticipantAnonymizationRequestV2,
  DataSubjectRetentionExecutionContext,
  DataSubjectRetentionParticipantRectificationRequestV2,
  DataSubjectRetentionParticipantRegistrationV2,
  DataSubjectRetentionParticipantV2,
  DataSubjectRetentionParticipantExportRequestV2
} from '@carlinacms/core/private-domain-capabilities';
import {
  dataSubjectRetentionReviewTokenFromCarrierV2,
  isTrustedDataSubjectRetentionReviewTokenCarrierV2
} from '@carlinacms/sveltekit/server/privacy-review-token';
import { isTrustedDataSubjectRetentionAuditContextV2 } from '@carlinacms/sveltekit/server/privacy-audit';
import {
  CRM_PRIVACY_RECTIFICATION_FIELD_CODES,
  type CrmPrivacyParticipantComposition,
  type CrmPrivacyParticipantOptions,
  type CrmPrivacyService,
  type CrmPrivacyServiceOptions
} from './privacy-contracts';
import { createCrmPrivacyRepository } from './privacy-repository';
import { createCrmPrivacyService } from './privacy-service';

const descriptor = Object.freeze({
  participantId: 'crm',
  label: 'CRM privacy records',
  contractVersion: 2,
  dataClasses: Object.freeze(['party', 'communication'] as const),
  operations: Object.freeze([
    'export',
    'restrict',
    'rectify',
    'anonymize',
    'place-legal-hold',
    'release-legal-hold'
  ] as const)
});

function unsupported(
  context: DataSubjectRetentionExecutionContext,
  operation: DataSubjectActionEvidenceV2['operation']
): DataSubjectActionEvidenceV2 {
  return Object.freeze({
    participantId: 'crm',
    requestId: context.requestId,
    operation,
    completed: false,
    outcome: 'blocked',
    canonicalSubjectId: context.identityResolution.canonicalSubjectId,
    canonicalVersion: context.identityResolution.canonicalVersion,
    familyCommitment: context.identityResolution.familyCommitment,
    correlationId: context.identityResolution.correlationId,
    blockerCodes: Object.freeze(['unsupported-operation' as const])
  });
}

function participant(
  repository: ReturnType<typeof createCrmPrivacyRepository>
): DataSubjectRetentionParticipantV2 {
  const value: DataSubjectRetentionParticipantV2 = {
    descriptor,
    async inspect(context) {
      return repository.inspect(context.identityResolution);
    },
    async export(request, audit) {
      return repository.export(
        {
          identityResolution: request.identityResolution,
          requestId: request.requestId,
          maxRecords: request.maxRecords,
          maxBytes: request.maxBytes
        },
        audit
      );
    },
    async restrict(context, audit) {
      return repository.restrict(context, audit);
    },
    async rectify(
      request: DataSubjectRetentionParticipantRectificationRequestV2,
      audit: DataSubjectRetentionAuditReferenceV2
    ) {
      return repository.rectify(request, audit);
    },
    async anonymize(
      request: DataSubjectRetentionParticipantAnonymizationRequestV2,
      audit: DataSubjectRetentionAuditReferenceV2,
      reviewTokenCarrier
    ) {
      if (
        !isTrustedDataSubjectRetentionAuditContextV2(audit) ||
        audit.surface !== 'admin' ||
        !isTrustedDataSubjectRetentionReviewTokenCarrierV2(
          reviewTokenCarrier
        ) ||
        reviewTokenCarrier.operation !== 'anonymize' ||
        reviewTokenCarrier.requestId !== request.requestId
      ) {
        return {
          ...unsupported(request, 'anonymize'),
          blockerCodes: Object.freeze(['conflict' as const])
        };
      }
      const reviewToken =
        dataSubjectRetentionReviewTokenFromCarrierV2(reviewTokenCarrier);
      if (!reviewToken) {
        return {
          ...unsupported(request, 'anonymize'),
          blockerCodes: Object.freeze(['conflict' as const])
        };
      }
      return repository.anonymize(
        request,
        {
          surface: audit.surface,
          actorId: audit.actorId,
          auditCorrelationId: audit.auditCorrelationId
        },
        reviewToken
      );
    },
    async redact(context) {
      return unsupported(context, 'redact');
    },
    async placeLegalHold(context, audit) {
      return repository.placeLegalHold(context, audit);
    },
    async releaseLegalHold(context, audit) {
      return repository.releaseLegalHold(context, audit);
    }
  };
  return Object.freeze(value);
}

function registration(
  value: DataSubjectRetentionParticipantV2
): DataSubjectRetentionParticipantRegistrationV2 {
  return Object.freeze({
    participant: value,
    anonymizationRole: 'identity-finalizer' as const,
    rectificationFieldCodes: CRM_PRIVACY_RECTIFICATION_FIELD_CODES
  });
}

/**
 * Construct the server-only CRM participant. CRM is the identity finalizer:
 * it erases the complete bounded identity family after an independently
 * reviewed, one-use anonymization authorization. The one CRM-owned locale
 * field is dispatched by the core V2 contract using
 * `CRM_PRIVACY_RECTIFICATION_FIELD_CODES`.
 */
export function createCrmPrivacyParticipant(
  options: CrmPrivacyParticipantOptions
): DataSubjectRetentionParticipantV2 {
  return participant(createCrmPrivacyRepository(options));
}

/**
 * Explicit alias for installation composition code.
 * @alias createCrmPrivacyParticipant
 */
export const createCrmDataSubjectRetentionParticipant =
  createCrmPrivacyParticipant;

/**
 * The normalized CRM registration. Installations compose this with dependent
 * participants and pass it to the core V2 normalizer; CRM is the sole
 * identity finalizer and retains ownership of its locale field.
 */
export function createCrmPrivacyParticipantRegistration(
  options: CrmPrivacyParticipantOptions
): DataSubjectRetentionParticipantRegistrationV2 {
  return registration(createCrmPrivacyParticipant(options));
}

/** @alias createCrmPrivacyParticipantRegistration */
export const createCrmDataSubjectRetentionParticipantRegistration =
  createCrmPrivacyParticipantRegistration;

export function createCrmPrivacyParticipantComposition(
  options: CrmPrivacyParticipantOptions &
    Omit<CrmPrivacyServiceOptions, 'repository'>
): CrmPrivacyParticipantComposition {
  const repository = createCrmPrivacyRepository({
    ...options,
    hashProvider: options.hashProvider
  });
  const service: CrmPrivacyService = createCrmPrivacyService({
    repository,
    clock: options.clock,
    idFactory: options.idFactory,
    tokenProvider: options.tokenProvider,
    hashProvider: options.hashProvider,
    reviewTtlMs: options.reviewTtlMs
  });
  const value = participant(repository);
  return Object.freeze({
    participant: value,
    registration: registration(value),
    service,
    repository
  });
}

/** @alias createCrmPrivacyParticipantComposition */
export const createCrmDataSubjectRetentionParticipantComposition =
  createCrmPrivacyParticipantComposition;

export { CRM_PRIVACY_RECTIFICATION_FIELD_CODES };

export type {
  DataSubjectRetentionAuditReferenceV2,
  DataSubjectRetentionParticipantExportRequestV2
};
