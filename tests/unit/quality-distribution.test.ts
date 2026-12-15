import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const template = path.join(root, 'packages/cms-cli/template/site');
const qualityToolDependencies = [
  'eslint',
  '@eslint/js',
  'typescript-eslint',
  'eslint-plugin-svelte',
  'globals',
  'typescript',
  'svelte-check',
  'prettier',
  'prettier-plugin-svelte',
  'knip',
  'dependency-cruiser'
];

describe('starter static-quality distribution', () => {
  it('keeps every root quality helper, readme, and installer byte-identical in the starter', async () => {
    const rootQuality = path.join(root, 'quality');
    const entries = await readdir(rootQuality, { withFileTypes: true });
    const sharedFiles = entries
      .filter(
        (entry) =>
          entry.isFile() &&
          (entry.name.endsWith('.mjs') ||
            entry.name === 'README.md' ||
            entry.name === 'install-tools.sh')
      )
      .map((entry) => entry.name)
      .sort();

    expect(sharedFiles).toContain('README.md');
    expect(sharedFiles).toContain('install-tools.sh');
    for (const file of sharedFiles) {
      const [rootBytes, templateBytes] = await Promise.all([
        readFile(path.join(rootQuality, file)),
        readFile(path.join(template, 'quality', file))
      ]);

      expect(
        templateBytes.equals(rootBytes),
        `quality/${file} differs in the starter template`
      ).toBe(true);
    }
  });

  it('pins the same static-quality tool versions in root and starter manifests', async () => {
    const [rootManifest, templateManifest] = await Promise.all([
      readFile(path.join(root, 'package.json'), 'utf8').then(JSON.parse),
      readFile(path.join(template, 'package.json'), 'utf8').then(JSON.parse)
    ]);

    for (const dependency of qualityToolDependencies) {
      expect(
        rootManifest.devDependencies[dependency],
        `root is missing ${dependency}`
      ).toBeTypeOf('string');
      expect(
        templateManifest.devDependencies[dependency],
        `starter is missing ${dependency}`
      ).toBeTypeOf('string');
      expect(
        templateManifest.devDependencies[dependency],
        `${dependency} version differs in starter`
      ).toBe(rootManifest.devDependencies[dependency]);
    }
  });

  it('runs workspace checks and static quality from the starter scripts and workflow', async () => {
    const manifest = JSON.parse(
      await readFile(path.join(template, 'package.json'), 'utf8')
    );
    const workflow = await readFile(
      path.join(template, 'github.template/workflows/ci.yml'),
      'utf8'
    );
    const staticQuality = manifest.scripts?.['quality:static'];

    expect(staticQuality).toContain('pnpm check');
    expect(staticQuality).toContain('node quality/run.mjs');
    expect(manifest.scripts?.check).toContain('--fail-on-warnings');
    expect(workflow).toContain('pnpm quality:static');
    expect(workflow).toContain('bash quality/install-tools.sh');
  });
});
