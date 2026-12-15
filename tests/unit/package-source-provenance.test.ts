import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readPackageSourceProvenance } from '../../scripts/package-source-provenance.mjs';

const executeFile = promisify(execFile);

async function runGit(repositoryRoot: string, arguments_: string[]) {
  return executeFile('git', arguments_, {
    cwd: repositoryRoot,
    encoding: 'utf8',
    shell: false
  });
}

async function createRepository() {
  const repositoryRoot = await mkdtemp(
    path.join(tmpdir(), 'carlinacms-package-provenance-')
  );

  try {
    await runGit(repositoryRoot, ['init', '--quiet']);
    await runGit(repositoryRoot, [
      'config',
      '--local',
      'user.name',
      'Package Provenance Test'
    ]);
    await runGit(repositoryRoot, [
      'config',
      '--local',
      'user.email',
      'package-provenance@example.invalid'
    ]);
    await writeFile(path.join(repositoryRoot, 'tracked.txt'), 'baseline\n');
    await runGit(repositoryRoot, ['add', 'tracked.txt']);
    await runGit(repositoryRoot, ['commit', '--quiet', '-m', 'baseline']);
    return repositoryRoot;
  } catch (error) {
    await rm(repositoryRoot, { recursive: true, force: true });
    throw error;
  }
}

describe('package source provenance', () => {
  it('returns the full commit hash and clean status for committed source', async () => {
    const repositoryRoot = await createRepository();
    try {
      const { stdout: expectedCommit } = await runGit(repositoryRoot, [
        'rev-parse',
        'HEAD'
      ]);

      await expect(
        readPackageSourceProvenance(repositoryRoot)
      ).resolves.toEqual({
        commit: expectedCommit.trim(),
        dirty: false
      });
    } finally {
      await rm(repositoryRoot, { recursive: true, force: true });
    }
  });

  it('marks tracked edits as dirty', async () => {
    const repositoryRoot = await createRepository();
    try {
      await writeFile(path.join(repositoryRoot, 'tracked.txt'), 'edited\n');

      await expect(
        readPackageSourceProvenance(repositoryRoot)
      ).resolves.toMatchObject({ dirty: true });
    } finally {
      await rm(repositoryRoot, { recursive: true, force: true });
    }
  });

  it('marks untracked files as dirty', async () => {
    const repositoryRoot = await createRepository();
    try {
      await writeFile(path.join(repositoryRoot, 'untracked.txt'), 'local\n');

      await expect(
        readPackageSourceProvenance(repositoryRoot)
      ).resolves.toMatchObject({ dirty: true });
    } finally {
      await rm(repositoryRoot, { recursive: true, force: true });
    }
  });

  it('does not mark ignored artifacts as dirty', async () => {
    const repositoryRoot = await createRepository();
    try {
      await writeFile(path.join(repositoryRoot, '.gitignore'), 'artifacts/\n');
      await runGit(repositoryRoot, ['add', '.gitignore']);
      await runGit(repositoryRoot, [
        'commit',
        '--quiet',
        '-m',
        'ignore artifacts'
      ]);
      const artifactDirectory = path.join(repositoryRoot, 'artifacts');
      await mkdir(artifactDirectory, { recursive: true });
      await writeFile(
        path.join(artifactDirectory, 'packages.json'),
        'generated\n'
      );

      await expect(
        readPackageSourceProvenance(repositoryRoot)
      ).resolves.toMatchObject({ dirty: false });
    } finally {
      await rm(repositoryRoot, { recursive: true, force: true });
    }
  });

  it('rejects a non-repository instead of fabricating provenance', async () => {
    const directory = await mkdtemp(
      path.join(tmpdir(), 'carlinacms-package-provenance-nonrepo-')
    );
    try {
      await expect(readPackageSourceProvenance(directory)).rejects.toThrow(
        /Unable to read package source provenance with git rev-parse/
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
