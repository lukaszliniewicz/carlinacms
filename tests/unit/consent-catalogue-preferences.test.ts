import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  canonicalizeConsentPreferenceRequest,
  computeConsentContentHash,
  type ConsentCatalogueRepository,
  type ConsentDocumentLocalizationRecord,
  type ConsentDocumentRecord,
  type ConsentDocumentVersionRecord,
  type ConsentPreferenceRepository,
  type ConsentPurposeRecord,
  type ConsentSubjectRecord
} from '@carlinacms/module-consent/server/contracts';
import { createConsentCatalogueService } from '@carlinacms/module-consent/server/catalogue-service';
import {
  createConsentPreferenceService,
  validateConsentPreferencePolicy
} from '@carlinacms/module-consent/server/preference-service';

const at = new Date('2026-08-24T12:00:00.000Z');
const document: ConsentDocumentRecord = {
  id: 'doc-1',
  code: 'analytics-notice' as never,
  kind: 'purpose-notice',
  enabled: true,
  lockVersion: 1,
  createdAt: at,
  updatedAt: at
};
const version: ConsentDocumentVersionRecord = {
  id: 'version-1',
  documentId: document.id,
  versionLabel: '2026-08',
  state: 'draft',
  effectiveAt: null,
  publishedAt: null,
  publishedBy: null,
  lockVersion: 1,
  createdAt: at,
  updatedAt: at
};
const localizationBase = {
  documentCode: document.code,
  versionLabel: version.versionLabel,
  locale: 'pl',
  title: 'Analityka',
  bodyHtml: '<p>Treść sprawdzona przez administratora.</p>'
};
const localization: ConsentDocumentLocalizationRecord = {
  id: 'loc-1',
  versionId: version.id,
  ...localizationBase,
  contentHash: computeConsentContentHash(localizationBase),
  lockVersion: 1,
  createdAt: at,
  updatedAt: at
};
const purpose: ConsentPurposeRecord = {
  id: 'purpose-analytics',
  code: 'analytics' as never,
  categoryCode: 'measurement' as never,
  policyCode: 'optional-consent' as never,
  labelMessageKey: 'consent.analytics.label',
  descriptionMessageKey: 'consent.analytics.description',
  active: true,
  sortOrder: 10,
  lockVersion: 1,
  createdAt: at,
  updatedAt: at
};
const subject: ConsentSubjectRecord = {
  id: 'guest-1',
  tokenHash: 'a'.repeat(64),
  tokenKeyId: 'token-key',
  partyId: null,
  state: 'active',
  lockVersion: 1,
  createdAt: at,
  updatedAt: at
};
const policy = {
  policyVersion: '2026-08',
  publicProtocolId: 'consent.preference.replace',
  optionalPurposes: [
    {
      purposeCode: 'analytics' as never,
      expectedPolicyCode: 'optional-consent' as never,
      legalBasis: 'consent' as const,
      noticeDocumentCode: 'analytics-notice' as never,
      retentionPolicyCode: 'consent-evidence-24m' as never,
      providerGateIds: ['analytics-provider']
    }
  ]
};
const commandContext = {
  correlationId: 'correlation-preference-1',
  channelCode: 'web'
} as const;
const presentedNotice = {
  documentCode: document.code,
  versionLabel: version.versionLabel,
  locale: localization.locale
} as const;
const preferenceDecision = (granted: boolean) => ({
  purposeCode: purpose.code,
  granted,
  presentedNotice
});

function catalogueRepository(): ConsentCatalogueRepository {
  return {
    async listCatalogue() {
      return {
        documents: [document],
        versions: [version],
        localizations: [localization],
        purposes: [purpose]
      };
    },
    async readDocument() {
      return document;
    },
    async writeDocument() {
      return document;
    },
    async createDraftVersion() {
      return version;
    },
    async writeDraftLocalization() {
      return localization;
    },
    async publishVersion() {
      return {
        ...version,
        state: 'published',
        publishedAt: at,
        publishedBy: 'staff',
        lockVersion: 2
      };
    },
    async retireVersion() {
      return {
        ...version,
        state: 'retired',
        publishedAt: at,
        publishedBy: 'staff',
        lockVersion: 3
      };
    },
    async writePurpose() {
      return purpose;
    }
  };
}

describe('Consent catalogue and optional-preference services', () => {
  it('makes the trusted-sanitized HTML and publish snapshot boundary explicit', async () => {
    const service = createConsentCatalogueService({
      repository: catalogueRepository()
    });
    expect(
      await service.writeDraftLocalization(version.id, {
        id: localization.id,
        locale: 'pl',
        title: localization.title,
        bodyHtml: localization.bodyHtml,
        expectedLockVersion: 1
      })
    ).toMatchObject({
      ok: true,
      data: { contentHash: localization.contentHash }
    });
    expect(
      await service.publishVersion({
        versionId: version.id,
        actorId: 'staff',
        expectedLockVersion: 1,
        localizations: [
          {
            id: localization.id,
            locale: localization.locale,
            title: localization.title,
            bodyHtml: localization.bodyHtml,
            expectedLockVersion: 1
          }
        ]
      })
    ).toMatchObject({ ok: true, data: { state: 'published' } });
    expect(
      await service.publishVersion({
        versionId: version.id,
        actorId: 'staff',
        expectedLockVersion: 1,
        localizations: []
      })
    ).toMatchObject({ ok: false, code: 'invalid-input' });
  });

  it('validates optimistic-lock inputs and maps catalogue storage failure to unavailable', async () => {
    const service = createConsentCatalogueService({
      repository: {
        ...catalogueRepository(),
        async writeDocument() {
          throw new Error('database unavailable');
        }
      }
    });
    expect(
      await service.writeDocument({
        id: 'doc-1',
        code: 'analytics-notice' as never,
        kind: 'purpose-notice',
        enabled: true,
        expectedLockVersion: 0
      })
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(
      await service.writeDocument({
        id: 'doc-1',
        code: 'analytics-notice' as never,
        kind: 'purpose-notice',
        enabled: true,
        expectedLockVersion: 1
      })
    ).toMatchObject({ ok: false, code: 'unavailable' });
  });

  it('rejects duplicate purpose or provider-gate ownership and permits necessary-only policy', () => {
    expect(validateConsentPreferencePolicy(policy)).toBe(true);
    expect(
      validateConsentPreferencePolicy({
        ...policy,
        optionalPurposes: [
          ...policy.optionalPurposes,
          policy.optionalPurposes[0]
        ]
      })
    ).toBe(false);
    expect(
      validateConsentPreferencePolicy({
        ...policy,
        optionalPurposes: [
          policy.optionalPurposes[0],
          { ...policy.optionalPurposes[0], purposeCode: 'marketing' as never }
        ]
      })
    ).toBe(false);
    expect(
      validateConsentPreferencePolicy({
        policyVersion: 'necessary-only',
        publicProtocolId: 'consent.preference.replace',
        optionalPurposes: []
      })
    ).toBe(true);
    expect(
      validateConsentPreferencePolicy({
        ...policy,
        optionalPurposes: [
          { ...policy.optionalPurposes[0], legalBasis: 'contract-performance' }
        ]
      })
    ).toBe(false);
  });

  it('requires the exact complete purpose set and never creates consent from omission', async () => {
    const calls: unknown[] = [];
    const repository: ConsentPreferenceRepository = {
      async readSubjectByProtectedToken() {
        return subject;
      },
      async verifyPreferenceHandoff() {
        return true;
      },
      async readPublicCatalogue() {
        return {
          policyVersion: policy.policyVersion,
          locale: 'pl',
          purposes: []
        };
      },
      async replaceOptionalPreferences(request, _policy, requestHash) {
        calls.push({ request, requestHash });
        return {
          outcome: 'created',
          action: {
            id: '11111111-1111-4111-8111-111111111111',
            handoffProofId: '11111111-1111-4111-8111-111111111111',
            requestId: '11111111-1111-4111-8111-111111111111',
            requestHash,
            subjectId: subject.id,
            protocolId: policy.publicProtocolId,
            correlationId: request.correlationId,
            policyVersion: request.policyVersion,
            locale: request.locale,
            channelCode: request.channelCode,
            occurredAt: at,
            createdAt: at
          }
        };
      }
    };
    const service = createConsentPreferenceService({
      repository,
      policy,
      clock: { now: () => at }
    });
    const base = {
      protectedToken: {
        tokenHash: subject.tokenHash!,
        tokenKeyId: subject.tokenKeyId!
      },
      policyVersion: policy.policyVersion,
      locale: 'pl'
    };
    expect(
      await service.replaceOptionalPreferences(
        { ...base, decisions: [] },
        commandContext
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(
      await service.replaceOptionalPreferences(
        { ...base, decisions: [preferenceDecision(false)] },
        commandContext
      )
    ).toMatchObject({ ok: true });
    expect(
      await service.replaceOptionalPreferences(
        {
          ...base,
          decisions: [
            {
              ...preferenceDecision(false),
              presentedNotice: {
                ...presentedNotice,
                documentCode: 'wrong-notice' as never
              }
            }
          ]
        },
        commandContext
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(
      await service.replaceOptionalPreferences(
        {
          ...base,
          decisions: [preferenceDecision(false)],
          occurredAt: new Date('1999-01-01T00:00:00.000Z')
        } as never,
        commandContext
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(
      await service.replaceOptionalPreferences(
        {
          ...base,
          decisions: [preferenceDecision(false)],
          correlationId: 'caller-selected-correlation'
        } as never,
        commandContext
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(
      await service.replaceOptionalPreferences(
        {
          ...base,
          decisions: [preferenceDecision(false)],
          requestId: 'caller-selected-request-id'
        } as never,
        commandContext
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(
      await service.replaceOptionalPreferences(
        {
          ...base,
          decisions: [{ purposeCode: purpose.code, granted: false }],
          channelCode: 'admin'
        } as never,
        commandContext
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(calls).toHaveLength(1);
  });

  it('returns a redacted confirmation and fingerprints the normalized policy contract', async () => {
    const seen = new Map<string, string>();
    const repository: ConsentPreferenceRepository = {
      async readSubjectByProtectedToken() {
        return subject;
      },
      async verifyPreferenceHandoff() {
        return true;
      },
      async readPublicCatalogue() {
        return {
          policyVersion: policy.policyVersion,
          locale: 'pl',
          purposes: []
        };
      },
      async replaceOptionalPreferences(request, _policy, requestHash) {
        const previous = seen.get(request.correlationId);
        seen.set(request.correlationId, requestHash);
        return previous && previous !== requestHash
          ? { outcome: 'conflict' }
          : {
              outcome: previous ? 'replayed' : 'created',
              action: {
                id: '22222222-2222-4222-8222-222222222222',
                handoffProofId: '22222222-2222-4222-8222-222222222222',
                requestId: '22222222-2222-4222-8222-222222222222',
                requestHash,
                subjectId: subject.id,
                policyVersion: request.policyVersion,
                protocolId: policy.publicProtocolId,
                correlationId: request.correlationId,
                locale: request.locale,
                channelCode: 'web',
                occurredAt: at,
                createdAt: at
              }
            };
      }
    };
    const service = createConsentPreferenceService({ repository, policy });
    const request = {
      protectedToken: {
        tokenHash: subject.tokenHash!,
        tokenKeyId: subject.tokenKeyId!
      },
      policyVersion: policy.policyVersion,
      locale: 'pl',
      decisions: [preferenceDecision(true)]
    };
    const context = {
      correlationId: 'correlation-request-1',
      channelCode: 'web' as const
    };
    expect(
      await service.replaceOptionalPreferences(request, context)
    ).toMatchObject({ ok: true, replayed: false });
    expect(
      await service.replaceOptionalPreferences(request, context)
    ).toMatchObject({
      ok: true,
      replayed: true,
      data: {
        policyVersion: policy.policyVersion,
        locale: 'pl',
        selectedPurposeCodes: ['analytics'],
        activeProviderGateIds: ['analytics-provider'],
        proof: {
          id: '22222222-2222-4222-8222-222222222222',
          kind: 'consent-preference-replacement-v1'
        }
      }
    });
    expect(
      JSON.stringify(await service.replaceOptionalPreferences(request, context))
    ).not.toMatch(
      /subjectId|requestId|requestHash|tokenHash|tokenKeyId|correlationId|protocolId|contentHash|localizationId/iu
    );
    expect(
      await service.replaceOptionalPreferences(
        { ...request, locale: 'en' },
        context
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    const changedPresentedVersion = {
      ...request,
      decisions: [
        {
          ...preferenceDecision(true),
          presentedNotice: { ...presentedNotice, versionLabel: '2026-09' }
        }
      ]
    };
    expect(
      await service.replaceOptionalPreferences(changedPresentedVersion, context)
    ).toMatchObject({ ok: false, code: 'conflict' });
    expect(
      canonicalizeConsentPreferenceRequest(request, policy, 'web')
    ).toMatch(/^carlinacms:consent-preference-request:v4\n/u);
    expect(
      canonicalizeConsentPreferenceRequest(
        changedPresentedVersion,
        policy,
        'web'
      )
    ).not.toEqual(canonicalizeConsentPreferenceRequest(request, policy, 'web'));
    expect(
      createHash('sha256').update('redaction-check').digest('hex')
    ).toMatch(/^[a-f0-9]{64}$/u);
  });

  it('validates and forwards one active-first lookup set with replay-compatible fingerprints', async () => {
    const active = { tokenHash: 'b'.repeat(64), tokenKeyId: 'token-active' };
    const legacy = {
      tokenHash: subject.tokenHash!,
      tokenKeyId: subject.tokenKeyId!
    };
    const calls: Array<{
      readonly candidates: readonly (typeof active)[] | undefined;
      readonly requestHash: string;
      readonly acceptedHashes: readonly string[] | undefined;
    }> = [];
    const repository: ConsentPreferenceRepository = {
      async readSubjectByProtectedToken() {
        return subject;
      },
      async verifyPreferenceHandoff() {
        return true;
      },
      async readPublicCatalogue() {
        return {
          policyVersion: policy.policyVersion,
          locale: 'pl',
          purposes: []
        };
      },
      async replaceOptionalPreferences(
        request,
        _configured,
        requestHash,
        acceptedHashes
      ) {
        calls.push({
          candidates: request.protectedTokenCandidates,
          requestHash,
          acceptedHashes
        });
        return {
          outcome: 'created',
          action: {
            id: '25252525-2525-4252-8252-252525252525',
            handoffProofId: '25252525-2525-4252-8252-252525252525',
            requestId: '25252525-2525-4252-8252-252525252525',
            requestHash,
            subjectId: subject.id,
            protocolId: policy.publicProtocolId,
            correlationId: request.correlationId,
            policyVersion: request.policyVersion,
            locale: request.locale,
            channelCode: request.channelCode,
            occurredAt: at,
            createdAt: at
          }
        };
      }
    };
    const service = createConsentPreferenceService({
      repository,
      policy,
      clock: { now: () => at }
    });
    const request = {
      protectedToken: active,
      protectedTokenCandidates: [active, legacy],
      policyVersion: policy.policyVersion,
      locale: 'pl',
      decisions: [preferenceDecision(true)]
    };
    expect(
      await service.replaceOptionalPreferences(request, commandContext)
    ).toMatchObject({ ok: true });
    const expectedHashes = [active, legacy].map((protectedToken) =>
      createHash('sha256')
        .update(
          canonicalizeConsentPreferenceRequest(
            { ...request, protectedToken },
            policy,
            'web'
          ),
          'utf8'
        )
        .digest('hex')
    );
    expect(calls).toEqual([
      {
        candidates: [active, legacy],
        requestHash: expectedHashes[0],
        acceptedHashes: expectedHashes
      }
    ]);

    for (const protectedTokenCandidates of [
      [legacy, active],
      [active, { ...legacy, tokenKeyId: active.tokenKeyId }],
      [active, { ...legacy, tokenHash: active.tokenHash }],
      [
        active,
        legacy,
        { tokenHash: 'c'.repeat(64), tokenKeyId: 'third' },
        { tokenHash: 'd'.repeat(64), tokenKeyId: 'fourth' },
        { tokenHash: 'e'.repeat(64), tokenKeyId: 'fifth' }
      ]
    ]) {
      expect(
        await service.replaceOptionalPreferences(
          {
            ...request,
            protectedTokenCandidates
          },
          commandContext
        )
      ).toMatchObject({ ok: false, code: 'invalid-input' });
    }
    expect(calls).toHaveLength(1);
  });

  it('represents a necessary-only visit as an empty safe catalogue, with no subject creation implied', async () => {
    const calls: unknown[] = [];
    const repository: ConsentPreferenceRepository = {
      async readSubjectByProtectedToken() {
        return null;
      },
      async verifyPreferenceHandoff() {
        return true;
      },
      async readPublicCatalogue(protectedToken, configured, locale) {
        calls.push({ protectedToken, configured, locale });
        return {
          policyVersion: configured.policyVersion,
          locale,
          purposes: []
        };
      },
      async replaceOptionalPreferences() {
        return { outcome: 'conflict' };
      }
    };
    const service = createConsentPreferenceService({
      repository,
      policy: {
        policyVersion: 'necessary-only',
        publicProtocolId: 'consent.preference.replace',
        optionalPurposes: []
      }
    });
    expect(await service.readPublicCatalogue({ locale: 'pl' })).toEqual({
      ok: true,
      status: 200,
      data: { policyVersion: 'necessary-only', locale: 'pl', purposes: [] },
      replayed: false
    });
    expect(calls).toEqual([
      {
        protectedToken: undefined,
        configured: {
          policyVersion: 'necessary-only',
          publicProtocolId: 'consent.preference.replace',
          optionalPurposes: []
        },
        locale: 'pl'
      }
    ]);
    await service.readPublicCatalogue({
      protectedToken: { tokenHash: 'a'.repeat(64), tokenKeyId: 'token-key' },
      locale: 'pl'
    });
    expect(calls[1]).toMatchObject({
      protectedToken: { tokenHash: 'a'.repeat(64), tokenKeyId: 'token-key' }
    });
  });

  it('keeps evidence hashes out of the public notice projection', async () => {
    const publicNotice = {
      documentCode: 'analytics-notice' as never,
      versionLabel: '2026-08',
      locale: 'pl'
    };
    const repository: ConsentPreferenceRepository = {
      async readSubjectByProtectedToken() {
        return null;
      },
      async verifyPreferenceHandoff() {
        return true;
      },
      async readPublicCatalogue() {
        return {
          policyVersion: policy.policyVersion,
          locale: 'pl',
          purposes: [
            {
              purposeCode: purpose.code,
              categoryCode: purpose.categoryCode,
              labelMessageKey: purpose.labelMessageKey,
              descriptionMessageKey: purpose.descriptionMessageKey,
              notice: publicNotice,
              selected: false,
              activeProviderGateIds: []
            }
          ]
        };
      },
      async replaceOptionalPreferences() {
        return { outcome: 'conflict' };
      }
    };
    const result = await createConsentPreferenceService({
      repository,
      policy
    }).readPublicCatalogue({ locale: 'pl' });
    expect(result.ok && result.data.purposes[0]?.notice).toEqual(publicNotice);
    expect(JSON.stringify(result).includes('contentHash')).toBe(false);
  });

  it('rejects necessary-only writes and fingerprints the normalized policy contract', async () => {
    const necessaryOnlyRepository: ConsentPreferenceRepository = {
      async readSubjectByProtectedToken() {
        return null;
      },
      async verifyPreferenceHandoff() {
        return true;
      },
      async readPublicCatalogue() {
        return { policyVersion: 'necessary-only', locale: 'pl', purposes: [] };
      },
      async replaceOptionalPreferences() {
        throw new Error('must not be called');
      }
    };
    const necessaryOnly = createConsentPreferenceService({
      repository: necessaryOnlyRepository,
      policy: {
        policyVersion: 'necessary-only',
        publicProtocolId: 'consent.preference.replace',
        optionalPurposes: []
      }
    });
    expect(
      await necessaryOnly.replaceOptionalPreferences(
        {
          protectedToken: {
            tokenHash: 'a'.repeat(64),
            tokenKeyId: 'token-key'
          },
          policyVersion: 'necessary-only',
          locale: 'pl',
          decisions: []
        },
        { correlationId: 'correlation-request-noop', channelCode: 'web' }
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });

    const hashes = new Map<string, string>();
    const fingerprintRepository: ConsentPreferenceRepository = {
      async readSubjectByProtectedToken() {
        return subject;
      },
      async verifyPreferenceHandoff() {
        return true;
      },
      async readPublicCatalogue() {
        return {
          policyVersion: policy.policyVersion,
          locale: 'pl',
          purposes: []
        };
      },
      async replaceOptionalPreferences(request, _configured, requestHash) {
        const previous = hashes.get(request.correlationId);
        hashes.set(request.correlationId, requestHash);
        return previous && previous !== requestHash
          ? { outcome: 'conflict' as const }
          : {
              outcome: previous ? ('replayed' as const) : ('created' as const),
              action: {
                id: '33333333-3333-4333-8333-333333333333',
                handoffProofId: '33333333-3333-4333-8333-333333333333',
                requestId: '33333333-3333-4333-8333-333333333333',
                requestHash,
                subjectId: subject.id,
                protocolId: policy.publicProtocolId,
                correlationId: request.correlationId,
                policyVersion: policy.policyVersion,
                locale: request.locale,
                channelCode: 'web',
                occurredAt: at,
                createdAt: at
              }
            };
      }
    };
    const first = createConsentPreferenceService({
      repository: fingerprintRepository,
      policy
    });
    const changedPolicy = {
      ...policy,
      optionalPurposes: [
        {
          ...policy.optionalPurposes[0]!,
          retentionPolicyCode: 'consent-evidence-36m' as never
        }
      ]
    };
    const second = createConsentPreferenceService({
      repository: fingerprintRepository,
      policy: changedPolicy
    });
    const request = {
      protectedToken: {
        tokenHash: subject.tokenHash!,
        tokenKeyId: subject.tokenKeyId!
      },
      policyVersion: policy.policyVersion,
      locale: 'pl',
      decisions: [preferenceDecision(true)]
    };
    const context = {
      correlationId: 'correlation-request-policy',
      channelCode: 'web' as const
    };
    expect(
      await first.replaceOptionalPreferences(request, context)
    ).toMatchObject({ ok: true });
    expect(
      await second.replaceOptionalPreferences(request, context)
    ).toMatchObject({ ok: false, code: 'conflict' });
  });
});
