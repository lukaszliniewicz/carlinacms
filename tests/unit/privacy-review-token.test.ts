import { describe, expect, it } from 'vitest';
import {
  dataSubjectRetentionReviewTokenFromCarrierV2,
  DATA_SUBJECT_RETENTION_REVIEW_TOKEN_MAX,
  DATA_SUBJECT_RETENTION_REVIEW_TOKEN_MIN,
  isTrustedDataSubjectRetentionReviewTokenCarrierV2,
  issueDataSubjectRetentionReviewTokenCarrierV2
} from '@carlinacms/sveltekit/server/privacy-review-token';
import type {
  DataSubjectRetentionReviewTokenCarrierReferenceV2,
  TrustedDataSubjectRetentionReviewTokenCarrierV2
} from '@carlinacms/core/private-domain-capabilities';
import {
  dataSubjectRetentionAuditContextFromOperation,
  dataSubjectRetentionAuditContextFromWorker,
  isTrustedDataSubjectRetentionAuditContextV2,
  type OperationContext
} from '@carlinacms/sveltekit/server/privacy-audit';

const adminContext: OperationContext = {
  surface: 'admin',
  principal: {
    kind: 'staff',
    userId: 'staff-reviewer',
    isAdmin: true,
    canPublish: true,
    ipAddress: '198.51.100.20'
  }
};
const adminAudit = dataSubjectRetentionAuditContextFromOperation(
  adminContext,
  'review-audit-correlation'
);

const requestId = 'anonymize-review-request';
const rawToken = 'A'.repeat(DATA_SUBJECT_RETENTION_REVIEW_TOKEN_MIN);
const reference: DataSubjectRetentionReviewTokenCarrierReferenceV2 = {
  operation: 'anonymize',
  requestId
};

describe('server-only data-subject retention review token carrier', () => {
  it('issues a transient non-consuming frozen carrier with a repeatable private token accessor', () => {
    const mutableReference = { ...reference };
    const carrier = issueDataSubjectRetentionReviewTokenCarrierV2(
      adminAudit,
      mutableReference,
      rawToken
    );
    mutableReference.requestId = 'different-request';

    expect(isTrustedDataSubjectRetentionReviewTokenCarrierV2(carrier)).toBe(
      true
    );
    expect(Object.isFrozen(carrier)).toBe(true);
    expect(carrier).toEqual({ operation: 'anonymize', requestId });
    expect(Object.keys(carrier)).toEqual(['operation', 'requestId']);
    expect(JSON.stringify(carrier)).not.toContain(rawToken);
    expect(JSON.stringify(carrier)).not.toContain(
      adminAudit.auditCorrelationId
    );
    expect(JSON.stringify(carrier)).not.toContain(
      adminContext.principal.ipAddress
    );
    expect(dataSubjectRetentionReviewTokenFromCarrierV2(carrier)).toBe(
      rawToken
    );
    expect(dataSubjectRetentionReviewTokenFromCarrierV2(carrier)).toBe(
      rawToken
    );
  });

  it('rejects wrong surfaces, principals, operations, request IDs, and tokens without leaking input', () => {
    const wrongAudits = [
      dataSubjectRetentionAuditContextFromWorker(
        'worker-reviewer',
        'worker-audit'
      ),
      { ...adminAudit },
      JSON.parse(JSON.stringify(adminAudit)),
      {
        surface: 'admin',
        actorId: 'staff-reviewer',
        auditCorrelationId: 'structural-audit'
      }
    ];
    const badReferences: readonly DataSubjectRetentionReviewTokenCarrierReferenceV2[] =
      [
        { operation: 'export' as never, requestId },
        { operation: 'anonymize', requestId: '' },
        { operation: 'anonymize', requestId: ` ${requestId}` },
        { operation: 'anonymize', requestId: 'x'.repeat(129) },
        { operation: 'anonymize', requestId: 'bad\u0000request' }
      ];
    const badTokens = [
      'short',
      'A'.repeat(DATA_SUBJECT_RETENTION_REVIEW_TOKEN_MIN - 1),
      'A'.repeat(DATA_SUBJECT_RETENTION_REVIEW_TOKEN_MAX + 1),
      `${rawToken}!`,
      ` ${rawToken}`
    ];

    for (const audit of wrongAudits) {
      expect(() =>
        issueDataSubjectRetentionReviewTokenCarrierV2(
          audit as never,
          reference,
          rawToken
        )
      ).toThrow(/input is invalid/);
    }
    for (const badReference of badReferences) {
      expect(() =>
        issueDataSubjectRetentionReviewTokenCarrierV2(
          adminAudit,
          badReference,
          rawToken
        )
      ).toThrow(/input is invalid/);
    }
    for (const badToken of badTokens) {
      expect(() =>
        issueDataSubjectRetentionReviewTokenCarrierV2(
          adminAudit,
          reference,
          badToken
        )
      ).toThrow(/input is invalid/);
    }
    expect(() =>
      issueDataSubjectRetentionReviewTokenCarrierV2(
        adminAudit,
        { ...reference, reviewToken: rawToken } as never,
        rawToken
      )
    ).toThrow(/input is invalid/);
    try {
      issueDataSubjectRetentionReviewTokenCarrierV2(
        adminAudit,
        reference,
        `${rawToken}!`
      );
    } catch (error) {
      expect(String(error)).not.toContain(`${rawToken}!`);
    }
  });

  it('does not trust frozen structural clones or expose tokens through invalid access', () => {
    const carrier = issueDataSubjectRetentionReviewTokenCarrierV2(
      adminAudit,
      reference,
      rawToken
    );
    const spreadClone = Object.freeze({ ...carrier });
    const jsonClone = Object.freeze(
      JSON.parse(JSON.stringify(carrier))
    ) as TrustedDataSubjectRetentionReviewTokenCarrierV2;
    const tokenClone = Object.freeze({ ...carrier, token: rawToken });

    for (const counterfeit of [
      spreadClone,
      jsonClone,
      tokenClone,
      null,
      undefined,
      'bad'
    ]) {
      expect(
        isTrustedDataSubjectRetentionReviewTokenCarrierV2(counterfeit)
      ).toBe(false);
      expect(
        dataSubjectRetentionReviewTokenFromCarrierV2(counterfeit)
      ).toBeUndefined();
    }
  });

  it('requires the runtime-branded audit context and snapshots request IDs without invoking getters', () => {
    expect(isTrustedDataSubjectRetentionAuditContextV2(adminAudit)).toBe(true);
    expect(isTrustedDataSubjectRetentionAuditContextV2({ ...adminAudit })).toBe(
      false
    );
    expect(
      isTrustedDataSubjectRetentionAuditContextV2(
        JSON.parse(JSON.stringify(adminAudit))
      )
    ).toBe(false);

    const hostileReference = new Proxy(
      {
        operation: 'anonymize' as const,
        requestId: 'descriptor-request-id'
      },
      {
        get(target, property, receiver) {
          if (property === 'requestId') return 'getter-request-id';
          return Reflect.get(target, property, receiver);
        },
        getPrototypeOf() {
          throw new Error('prototype should not be inspected');
        }
      }
    );
    const carrier = issueDataSubjectRetentionReviewTokenCarrierV2(
      adminAudit,
      hostileReference,
      rawToken
    );
    expect(carrier.requestId).toBe('descriptor-request-id');
    expect(carrier.requestId).not.toBe('getter-request-id');
  });
});
