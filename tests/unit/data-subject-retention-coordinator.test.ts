import { describe, expect, it } from 'vitest';
import {
  dataSubjectRetentionCapability,
  normalizeDataSubjectRetentionCompositionV2,
  type DataSubjectActionEvidenceV2,
  type DataSubjectIdentityResolution,
  type DataSubjectInspectionV2,
  type DataSubjectRetentionParticipantRegistrationV2,
  type DataSubjectRetentionParticipantV2,
  type DataSubjectRetentionReviewTokenCarrierReferenceV2,
  type DataSubjectRectificationField
} from '@carlinacms/core/data-subject-retention';
import { privateDomainBounds } from '@carlinacms/core/private-domain-capabilities';
import { createDataSubjectRetentionCoordinatorV2 } from '@carlinacms/sveltekit/server/data-subject-retention';
import { dataSubjectRetentionAuditContextFromOperation } from '@carlinacms/sveltekit/server/privacy-audit';
import { issueDataSubjectRetentionReviewTokenCarrierV2 } from '@carlinacms/sveltekit/server/privacy-review-token';

const identity = (
  correlationId = 'retention-correlation'
): DataSubjectIdentityResolution => ({
  requestedSubjectId: 'subject-1',
  canonicalSubjectId: 'subject-1',
  memberSubjectIds: Object.freeze(['subject-1']),
  familyCommitment: 'a'.repeat(privateDomainBounds.familyCommitmentCharacters),
  canonicalState: 'active',
  canonicalVersion: 3,
  correlationId
});

const audit = dataSubjectRetentionAuditContextFromOperation(
  {
    surface: 'admin',
    principal: {
      kind: 'staff',
      userId: 'staff-1',
      isAdmin: true,
      canPublish: true,
      ipAddress: '127.0.0.1'
    }
  },
  'audit-correlation'
);

function inspection(
  participantId: string,
  resolved: DataSubjectIdentityResolution,
  overrides: Partial<DataSubjectInspectionV2> = {}
): DataSubjectInspectionV2 {
  return {
    participantId,
    canonicalSubjectId: resolved.canonicalSubjectId,
    canonicalVersion: resolved.canonicalVersion,
    familyCommitment: resolved.familyCommitment,
    correlationId: resolved.correlationId,
    available: true,
    subjectExists: true,
    restricted: false,
    legalHold: false,
    blockerCodes: [],
    ...overrides
  };
}

function action(
  participantId: string,
  resolved: DataSubjectIdentityResolution,
  operation: DataSubjectActionEvidenceV2['operation'],
  requestId: string
): DataSubjectActionEvidenceV2 {
  return {
    participantId,
    requestId,
    operation,
    canonicalSubjectId: resolved.canonicalSubjectId,
    canonicalVersion: resolved.canonicalVersion,
    familyCommitment: resolved.familyCommitment,
    correlationId: resolved.correlationId,
    completed: true,
    outcome: 'completed',
    blockerCodes: []
  };
}

function participant(
  participantId: string,
  calls: string[],
  options: {
    readonly dataClasses?: readonly (
      | 'party'
      | 'booking'
      | 'communication'
      | 'invoice'
      | 'integration'
      | 'audit'
      | 'consent'
    )[];
    readonly operations?: readonly (
      | 'export'
      | 'restrict'
      | 'rectify'
      | 'anonymize'
      | 'redact'
      | 'place-legal-hold'
      | 'release-legal-hold'
    )[];
    readonly role?: 'dependent' | 'identity-finalizer';
    readonly rectificationFieldCodes?: readonly string[];
    readonly inspect?: (
      resolved: DataSubjectIdentityResolution
    ) => Promise<DataSubjectInspectionV2>;
    readonly anonymize?: (
      resolved: DataSubjectIdentityResolution,
      requestId: string,
      carrier: unknown
    ) => Promise<DataSubjectActionEvidenceV2>;
  } = {}
): {
  readonly registration: DataSubjectRetentionParticipantRegistrationV2;
  readonly participant: DataSubjectRetentionParticipantV2;
} {
  const operations =
    options.operations ??
    ([
      'export',
      'restrict',
      'rectify',
      'anonymize',
      'place-legal-hold',
      'release-legal-hold'
    ] as const);
  const value: DataSubjectRetentionParticipantV2 = {
    descriptor: {
      participantId,
      label: participantId,
      contractVersion: 2,
      dataClasses: Object.freeze([...(options.dataClasses ?? ['party'])]),
      operations: Object.freeze([...operations])
    },
    async inspect(context) {
      calls.push(`${participantId}:inspect`);
      return options.inspect
        ? options.inspect(context.identityResolution)
        : inspection(participantId, context.identityResolution);
    },
    async export(request) {
      calls.push(`${participantId}:export`);
      return {
        participantId,
        requestId: request.requestId,
        canonicalSubjectId: request.identityResolution.canonicalSubjectId,
        canonicalVersion: request.identityResolution.canonicalVersion,
        familyCommitment: request.identityResolution.familyCommitment,
        correlationId: request.identityResolution.correlationId,
        records: [],
        truncated: false,
        completed: true,
        outcome: 'completed',
        blockerCodes: []
      };
    },
    async restrict(context) {
      calls.push(`${participantId}:restrict`);
      return action(
        participantId,
        context.identityResolution,
        'restrict',
        context.requestId
      );
    },
    async rectify(request) {
      calls.push(`${participantId}:rectify`);
      return {
        ...action(
          participantId,
          request.identityResolution,
          'rectify',
          request.requestId
        ),
        operation: 'rectify' as const,
        appliedFieldCodes: [...request.fields.map((field) => field.fieldCode)]
      };
    },
    async anonymize(request, _audit, carrier) {
      calls.push(
        `${participantId}:anonymize:${carrier ? 'carrier' : 'no-carrier'}`
      );
      return options.anonymize
        ? options.anonymize(
            request.identityResolution,
            request.requestId,
            carrier
          )
        : action(
            participantId,
            request.identityResolution,
            'anonymize',
            request.requestId
          );
    },
    async redact(context) {
      calls.push(`${participantId}:redact`);
      return action(
        participantId,
        context.identityResolution,
        'redact',
        context.requestId
      );
    },
    async placeLegalHold(context) {
      calls.push(`${participantId}:place-legal-hold`);
      return action(
        participantId,
        context.identityResolution,
        'place-legal-hold',
        context.requestId
      );
    },
    async releaseLegalHold(context) {
      calls.push(`${participantId}:release-legal-hold`);
      return action(
        participantId,
        context.identityResolution,
        'release-legal-hold',
        context.requestId
      );
    }
  };
  return {
    participant: Object.freeze(value),
    registration: Object.freeze({
      participant: value,
      anonymizationRole:
        options.role ??
        (participantId === 'crm' ? 'identity-finalizer' : 'dependent'),
      rectificationFieldCodes: Object.freeze([
        ...(options.rectificationFieldCodes ?? [])
      ])
    })
  };
}

function makeCoordinator(
  calls: string[],
  resolver: (count: number) => DataSubjectIdentityResolution | null = () =>
    identity()
) {
  let count = 0;
  const crm = participant('crm', calls, { role: 'identity-finalizer' });
  const consent = participant('consent', calls, {
    role: 'dependent',
    dataClasses: ['consent']
  });
  const composition = normalizeDataSubjectRetentionCompositionV2([
    consent.registration,
    crm.registration
  ]);
  const identityResolver = {
    async resolveIdentityFamily(request: {
      readonly subjectId: string;
      readonly correlationId: string;
    }) {
      expect(Object.keys(request)).toEqual(['subjectId', 'correlationId']);
      count += 1;
      const value = resolver(count);
      return value
        ? { ok: true as const, value }
        : {
            ok: false as const,
            error: {
              code: 'unavailable' as const,
              retryable: true,
              correlationId: request.correlationId
            }
          };
    }
  };
  return {
    coordinator: createDataSubjectRetentionCoordinatorV2({
      identityResolver,
      composition
    }),
    composition,
    resolverCount: () => count,
    crm,
    consent
  };
}

describe('V2 data-subject retention coordinator', () => {
  it('requires normalized composition provenance and accepts consent descriptors', () => {
    const calls: string[] = [];
    const value = makeCoordinator(calls);
    expect(value.composition.participantSnapshots[0].dataClasses).toEqual([
      'consent'
    ]);
    expect(() =>
      createDataSubjectRetentionCoordinatorV2({
        identityResolver: {
          resolveIdentityFamily: async () => ({
            ok: true as const,
            value: identity()
          })
        },
        composition: Object.freeze({ ...value.composition })
      })
    ).toThrow('construction is invalid');
    expect(dataSubjectRetentionCapability.version).toBe(2);
  });

  it('inspects participants in explicit order and freezes observations/results', async () => {
    const calls: string[] = [];
    const { coordinator } = makeCoordinator(calls);
    const result = await coordinator.inspect(
      {
        subjectId: 'subject-1',
        correlationId: 'retention-correlation'
      },
      'export'
    );
    expect(calls).toEqual(['consent:inspect', 'crm:inspect']);
    expect(result.participantResults.map((item) => item.participantId)).toEqual(
      ['consent', 'crm']
    );
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.coverage)).toBe(true);
    expect(Object.isFrozen(result.participantResults)).toBe(true);
  });

  it('fails closed on resolver failure without calling participants', async () => {
    const calls: string[] = [];
    const { coordinator } = makeCoordinator(calls, () => null);
    const result = await coordinator.restrict(
      {
        subjectId: 'subject-1',
        correlationId: 'retention-correlation',
        requestId: 'request-1'
      },
      audit
    );
    expect(result.identityResolution).toBeNull();
    expect(result.outcome).toBe('unavailable');
    expect(result.unexecutedParticipantIds).toEqual(['consent', 'crm']);
    expect(calls).toEqual([]);
  });

  it('does not mutate when inspection coverage is incomplete or a participant throws', async () => {
    const calls: string[] = [];
    const crm = participant('crm', calls, { role: 'identity-finalizer' });
    const dependent = participant('dependent', calls, {
      role: 'dependent',
      operations: ['export', 'anonymize']
    });
    const composition = normalizeDataSubjectRetentionCompositionV2([
      dependent.registration,
      crm.registration
    ]);
    const coordinator = createDataSubjectRetentionCoordinatorV2({
      composition,
      identityResolver: {
        resolveIdentityFamily: async () => ({
          ok: true as const,
          value: identity()
        })
      }
    });
    const result = await coordinator.restrict(
      {
        subjectId: 'subject-1',
        correlationId: 'retention-correlation',
        requestId: 'request-2'
      },
      audit
    );
    expect(result.completed).toBe(false);
    expect(result.unexecutedParticipantIds).toEqual(['crm', 'dependent']);
    expect(calls.filter((value) => value.endsWith(':restrict'))).toEqual([]);
  });

  it('runs anonymization dependents first and sends the carrier only to the finalizer', async () => {
    const calls: string[] = [];
    const { coordinator } = makeCoordinator(calls);
    const reference: DataSubjectRetentionReviewTokenCarrierReferenceV2 = {
      operation: 'anonymize',
      requestId: 'request-anonymize'
    };
    const carrier = issueDataSubjectRetentionReviewTokenCarrierV2(
      audit,
      reference,
      'a'.repeat(43)
    );
    const result = await coordinator.anonymize(
      {
        subjectId: 'subject-1',
        correlationId: 'retention-correlation',
        requestId: 'request-anonymize',
        retainEvidence: true
      },
      audit,
      carrier
    );
    expect(result.completed).toBe(true);
    expect(calls).toEqual([
      'consent:inspect',
      'crm:inspect',
      'consent:anonymize:no-carrier',
      'crm:anonymize:carrier'
    ]);
    expect(Object.isFrozen(result.evidence)).toBe(true);
  });

  it('rejects a stale anonymization version before inspecting or mutating participants', async () => {
    const calls: string[] = [];
    const { coordinator } = makeCoordinator(calls);
    const carrier = issueDataSubjectRetentionReviewTokenCarrierV2(
      audit,
      { operation: 'anonymize', requestId: 'request-stale' },
      'c'.repeat(43)
    );
    await expect(
      coordinator.anonymize(
        {
          subjectId: 'subject-1',
          correlationId: 'retention-correlation',
          requestId: 'request-stale',
          expectedCanonicalVersion: 4,
          retainEvidence: true
        },
        audit,
        carrier
      )
    ).rejects.toThrow('request is stale');
    expect(calls).toEqual([]);
  });

  it('routes rectification only to field owners without unexpected coverage participants', async () => {
    const calls: string[] = [];
    const consent = participant('consent', calls, {
      role: 'dependent',
      dataClasses: ['consent']
    });
    const crm = participant('crm', calls, {
      role: 'identity-finalizer',
      rectificationFieldCodes: ['crm.locale']
    });
    const composition = normalizeDataSubjectRetentionCompositionV2([
      consent.registration,
      crm.registration
    ]);
    const coordinator = createDataSubjectRetentionCoordinatorV2({
      composition,
      identityResolver: {
        resolveIdentityFamily: async () => ({
          ok: true as const,
          value: identity()
        })
      }
    });
    const result = await coordinator.rectify(
      {
        subjectId: 'subject-1',
        correlationId: 'retention-correlation',
        requestId: 'request-rectify-owner',
        fields: [{ fieldCode: 'crm.locale', value: 'pl' }]
      },
      audit
    );
    expect(result.completed).toBe(true);
    expect(result.coverage.unexpectedParticipantIds).toEqual([]);
    expect(calls.filter((value) => value.endsWith(':inspect'))).toEqual([
      'crm:inspect'
    ]);
    expect(calls.filter((value) => value.endsWith(':rectify'))).toEqual([
      'crm:rectify'
    ]);
  });

  it('rejects cyclic, custom-prototype, and overlong rectification values before participant calls', async () => {
    const cases: readonly {
      readonly fieldCode: string;
      readonly value: unknown;
    }[] = (() => {
      const cyclic: { self?: unknown } = {};
      cyclic.self = cyclic;
      const customPrototype = Object.create({ unsafe: true });
      customPrototype.value = 'x';
      return [
        { fieldCode: 'crm.locale', value: cyclic },
        { fieldCode: 'crm.locale', value: customPrototype },
        { fieldCode: 'crm.locale', value: 'x'.repeat(4_097) }
      ];
    })();
    for (const [index, field] of cases.entries()) {
      const calls: string[] = [];
      const { coordinator } = makeCoordinator(calls);
      await expect(
        coordinator.rectify(
          {
            subjectId: 'subject-1',
            correlationId: 'retention-correlation',
            requestId: `request-invalid-json-${index}`,
            // These malformed JSON values deliberately cross the typed request boundary.
            fields: [field as DataSubjectRectificationField]
          },
          audit
        )
      ).rejects.toThrow('request is invalid');
      expect(calls).toEqual([]);
    }
  });

  it('skips finalization after identity drift or dependent failure', async () => {
    const calls: string[] = [];
    const value = makeCoordinator(calls, (count) =>
      count === 1
        ? identity()
        : {
            ...identity(),
            canonicalVersion: 4,
            familyCommitment: 'b'.repeat(
              privateDomainBounds.familyCommitmentCharacters
            )
          }
    );
    const carrier = issueDataSubjectRetentionReviewTokenCarrierV2(
      audit,
      { operation: 'anonymize', requestId: 'request-drift' },
      'b'.repeat(43)
    );
    const result = await value.coordinator.anonymize(
      {
        subjectId: 'subject-1',
        correlationId: 'retention-correlation',
        requestId: 'request-drift',
        retainEvidence: false
      },
      audit,
      carrier
    );
    expect(result.completed).toBe(false);
    expect(result.unexecutedParticipantIds).toContain('crm');
    expect(calls).not.toContain('crm:anonymize:carrier');
    await expect(
      value.coordinator.anonymize(
        {
          subjectId: 'subject-1',
          correlationId: 'retention-correlation',
          requestId: 'request-counterfeit',
          retainEvidence: false
        },
        audit
      )
    ).rejects.toThrow('review carrier is invalid');
  });

  it('does not finalize when a dependent returns forbidden requested-subject evidence', async () => {
    const calls: string[] = [];
    const consent = participant('consent', calls, {
      role: 'dependent',
      anonymize: async (resolved, requestId) =>
        ({
          ...action('consent', resolved, 'anonymize', requestId),
          subjectId: 'forged-requested-id'
        }) as never
    });
    const crm = participant('crm', calls, { role: 'identity-finalizer' });
    const composition = normalizeDataSubjectRetentionCompositionV2([
      consent.registration,
      crm.registration
    ]);
    const coordinator = createDataSubjectRetentionCoordinatorV2({
      composition,
      identityResolver: {
        resolveIdentityFamily: async () => ({
          ok: true as const,
          value: identity()
        })
      }
    });
    const carrier = issueDataSubjectRetentionReviewTokenCarrierV2(
      audit,
      { operation: 'anonymize', requestId: 'request-forged-evidence' },
      'd'.repeat(43)
    );
    const result = await coordinator.anonymize(
      {
        subjectId: 'subject-1',
        correlationId: 'retention-correlation',
        requestId: 'request-forged-evidence',
        retainEvidence: true
      },
      audit,
      carrier
    );
    expect(result.completed).toBe(false);
    expect(calls).toContain('consent:anonymize:no-carrier');
    expect(calls).not.toContain('crm:anonymize:carrier');
  });

  it('rejects untrusted audit and invalid/unowned rectification before participant calls', async () => {
    const calls: string[] = [];
    const { coordinator } = makeCoordinator(calls);
    await expect(
      coordinator.export(
        {
          subjectId: 'subject-1',
          correlationId: 'retention-correlation',
          requestId: 'request-export',
          maxRecords: 10,
          maxBytes: 10_000
        },
        {
          surface: 'admin',
          actorId: 'forged',
          auditCorrelationId: 'forged'
        } as never
      )
    ).rejects.toThrow('not trusted');
    await expect(
      coordinator.rectify(
        {
          subjectId: 'subject-1',
          correlationId: 'retention-correlation',
          requestId: 'request-rectify',
          fields: [{ fieldCode: 'unowned.field', value: 'x' }]
        },
        audit
      )
    ).rejects.toThrow('not owned');
    expect(calls).toEqual([]);
  });
});
