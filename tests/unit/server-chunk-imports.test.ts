import { spawnSync } from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const root = process.cwd();
const verifier = path.join(root, 'scripts', 'verify-server-chunks.mjs');
const temporaryDirectories: string[] = [];

async function fixtureSite() {
  const directory = await mkdtemp(path.join(tmpdir(), 'carlinacms-chunks-'));
  temporaryDirectories.push(directory);
  const site = path.join(directory, 'site');
  await mkdir(path.join(site, 'build', 'server'), { recursive: true });
  await mkdir(path.join(site, 'build', 'other'), { recursive: true });
  await writeFile(
    path.join(site, 'package.json'),
    `${JSON.stringify(
      {
        name: 'chunk-fixture',
        private: true,
        type: 'module',
        dependencies: { '@sveltejs/kit': '3.5.3' }
      },
      null,
      2
    )}\n`
  );
  await symlink(
    path.join(root, 'node_modules'),
    path.join(site, 'node_modules'),
    // A junction needs no elevated privilege on Windows; Node ignores the type
    // elsewhere.
    'junction'
  );
  await writeFile(
    path.join(site, 'build', 'other', 'sibling.js'),
    'export const sibling = 1;\n'
  );
  return site;
}

function verify(site: string) {
  return spawnSync(process.execPath, [verifier, site], {
    encoding: 'utf8'
  });
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true }))
  );
});

describe('the server chunk import check', () => {
  it('ships to generated sites as the same file', async () => {
    const template = path.join(
      root,
      'packages/cms-cli/template/site/scripts/verify-server-chunks.mjs'
    );
    expect(await readFile(template, 'utf8')).toBe(
      await readFile(verifier, 'utf8')
    );
  });

  it('accepts relative imports and declared production dependencies', async () => {
    const site = await fixtureSite();
    await writeFile(
      path.join(site, 'build', 'server', 'ok.js'),
      [
        "import { redirect } from '@sveltejs/kit';",
        "import { sibling } from '../other/sibling.js';",
        'export const value = [redirect, sibling];'
      ].join('\n')
    );

    const result = verify(site);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Verified 2 server chunks');
  });

  it('rejects an import a production install cannot resolve', async () => {
    const site = await fixtureSite();
    await writeFile(
      path.join(site, 'build', 'server', 'broken.js'),
      "import { pad } from 'missing-chunk-dependency';\nexport const value = pad;\n"
    );

    const result = verify(site);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('server/broken.js');
    expect(result.stderr).toContain('missing-chunk-dependency');
  });

  it('leaves the browser assets and prerendered pages alone', async () => {
    const site = await fixtureSite();
    // A static asset may import by its URL, which is no path on the server.
    for (const directory of ['client', 'prerendered']) {
      await mkdir(path.join(site, 'build', directory), { recursive: true });
      await writeFile(
        path.join(site, 'build', directory, 'widget.js'),
        "import { helper } from '/helper.js';\nexport { helper };\n"
      );
    }

    const result = verify(site);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Verified 1 server chunks');
  });

  it('accepts a relative import with a query string', async () => {
    const site = await fixtureSite();
    await writeFile(
      path.join(site, 'build', 'server', 'query.js'),
      "import { sibling } from '../other/sibling.js?v=1';\nexport { sibling };\n"
    );

    const result = verify(site);
    expect(result.status).toBe(0);
  });

  it('rejects a link inside build that points out of it', async () => {
    const site = await fixtureSite();
    await mkdir(path.join(site, 'outside'));
    await writeFile(
      path.join(site, 'outside', 'outside.js'),
      'export const outside = 1;\n'
    );
    await symlink(
      path.join(site, 'outside'),
      path.join(site, 'build', 'server', 'linked'),
      'junction'
    );
    await writeFile(
      path.join(site, 'build', 'server', 'uses-link.js'),
      "import { outside } from './linked/outside.js';\nexport { outside };\n"
    );

    const result = verify(site);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('points outside the build directory');
  });

  it('rejects a link outside build that points into it', async () => {
    const site = await fixtureSite();
    await symlink(
      path.join(site, 'build', 'other'),
      path.join(site, 'linked-in'),
      'junction'
    );
    await writeFile(
      path.join(site, 'build', 'server', 'uses-link.js'),
      "import { sibling } from '../../linked-in/sibling.js';\nexport { sibling };\n"
    );

    const result = verify(site);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('points outside the build directory');
  });

  it('rejects a relative import that leaves the build directory', async () => {
    const site = await fixtureSite();
    await writeFile(
      path.join(site, 'build', 'server', 'escapes.js'),
      "import { value } from '../../src/lib/value.js';\nexport { value };\n"
    );

    const result = verify(site);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('points outside the build directory');
  });

  it('rejects a relative import of a file the build does not contain', async () => {
    const site = await fixtureSite();
    await writeFile(
      path.join(site, 'build', 'server', 'missing.js'),
      "import { value } from './not-emitted.js';\nexport { value };\n"
    );

    const result = verify(site);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('is missing from the build');
  });

  it('rejects a declared dependency whose export points at a missing file', async () => {
    const site = await fixtureSite();
    const dependency = path.join(site, 'local_modules', 'hollow-export');
    await mkdir(dependency, { recursive: true });
    await writeFile(
      path.join(dependency, 'package.json'),
      `${JSON.stringify({
        name: 'hollow-export',
        version: '1.0.0',
        type: 'module',
        exports: { './missing': './missing.js' }
      })}\n`
    );
    await rm(path.join(site, 'node_modules'));
    await mkdir(path.join(site, 'node_modules'));
    await symlink(dependency, path.join(site, 'node_modules', 'hollow-export'));
    await writeFile(
      path.join(site, 'package.json'),
      `${JSON.stringify({
        name: 'chunk-fixture',
        private: true,
        type: 'module',
        dependencies: { 'hollow-export': '1.0.0' }
      })}\n`
    );
    await writeFile(
      path.join(site, 'build', 'server', 'hollow.js'),
      "import { value } from 'hollow-export/missing';\nexport { value };\n"
    );

    const result = verify(site);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('resolves to a missing file');
  });

  it('rejects an import that only a devDependency provides', async () => {
    const site = await fixtureSite();
    await writeFile(
      path.join(site, 'build', 'server', 'dev-only.js'),
      "import { ESLint } from 'eslint';\nexport const value = ESLint;\n"
    );

    const result = verify(site);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('eslint is not a production dependency');
  });
});
