import { describe, expect, it } from 'vitest';
import { evaluateConsentControllerReadiness } from '@carlinacms/module-consent/server/controller-readiness';
import type {
  ConsentCatalogueAdminLocalization,
  ConsentCatalogueAdminSnapshot,
  ConsentControllerReadinessInput,
  ConsentDocumentRecord,
  ConsentDocumentVersionRecord,
  ConsentPreferencePolicy,
  ConsentPurposeRecord
} from '@carlinacms/module-consent/server/contracts';
import type { ConsentCatalogueCode } from '@carlinacms/module-consent/types';

const fixtureCatalogueCode = (value: string): ConsentCatalogueCode =>
  value as ConsentCatalogueCode;

const at = new Date('2026-08-25T12:00:00.000Z');
const publishedAt = new Date('2026-08-01T12:00:00.000Z');
const policy = {
  policyVersion: 'optional-v1',
  publicProtocolId: 'consent.preference.replace',
  optionalPurposes: [
    {
      purposeCode: fixtureCatalogueCode('analytics'),
      expectedPolicyCode: fixtureCatalogueCode('analytics-v1'),
      legalBasis: 'consent',
      noticeDocumentCode: fixtureCatalogueCode('analytics-notice'),
      retentionPolicyCode: fixtureCatalogueCode('default'),
      providerGateIds: ['analytics-gate']
    }
  ]
} satisfies ConsentPreferencePolicy;

const document = {
  id: 'document-analytics',
  code: fixtureCatalogueCode('analytics-notice'),
  kind: 'purpose-notice',
  enabled: true,
  lockVersion: 1,
  createdAt: at,
  updatedAt: at
} satisfies ConsentDocumentRecord;
const version = {
  id: 'version-analytics-1',
  documentId: document.id,
  versionLabel: '2026.08',
  state: 'published',
  effectiveAt: null,
  publishedAt,
  publishedBy: 'admin',
  lockVersion: 1,
  createdAt: at,
  updatedAt: at
} satisfies ConsentDocumentVersionRecord;
const localization = (locale: string): ConsentCatalogueAdminLocalization => ({
  id: `localization-${locale}`,
  versionId: version.id,
  documentCode: document.code,
  versionLabel: version.versionLabel,
  locale,
  title: 'Notice',
  bodyHtml: '<p>Notice</p>',
  lockVersion: 1,
  createdAt: at,
  updatedAt: at
});
const purpose = {
  id: 'purpose-analytics',
  code: fixtureCatalogueCode('analytics'),
  categoryCode: fixtureCatalogueCode('measurement'),
  policyCode: fixtureCatalogueCode('analytics-v1'),
  labelMessageKey: 'consent.analytics.label',
  descriptionMessageKey: null,
  active: true,
  sortOrder: 1,
  lockVersion: 1,
  createdAt: at,
  updatedAt: at
} satisfies ConsentPurposeRecord;

const catalogue = (
  overrides: Partial<ConsentCatalogueAdminSnapshot> = {}
): ConsentCatalogueAdminSnapshot => ({
  documents: [document],
  versions: [version],
  localizations: [localization('en'), localization('pl')],
  purposes: [purpose],
  ...overrides
});

const input = (
  overrides: Partial<ConsentControllerReadinessInput> = {}
): ConsentControllerReadinessInput => ({
  policy,
  activeLocales: ['en', 'pl'],
  catalogue: catalogue(),
  providerGateBindings: [
    { gateId: 'analytics-gate', purposeCode: fixtureCatalogueCode('analytics') }
  ],
  presentationReady: true,
  at,
  ...overrides
});

describe('Consent controller readiness', () => {
  it('accepts a complete optional policy without exposing catalogue content', () => {
    const result = evaluateConsentControllerReadiness(input());
    expect(result).toEqual({
      ready: true,
      mode: 'optional',
      policyVersion: 'optional-v1',
      optionalPurposeCount: 1,
      diagnostics: []
    });
    expect(JSON.stringify(result)).not.toMatch(
      /bodyHtml|contentHash|subject|token/iu
    );
  });

  it('accepts necessary-only mode without activating dormant catalogue purposes', () => {
    const result = evaluateConsentControllerReadiness(
      input({
        policy: {
          policyVersion: 'necessary-only-v1',
          publicProtocolId: 'consent.preference.replace',
          optionalPurposes: []
        },
        providerGateBindings: [],
        catalogue: {
          documents: [],
          versions: [],
          localizations: [],
          purposes: [{ ...purpose, active: true }]
        }
      })
    );
    expect(result).toMatchObject({
      ready: true,
      mode: 'necessary-only',
      policyVersion: 'necessary-only-v1',
      optionalPurposeCount: 0
    });
    expect(result.diagnostics).toEqual([]);
  });

  it('fails closed for malformed policy, locales, presentation, dates, and bindings', () => {
    const result = evaluateConsentControllerReadiness(
      input({
        policy: { policyVersion: 'bad policy', optionalPurposes: [] },
        activeLocales: [],
        presentationReady: false,
        at: new Date('invalid'),
        providerGateBindings: [
          { gateId: 'bad gate', purposeCode: fixtureCatalogueCode('analytics') }
        ]
      })
    );
    expect(result.ready).toBe(false);
    expect(result.mode).toBe('invalid');
    expect(result.diagnostics.map((item) => item.reasonCode)).toEqual(
      expect.arrayContaining([
        'invalid-policy',
        'invalid-active-locales',
        'presentation-not-ready',
        'invalid-evaluation-date',
        'malformed-provider-binding'
      ])
    );
    expect(JSON.stringify(result)).not.toMatch(
      /bodyHtml|contentHash|subject|token/iu
    );
  });

  it('fails closed instead of throwing for a malformed outer input or catalogue', () => {
    expect(() =>
      evaluateConsentControllerReadiness(null as never)
    ).not.toThrow();
    const outer = evaluateConsentControllerReadiness(null as never);
    expect(outer).toMatchObject({ ready: false, mode: 'invalid' });
    expect(outer.diagnostics.map((item) => item.reasonCode)).toEqual(
      expect.arrayContaining([
        'invalid-policy',
        'invalid-active-locales',
        'invalid-presentation',
        'malformed-provider-binding'
      ])
    );

    const malformed = evaluateConsentControllerReadiness(
      input({
        catalogue: {
          ...catalogue(),
          documents: [{ ...document, code: fixtureCatalogueCode('bad code') }]
        }
      })
    );
    expect(malformed.diagnostics.map((item) => item.reasonCode)).toEqual(
      expect.arrayContaining(['invalid-catalogue', 'notice-document-missing'])
    );
  });

  it('requires an exact active purpose, policy code, and one binding per policy gate', () => {
    const result = evaluateConsentControllerReadiness(
      input({
        catalogue: catalogue({
          purposes: [
            {
              ...purpose,
              active: false,
              policyCode: fixtureCatalogueCode('other-policy')
            }
          ]
        }),
        providerGateBindings: []
      })
    );
    expect(result.ready).toBe(false);
    expect(result.diagnostics.map((item) => item.reasonCode)).toEqual(
      expect.arrayContaining([
        'catalogue-purpose-inactive',
        'catalogue-purpose-policy-mismatch',
        'provider-gate-missing'
      ])
    );
  });

  it('rejects missing and duplicate catalogue purpose identities', () => {
    const missing = evaluateConsentControllerReadiness(
      input({
        catalogue: catalogue({ purposes: [] })
      })
    );
    expect(missing.diagnostics).toContainEqual(
      expect.objectContaining({
        reasonCode: 'catalogue-purpose-missing',
        purposeCode: 'analytics'
      })
    );

    const duplicate = evaluateConsentControllerReadiness(
      input({
        catalogue: catalogue({
          purposes: [purpose, { ...purpose, id: 'purpose-analytics-copy' }]
        })
      })
    );
    expect(duplicate.diagnostics).toContainEqual(
      expect.objectContaining({
        reasonCode: 'catalogue-purpose-duplicate',
        purposeCode: 'analytics'
      })
    );
  });

  it('rejects extra, mismatched, and duplicate provider bindings', () => {
    const result = evaluateConsentControllerReadiness(
      input({
        providerGateBindings: [
          {
            gateId: 'analytics-gate',
            purposeCode: fixtureCatalogueCode('other-purpose')
          },
          {
            gateId: 'analytics-gate',
            purposeCode: fixtureCatalogueCode('analytics')
          },
          {
            gateId: 'extra-gate',
            purposeCode: fixtureCatalogueCode('analytics')
          }
        ]
      })
    );
    expect(result.diagnostics.map((item) => item.reasonCode)).toEqual(
      expect.arrayContaining([
        'provider-gate-purpose-mismatch',
        'duplicate-provider-binding',
        'provider-gate-extra'
      ])
    );
  });

  it('chooses one globally current version and never falls back per locale', () => {
    const newer = {
      ...version,
      id: 'version-analytics-2',
      versionLabel: '2026.09',
      effectiveAt: new Date('2026-08-20T00:00:00.000Z')
    };
    const result = evaluateConsentControllerReadiness(
      input({
        catalogue: catalogue({
          versions: [version, newer],
          localizations: [
            {
              ...localization('en'),
              versionId: newer.id,
              versionLabel: newer.versionLabel
            },
            localization('pl')
          ]
        })
      })
    );
    expect(result.ready).toBe(false);
    expect(result.diagnostics).toContainEqual({
      reasonCode: 'notice-localization-missing',
      purposeCode: 'analytics',
      documentCode: 'analytics-notice',
      locale: 'pl'
    });
  });

  it('reports notice document, version, localization, and date failures', () => {
    const missingDocument = evaluateConsentControllerReadiness(
      input({ catalogue: catalogue({ documents: [] }) })
    );
    expect(missingDocument.diagnostics).toContainEqual(
      expect.objectContaining({ reasonCode: 'notice-document-missing' })
    );

    const duplicateDocument = evaluateConsentControllerReadiness(
      input({
        catalogue: catalogue({
          documents: [document, { ...document, id: 'document-analytics-copy' }]
        })
      })
    );
    expect(duplicateDocument.diagnostics).toContainEqual(
      expect.objectContaining({ reasonCode: 'notice-document-duplicate' })
    );

    const disabled = evaluateConsentControllerReadiness(
      input({
        catalogue: catalogue({ documents: [{ ...document, enabled: false }] })
      })
    );
    expect(disabled.diagnostics).toContainEqual(
      expect.objectContaining({ reasonCode: 'notice-document-disabled' })
    );

    const missingLocale = evaluateConsentControllerReadiness(
      input({ catalogue: catalogue({ localizations: [localization('en')] }) })
    );
    expect(missingLocale.diagnostics).toContainEqual(
      expect.objectContaining({
        reasonCode: 'notice-localization-missing',
        locale: 'pl'
      })
    );

    const invalidDate = evaluateConsentControllerReadiness(
      input({
        catalogue: catalogue({
          versions: [{ ...version, publishedAt: new Date('invalid') }]
        })
      })
    );
    expect(invalidDate.diagnostics).toContainEqual(
      expect.objectContaining({ reasonCode: 'notice-version-date-invalid' })
    );

    const noVersion = evaluateConsentControllerReadiness(
      input({ catalogue: catalogue({ versions: [] }) })
    );
    expect(noVersion.diagnostics).toContainEqual(
      expect.objectContaining({ reasonCode: 'notice-version-missing' })
    );

    const futureVersion = evaluateConsentControllerReadiness(
      input({
        catalogue: catalogue({
          versions: [
            { ...version, publishedAt: new Date('2026-09-01T00:00:00.000Z') }
          ]
        })
      })
    );
    expect(futureVersion.diagnostics).toContainEqual(
      expect.objectContaining({ reasonCode: 'notice-version-not-current' })
    );

    const duplicateLocale = evaluateConsentControllerReadiness(
      input({
        catalogue: catalogue({
          localizations: [
            localization('en'),
            localization('pl'),
            { ...localization('pl'), id: 'localization-pl-copy' }
          ]
        })
      })
    );
    expect(duplicateLocale.diagnostics).toContainEqual(
      expect.objectContaining({
        reasonCode: 'notice-localization-duplicate',
        locale: 'pl'
      })
    );

    const mismatchedLocale = evaluateConsentControllerReadiness(
      input({
        catalogue: catalogue({
          localizations: [
            localization('en'),
            {
              ...localization('pl'),
              documentCode: fixtureCatalogueCode('other-notice')
            }
          ]
        })
      })
    );
    expect(mismatchedLocale.diagnostics).toContainEqual(
      expect.objectContaining({
        reasonCode: 'notice-localization-mismatch',
        locale: 'pl'
      })
    );
  });

  it('is deterministic, deeply frozen, and bounds diagnostics', () => {
    const manyPurposes = Array.from({ length: 80 }, (_, index) => ({
      purposeCode: fixtureCatalogueCode(`purpose-${index}`),
      expectedPolicyCode: fixtureCatalogueCode('policy-v1'),
      legalBasis: 'consent' as const,
      noticeDocumentCode: fixtureCatalogueCode(`notice-${index}`),
      retentionPolicyCode: fixtureCatalogueCode('default'),
      providerGateIds: [`gate-${index}`]
    })) satisfies ConsentPreferencePolicy['optionalPurposes'];
    const largePolicy = {
      ...policy,
      optionalPurposes: manyPurposes
    } satisfies ConsentPreferencePolicy;
    const first = evaluateConsentControllerReadiness(
      input({ policy: largePolicy, providerGateBindings: [] })
    );
    const second = evaluateConsentControllerReadiness(
      input({ policy: largePolicy, providerGateBindings: [] })
    );
    expect(first).toEqual(second);
    expect(first.diagnostics.length).toBeLessThanOrEqual(64);
    expect(
      first.diagnostics.some(
        (item) => item.reasonCode === 'diagnostics-truncated'
      )
    ).toBe(true);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.diagnostics)).toBe(true);
    expect(Object.isFrozen(first.diagnostics[0])).toBe(true);
  });
});
