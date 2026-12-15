import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { computeCrmIdentityFamilyCommitment } from '@carlinacms/module-crm/server/identity-contracts';
import {
  createCrmPrivacyParticipant,
  createCrmPrivacyParticipantComposition
} from '@carlinacms/module-crm/server/privacy-participant';
import {
  canonicalCrmPrivacyActionRequest,
  canonicalCrmPrivacyAnonymizationRequest,
  canonicalCrmPrivacyExportRequest,
  canonicalCrmPrivacyRectificationRequest,
  CRM_PRIVACY_RECTIFICATION_FIELD_CODES,
  CRM_PRIVACY_REVIEW_TTL_MS,
  isSafeCrmPrivacyExportRecord,
  type CrmPrivacyRepository,
  type CrmPrivacyReviewIssueRequest,
  type CrmPrivacyReviewConsumeRequest
} from '@carlinacms/module-crm/server/privacy-contracts';
import { createCrmPrivacyService } from '@carlinacms/module-crm/server/privacy-service';
import {
  dataSubjectRetentionAuditContextFromOperation,
  dataSubjectRetentionAuditContextFromWorker
} from '@carlinacms/sveltekit/server/privacy-audit';
import { issueDataSubjectRetentionReviewTokenCarrierV2 } from '@carlinacms/sveltekit/server/privacy-review-token';
import type { CrmDatabase } from '@carlinacms/module-crm/server/database';
import type {
  DataSubjectActionEvidenceV2,
  DataSubjectRectificationActionEvidenceV2,
  DataSubjectExportResultV2,
  DataSubjectIdentityResolution,
  DataSubjectInspectionV2
} from '@carlinacms/core/private-domain-capabilities';
import {
  createDataSubjectRetentionRectificationDispatchPlanV2,
  normalizeDataSubjectRetentionCompositionV2
} from '@carlinacms/core/private-domain-capabilities';

const identity: DataSubjectIdentityResolution = (() => {
  const base = {
    requestedSubjectId: 'party-1',
    canonicalSubjectId: 'party-1',
    memberSubjectIds: ['party-1'] as const,
    canonicalState: 'active' as const,
    canonicalVersion: 3,
    correlationId: 'privacy-test-correlation'
  };
  return {
    ...base,
    familyCommitment: computeCrmIdentityFamilyCommitment(base)
  };
})();

const adminOperation = {
  surface: 'admin' as const,
  principal: {
    kind: 'staff' as const,
    userId: 'staff-1',
    isAdmin: true,
    canPublish: true,
    ipAddress: '127.0.0.1'
  }
};
const audit = dataSubjectRetentionAuditContextFromOperation(
  adminOperation,
  'privacy-test-audit'
);
const rectificationFingerprintProtector = Object.freeze({
  async protect(value: string): Promise<string> {
    return createHmac(
      'sha256',
      'crm-privacy-rectification-unit-secret-32-bytes'
    )
      .update(value)
      .digest('hex');
  }
});
const otherAudit = dataSubjectRetentionAuditContextFromOperation(
  {
    ...adminOperation,
    principal: { ...adminOperation.principal, userId: 'staff-2' }
  },
  'privacy-test-audit'
);

function result(requestId: string): DataSubjectExportResultV2 {
  return {
    participantId: 'crm',
    requestId,
    canonicalSubjectId: identity.canonicalSubjectId,
    canonicalVersion: identity.canonicalVersion,
    familyCommitment: identity.familyCommitment,
    correlationId: identity.correlationId,
    records: [
      {
        recordType: 'crm.party',
        recordId: 'party-1',
        fields: { state: 'active' }
      }
    ],
    truncated: false,
    completed: true,
    outcome: 'completed',
    blockerCodes: []
  };
}

function actionResult(
  requestId: string,
  operation: DataSubjectActionEvidenceV2['operation']
): DataSubjectActionEvidenceV2 {
  return {
    participantId: 'crm',
    requestId,
    operation,
    canonicalSubjectId: identity.canonicalSubjectId,
    canonicalVersion: identity.canonicalVersion,
    familyCommitment: identity.familyCommitment,
    correlationId: identity.correlationId,
    completed: true,
    outcome: 'completed',
    blockerCodes: []
  };
}

function fakeRepository(): CrmPrivacyRepository & {
  issue?: CrmPrivacyReviewIssueRequest;
  anonymizationIssue?: {
    readonly requestHash: string;
    readonly tokenHash: string;
  };
  consumed?: CrmPrivacyReviewConsumeRequest;
  exportCalls?: number;
  actionCreated?: boolean;
} {
  let review:
    | {
        readonly requestId: string;
        readonly requestHash: string;
        readonly tokenHash: string;
        readonly actorId: string;
        readonly auditCorrelationId: string;
        readonly expiresAt: Date;
      }
    | undefined;
  const state: {
    issue?: CrmPrivacyReviewIssueRequest;
    anonymizationIssue?: {
      readonly requestHash: string;
      readonly tokenHash: string;
    };
    consumed?: CrmPrivacyReviewConsumeRequest;
    exportCalls: number;
    actionCreated: boolean;
  } = { exportCalls: 0, actionCreated: false };
  const repository: CrmPrivacyRepository = {
    async inspect(value): Promise<DataSubjectInspectionV2> {
      return {
        participantId: 'crm',
        ...value,
        available: true,
        subjectExists: true,
        subjectVersion: value.canonicalVersion,
        restricted: false,
        legalHold: false,
        blockerCodes: []
      };
    },
    async issueReview(request) {
      if (state.issue) return 'duplicate';
      state.issue = request;
      review = {
        requestId: request.requestId,
        requestHash: request.requestHash,
        tokenHash: request.tokenHash,
        actorId: request.actorId,
        auditCorrelationId: request.auditCorrelationId,
        expiresAt: request.expiresAt
      };
      return 'issued';
    },
    async issueAnonymizationReview(request) {
      if (state.anonymizationIssue) return 'duplicate';
      state.anonymizationIssue = {
        requestHash: request.requestHash,
        tokenHash: request.tokenHash
      };
      return 'issued';
    },
    async consumeReview(request) {
      if (
        !review ||
        review.tokenHash !== request.tokenHash ||
        review.requestHash !== request.requestHash ||
        review.actorId !== request.actorId ||
        review.auditCorrelationId !== request.auditCorrelationId ||
        review.requestId !== request.requestId ||
        review.expiresAt.getTime() <= request.now.getTime()
      ) {
        return 'conflict';
      }
      if (state.consumed) {
        return 'conflict';
      }
      state.consumed = request;
      return 'consumed';
    },
    async export(request) {
      state.exportCalls += 1;
      if (!state.consumed || state.actionCreated) {
        return {
          ...result(request.requestId),
          completed: false,
          outcome: 'blocked',
          records: [],
          blockerCodes: ['conflict']
        };
      }
      state.actionCreated = true;
      return result(request.requestId);
    },
    async restrict(request) {
      return actionResult(request.requestId, 'restrict');
    },
    async placeLegalHold(request) {
      return actionResult(request.requestId, 'place-legal-hold');
    },
    async releaseLegalHold(request) {
      return actionResult(request.requestId, 'release-legal-hold');
    },
    async rectify(request) {
      return {
        ...actionResult(request.requestId, 'rectify'),
        appliedFieldCodes: [...CRM_PRIVACY_RECTIFICATION_FIELD_CODES]
      } as DataSubjectRectificationActionEvidenceV2;
    },
    async anonymize(request) {
      return actionResult(request.requestId, 'anonymize');
    }
  };
  Object.defineProperties(repository, {
    issue: { get: () => state.issue },
    anonymizationIssue: { get: () => state.anonymizationIssue },
    consumed: { get: () => state.consumed },
    exportCalls: { get: () => state.exportCalls },
    actionCreated: { get: () => state.actionCreated }
  });
  return repository as CrmPrivacyRepository & {
    issue?: CrmPrivacyReviewIssueRequest;
    anonymizationIssue?: {
      readonly requestHash: string;
      readonly tokenHash: string;
    };
    consumed?: CrmPrivacyReviewConsumeRequest;
    exportCalls?: number;
    actionCreated?: boolean;
  };
}

describe('CRM privacy participant contract and reviewed export service', () => {
  it('advertises finalization and emits a normalized finalizer registration', async () => {
    const participant = createCrmPrivacyParticipant({
      database: {} as CrmDatabase,
      rectificationFingerprintProtector
    });
    expect(participant.descriptor).toMatchObject({
      participantId: 'crm',
      contractVersion: 2,
      dataClasses: ['party', 'communication'],
      operations: [
        'export',
        'restrict',
        'rectify',
        'anonymize',
        'place-legal-hold',
        'release-legal-hold'
      ]
    });
    expect(CRM_PRIVACY_RECTIFICATION_FIELD_CODES).toEqual([
      'crm.party.preferred-locale'
    ]);
    const unsupported = await participant.anonymize(
      {
        identityResolution: identity,
        requestId: 'privacy-unsupported',
        retainEvidence: false
      },
      audit
    );
    expect(unsupported).toMatchObject({
      operation: 'anonymize',
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['conflict']
    });
    const composition = createCrmPrivacyParticipantComposition({
      database: {} as CrmDatabase,
      rectificationFingerprintProtector
    });
    expect(composition.registration).toMatchObject({
      participant: composition.participant,
      anonymizationRole: 'identity-finalizer',
      rectificationFieldCodes: ['crm.party.preferred-locale']
    });
    expect(
      normalizeDataSubjectRetentionCompositionV2([composition.registration])
    ).toMatchObject({ finalizerParticipantId: 'crm' });
  });

  it('requires a trusted carrier and binds anonymization review fingerprints', async () => {
    const repository = fakeRepository();
    const rawToken = 'privacy-anonymization-review-token-0123456789abcdef';
    const service = createCrmPrivacyService({
      repository,
      clock: { now: () => new Date('2026-08-22T12:00:00.000Z') },
      tokenProvider: { next: () => rawToken },
      hashProvider: {
        hash: (value) => createHash('sha256').update(value).digest('hex')
      }
    });
    const anonymizationBase = {
      ...identity,
      canonicalState: 'restricted' as const
    };
    const request = {
      identityResolution: {
        ...anonymizationBase,
        familyCommitment: computeCrmIdentityFamilyCommitment(anonymizationBase)
      },
      requestId: 'privacy-anonymization-unit',
      expectedCanonicalVersion: identity.canonicalVersion,
      retainEvidence: true
    };
    const prepared = await service.prepareAnonymization(request, audit);
    expect(prepared).toMatchObject({
      ok: true,
      data: { reviewToken: rawToken, retainEvidence: true }
    });
    if (!prepared.ok || !repository.anonymizationIssue)
      throw new Error('Expected anonymization review.');
    expect(repository.anonymizationIssue.requestHash).toBe(
      createHash('sha256')
        .update(canonicalCrmPrivacyAnonymizationRequest(request))
        .digest('hex')
    );
    expect(JSON.stringify(repository.anonymizationIssue)).not.toContain(
      rawToken
    );
    expect(
      await service.confirmAnonymization(request, audit, {
        operation: 'anonymize',
        requestId: request.requestId
      } as never)
    ).toMatchObject({ ok: false, status: 400, code: 'invalid-input' });
    const carrier = issueDataSubjectRetentionReviewTokenCarrierV2(
      audit,
      { operation: 'anonymize', requestId: request.requestId },
      rawToken
    );
    expect(
      await service.confirmAnonymization(request, audit, carrier)
    ).toMatchObject({
      ok: true,
      data: { operation: 'anonymize', completed: true }
    });
    expect(
      await service.prepareAnonymization(
        { ...request, retainEvidence: false },
        audit
      )
    ).toMatchObject({ ok: false, status: 400, code: 'invalid-input' });
  });

  it('domain-separates rectification fingerprints and binds the submitted locale value', () => {
    const request = {
      identityResolution: identity,
      requestId: 'privacy-rectification-unit',
      expectedCanonicalVersion: identity.canonicalVersion,
      fields: [{ fieldCode: 'crm.party.preferred-locale', value: 'en' }]
    } as const;
    expect(canonicalCrmPrivacyRectificationRequest(request)).toContain(
      'crm.party.preferred-locale'
    );
    expect(canonicalCrmPrivacyRectificationRequest(request)).not.toBe(
      canonicalCrmPrivacyActionRequest('restrict', request)
    );
    expect(
      canonicalCrmPrivacyRectificationRequest({
        ...request,
        fields: [{ fieldCode: 'crm.party.preferred-locale', value: 'pl' }]
      })
    ).not.toBe(canonicalCrmPrivacyRectificationRequest(request));
  });

  it('registers and dispatches the CRM-owned rectification field through the core V2 ownership map', () => {
    const participant = createCrmPrivacyParticipant({
      database: {} as CrmDatabase,
      rectificationFingerprintProtector
    });
    const finalizer = {
      descriptor: {
        participantId: 'identity',
        label: 'Identity finalizer',
        contractVersion: 2,
        dataClasses: ['party'] as const,
        operations: ['anonymize'] as const
      },
      inspect: async () => undefined,
      export: async () => undefined,
      restrict: async () => undefined,
      rectify: async () => undefined,
      anonymize: async () => undefined,
      redact: async () => undefined,
      placeLegalHold: async () => undefined,
      releaseLegalHold: async () => undefined
    };
    const composition = normalizeDataSubjectRetentionCompositionV2([
      {
        participant,
        anonymizationRole: 'dependent',
        rectificationFieldCodes: [...CRM_PRIVACY_RECTIFICATION_FIELD_CODES]
      },
      {
        participant: finalizer as never,
        anonymizationRole: 'identity-finalizer',
        rectificationFieldCodes: []
      }
    ]);
    expect(composition.rectificationFieldOwners).toMatchObject({
      'crm.party.preferred-locale': 'crm'
    });
    const plan = createDataSubjectRetentionRectificationDispatchPlanV2(
      composition,
      identity,
      {
        subjectId: identity.requestedSubjectId,
        requestId: 'privacy-rectification-dispatch',
        correlationId: identity.correlationId,
        expectedCanonicalVersion: identity.canonicalVersion,
        fields: [{ fieldCode: 'crm.party.preferred-locale', value: 'pl' }]
      }
    );
    expect(plan.groups).toHaveLength(1);
    expect(plan.groups[0]).toMatchObject({
      participantId: 'crm',
      request: {
        fields: [{ fieldCode: 'crm.party.preferred-locale', value: 'pl' }]
      }
    });
  });

  it('keeps mutation fingerprints operation-separated and exposes only trusted admin service methods', async () => {
    const repository = fakeRepository();
    const service = createCrmPrivacyService({ repository });
    const context = {
      identityResolution: identity,
      requestId: 'privacy-action-unit'
    };
    expect(canonicalCrmPrivacyActionRequest('restrict', context)).not.toBe(
      canonicalCrmPrivacyActionRequest('place-legal-hold', context)
    );
    expect(await service.restrict(context, audit)).toMatchObject({
      ok: true,
      data: { operation: 'restrict', completed: true }
    });
    expect(
      await service.placeLegalHold(
        { ...context, requestId: 'privacy-hold-unit' },
        audit
      )
    ).toMatchObject({
      ok: true,
      data: { operation: 'place-legal-hold', completed: true }
    });
    const cloned = { ...audit };
    expect(
      await service.releaseLegalHold(context, cloned as unknown as typeof audit)
    ).toMatchObject({ ok: false, status: 400, code: 'invalid-input' });
  });

  it('issues a one-time raw token while persisting only exact hashes and confirms once', async () => {
    const repository = fakeRepository();
    const token = 'review-token-only-response-0123456789abcdef0123456789';
    const service = createCrmPrivacyService({
      repository,
      clock: { now: () => new Date('2026-08-22T12:00:00Z') },
      tokenProvider: { next: () => token },
      hashProvider: {
        hash: (value) => createHash('sha256').update(value).digest('hex')
      },
      idFactory: { next: () => 'review-id' }
    });
    const request = {
      identityResolution: identity,
      requestId: 'privacy-export-1',
      maxRecords: 100,
      maxBytes: 100_000
    };
    const prepared = await service.prepareExport(request, audit);
    expect(prepared).toMatchObject({ ok: true, data: { reviewToken: token } });
    if (!prepared.ok || !repository.issue)
      throw new Error('Expected prepared review.');
    expect(repository.issue.tokenHash).toMatch(/^[a-f0-9]{64}$/u);
    expect(repository.issue.tokenHash).not.toBe(token);
    expect(repository.issue.requestHash).toBe(
      createHash('sha256')
        .update(canonicalCrmPrivacyExportRequest(request))
        .digest('hex')
    );
    expect(JSON.stringify(repository.issue)).not.toContain(token);

    const confirmed = await service.confirmExport(
      { ...request, reviewToken: token },
      audit
    );
    expect(confirmed).toMatchObject({
      ok: true,
      data: { completed: true, outcome: 'completed' }
    });
    expect(repository.exportCalls).toBe(1);
    expect(repository.actionCreated).toBe(true);
    const replay = await service.confirmExport(
      { ...request, reviewToken: token },
      audit
    );
    expect(replay).toMatchObject({ ok: false, status: 409, code: 'conflict' });
    expect(repository.exportCalls).toBe(1);
    expect(repository.consumed?.tokenHash).toBe(repository.issue.tokenHash);
  });

  it('fails closed for changed request bounds, actor/token mismatch, and invalid bounds', async () => {
    const repository = fakeRepository();
    const service = createCrmPrivacyService({
      repository,
      clock: { now: () => new Date('2026-08-22T12:00:00Z') },
      tokenProvider: {
        next: () => 'review-token-0123456789abcdef0123456789abcdef'
      },
      idFactory: { next: () => 'review-id' }
    });
    const request = {
      identityResolution: identity,
      requestId: 'privacy-export-2',
      maxRecords: 10,
      maxBytes: 10_000
    };
    await service.prepareExport(request, audit);
    expect(
      await service.confirmExport(
        {
          ...request,
          maxBytes: 11_000,
          reviewToken: 'review-token-0123456789abcdef0123456789abcdef'
        },
        audit
      )
    ).toMatchObject({ ok: false, status: 409, code: 'conflict' });
    expect(
      await service.confirmExport(
        {
          ...request,
          reviewToken: 'wrong-token-0123456789abcdef0123456789abcdef'
        },
        audit
      )
    ).toMatchObject({ ok: false, status: 409, code: 'conflict' });
    expect(
      await service.confirmExport(
        {
          ...request,
          reviewToken: 'review-token-0123456789abcdef0123456789abcdef'
        },
        otherAudit
      )
    ).toMatchObject({ ok: false, status: 409, code: 'conflict' });
    expect(
      await service.prepareExport(
        { ...request, requestId: 'bad', maxRecords: 0 },
        audit
      )
    ).toMatchObject({ ok: false, status: 400, code: 'invalid-input' });
  });

  it('does not export before consumption, and rejects an expired consumed review', async () => {
    const repository = fakeRepository();
    let current = new Date('2026-08-22T12:00:00Z');
    const service = createCrmPrivacyService({
      repository,
      clock: { now: () => current },
      tokenProvider: {
        next: () => 'review-token-expiry-0123456789abcdef0123456789'
      }
    });
    const request = {
      identityResolution: identity,
      requestId: 'privacy-export-expiry',
      maxRecords: 10,
      maxBytes: 10_000
    };
    const direct = await repository.export(
      {
        identityResolution: identity,
        requestId: request.requestId,
        maxRecords: request.maxRecords,
        maxBytes: request.maxBytes
      },
      audit
    );
    expect(direct).toMatchObject({
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['conflict']
    });
    expect(repository.exportCalls).toBe(1);
    await service.prepareExport(request, audit);
    current = new Date(current.getTime() + CRM_PRIVACY_REVIEW_TTL_MS + 1);
    const expired = await service.confirmExport(
      {
        ...request,
        reviewToken: 'review-token-expiry-0123456789abcdef0123456789'
      },
      audit
    );
    expect(expired).toMatchObject({ ok: false, status: 409, code: 'conflict' });
    expect(repository.exportCalls).toBe(1);
  });

  it('rejects structural or cloned audit evidence at administrative review boundaries', async () => {
    const repository = fakeRepository();
    const service = createCrmPrivacyService({ repository });
    const request = {
      identityResolution: identity,
      requestId: 'privacy-forged-audit',
      maxRecords: 10,
      maxBytes: 10_000
    };
    const forged = {
      surface: 'admin' as const,
      actorId: 'staff-1',
      auditCorrelationId: 'privacy-test-audit'
    };
    const cloned = { ...audit };
    expect(
      await service.prepareExport(request, forged as unknown as typeof audit)
    ).toMatchObject({ ok: false, status: 400, code: 'invalid-input' });
    expect(
      await service.prepareExport(request, cloned as unknown as typeof audit)
    ).toMatchObject({ ok: false, status: 400, code: 'invalid-input' });
    const worker = dataSubjectRetentionAuditContextFromWorker(
      'staff-1',
      'privacy-worker-audit'
    );
    expect(await service.prepareExport(request, worker)).toMatchObject({
      ok: false,
      status: 400,
      code: 'invalid-input'
    });
  });

  it('does not classify lookup/source/audit material as safe export fields', () => {
    expect(
      isSafeCrmPrivacyExportRecord({
        recordType: 'crm.party',
        recordId: 'party-1',
        fields: { display: 'Alice' }
      })
    ).toBe(true);
    expect(
      isSafeCrmPrivacyExportRecord({
        recordType: 'crm.contact',
        recordId: 'contact-1',
        fields: { lookupKey: 'opaque' }
      })
    ).toBe(false);
    expect(
      isSafeCrmPrivacyExportRecord({
        recordType: 'crm.source',
        recordId: 'source-1',
        fields: { sourceKey: 'provider-secret' }
      })
    ).toBe(false);
  });
});
