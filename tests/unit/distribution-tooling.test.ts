import { compactCode } from '../helpers/source-contracts';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { mergeConfig, resolveConfig } from 'vite';
import {
  adoptProfile,
  inspectProfile,
  syncProfile
} from '../../packages/cms-cli/src/profile-manager.mjs';
import {
  carlinaCms,
  carlinaCmsCodeSplitting
} from '../../packages/cms-sveltekit/src/vite.js';

const execute = promisify(execFile);
const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url));
const packageRoots = [
  'packages/cms-core',
  'packages/domain-contracts',
  'packages/cms-sveltekit',
  'packages/cms-agent',
  'packages/cms-media',
  'packages/cms-cli',
  'packages/integration-altcha',
  'packages/integration-google-calendar',
  'packages/integration-icalendar',
  'packages/integration-stripe-checkout',
  'packages/integration-turnstile',
  'packages/modules/calendar',
  'packages/modules/documentation',
  'packages/modules/news',
  'packages/modules/people',
  'packages/modules/contact',
  'packages/modules/consent',
  'packages/modules/crm',
  'packages/modules/booking',
  'packages/modules/payments'
] as const;

async function manifest(root: string) {
  return JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
}

async function releaseTrainPackageRoots(): Promise<string[]> {
  const roots: string[] = [];
  for (const parent of ['packages', 'packages/modules']) {
    for (const entry of await readdir(parent, { withFileTypes: true })) {
      if (
        !entry.isDirectory() ||
        (parent === 'packages' && entry.name === 'modules')
      ) {
        continue;
      }
      const root = path.join(parent, entry.name);
      try {
        const item = await manifest(root);
        if (item.carlinacms?.releaseTrain === 'platform') roots.push(root);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
  }
  return roots.sort();
}

describe('CarlinaCMS distribution tooling', () => {
  it('keeps module engine ranges and recipe dependencies on the current train', async () => {
    const { version } = await manifest('packages/cms-core');
    for (const root of packageRoots.filter(
      (root) =>
        root.startsWith('packages/modules/') ||
        root.startsWith('packages/integration-')
    )) {
      const source = await readFile(
        path.join(root, 'src/definition.ts'),
        'utf8'
      );
      expect(
        source.match(/engineVersion:\s*['"]([^'"]+)['"]/u)?.[1],
        root
      ).toBe(`^${version}`);
    }
    // The starter's site module and any preset that replaces it; a preset
    // without its own site module keeps the starter's.
    const engineRange = (source: string) =>
      source.match(/engineVersion:\s*['"]([^'"]+)['"]/u)?.[1];
    const starterModule =
      'packages/cms-cli/template/site/src/lib/site/module.ts';
    expect(
      engineRange(await readFile(starterModule, 'utf8')),
      starterModule
    ).toBe(`^${version}`);
    const presetRoot = 'packages/cms-cli/template/presets';
    for (const preset of await readdir(presetRoot)) {
      const modulePath = path.join(
        presetRoot,
        preset,
        'src/lib/site/module.ts'
      );
      const source = await readFile(modulePath, 'utf8').catch(
        (error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return undefined;
          throw error;
        }
      );
      if (source === undefined) continue;
      expect(engineRange(source), modulePath).toBe(`^${version}`);
    }
    const recipeRoot = 'packages/cms-cli/template/recipes';
    for (const entry of await readdir(recipeRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const recipe = JSON.parse(
        await readFile(path.join(recipeRoot, entry.name, 'recipe.json'), 'utf8')
      );
      expect(recipe.platformVersion, entry.name).toBe(version);
      for (const [label, fragment] of [
        ['base', recipe],
        ...Object.entries(recipe.with ?? {})
      ] as [string, { dependencies?: Record<string, string> }][]) {
        for (const [name, declared] of Object.entries(
          fragment.dependencies ?? {}
        )) {
          expect(declared, `${entry.name} ${label}: ${name}`).toBe(version);
        }
      }
    }
  });
  it('enumerates every platform package in every release gate', async () => {
    const discovered = await releaseTrainPackageRoots();
    expect([...packageRoots].sort()).toEqual(discovered);

    for (const scriptPath of [
      'scripts/sync-release-metadata.mjs',
      'scripts/verify-package-artifacts.mjs',
      'scripts/verify-release-tags.mjs'
    ]) {
      const source = await readFile(scriptPath, 'utf8');
      for (const root of discovered) expect(source).toContain(root);
    }

    const releaseSync = await readFile(
      'scripts/sync-release-metadata.mjs',
      'utf8'
    );
    expect(releaseSync).toContain(`engineVersion: ['"]\\^[^'"]+['"]`);

    const crmStarterVerifier = await readFile(
      'scripts/verify-crm-starter.mjs',
      'utf8'
    );
    expect(crmStarterVerifier).toContain('releaseTrainPackageNames');
    expect(crmStarterVerifier).not.toContain('expectedPackageCount');
  });

  it('keeps registry credentials out of committed configuration', async () => {
    const workflow = await readFile(
      '.github/workflows/publish-packages.yml',
      'utf8'
    );
    const root = await manifest('.');

    await expect(readFile('.npmrc', 'utf8')).rejects.toMatchObject({
      code: 'ENOENT'
    });
    expect(workflow).toContain('id-token: write');
    expect(workflow).toContain('registry-url: https://registry.npmjs.org');
    expect(workflow).toContain('npm install -g npm@^11.5.1');
    expect(workflow).not.toContain('NODE_AUTH_TOKEN');
    expect(workflow).not.toContain('secrets.');
    expect(workflow.match(/registry-url: \S+/gu)).toEqual([
      'registry-url: https://registry.npmjs.org'
    ]);
    expect(workflow).toContain(
      'git config user.name "CarlinaCMS release workflow"'
    );
    expect(workflow).toContain(
      'git config user.email "release@carlinacms.invalid"'
    );
    // Publication uploads the verified archives; it must never repack them.
    expect(root.scripts['release:publish']).toBe(
      'node scripts/publish-package-artifacts.mjs && changeset git-tag'
    );
    expect(root.scripts['release:publish']).not.toContain('changeset publish');
    expect(workflow).toContain('node scripts/publish-package-artifacts.mjs');
    expect(workflow).not.toContain('changeset publish');
    expect(workflow).not.toMatch(/pnpm (?:release:)?(?:publish|pack)\b/);
    // The archives are packed once, by starter:verify, then pinned by digest;
    // the workflow runs the same gates release:verify does.
    for (const gate of [
      'pnpm quality:static',
      'pnpm starter:verify',
      'pnpm test',
      'pnpm reference:verify'
    ]) {
      expect(workflow).toContain(gate);
      expect(root.scripts['release:verify']).toContain(gate);
    }
    expect(workflow.match(/pnpm starter:verify/g)).toHaveLength(1);
    expect(workflow).toContain('--expect-set-digest');
    expect(workflow.indexOf('pnpm starter:verify')).toBeLessThan(
      workflow.indexOf('--expect-set-digest')
    );
    expect(workflow.lastIndexOf('--expect-set-digest')).toBeGreaterThan(
      workflow.indexOf('pnpm reference:verify')
    );
    expect(workflow).toContain('node-version: 24');
  });

  it('tests both supported Node lines and packs release archives on Node 24', async () => {
    for (const root of [
      '.',
      'apps/reference-site',
      'packages/cms-cli/template/site'
    ]) {
      expect((await manifest(root)).engines.node, root).toBe(
        '^24.15.0 || >=26.0.0'
      );
    }
    const workflow = await readFile(
      '.github/workflows/distribution-ci.yml',
      'utf8'
    );
    // The platform and packed-starter jobs run both supported runtime lines.
    expect(workflow.match(/node: \[24, 26\]/gu)).toHaveLength(2);
    expect(
      workflow.match(/node-version: \$\{\{ matrix\.node \}\}/gu)
    ).toHaveLength(2);
    // The engine and browser matrices prove engines and the editor, not the
    // runtime line, and stay on the lower supported line. The SvelteKit 2
    // packed consumer does the same.
    expect(workflow.match(/node-version: 24\n/gu)).toHaveLength(4);
    const publish = await readFile(
      '.github/workflows/publish-packages.yml',
      'utf8'
    );
    expect(publish).toContain('node-version: 24');
    expect(publish).not.toMatch(/node-version: 26(?:\s|$)/u);
  });

  it('publishes one public immutable release train', async () => {
    const manifests = await Promise.all(
      packageRoots.map((root) => manifest(root))
    );
    expect(new Set(manifests.map((item) => item.version)).size).toBe(1);
    for (const item of manifests) {
      expect(item.name).toMatch(/^@carlinacms\//);
      expect(item.private).not.toBe(true);
      expect(item.license).toBe('MIT');
      expect(item.publishConfig).toEqual({ access: 'public' });
      expect(item.publishConfig).not.toHaveProperty('registry');
      expect(item.repository.url).toBe(
        'git+https://github.com/lukaszliniewicz/carlinacms.git'
      );
      expect(item.homepage).toBe(
        'https://github.com/lukaszliniewicz/carlinacms'
      );
      expect(item.bugs).toBe(
        'https://github.com/lukaszliniewicz/carlinacms/issues'
      );
      expect(item.carlinacms.releaseTrain).toBe('platform');
      expect(item.engines.node).toBe('^24.15.0 || >=26.0.0');
    }

    const changesets = JSON.parse(
      await readFile('.changeset/config.json', 'utf8')
    );
    expect(changesets.access).toBe('public');
    expect(changesets.changelog[1].repo).toBe('lukaszliniewicz/carlinacms');
    expect(new Set(changesets.fixed[0])).toEqual(
      new Set(manifests.map((item) => item.name))
    );
  });

  it('keeps every pending changeset readable by the release tooling', async () => {
    const names = new Set(
      (await Promise.all(packageRoots.map((root) => manifest(root)))).map(
        (item) => item.name
      )
    );
    const files = (await readdir('.changeset')).filter(
      (file) => file.endsWith('.md') && file !== 'README.md'
    );
    for (const file of files) {
      const text = await readFile(path.join('.changeset', file), 'utf8');
      const frontmatter = /^---\n([\s\S]*?)\n---\n/u.exec(text);
      expect(
        frontmatter,
        `${file} opens with a frontmatter block`
      ).not.toBeNull();
      const releases = frontmatter![1].split('\n').filter(Boolean);
      expect(releases.length, `${file} names a package`).toBeGreaterThan(0);
      for (const line of releases) {
        const release =
          /^'(@carlinacms\/[a-z0-9-]+)': (?:major|minor|patch)$/u.exec(line);
        expect(release, `${file}: ${line}`).not.toBeNull();
        expect(names.has(release![1]), `${file}: ${release![1]}`).toBe(true);
      }
    }
  });

  it('ships immutable migration manifests for schema owners', async () => {
    for (const root of packageRoots) {
      const item = await manifest(root);
      const migrationPath = item.carlinacms?.migrationManifest;
      if (!migrationPath) continue;
      const migration = JSON.parse(
        await readFile(path.join(root, migrationPath), 'utf8')
      );
      expect(migration).toMatchObject({
        formatVersion: 1,
        owner: item.name,
        schemaVersion: item.carlinacms.schemaVersion
      });
      expect(Array.isArray(migration.migrations)).toBe(true);
      for (const entry of migration.migrations) {
        const release = item.version.split('.').map(Number);
        const introduced = entry.introducedIn.split('.').map(Number);
        const differing = introduced.findIndex(
          (part: number, index: number) => part !== release[index]
        );
        expect(
          differing === -1 || introduced[differing] < release[differing],
          `${entry.id} cannot be introduced after its distributed package version`
        ).toBe(true);
        expect(entry.id).toMatch(
          new RegExp(`^${item.name.replace('/', '\\/')}:`)
        );
        expect(entry.safety.backup).toMatchObject({
          required: true,
          restoreVerificationRequired: expect.any(Boolean)
        });
        for (const artifact of [
          {
            file: entry.file,
            checksum: entry.checksum
          },
          entry.safety.preflight,
          entry.safety.postflight,
          entry.safety.rollback,
          entry.safety.postRollback
        ]) {
          const payload = await readFile(path.join(root, artifact.file));
          expect(createHash('sha256').update(payload).digest('hex')).toBe(
            artifact.checksum
          );
        }
      }
    }
  });

  it('starts a production build with the site environment', async () => {
    const template = await manifest('packages/cms-cli/template/site');
    expect(template.scripts.start).toBe('node --env-file-if-exists=.env build');
    // The flag exists from Node 22.9; the starter's minimum is 24.15.
    expect(template.engines.node).toBe('^24.15.0 || >=26.0.0');
    const readme = await readFile(
      'packages/cms-cli/template/site/README.md',
      'utf8'
    );
    expect(readme).toContain('pnpm start');
  });

  it('configures Vite from the site manifest and keeps the site’s own settings', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'carlinacms-vite-'));
    try {
      await writeFile(
        path.join(root, 'package.json'),
        `${JSON.stringify({
          dependencies: {
            '@carlinacms/module-booking': '0.11.0',
            '@carlinacms/sveltekit': '0.11.0',
            svelte: '5.60.2'
          },
          devDependencies: { '@carlinacms/cli': '0.11.0' }
        })}\n`
      );
      const setting = carlinaCms().config({ root });
      expect(setting.optimizeDeps.exclude).toEqual(
        expect.arrayContaining([
          '@carlinacms/sveltekit',
          '@carlinacms/module-booking'
        ])
      );
      expect(setting.optimizeDeps.exclude).not.toContain('@carlinacms/cli');
      expect(setting.optimizeDeps.exclude).not.toContain('svelte');
      expect(setting.ssr.noExternal).toEqual(
        expect.arrayContaining([
          'orderedmap',
          '@carlinacms/sveltekit',
          '@carlinacms/module-booking'
        ])
      );
      // Vite merges the plugin's lists into the site's own settings.
      const merged = mergeConfig(
        {
          optimizeDeps: { exclude: ['legacy-package'] },
          ssr: { noExternal: ['site-own-package'] }
        },
        setting
      );
      expect(merged.optimizeDeps.exclude).toEqual(
        expect.arrayContaining(['legacy-package', '@carlinacms/sveltekit'])
      );
      expect(merged.ssr.noExternal).toEqual(
        expect.arrayContaining(['site-own-package', '@carlinacms/sveltekit'])
      );
      for (const noExternal of [true, /^site-/, 'site-own-package'] as const) {
        const own = mergeConfig({ ssr: { noExternal } }, setting).ssr
          .noExternal;
        if (noExternal === true) expect(own).toBe(true);
        else expect(own).toEqual(expect.arrayContaining([noExternal]));
      }
      expect(setting.ssr.noExternal).toContainEqual(/^prosemirror-/);
      const [scanner] = setting.optimizeDeps.rolldownOptions.plugins as {
        resolveId: (
          id: string,
          importer: string
        ) => { id: string; external: boolean } | undefined;
      }[];
      expect(
        scanner.resolveId(
          './ThemeToggle.svelte',
          `${root}/node_modules/@carlinacms/sveltekit/src/components/admin/AdminShell.svelte?id=0`
        )
      ).toMatchObject({ external: true });
      expect(
        scanner.resolveId('./Local.svelte', `${root}/src/App.svelte`)
      ).toBeUndefined();

      // Vite passes the site's own settings, whatever their shape.
      for (const noExternal of [true, /^site-/, 'site-own-package']) {
        const site = { root, ssr: { noExternal } } as { root: string };
        expect(carlinaCms().config(site).ssr.noExternal).toEqual(
          setting.ssr.noExternal
        );
      }

      const plugin = carlinaCms();
      plugin.config({ root });
      expect(
        plugin.configEnvironment('ssr', { resolve: {} }).optimizeDeps.exclude
      ).toEqual(
        expect.arrayContaining([
          '@carlinacms/sveltekit',
          '@carlinacms/module-booking'
        ])
      );

      await rm(path.join(root, 'package.json'));
      expect(carlinaCms().config({ root }).optimizeDeps.exclude).toContain(
        '@carlinacms/sveltekit'
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('removes only CMS entries from the server environment', () => {
    const plugin = carlinaCms();
    const server = {
      resolve: {
        external: ['@carlinacms/domain-contracts', 'kept-external'],
        noExternal: ['site-own-package']
      }
    };
    plugin.configEnvironment('ssr', server);
    expect(server.resolve.external).toEqual(['kept-external']);
    expect(server.resolve.noExternal).toEqual([
      'site-own-package',
      /^@carlinacms\//
    ]);
    // The client environment has no SSR externals to correct.
    const client = {
      resolve: {
        external: ['@carlinacms/domain-contracts'],
        noExternal: [] as (string | RegExp)[]
      }
    };
    plugin.configEnvironment('client', client);
    expect(client.resolve.external).toEqual(['@carlinacms/domain-contracts']);
    expect(client.resolve.noExternal).toEqual([]);
    // `true` already bundles everything, and Vite ignores the array when it
    // is present.
    const allBundled = { resolve: { noExternal: true as const } };
    plugin.configEnvironment('ssr', allBundled);
    expect(allBundled.resolve.noExternal).toBe(true);
    // A single entry the site gave stays beside the CMS filter.
    const single: {
      resolve: { noExternal: string | RegExp | (string | RegExp)[] };
    } = { resolve: { noExternal: 'site-own-package' } };
    plugin.configEnvironment('ssr', single);
    expect(single.resolve.noExternal).toEqual([
      'site-own-package',
      /^@carlinacms\//
    ]);
  });

  it('keeps every CMS package in the SSR bundle in either plugin order', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'carlinacms-vite-ssr-'));
    const previousCwd = process.cwd();
    const cmsPackages = [
      '@carlinacms/agent',
      '@carlinacms/core',
      '@carlinacms/domain-contracts',
      '@carlinacms/module-calendar',
      '@carlinacms/sveltekit'
    ];
    try {
      await writeFile(
        path.join(root, 'package.json'),
        `${JSON.stringify(
          {
            name: 'carlinacms-vite-ssr-fixture',
            private: true,
            type: 'module',
            dependencies: Object.fromEntries(
              cmsPackages.map((name) => [name, '0.12.0'])
            )
          },
          null,
          2
        )}\n`
      );
      await mkdir(path.join(root, 'src', 'routes'), { recursive: true });
      await writeFile(
        path.join(root, 'src', 'app.html'),
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>fixture</title></head><body>%sveltekit.body%</body></html>\n'
      );
      await mkdir(path.join(root, 'node_modules'), { recursive: true });
      for (const entry of ['@carlinacms', '@sveltejs', 'svelte', 'vite']) {
        await symlink(
          path.join(repositoryRoot, 'node_modules', entry),
          path.join(root, 'node_modules', entry),
          // A junction needs no elevated privilege on Windows; Node ignores
          // the type elsewhere.
          'junction'
        );
      }

      // SvelteKit captures its working directory when its Vite plugin module
      // is first imported and uses it as the Vite root. Change directory
      // before that import so vitefu crawls the fixture's manifest; Vitest's
      // default forks pool keeps this to the test process.
      process.chdir(root);
      const { sveltekit } = await import('@sveltejs/kit/vite');
      for (const order of ['sveltekit-first', 'carlinaCms-first']) {
        const config = await resolveConfig(
          {
            configFile: false,
            logLevel: 'silent',
            plugins:
              order === 'sveltekit-first'
                ? [sveltekit(), carlinaCms()]
                : [carlinaCms(), sveltekit()],
            root
          },
          'serve'
        );
        const ssr = config.environments.ssr?.resolve ?? {};
        const external = Array.isArray(ssr.external) ? ssr.external : [];
        const noExternal = Array.isArray(ssr.noExternal) ? ssr.noExternal : [];
        expect(
          external.filter(
            (entry) =>
              typeof entry === 'string' && entry.startsWith('@carlinacms/')
          ),
          `${order} externalised a CMS package for SSR`
        ).toEqual([]);
        for (const name of cmsPackages) {
          expect(
            noExternal.some((entry) =>
              entry instanceof RegExp ? entry.test(name) : entry === name
            ),
            `${order} does not bundle ${name} for SSR`
          ).toBe(true);
        }
      }
    } finally {
      process.chdir(previousCwd);
      await rm(root, { recursive: true, force: true });
    }
  });

  it('packs each package changelog', async () => {
    for (const root of await releaseTrainPackageRoots()) {
      const item = await manifest(root);
      expect(item.files, item.name).toContain('CHANGELOG.md');
      expect(
        await readFile(path.join(root, 'CHANGELOG.md'), 'utf8')
      ).not.toHaveLength(0);
    }
  });

  it('introduces every migration new to this train at the current package version', async () => {
    // The distribution CI checkout has no release tags, so the previous
    // release's migration ids come from this fixture, which names the release
    // it was recorded from. Refresh it from the new release tag when a train
    // is published; until then a new entry must be introduced at the version
    // it ships in.
    const released = JSON.parse(
      await readFile('tests/fixtures/released-migration-manifests.json', 'utf8')
    ) as { release: string; owners: Record<string, readonly string[]> };
    for (const root of await releaseTrainPackageRoots()) {
      const item = await manifest(root);
      const migrationPath = item.carlinacms?.migrationManifest;
      if (!migrationPath) continue;
      const migration = JSON.parse(
        await readFile(path.join(root, migrationPath), 'utf8')
      );
      const known = new Set(released.owners[migration.owner] ?? []);
      for (const entry of migration.migrations) {
        if (known.has(entry.id)) continue;
        expect(
          entry.introducedIn,
          `${entry.id} is new since ${released.release} and must be introduced in ${item.version}`
        ).toBe(item.version);
      }
    }
  });

  it('keeps the starter site-owned and exactly versioned', async () => {
    const templateRoot = 'packages/cms-cli/template/site';
    const template = await manifest(templateRoot);
    const cli = await manifest('packages/cms-cli');
    const dependencies = {
      ...template.dependencies,
      ...template.devDependencies
    };
    for (const [name, version] of Object.entries(dependencies)) {
      if (name.startsWith('@carlinacms/')) {
        expect(version).toBe(cli.version);
      }
    }
    expect(
      await readFile(
        path.join(templateRoot, 'src/lib/site/registry.ts'),
        'utf8'
      )
    ).not.toMatch(/module-(?:news|people|contact|crm)/);
    expect(
      await readFile(
        path.join(templateRoot, 'src/lib/site/definition.ts'),
        'utf8'
      )
    ).not.toMatch(/\bBeyond\b|\bNorthstar\b/);
    const engineManifest = await manifest('packages/cms-sveltekit');
    // nodemailer 10 ships its own types; the separate package is gone.
    expect(engineManifest.dependencies).toMatchObject({
      nodemailer: '10.6.8',
      '@types/sanitize-html': '2.16.2'
    });
    expect(engineManifest.dependencies).not.toHaveProperty('@types/nodemailer');
    expect(template.devDependencies).not.toHaveProperty('@types/nodemailer');
    expect(template.devDependencies).not.toHaveProperty('@types/sanitize-html');
    // The production server must resolve Sharp from its native package context.
    expect(template.dependencies.sharp).toBe(
      (await manifest('packages/cms-sveltekit')).dependencies.sharp
    );
    const verifier = await readFile('scripts/verify-starter.mjs', 'utf8');
    expect(verifier).toContain('mkdtemp');
    expect(verifier).toContain('carlinacms-starter-verification-');
    expect(verifier).not.toContain("artifactRoot,\n  'starter-verification'");
    const crmVerifier = (
      await Promise.all(
        [
          'scripts/verify-crm-starter.mjs',
          'scripts/verification/crm-starter/process.mjs',
          'scripts/verification/crm-starter/public-verification.mjs',
          'scripts/verification/crm-starter/source-verification.mjs'
        ].map((file) => readFile(file, 'utf8'))
      )
    ).join('\n');
    expect(crmVerifier).toContain('mariadb:11.8');
    expect(crmVerifier).toContain('carlinacms-crm-starter-verification-');
    expect(crmVerifier).toContain(
      'await rm(verificationDirectory, { recursive: true, force: true });'
    );
    expect(crmVerifier).toContain('CRM_LOOKUP_KEYS_JSON');
    expect(crmVerifier).toContain('MARIADB_ROOT_PASSWORD');
    expect(crmVerifier).toContain('sensitiveValues');
    expect(crmVerifier).toContain(
      'options.env?.STRIPE_CHECKOUT_RESTRICTED_API_KEY'
    );
    expect(crmVerifier).toContain(
      'const protectedOutput = sensitiveValues.length > 0;'
    );
    expect(crmVerifier).toContain('await assertSecretFailureRedaction();');
    expect(crmVerifier).toContain(
      'entries.sort((left, right) => compareBinary(left.name, right.name));'
    );
    expect(crmVerifier).toContain('args.push(`--with=${creationFeature}`)');
    expect(crmVerifier).toContain("else args.push('--with', creationFeature)");
    expect(crmVerifier).toContain('(mariadb?|mysql):');
    expect(crmVerifier).toContain(
      '(?:PASSWORD|SECRET|TOKEN|PRIVATE_KEY|HMAC_KEY|LOOKUP_KEYS_JSON|DATABASE_URL)'
    );
    expect(crmVerifier).toContain('generatedMigration.length > 0');
    expect(crmVerifier).not.toContain('console.log(JSON.stringify(process.env');
    const consumerTest = await readFile(
      'packages/cms-cli/template/site/tests/application.test.ts',
      'utf8'
    );
    expect(compactCode(consumerTest)).toContain(
      compactCode(
        "import { selectedCmsModules } from '../src/lib/site/selected-modules';"
      )
    );
    expect(compactCode(consumerTest)).toContain(
      compactCode(
        "import { siteComposition } from '../src/lib/site/server/composition';"
      )
    );
    expect(compactCode(consumerTest)).toContain(
      compactCode("['altcha', '@carlinacms/integration-altcha']")
    );
    expect(compactCode(consumerTest)).toContain(
      compactCode(
        "['google-calendar', '@carlinacms/integration-google-calendar']"
      )
    );
    expect(compactCode(consumerTest)).toContain(
      compactCode(
        "['icalendar-availability', '@carlinacms/integration-icalendar']"
      )
    );
    expect(compactCode(consumerTest)).toContain(
      compactCode(
        "['stripe-checkout', '@carlinacms/integration-stripe-checkout']"
      )
    );
    expect(compactCode(consumerTest)).toContain(
      compactCode("['turnstile', '@carlinacms/integration-turnstile']")
    );
    expect(compactCode(consumerTest)).toContain(
      compactCode(
        'integrationPackages.get(module.id) ?? `@carlinacms/module-${module.id}`'
      )
    );
  });

  it('keeps ProseMirror in the editor-only production chunk', () => {
    const splitting = carlinaCmsCodeSplitting();
    const editorGroup = splitting.groups[0];

    expect(editorGroup.name).toBe('carlinacms-rich-text-editor');
    expect(
      editorGroup.test(
        '/workspace/node_modules/.pnpm/prosemirror-model@1.25.11/node_modules/prosemirror-model/dist/index.js'
      )
    ).toBe(true);
    expect(
      editorGroup.test(
        'C:\\workspace\\node_modules\\prosemirror-view\\dist\\index.js'
      )
    ).toBe(true);
    expect(
      editorGroup.test('/workspace/src/components/admin/RichTextEditor.svelte')
    ).toBe(false);
    expect(
      editorGroup.test(
        '/workspace/node_modules/@lucide/svelte/dist/lucide-svelte.js'
      )
    ).toBe(false);
  });

  it('diagnoses the reference workspace without changing it', async () => {
    const releaseVersion = (await manifest('packages/cms-core')).version;
    const result = await execute(
      process.execPath,
      [
        'packages/cms-cli/src/cli.mjs',
        'doctor',
        '--cwd',
        'apps/reference-site',
        '--workspace',
        '--json'
      ],
      {
        cwd: process.cwd(),
        env: process.env
      }
    );
    const report = JSON.parse(result.stdout);
    expect(report).toMatchObject({
      ok: true,
      projectName: '@carlinacms/reference-site',
      releaseTrainVersion: releaseVersion,
      errors: 0
    });
    expect(report.packages.map((item: any) => item.name)).toEqual([
      '@carlinacms/agent',
      '@carlinacms/cli',
      '@carlinacms/core',
      '@carlinacms/media',
      '@carlinacms/sveltekit'
    ]);
    expect(report.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          status: 'ok',
          code: 'default-profile-mounts'
        }),
        expect.objectContaining({
          status: 'ok',
          code: 'media-worker'
        }),
        expect.objectContaining({
          status: 'ok',
          code: 'site-module-engine-version'
        })
      ])
    );
  });

  it('dispatches user maintenance to the installation-owned entry point', async () => {
    const temporaryRoot = await mkdtemp(
      path.join(process.cwd(), '.carlinacms-users-test-')
    );
    try {
      await mkdir(path.join(temporaryRoot, 'scripts'), { recursive: true });
      await writeFile(
        path.join(temporaryRoot, 'scripts', 'users.ts'),
        `console.log(JSON.stringify(process.argv.slice(2)));\n`
      );
      const result = await execute(
        process.execPath,
        [
          'packages/cms-cli/src/cli.mjs',
          'users',
          'reset-password',
          'admin@example.test',
          '--cwd',
          temporaryRoot,
          '--password-stdin',
          '--json'
        ],
        {
          cwd: process.cwd(),
          env: process.env
        }
      );
      expect(JSON.parse(result.stdout.trim())).toEqual([
        'reset-password',
        'admin@example.test',
        '--password-stdin',
        '--json'
      ]);
    } finally {
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  });

  it('keeps the generated user adapter on the plain-Node server boundary', async () => {
    const source = await readFile(
      'packages/cms-cli/template/site/scripts/users.ts',
      'utf8'
    );
    expect(source).toContain("import '../src/lib/site/server/auth';");
    expect(source).not.toContain("import '../src/lib/site/application';");
  });

  it('previews a synchronized upgrade without writing files', async () => {
    const manifestPath = 'apps/reference-site/package.json';
    const before = await readFile(manifestPath, 'utf8');
    const releaseVersion = (await manifest('packages/cms-core')).version;
    const result = await execute(
      process.execPath,
      [
        'packages/cms-cli/src/cli.mjs',
        'upgrade',
        '--cwd',
        'apps/reference-site',
        '--workspace',
        '--to',
        '0.1.0'
      ],
      {
        cwd: process.cwd(),
        env: process.env
      }
    );
    expect(result.stdout).toContain('Preview only');
    expect(result.stdout).toContain('Database migrations will not be executed');
    expect(result.stdout).toContain(
      `src/lib/site/module.ts engineVersion: ^${releaseVersion} -> ^0.1.0`
    );
    expect(await readFile(manifestPath, 'utf8')).toBe(before);
  });

  it('renders only the wrapped upgrade diagnostic when module planning fails', async () => {
    const temporaryRoot = await mkdtemp(
      path.join(tmpdir(), 'carlinacms-upgrade-error-test-')
    );
    try {
      await mkdir(path.join(temporaryRoot, 'src/lib/site'), {
        recursive: true
      });
      await writeFile(
        path.join(temporaryRoot, 'package.json'),
        `${JSON.stringify({
          name: 'fixture-site',
          dependencies: { '@carlinacms/core': '0.1.0' }
        })}\n`
      );
      await writeFile(
        path.join(temporaryRoot, 'src/lib/site/module.ts'),
        'export const siteModule = {};\n'
      );

      await expect(
        execute(
          process.execPath,
          [
            'packages/cms-cli/src/cli.mjs',
            'upgrade',
            '--cwd',
            temporaryRoot,
            '--to',
            '0.2.0'
          ],
          {
            cwd: process.cwd(),
            env: process.env
          }
        )
      ).rejects.toMatchObject({
        code: 1,
        stdout: '',
        stderr:
          'CarlinaCMS: Unable to plan src/lib/site/module.ts compatibility update: No static engineVersion string was found.\n'
      });
    } finally {
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  });

  it('updates only unchanged profile mounts and protects site customizations', async () => {
    const temporaryRoot = await mkdtemp(
      path.join(tmpdir(), 'carlinacms-profile-test-')
    );
    const packageDirectory = path.join(temporaryRoot, 'package');
    const projectDirectory = path.join(temporaryRoot, 'site');
    const templateRoot = path.join(packageDirectory, 'template', 'site');
    const unchangedPath = 'src/routes/admin/unchanged/+server.ts';
    const customizedPath = 'src/routes/admin/customized/+server.ts';
    const workerPath = 'scripts/media-worker.ts';
    try {
      for (const relativePath of [unchangedPath, customizedPath, workerPath]) {
        await mkdir(path.dirname(path.join(templateRoot, relativePath)), {
          recursive: true
        });
        await mkdir(path.dirname(path.join(projectDirectory, relativePath)), {
          recursive: true
        });
        await writeFile(
          path.join(templateRoot, relativePath),
          `template:${relativePath}:v1\n`
        );
        await writeFile(
          path.join(projectDirectory, relativePath),
          `template:${relativePath}:v1\n`
        );
      }
      await adoptProfile({
        projectDirectory,
        packageDirectory,
        release: '1.0.0',
        apply: true
      });
      await writeFile(
        path.join(templateRoot, unchangedPath),
        'framework update\n'
      );
      await writeFile(
        path.join(projectDirectory, customizedPath),
        'site customization\n'
      );

      const preview = await syncProfile({
        projectDirectory,
        packageDirectory,
        release: '1.1.0'
      });
      expect(preview.changed).toEqual([unchangedPath]);
      expect(preview.protected).toContainEqual({
        path: customizedPath,
        status: 'customized'
      });
      await syncProfile({
        projectDirectory,
        packageDirectory,
        release: '1.1.0',
        apply: true
      });
      expect(
        await readFile(path.join(projectDirectory, unchangedPath), 'utf8')
      ).toBe('framework update\n');
      expect(
        await readFile(path.join(projectDirectory, customizedPath), 'utf8')
      ).toBe('site customization\n');
      const inspection = await inspectProfile({
        projectDirectory,
        packageDirectory
      });
      expect(inspection.counts.synchronized).toBe(2);
      expect(inspection.counts.customized).toBe(1);
    } finally {
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  });

  it("brings the static tier helper when it updates an older site's robots and sitemap mounts", async () => {
    const temporaryRoot = await mkdtemp(
      path.join(tmpdir(), 'carlinacms-profile-tier-test-')
    );
    const projectDirectory = path.join(temporaryRoot, 'site');
    const packageDirectory = path.resolve('packages/cms-cli');
    const templateRoot = path.join(packageDirectory, 'template', 'site');
    const tierPath = 'src/lib/site/server/tier.ts';
    // The two mounts as sites created before the static tier have them.
    const olderMounts = {
      'src/routes/robots.txt/+server.ts': 'handleRobotsTxt',
      'src/routes/sitemap.xml/+server.ts': 'handleSitemapXml'
    };
    try {
      const files: Record<string, { sha256: string }> = {};
      for (const [relativePath, handler] of Object.entries(olderMounts)) {
        const payload = `import type { RequestHandler } from './$types';
import { ${handler} } from '@carlinacms/sveltekit/server/seo-routes';
import '$lib/site/application';

export const GET: RequestHandler = () => ${handler}();
`;
        await mkdir(path.dirname(path.join(projectDirectory, relativePath)), {
          recursive: true
        });
        await writeFile(path.join(projectDirectory, relativePath), payload);
        files[relativePath] = {
          sha256: createHash('sha256').update(payload).digest('hex')
        };
      }
      await mkdir(path.join(projectDirectory, 'src/lib/site'), {
        recursive: true
      });
      await writeFile(
        path.join(projectDirectory, 'src/lib/site/application.ts'),
        'export {};\n'
      );
      await writeFile(
        path.join(projectDirectory, 'package.json'),
        `${JSON.stringify({
          devDependencies: { '@sveltejs/kit': '3.5.3' },
          imports: { '#lib/*': './src/lib/*' }
        })}\n`
      );
      await writeFile(
        path.join(projectDirectory, 'src/env.ts'),
        await readFile(path.join(templateRoot, 'src/env.ts'), 'utf8')
      );
      await writeFile(
        path.join(projectDirectory, '.carlinacms-profile.json'),
        `${JSON.stringify({
          formatVersion: 1,
          profile: 'default-editorial',
          release: '0.9.0',
          files
        })}\n`
      );

      const preview = await syncProfile({
        projectDirectory,
        packageDirectory,
        release: '0.10.1'
      });
      expect(preview.changed).toEqual(
        expect.arrayContaining([...Object.keys(olderMounts), tierPath])
      );
      await syncProfile({
        projectDirectory,
        packageDirectory,
        release: '0.10.1',
        apply: true
      });
      for (const relativePath of [...Object.keys(olderMounts), tierPath]) {
        expect(
          await readFile(path.join(projectDirectory, relativePath), 'utf8')
        ).toBe(await readFile(path.join(templateRoot, relativePath), 'utf8'));
      }
      expect(
        await readFile(
          path.join(projectDirectory, 'src/routes/robots.txt/+server.ts'),
          'utf8'
        )
      ).toContain("from '#lib/site/server/tier.ts'");
    } finally {
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  });

  it('holds back a mount update that imports a site module the site lacks', async () => {
    const temporaryRoot = await mkdtemp(
      path.join(tmpdir(), 'carlinacms-profile-blocked-test-')
    );
    const packageDirectory = path.join(temporaryRoot, 'package');
    const projectDirectory = path.join(temporaryRoot, 'site');
    const templateRoot = path.join(packageDirectory, 'template', 'site');
    const mountPath = 'src/routes/admin/report/+server.ts';
    const kitMountPath = 'src/routes/admin/audit/+server.ts';
    try {
      for (const root of [templateRoot, projectDirectory]) {
        for (const relativePath of [mountPath, kitMountPath]) {
          await mkdir(path.dirname(path.join(root, relativePath)), {
            recursive: true
          });
          await writeFile(path.join(root, relativePath), 'export {};\n');
        }
      }
      await adoptProfile({
        projectDirectory,
        packageDirectory,
        release: '1.0.0',
        apply: true
      });
      await writeFile(
        path.join(templateRoot, mountPath),
        "import { report } from '$lib/site/server/report';\nexport const GET = report;\n"
      );
      await writeFile(
        path.join(templateRoot, kitMountPath),
        "import { audit } from '#lib/site/server/audit.ts';\nexport const GET = audit;\n"
      );
      // A directory without an index does not resolve the import.
      for (const module of ['report', 'audit']) {
        await mkdir(
          path.join(projectDirectory, `src/lib/site/server/${module}`),
          {
            recursive: true
          }
        );
      }

      await writeFile(
        path.join(projectDirectory, 'package.json'),
        `${JSON.stringify({ imports: { '#lib/*': './src/lib/*' } })}\n`
      );
      const held = await syncProfile({
        projectDirectory,
        packageDirectory,
        release: '1.1.0',
        apply: true
      });
      expect(held.changed).toEqual([]);
      expect(held.blocked).toEqual([
        { path: kitMountPath, missingImports: ['#lib/site/server/audit.ts'] },
        { path: mountPath, missingImports: ['$lib/site/server/report'] }
      ]);
      expect(
        await readFile(path.join(projectDirectory, mountPath), 'utf8')
      ).toBe('export {};\n');

      for (const module of ['report', 'audit']) {
        await writeFile(
          path.join(projectDirectory, `src/lib/site/server/${module}.ts`),
          `export const ${module} = () => new Response();\n`
        );
      }
      const released = await syncProfile({
        projectDirectory,
        packageDirectory,
        release: '1.1.0'
      });
      expect(released.changed).toEqual([kitMountPath, mountPath]);
      expect(released.blocked).toEqual([]);

      // A site without the `#lib/*` map cannot resolve the import even though
      // the module exists, as a SvelteKit 2 site that keeps `$lib` cannot.
      await writeFile(path.join(projectDirectory, 'package.json'), '{}\n');
      const unmapped = await syncProfile({
        projectDirectory,
        packageDirectory,
        release: '1.1.0'
      });
      expect(unmapped.changed).toEqual([mountPath]);
      expect(unmapped.blocked).toEqual([
        {
          path: kitMountPath,
          missingImports: ['package.json "imports" has no "#lib/*"']
        }
      ]);
    } finally {
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  });

  it('holds back a mount that imports a SvelteKit 3 module until the site runs SvelteKit 3', async () => {
    const temporaryRoot = await mkdtemp(
      path.join(tmpdir(), 'carlinacms-profile-kit-test-')
    );
    const packageDirectory = path.join(temporaryRoot, 'package');
    const projectDirectory = path.join(temporaryRoot, 'site');
    const templateRoot = path.join(packageDirectory, 'template', 'site');
    const mountPath = 'src/routes/robots.txt/+server.ts';
    const site = (kit: string) =>
      writeFile(
        path.join(projectDirectory, 'package.json'),
        `${JSON.stringify({
          devDependencies: { '@sveltejs/kit': kit },
          imports: { '#lib/*': './src/lib/*' }
        })}\n`
      );
    try {
      for (const root of [templateRoot, projectDirectory]) {
        await mkdir(path.dirname(path.join(root, mountPath)), {
          recursive: true
        });
        await writeFile(path.join(root, mountPath), 'export {};\n');
      }
      await adoptProfile({
        projectDirectory,
        packageDirectory,
        release: '1.0.0',
        apply: true
      });
      await writeFile(
        path.join(templateRoot, mountPath),
        "import { PUBLIC_SITE_URL } from '$app/env/public';\nexport const GET = () => new Response(PUBLIC_SITE_URL);\n"
      );

      await site('^2.70.1');
      const held = await syncProfile({
        projectDirectory,
        packageDirectory,
        release: '1.1.0'
      });
      expect(held.changed).toEqual([]);
      expect(held.blocked).toEqual([
        {
          path: mountPath,
          missingImports: ['$app/env/public (SvelteKit 3)']
        }
      ]);

      // SvelteKit 3 exports only the variables src/env.ts declares.
      await site('3.5.3');
      const undeclared = await syncProfile({
        projectDirectory,
        packageDirectory,
        release: '1.1.0'
      });
      expect(undeclared.blocked).toEqual([
        { path: mountPath, missingImports: ['PUBLIC_SITE_URL in src/env.ts'] }
      ]);

      await mkdir(path.join(projectDirectory, 'src'), { recursive: true });
      await writeFile(
        path.join(projectDirectory, 'src/env.ts'),
        "import { defineEnvVars } from '@sveltejs/kit/env';\n\nexport const variables = defineEnvVars({\n  PUBLIC_SITE_URL: { public: true, schema: (input) => input }\n});\n"
      );
      const released = await syncProfile({
        projectDirectory,
        packageDirectory,
        release: '1.1.0'
      });
      expect(released.changed).toEqual([mountPath]);
      expect(released.blocked).toEqual([]);
    } finally {
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  });

  it('removes unchanged retired mounts the engine now serves and keeps customized ones', async () => {
    const temporaryRoot = await mkdtemp(
      path.join(tmpdir(), 'carlinacms-profile-retired-test-')
    );
    const packageDirectory = path.join(temporaryRoot, 'package');
    const projectDirectory = path.join(temporaryRoot, 'site');
    const templateRoot = path.join(packageDirectory, 'template', 'site');
    const unchangedPath = 'src/routes/admin/pages/+page.svelte';
    const customizedPath = 'src/routes/admin/edit/[locale]/[slug]/+page.svelte';
    const deletedPath = 'src/routes/api/v1/site/+server.ts';
    const mountPath = 'src/routes/admin/[...path]/+page.svelte';
    try {
      for (const relativePath of [unchangedPath, customizedPath, deletedPath]) {
        for (const root of [templateRoot, projectDirectory]) {
          await mkdir(path.dirname(path.join(root, relativePath)), {
            recursive: true
          });
          await writeFile(
            path.join(root, relativePath),
            `v1:${relativePath}\n`
          );
        }
      }
      await adoptProfile({
        projectDirectory,
        packageDirectory,
        release: '1.0.0',
        apply: true
      });
      // The next release serves these screens from the engine mount.
      await rm(path.join(templateRoot, 'src', 'routes'), {
        recursive: true
      });
      await mkdir(path.dirname(path.join(templateRoot, mountPath)), {
        recursive: true
      });
      await writeFile(path.join(templateRoot, mountPath), 'engine mount\n');
      await writeFile(
        path.join(projectDirectory, customizedPath),
        'site editor override\n'
      );
      await rm(path.join(projectDirectory, deletedPath));

      const inspection = await inspectProfile({
        projectDirectory,
        packageDirectory
      });
      expect(
        inspection.retiredRecords.map(({ path, status }) => ({ path, status }))
      ).toEqual([
        { path: customizedPath, status: 'customized' },
        { path: unchangedPath, status: 'unchanged' },
        { path: deletedPath, status: 'removed' }
      ]);

      const preview = await syncProfile({
        projectDirectory,
        packageDirectory,
        release: '1.1.0'
      });
      expect(preview.removed).toEqual([unchangedPath]);
      expect(preview.changed).toEqual([mountPath]);
      await expect(
        readFile(path.join(projectDirectory, unchangedPath), 'utf8')
      ).resolves.toBe(`v1:${unchangedPath}\n`);

      const applied = await syncProfile({
        projectDirectory,
        packageDirectory,
        release: '1.1.0',
        apply: true
      });
      expect(applied.removed).toEqual([unchangedPath]);
      expect(applied.retired).toEqual([customizedPath]);
      await expect(
        readFile(path.join(projectDirectory, unchangedPath))
      ).rejects.toThrow();
      // The emptied screen directory goes; the override and the mount stay.
      await expect(
        readFile(path.join(projectDirectory, 'src/routes/admin/pages'))
      ).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(
        readFile(path.join(projectDirectory, customizedPath), 'utf8')
      ).resolves.toBe('site editor override\n');
      await expect(
        readFile(path.join(projectDirectory, mountPath), 'utf8')
      ).resolves.toBe('engine mount\n');
      const state = JSON.parse(
        await readFile(
          path.join(projectDirectory, '.carlinacms-profile.json'),
          'utf8'
        )
      );
      expect(Object.keys(state.files).sort()).toEqual(
        [customizedPath, mountPath].sort()
      );
    } finally {
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  });

  it('manages the server hook as an additive framework mount without overwriting customizations', async () => {
    const temporaryRoot = await mkdtemp(
      path.join(tmpdir(), 'carlinacms-profile-hook-test-')
    );
    const packageDirectory = path.join(temporaryRoot, 'package');
    const projectDirectory = path.join(temporaryRoot, 'site');
    const templateRoot = path.join(packageDirectory, 'template', 'site');
    const hookPath = 'src/hooks.server.ts';
    try {
      await mkdir(path.join(templateRoot, 'src', 'routes'), {
        recursive: true
      });
      await mkdir(path.dirname(path.join(templateRoot, hookPath)), {
        recursive: true
      });
      await mkdir(path.dirname(path.join(projectDirectory, hookPath)), {
        recursive: true
      });
      await writeFile(path.join(templateRoot, hookPath), 'framework hook v1\n');
      await writeFile(
        path.join(projectDirectory, hookPath),
        'framework hook v1\n'
      );

      await adoptProfile({
        projectDirectory,
        packageDirectory,
        release: '1.0.0',
        apply: true
      });
      const adoptedState = JSON.parse(
        await readFile(
          path.join(projectDirectory, '.carlinacms-profile.json'),
          'utf8'
        )
      );
      expect(adoptedState.files).toHaveProperty(hookPath);

      await writeFile(path.join(templateRoot, hookPath), 'framework hook v2\n');
      const update = await syncProfile({
        projectDirectory,
        packageDirectory,
        release: '1.1.0',
        apply: true
      });
      expect(update.changed).toEqual([hookPath]);
      expect(
        await readFile(path.join(projectDirectory, hookPath), 'utf8')
      ).toBe('framework hook v2\n');

      await writeFile(
        path.join(projectDirectory, hookPath),
        'installation-specific hook\n'
      );
      await writeFile(path.join(templateRoot, hookPath), 'framework hook v3\n');
      const protectedSync = await syncProfile({
        projectDirectory,
        packageDirectory,
        release: '1.2.0',
        apply: true
      });
      expect(protectedSync.changed).toEqual([]);
      expect(protectedSync.protected).toContainEqual({
        path: hookPath,
        status: 'customized'
      });
      expect(
        await readFile(path.join(projectDirectory, hookPath), 'utf8')
      ).toBe('installation-specific hook\n');
    } finally {
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  });

  it('protects mounts that differ when a profile is first adopted', async () => {
    const temporaryRoot = await mkdtemp(
      path.join(tmpdir(), 'carlinacms-profile-adopt-test-')
    );
    const packageDirectory = path.join(temporaryRoot, 'package');
    const projectDirectory = path.join(temporaryRoot, 'site');
    const relativePath = 'src/routes/admin/existing/+server.ts';
    const workerPath = 'scripts/media-worker.ts';
    try {
      await mkdir(
        path.dirname(
          path.join(packageDirectory, 'template', 'site', relativePath)
        ),
        { recursive: true }
      );
      await mkdir(path.dirname(path.join(projectDirectory, relativePath)), {
        recursive: true
      });
      await mkdir(
        path.join(packageDirectory, 'template', 'site', 'src', 'routes'),
        { recursive: true }
      );
      await writeFile(
        path.join(packageDirectory, 'template', 'site', relativePath),
        'current framework mount\n'
      );
      await writeFile(
        path.join(projectDirectory, relativePath),
        'pre-existing site mount\n'
      );
      await mkdir(
        path.dirname(
          path.join(packageDirectory, 'template', 'site', workerPath)
        ),
        { recursive: true }
      );
      await mkdir(path.dirname(path.join(projectDirectory, workerPath)), {
        recursive: true
      });
      await writeFile(
        path.join(packageDirectory, 'template', 'site', workerPath),
        'framework worker\n'
      );
      await writeFile(
        path.join(projectDirectory, workerPath),
        'framework worker\n'
      );
      const adoption = await adoptProfile({
        projectDirectory,
        packageDirectory,
        release: '1.0.0',
        apply: true
      });
      expect(adoption.protected).toEqual([relativePath]);

      const profile = await inspectProfile({
        projectDirectory,
        packageDirectory
      });
      expect(profile.records).toContainEqual(
        expect.objectContaining({
          path: relativePath,
          status: 'customized'
        })
      );
      const preview = await syncProfile({
        projectDirectory,
        packageDirectory,
        release: '1.0.0'
      });
      expect(preview.changed).toEqual([]);
      expect(preview.protected).toContainEqual({
        path: relativePath,
        status: 'customized'
      });
    } finally {
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  });

  it('rejects profile records that can escape the project directory', async () => {
    const temporaryRoot = await mkdtemp(
      path.join(tmpdir(), 'carlinacms-profile-path-test-')
    );
    const packageDirectory = path.join(temporaryRoot, 'package');
    const projectDirectory = path.join(temporaryRoot, 'site');
    try {
      await mkdir(
        path.join(packageDirectory, 'template', 'site', 'src', 'routes'),
        { recursive: true }
      );
      await mkdir(projectDirectory, { recursive: true });
      await writeFile(
        path.join(projectDirectory, '.carlinacms-profile.json'),
        `${JSON.stringify({
          formatVersion: 1,
          profile: 'default-editorial',
          release: '1.0.0',
          files: {
            '..\\outside.ts': { sha256: 'a'.repeat(64) }
          }
        })}\n`
      );
      await expect(
        inspectProfile({
          projectDirectory,
          packageDirectory
        })
      ).rejects.toThrow(/unsafe or invalid file record/);
    } finally {
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  });

  it('escapes branded names according to each generated file type', async () => {
    const temporaryRoot = await mkdtemp(
      path.join(tmpdir(), 'carlinacms-cli-test-')
    );
    const target = path.join(temporaryRoot, 'site');
    const brandedName = `Mary's "Cottage" & Spa {East}`;
    try {
      await execute(
        process.execPath,
        [
          'packages/cms-cli/src/cli.mjs',
          'create',
          target,
          '--name',
          brandedName,
          '--site-id',
          '2026-cottage',
          '--package-name',
          '@example/cottage',
          '--site-url',
          'https://cottage.example',
          '--country-code',
          'gb',
          '--mail-from',
          'website@cottage.example'
        ],
        {
          cwd: process.cwd(),
          env: process.env
        }
      );

      const definition = await readFile(
        path.join(target, 'src/lib/site/definition.ts'),
        'utf8'
      );
      const mark = await readFile(path.join(target, 'static/mark.svg'), 'utf8');
      const environment = await readFile(
        path.join(target, '.env.production.example'),
        'utf8'
      );
      const agentGuidance = await readFile(
        path.join(target, 'AGENTS.md'),
        'utf8'
      );
      const generatedManifest = JSON.parse(
        await readFile(path.join(target, 'package.json'), 'utf8')
      );
      const profileState = JSON.parse(
        await readFile(path.join(target, '.carlinacms-profile.json'), 'utf8')
      );
      expect(definition).toContain(`name: 'Mary\\'s "Cottage" & Spa {East}'`);
      expect(definition).toContain(`id: 'site-2026-cottage'`);
      expect(definition).toContain(`countryCode: 'GB'`);
      expect(definition).toContain(`defaultFrom: 'website@cottage.example'`);
      expect(environment).toContain('ORIGIN=https://cottage.example');
      expect(mark).toContain(
        'aria-label="Mary&#39;s &quot;Cottage&quot; &amp; Spa &#123;East&#125;"'
      );
      expect(agentGuidance).toContain(`Mary's "Cottage" & Spa {East} identity`);
      expect(generatedManifest.name).toBe('@example/cottage');
      expect(profileState).toMatchObject({
        formatVersion: 1,
        profile: 'default-editorial'
      });
      const content = await readFile(
        path.join(target, 'src/lib/site/content.ts'),
        'utf8'
      );
      expect(content).toMatch(/idPrefix: 'site-[a-f0-9]{12}'/);
      const settings = JSON.parse(
        await readFile(path.join(target, 'content/settings.json'), 'utf8')
      );
      expect(settings.locales.en.siteName).toBe(
        'Mary\'s "Cottage" & Spa {East}'
      );
      const workers = await readFile(
        path.join(target, 'src/lib/site/server/workers.ts'),
        'utf8'
      );
      expect(workers).toContain(`mode: 'separate'`);
    } finally {
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  }, 90_000);

  it('creates a static-tier site of core pages only', async () => {
    const temporaryRoot = await mkdtemp(
      path.join(tmpdir(), 'carlinacms-cli-test-')
    );
    const target = path.join(temporaryRoot, 'static');
    try {
      const output = await execute(
        process.execPath,
        ['packages/cms-cli/src/cli.mjs', 'create', target, '--tier', 'static'],
        { cwd: process.cwd(), env: process.env }
      );
      const manifest = JSON.parse(
        await readFile(path.join(target, 'package.json'), 'utf8')
      );
      expect(manifest.carlinacms).toMatchObject({
        role: 'site',
        tier: 'static'
      });
      expect(manifest.devDependencies).toHaveProperty(
        '@sveltejs/adapter-static'
      );
      expect(output.stdout).toContain('Tier: static');
      expect(output.stdout).not.toContain('pnpm run setup');
      await expect(
        execute(
          process.execPath,
          [
            'packages/cms-cli/src/cli.mjs',
            'create',
            path.join(temporaryRoot, 'refused'),
            '--tier',
            'static',
            '--preset',
            'card'
          ],
          { cwd: process.cwd(), env: process.env }
        )
      ).rejects.toThrow(/core pages only/u);
    } finally {
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  }, 90_000);

  it('runs the card preset with inline workers', async () => {
    const temporaryRoot = await mkdtemp(
      path.join(tmpdir(), 'carlinacms-cli-test-')
    );
    const target = path.join(temporaryRoot, 'card');
    try {
      const output = await execute(
        process.execPath,
        ['packages/cms-cli/src/cli.mjs', 'create', target, '--preset', 'card'],
        { cwd: process.cwd(), env: process.env }
      );
      const workers = await readFile(
        path.join(target, 'src/lib/site/server/workers.ts'),
        'utf8'
      );
      expect(workers).toContain(`mode: 'inline'`);
      expect(workers).not.toContain(`mode: 'separate'`);
      expect(output.stdout).toContain(
        'Workers: inline, inside the web process'
      );
    } finally {
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  }, 90_000);
});
