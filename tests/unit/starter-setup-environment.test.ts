import { execFile } from 'node:child_process';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile
} from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

const run = promisify(execFile);
const repositoryRoot = path.resolve(import.meta.dirname, '../..');
const setupScript = path.join(
  repositoryRoot,
  'packages/cms-cli/template/site/scripts/setup.mjs'
);
// The template has no installed dependencies, so the site this test builds
// borrows the reference site's dotenv, as a generated site would install it.
const dotenvPackage = path.dirname(
  createRequire(
    path.join(repositoryRoot, 'apps/reference-site/package.json')
  ).resolve('dotenv/package.json')
);
const workingEnvironment = [
  'DATABASE_URL=mysql://site:site-local-only@127.0.0.1:3307/site',
  'BETTER_AUTH_SECRET=an-existing-secret-for-this-test-0123456789',
  'MEDIA_ROOT=./var/media',
  'ALLOW_CONTENT_FALLBACK=false',
  ''
].join('\n');

let directory: string | undefined;
afterEach(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
  directory = undefined;
});

async function setupWith(databaseUrl: string) {
  directory = await mkdtemp(path.join(tmpdir(), 'carlina-setup-'));
  await writeFile(path.join(directory, '.env'), workingEnvironment);
  await mkdir(path.join(directory, 'scripts'));
  await copyFile(setupScript, path.join(directory, 'scripts/setup.mjs'));
  await mkdir(path.join(directory, 'node_modules'));
  await symlink(dotenvPackage, path.join(directory, 'node_modules/dotenv'));
  const outcome = await run(process.execPath, ['scripts/setup.mjs'], {
    cwd: directory,
    env: { ...process.env, DATABASE_URL: databaseUrl }
  }).then(
    () => ({ failed: false, stderr: '' }),
    (error: { stderr?: string }) => ({
      failed: true,
      stderr: String(error.stderr ?? '')
    })
  );
  const environment = await readFile(path.join(directory, '.env'), 'utf8');
  return { ...outcome, environment };
}

describe('the starter setup with a supplied DATABASE_URL', () => {
  it('keeps .env unchanged when the value is not a URL', async () => {
    const result = await setupWith('not-a-url');
    expect(result.failed).toBe(true);
    expect(result.stderr).toContain('DATABASE_URL is not a valid URL.');
    expect(result.environment).toBe(workingEnvironment);
  });

  it('keeps .env unchanged when the database is not on this machine', async () => {
    const result = await setupWith('mysql://site:secret@db.example.test/site');
    expect(result.failed).toBe(true);
    expect(result.stderr).toContain('only prepares a database on this machine');
    expect(result.stderr).not.toContain('secret@');
    expect(result.environment).toBe(workingEnvironment);
  });
});
