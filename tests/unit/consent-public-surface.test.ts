import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry
} from '@carlinacms/core/cms-registry';
import {
  consentLocaleMessageKeys,
  consentPreferenceMessageKeys,
  defaultConsentLocaleMessages,
  fallbackConsentLocaleMessages
} from '@carlinacms/module-consent';
import type { ConsentPreferencePolicy } from '@carlinacms/module-consent/server/contracts';
import type { ConsentCatalogueCode } from '@carlinacms/module-consent/types';
import { coreCmsModule } from '@carlinacms/core/core-module';
import {
  consentCmsModule,
  consentPreferenceReplaceOperation
} from '@carlinacms/module-consent';
import {
  CONSENT_PREFERENCE_BROWSER_FORM_FIELDS,
  CONSENT_PREFERENCE_FORM_FIELDS,
  consentPreferenceNoticeFieldName,
  resolveConsentProviderGates
} from '@carlinacms/module-consent/public';
import ConsentPreferenceWidget from '@carlinacms/module-consent/components/ConsentPreferenceWidget.svelte';
import ConsentProviderGate from '@carlinacms/module-consent/components/ConsentProviderGate.svelte';
import {
  createConsentPreferencePublicRuntime,
  parseConsentPreferenceFormIntent
} from '@carlinacms/module-consent/server/public-operation';

// These fixture literals represent catalogue codes already validated at the storage boundary.
const fixtureCatalogueCode = (value: string): ConsentCatalogueCode =>
  value as ConsentCatalogueCode;

const entries = (values: readonly (readonly [string, string])[]) =>
  values.map(([name, value]) => ({ name, value }));
const preferencePolicy = {
  policyVersion: '2026-08',
  publicProtocolId: consentPreferenceReplaceOperation.id,
  optionalPurposes: [
    {
      purposeCode: fixtureCatalogueCode('analytics'),
      expectedPolicyCode: fixtureCatalogueCode('analytics-policy'),
      legalBasis: 'consent',
      noticeDocumentCode: fixtureCatalogueCode('privacy'),
      retentionPolicyCode: fixtureCatalogueCode('consent-retention'),
      providerGateIds: ['analytics']
    },
    {
      purposeCode: fixtureCatalogueCode('marketing'),
      expectedPolicyCode: fixtureCatalogueCode('marketing-policy'),
      legalBasis: 'consent',
      noticeDocumentCode: fixtureCatalogueCode('marketing-notice'),
      retentionPolicyCode: fixtureCatalogueCode('consent-retention'),
      providerGateIds: ['marketing']
    }
  ]
} satisfies ConsentPreferencePolicy;
function noticeEntries(
  purposeCode: string,
  documentCode: string,
  versionLabel = '2026-08',
  locale = 'en'
) {
  return [
    [
      consentPreferenceNoticeFieldName(purposeCode, 'document_code'),
      documentCode
    ],
    [
      consentPreferenceNoticeFieldName(purposeCode, 'version_label'),
      versionLabel
    ],
    [consentPreferenceNoticeFieldName(purposeCode, 'locale'), locale]
  ] as const;
}

describe('Consent public surface', () => {
  it('registers a complete neutral localized preference message namespace', () => {
    const registry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [coreCmsModule, consentCmsModule]
    });
    const namespace = registry.getMessageNamespace('consent.ui');
    expect(namespace?.keys).toEqual(consentLocaleMessageKeys);
    expect(namespace?.defaultMessages).toMatchObject(
      defaultConsentLocaleMessages
    );
    expect(Object.isFrozen(namespace)).toBe(true);
    expect(Object.isFrozen(namespace?.keys)).toBe(true);
    expect(Object.isFrozen(namespace?.defaultMessages)).toBe(true);
    expect(Object.isFrozen(namespace?.defaultMessages?.en)).toBe(true);
    expect(Object.isFrozen(namespace?.defaultMessages?.pl)).toBe(true);
    expect(Object.isFrozen(namespace?.defaultMessages?.de)).toBe(true);
    expect(
      fallbackConsentLocaleMessages('pl')['consent.preferences.title']
    ).toBe('Ustawienia prywatności');
    expect(
      fallbackConsentLocaleMessages('de')['consent.preferences.title']
    ).toBe('Datenschutzeinstellungen');
    expect(fallbackConsentLocaleMessages('fr')).toEqual(
      defaultConsentLocaleMessages.en
    );
    for (const locale of ['en', 'pl', 'de'] as const) {
      expect(
        new Set(Object.keys(defaultConsentLocaleMessages[locale]!)),
        locale
      ).toEqual(new Set(consentLocaleMessageKeys));
    }
    expect(new Set(Object.values(consentPreferenceMessageKeys))).toEqual(
      new Set(consentLocaleMessageKeys)
    );
    expect(Object.isFrozen(consentPreferenceMessageKeys)).toBe(true);
  });

  it('keeps default preference copy neutral and free of legal or provider claims', () => {
    const copy = Object.values(defaultConsentLocaleMessages)
      .flatMap((messages) => Object.values(messages))
      .join(' ');
    expect(copy).not.toMatch(
      /legal basis|data controller|retention|provider|third[- ]party|analytics|marketing|cookie|consent|processing|podstawa prawna|administrator danych|retencj|dostawc|anality|marketing|ciastecz|zgod/iu
    );
  });

  it('registers only the guarded browser-form command for the public audience', () => {
    const registry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [coreCmsModule, consentCmsModule]
    });
    const operation = registry.getOperation(
      consentPreferenceReplaceOperation.id
    )!;
    const consentOperations = registry.operations
      .filter((item) => item.moduleId === 'consent')
      .map((item) => {
        const { policy } = item;
        if (!policy)
          throw new Error(
            `Consent operation ${item.id} must declare a policy.`
          );
        return { ...item, policy };
      });
    expect(
      consentOperations.filter((item) =>
        item.policy.audiences.includes('public-protocol')
      )
    ).toEqual([operation]);
    expect(
      consentOperations
        .filter((item) => item.id !== consentPreferenceReplaceOperation.id)
        .every(
          (item) =>
            item.policy.audiences.length === 2 &&
            item.policy.audiences[0] === 'staff' &&
            item.policy.audiences[1] === 'api' &&
            item.adapters !== undefined &&
            'ui' in item.adapters &&
            'mcp' in item.adapters &&
            !('rest' in item.adapters) &&
            item.adapters.omitted?.rest !== undefined
        )
    ).toBe(true);
    expect(operation.policy).toMatchObject({
      audiences: ['public-protocol'],
      idempotency: 'required',
      sideEffect: 'immediate-live',
      publicProtocol: {
        id: 'consent.preference.replace',
        transport: 'browser-form',
        origin: 'same-origin-required',
        csrf: 'required',
        externalEffects: 'durable-required',
        errorDisclosure: 'field-validation-only',
        browserForm: {
          csrfField: CONSENT_PREFERENCE_BROWSER_FORM_FIELDS.csrf,
          idempotencyKeyField:
            CONSENT_PREFERENCE_BROWSER_FORM_FIELDS.idempotencyKey
        }
      }
    });
  });

  it('parses bounded intent and rejects forged transport or identity fields', () => {
    const parsed = parseConsentPreferenceFormIntent(
      entries([
        [CONSENT_PREFERENCE_FORM_FIELDS.policyVersion, '2026-08'],
        [CONSENT_PREFERENCE_FORM_FIELDS.locale, 'en'],
        [`${CONSENT_PREFERENCE_FORM_FIELDS.purposePrefix}analytics`, 'granted'],
        ...noticeEntries('analytics', 'privacy'),
        ...noticeEntries('marketing', 'marketing-notice'),
        [CONSENT_PREFERENCE_FORM_FIELDS.submitIntent, 'save']
      ]),
      preferencePolicy,
      '2026-08'
    );
    expect(parsed).toEqual({
      ok: true,
      value: {
        policyVersion: '2026-08',
        locale: 'en',
        decisions: [
          {
            purposeCode: 'analytics',
            granted: true,
            presentedNotice: {
              documentCode: 'privacy',
              versionLabel: '2026-08',
              locale: 'en'
            }
          },
          {
            purposeCode: 'marketing',
            granted: false,
            presentedNotice: {
              documentCode: 'marketing-notice',
              versionLabel: '2026-08',
              locale: 'en'
            }
          }
        ]
      }
    });
    expect(
      parseConsentPreferenceFormIntent(
        entries([
          [CONSENT_PREFERENCE_FORM_FIELDS.policyVersion, '2026-08'],
          [CONSENT_PREFERENCE_FORM_FIELDS.locale, 'en'],
          ['correlation_id', 'forged'],
          [CONSENT_PREFERENCE_FORM_FIELDS.submitIntent, 'save']
        ]),
        preferencePolicy
      )
    ).toMatchObject({ ok: false });
    expect(
      parseConsentPreferenceFormIntent(
        entries([
          [CONSENT_PREFERENCE_FORM_FIELDS.policyVersion, '2026-08'],
          [CONSENT_PREFERENCE_FORM_FIELDS.locale, 'en'],
          ['protected_token', 'forged'],
          [CONSENT_PREFERENCE_FORM_FIELDS.submitIntent, 'save']
        ]),
        preferencePolicy
      )
    ).toEqual({
      ok: false,
      fields: { form: 'unknown-field' }
    });
    expect(
      parseConsentPreferenceFormIntent(
        entries([
          [CONSENT_PREFERENCE_FORM_FIELDS.policyVersion, '2026-08'],
          [CONSENT_PREFERENCE_FORM_FIELDS.policyVersion, '2026-08'],
          [CONSENT_PREFERENCE_FORM_FIELDS.locale, 'en'],
          [CONSENT_PREFERENCE_FORM_FIELDS.submitIntent, 'save']
        ]),
        preferencePolicy
      )
    ).toMatchObject({ ok: false });
    expect(
      parseConsentPreferenceFormIntent(
        entries([
          [CONSENT_PREFERENCE_FORM_FIELDS.policyVersion, '2026-08'],
          [CONSENT_PREFERENCE_FORM_FIELDS.locale, 'en'],
          ...noticeEntries('analytics', 'privacy'),
          [CONSENT_PREFERENCE_FORM_FIELDS.submitIntent, 'save']
        ]),
        preferencePolicy
      )
    ).toEqual({ ok: false, fields: { 'notice.marketing': 'invalid' } });
    expect(
      parseConsentPreferenceFormIntent(
        entries([
          [CONSENT_PREFERENCE_FORM_FIELDS.policyVersion, '2026-08'],
          [CONSENT_PREFERENCE_FORM_FIELDS.locale, 'en'],
          ...noticeEntries('analytics', 'wrong-document'),
          ...noticeEntries('marketing', 'marketing-notice'),
          [CONSENT_PREFERENCE_FORM_FIELDS.submitIntent, 'save']
        ]),
        preferencePolicy
      )
    ).toEqual({ ok: false, fields: { 'notice.analytics': 'invalid' } });
    expect(
      parseConsentPreferenceFormIntent(
        entries([
          [CONSENT_PREFERENCE_FORM_FIELDS.policyVersion, '2026-08'],
          [CONSENT_PREFERENCE_FORM_FIELDS.locale, 'en'],
          ...noticeEntries('analytics', 'privacy'),
          [consentPreferenceNoticeFieldName('analytics', 'locale'), 'en'],
          ...noticeEntries('marketing', 'marketing-notice'),
          [CONSENT_PREFERENCE_FORM_FIELDS.submitIntent, 'save']
        ]),
        preferencePolicy
      )
    ).toEqual({
      ok: false,
      fields: {
        [consentPreferenceNoticeFieldName('analytics', 'locale')]: 'duplicate'
      }
    });
  });

  it('makes necessary-only explicit and does not preselect optional purposes', () => {
    const parsed = parseConsentPreferenceFormIntent(
      entries([
        [CONSENT_PREFERENCE_FORM_FIELDS.policyVersion, '2026-08'],
        [CONSENT_PREFERENCE_FORM_FIELDS.locale, 'en'],
        [`${CONSENT_PREFERENCE_FORM_FIELDS.purposePrefix}analytics`, 'granted'],
        ...noticeEntries('analytics', 'privacy'),
        ...noticeEntries('marketing', 'marketing-notice'),
        [CONSENT_PREFERENCE_FORM_FIELDS.submitIntent, 'necessary-only']
      ]),
      preferencePolicy
    );
    expect(parsed).toMatchObject({
      ok: true,
      value: {
        decisions: [
          {
            purposeCode: 'analytics',
            granted: false,
            presentedNotice: {
              documentCode: 'privacy',
              versionLabel: '2026-08',
              locale: 'en'
            }
          },
          {
            purposeCode: 'marketing',
            granted: false,
            presentedNotice: {
              documentCode: 'marketing-notice',
              versionLabel: '2026-08',
              locale: 'en'
            }
          }
        ]
      }
    });
    const { body } = render(ConsentPreferenceWidget, {
      props: {
        catalogue: {
          policyVersion: '2026-08',
          locale: 'en',
          purposes: [
            {
              purposeCode: 'analytics',
              categoryCode: 'analytics',
              labelMessageKey: 'consent.analytics.label',
              descriptionMessageKey: 'consent.analytics.description',
              notice: {
                href: '/en/privacy',
                labelMessageKey: 'consent.notice',
                documentCode: 'privacy',
                versionLabel: '2026-08',
                locale: 'en'
              },
              selected: false
            }
          ]
        },
        form: {
          action: '/en/privacy-settings',
          csrfToken: 'csrf-value',
          idempotencyKey: 'consent-1234'
        },
        links: {
          policy: { href: '/en/privacy', labelMessageKey: 'consent.policy' }
        },
        message: (key: string) => key,
        messageKeys: {
          title: 'consent.title',
          necessaryLegend: 'consent.necessary.legend',
          necessaryLabel: 'consent.necessary.label',
          necessaryDescription: 'consent.necessary.description',
          optionalLegend: 'consent.optional.legend',
          saveChoices: 'consent.save',
          necessaryOnly: 'consent.necessaryOnly',
          linksLabel: 'consent.links'
        }
      }
    });
    expect(body).toContain(
      `name="${CONSENT_PREFERENCE_BROWSER_FORM_FIELDS.csrf}"`
    );
    expect(body).toContain(
      `name="${CONSENT_PREFERENCE_BROWSER_FORM_FIELDS.idempotencyKey}"`
    );
    expect(body).toContain('name="purpose.analytics"');
    expect(body).toContain(
      `name="${consentPreferenceNoticeFieldName('analytics', 'document_code')}" value="privacy"`
    );
    expect(body).toContain(
      `name="${consentPreferenceNoticeFieldName('analytics', 'version_label')}" value="2026-08"`
    );
    expect(body).toContain(
      `name="${consentPreferenceNoticeFieldName('analytics', 'locale')}" value="en"`
    );
    expect(body).not.toMatch(/name="purpose\.analytics"[^>]*checked/u);
    expect(body).toContain('value="necessary-only"');
    expect(body).toContain('value="save"');
  });

  it('keeps provider loaders inert until a confirmed active projection exists', async () => {
    let loaded = 0;
    const gate = {
      id: 'analytics',
      load: async () => {
        loaded += 1;
        return {};
      }
    };
    expect(
      resolveConsentProviderGates({
        gates: { analytics: gate },
        activeGateIds: [],
        confirmed: false
      })
    ).toEqual([]);
    expect(
      resolveConsentProviderGates({
        gates: { analytics: gate },
        activeGateIds: ['analytics'],
        confirmed: false
      })
    ).toEqual([]);
    const active = resolveConsentProviderGates({
      gates: { analytics: gate },
      activeGateIds: ['analytics'],
      confirmed: true
    });
    expect(active).toEqual([gate]);
    expect(
      resolveConsentProviderGates({
        gates: { analytics: gate },
        activeGateIds: ['analytics', 'analytics'],
        confirmed: true
      })
    ).toEqual([gate]);
    await Promise.resolve();
    expect(loaded).toBe(0);
    const { body } = render(ConsentProviderGate, {
      props: {
        gates: { analytics: gate },
        activeGateIds: ['analytics'],
        confirmed: true
      }
    });
    expect(body).toContain('data-consent-provider-gate');
    expect(loaded).toBe(0);
  });

  it('binds service and operation parsing to one validated policy and rejects forged contexts', async () => {
    const policy = {
      policyVersion: '2026-08',
      publicProtocolId: consentPreferenceReplaceOperation.id,
      optionalPurposes: [
        {
          purposeCode: fixtureCatalogueCode('analytics'),
          expectedPolicyCode: fixtureCatalogueCode('analytics-policy'),
          legalBasis: 'consent',
          noticeDocumentCode: fixtureCatalogueCode('privacy'),
          retentionPolicyCode: fixtureCatalogueCode('consent-retention'),
          providerGateIds: ['analytics']
        }
      ]
    } satisfies ConsentPreferencePolicy;
    const runtime = createConsentPreferencePublicRuntime({
      policy,
      repository: {} as never
    });
    expect(runtime.policy).not.toBe(policy);
    expect(Object.isFrozen(runtime.policy.optionalPurposes)).toBe(true);
    expect(() =>
      createConsentPreferencePublicRuntime({
        policy: { ...policy, publicProtocolId: 'forged.preference.replace' },
        repository: {} as never
      })
    ).toThrow(/registered public protocol/i);

    const handler = runtime.operationRegistrations[0]!.handler;
    await expect(
      handler(
        {
          protectedToken: {
            tokenHash: 'a'.repeat(64),
            tokenKeyId: 'consent-key'
          },
          entries: entries([
            [CONSENT_PREFERENCE_FORM_FIELDS.policyVersion, '2026-08'],
            [CONSENT_PREFERENCE_FORM_FIELDS.locale, 'en'],
            ...noticeEntries('analytics', 'privacy'),
            [CONSENT_PREFERENCE_FORM_FIELDS.submitIntent, 'necessary-only']
          ])
        },
        {
          surface: 'public-protocol',
          principal: {
            kind: 'public-protocol',
            protocolId: consentPreferenceReplaceOperation.id,
            correlationId: 'forged-correlation',
            ipAddress: '127.0.0.1'
          },
          idempotencyKey: 'consent-1234'
        }
      )
    ).rejects.toThrow(/guarded public-protocol context/i);
  });
});
