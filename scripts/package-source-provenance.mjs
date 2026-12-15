import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const executeFile = promisify(execFile);

async function readGitOutput(repositoryRoot, arguments_) {
  try {
    const { stdout } = await executeFile('git', arguments_, {
      cwd: repositoryRoot,
      encoding: 'utf8',
      shell: false
    });
    return stdout;
  } catch {
    throw new Error(
      `Unable to read package source provenance with git ${arguments_[0]}.`
    );
  }
}

/**
 * Reads the current commit and porcelain working-tree state for a package run.
 * `dirty` describes Git status only; it does not promise exact reproduction of
 * the packed files from `commit`.
 *
 * @param {string} repositoryRoot
 * @returns {Promise<{ commit: string, dirty: boolean }>}
 */
export async function readPackageSourceProvenance(repositoryRoot) {
  const commit = (
    await readGitOutput(repositoryRoot, ['rev-parse', 'HEAD'])
  ).trim();
  const status = await readGitOutput(repositoryRoot, [
    'status',
    '--porcelain',
    '--untracked-files=normal'
  ]);

  return {
    commit,
    dirty: status.length > 0
  };
}
