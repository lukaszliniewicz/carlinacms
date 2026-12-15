import type { SQL } from 'drizzle-orm';
import { MySqlDialect } from 'drizzle-orm/mysql-core';
import { profileManifest } from '../helpers/profile-recipes';
import { describe, expect, it, vi } from 'vitest';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import {
  composeSite,
  type SiteComposition
} from '@carlinacms/sveltekit/server/composition';
import type { ConsentCatalogueCode } from '@carlinacms/module-consent/types';
import type { ConsentPreferencePolicy } from '@carlinacms/module-consent/server/contracts';
import { readConsentConfiguration } from '@carlinacms/module-consent/server/configuration';
import { consentContribution } from '@carlinacms/module-consent/server/contribution';
import type { ConsentDatabase } from '@carlinacms/module-consent/server/database';
import {
  isConsentNoticeDocumentCode,
  isConsentNoticeVersionLabel,
  isConsentPreferencePresentationReady
} from '@carlinacms/module-consent/server/presentation-readiness';

// The engine reads none of the site fields beyond localization and ids.
const site = {
  id: 'test-site',
  name: 'Test site',
  localization: {
    primaryLocale: 'pl',
    fallbackLocale: 'en',
    locales: [
      {
        code: 'pl',
        englishName: 'Polish',
        nativeName: 'Polski',
        direction: 'ltr',
        ogLocale: 'pl_PL',
        status: 'active',
        sortOrder: 2
      },
      {
        code: 'en',
        englishName: 'English',
        nativeName: 'English',
        direction: 'ltr',
        ogLocale: 'en_GB',
        status: 'active',
        sortOrder: 1
      }
    ]
  }
} as unknown as SiteDefinition;

const key = (byte: number) => Buffer.alloc(32, byte).toString('base64url');

const preferencePolicy: ConsentPreferencePolicy = Object.freeze({
  policyVersion: 'necessary-only-v1',
  publicProtocolId: 'consent.preference.replace',
  optionalPurposes: Object.freeze([])
});

const presentation = Object.freeze({
  globalPolicyPath: null,
  noticePathTemplates: Object.freeze({})
}) as {
  readonly globalPolicyPath: string | null;
  readonly noticePathTemplates: Readonly<Record<string, string>>;
};

function configuredEnvironment(
  overrides: Readonly<Record<string, string | undefined>> = {}
): Record<string, string | undefined> {
  return {
    CONSENT_LEGAL_HOLD_REASON_CODE: 'controller-legal-dispute',
    CONSENT_CSRF_ACTIVE_KEY_ID: 'consent-csrf-current',
    CONSENT_CSRF_KEYS_JSON: JSON.stringify([
      { id: 'consent-csrf-current', key: key(5) },
      { id: 'consent-csrf-retiring', key: key(6) }
    ]),
    CONSENT_PUBLIC_PROTOCOL_HMAC_KEY: key(7),
    CONSENT_SUBJECT_TOKEN_ACTIVE_KEY_ID: 'consent-current',
    CONSENT_SUBJECT_TOKEN_KEYS_JSON: JSON.stringify([
      { id: 'consent-retiring', key: key(8) },
      { id: 'consent-current', key: key(4) }
    ]),
    ORIGIN: 'https://example.test',
    ...overrides
  };
}

function composeConsent(options: {
  readonly contribution: ReturnType<typeof consentContribution>;
  readonly database: () => unknown;
  readonly environment?: () => Record<string, string | undefined>;
  readonly operationRegistry?: () => ServerOperationRegistry;
}): SiteComposition {
  const modules = ['consent'];
  return composeSite({
    site,
    registry: { hasModule: (id: string) => modules.includes(id) },
    database: options.database,
    contributions: [options.contribution],
    ...(options.environment ? { environment: options.environment } : {}),
    ...(options.operationRegistry
      ? { operationRegistry: options.operationRegistry }
      : {})
  });
}

/**
 * The storage runtime's probe text, rendered by the dialect a MySQL database
 * would use, so a test names tables without opening a connection.
 */
function probeSql(query: SQL): string {
  return new MySqlDialect().sqlToQuery(query).sql;
}

async function storageHealth(composition: SiteComposition, moduleId: string) {
  const runtime = composition.runtimes.find(
    (candidate) => candidate.moduleId === moduleId
  );
  const health = runtime?.health;
  if (!health) throw new Error(`The composition has no ${moduleId} runtime.`);
  return health();
}

describe('Consent reader', () => {
  it('protects anonymous subject tokens with isolated, domain-separated keyed material', async () => {
    const configuration = readConsentConfiguration(configuredEnvironment());
    const rawToken = key(9);
    const first = await configuration.subjectTokenProtector.protect(rawToken);
    const replay = await configuration.subjectTokenProtector.protect(rawToken);
    const lookup =
      await configuration.subjectTokenProtector.protectForLookup(rawToken);

    expect(configuration.legalHoldReasonCode).toBe('controller-legal-dispute');
    expect(first).toEqual(replay);
    expect(first.tokenHash).toMatch(/^[a-f0-9]{64}$/u);
    expect(first.tokenHash).not.toContain(rawToken);
    expect(first.tokenKeyId).toBe('consent-current');
    expect(lookup.map((candidate) => candidate.tokenKeyId)).toEqual([
      'consent-current',
      'consent-retiring'
    ]);
    expect(lookup[0]).toEqual(first);
    expect(lookup[1].tokenHash).not.toBe(first.tokenHash);
    expect(JSON.stringify(configuration)).not.toContain(key(4));
    expect(JSON.stringify(configuration)).not.toContain(key(8));
    await expect(
      configuration.subjectTokenProtector.protect('weak')
    ).rejects.toThrow(/Consent configuration is invalid/u);
  });

  it.each([
    ['missing legal policy', { CONSENT_LEGAL_HOLD_REASON_CODE: undefined }],
    [
      'invalid legal policy',
      { CONSENT_LEGAL_HOLD_REASON_CODE: 'Legal Dispute' }
    ],
    [
      'missing token active key id',
      { CONSENT_SUBJECT_TOKEN_ACTIVE_KEY_ID: undefined }
    ],
    [
      'invalid token active key id',
      { CONSENT_SUBJECT_TOKEN_ACTIVE_KEY_ID: '1invalid' }
    ],
    ['missing token keyring', { CONSENT_SUBJECT_TOKEN_KEYS_JSON: undefined }],
    ['malformed token keyring JSON', { CONSENT_SUBJECT_TOKEN_KEYS_JSON: '[' }],
    [
      'oversized token keyring JSON',
      { CONSENT_SUBJECT_TOKEN_KEYS_JSON: 'x'.repeat(4097) }
    ],
    [
      'too many token keys',
      {
        CONSENT_SUBJECT_TOKEN_KEYS_JSON: JSON.stringify([
          { id: 'one', key: key(8) },
          { id: 'two', key: key(9) },
          { id: 'three', key: key(10) },
          { id: 'four', key: key(11) },
          { id: 'five', key: key(12) }
        ])
      }
    ],
    [
      'unknown token active key id',
      { CONSENT_SUBJECT_TOKEN_ACTIVE_KEY_ID: 'consent-unknown' }
    ],
    [
      'invalid token key id',
      {
        CONSENT_SUBJECT_TOKEN_KEYS_JSON: JSON.stringify([
          { id: 'not valid', key: key(4) }
        ])
      }
    ],
    [
      'duplicate token key ids',
      {
        CONSENT_SUBJECT_TOKEN_KEYS_JSON: JSON.stringify([
          { id: 'consent-current', key: key(4) },
          { id: 'consent-current', key: key(8) }
        ])
      }
    ],
    [
      'duplicate token key material',
      {
        CONSENT_SUBJECT_TOKEN_KEYS_JSON: JSON.stringify([
          { id: 'consent-current', key: key(4) },
          { id: 'consent-retiring', key: key(4) }
        ])
      }
    ],
    [
      'weak token key',
      {
        CONSENT_SUBJECT_TOKEN_KEYS_JSON: JSON.stringify([
          { id: 'consent-current', key: 'weak' }
        ])
      }
    ],
    [
      'padded token key',
      {
        CONSENT_SUBJECT_TOKEN_KEYS_JSON: JSON.stringify([
          { id: 'consent-current', key: `${key(4)}=` }
        ])
      }
    ],
    [
      'oversized token key',
      {
        CONSENT_SUBJECT_TOKEN_KEYS_JSON: JSON.stringify([
          {
            id: 'consent-current',
            key: Buffer.alloc(65, 4).toString('base64url')
          }
        ])
      }
    ],
    [
      'CSRF key reuse',
      {
        CONSENT_CSRF_KEYS_JSON: JSON.stringify([
          { id: 'consent-csrf-current', key: key(4) }
        ])
      }
    ],
    ['public protocol key reuse', { CONSENT_PUBLIC_PROTOCOL_HMAC_KEY: key(5) }],
    [
      'legacy token environment',
      {
        CONSENT_SUBJECT_TOKEN_KEY_ID: 'legacy',
        CONSENT_SUBJECT_TOKEN_HMAC_KEY: key(4)
      }
    ],
    ['non-loopback HTTP origin', { ORIGIN: 'http://example.test' }]
  ])('rejects %s', (_label, overrides) => {
    expect(() =>
      readConsentConfiguration(configuredEnvironment(overrides))
    ).toThrow(/configuration is invalid/u);
  });

  it('rejects the legacy token environment with an explicit migration error', () => {
    expect(() =>
      readConsentConfiguration(
        configuredEnvironment({
          CONSENT_SUBJECT_TOKEN_KEY_ID: 'legacy',
          CONSENT_SUBJECT_TOKEN_HMAC_KEY: key(4)
        })
      )
    ).toThrow(
      /migrate to CONSENT_SUBJECT_TOKEN_ACTIVE_KEY_ID and CONSENT_SUBJECT_TOKEN_KEYS_JSON/u
    );
  });

  it('rejects the exact packaged placeholders', async () => {
    const feature = await profileManifest('crm-consent');
    expect(() => readConsentConfiguration(feature.env)).toThrow(
      /configuration is invalid/u
    );
  });

  it('uses host-only production cookies and permits non-host-prefixed loopback development', () => {
    const production = readConsentConfiguration(configuredEnvironment());
    expect(production.subjectCookie).toMatchObject({
      name: '__Host-carlinacms_consent_subject',
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'lax'
    });
    expect(production.boundCsrfProtector.cookieOptions()).toMatchObject({
      name: '__Host-carlinacms_consent_csrf',
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'lax'
    });
    const development = readConsentConfiguration(
      configuredEnvironment({
        ORIGIN: 'http://127.0.0.1:5173'
      })
    );
    expect(development.subjectCookie).toMatchObject({
      name: 'carlinacms_consent_subject',
      secure: false
    });
    expect(development.boundCsrfProtector.cookieOptions()).toMatchObject({
      name: 'carlinacms_consent_csrf',
      secure: false
    });
  });

  it('claims subject-token, CSRF and public-protocol key material under their own domains', () => {
    const claims: {
      readonly domain: string;
      readonly keys: readonly string[];
    }[] = [];
    readConsentConfiguration(configuredEnvironment(), (domain, keys) => {
      claims.push({
        domain,
        keys: keys.map((key) => Buffer.from(key).toString('base64url'))
      });
    });

    expect(claims.map((claim) => claim.domain)).toEqual([
      'consent.subject-token',
      'consent.csrf',
      'consent.public-protocol'
    ]);
    expect(claims[0].keys).toEqual([key(8), key(4)]);
    expect(claims[1].keys).toEqual([key(5), key(6)]);
    expect(claims[2].keys).toEqual([key(7)]);
  });
});

describe('Consent presentation readiness', () => {
  const consentNoticePathTemplate =
    '/privacy-documents/{documentCode}/{versionLabel}';

  it('requires canonical installation paths before an optional consent policy is presentation-ready', () => {
    const optionalPolicy = {
      policyVersion: 'optional-v1',
      publicProtocolId: 'consent.preference.replace',
      optionalPurposes: [
        {
          purposeCode: 'analytics' as ConsentCatalogueCode,
          expectedPolicyCode: 'analytics-v1' as ConsentCatalogueCode,
          legalBasis: 'consent',
          noticeDocumentCode: 'analytics-notice' as ConsentCatalogueCode,
          retentionPolicyCode: 'analytics-retention-v1' as ConsentCatalogueCode,
          providerGateIds: ['analytics-gate']
        }
      ]
    } satisfies ConsentPreferencePolicy;
    const ready = {
      globalPolicyPath: '/privacy-policy',
      noticePathTemplates: {
        'analytics-notice': consentNoticePathTemplate
      }
    } as const;

    expect(isConsentPreferencePresentationReady(optionalPolicy, ready)).toBe(
      true
    );
    expect(
      isConsentPreferencePresentationReady(optionalPolicy, {
        ...ready,
        globalPolicyPath: null
      })
    ).toBe(false);
    expect(
      isConsentPreferencePresentationReady(optionalPolicy, {
        ...ready,
        noticePathTemplates: {}
      })
    ).toBe(false);
    for (const invalid of [
      '/',
      '/privacy//analytics',
      '/privacy/./analytics',
      '/privacy/../analytics',
      '/privacy/%61nalytics',
      '/privacy?next=x',
      '/privacy#notice',
      '//privacy',
      '/privacy\\analytics',
      '/privacy settings'
    ]) {
      expect(
        isConsentPreferencePresentationReady(optionalPolicy, {
          ...ready,
          globalPolicyPath: invalid
        })
      ).toBe(false);
    }
    for (const invalidTemplate of [
      '/privacy-policy/{documentCode}/{versionLabel}',
      '/privacy-policy/analytics',
      '/privacy-policy/{documentCode}/{documentCode}',
      '/privacy-policy/{versionLabel}/{versionLabel}',
      '/privacy-policy/{documentCode}/{versionLabel}/%latest',
      '/privacy-policy//{documentCode}/{versionLabel}',
      '/privacy-policy/./{documentCode}/{versionLabel}',
      '/privacy-policy/{documentCode}/../{versionLabel}',
      '//privacy-policy/{documentCode}/{versionLabel}',
      '/privacy-policy/{documentCode}/{versionLabel}?latest=1',
      '/privacy-policy/{documentCode}/{versionLabel}#latest',
      '/privacy-policy/{documentCode}/version\\label'
    ]) {
      expect(
        isConsentPreferencePresentationReady(optionalPolicy, {
          ...ready,
          noticePathTemplates: { 'analytics-notice': invalidTemplate }
        })
      ).toBe(false);
    }
    expect(
      isConsentPreferencePresentationReady(
        {
          ...optionalPolicy,
          optionalPurposes: []
        },
        { globalPolicyPath: null, noticePathTemplates: {} }
      )
    ).toBe(true);
    expect(isConsentNoticeDocumentCode('a'.repeat(128))).toBe(true);
    expect(isConsentNoticeDocumentCode('a'.repeat(129))).toBe(false);
    for (const versionLabel of ['v1', '2026-08', '2026.08_final']) {
      expect(isConsentNoticeVersionLabel(versionLabel)).toBe(true);
    }
    for (const versionLabel of [
      'v1/2026',
      'v1\\2026',
      '.',
      '..',
      ' v1',
      'v1 ',
      'v 1'
    ]) {
      expect(isConsentNoticeVersionLabel(versionLabel)).toBe(false);
    }
  });

  it('treats the necessary-only policy as ready without any paths', () => {
    expect(
      isConsentPreferencePresentationReady(preferencePolicy, presentation)
    ).toBe(true);
    expect(
      isConsentPreferencePresentationReady(
        { ...preferencePolicy, optionalPurposes: [] },
        { globalPolicyPath: '/privacy-policy', noticePathTemplates: {} }
      )
    ).toBe(true);
  });
});

describe('Consent contribution', () => {
  it('declares the legal receipt port and the retention participant collection', () => {
    const contribution = consentContribution({
      preferencePolicy,
      presentation
    });
    expect(contribution.id).toBe('@carlinacms/module-consent');
    expect(contribution.moduleId).toBe('consent');
    expect(contribution.requires ?? []).toEqual([]);
    expect((contribution.provides ?? []).map((port) => port.id)).toEqual([
      'legal.document-receipt'
    ]);
    expect((contribution.adds ?? []).map((added) => added.id)).toEqual([
      'privacy.data-subject-retention-participant'
    ]);
  });

  it('registers catalogue and preference operations at import time without binding', () => {
    const database = vi.fn(() => ({}) as ConsentDatabase);
    const environment = vi.fn(() => configuredEnvironment());
    const operationRegistry = vi.fn(() => stubRegistry());
    const contribution = consentContribution({
      preferencePolicy,
      presentation
    });

    const composition = composeConsent({
      contribution,
      database,
      environment,
      operationRegistry
    });
    const ids = composition.operations.map((operation) => operation.id);

    expect(database).not.toHaveBeenCalled();
    expect(environment).not.toHaveBeenCalled();
    expect(operationRegistry).not.toHaveBeenCalled();
    expect(ids).toContain('consent.catalogue.read');
    expect(ids).toContain('consent.preference.replace');
    expect(ids.indexOf('consent.catalogue.read')).toBeLessThan(
      ids.indexOf('consent.preference.replace')
    );
    expect(composition.runtimes.map((runtime) => runtime.moduleId)).toEqual([
      'consent-catalogue-admin',
      'consent-storage'
    ]);
    expect(composition.adminScreens).toHaveLength(1);
    expect(composition.adminScreens[0].contribution).toBe(
      'consent.admin.screen'
    );
    expect(typeof composition.adminScreens[0].load).toBe('function');
    expect(Object.keys(composition.adminScreens[0].actions ?? {})).toContain(
      'createDocument'
    );
  });

  it('defaults the active locales to the sorted, de-duplicated site codes', () => {
    const contribution = consentContribution({
      preferencePolicy,
      presentation
    });
    const database = vi.fn(() => ({}) as ConsentDatabase);
    const composition = composeConsent({
      contribution,
      database,
      environment: () => configuredEnvironment()
    });

    const services = composition.services(contribution);
    expect(services.activeLocales).toEqual(['en', 'pl']);
    expect(Object.isFrozen(services.activeLocales)).toBe(true);
    expect(services.preferencePolicy).toEqual(preferencePolicy);
    expect(services.preferenceService).toBeDefined();
    expect(services.protocol.canonicalOrigin).toBe('https://example.test');
    expect(database).toHaveBeenCalledTimes(1);
  });

  it('loads the admin screen before anything is configured or bound', async () => {
    const database = vi.fn(() => ({}) as ConsentDatabase);
    const environment = vi.fn(() => configuredEnvironment());
    const invoked: string[] = [];
    const registry: ServerOperationRegistry = {
      ...stubRegistry(),
      invoke: async <TResult>(operationId: string): Promise<TResult> => {
        invoked.push(operationId);
        // The loader maps a failed result to its empty catalogue.
        return { ok: false, status: 503 } as TResult;
      }
    };
    const composition = composeConsent({
      contribution: consentContribution({ preferencePolicy, presentation }),
      database,
      environment,
      operationRegistry: () => registry
    });

    // The loader reads only the admin session and client address.
    const data = (await composition.adminScreens[0].load?.({
      locals: {
        user: { id: 'admin-1', role: 'admin' },
        session: { id: 'session-1' }
      },
      getClientAddress: () => '127.0.0.1'
    } as never)) as { readonly activeLocales: readonly string[] };

    expect(data.activeLocales).toEqual(['en', 'pl']);
    expect(invoked).toEqual(['consent.catalogue.read']);
    expect(environment).not.toHaveBeenCalled();
    expect(database).not.toHaveBeenCalled();
  });

  it('uses the installation-declared active locales when given', () => {
    const contribution = consentContribution({
      preferencePolicy,
      presentation,
      activeLocales: ['de', 'en']
    });
    const composition = composeConsent({
      contribution,
      database: () => ({}) as ConsentDatabase,
      environment: () => configuredEnvironment()
    });

    expect(composition.services(contribution).activeLocales).toEqual([
      'de',
      'en'
    ]);
  });

  it('probes the consent document table through its storage runtime', async () => {
    const execute = vi.fn<(query: SQL) => Promise<unknown>>(
      async () => undefined
    );
    const composition = composeConsent({
      contribution: consentContribution({ preferencePolicy, presentation }),
      database: () => ({ execute }) as unknown as ConsentDatabase
    });

    await expect(
      storageHealth(composition, 'consent-storage')
    ).resolves.toEqual([
      {
        id: 'consent.health.storage',
        status: 'ok',
        summary: 'Consent storage is available.'
      }
    ]);
    expect(execute.mock.calls.map(([query]) => probeSql(query))).toEqual([
      'select 1 from `consent_documents` limit 1'
    ]);
  });

  it('reports unavailable Consent storage when the probe rejects', async () => {
    const execute = vi.fn<(query: SQL) => Promise<unknown>>(async () => {
      throw new Error('consent_documents is missing');
    });
    const composition = composeConsent({
      contribution: consentContribution({ preferencePolicy, presentation }),
      database: () => ({ execute }) as unknown as ConsentDatabase
    });

    const contributions = await storageHealth(composition, 'consent-storage');
    expect(contributions).toEqual([
      {
        id: 'consent.health.storage',
        status: 'error',
        summary: 'Consent storage is unavailable.'
      }
    ]);
    expect(JSON.stringify(contributions)).not.toContain('consent_documents');
  });
});

function stubRegistry(): ServerOperationRegistry {
  // The consent screen is built, not run: the stub never serves an operation.
  return {
    cmsRegistry: {} as ServerOperationRegistry['cmsRegistry'],
    operations: [],
    has: () => false,
    get: () => undefined,
    invoke: async <TResult>(): Promise<TResult> => {
      return undefined as TResult;
    }
  };
}
