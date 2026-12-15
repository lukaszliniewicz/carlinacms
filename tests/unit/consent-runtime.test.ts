import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  canonicalizeConsentPrivacyRequest,
  computeConsentContentHash,
  type ConsentDocumentLocalizationRecord,
  type ConsentEvidenceRepository,
  type ConsentSubjectRecord
} from '@carlinacms/module-consent/server/contracts';
import { createConsentEvidenceService } from '@carlinacms/module-consent/server/evidence-service';
import { createConsentPrivacyParticipantComposition } from '@carlinacms/module-consent/server/privacy-participant';
import type { ConsentDatabase } from '@carlinacms/module-consent/server/database';
import {
  normalizeDataSubjectRetentionCompositionV2,
  type DataSubjectIdentityResolution
} from '@carlinacms/core/private-domain-capabilities';

const current = new Date('2026-08-24T12:00:00.000Z');
const snapshotBase = {
  documentCode: 'terms' as never,
  versionLabel: '2026-08-24',
  locale: 'pl',
  title: 'Regulamin',
  bodyHtml: '<p>Treść regulaminu</p>'
};
const localization: ConsentDocumentLocalizationRecord = {
  id: 'localization-1',
  versionId: 'version-1',
  ...snapshotBase,
  contentHash: computeConsentContentHash(snapshotBase),
  lockVersion: 1,
  createdAt: current,
  updatedAt: current
};
const subject: ConsentSubjectRecord = {
  id: 'subject-1',
  tokenHash: 'a'.repeat(64),
  tokenKeyId: 'key-1',
  partyId: null,
  state: 'active',
  lockVersion: 1,
  createdAt: current,
  updatedAt: current
};

function fakeRepository(): ConsentEvidenceRepository {
  return {
    async readDocumentReceipt() {
      return null;
    },
    async readPublishedDocument() {
      return localization;
    },
    async readPublishedDocumentVersion() {
      return localization;
    },
    async createSubject() {
      return { outcome: 'created', subject };
    },
    async bindSubject() {
      return {
        outcome: 'replayed',
        subject: { ...subject, partyId: 'party-1' }
      };
    },
    async recordDocumentReceipt(request) {
      return {
        outcome: 'created',
        receipt: {
          id: request.id,
          subjectId: request.subjectId,
          documentLocalizationId: request.localization.id,
          documentCode: request.localization.documentCode,
          versionLabel: request.localization.versionLabel,
          locale: request.localization.locale,
          contentHash: request.localization.contentHash,
          kind: request.kind,
          channelCode: request.channelCode,
          requestId: request.requestId,
          correlationId: request.correlationId,
          occurredAt: request.occurredAt,
          createdAt: current
        }
      };
    },
    async recordPurposeEvent() {
      return { outcome: 'conflict' };
    },
    async readPurposeState() {
      return [];
    }
  };
}

const identity: DataSubjectIdentityResolution = {
  requestedSubjectId: 'party-1',
  canonicalSubjectId: 'party-1',
  memberSubjectIds: ['party-1'],
  familyCommitment: 'b'.repeat(64),
  canonicalState: 'restricted',
  canonicalVersion: 4,
  correlationId: 'consent-runtime-correlation'
};
const audit = {
  surface: 'admin' as const,
  actorId: 'staff-1',
  auditCorrelationId: 'consent-runtime-audit'
};

describe('Consent runtime contracts', () => {
  it('validates exact snapshots and never accepts an unkeyed or malformed subject token', async () => {
    const service = createConsentEvidenceService({
      repository: fakeRepository(),
      clock: { now: () => current }
    });
    expect(
      await service.readPublishedDocument({
        documentCode: 'terms' as never,
        locale: 'pl'
      })
    ).toMatchObject({
      ok: true,
      data: { contentHash: localization.contentHash }
    });
    expect(
      await service.createSubject({
        subjectId: 'subject-1',
        protectedToken: { tokenHash: 'not-a-hash', tokenKeyId: 'key-1' }
      })
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(
      await service.createSubject({
        subjectId: 'subject-1',
        protectedToken: { tokenHash: 'a'.repeat(64), tokenKeyId: 'key-1' }
      })
    ).toMatchObject({ ok: true, data: { id: 'subject-1', partyBound: false } });
    expect(
      JSON.stringify(
        await service.createSubject({
          subjectId: 'subject-1',
          protectedToken: { tokenHash: 'a'.repeat(64), tokenKeyId: 'key-1' }
        })
      )
    ).not.toContain('tokenHash');

    const forged = { ...localization, bodyHtml: '<p>Changed</p>' };
    expect(
      await service.recordDocumentReceipt({
        id: 'receipt-1',
        subjectId: 'subject-1',
        localization: forged,
        kind: 'acknowledged',
        channelCode: 'web',
        requestId: 'receipt-request-1',
        correlationId: 'receipt-correlation-1',
        occurredAt: current
      })
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(
      await service.recordDocumentReceipt({
        id: 'receipt-1',
        subjectId: 'subject-1',
        localization,
        kind: 'acknowledged',
        channelCode: 'web',
        requestId: 'receipt-request-1',
        correlationId: 'receipt-correlation-1',
        occurredAt: current
      })
    ).toMatchObject({ ok: true, data: { documentCode: 'terms' } });
  });

  it('accepts multiline legal HTML while preserving exact content hashing', async () => {
    const multilineBase = {
      ...snapshotBase,
      bodyHtml: '<p>First line</p>\n\t<p>Second line</p>'
    };
    const multiline: ConsentDocumentLocalizationRecord = {
      ...localization,
      ...multilineBase,
      contentHash: computeConsentContentHash(multilineBase)
    };
    const repository = fakeRepository();
    const service = createConsentEvidenceService({
      repository: {
        ...repository,
        async readPublishedDocument() {
          return multiline;
        }
      },
      clock: { now: () => current }
    });
    expect(
      await service.readPublishedDocument({
        documentCode: 'terms' as never,
        locale: 'pl'
      })
    ).toMatchObject({ ok: true, data: { bodyHtml: multilineBase.bodyHtml } });
  });

  it('reads exact published versions and fails closed on corrupt storage', async () => {
    const repository = fakeRepository();
    const service = createConsentEvidenceService({
      repository,
      clock: { now: () => current }
    });
    expect(
      await service.readPublishedDocumentVersion({
        documentCode: 'terms' as never,
        versionLabel: '2026-08-24',
        locale: 'pl'
      })
    ).toMatchObject({ ok: true, data: { versionLabel: '2026-08-24' } });
    expect(
      await service.readPublishedDocumentVersion({
        documentCode: 'terms' as never,
        versionLabel: '',
        locale: 'pl'
      })
    ).toMatchObject({ ok: false, code: 'invalid-input', status: 400 });

    const missing = createConsentEvidenceService({
      repository: {
        ...repository,
        async readPublishedDocumentVersion() {
          return null;
        }
      },
      clock: { now: () => current }
    });
    expect(
      await missing.readPublishedDocumentVersion({
        documentCode: 'terms' as never,
        versionLabel: 'missing',
        locale: 'pl'
      })
    ).toMatchObject({ ok: false, code: 'not-found', status: 404 });

    const corrupt = createConsentEvidenceService({
      repository: {
        ...repository,
        async readPublishedDocumentVersion() {
          return { ...localization, contentHash: 'f'.repeat(64) };
        }
      },
      clock: { now: () => current }
    });
    expect(
      await corrupt.readPublishedDocumentVersion({
        documentCode: 'terms' as never,
        versionLabel: '2026-08-24',
        locale: 'pl'
      })
    ).toMatchObject({ ok: false, code: 'unavailable', status: 503 });
  });

  it('fingerprints operation bounds and controller-owned hold policy independently', () => {
    const exportRequest = {
      identityResolution: identity,
      requestId: 'privacy-export-1',
      maxRecords: 100,
      maxBytes: 100_000
    };
    const canonical = canonicalizeConsentPrivacyRequest(
      'export',
      exportRequest,
      audit
    );
    expect(canonical).toContain('carlinacms:consent-privacy-request:v1\n');
    expect(createHash('sha256').update(canonical).digest('hex')).toMatch(
      /^[a-f0-9]{64}$/u
    );
    expect(
      canonicalizeConsentPrivacyRequest(
        'export',
        { ...exportRequest, maxRecords: 101 },
        audit
      )
    ).not.toBe(canonical);
    const holdRequest = {
      identityResolution: identity,
      requestId: 'privacy-hold-1'
    };
    expect(
      canonicalizeConsentPrivacyRequest(
        'place-legal-hold',
        holdRequest,
        audit,
        'dispute' as never
      )
    ).not.toBe(
      canonicalizeConsentPrivacyRequest(
        'place-legal-hold',
        holdRequest,
        audit,
        'statutory' as never
      )
    );
  });

  it('registers consent as a dependent participant and rejects unsupported erasure policy', async () => {
    const composition = createConsentPrivacyParticipantComposition({
      database: {} as ConsentDatabase,
      legalHoldReasonCode: 'legal-dispute' as never
    });
    expect(composition.participant.descriptor).toEqual({
      participantId: 'consent',
      label: 'Consent and legal-document evidence',
      contractVersion: 2,
      dataClasses: ['consent'],
      operations: [
        'export',
        'restrict',
        'anonymize',
        'place-legal-hold',
        'release-legal-hold'
      ]
    });
    expect(composition.registration).toMatchObject({
      anonymizationRole: 'dependent',
      rectificationFieldCodes: []
    });
    expect(() =>
      normalizeDataSubjectRetentionCompositionV2([composition.registration])
    ).toThrow('exactly one identity finalizer');
    expect(
      await composition.participant.anonymize(
        {
          identityResolution: identity,
          requestId: 'privacy-anonymize-without-evidence',
          retainEvidence: false
        },
        audit
      )
    ).toMatchObject({
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['validation']
    });
  });
});
