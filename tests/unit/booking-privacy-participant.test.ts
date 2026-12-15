import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  createBookingPrivacyParticipant,
  createBookingPrivacyParticipantComposition
} from '@carlinacms/module-booking/server/privacy-participant';
import {
  canonicalizeBookingPrivacyRequest,
  isSafeBookingPrivacyExportRecord
} from '@carlinacms/module-booking/server/privacy-contracts';
import { chunkBookingCommunicationExportText } from '@carlinacms/module-booking/server/privacy-repository';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import type {
  DataSubjectIdentityResolution,
  DataSubjectRetentionAuditReferenceV2
} from '@carlinacms/core/private-domain-capabilities';

const identity: DataSubjectIdentityResolution = {
  requestedSubjectId: 'party-1',
  canonicalSubjectId: 'party-1',
  memberSubjectIds: ['party-1'],
  familyCommitment: 'a'.repeat(64),
  canonicalState: 'restricted',
  canonicalVersion: 3,
  correlationId: 'booking-privacy-correlation'
};

const audit: DataSubjectRetentionAuditReferenceV2 = {
  surface: 'admin',
  actorId: 'staff-1',
  auditCorrelationId: 'booking-privacy-audit'
};

const unavailableDatabase = {
  async transaction(): Promise<never> {
    throw new Error('database unavailable');
  }
} as unknown as BookingDatabase;

function options() {
  return {
    database: unavailableDatabase,
    legalHoldReasonCode: 'booking-retention-review'
  };
}

describe('Booking privacy participant', () => {
  it('advertises a frozen dependent booking contract without rectification ownership', () => {
    const composition = createBookingPrivacyParticipantComposition(options());
    expect(composition.participant.descriptor).toEqual({
      participantId: 'booking',
      label: 'Booking and reservation evidence',
      contractVersion: 2,
      dataClasses: ['booking', 'communication', 'payment'],
      operations: [
        'export',
        'restrict',
        'anonymize',
        'place-legal-hold',
        'release-legal-hold'
      ]
    });
    expect(Object.isFrozen(composition.participant.descriptor)).toBe(true);
    expect(composition.registration).toMatchObject({
      participant: composition.participant,
      anonymizationRole: 'dependent',
      rectificationFieldCodes: []
    });
    expect(
      Object.isFrozen(composition.registration.rectificationFieldCodes)
    ).toBe(true);
  });

  it('domain-separates and fingerprints the complete operation request', () => {
    const request = {
      identityResolution: identity,
      requestId: 'booking-export-1',
      maxRecords: 100,
      maxBytes: 10_000
    } as const;
    const canonical = canonicalizeBookingPrivacyRequest(
      'export',
      request,
      audit
    );
    expect(canonical).toContain('carlinacms:booking-privacy-request:v1\n');
    expect(createHash('sha256').update(canonical).digest('hex')).toMatch(
      /^[a-f0-9]{64}$/u
    );
    expect(
      canonicalizeBookingPrivacyRequest(
        'export',
        { ...request, maxBytes: 10_001 },
        audit
      )
    ).not.toBe(canonical);
    expect(
      canonicalizeBookingPrivacyRequest(
        'export',
        {
          ...request,
          identityResolution: { ...identity, canonicalState: 'active' }
        },
        audit
      )
    ).not.toBe(canonical);
    expect(
      canonicalizeBookingPrivacyRequest(
        'anonymize',
        {
          identityResolution: identity,
          requestId: 'booking-anonymize-1',
          retainEvidence: true
        },
        audit
      )
    ).not.toBe(
      canonicalizeBookingPrivacyRequest(
        'anonymize',
        {
          identityResolution: identity,
          requestId: 'booking-anonymize-1',
          retainEvidence: true,
          expectedCanonicalVersion: 2
        },
        audit
      )
    );
    expect(
      canonicalizeBookingPrivacyRequest(
        'place-legal-hold',
        { identityResolution: identity, requestId: 'hold-1' },
        audit,
        'booking-retention-review'
      )
    ).not.toBe(
      canonicalizeBookingPrivacyRequest(
        'place-legal-hold',
        { identityResolution: identity, requestId: 'hold-1' },
        audit,
        'other-reason'
      )
    );
  });

  it('rejects invalid controller hold policy before database use', () => {
    expect(() =>
      createBookingPrivacyParticipant({
        database: unavailableDatabase,
        legalHoldReasonCode: 'Not a stable code'
      })
    ).toThrow('legal-hold reason policy is invalid');
  });

  it('fails closed on unavailable inspection and never claims local subject absence', async () => {
    const participant = createBookingPrivacyParticipant(options());
    await expect(
      participant.inspect({ identityResolution: identity })
    ).resolves.toMatchObject({
      participantId: 'booking',
      available: false,
      subjectExists: true,
      blockerCodes: ['participant-unavailable']
    });
  });

  it('does not use the database for invalid export bounds or unsupported operations', async () => {
    const participant = createBookingPrivacyParticipant(options());
    const exportResult = await participant.export(
      {
        identityResolution: identity,
        requestId: 'booking-export-invalid',
        maxRecords: 0,
        maxBytes: 10_000
      },
      audit
    );
    expect(exportResult).toMatchObject({
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['validation']
    });
    const context = {
      identityResolution: identity,
      requestId: 'booking-unsupported'
    };
    await expect(participant.redact(context, audit)).resolves.toMatchObject({
      operation: 'redact',
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['unsupported-operation']
    });
    await expect(
      participant.rectify({ ...context, fields: [] }, audit)
    ).resolves.toMatchObject({
      operation: 'rectify',
      completed: false,
      outcome: 'blocked',
      appliedFieldCodes: [],
      blockerCodes: ['unsupported-operation']
    });
  });

  it('requires retainEvidence before entering the irreversible anonymization path', async () => {
    const participant = createBookingPrivacyParticipant(options());
    const result = await participant.anonymize(
      {
        identityResolution: identity,
        requestId: 'booking-anonymize-without-evidence',
        retainEvidence: false
      },
      audit
    );
    expect(result).toMatchObject({
      operation: 'anonymize',
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['validation']
    });
  });

  it('accepts only typed bounded export records', () => {
    expect(
      isSafeBookingPrivacyExportRecord({
        recordType: 'booking.guest',
        recordId: 'intake-1',
        fields: { email: 'guest@example.com', preferredLocale: 'pl' }
      })
    ).toBe(true);
    expect(
      isSafeBookingPrivacyExportRecord({
        recordType: 'booking.guest',
        recordId: 'intake-1',
        fields: { snapshot: { raw: 'payload' } }
      })
    ).toBe(false);
    expect(
      isSafeBookingPrivacyExportRecord({
        recordType: 'booking.unknown',
        recordId: 'intake-1',
        fields: { content: 'not a supported projection' }
      })
    ).toBe(false);
    expect(
      isSafeBookingPrivacyExportRecord({
        recordType: '',
        recordId: 'intake-1',
        fields: {}
      })
    ).toBe(false);
    expect(
      isSafeBookingPrivacyExportRecord({
        recordType: 'booking.communication-dispatch',
        recordId: 'b3d4d4ce-3a12-4a93-9a57-47ba2f365111',
        fields: {
          topic: 'reservation-confirmation',
          dispatchState: 'queued',
          outboxStatus: 'queued',
          outboxAttempts: 0
        }
      })
    ).toBe(true);
    expect(
      isSafeBookingPrivacyExportRecord({
        recordType: 'booking.communication-dispatch-field-chunk',
        recordId: 'b3d4d4ce-3a12-4a93-9a57-47ba2f365111:renderedText:1',
        fields: {
          dispatchId: 'b3d4d4ce-3a12-4a93-9a57-47ba2f365111',
          field: 'renderedText',
          chunkIndex: 1,
          chunkCount: 2,
          content: 'Dear guest'
        }
      })
    ).toBe(true);
  });

  it('losslessly chunks maximum-sized rendered communication fields for export', () => {
    const value = `${'a'.repeat(4_095)}😀${'b'.repeat(61_436)}`;
    expect(Buffer.byteLength(value, 'utf8')).toBe(65_535);
    const chunks = chunkBookingCommunicationExportText(value);
    expect(chunks).toHaveLength(16);
    expect(chunks.every((chunk) => chunk.length <= 4_096)).toBe(true);
    expect(chunks.join('')).toBe(value);
    expect(chunks[0]).toBe('a'.repeat(4_095));
    expect(chunks[1]?.startsWith('😀')).toBe(true);
  });
});
