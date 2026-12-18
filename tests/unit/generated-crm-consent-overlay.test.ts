import { compactCode } from '../helpers/source-contracts';
import { execFile } from 'node:child_process';
import { access, cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { createApplicationRuntime } from '@carlinacms/core/application-runtime';
import {
  dataSubjectRetentionCapability,
  dataSubjectRetentionParticipantCollection
} from '@carlinacms/core/data-subject-retention';
import { legalReceiptCapability } from '@carlinacms/domain-contracts';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import {
  composeSite,
  type SiteComposition
} from '@carlinacms/sveltekit/server/composition';
import {
  materializeProfile,
  recordedRecipes,
  profileManifest
} from '../helpers/profile-recipes';
import {
  consentPreferencePolicy,
  consentPreferencePresentation
} from '../fixtures/profiles/crm-consent/src/lib/site/consent-preference-policy';
import {
  consent,
  selectedContributions
} from '../fixtures/profiles/crm-consent/src/lib/site/server/selected-contributions';
import { createSiteCompositionHealthRuntime } from '../../packages/cms-cli/template/site/src/lib/site/server/capability-runtime';
import { createSiteReadinessResponse } from '../../packages/cms-cli/template/site/src/lib/site/server/health-readiness';

const packageDirectory = path.resolve('packages/cms-cli');
const templateDirectory = path.join(packageDirectory, 'template', 'site');
const platformVersion: string = JSON.parse(
  await readFile('packages/cms-cli/package.json', 'utf8')
).version;
const execute = promisify(execFile);
const key = (byte: number) => Buffer.alloc(32, byte).toString('base64url');

// The engine reads none of the site fields beyond localization and ids.
const site = {
  id: 'test-site',
  name: 'Test site',
  localization: {
    primaryLocale: 'en',
    fallbackLocale: 'en',
    locales: [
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

function configuredEnvironment(
  overrides: NodeJS.ProcessEnv = {}
): NodeJS.ProcessEnv {
  return {
    CRM_DEFAULT_PHONE_COUNTRY: 'PL',
    CRM_LOOKUP_ACTIVE_KEY_ID: 'crm-current',
    CRM_LOOKUP_KEYS_JSON: JSON.stringify([
      { id: 'crm-current', key: key(1) },
      { id: 'crm-retiring', key: key(2) }
    ]),
    CRM_RECTIFICATION_HMAC_KEY: key(3),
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

/**
 * The overlay's own contribution list over a stub database. Compose it once
 * per test: the Consent contribution serves the composition that built it last.
 */
function composeOverlay(
  environment: NodeJS.ProcessEnv,
  probe: () => Promise<unknown> = async () => undefined
): SiteComposition {
  const modules = ['crm', 'consent'];
  return composeSite({
    site,
    registry: { hasModule: (id: string) => modules.includes(id) },
    database: () => ({ execute: probe }),
    contributions: selectedContributions,
    environment: () => environment
  });
}

function readinessFor(composition: SiteComposition): Promise<Response> {
  return createSiteReadinessResponse({
    validateRuntimeConfiguration: () => undefined,
    probeDatabase: async () => undefined,
    assertAuthSigningReady: async () => undefined,
    applicationRuntime: createApplicationRuntime([
      createSiteCompositionHealthRuntime(composition),
      ...composition.runtimes
    ])
  });
}

async function materializedSite() {
  const root = await mkdtemp(
    path.join(tmpdir(), 'carlinacms-generated-crm-consent-')
  );
  const target = path.join(root, 'site');
  await cp(templateDirectory, target, { recursive: true });
  await materializeProfile(target, 'crm-consent');
  return { root, target };
}

describe('generated CRM and Consent creation overlay', () => {
  it('materializes one explicit joined dependency, schema, contribution, and route profile', async () => {
    const { root, target } = await materializedSite();
    try {
      const read = (relative: string) =>
        readFile(path.join(target, relative), 'utf8');
      const manifest = JSON.parse(await read('package.json'));
      const feature = await profileManifest('crm-consent');
      const adoption = JSON.parse(await read('carlinacms.schema.json'));
      const environment = await read('.env.example');
      const contributions = await read(
        'src/lib/site/server/selected-contributions.ts'
      );
      const screens = await read('src/lib/site/selected-admin-screens.ts');
      const policy = await read('src/lib/site/consent-preference-policy.ts');
      const schema = await read('src/lib/site/server/selected-schema.ts');
      const settingsPage = await read(
        'src/routes/[locale]/privacy-settings/+page.svelte'
      );
      const settingsLoad = await read(
        'src/routes/[locale]/privacy-settings/+page.server.ts'
      );
      const settingsSubmit = await read(
        'src/routes/[locale]/privacy-settings/submit/+server.ts'
      );
      const documentPage = await read(
        'src/routes/[locale]/privacy-documents/[documentCode]/[versionLabel]/+page.svelte'
      );
      const documentLoad = await read(
        'src/routes/[locale]/privacy-documents/[documentCode]/[versionLabel]/+page.server.ts'
      );

      expect(manifest.carlinacms.recipes).toEqual(
        recordedRecipes('crm-consent')
      );
      expect(manifest.dependencies).toMatchObject({
        '@carlinacms/module-consent': platformVersion,
        '@carlinacms/module-crm': platformVersion
      });
      expect(adoption.owners['@carlinacms/sveltekit'].schemaVersion).toBe(10);
      expect(manifest.carlinacms.schema.owners).toMatchObject({
        '@carlinacms/module-consent': 8,
        '@carlinacms/module-crm': 6
      });
      expect(adoption.owners['@carlinacms/module-consent']).toEqual({
        schemaVersion: 8,
        mode: 'site-history',
        sourceJournal: 'drizzle/meta/_journal.json',
        adoptedMigrations: [
          '@carlinacms/module-consent:0001',
          '@carlinacms/module-consent:0002',
          '@carlinacms/module-consent:0003',
          '@carlinacms/module-consent:0004',
          '@carlinacms/module-consent:0005',
          '@carlinacms/module-consent:0006',
          '@carlinacms/module-consent:0007',
          '@carlinacms/module-consent:0008'
        ]
      });
      expect(
        adoption.owners['@carlinacms/module-crm'].adoptedMigrations
      ).toHaveLength(6);
      expect(environment).toContain('CONSENT_LEGAL_HOLD_REASON_CODE=');
      expect(environment).toContain('CONSENT_CSRF_KEYS_JSON=');
      expect(environment).toContain('CONSENT_PUBLIC_PROTOCOL_HMAC_KEY=');
      expect(environment).toContain('CONSENT_SUBJECT_TOKEN_ACTIVE_KEY_ID=');
      expect(environment).toContain('CONSENT_SUBJECT_TOKEN_KEYS_JSON=');
      expect(environment).not.toContain('CONSENT_SUBJECT_TOKEN_KEY_ID=');
      expect(environment).not.toContain('CONSENT_SUBJECT_TOKEN_HMAC_KEY=');
      expect(
        [...feature.files].map((file: { target: string }) => file.target)
      ).toEqual(
        [...feature.files].map((file: { target: string }) => file.target).sort()
      );
      expect(Object.keys(feature.env)).toEqual(Object.keys(feature.env).sort());

      // The site lists its contributions in retention order and passes its
      // policy; the packages own the wiring, readiness and screens.
      const order = [
        'dataSubjectRetentionContribution()',
        'consent,',
        'crmContribution()'
      ].map((token) => contributions.indexOf(token));
      expect(order.every((index) => index >= 0)).toBe(true);
      expect(order).toEqual([...order].sort((left, right) => left - right));
      expect(compactCode(contributions)).toContain(
        compactCode(
          'preferencePolicy: consentPreferencePolicy, presentation: consentPreferencePresentation, providerGateBindings: consentProviderGateBindings'
        )
      );
      expect(screens).toContain('...consentAdminScreenComponents');
      expect(screens).toContain('...crmAdminScreenComponents');
      expect(screens).not.toMatch(/\/server\//u);
      expect(schema).toContain('@carlinacms/module-consent/server/db-schema');
      expect(schema).toContain('@carlinacms/module-crm/server/db-schema');
      for (const retired of [
        'src/lib/site/server/consent-config.ts',
        'src/lib/site/server/crm-config.ts',
        'src/lib/site/server/crm-consent-composition.ts',
        'src/lib/site/server/crm-consent-database.ts',
        'src/routes/admin/consent/+page.server.ts',
        'src/routes/admin/crm/+page.server.ts',
        'src/lib/site/selected-capability-requirements.ts',
        'src/lib/site/server/selected-application-runtimes.ts',
        'src/lib/site/server/selected-capability-providers.ts',
        'src/lib/site/server/selected-operation-registrations.ts'
      ]) {
        await expect(access(path.join(target, retired))).rejects.toThrow();
      }
      for (const seam of ['quality/baselines/lint.json']) {
        expect(await read(seam)).toBe(
          await readFile(path.join(templateDirectory, seam), 'utf8')
        );
      }

      expect(compactCode(policy)).toContain(
        compactCode("policyVersion: 'necessary-only-v1'")
      );
      expect(compactCode(policy)).toContain(
        compactCode("publicProtocolId: 'consent.preference.replace'")
      );
      expect(compactCode(policy)).toContain(
        compactCode('optionalPurposes: Object.freeze([])')
      );
      expect(compactCode(policy)).toContain(
        compactCode('consentProviderGateBindings = Object.freeze([])')
      );
      expect(compactCode(policy)).toContain(
        compactCode('globalPolicyPath: null')
      );
      expect(compactCode(policy)).toContain(
        compactCode('noticePathTemplates: Object.freeze({})')
      );
      expect(policy).not.toContain("consent.preferences.title'");
      expect(policy).not.toContain("policyPath: '/privacy'");

      expect(settingsPage).toContain('noindex, nofollow');
      expect(settingsPage).toContain('ConsentPreferenceWidget');
      expect(settingsPage).not.toContain('data.policyLink');
      // The routes are calls to the Consent package's factories with the
      // site's policy; the protocol they run is pinned by the recipe route
      // tests and the package.
      const factoryOptions = (name: string, extra = '') =>
        compactCode(
          `${name}({ composition: siteComposition, contribution: consent${extra && `,${extra}`} })`
        );
      const policyOptions =
        ' preferences: () => ({ policy: consentPreferencePolicy, presentation: consentPreferencePresentation })';
      expect(compactCode(settingsLoad)).toContain(
        factoryOptions('createConsentPreferencePage', policyOptions)
      );
      expect(compactCode(settingsSubmit)).toContain(
        factoryOptions(
          'createConsentPreferenceSubmit',
          `${policyOptions}, database: getSiteDatabase, operationRegistry: getOperationRegistry`
        )
      );
      expect(compactCode(documentLoad)).toContain(
        factoryOptions('createConsentDocumentPage')
      );
      for (const route of [settingsLoad, settingsSubmit, documentLoad]) {
        expect(route).toContain(
          '@carlinacms/module-consent/server/public-routes'
        );
        expect(route).not.toMatch(
          /process\.env|CONSENT_(?:CSRF|LEGAL_HOLD|PUBLIC_PROTOCOL|SUBJECT_TOKEN)_[A-Z_]+|provider SDK|import\(['"][^'"]*provider/iu
        );
      }
      expect(settingsPage).not.toMatch(
        /provider SDK|import\(['"][^'"]*provider|CONSENT_[A-Z_]+/iu
      );
      expect(documentPage).toContain('noindex, nofollow');
      expect(documentPage).toContain('{@html data.document.bodyHtml}');
      expect(documentPage).not.toMatch(
        /(?:SeoHead|sitemap|contentHash|localizationId|documentLocalizationId|subjectId|csrf|cookie)/iu
      );

      for (const file of [
        'src/routes/api/[...path]/+server.ts',
        'src/routes/sitemap.xml/+server.ts',
        'src/routes/[locale]/+page.server.ts'
      ]) {
        expect(await read(file)).not.toMatch(/crm|consent/iu);
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('composes retention with Consent before CRM and serves the site policy', () => {
    const composition = composeOverlay(configuredEnvironment());

    expect(composition.readiness().ready).toBe(true);
    expect(
      composition.container.resolve(dataSubjectRetentionCapability)
    ).toBeDefined();
    expect(composition.container.resolve(legalReceiptCapability)).toBeDefined();
    const participants = composition.collect(
      dataSubjectRetentionParticipantCollection
    );
    expect(
      participants.map(
        (registration) => registration.participant.descriptor.participantId
      )
    ).toEqual(['consent', 'crm']);
    expect(
      participants.find(
        (registration) =>
          registration.anonymizationRole === 'identity-finalizer'
      )?.participant.descriptor.participantId
    ).toBe('crm');

    const services = composition.services(consent);
    expect(services.preferencePolicy).toEqual(consentPreferencePolicy);
    expect(services.activeLocales).toEqual(['en']);
    expect(services.protocol.canonicalOrigin).toBe('https://example.test');
    expect(services.protocol.subjectCookie.name).toBe(
      '__Host-carlinacms_consent_subject'
    );
    expect(consentPreferencePresentation).toEqual({
      globalPolicyPath: null,
      noticePathTemplates: {}
    });
  });

  it('reports the packaged placeholders and an unavailable schema as a terse 503', async () => {
    const feature = await profileManifest('crm-consent');
    const unavailable = async () => {
      throw new Error('consent_documents is missing');
    };

    const placeholder = await readinessFor(
      composeOverlay({ ...feature.env, ORIGIN: 'https://example.test' })
    );
    const missingSchema = await readinessFor(
      composeOverlay(configuredEnvironment(), unavailable)
    );
    for (const response of [placeholder, missingSchema]) {
      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toEqual({ status: 'unavailable' });
    }

    const healthy = await readinessFor(composeOverlay(configuredEnvironment()));
    expect(healthy.status).toBe(200);
    await expect(healthy.json()).resolves.toEqual({ status: 'ok' });
  });

  it('creates the joined profile through both supported CLI flag syntaxes', async () => {
    const root = await mkdtemp(
      path.join(tmpdir(), 'carlinacms-create-crm-consent-')
    );
    try {
      for (const [name, featureFlag] of [
        ['space', ['--with', 'crm-consent']],
        ['equals', ['--with=crm-consent']]
      ] as const) {
        const target = path.join(root, name);
        await execute(
          process.execPath,
          ['packages/cms-cli/src/cli.mjs', 'create', target, ...featureFlag],
          { cwd: process.cwd() }
        );
        const manifest = JSON.parse(
          await readFile(path.join(target, 'package.json'), 'utf8')
        );
        expect(manifest.carlinacms.recipes).toEqual(
          recordedRecipes('crm-consent')
        );
        expect(manifest.dependencies).toMatchObject({
          '@carlinacms/module-consent': platformVersion,
          '@carlinacms/module-crm': platformVersion
        });
        await expect(
          readFile(
            path.join(target, 'src/lib/site/server/selected-contributions.ts'),
            'utf8'
          )
        ).resolves.toContain('consentContribution(');
        if (name === 'space') {
          await expect(
            access(
              path.join(
                target,
                'src/routes/[locale]/privacy-settings/+page.server.ts'
              )
            )
          ).resolves.toBeUndefined();
        }
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 30_000);
});
