import type {
  DataSubjectActionEvidenceV2,
  DataSubjectRectificationActionEvidenceV2,
  DataSubjectRetentionParticipantRegistrationV2,
  DataSubjectRetentionParticipantV2
} from '@carlinacms/core/private-domain-capabilities';
import {
  type ConsentPrivacyParticipantComposition,
  type ConsentPrivacyParticipantOptions
} from './contracts';
import { createConsentPrivacyRepository } from './privacy-repository';

const descriptor = Object.freeze({
  participantId: 'consent',
  label: 'Consent and legal-document evidence',
  contractVersion: 2,
  dataClasses: Object.freeze(['consent'] as const),
  operations: Object.freeze([
    'export',
    'restrict',
    'anonymize',
    'place-legal-hold',
    'release-legal-hold'
  ] as const)
});

function unsupported(
  context: Parameters<DataSubjectRetentionParticipantV2['restrict']>[0],
  operation: DataSubjectActionEvidenceV2['operation']
): DataSubjectActionEvidenceV2 {
  return Object.freeze({
    participantId: 'consent',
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

function participant(
  repository: ReturnType<typeof createConsentPrivacyRepository>
): DataSubjectRetentionParticipantV2 {
  const value: DataSubjectRetentionParticipantV2 = {
    descriptor,
    inspect(context) {
      return repository.inspect(context.identityResolution);
    },
    export(request, audit) {
      return repository.export(request, audit);
    },
    restrict(context, audit) {
      return repository.restrict(context, audit);
    },
    async rectify(request): Promise<DataSubjectRectificationActionEvidenceV2> {
      return Object.freeze({
        ...unsupported(request, 'rectify'),
        operation: 'rectify' as const,
        appliedFieldCodes: Object.freeze([])
      });
    },
    anonymize(request, audit) {
      return repository.anonymize(request, audit);
    },
    redact(context) {
      return Promise.resolve(unsupported(context, 'redact'));
    },
    placeLegalHold(context, audit) {
      return repository.placeLegalHold(context, audit);
    },
    releaseLegalHold(context, audit) {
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
    anonymizationRole: 'dependent' as const,
    rectificationFieldCodes: Object.freeze([])
  });
}

export function createConsentPrivacyParticipant(
  options: ConsentPrivacyParticipantOptions
): DataSubjectRetentionParticipantV2 {
  return participant(createConsentPrivacyRepository(options));
}

/** @alias createConsentPrivacyParticipant */
export const createConsentDataSubjectRetentionParticipant =
  createConsentPrivacyParticipant;

export function createConsentPrivacyParticipantRegistration(
  options: ConsentPrivacyParticipantOptions
): DataSubjectRetentionParticipantRegistrationV2 {
  return registration(createConsentPrivacyParticipant(options));
}

/** @alias createConsentPrivacyParticipantRegistration */
export const createConsentDataSubjectRetentionParticipantRegistration =
  createConsentPrivacyParticipantRegistration;

export function createConsentPrivacyParticipantComposition(
  options: ConsentPrivacyParticipantOptions
): ConsentPrivacyParticipantComposition {
  const repository = createConsentPrivacyRepository(options);
  const value = participant(repository);
  return Object.freeze({
    participant: value,
    registration: registration(value),
    repository
  });
}
