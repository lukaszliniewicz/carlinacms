import { execFile } from 'node:child_process';
import {
  access,
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { createApplicationRuntime } from '@carlinacms/core/application-runtime';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import { composeSite } from '@carlinacms/sveltekit/server/composition';
import {
  materializeProfile,
  recordedRecipes,
  profileManifest
} from '../helpers/profile-recipes';
import { selectedContributions } from '../fixtures/profiles/crm/src/lib/site/server/selected-contributions';
import { createSiteCompositionHealthRuntime } from '../../packages/cms-cli/template/site/src/lib/site/server/capability-runtime';
import { createSiteReadinessResponse } from '../../packages/cms-cli/template/site/src/lib/site/server/health-readiness';

const execute = promisify(execFile);
const packageDirectory = path.resolve('packages/cms-cli');
const templateDirectory = path.join(packageDirectory, 'template', 'site');
const platformVersion: string = JSON.parse(
  await readFile('packages/cms-cli/package.json', 'utf8')
).version;

const testKey = (byte: number) => Buffer.alloc(32, byte).toString('base64url');

// The engine reads none of the site fields beyond localization and ids.
const site = {
  id: 'test-site',
  name: 'Test site',
  localization: { primaryLocale: 'en', fallbackLocale: 'en', locales: [] }
} as unknown as SiteDefinition;

function configuredEnvironment(
  overrides: NodeJS.ProcessEnv = {}
): NodeJS.ProcessEnv {
  return {
    CRM_DEFAULT_PHONE_COUNTRY: 'PL',
    CRM_LOOKUP_ACTIVE_KEY_ID: 'current',
    CRM_LOOKUP_KEYS_JSON: JSON.stringify([
      { id: 'current', key: testKey(1) },
      { id: 'retiring', key: testKey(2) }
    ]),
    CRM_RECTIFICATION_HMAC_KEY: testKey(3),
    ...overrides
  };
}

/** The readiness response for the overlay's contributions over a stub database. */
function readinessFor(
  environment: NodeJS.ProcessEnv,
  execute: () => Promise<unknown>
): Promise<Response> {
  const composition = composeSite({
    site,
    registry: { hasModule: (id: string) => id === 'crm' },
    database: () => ({ execute }),
    contributions: selectedContributions,
    environment: () => environment
  });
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

async function materializedCrmSite() {
  const root = await mkdtemp(path.join(tmpdir(), 'carlinacms-generated-crm-'));
  const target = path.join(root, 'site');
  await cp(templateDirectory, target, { recursive: true });
  await materializeProfile(target, 'crm');
  return { root, target };
}

describe('generated CRM creation overlay', () => {
  it('materializes complete private CRM composition without changing the base template', async () => {
    const { root, target } = await materializedCrmSite();
    try {
      const packageManifest = JSON.parse(
        await readFile(path.join(target, 'package.json'), 'utf8')
      );
      const adoptionManifest = JSON.parse(
        await readFile(path.join(target, 'carlinacms.schema.json'), 'utf8')
      );
      const environment = await readFile(
        path.join(target, '.env.example'),
        'utf8'
      );
      const contributions = await readFile(
        path.join(target, 'src/lib/site/server/selected-contributions.ts'),
        'utf8'
      );
      const screens = await readFile(
        path.join(target, 'src/lib/site/selected-admin-screens.ts'),
        'utf8'
      );

      expect(packageManifest.carlinacms.recipes).toEqual(
        recordedRecipes('crm')
      );
      expect(packageManifest.dependencies['@carlinacms/module-crm']).toBe(
        platformVersion
      );
      expect(
        packageManifest.carlinacms.schema.owners['@carlinacms/module-crm']
      ).toBe(6);
      expect(
        adoptionManifest.owners['@carlinacms/sveltekit'].schemaVersion
      ).toBe(11);
      expect(adoptionManifest.owners['@carlinacms/module-crm']).toEqual({
        schemaVersion: 6,
        mode: 'site-history',
        sourceJournal: 'drizzle/meta/_journal.json',
        adoptedMigrations: [
          '@carlinacms/module-crm:0001',
          '@carlinacms/module-crm:0002',
          '@carlinacms/module-crm:0003',
          '@carlinacms/module-crm:0004',
          '@carlinacms/module-crm:0005',
          '@carlinacms/module-crm:0006'
        ]
      });
      expect(environment).toContain(
        'CRM_LOOKUP_ACTIVE_KEY_ID=replace-with-active-key-id'
      );
      expect(environment).toContain(
        'CRM_RECTIFICATION_HMAC_KEY=replace-with-a-distinct-base64url-32-byte-or-longer-key'
      );
      expect(contributions).toContain('crmContribution()');
      // CRM alone mounts no retention coordinator.
      expect(contributions).not.toMatch(
        /dataSubjectRetentionContribution|createDataSubjectRetentionCoordinator/u
      );
      expect(screens).toContain('...crmAdminScreenComponents');
      expect(screens).not.toMatch(/\/server\//u);
      // The contribution owns the wiring, readiness and administration screen.
      for (const retired of [
        'src/lib/site/server/crm-composition.ts',
        'src/lib/site/server/crm-config.ts',
        'src/lib/site/server/crm-database.ts',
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
        expect(await readFile(path.join(target, seam), 'utf8')).toBe(
          await readFile(path.join(templateDirectory, seam), 'utf8')
        );
      }

      const publicFiles = [
        'src/routes/api/[...path]/+server.ts',
        'src/routes/sitemap.xml/+server.ts',
        'src/routes/[locale]/+page.server.ts'
      ];
      for (const file of publicFiles) {
        expect(await readFile(path.join(target, file), 'utf8')).not.toMatch(
          /crm/iu
        );
      }
      expect(
        await readFile(
          path.join(templateDirectory, 'src/lib/site/selected-modules.ts'),
          'utf8'
        )
      ).not.toMatch(/crm/iu);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('reports the packaged placeholders and an unavailable schema as a terse 503', async () => {
    const feature = await profileManifest('crm');
    let probes = 0;
    const available = async () => {
      probes += 1;
    };
    const unavailable = async () => {
      throw new Error('crm_parties is missing');
    };

    const placeholder = await readinessFor(feature.env, available);
    const missingSchema = await readinessFor(
      configuredEnvironment(),
      unavailable
    );
    for (const response of [placeholder, missingSchema]) {
      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toEqual({ status: 'unavailable' });
    }

    probes = 0;
    const healthy = await readinessFor(configuredEnvironment(), available);
    expect(healthy.status).toBe(200);
    await expect(healthy.json()).resolves.toEqual({ status: 'ok' });
    expect(probes).toBe(1);
  });

  it('translates broken core configuration in the readiness response', async () => {
    const coreConfigurationFailure = () => {
      throw new Error('DATABASE_URL is missing');
    };

    const readinessResponse = await createSiteReadinessResponse({
      validateRuntimeConfiguration: coreConfigurationFailure,
      probeDatabase: async () => undefined,
      assertAuthSigningReady: async () => undefined,
      applicationRuntime: { health: async () => [] }
    });
    expect(readinessResponse.status).toBe(503);
    await expect(readinessResponse.json()).resolves.toEqual({
      status: 'unavailable'
    });
  });

  it('rejects malformed or repeated --with before creating a project', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'carlinacms-create-crm-'));
    try {
      for (const args of [
        ['create', path.join(root, 'missing-value'), '--with'],
        ['create', path.join(root, 'unknown'), '--with=unknown'],
        ['create', path.join(root, 'duplicate'), '--with', 'crm', '--with=crm']
      ]) {
        await expect(
          execute(process.execPath, ['packages/cms-cli/src/cli.mjs', ...args], {
            cwd: process.cwd()
          })
        ).rejects.toMatchObject({ code: 1 });
        await expect(access(args[1])).rejects.toThrow();
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('creates CRM only when explicitly selected and records its isolated profile state', async () => {
    const root = await mkdtemp(
      path.join(tmpdir(), 'carlinacms-create-crm-success-')
    );
    try {
      for (const [name, featureFlag] of [
        ['space', ['--with', 'crm']],
        ['equals', ['--with=crm']]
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
        const adoption = JSON.parse(
          await readFile(path.join(target, 'carlinacms.schema.json'), 'utf8')
        );
        const profile = JSON.parse(
          await readFile(path.join(target, '.carlinacms-profile.json'), 'utf8')
        );
        expect(manifest.carlinacms.recipes).toEqual(recordedRecipes('crm'));
        expect(manifest.dependencies['@carlinacms/module-crm']).toBe(
          platformVersion
        );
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
        await expect(
          readFile(
            path.join(target, 'src/lib/site/server/selected-contributions.ts'),
            'utf8'
          )
        ).resolves.toContain('crmContribution()');
        await expect(
          access(path.join(target, 'src/routes/admin/crm/+page.server.ts'))
        ).rejects.toThrow();
        expect(profile).toMatchObject({
          formatVersion: 1,
          profile: 'default-editorial'
        });
        // The engine's administration mount serves the contributed screen.
        expect(profile.files).toHaveProperty(
          'src/routes/admin/[...path]/+page.server.ts'
        );
      }

      const defaultTarget = path.join(root, 'default');
      await execute(
        process.execPath,
        ['packages/cms-cli/src/cli.mjs', 'create', defaultTarget],
        { cwd: process.cwd() }
      );
      const defaultManifest = JSON.parse(
        await readFile(path.join(defaultTarget, 'package.json'), 'utf8')
      );
      expect(defaultManifest.carlinacms.recipes).toBeUndefined();
      expect(defaultManifest.dependencies).not.toHaveProperty(
        '@carlinacms/module-crm'
      );
      await expect(
        readFile(
          path.join(
            defaultTarget,
            'src/lib/site/server/selected-contributions.ts'
          ),
          'utf8'
        )
      ).resolves.not.toMatch(/crm/iu);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 30_000);

  it('rejects a symbolic-link target without touching either target path', async () => {
    const root = await mkdtemp(
      path.join(tmpdir(), 'carlinacms-create-symlink-')
    );
    const outside = path.join(root, 'outside');
    try {
      await mkdir(outside);
      await writeFile(path.join(outside, 'sentinel.txt'), 'unchanged\n');
      for (const [name, featureFlag] of [
        ['default-link', []],
        ['crm-link', ['--with', 'crm']]
      ] as const) {
        const target = path.join(root, name);
        await symlink(outside, target, 'dir');
        await expect(
          execute(
            process.execPath,
            ['packages/cms-cli/src/cli.mjs', 'create', target, ...featureFlag],
            { cwd: process.cwd() }
          )
        ).rejects.toMatchObject({ code: 1 });
        expect((await lstat(target)).isSymbolicLink()).toBe(true);
        expect(await readdir(outside)).toEqual(['sentinel.txt']);
        expect(await readFile(path.join(outside, 'sentinel.txt'), 'utf8')).toBe(
          'unchanged\n'
        );
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
