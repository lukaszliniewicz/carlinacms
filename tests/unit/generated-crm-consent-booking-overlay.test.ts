import { readStarterManifest } from '../../scripts/verification/crm-starter/manifest.mjs';
import { compactCode } from '../helpers/source-contracts';
import { execFile } from 'node:child_process';
import { access, cp, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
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
import { bookingPublicReservationRuntime } from '@carlinacms/module-booking/server/contribution';
import {
  composeSite,
  type SiteComposition
} from '@carlinacms/sveltekit/server/composition';
import {
  materializeProfile,
  recordedRecipes
} from '../helpers/profile-recipes';
import { selectedCmsModules } from '../fixtures/profiles/crm-consent-booking/src/lib/site/selected-modules';
import {
  booking,
  selectedContributions
} from '../fixtures/profiles/crm-consent-booking/src/lib/site/server/selected-contributions';
import { createSiteCompositionHealthRuntime } from '../../packages/cms-cli/template/site/src/lib/site/server/capability-runtime';
import { createSiteReadinessResponse } from '../../packages/cms-cli/template/site/src/lib/site/server/health-readiness';

const execute = promisify(execFile);
const packageDirectory = path.resolve('packages/cms-cli');
const templateDirectory = path.join(packageDirectory, 'template', 'site');
const platformVersion: string = JSON.parse(
  await readFile('packages/cms-cli/package.json', 'utf8')
).version;
const profile = 'crm-consent-booking';
const key = (byte: number) => Buffer.alloc(32, byte).toString('base64url');

// The engine reads none of the site fields beyond localization, ids and the
// sender Booking's mail delivery uses.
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
  },
  mail: { defaultFrom: 'site@example.test' }
} as unknown as SiteDefinition;

function configuredEnvironment(
  overrides: NodeJS.ProcessEnv = {}
): NodeJS.ProcessEnv {
  return {
    ALTCHA_MASTER_SECRET: 'correct horse battery staple has enough bytes',
    BOOKING_COMMUNICATION_INTERNAL_LOCALE: 'en',
    BOOKING_COMMUNICATION_INTERNAL_RECIPIENT:
      'booking-operations@example.invalid',
    BOOKING_COMMUNICATION_MESSAGE_ID_DOMAIN: 'example.invalid',
    BOOKING_COMMUNICATION_RETENTION_DAYS: '30',
    BOOKING_LEGAL_HOLD_REASON_CODE: 'booking-retention-v1',
    BOOKING_INTAKE_EVIDENCE_ACTIVE_KEY_ID: 'booking-current',
    BOOKING_INTAKE_EVIDENCE_KEYS_JSON: JSON.stringify([
      { id: 'booking-current', key: key(16) },
      { id: 'booking-retiring', key: key(17) }
    ]),
    BOOKING_PUBLIC_ABUSE_FALLBACK_URLS_JSON: JSON.stringify({
      en: '/en/contact'
    }),
    BOOKING_PUBLIC_CSRF_ACTIVE_KEY_ID: 'booking-public-current',
    BOOKING_PUBLIC_CSRF_KEYS_JSON: JSON.stringify([
      { id: 'booking-public-current', key: key(22) },
      { id: 'booking-public-retiring', key: key(23) }
    ]),
    BOOKING_PUBLIC_PROTOCOL_HMAC_KEY: key(21),
    BOOKING_PUBLIC_RESERVATION_HOLD_DURATION_SECONDS: '600',
    BOOKING_PUBLIC_RESERVATION_PAYMENT_MODE: 'deposit',
    BOOKING_PUBLIC_RESERVATION_POLICY_VERSION: 'booking-public-v1',
    BOOKING_PUBLIC_RESERVATION_PRIVACY_DOCUMENT_CODE: 'privacy-policy',
    BOOKING_PUBLIC_RESERVATION_PRIVACY_LOCALE: 'en',
    BOOKING_PUBLIC_RESERVATION_PRIVACY_VERSION_LABEL: '2026-08-01',
    BOOKING_PUBLIC_RESERVATION_RESOURCE_ID:
      '11111111-1111-4111-8111-111111111111',
    BOOKING_PUBLIC_RESERVATION_SYSTEM_ACTOR_ID: 'booking-public-reservation-v1',
    BOOKING_PUBLIC_RESERVATION_TERMS_DOCUMENT_CODE: 'terms-and-conditions',
    BOOKING_PUBLIC_RESERVATION_TERMS_LOCALE: 'en',
    BOOKING_PUBLIC_RESERVATION_TERMS_VERSION_LABEL: '2026-08-01',
    BOOKING_PUBLIC_RESUME_ACTIVE_KEY_ID: 'booking-resume-current',
    BOOKING_PUBLIC_RESUME_KEYS_JSON: JSON.stringify([
      { id: 'booking-resume-current', key: key(24) },
      { id: 'booking-resume-retiring', key: key(25) }
    ]),
    BOOKING_PUBLIC_RESUME_TTL_SECONDS: '600',
    CONSENT_CSRF_ACTIVE_KEY_ID: 'consent-csrf-current',
    CONSENT_CSRF_KEYS_JSON: JSON.stringify([
      { id: 'consent-csrf-current', key: key(5) },
      { id: 'consent-csrf-retiring', key: key(6) }
    ]),
    CONSENT_LEGAL_HOLD_REASON_CODE: 'controller-legal-dispute',
    CONSENT_PUBLIC_PROTOCOL_HMAC_KEY: key(7),
    CONSENT_SUBJECT_TOKEN_ACTIVE_KEY_ID: 'consent-current',
    CONSENT_SUBJECT_TOKEN_KEYS_JSON: JSON.stringify([
      { id: 'consent-retiring', key: key(8) },
      { id: 'consent-current', key: key(4) }
    ]),
    CRM_DEFAULT_PHONE_COUNTRY: 'PL',
    CRM_LOOKUP_ACTIVE_KEY_ID: 'crm-current',
    CRM_LOOKUP_KEYS_JSON: JSON.stringify([
      { id: 'crm-current', key: key(1) },
      { id: 'crm-retiring', key: key(2) }
    ]),
    CRM_RECTIFICATION_HMAC_KEY: key(3),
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
  return composeSite({
    site,
    registry: {
      hasModule: (id: string) =>
        selectedCmsModules.some((module) => module.id === id)
    },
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
    path.join(tmpdir(), 'carlinacms-generated-crm-consent-booking-')
  );
  const target = path.join(root, 'site');
  await cp(templateDirectory, target, { recursive: true });
  await materializeProfile(target, profile);
  return { root, target };
}

async function collectSourceFiles(
  directory: string,
  prefix = ''
): Promise<readonly [string, string][]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: [string, string][] = [];
  for (const entry of entries) {
    const relative = path.join(prefix, entry.name).replaceAll('\\', '/');
    const target = path.join(directory, entry.name);
    if (entry.isDirectory())
      files.push(...(await collectSourceFiles(target, relative)));
    else if (/\.(?:ts|svelte)$/u.test(entry.name))
      files.push([relative, await readFile(target, 'utf8')]);
  }
  return files;
}

describe('generated CRM, Consent, and Booking creation profile', () => {
  it('materializes one exact joined installation with private Booking and Consent surfaces', async () => {
    const { root, target } = await materializedSite();
    try {
      const read = (relative: string) =>
        readFile(path.join(target, relative), 'utf8');
      const manifest = JSON.parse(await read('package.json'));
      const adoption = JSON.parse(await read('carlinacms.schema.json'));
      const feature = await readStarterManifest(packageDirectory, profile);
      const environment = await read('.env.example');
      const modules = await read('src/lib/site/selected-modules.ts');
      const schema = await read('src/lib/site/server/selected-schema.ts');
      const contributions = await read(
        'src/lib/site/server/selected-contributions.ts'
      );
      const screens = await read('src/lib/site/selected-admin-screens.ts');

      expect(manifest.carlinacms.recipes).toEqual(recordedRecipes(profile));
      expect(environment).toContain(
        'BOOKING_INTAKE_EVIDENCE_ACTIVE_KEY_ID=replace-with-active-key-id'
      );
      expect(environment).toContain(
        'BOOKING_INTAKE_EVIDENCE_KEYS_JSON=[{"id":"replace-with-active-key-id"'
      );
      expect(environment).toContain(
        'BOOKING_LEGAL_HOLD_REASON_CODE=replace-with-controller-owned-reason-code'
      );
      expect(environment).toContain('BOOKING_COMMUNICATION_INTERNAL_LOCALE=en');
      expect(environment).toContain(
        'BOOKING_COMMUNICATION_INTERNAL_RECIPIENT=replace-with-internal-recipient'
      );
      expect(environment).toContain(
        'BOOKING_COMMUNICATION_MESSAGE_ID_DOMAIN=replace-with-message-id-domain'
      );
      expect(environment).toContain('BOOKING_COMMUNICATION_RETENTION_DAYS=30');
      // The base durable-work worker runs Booking's handlers.
      expect(manifest.scripts['booking:worker']).toBeUndefined();
      expect(manifest.scripts['durable-work:worker']).toBe(
        'tsx scripts/durable-work-worker.ts'
      );
      expect(environment).toContain(
        'BOOKING_PUBLIC_CSRF_ACTIVE_KEY_ID=replace-with-active-key-id'
      );
      expect(environment).toContain(
        'BOOKING_PUBLIC_CSRF_KEYS_JSON=[{"id":"replace-with-active-key-id"'
      );
      expect(environment).toContain(
        'BOOKING_PUBLIC_PROTOCOL_HMAC_KEY=replace-with-a-distinct-base64url-32-byte-or-longer-key'
      );
      expect(environment).toContain(
        'BOOKING_PUBLIC_RESUME_ACTIVE_KEY_ID=replace-with-active-key-id'
      );
      expect(environment).toContain(
        'BOOKING_PUBLIC_RESUME_KEYS_JSON=[{"id":"replace-with-active-key-id"'
      );
      expect(environment).toContain('BOOKING_PUBLIC_RESUME_TTL_SECONDS=600');
      expect(environment).toContain(
        'ALTCHA_MASTER_SECRET=replace-with-a-distinct-32-byte-or-longer-secret'
      );
      expect(environment).toContain(
        'BOOKING_PUBLIC_ABUSE_FALLBACK_URLS_JSON={"en":"/en/contact"}'
      );
      expect(manifest.dependencies).toMatchObject({
        '@carlinacms/integration-altcha': platformVersion,
        '@carlinacms/module-booking': platformVersion,
        '@carlinacms/module-consent': platformVersion,
        '@carlinacms/module-crm': platformVersion
      });
      expect(
        manifest.dependencies['@carlinacms/module-payments']
      ).toBeUndefined();
      expect(manifest.carlinacms.schema.owners).toMatchObject({
        '@carlinacms/integration-altcha': 1,
        '@carlinacms/module-booking': 24,
        '@carlinacms/module-consent': 8,
        '@carlinacms/module-crm': 6
      });
      expect(adoption.owners['@carlinacms/sveltekit'].schemaVersion).toBe(11);
      expect(
        Object.values(adoption.owners).flatMap(
          (owner) =>
            (owner as { readonly adoptedMigrations?: readonly string[] })
              .adoptedMigrations ?? []
        )
      ).toHaveLength(49);
      expect(adoption.owners['@carlinacms/integration-altcha']).toEqual({
        schemaVersion: 1,
        mode: 'site-history',
        sourceJournal: 'drizzle/meta/_journal.json',
        adoptedMigrations: ['@carlinacms/integration-altcha:0001']
      });
      expect(
        adoption.owners['@carlinacms/sveltekit'].adoptedMigrations
      ).toEqual([
        '@carlinacms/sveltekit:0001',
        '@carlinacms/sveltekit:0002',
        '@carlinacms/sveltekit:0003',
        '@carlinacms/sveltekit:0004',
        '@carlinacms/sveltekit:0005',
        '@carlinacms/sveltekit:0006',
        '@carlinacms/sveltekit:0007',
        '@carlinacms/sveltekit:0008',
        '@carlinacms/sveltekit:0009',
        '@carlinacms/sveltekit:0010'
      ]);
      expect(
        adoption.owners['@carlinacms/module-booking'].adoptedMigrations
      ).toEqual([
        '@carlinacms/module-booking:0001',
        '@carlinacms/module-booking:0002',
        '@carlinacms/module-booking:0003',
        '@carlinacms/module-booking:0004',
        '@carlinacms/module-booking:0005',
        '@carlinacms/module-booking:0006',
        '@carlinacms/module-booking:0007',
        '@carlinacms/module-booking:0008',
        '@carlinacms/module-booking:0009',
        '@carlinacms/module-booking:0010',
        '@carlinacms/module-booking:0011',
        '@carlinacms/module-booking:0012',
        '@carlinacms/module-booking:0013',
        '@carlinacms/module-booking:0014',
        '@carlinacms/module-booking:0015',
        '@carlinacms/module-booking:0016',
        '@carlinacms/module-booking:0017',
        '@carlinacms/module-booking:0018',
        '@carlinacms/module-booking:0019',
        '@carlinacms/module-booking:0020',
        '@carlinacms/module-booking:0021',
        '@carlinacms/module-booking:0022',
        '@carlinacms/module-booking:0023',
        '@carlinacms/module-booking:0024'
      ]);
      expect(
        adoption.owners['@carlinacms/module-consent'].adoptedMigrations
      ).toEqual([
        '@carlinacms/module-consent:0001',
        '@carlinacms/module-consent:0002',
        '@carlinacms/module-consent:0003',
        '@carlinacms/module-consent:0004',
        '@carlinacms/module-consent:0005',
        '@carlinacms/module-consent:0006',
        '@carlinacms/module-consent:0007',
        '@carlinacms/module-consent:0008'
      ]);
      expect(
        adoption.owners['@carlinacms/module-crm'].adoptedMigrations
      ).toEqual([
        '@carlinacms/module-crm:0001',
        '@carlinacms/module-crm:0002',
        '@carlinacms/module-crm:0003',
        '@carlinacms/module-crm:0004',
        '@carlinacms/module-crm:0005',
        '@carlinacms/module-crm:0006'
      ]);
      expect(modules).toContain('bookingCmsModule');
      expect(modules).toContain('altchaCmsModule');
      expect(modules).toContain('consentCmsModule');
      expect(modules).toContain('crmCmsModule');
      expect(schema).toContain('@carlinacms/module-booking/server/db-schema');
      expect(schema).toContain('@carlinacms/integration-altcha/db-schema');
      expect(schema).toContain('@carlinacms/module-consent/server/db-schema');
      expect(schema).toContain('@carlinacms/module-crm/server/db-schema');
      expect(
        feature.files.map((file: { target: string }) => file.target)
      ).toEqual(
        [...feature.files].map((file: { target: string }) => file.target).sort()
      );
      expect(Object.keys(feature.env)).toEqual(Object.keys(feature.env).sort());

      // The site lists its contributions in retention order, enables the
      // guest flow, and passes its policy; the packages own the wiring,
      // workers, readiness and screens.
      expect(compactCode(contributions)).toContain(
        compactCode(
          'export const selectedContributions = [ dataSubjectRetentionContribution(), consent, altchaContribution(), booking, crmContribution() ]'
        )
      );
      expect(compactCode(contributions)).toContain(
        compactCode(
          'export const booking = bookingContribution({ publicReservation: true })'
        )
      );
      expect(compactCode(contributions)).toContain(
        compactCode(
          'preferencePolicy: consentPreferencePolicy, presentation: consentPreferencePresentation, providerGateBindings: consentProviderGateBindings'
        )
      );
      expect(screens).toContain('...bookingAdminScreenComponents');
      expect(screens).toContain('...consentAdminScreenComponents');
      expect(screens).toContain('...crmAdminScreenComponents');
      expect(screens).not.toMatch(/\/server\//u);
      for (const retired of [
        'scripts/booking-communication-worker.ts',
        'src/lib/site/server/booking-communication-worker.ts',
        'src/lib/site/server/booking-config.ts',
        'src/lib/site/server/booking-public-reservation-config.ts',
        'src/lib/site/server/booking-public-reservation-coordinator.ts',
        'src/lib/site/server/consent-config.ts',
        'src/lib/site/server/crm-config.ts',
        'src/lib/site/server/crm-consent-booking-composition.ts',
        'src/lib/site/server/crm-consent-booking-database.ts',
        'src/routes/admin/booking/reservations/+page.server.ts',
        'src/routes/admin/booking/reservations/+page.svelte',
        'src/routes/admin/consent/+page.server.ts',
        'src/routes/admin/consent/+page.svelte',
        'src/routes/admin/crm/+page.server.ts',
        'src/routes/admin/crm/+page.svelte',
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

      for (const route of [
        'src/routes/[locale]/booking/+page.server.ts',
        'src/routes/[locale]/booking/+page.svelte',
        'src/routes/[locale]/booking/abuse-challenge/+server.ts',
        'src/routes/[locale]/privacy-documents/[documentCode]/[versionLabel]/+page.server.ts',
        'src/routes/[locale]/privacy-settings/+page.server.ts',
        'src/routes/[locale]/privacy-settings/submit/+server.ts',
        'src/routes/api/[...path]/+server.ts'
      ])
        await expect(access(path.join(target, route))).resolves.toBeUndefined();
      for (const file of [
        'src/routes/api/[...path]/+server.ts',
        'src/routes/sitemap.xml/+server.ts',
        'src/routes/[locale]/+page.server.ts'
      ]) {
        expect(await read(file)).not.toMatch(/crm|consent|booking/iu);
      }

      const sourceFiles = await collectSourceFiles(path.join(target, 'src'));
      for (const [relative, source] of sourceFiles) {
        const serverOnly =
          relative.includes('/server/') ||
          relative.endsWith('/+page.server.ts') ||
          relative.endsWith('/+server.ts') ||
          relative.startsWith('routes/admin/');
        if (!serverOnly && relative !== 'lib/site/selected-modules.ts') {
          expect(source).not.toContain('@carlinacms/module-booking/server');
          expect(source).not.toContain('@carlinacms/module-crm/server');
          expect(source).not.toMatch(/(?:CRM_|BOOKING_)[A-Z_]+/u);
        }
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('composes retention with Consent and Booking before CRM and serves the guest flow', () => {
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
    ).toEqual(['consent', 'booking', 'crm']);
    expect(
      participants.find(
        (registration) =>
          registration.anonymizationRole === 'identity-finalizer'
      )?.participant.descriptor.participantId
    ).toBe('crm');

    const runtime = bookingPublicReservationRuntime(
      composition.services(booking)
    );
    expect(runtime.configuration.publicCanonicalOrigin).toBe(
      'https://example.test'
    );
    // Without Payments the guest flow ends at confirmation.
    expect(runtime.payment).toBeUndefined();
  });

  it('reports the packaged placeholders, reused keys and an unavailable schema as a terse 503', async () => {
    const feature = await readStarterManifest(packageDirectory, profile);
    const unavailable = async () => {
      throw new Error('booking_resources is missing');
    };

    const placeholder = await readinessFor(
      composeOverlay({ ...feature.env, ORIGIN: 'https://example.test' })
    );
    // The guest protocol key may not repeat the intake evidence key.
    const reusedKey = await readinessFor(
      composeOverlay(
        configuredEnvironment({ BOOKING_PUBLIC_PROTOCOL_HMAC_KEY: key(16) })
      )
    );
    const missingSchema = await readinessFor(
      composeOverlay(configuredEnvironment(), unavailable)
    );
    for (const response of [placeholder, reusedKey, missingSchema]) {
      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toEqual({ status: 'unavailable' });
    }

    const healthy = await readinessFor(composeOverlay(configuredEnvironment()));
    expect(healthy.status).toBe(200);
    await expect(healthy.json()).resolves.toEqual({ status: 'ok' });
  });

  it('is deterministic when rematerialized and supports both CLI forms', async () => {
    const { root, target } = await materializedSite();
    try {
      const contributionsPath = path.join(
        target,
        'src/lib/site/server/selected-contributions.ts'
      );
      const before = {
        package: await readFile(path.join(target, 'package.json'), 'utf8'),
        adoption: await readFile(
          path.join(target, 'carlinacms.schema.json'),
          'utf8'
        ),
        contributions: await readFile(contributionsPath, 'utf8')
      };
      await materializeProfile(target, profile);
      await expect(
        readFile(path.join(target, 'package.json'), 'utf8')
      ).resolves.toBe(before.package);
      await expect(
        readFile(path.join(target, 'carlinacms.schema.json'), 'utf8')
      ).resolves.toBe(before.adoption);
      await expect(readFile(contributionsPath, 'utf8')).resolves.toBe(
        before.contributions
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }

    const cliRoot = await mkdtemp(
      path.join(tmpdir(), 'carlinacms-create-crm-consent-booking-')
    );
    try {
      for (const [name, flag] of [
        ['space', ['--with', profile]],
        ['equals', [`--with=${profile}`]]
      ] as const) {
        const destination = path.join(cliRoot, name);
        await execute(
          process.execPath,
          ['packages/cms-cli/src/cli.mjs', 'create', destination, ...flag],
          { cwd: process.cwd() }
        );
        const manifest = JSON.parse(
          await readFile(path.join(destination, 'package.json'), 'utf8')
        );
        expect(manifest.carlinacms.recipes).toEqual(recordedRecipes(profile));
        expect(manifest.dependencies['@carlinacms/module-booking']).toBe(
          platformVersion
        );
        expect(manifest.dependencies['@carlinacms/module-consent']).toBe(
          platformVersion
        );
      }
      const invalid = path.join(cliRoot, 'invalid');
      await expect(
        execute(
          process.execPath,
          [
            'packages/cms-cli/src/cli.mjs',
            'create',
            invalid,
            '--with',
            profile,
            '--with=crm'
          ],
          { cwd: process.cwd() }
        )
      ).rejects.toMatchObject({ code: 1 });
      await expect(access(invalid)).rejects.toThrow();
    } finally {
      await rm(cliRoot, { recursive: true, force: true });
    }
  }, 30_000);
});
