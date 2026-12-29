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
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import { BOOKING_COMMUNICATION_HANDLER_KEYS } from '@carlinacms/module-booking/server/communication-delivery';
import {
  composeSite,
  type SiteComposition
} from '@carlinacms/sveltekit/server/composition';
import {
  durableWorkHandlerCollection,
  mergeDurableWorkHandlerRegistries
} from '@carlinacms/sveltekit/server/durable-work';
import {
  materializeProfile,
  recordedRecipes,
  profileManifest
} from '../helpers/profile-recipes';
import { selectedCmsModules } from '../fixtures/profiles/crm-booking/src/lib/site/selected-modules';
import { selectedContributions } from '../fixtures/profiles/crm-booking/src/lib/site/server/selected-contributions';
import { createSiteCompositionHealthRuntime } from '../../packages/cms-cli/template/site/src/lib/site/server/capability-runtime';
import { createSiteReadinessResponse } from '../../packages/cms-cli/template/site/src/lib/site/server/health-readiness';

const execute = promisify(execFile);
const packageDirectory = path.resolve('packages/cms-cli');
const templateDirectory = path.join(packageDirectory, 'template', 'site');
const platformVersion: string = JSON.parse(
  await readFile('packages/cms-cli/package.json', 'utf8')
).version;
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
    CRM_DEFAULT_PHONE_COUNTRY: 'PL',
    CRM_LOOKUP_ACTIVE_KEY_ID: 'crm-current',
    CRM_LOOKUP_KEYS_JSON: JSON.stringify([
      { id: 'crm-current', key: key(1) },
      { id: 'crm-retiring', key: key(2) }
    ]),
    CRM_RECTIFICATION_HMAC_KEY: key(3),
    ...overrides
  };
}

/** The overlay's own contribution list over a stub database. */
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

async function materializedSite(featureId: string) {
  const root = await mkdtemp(
    path.join(tmpdir(), 'carlinacms-generated-profile-')
  );
  const target = path.join(root, 'site');
  await cp(templateDirectory, target, { recursive: true });
  await materializeProfile(target, featureId);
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
    if (entry.isDirectory()) {
      files.push(...(await collectSourceFiles(target, relative)));
    } else if (/\.(?:ts|svelte)$/u.test(entry.name)) {
      files.push([relative, await readFile(target, 'utf8')]);
    }
  }
  return files;
}

async function readFeature() {
  return await profileManifest('crm-booking');
}

describe('generated CRM and Booking creation profile', () => {
  it('materializes the deliberate joined server composition and exact migration adoption', async () => {
    const { root, target } = await materializedSite('crm-booking');
    try {
      const read = (relative: string) =>
        readFile(path.join(target, relative), 'utf8');
      const manifest = JSON.parse(await read('package.json'));
      const adoption = JSON.parse(await read('carlinacms.schema.json'));
      const feature = await readFeature();
      const environment = await read('.env.example');
      const modules = await read('src/lib/site/selected-modules.ts');
      const schema = await read('src/lib/site/server/selected-schema.ts');
      const contributions = await read(
        'src/lib/site/server/selected-contributions.ts'
      );
      const screens = await read('src/lib/site/selected-admin-screens.ts');

      expect(manifest.carlinacms.recipes).toEqual(
        recordedRecipes('crm-booking')
      );
      expect(manifest.dependencies).toMatchObject({
        '@carlinacms/module-booking': platformVersion,
        '@carlinacms/module-crm': platformVersion
      });
      expect(
        manifest.dependencies['@carlinacms/module-consent']
      ).toBeUndefined();
      expect(
        manifest.dependencies['@carlinacms/module-payments']
      ).toBeUndefined();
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
      expect(manifest.carlinacms.schema.owners).toMatchObject({
        '@carlinacms/module-booking': 24,
        '@carlinacms/module-crm': 6
      });
      expect(adoption.owners['@carlinacms/sveltekit'].schemaVersion).toBe(11);
      expect(
        Object.values(adoption.owners).flatMap(
          (owner) =>
            (owner as { readonly adoptedMigrations?: readonly string[] })
              .adoptedMigrations ?? []
        )
      ).toHaveLength(40);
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
      expect(adoption.owners['@carlinacms/module-booking']).toEqual({
        schemaVersion: 24,
        mode: 'site-history',
        sourceJournal: 'drizzle/meta/_journal.json',
        adoptedMigrations: [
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
        ]
      });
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
      expect(modules).toContain('crmCmsModule');
      expect(modules).toContain('bookingCmsModule');
      expect(schema).toContain('@carlinacms/module-crm/server/db-schema');
      expect(schema).toContain('@carlinacms/module-booking/server/db-schema');
      expect(
        feature.files.map((file: { target: string }) => file.target)
      ).toEqual(
        [...feature.files].map((file: { target: string }) => file.target).sort()
      );
      expect(Object.keys(feature.env)).toEqual(Object.keys(feature.env).sort());

      // The site lists its contributions in retention order; the packages own
      // the wiring, workers, readiness and screens.
      expect(compactCode(contributions)).toContain(
        compactCode(
          'export const selectedContributions = [ dataSubjectRetentionContribution(), bookingContribution(), crmContribution() ]'
        )
      );
      expect(screens).toContain('...bookingAdminScreenComponents');
      expect(screens).toContain('...crmAdminScreenComponents');
      expect(screens).not.toMatch(/\/server\//u);
      for (const retired of [
        'scripts/booking-communication-worker.ts',
        'src/lib/site/server/booking-communication-worker.ts',
        'src/lib/site/server/booking-config.ts',
        'src/lib/site/server/crm-booking-composition.ts',
        'src/lib/site/server/crm-booking-database.ts',
        'src/lib/site/server/crm-config.ts',
        'src/routes/admin/booking/reservations/+page.server.ts',
        'src/routes/admin/booking/reservations/+page.svelte',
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

      for (const file of [
        'src/routes/api/[...path]/+server.ts',
        'src/routes/sitemap.xml/+server.ts',
        'src/routes/[locale]/+page.server.ts'
      ]) {
        expect(await read(file)).not.toMatch(/crm|booking/iu);
      }
      const sourceFiles = await collectSourceFiles(path.join(target, 'src'));
      for (const [relative, source] of sourceFiles) {
        const serverOnly =
          relative.includes('/server/') || relative.startsWith('routes/admin/');
        if (!serverOnly && relative !== 'lib/site/selected-modules.ts') {
          expect(source).not.toContain('@carlinacms/module-booking/server');
          expect(source).not.toContain('BOOKING_');
        }
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('composes retention with Booking before CRM', () => {
    const composition = composeOverlay(configuredEnvironment());

    expect(composition.readiness().ready).toBe(true);
    expect(
      composition.container.resolve(dataSubjectRetentionCapability)
    ).toBeDefined();
    const participants = composition.collect(
      dataSubjectRetentionParticipantCollection
    );
    expect(
      participants.map(
        (registration) => registration.participant.descriptor.participantId
      )
    ).toEqual(['booking', 'crm']);
    expect(
      participants.find(
        (registration) =>
          registration.anonymizationRole === 'identity-finalizer'
      )?.participant.descriptor.participantId
    ).toBe('crm');

    // One durable-work worker runs every collected handler, Booking's included.
    const handlers = mergeDurableWorkHandlerRegistries(
      ...composition.collect(durableWorkHandlerCollection)
    );
    expect(Object.keys(handlers)).toEqual(
      expect.arrayContaining([...BOOKING_COMMUNICATION_HANDLER_KEYS])
    );
  });

  it('reports the packaged placeholders, reused keys and an unavailable schema as a terse 503', async () => {
    const feature = await readFeature();
    const unavailable = async () => {
      throw new Error('booking_resources is missing');
    };

    const placeholder = await readinessFor(composeOverlay({ ...feature.env }));
    // Booking may not reuse key material CRM has claimed.
    const reusedKey = await readinessFor(
      composeOverlay(
        configuredEnvironment({
          BOOKING_INTAKE_EVIDENCE_KEYS_JSON: JSON.stringify([
            { id: 'booking-current', key: key(1) }
          ])
        })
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

  it('keeps ordinary, CRM, and CRM-Consent creation profiles Booking-free', async () => {
    for (const featureId of ['crm', 'crm-consent'] as const) {
      const { root, target } = await materializedSite(featureId);
      try {
        const manifest = JSON.parse(
          await readFile(path.join(target, 'package.json'), 'utf8')
        );
        expect(
          manifest.dependencies['@carlinacms/module-booking']
        ).toBeUndefined();
        expect(JSON.stringify(manifest.carlinacms.recipes)).not.toContain(
          'booking'
        );
        const files = await collectSourceFiles(path.join(target, 'src'));
        expect(files.some(([relative]) => relative.includes('booking'))).toBe(
          false
        );
        expect(
          files.every(
            ([, source]) => !source.includes('@carlinacms/module-booking')
          )
        ).toBe(true);
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    }

    const root = await mkdtemp(
      path.join(tmpdir(), 'carlinacms-generated-default-')
    );
    const target = path.join(root, 'site');
    try {
      await cp(templateDirectory, target, { recursive: true });
      const manifest = JSON.parse(
        await readFile(path.join(target, 'package.json'), 'utf8')
      );
      expect(
        manifest.dependencies['@carlinacms/module-booking']
      ).toBeUndefined();
      expect(manifest.carlinacms.recipes).toBeUndefined();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('supports both CLI forms and rejects mixing deliberate profiles', async () => {
    const root = await mkdtemp(
      path.join(tmpdir(), 'carlinacms-create-crm-booking-')
    );
    try {
      for (const [name, flag] of [
        ['space', ['--with', 'crm-booking']],
        ['equals', ['--with=crm-booking']]
      ] as const) {
        const target = path.join(root, name);
        await execute(
          process.execPath,
          ['packages/cms-cli/src/cli.mjs', 'create', target, ...flag],
          { cwd: process.cwd() }
        );
        const manifest = JSON.parse(
          await readFile(path.join(target, 'package.json'), 'utf8')
        );
        expect(manifest.carlinacms.recipes).toEqual(
          recordedRecipes('crm-booking')
        );
        expect(manifest.dependencies['@carlinacms/module-booking']).toBe(
          platformVersion
        );
      }
      const invalidTarget = path.join(root, 'invalid');
      await expect(
        execute(
          process.execPath,
          [
            'packages/cms-cli/src/cli.mjs',
            'create',
            invalidTarget,
            '--with',
            'crm',
            '--with=crm-booking'
          ],
          { cwd: process.cwd() }
        )
      ).rejects.toMatchObject({ code: 1 });
      await expect(access(invalidTarget)).rejects.toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 30_000);

  it('is stable when the same profile is materialized twice', async () => {
    const { root, target } = await materializedSite('crm-booking');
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
      await materializeProfile(target, 'crm-booking');
      expect(await readFile(path.join(target, 'package.json'), 'utf8')).toBe(
        before.package
      );
      expect(
        await readFile(path.join(target, 'carlinacms.schema.json'), 'utf8')
      ).toBe(before.adoption);
      expect(await readFile(contributionsPath, 'utf8')).toBe(
        before.contributions
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
