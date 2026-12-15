import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  discoverPackages,
  discoverSourceFiles
} from '../../quality/inventory.mjs';

const fixtures: string[] = [];

async function createFixture(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'quality-inventory-'));
  fixtures.push(root);
  return root;
}

async function writePackage(
  root: string,
  relativeRoot: string,
  name: string,
  role?: string
): Promise<void> {
  const packageRoot = path.join(root, relativeRoot);
  await mkdir(packageRoot, { recursive: true });
  const manifest: Record<string, unknown> = { name };
  if (role !== undefined) manifest.carlinacms = { role };
  await writeFile(
    path.join(packageRoot, 'package.json'),
    JSON.stringify(manifest),
    'utf8'
  );
}

async function writeFileAt(
  root: string,
  relativePath: string,
  content = ''
): Promise<void> {
  const filePath = path.join(root, relativePath);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, content, 'utf8');
}

afterEach(async () => {
  await Promise.all(
    fixtures.splice(0).map((root) => rm(root, { recursive: true, force: true }))
  );
});

describe('quality inventory', () => {
  it('discovers added and nested first-party packages while ignoring unrelated packages', async () => {
    const root = await createFixture();
    await writePackage(root, 'packages/cms-core', '@carlinacms/core', 'engine');
    await writePackage(
      root,
      'packages/new-engine',
      '@carlinacms/new-engine',
      'engine'
    );
    await writePackage(
      root,
      'packages/modules/calendar',
      '@carlinacms/module-calendar',
      'module'
    );
    await writePackage(root, 'packages/third-party', '@someone/third-party');

    const packages = await discoverPackages(root);

    expect(packages.map(({ root: packageRoot }) => packageRoot)).toEqual([
      'packages/cms-core',
      'packages/modules/calendar',
      'packages/new-engine'
    ]);
    expect(packages.map(({ name, role }) => [name, role])).toEqual([
      ['@carlinacms/core', 'engine'],
      ['@carlinacms/module-calendar', 'module'],
      ['@carlinacms/new-engine', 'engine']
    ]);
    expect(packages[0]?.manifest.name).toBe('@carlinacms/core');
  });

  it('rejects duplicate names and first-party packages without a role', async () => {
    const duplicateRoot = await createFixture();
    await writePackage(
      duplicateRoot,
      'packages/one',
      '@carlinacms/shared',
      'engine'
    );
    await writePackage(
      duplicateRoot,
      'packages/modules/two',
      '@carlinacms/shared',
      'module'
    );
    await expect(discoverPackages(duplicateRoot)).rejects.toThrow(
      'Duplicate first-party package name @carlinacms/shared'
    );

    const missingRoleRoot = await createFixture();
    await writePackage(
      missingRoleRoot,
      'packages/module',
      '@carlinacms/module'
    );
    await expect(discoverPackages(missingRoleRoot)).rejects.toThrow(
      'must declare carlinacms.role'
    );
  });

  it('finds editable TypeScript and MJS without entering generated or linked trees', async () => {
    const root = await createFixture();
    await writeFileAt(root, 'packages/core/src/deep/file.ts');
    await writeFileAt(root, 'packages/core/src/types.d.ts');
    await writeFileAt(root, 'packages/core/src/tool.mjs');
    await writeFileAt(root, 'packages/core/src/tool.cjs');
    await writeFileAt(root, 'packages/core/src/component.svelte');
    await writeFileAt(root, 'packages/core/src/readme.md');
    for (const skipped of [
      '.git',
      '.svelte-kit',
      'build',
      'dist',
      'generated',
      'node_modules'
    ]) {
      await writeFileAt(root, `packages/core/src/${skipped}/excluded.ts`);
    }
    await writeFileAt(root, 'external/linked.ts');
    await symlink(
      path.join(root, 'external'),
      path.join(root, 'packages/core/src/linked'),
      'dir'
    );
    await symlink(
      path.join(root, 'external/linked.ts'),
      path.join(root, 'packages/core/src/linked-file.ts')
    );

    const files = await discoverSourceFiles(root, ['packages/core/src']);

    expect(files).toEqual([
      'packages/core/src/component.svelte',
      'packages/core/src/deep/file.ts',
      'packages/core/src/tool.cjs',
      'packages/core/src/tool.mjs',
      'packages/core/src/types.d.ts'
    ]);
    await expect(discoverSourceFiles(root, ['../outside'])).rejects.toThrow(
      'escapes the workspace'
    );
    expect(await discoverSourceFiles(root, ['packages/missing/src'])).toEqual(
      []
    );
  });
});
