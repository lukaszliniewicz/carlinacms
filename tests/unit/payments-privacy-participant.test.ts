import { describe, expect, it } from 'vitest';
import { createPaymentsPrivacyParticipantRegistration } from '@carlinacms/module-payments/server/privacy-participant';
import type {
  DataSubjectIdentityResolution,
  DataSubjectRetentionAuditReferenceV2
} from '@carlinacms/core/private-domain-capabilities';

const identity: DataSubjectIdentityResolution = {
  requestedSubjectId: 'subject-1',
  canonicalSubjectId: 'subject-1',
  memberSubjectIds: ['subject-1'],
  familyCommitment: 'a'.repeat(64),
  canonicalState: 'active',
  canonicalVersion: 1,
  correlationId: 'payments-privacy-correlation'
};

const audit: DataSubjectRetentionAuditReferenceV2 = {
  surface: 'admin',
  actorId: 'admin-1',
  auditCorrelationId: 'payments-privacy-audit'
};

describe('Payments privacy participant', () => {
  it('registers as a dependent participant without claiming identity ownership', () => {
    const registration = createPaymentsPrivacyParticipantRegistration();
    expect(registration).toMatchObject({
      anonymizationRole: 'dependent',
      rectificationFieldCodes: [],
      participant: {
        descriptor: {
          participantId: 'payments',
          contractVersion: 2,
          dataClasses: ['payment', 'audit']
        }
      }
    });
    expect(Object.isFrozen(registration)).toBe(true);
    expect(Object.isFrozen(registration.participant)).toBe(true);
  });

  it('reports unavailable and blocks mutation until an identity bridge is composed', async () => {
    const participant =
      createPaymentsPrivacyParticipantRegistration().participant;
    await expect(
      participant.inspect({ identityResolution: identity })
    ).resolves.toMatchObject({
      participantId: 'payments',
      available: false,
      subjectExists: false,
      blockerCodes: ['unsupported-operation']
    });
    await expect(
      participant.anonymize(
        {
          identityResolution: identity,
          requestId: 'payments-anonymize-1',
          retainEvidence: true
        },
        audit
      )
    ).resolves.toMatchObject({
      participantId: 'payments',
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['unsupported-operation']
    });
  });
});
