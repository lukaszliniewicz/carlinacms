import { execFile } from 'node:child_process';
import {
  access,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { format, resolveConfig } from 'prettier';
import { describe, expect, it } from 'vitest';
import {
  applyRecipes,
  inspectRecipes,
  loadRecipeCatalogue,
  recipesForName,
  recordedRecipeDifferences,
  renderRecipeSet,
  resolveRecipeSet,
  SEAM_FILES
} from '../../packages/cms-cli/src/recipes.mjs';

const run = promisify(execFile);
const packageDirectory = path.resolve('packages/cms-cli');
const templateDirectory = path.join(packageDirectory, 'template', 'site');
const platformVersion: string = JSON.parse(
  await readFile('packages/cms-cli/package.json', 'utf8')
).version;
const catalogue = await loadRecipeCatalogue(packageDirectory, platformVersion);

const profiles = [...catalogue.profiles.keys()];

async function starter() {
  const root = await mkdtemp(path.join(tmpdir(), 'carlinacms-recipes-'));
  const target = path.join(root, 'site');
  await cp(templateDirectory, target, { recursive: true });
  return { root, target };
}

async function snapshot(directory: string, prefix = ''): Promise<string[]> {
  const lines: string[] = [];
  for (const entry of (
    await readdir(path.join(directory, prefix), { withFileTypes: true })
  ).sort((left, right) => left.name.localeCompare(right.name))) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      lines.push(...(await snapshot(directory, relative)));
    } else {
      lines.push(
        `${relative}\n${await readFile(path.join(directory, relative), 'utf8')}`
      );
    }
  }
  return lines;
}

async function addOneAtATime(target: string, ids: string[]) {
  for (const id of ids) {
    await applyRecipes({
      targetDirectory: target,
      packageDirectory,
      platformVersion,
      add: [id]
    });
  }
}

async function starterWithBookingAdoption(
  adoptedMigrations: (current: string[]) => string[]
) {
  const { root, target } = await starter();
  await applyRecipes({
    targetDirectory: target,
    packageDirectory,
    platformVersion,
    add: ['booking']
  });
  const adoptionPath = path.join(target, 'carlinacms.schema.json');
  const adoption = JSON.parse(await readFile(adoptionPath, 'utf8'));
  const owner = adoption.owners['@carlinacms/module-booking'];
  owner.adoptedMigrations = adoptedMigrations(owner.adoptedMigrations);
  await writeFile(adoptionPath, `${JSON.stringify(adoption, null, 2)}\n`);
  return { root, target };
}

describe('recipe catalogue', () => {
  it('has one recipe per module and ranks requirements first', () => {
    expect([...catalogue.recipes.keys()].sort()).toEqual([
      'booking',
      'calendar',
      'consent',
      'crm',
      'payments',
      'stripe-checkout'
    ]);
    expect(resolveRecipeSet(catalogue, ['stripe-checkout'])).toEqual([
      'crm',
      'consent',
      'booking',
      'payments',
      'stripe-checkout'
    ]);
    expect(resolveRecipeSet(catalogue, ['booking'])).toEqual([
      'crm',
      'booking'
    ]);
  });

  it('names every former creation profile and keeps the presets', () => {
    expect(profiles).toEqual([
      'crm',
      'crm-consent',
      'crm-booking',
      'crm-consent-booking',
      'crm-consent-booking-payments',
      'crm-consent-booking-payments-stripe-checkout',
      'crm-consent-booking-payments-stripe-checkout-calendar'
    ]);
    expect([...catalogue.presets.keys()].sort()).toEqual(['card', 'content']);
    expect(() => recipesForName(catalogue, 'news')).toThrow(/Unknown recipe/);
  });

  it('declares schema adoption that matches each package manifest', async () => {
    const owners = new Map<string, { schemaVersion: number; ids: string[] }>();
    const rendered = await renderRecipeSet(catalogue, ['calendar']);
    for (const [owner, entry] of Object.entries(rendered.owners) as [
      string,
      { schemaVersion: number; adoptedMigrations: string[] }
    ][]) {
      owners.set(owner, {
        schemaVersion: entry.schemaVersion,
        ids: entry.adoptedMigrations
      });
    }
    // ALTCHA only arrives with Consent and Booking together.
    const withPublicBooking = await renderRecipeSet(catalogue, [
      'consent',
      'booking'
    ]);
    for (const [owner, entry] of Object.entries(withPublicBooking.owners) as [
      string,
      { schemaVersion: number; adoptedMigrations: string[] }
    ][]) {
      owners.set(owner, {
        schemaVersion: entry.schemaVersion,
        ids: entry.adoptedMigrations
      });
    }
    const directories: Record<string, string> = {
      '@carlinacms/module-crm': 'packages/modules/crm',
      '@carlinacms/module-consent': 'packages/modules/consent',
      '@carlinacms/module-booking': 'packages/modules/booking',
      '@carlinacms/module-payments': 'packages/modules/payments',
      '@carlinacms/module-calendar': 'packages/modules/calendar',
      '@carlinacms/integration-altcha': 'packages/integration-altcha'
    };
    expect([...owners.keys()].sort()).toEqual(Object.keys(directories).sort());
    for (const [owner, directory] of Object.entries(directories)) {
      const manifest = JSON.parse(
        await readFile(path.join(directory, 'package.json'), 'utf8')
      );
      const migrations = JSON.parse(
        await readFile(
          path.join(directory, manifest.carlinacms.migrationManifest),
          'utf8'
        )
      );
      const recipe = owners.get(owner)!;
      expect(recipe.schemaVersion, owner).toBe(
        manifest.carlinacms.schemaVersion
      );
      expect(recipe.ids, owner).toEqual(
        migrations.migrations.map((migration: { id: string }) => migration.id)
      );
    }
  });
});

describe('recipe rendering', () => {
  it('renders the same files whatever order the recipes were named in', async () => {
    const forward = await renderRecipeSet(catalogue, [
      'crm',
      'consent',
      'booking'
    ]);
    const backward = await renderRecipeSet(catalogue, [
      'booking',
      'consent',
      'crm'
    ]);
    expect(
      [...forward.files.entries()].map(([k, v]) => [k, v.toString()])
    ).toEqual([...backward.files.entries()].map(([k, v]) => [k, v.toString()]));
  });

  it('adds the public booking flow only when Consent and Booking meet', async () => {
    const privateOnly = await renderRecipeSet(catalogue, ['booking']);
    expect(privateOnly.dependencies).not.toHaveProperty(
      '@carlinacms/integration-altcha'
    );
    expect([...privateOnly.files.keys()]).not.toContain(
      'src/routes/[locale]/booking/+page.svelte'
    );
    expect(
      privateOnly.files.get(SEAM_FILES.contributions)!.toString()
    ).toContain('bookingContribution()');
    const joined = await renderRecipeSet(catalogue, [
      'consent',
      'booking',
      'payments'
    ]);
    const contributions = joined.files
      .get(SEAM_FILES.contributions)!
      .toString();
    expect(contributions).toMatch(
      /export const booking = bookingContribution\(\{\n {2}publicReservation: true,\n {2}payments: true\n\}\);/
    );
    expect(contributions.indexOf('consent,')).toBeLessThan(
      contributions.indexOf('altchaContribution()')
    );
    expect(contributions.indexOf('crmContribution()')).toBeGreaterThan(
      contributions.indexOf('paymentsContribution()')
    );
  });

  it.each(profiles)(
    'renders prettier-clean composition files for %s',
    async (profile) => {
      const rendered = await renderRecipeSet(
        catalogue,
        recipesForName(catalogue, profile)
      );
      const options = await resolveConfig(
        path.join(templateDirectory, '.prettierrc.json')
      );
      for (const relative of Object.values(SEAM_FILES)) {
        const source = rendered.files.get(relative)!.toString();
        expect(
          await format(source, { ...options, filepath: relative }),
          relative
        ).toBe(source);
      }
    }
  );
});

describe('carlinacms add', () => {
  it.each(profiles)(
    'builds %s one module at a time exactly as direct creation does',
    async (profile) => {
      const ids = resolveRecipeSet(
        catalogue,
        recipesForName(catalogue, profile)
      );
      const direct = await starter();
      const added = await starter();
      try {
        await applyRecipes({
          targetDirectory: direct.target,
          packageDirectory,
          platformVersion,
          add: ids
        });
        await addOneAtATime(added.target, ids);
        expect(await snapshot(added.target)).toEqual(
          await snapshot(direct.target)
        );
        const second = await applyRecipes({
          targetDirectory: added.target,
          packageDirectory,
          platformVersion,
          add: ids
        });
        expect(second.added).toEqual([]);
        expect(second.files).toEqual([]);
      } finally {
        await rm(direct.root, { recursive: true, force: true });
        await rm(added.root, { recursive: true, force: true });
      }
    }
  );

  it('reaches the same site in the opposite order, adding requirements itself', async () => {
    const direct = await starter();
    const reversed = await starter();
    try {
      await applyRecipes({
        targetDirectory: direct.target,
        packageDirectory,
        platformVersion,
        add: ['calendar']
      });
      const order = [
        'calendar',
        'stripe-checkout',
        'payments',
        'booking',
        'consent',
        'crm'
      ];
      for (const id of order) {
        await applyRecipes({
          targetDirectory: reversed.target,
          packageDirectory,
          platformVersion,
          add: [id]
        });
      }
      expect(await snapshot(reversed.target)).toEqual(
        await snapshot(direct.target)
      );
    } finally {
      await rm(direct.root, { recursive: true, force: true });
      await rm(reversed.root, { recursive: true, force: true });
    }
  });

  it('records the recipes, the dependency, the owner and the adoption', async () => {
    const { root, target } = await starter();
    try {
      const result = await applyRecipes({
        targetDirectory: target,
        packageDirectory,
        platformVersion,
        add: ['booking']
      });
      expect(result.added).toEqual(['crm', 'booking']);
      expect(result.implied).toEqual(['crm']);
      expect(result.addedDependencies).toEqual([
        '@carlinacms/module-booking',
        '@carlinacms/module-crm'
      ]);
      const manifest = JSON.parse(
        await readFile(path.join(target, 'package.json'), 'utf8')
      );
      expect(manifest.carlinacms.recipes).toEqual(['booking', 'crm']);
      expect(manifest.carlinacms.features).toBeUndefined();
      expect(manifest.dependencies['@carlinacms/module-booking']).toBe(
        platformVersion
      );
      const adoption = JSON.parse(
        await readFile(path.join(target, 'carlinacms.schema.json'), 'utf8')
      );
      expect(adoption.owners['@carlinacms/module-booking'].mode).toBe(
        'site-history'
      );
      expect(
        await readFile(path.join(target, '.env.example'), 'utf8')
      ).toContain('BOOKING_COMMUNICATION_INTERNAL_LOCALE=');
      // Nothing near a database: no migration journal and no SQL appear.
      expect(await readdir(target)).not.toContain('drizzle');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('writes nothing on a dry run', async () => {
    const { root, target } = await starter();
    try {
      const before = await snapshot(target);
      const result = await applyRecipes({
        targetDirectory: target,
        packageDirectory,
        platformVersion,
        add: ['crm'],
        dryRun: true
      });
      expect(result.files.length).toBeGreaterThan(0);
      expect(await snapshot(target)).toEqual(before);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('stops on a hand-edited composition file and overwrites it only on request', async () => {
    const { root, target } = await starter();
    try {
      await addOneAtATime(target, ['crm']);
      const file = path.join(target, SEAM_FILES.modules);
      await writeFile(file, `${await readFile(file, 'utf8')}// site edit\n`);
      const before = await snapshot(target);
      await expect(
        applyRecipes({
          targetDirectory: target,
          packageDirectory,
          platformVersion,
          add: ['consent']
        })
      ).rejects.toThrow(/selected-modules\.ts/);
      expect(await snapshot(target)).toEqual(before);
      const forced = await applyRecipes({
        targetDirectory: target,
        packageDirectory,
        platformVersion,
        add: ['consent'],
        force: true
      });
      expect(forced.overwritten).toContain(SEAM_FILES.modules);
      expect(await readFile(file, 'utf8')).toContain('consentCmsModule');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('refuses a site on another release train', async () => {
    const { root, target } = await starter();
    try {
      const manifestPath = path.join(target, 'package.json');
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
      manifest.dependencies['@carlinacms/sveltekit'] = '0.0.1';
      await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
      await expect(
        applyRecipes({
          targetDirectory: target,
          packageDirectory,
          platformVersion,
          add: ['crm']
        })
      ).rejects.toThrow(/0\.0\.1/);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('reads the pre-recipe record and converts it', async () => {
    const { root, target } = await starter();
    try {
      await applyRecipes({
        targetDirectory: target,
        packageDirectory,
        platformVersion,
        add: ['crm', 'consent']
      });
      const manifestPath = path.join(target, 'package.json');
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
      delete manifest.carlinacms.recipes;
      manifest.carlinacms.features = ['crm-consent'];
      await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
      const result = await applyRecipes({
        targetDirectory: target,
        packageDirectory,
        platformVersion,
        add: ['booking']
      });
      expect(result.convertedLegacyRecord).toBe(true);
      const converted = JSON.parse(await readFile(manifestPath, 'utf8'));
      expect(converted.carlinacms.recipes).toEqual([
        'booking',
        'consent',
        'crm'
      ]);
      expect(converted.carlinacms.features).toBeUndefined();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('doctor recipe checks', () => {
  it('passes for a site built from recipes and names what drifted', async () => {
    const { root, target } = await starter();
    try {
      await applyRecipes({
        targetDirectory: target,
        packageDirectory,
        platformVersion,
        add: ['consent']
      });
      const ok = await inspectRecipes({
        projectDirectory: target,
        packageDirectory,
        platformVersion
      });
      expect(ok.find((item) => item.code === 'recipe-state')?.status).toBe(
        'ok'
      );

      const modules = path.join(target, SEAM_FILES.modules);
      await writeFile(
        modules,
        (await readFile(modules, 'utf8')).replaceAll(
          'consentCmsModule',
          'removed'
        )
      );
      const manifestPath = path.join(target, 'package.json');
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
      delete manifest.dependencies['@carlinacms/module-consent'];
      await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
      const broken = await inspectRecipes({
        projectDirectory: target,
        packageDirectory,
        platformVersion
      });
      const state = broken.find((item) => item.code === 'recipe-state');
      expect(state?.status).toBe('error');
      expect(state?.message).toContain('consentCmsModule');
      expect(state?.message).toContain('@carlinacms/module-consent');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('is silent about recipes in an ordinary starter', async () => {
    const { root, target } = await starter();
    try {
      const results = await inspectRecipes({
        projectDirectory: target,
        packageDirectory,
        platformVersion
      });
      expect(results.every((item) => item.status === 'ok')).toBe(true);
      expect(results).toEqual([
        {
          status: 'ok',
          code: 'recipes',
          message: 'No optional recipes are selected.'
        }
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('expands a legacy creation profile to the full closure it recorded', async () => {
    const { root, target } = await starter();
    try {
      await applyRecipes({
        targetDirectory: target,
        packageDirectory,
        platformVersion,
        add: ['calendar']
      });
      const manifestPath = path.join(target, 'package.json');
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
      delete manifest.carlinacms.recipes;
      manifest.carlinacms.features = [
        'crm-consent-booking-payments-stripe-checkout-calendar'
      ];
      await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

      const legacy = await inspectRecipes({
        projectDirectory: target,
        packageDirectory,
        platformVersion
      });
      expect(
        legacy.find((item) => item.code === 'recipe-record')
      ).toMatchObject({ status: 'warning' });
      expect(legacy.some((item) => item.code === 'recipe-requires')).toBe(
        false
      );
      expect(legacy.find((item) => item.code === 'recipe-state')).toMatchObject(
        {
          status: 'ok',
          message: expect.stringContaining(
            'Recipes crm, consent, booking, payments, stripe-checkout, calendar match'
          )
        }
      );

      // The same incomplete set, recorded as recipes rather than as a
      // legacy profile, is still missing its requirements.
      delete manifest.carlinacms.features;
      manifest.carlinacms.recipes = ['calendar'];
      await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
      const recorded = await inspectRecipes({
        projectDirectory: target,
        packageDirectory,
        platformVersion
      });
      expect(
        recorded.find((item) => item.code === 'recipe-requires')
      ).toMatchObject({
        status: 'error',
        message:
          'The recorded recipes need crm, consent, booking, payments, stripe-checkout too. Run carlinacms add crm consent booking payments stripe-checkout.'
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('accepts adoption that is a prefix of the recipe list', async () => {
    const { root, target } = await starterWithBookingAdoption((current) =>
      current.slice(0, 14)
    );
    try {
      const results = await inspectRecipes({
        projectDirectory: target,
        packageDirectory,
        platformVersion
      });
      expect(
        results.find((item) => item.code === 'recipe-state')
      ).toMatchObject({ status: 'ok' });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it.each([
    {
      name: 'a gap',
      adoptedMigrations: (current: string[]) =>
        current.filter((_, index) => index !== 1)
    },
    {
      name: 'an out-of-order list',
      adoptedMigrations: (current: string[]) => [
        current[1],
        current[0],
        ...current.slice(2)
      ]
    },
    {
      name: 'an id outside the recipe',
      adoptedMigrations: (current: string[]) => [
        ...current.slice(0, -1),
        '@carlinacms/module-booking:9999'
      ]
    }
  ])('rejects adoption with $name', async ({ adoptedMigrations }) => {
    const { root, target } =
      await starterWithBookingAdoption(adoptedMigrations);
    try {
      const results = await inspectRecipes({
        projectDirectory: target,
        packageDirectory,
        platformVersion
      });
      const state = results.find((item) => item.code === 'recipe-state');
      expect(state?.status).toBe('error');
      expect(state?.message).toContain(
        '@carlinacms/module-booking schema adoption is not recorded as the recipe has it'
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('the command line', () => {
  it('reports a forced refresh by recipe and keeps removed output as advice', async () => {
    const { root, target } = await starter();
    try {
      const cli = path.join(packageDirectory, 'src/cli.mjs');
      await run(process.execPath, [
        cli,
        'add',
        'booking',
        'consent',
        '--cwd',
        target
      ]);
      const manifestPath = path.join(target, 'package.json');
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
      expect(manifest.carlinacms.recipeOutput.files).toContain(
        'src/routes/[locale]/booking/+page.server.ts'
      );
      manifest.carlinacms.recipeOutput.files.push(
        'src/routes/[locale]/old/+page.server.ts'
      );
      manifest.carlinacms.recipeOutput.dependencies.push(
        '@carlinacms/old-contracts'
      );
      await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
      const edited = path.join(
        target,
        'src/routes/[locale]/booking/+page.server.ts'
      );
      await writeFile(
        edited,
        `${await readFile(edited, 'utf8')}// site edit\n`
      );
      const forced = await run(process.execPath, [
        cli,
        'add',
        'booking',
        '--force',
        '--cwd',
        target
      ]);
      expect(forced.stderr).toContain('Commit first');
      expect(forced.stdout).toContain('Refreshed booking');
      expect(forced.stdout).toContain('booking:');
      expect(forced.stdout).toContain(
        'src/routes/[locale]/booking/+page.server.ts'
      );
      expect(forced.stdout).toContain(
        'No longer written by the refreshed recipes (not deleted): src/routes/[locale]/old/+page.server.ts'
      );
      expect(forced.stdout).toContain('@carlinacms/old-contracts');
      expect(await readFile(edited, 'utf8')).not.toContain('// site edit');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('reports a recipe file an earlier release wrote and the current recipes do not', async () => {
    const { root, target } = await starter();
    try {
      const cli = path.join(packageDirectory, 'src/cli.mjs');
      await run(process.execPath, [
        cli,
        'add',
        'stripe-checkout',
        '--cwd',
        target
      ]);
      const retired = 'src/lib/site/server/booking-payment-return-locale.ts';
      const retiredPath = path.join(target, retired);
      await mkdir(path.dirname(retiredPath), { recursive: true });
      await writeFile(
        retiredPath,
        'export const uniqueBookingPaymentReturnLocale = () => undefined;\n'
      );
      // A site from before the output record: only the file is evidence.
      const manifestPath = path.join(target, 'package.json');
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
      delete manifest.carlinacms.recipeOutput;
      await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

      const added = await run(process.execPath, [
        cli,
        'add',
        'stripe-checkout',
        '--force',
        '--cwd',
        target
      ]);
      expect(added.stdout).toContain(
        `No longer written by the refreshed recipes (not deleted): ${retired}`
      );
      expect(added.stdout).toContain(
        'can be removed once the site no longer imports it'
      );
      expect(await readFile(retiredPath, 'utf8')).toContain(
        'uniqueBookingPaymentReturnLocale'
      );

      const upgraded = await recordedRecipeDifferences({
        projectDirectory: target,
        packageDirectory,
        platformVersion,
        packageManifest: JSON.parse(await readFile(manifestPath, 'utf8'))
      });
      expect(upgraded.retiredFiles.map((file) => file.path)).toContain(retired);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('says when a forced refresh has nothing to change', async () => {
    const { root, target } = await starter();
    try {
      const cli = path.join(packageDirectory, 'src/cli.mjs');
      await run(process.execPath, [cli, 'add', 'booking', '--cwd', target]);
      const again = await run(process.execPath, [
        cli,
        'add',
        'booking',
        '--force',
        '--cwd',
        target
      ]);
      expect(again.stdout).toContain(
        'Nothing to change: booking is already recorded and its files match the recipe output.'
      );
      expect(again.stdout).not.toContain('Nothing to add');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('restores a dependency a recorded recipe declares and names the install', async () => {
    const { root, target } = await starter();
    try {
      const cli = path.join(packageDirectory, 'src/cli.mjs');
      await run(process.execPath, [cli, 'add', 'booking', '--cwd', target]);
      const manifestPath = path.join(target, 'package.json');
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
      expect(manifest.dependencies['@carlinacms/module-booking']).toBeDefined();
      delete manifest.dependencies['@carlinacms/module-booking'];
      await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
      const again = await run(process.execPath, [
        cli,
        'add',
        'booking',
        '--force',
        '--cwd',
        target
      ]);
      expect(again.stdout).not.toContain('Nothing to change');
      expect(again.stdout).toContain(
        'Restored dependencies the recipes declare: @carlinacms/module-booking.'
      );
      expect(again.stdout).toContain('pnpm install');
      expect(
        JSON.parse(await readFile(manifestPath, 'utf8')).dependencies[
          '@carlinacms/module-booking'
        ]
      ).toBeDefined();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('gives the content preset a posts collection with public routes', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'carlinacms-content-'));
    const site = path.join(root, 'content');
    const plain = path.join(root, 'plain');
    try {
      const cli = path.join(packageDirectory, 'src/cli.mjs');
      const creation = [
        cli,
        'create',
        site,
        '--name',
        'Content Site',
        '--site-id',
        'content-site',
        '--site-url',
        'https://content.example',
        '--country-code',
        'GB',
        '--mail-from',
        'website@example.com'
      ];
      const created = await run(process.execPath, [
        ...creation,
        '--preset',
        'content'
      ]);
      expect(created.stdout).toContain(
        'the starter pages and a posts collection'
      );
      expect(
        await readFile(path.join(site, 'src/lib/site/module.ts'), 'utf8')
      ).toContain('collections: siteCollections');
      for (const relative of [
        'src/lib/site/collections.ts',
        'src/routes/[locale]/posts/+page.server.ts',
        'src/routes/[locale]/posts/[slug]/+page.server.ts'
      ]) {
        await expect(
          access(path.join(site, relative))
        ).resolves.toBeUndefined();
      }
      expect(
        await readFile(path.join(site, 'vite.config.ts'), 'utf8')
      ).toContain('carlinaCms()');

      await run(process.execPath, [
        ...creation.slice(0, 2),
        plain,
        ...creation.slice(3)
      ]);
      expect(
        await readFile(path.join(plain, 'src/lib/site/module.ts'), 'utf8')
      ).not.toContain('collections:');
      await expect(
        access(path.join(plain, 'src/routes/[locale]/posts/+page.server.ts'))
      ).rejects.toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('lists recipes and adds one with --dry-run', async () => {
    const { root, target } = await starter();
    try {
      const cli = path.join(packageDirectory, 'src/cli.mjs');
      const list = await run(process.execPath, [cli, 'add', '--list']);
      expect(list.stdout).toContain('stripe-checkout (needs payments)');
      const dry = await run(process.execPath, [
        cli,
        'add',
        'crm',
        '--dry-run',
        '--cwd',
        target
      ]);
      expect(dry.stdout).toContain('Would add crm.');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
