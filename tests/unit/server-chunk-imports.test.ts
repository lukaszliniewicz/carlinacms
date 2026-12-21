import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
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
