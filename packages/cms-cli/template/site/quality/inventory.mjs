import { lstat, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const SOURCE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '.svelte'
]);

const SKIPPED_DIRECTORIES = new Set([
  '.git',
  '.svelte-kit',
  'build',
  'dist',
  'generated',
  'node_modules'
]);

/** @typedef {Record<string, unknown>} PackageManifest */

/**
 * @typedef {{
 *   root: string,
 *   name: string,
 *   role: string,
 *   manifest: PackageManifest
 * }} PackageInventoryEntry
 */

/** @param {unknown} value */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** @param {string} directory */
async function listDirectories(directory) {
  try {
    const entries = await readdir(directory, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    if (isRecord(error) && error.code === 'ENOENT') return [];
    throw error;
  }
}

/** @param {string} directory */
async function readManifest(directory) {
  const manifestPath = path.join(directory, 'package.json');
  const manifestStat = await lstat(manifestPath);
  if (!manifestStat.isFile()) {
    throw new Error(`Package manifest must be a regular file: ${manifestPath}`);
  }

  let manifest;
  try {
    manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  } catch (error) {
    throw new Error(
      `Unable to parse package manifest ${manifestPath}: ${String(error)}`,
      { cause: error }
    );
  }
  if (!isRecord(manifest)) {
    throw new Error(`Package manifest must contain an object: ${manifestPath}`);
  }
  return /** @type {PackageManifest} */ (manifest);
}

/** @param {string} value */
function toPosixPath(value) {
  return value.split(path.sep).join('/');
}

/**
 * Discover first-party package manifests in the workspace's package layout.
 * Package directories are enumerated so newly added packages are included
 * without maintaining a second package list.
 *
 * @param {string} root Workspace root.
 * @returns {Promise<PackageInventoryEntry[]>}
 */
export async function discoverPackages(root) {
  const workspaceRoot = path.resolve(root);
  const packagesDirectory = path.join(workspaceRoot, 'packages');
  const candidateDirectories = [];

  for (const directoryName of await listDirectories(packagesDirectory)) {
    const directory = path.join(packagesDirectory, directoryName);
    if (directoryName === 'modules') {
      for (const moduleName of await listDirectories(directory)) {
        candidateDirectories.push(path.join(directory, moduleName));
      }
    } else {
      candidateDirectories.push(directory);
    }
  }

  /** @type {PackageInventoryEntry[]} */
  const packages = [];
  const names = new Map();
  for (const directory of candidateDirectories.sort()) {
    const manifestPath = path.join(directory, 'package.json');
    try {
      await lstat(manifestPath);
    } catch (error) {
      if (isRecord(error) && error.code === 'ENOENT') continue;
      throw error;
    }

    const manifest = await readManifest(directory);
    const name = manifest.name;
    if (typeof name !== 'string' || !name.startsWith('@carlinacms/')) continue;

    const carlinacms = manifest.carlinacms;
    const role = isRecord(carlinacms) ? carlinacms.role : undefined;
    if (typeof role !== 'string' || role.trim() === '') {
      throw new Error(
        `First-party package ${name} must declare carlinacms.role.`
      );
    }

    const previousRoot = names.get(name);
    if (previousRoot) {
      throw new Error(
        `Duplicate first-party package name ${name}: ${previousRoot} and ${toPosixPath(path.relative(workspaceRoot, directory))}`
      );
    }
    const relativeRoot = toPosixPath(path.relative(workspaceRoot, directory));
    names.set(name, relativeRoot);
    packages.push({ root: relativeRoot, name, role, manifest });
  }

  return packages.sort((left, right) => left.root.localeCompare(right.root));
}

/**
 * Discover editable source files below explicitly selected workspace roots.
 * Symlinks are ignored at every level, and generated/dependency directories
 * are excluded before traversal.
 *
 * @param {string} root Workspace root.
 * @param {string[]} roots Workspace-relative directories to scan.
 * @returns {Promise<string[]>} Sorted workspace-relative POSIX paths.
 */
export async function discoverSourceFiles(root, roots) {
  const workspaceRoot = path.resolve(root);
  const workspaceStat = await lstat(workspaceRoot);
  if (!workspaceStat.isDirectory()) {
    throw new TypeError(
      `Source inventory workspace root must be a directory: ${root}`
    );
  }
  if (!Array.isArray(roots)) {
    throw new TypeError(
      'Source inventory roots must be an array of workspace-relative paths.'
    );
  }

  /** @type {string[]} */
  const sourceFiles = [];

  /** @param {string} directory */
  async function walk(directory) {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRECTORIES.has(entry.name)) await walk(target);
        continue;
      }
      if (entry.isFile() && SOURCE_EXTENSIONS.has(path.extname(entry.name))) {
        sourceFiles.push(toPosixPath(path.relative(workspaceRoot, target)));
      }
    }
  }

  for (const relativeRoot of roots) {
    if (typeof relativeRoot !== 'string' || path.isAbsolute(relativeRoot)) {
      throw new TypeError(
        `Source inventory root must be relative: ${String(relativeRoot)}`
      );
    }
    const absoluteRoot = path.resolve(workspaceRoot, relativeRoot);
    const relativePath = path.relative(workspaceRoot, absoluteRoot);
    if (
      relativePath === '..' ||
      relativePath.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relativePath)
    ) {
      throw new RangeError(
        `Source inventory root escapes the workspace: ${relativeRoot}`
      );
    }

    let current = workspaceRoot;
    let rootExists = true;
    for (const segment of relativePath.split(path.sep).filter(Boolean)) {
      current = path.join(current, segment);
      let currentStat;
      try {
        currentStat = await lstat(current);
      } catch (error) {
        if (isRecord(error) && error.code === 'ENOENT') {
          rootExists = false;
          break;
        }
        throw error;
      }
      if (!currentStat.isDirectory()) {
        rootExists = false;
        break;
      }
    }
    if (rootExists) await walk(absoluteRoot);
  }

  return [...new Set(sourceFiles)].sort();
}
