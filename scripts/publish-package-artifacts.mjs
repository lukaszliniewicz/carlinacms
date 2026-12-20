// Publishes the exact package archives that `pnpm packages:verify` and
// `pnpm starter:verify` proved, instead of letting the publisher pack again.
//
// An archive is a gzip file around a tar stream. Two Node versions can gzip the
// same tar stream to different bytes, so a repack is a different artifact even
// when every file inside it is identical, and an installation that pins archive
// bytes cannot treat the registry's integrity hash as interchangeable with the
// archive it verified. This script therefore never packs: it checks the
// retained archive set against the manifest the verifiers wrote, uploads each
// archive file as it is, and then proves the registry stored the same bytes.
//
// Usage:
//   node scripts/publish-package-artifacts.mjs --check [options]
//   node scripts/publish-package-artifacts.mjs [options]
//
// Options:
//   --directory <dir>            archive directory (default artifacts/packages)
//   --check                      verify the archive set and print its digest;
//                                make no registry request
//   --expect-set-digest <hex>    fail unless the archive set has this digest
//   --registry <url>             registry (default: https://registry.npmjs.org)
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { appendFile, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { readPackageSourceProvenance } from './package-source-provenance.mjs';

const executeFile = promisify(execFile);
const defaultRepositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);
const defaultRegistry = 'https://registry.npmjs.org';

function fail(message) {
  throw new Error(message);
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function sha512Integrity(bytes) {
  return `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
}

/**
 * The digest of a set of archives: SHA-256 of the `sha256sum` lines, sorted by
 * file name. A maintainer can reproduce it for a directory of retained
 * archives with `sha256sum *.tgz | sha256sum` (the shell glob sorts by name).
 *
 * @param {{ file: string, sha256: string }[]} archives
 */
export function archiveSetDigest(archives) {
  const lines = [...archives]
    .sort((left, right) => (left.file < right.file ? -1 : 1))
    .map((archive) => `${archive.sha256}  ${archive.file}\n`);
  return sha256(lines.join(''));
}

async function readReleaseTrainPackages(repositoryRoot) {
  const packages = [];
  for (const parent of ['packages', 'packages/modules']) {
    const directory = path.join(repositoryRoot, parent);
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (
        !entry.isDirectory() ||
        (parent === 'packages' && entry.name === 'modules')
      ) {
        continue;
      }
      let manifest;
      try {
        manifest = JSON.parse(
          await readFile(path.join(directory, entry.name, 'package.json'))
        );
      } catch (cause) {
        if (cause?.code === 'ENOENT') continue;
        throw cause;
      }
      if (manifest.carlinacms?.releaseTrain === 'platform') {
        packages.push({ name: manifest.name, version: manifest.version });
      }
    }
  }
  return packages.sort((left, right) => (left.name < right.name ? -1 : 1));
}

async function readArchiveManifest(archivePath) {
  const { stdout } = await executeFile(
    'tar',
    ['-xOf', archivePath, 'package/package.json'],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
  );
  return JSON.parse(stdout);
}

/**
 * Proves a directory holds exactly the archives the verifiers retained.
 *
 * It rereads every file, so the result describes the bytes on disk now, not a
 * hash recorded earlier. It checks the archive manifest the verifiers wrote
 * (`manifest.json`: SHA-256 per archive, source commit), that the set is the
 * complete current release train at one version, that nothing else is in the
 * directory, and that each archive's own `package.json` names the package and
 * version the manifest claims.
 *
 * @param {string} directory
 * @param {{
 *   repositoryRoot?: string,
 *   sourceCommit?: string,
 *   expectedPackages?: { name: string, version: string }[],
 *   expectSetDigest?: string
 * }} [options]
 */
export async function verifyArchiveSet(directory, options = {}) {
  const repositoryRoot = options.repositoryRoot ?? defaultRepositoryRoot;
  let manifest;
  try {
    manifest = JSON.parse(
      await readFile(path.join(directory, 'manifest.json'), 'utf8')
    );
  } catch (cause) {
    fail(
      `Cannot read ${path.join(directory, 'manifest.json')}: ${cause.message} ` +
        'Run pnpm starter:verify first.'
    );
  }
  if (
    manifest?.formatVersion !== 1 ||
    typeof manifest.release !== 'string' ||
    !Array.isArray(manifest.packages) ||
    manifest.packages.length === 0
  ) {
    fail('The package archive manifest is empty or invalid.');
  }

  const sourceCommit =
    options.sourceCommit ??
    (await readPackageSourceProvenance(repositoryRoot)).commit;
  if (manifest.source?.dirty !== false) {
    fail(
      'The archives were packed from a dirty or unrecorded working tree; ' +
        'repack from a clean checkout.'
    );
  }
  if (manifest.source.commit !== sourceCommit) {
    fail(
      `The archives were packed from ${manifest.source.commit}, ` +
        `not from ${sourceCommit}.`
    );
  }

  const expectedPackages =
    options.expectedPackages ??
    (await readReleaseTrainPackages(repositoryRoot));
  const manifestNames = manifest.packages.map((item) => item.name).sort();
  const expectedNames = expectedPackages.map((item) => item.name).sort();
  if (JSON.stringify(manifestNames) !== JSON.stringify(expectedNames)) {
    fail(
      `The archive set is not the release train. Manifest: ` +
        `${manifestNames.join(', ')}. Source: ${expectedNames.join(', ')}.`
    );
  }
  const expectedVersions = new Map(
    expectedPackages.map((item) => [item.name, item.version])
  );

  const archives = [];
  const registries = new Set();
  for (const item of manifest.packages) {
    if (
      !/^[a-z0-9][a-z0-9._-]*\.tgz$/.test(item.file) ||
      !/^[a-f0-9]{64}$/.test(item.sha256) ||
      item.version !== manifest.release ||
      item.version !== expectedVersions.get(item.name)
    ) {
      fail(
        `The archive manifest entry for ${item.name} is invalid or not at ` +
          `release ${manifest.release}.`
      );
    }
    const archivePath = path.join(directory, item.file);
    const bytes = await readFile(archivePath);
    if (sha256(bytes) !== item.sha256) {
      fail(
        `${item.file} is not the archive that was verified: its SHA-256 ` +
          'differs from the manifest.'
      );
    }
    const packed = await readArchiveManifest(archivePath);
    if (packed.name !== item.name || packed.version !== item.version) {
      fail(
        `${item.file} contains ${packed.name}@${packed.version}, ` +
          `not ${item.name}@${item.version}.`
      );
    }
    if (packed.private) fail(`${item.file} contains a private package.`);
    if (typeof packed.publishConfig?.registry === 'string') {
      registries.add(packed.publishConfig.registry);
    }
    archives.push({
      name: item.name,
      version: item.version,
      file: item.file,
      path: archivePath,
      sha256: item.sha256,
      integrity: sha512Integrity(bytes)
    });
  }

  const present = (await readdir(directory)).filter((entry) =>
    entry.endsWith('.tgz')
  );
  const listed = new Set(archives.map((item) => item.file));
  const unlisted = present.filter((entry) => !listed.has(entry));
  if (unlisted.length > 0) {
    fail(
      `The archive directory holds files the manifest does not list: ` +
        `${unlisted.sort().join(', ')}.`
    );
  }

  const digest = archiveSetDigest(archives);
  if (options.expectSetDigest && options.expectSetDigest !== digest) {
    fail(
      `The archive set digest is ${digest}, not the expected ` +
        `${options.expectSetDigest}.`
    );
  }
  return {
    release: manifest.release,
    sourceCommit: manifest.source.commit,
    registry:
      registries.size === 1
        ? [...registries][0]
        : registries.size === 0
          ? defaultRegistry
          : undefined,
    digest,
    archives
  };
}

async function runNpm(arguments_, options = {}) {
  try {
    const { stdout } = await executeFile('npm', arguments_, {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      env: process.env,
      ...options
    });
    return { ok: true, stdout };
  } catch (cause) {
    return {
      ok: false,
      stdout: String(cause.stdout ?? ''),
      stderr: String(cause.stderr ?? ''),
      message: cause.message
    };
  }
}

// A committed `@scope:registry` mapping outranks `--registry` for scoped
// packages, so name the scope's registry explicitly: the flags must decide
// where a package is read from and published to, whatever .npmrc says.
function registryOptions(archive, registry) {
  const scope = archive.name.split('/')[0];
  return [`--registry=${registry}`, `--${scope}:registry=${registry}`];
}

async function readRegistryIntegrity(archive, registry, npm) {
  const result = await npm([
    'view',
    `${archive.name}@${archive.version}`,
    'dist.integrity',
    '--json',
    ...registryOptions(archive, registry)
  ]);
  if (!result.ok) {
    if (
      /E404|404 Not Found|is not in this registry/.test(
        result.stdout + result.stderr
      )
    ) {
      return undefined;
    }
    fail(
      `Cannot read ${archive.name}@${archive.version} from ${registry}: ` +
        `${(result.stderr || result.message).trim()}`
    );
  }
  const value = result.stdout.trim();
  if (!value) return undefined;
  const parsed = JSON.parse(value);
  return typeof parsed === 'string' ? parsed : undefined;
}

// npm reports a retried transparency-log upload as TLOG_CREATE_ENTRY_ERROR
// with HTTP 409 once Rekor already holds an equivalent entry. The tarball may
// have reached the registry before the publish aborted, so the caller checks
// the version before deciding whether another upload is safe.
function isRekorConflict(result) {
  const output = [result.stderr, result.stdout, result.message]
    .filter(Boolean)
    .join('\n');
  return /\bTLOG_CREATE_ENTRY_ERROR\b/.test(output) && /\b409\b/.test(output);
}

// npmjs accepts an upload with 202 and processes it before the version
// appears, which takes a few minutes. Poll until it does.
const defaultWait = {
  attempts: 60,
  intervalMs: 15_000,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms))
};

async function waitForRegistryIntegrity(archive, registry, npm, wait) {
  for (let attempt = 1; ; attempt += 1) {
    const stored = await readRegistryIntegrity(archive, registry, npm);
    if (stored !== undefined || attempt >= wait.attempts) return stored;
    await wait.sleep(wait.intervalMs);
  }
}

/**
 * Uploads each verified archive file unchanged, then waits for the registry
 * to make each one available and confirms it stored identical bytes. It is
 * idempotent: an archive the registry already holds with the same integrity
 * is skipped, and one it holds with different bytes fails the run
 * (published versions are immutable). An upload the registry has accepted
 * but not yet made available reads as missing, so let a run finish before
 * starting another.
 *
 * @param {Awaited<ReturnType<typeof verifyArchiveSet>>} verified
 * @param {{ registry?: string, npm?: (args: string[]) => Promise<any>, log?: (line: string) => void, wait?: { attempts: number, intervalMs: number, sleep: (ms: number) => Promise<void> } }} [options]
 */
export async function publishArchives(verified, options = {}) {
  const registry = options.registry ?? verified.registry ?? defaultRegistry;
  if (!registry) {
    fail('The archives declare no single registry; pass --registry.');
  }
  const npm = options.npm ?? runNpm;
  const log = options.log ?? console.log;
  const wait = options.wait ?? defaultWait;
  const published = [];
  const skipped = [];
  const accepted = [];

  for (const archive of verified.archives) {
    const label = `${archive.name}@${archive.version}`;
    const existing = await readRegistryIntegrity(archive, registry, npm);
    if (existing !== undefined) {
      if (existing !== archive.integrity) {
        fail(
          `${label} is already on the registry with different bytes ` +
            `(${existing}, verified archive ${archive.integrity}). ` +
            'Published versions are immutable; release a new version.'
        );
      }
      skipped.push(label);
      log(`= ${label} already published with the verified bytes`);
      continue;
    }

    // Reread immediately before every upload, the retry included, so a
    // change after verification is caught on the file npm is about to read.
    const upload = async () => {
      const bytes = await readFile(archive.path);
      if (sha256(bytes) !== archive.sha256) {
        fail(
          `${archive.file} changed after verification; refusing to publish.`
        );
      }
      return npm([
        'publish',
        archive.path,
        '--access=public',
        '--tag=latest',
        ...registryOptions(archive, registry)
      ]);
    };
    let result = await upload();
    if (!result.ok && isRekorConflict(result)) {
      const stored = await readRegistryIntegrity(archive, registry, npm);
      if (stored !== undefined) {
        if (stored !== archive.integrity) {
          fail(
            `${label} is already on the registry with different bytes ` +
              `(${stored}, verified archive ${archive.integrity}). ` +
              'Published versions are immutable; release a new version.'
          );
        }
        published.push(label);
        log(
          `✓ ${label} published (${archive.integrity}); the upload had already ` +
            'reached the registry when its Rekor entry conflicted'
        );
        continue;
      }
      log(
        `↻ ${label} hit a Rekor conflict and is not on the registry; ` +
          'retrying the publish once'
      );
      result = await upload();
    }
    if (!result.ok) {
      fail(
        `npm publish ${archive.file} failed: ` +
          `${(result.stderr || result.message).trim()}`
      );
    }
    accepted.push(archive);
    log(`↑ ${label} uploaded`);
  }

  for (const archive of accepted) {
    const label = `${archive.name}@${archive.version}`;
    const stored = await waitForRegistryIntegrity(archive, registry, npm, wait);
    if (stored === undefined) {
      fail(
        `${label} was uploaded but has not appeared on the registry after ` +
          `${Math.round((wait.attempts * wait.intervalMs) / 60_000)} minutes. ` +
          'Check it with npm view before running this again.'
      );
    }
    if (stored !== archive.integrity) {
      fail(
        `${label} was published but the registry reports ${stored}, ` +
          `not the verified ${archive.integrity}.`
      );
    }
    published.push(label);
    log(`✓ ${label} published (${archive.integrity})`);
  }
  return { published, skipped };
}

function readOption(arguments_, name) {
  const index = arguments_.indexOf(name);
  if (index === -1) return undefined;
  const value = arguments_[index + 1];
  if (!value || value.startsWith('--')) fail(`${name} requires a value.`);
  return value;
}

async function main(arguments_) {
  const directory = path.resolve(
    readOption(arguments_, '--directory') ??
      path.join(defaultRepositoryRoot, 'artifacts', 'packages')
  );
  const expectSetDigest = readOption(arguments_, '--expect-set-digest');
  if (
    expectSetDigest !== undefined &&
    !/^[a-f0-9]{64}$/.test(expectSetDigest)
  ) {
    fail('--expect-set-digest must be a lowercase SHA-256 hex digest.');
  }
  const verified = await verifyArchiveSet(directory, { expectSetDigest });
  console.log(
    `Verified ${verified.archives.length} archives for ${verified.release} ` +
      `packed from ${verified.sourceCommit}.`
  );
  console.log(`archive-set-sha256=${verified.digest}`);

  if (arguments_.includes('--check')) {
    if (process.env.GITHUB_OUTPUT) {
      await appendFile(
        process.env.GITHUB_OUTPUT,
        `archive-set-sha256=${verified.digest}\n`
      );
    }
    return;
  }
  const result = await publishArchives(verified, {
    registry: readOption(arguments_, '--registry') ?? defaultRegistry
  });
  console.log(
    `Published ${result.published.length}, already present ${result.skipped.length}.`
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
