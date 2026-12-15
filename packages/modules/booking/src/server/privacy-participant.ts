import type {
  DataSubjectActionEvidenceV2,
  DataSubjectRectificationActionEvidenceV2,
  DataSubjectRetentionAuditReferenceV2,
  DataSubjectRetentionExecutionContext,
  DataSubjectRetentionParticipantAnonymizationRequestV2,
  DataSubjectRetentionParticipantRegistrationV2,
  DataSubjectRetentionParticipantV2
} from '@carlinacms/core/private-domain-capabilities';
import {
  type BookingPrivacyParticipantComposition,
  type BookingPrivacyParticipantOptions
} from './privacy-contracts';
import { createBookingPrivacyRepository } from './privacy-repository';

const descriptor = Object.freeze({
  participantId: 'booking',
  label: 'Booking and reservation evidence',
  contractVersion: 2,
  dataClasses: Object.freeze(['booking', 'communication', 'payment'] as const),
  operations: Object.freeze([
    'export',
    'restrict',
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
    participantId: 'booking',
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
  repository: ReturnType<typeof createBookingPrivacyRepository>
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
    async rectify(
      request,
      _audit: DataSubjectRetentionAuditReferenceV2
    ): Promise<DataSubjectRectificationActionEvidenceV2> {
      return Object.freeze({
        ...unsupported(request, 'rectify'),
        operation: 'rectify' as const,
        appliedFieldCodes: Object.freeze([])
      });
    },
    anonymize(
      request: DataSubjectRetentionParticipantAnonymizationRequestV2,
      _audit,
      _reviewTokenCarrier
    ) {
      return repository.anonymize(request, _audit);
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

export function createBookingPrivacyParticipant(
  options: BookingPrivacyParticipantOptions
): DataSubjectRetentionParticipantV2 {
  return participant(createBookingPrivacyRepository(options));
}

/** @alias createBookingPrivacyParticipant */
export const createBookingDataSubjectRetentionParticipant =
  createBookingPrivacyParticipant;

export function createBookingPrivacyParticipantRegistration(
  options: BookingPrivacyParticipantOptions
): DataSubjectRetentionParticipantRegistrationV2 {
  return registration(createBookingPrivacyParticipant(options));
}

/** @alias createBookingPrivacyParticipantRegistration */
export const createBookingDataSubjectRetentionParticipantRegistration =
  createBookingPrivacyParticipantRegistration;

export function createBookingPrivacyParticipantComposition(
  options: BookingPrivacyParticipantOptions
): BookingPrivacyParticipantComposition {
  const repository = createBookingPrivacyRepository(options);
  const value = participant(repository);
  return Object.freeze({
    participant: value,
    registration: registration(value),
    repository
  });
}
