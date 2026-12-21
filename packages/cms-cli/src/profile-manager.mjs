import { createHash } from 'node:crypto';
import {
  access,
  copyFile,
  mkdir,
  readFile,
  readdir,
  rm,
  rmdir,
  stat,
  writeFile
} from 'node:fs/promises';
import path from 'node:path';
import { svelteKitMajor } from './sveltekit-major.mjs';

export const PROFILE_STATE_FILE = '.carlinacms-profile.json';
const DEFAULT_PROFILE_ID = 'default-editorial';

async function pathExists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

async function isFile(target) {
  try {
    return (await stat(target)).isFile();
  } catch {
    return false;
  }
}

async function fileHash(target) {
  return createHash('sha256')
    .update(await readFile(target))
    .digest('hex');
}

async function walkFiles(root, relative = '') {
  const directory = path.join(root, relative);
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries.sort((left, right) =>
    left.name.localeCompare(right.name)
  )) {
    const child = path.join(relative, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walkFiles(root, child)));
    } else if (entry.isFile()) {
      files.push(child.replaceAll(path.sep, '/'));
    }
  }
  return files;
}

/**
 * The profile deliberately owns framework mounting points, not public site
 * routes or site identity. New thin mounts are discovered from the packaged
 * starter automatically and become safe, additive profile updates.
 */
async function defaultProfileFiles(packageDirectory) {
  const templateRoot = path.join(packageDirectory, 'template', 'site');
  const routeRoot = path.join(templateRoot, 'src', 'routes');
  const routeFiles = await walkFiles(routeRoot);
  const candidates = routeFiles
    .filter(
      (relativePath) =>
        relativePath.startsWith('admin/') ||
        relativePath.startsWith('api/') ||
        relativePath.startsWith('media/') ||
        relativePath.startsWith('.well-known/') ||
        relativePath.startsWith('healthz/') ||
        relativePath.startsWith('robots.txt/') ||
        relativePath.startsWith('sitemap.xml/')
    )
    .map((relativePath) => `src/routes/${relativePath}`);
  const managedRoutes = [];
  for (const relativePath of candidates) {
    const payload = await readFile(
      path.join(templateRoot, relativePath),
      'utf8'
    );
    if (!/__[A-Z0-9_]+__/.test(payload)) {
      managedRoutes.push(relativePath);
    }
  }
  const optionalManagedFiles = [
    'src/hooks.server.ts',
    ['src', 'lib', 'site', 'server', 'health-readiness.ts'].join('/'),
    // Read by the managed robots and sitemap mounts to prerender on the static tier.
    ['src', 'lib', 'site', 'server', 'tier.ts'].join('/'),
    'scripts/media-worker.ts',
    'scripts/media-manifest.ts',
    'scripts/verify-public.mjs',
    'quality/public-site.json',
    'quality/browser-scenarios.json'
  ];
  const presentManagedFiles = [];
  for (const relativePath of optionalManagedFiles) {
    if (await pathExists(path.join(templateRoot, relativePath))) {
      presentManagedFiles.push(relativePath);
    }
  }
  return [...managedRoutes, ...presentManagedFiles].sort();
}

const LIB_IMPORT =
  /(?:\bfrom\s*|\bimport\s*\(?\s*)['"](\$lib|#lib)\/([^'"]+)['"]/g;
// Vite's default resolve.extensions, plus Svelte components and directory indexes.
const LIB_EXTENSIONS = [
  '',
  '.mjs',
  '.js',
  '.mts',
  '.ts',
  '.jsx',
  '.tsx',
  '.json',
  '.svelte',
  '/index.mjs',
  '/index.js',
  '/index.ts'
];

/** The project files a `$lib/...` or `#lib/...` specifier can resolve to. */
function libCandidates(specifier) {
  const bases = [specifier];
  // TypeScript sources are often imported by their emitted `.js` name.
  if (specifier.endsWith('.js')) bases.push(`${specifier.slice(0, -3)}.ts`);
  return bases.flatMap((base) =>
    LIB_EXTENSIONS.map((suffix) => `src/lib/${base}${suffix}`)
  );
}

// Reported in place of a module when the site cannot resolve `#lib` at all.
const UNMAPPED_LIB = 'package.json "imports" has no "#lib/*"';
// SvelteKit 3 modules that SvelteKit 2 does not have.
const KIT_THREE_IMPORT =
  /(?:\bfrom\s*|\bimport\s*\(?\s*)['"](\$app\/env(?:\/(?:public|private))?)['"]/g;

/** The site's `package.json`, or an empty object when it cannot be read. */
async function siteManifest(projectDirectory) {
  try {
    return (
      JSON.parse(
        await readFile(path.join(projectDirectory, 'package.json'), 'utf8')
      ) ?? {}
    );
  } catch {
    return {};
  }
}

// Named imports from SvelteKit 3's declared environment modules.
const DECLARED_ENV_IMPORT =
  /\bimport\s*\{([^}]*)\}\s*from\s*['"]\$app\/env\/(?:public|private)['"]/g;

/**
 * The variables a mount imports from `$app/env/public` or `$app/env/private`
 * that the site's `src/env.ts` does not declare: SvelteKit 3 exports only
 * declared variables, so the mount would not build.
 */
async function undeclaredEnvVariables(payload, projectDirectory) {
  const names = [...payload.matchAll(DECLARED_ENV_IMPORT)].flatMap(([, list]) =>
    list
      .split(',')
      .map((entry) =>
        entry
          .trim()
          .replace(/^type\s+/u, '')
          .split(/\s+as\s+/u)[0]
          .trim()
      )
      .filter(Boolean)
  );
  if (names.length === 0) return [];
  let declarations = '';
  for (const file of ['src/env.ts', 'src/env.js']) {
    try {
      declarations += await readFile(path.join(projectDirectory, file), 'utf8');
    } catch {
      // The site declares no variables in this file.
    }
  }
  return names
    .filter(
      (name) =>
        !new RegExp(`(?<![\\w$])${name.replaceAll('$', '\\$')}\\s*:`, 'u').test(
          declarations
        )
    )
    .map((name) => `${name} in src/env.ts`);
}

/** The SvelteKit 3 modules a mount imports, which a site on 2 lacks. */
function kitThreeImports(payload) {
  return [...payload.matchAll(KIT_THREE_IMPORT)].map(
    ([, specifier]) => `${specifier} (SvelteKit 3)`
  );
}

/**
 * The `$lib` or `#lib` modules a template file imports that the site would still lack
 * after the sync: neither present in the project nor among the profile files
 * the sync writes, or a `#lib` import in a site without the `#lib/*` map.
 * Writing the file anyway would break the site's build.
 */
async function missingLibImports(
  payload,
  projectDirectory,
  written,
  libMapped
) {
  const missing = [];
  for (const [, prefix, specifier] of payload.matchAll(LIB_IMPORT)) {
    if (prefix === '#lib' && !libMapped) {
      missing.push(UNMAPPED_LIB);
      continue;
    }
    const candidates = libCandidates(specifier);
    if (candidates.some((candidate) => written.has(candidate))) continue;
    let present = false;
    for (const candidate of candidates) {
      // A directory resolves only through one of its index candidates.
      if (await isFile(path.join(projectDirectory, candidate))) {
        present = true;
        break;
      }
    }
    if (!present) missing.push(`${prefix}/${specifier}`);
  }
  return [...new Set(missing)].sort();
}

/** Remove now-empty directories from `relative` up to, not including, `src/routes`. */
async function removeEmptyDirectories(projectDirectory, relative) {
  let current = relative;
  while (current.startsWith('src/routes/')) {
    const directory = path.join(projectDirectory, current);
    if ((await readdir(directory)).length > 0) return;
    await rmdir(directory);
    current = path.posix.dirname(current);
  }
}

async function readState(projectDirectory) {
  const target = path.join(projectDirectory, PROFILE_STATE_FILE);
  if (!(await pathExists(target))) return undefined;
  const state = JSON.parse(await readFile(target, 'utf8'));
  if (
    state?.formatVersion !== 1 ||
    state.profile !== DEFAULT_PROFILE_ID ||
    !state.files ||
    typeof state.files !== 'object'
  ) {
    throw new Error(`${PROFILE_STATE_FILE} has unsupported profile metadata.`);
  }
  for (const [relativePath, metadata] of Object.entries(state.files)) {
    if (
      !relativePath ||
      path.isAbsolute(relativePath) ||
      relativePath.includes('\\') ||
      path.posix.normalize(relativePath) !== relativePath ||
      relativePath
        .split('/')
        .some((segment) => !segment || segment === '.' || segment === '..') ||
      !/^[a-f0-9]{64}$/.test(metadata?.sha256 ?? '')
    ) {
      throw new Error(
        `${PROFILE_STATE_FILE} contains an unsafe or invalid file record.`
      );
    }
  }
  return state;
}

export async function inspectProfile({ projectDirectory, packageDirectory }) {
  const templateRoot = path.join(packageDirectory, 'template', 'site');
  const files = await defaultProfileFiles(packageDirectory);
  const state = await readState(projectDirectory);
  const records = [];
  for (const relativePath of files) {
    const source = path.join(templateRoot, relativePath);
    const target = path.join(projectDirectory, relativePath);
    const templateSha256 = await fileHash(source);
    const targetPresent = await pathExists(target);
    const localSha256 = targetPresent ? await fileHash(target) : undefined;
    const baselineSha256 = state?.files?.[relativePath]?.sha256;
    let status;
    if (!targetPresent) {
      status = baselineSha256 ? 'missing' : 'new';
    } else if (!state) {
      status = 'unmanaged';
    } else if (!baselineSha256) {
      status = localSha256 === templateSha256 ? 'synchronized' : 'untracked';
    } else if (localSha256 === templateSha256) {
      status = 'synchronized';
    } else if (localSha256 === baselineSha256) {
      status = 'update_available';
    } else {
      status = 'customized';
    }
    records.push({
      path: relativePath,
      status,
      templateSha256,
      ...(localSha256 ? { localSha256 } : {}),
      ...(baselineSha256 ? { baselineSha256 } : {})
    });
  }
  /*
   * A new or updated mount that imports a site module through `$lib` or
   * `#lib` is held back as `blocked` while the site lacks that module and the
   * profile does not provide it, or, for `#lib`, while the site's
   * `package.json` has no `#lib/*` import map. A mount that imports a
   * SvelteKit 3 module waits until the site runs SvelteKit 3, and one that
   * imports an environment variable until `src/env.ts` declares it. A sync
   * never writes a file the site cannot build.
   */
  const written = new Set(
    records
      .filter((record) =>
        ['synchronized', 'update_available', 'new'].includes(record.status)
      )
      .map((record) => record.path)
  );
  const manifest = await siteManifest(projectDirectory);
  const libMapped = Boolean(manifest.imports?.['#lib/*']);
  const onKitThree = (await svelteKitMajor(manifest, projectDirectory)) === 3;
  // Holding back a `$lib` profile file can hold back the mounts importing it.
  let held;
  do {
    held = false;
    for (const record of records) {
      if (record.status !== 'new' && record.status !== 'update_available') {
        continue;
      }
      const payload = await readFile(
        path.join(templateRoot, record.path),
        'utf8'
      );
      const missingImports = [
        ...(onKitThree
          ? await undeclaredEnvVariables(payload, projectDirectory)
          : kitThreeImports(payload)),
        ...(await missingLibImports(
          payload,
          projectDirectory,
          written,
          libMapped
        ))
      ];
      if (missingImports.length) {
        record.status = 'blocked';
        record.missingImports = missingImports;
        written.delete(record.path);
        held = true;
      }
    }
  } while (held);
  const activeFiles = new Set(files);
  const retired = Object.keys(state?.files ?? {})
    .filter((relativePath) => !activeFiles.has(relativePath))
    .sort();
  /*
   * A retired mount is one an earlier release generated and this release no
   * longer does, usually because the engine now serves it. An unchanged copy
   * would keep shadowing the engine (a more specific route wins), so sync
   * removes it; a customized one stays as the site's own override.
   */
  const retiredRecords = [];
  for (const relativePath of retired) {
    const target = path.join(projectDirectory, relativePath);
    const baselineSha256 = state.files[relativePath].sha256;
    let status = 'removed';
    if (await pathExists(target)) {
      status =
        (await fileHash(target)) === baselineSha256
          ? 'unchanged'
          : 'customized';
    }
    retiredRecords.push({ path: relativePath, status, baselineSha256 });
  }
  const counts = Object.fromEntries(
    [
      'synchronized',
      'update_available',
      'blocked',
      'customized',
      'missing',
      'new',
      'untracked',
      'unmanaged'
    ].map((status) => [
      status,
      records.filter((record) => record.status === status).length
    ])
  );
  return {
    profile: DEFAULT_PROFILE_ID,
    statePresent: Boolean(state),
    stateRelease: state?.release,
    counts,
    records,
    retired,
    retiredRecords
  };
}

async function writeState(projectDirectory, state) {
  await writeFile(
    path.join(projectDirectory, PROFILE_STATE_FILE),
    `${JSON.stringify(state, null, 2)}\n`,
    'utf8'
  );
}

export async function adoptProfile({
  projectDirectory,
  packageDirectory,
  release,
  apply = false
}) {
  const profile = await inspectProfile({
    projectDirectory,
    packageDirectory
  });
  const adopted = profile.records.filter((record) => record.localSha256);
  const protectedRecords = adopted.filter(
    (record) => record.localSha256 !== record.templateSha256
  );
  if (apply) {
    await writeState(projectDirectory, {
      formatVersion: 1,
      profile: DEFAULT_PROFILE_ID,
      release,
      files: Object.fromEntries(
        adopted.map((record) => [
          record.path,
          /*
           * A mount that already differs from this release's template must
           * begin life as customized. Treating its local hash as a trusted
           * baseline would let the first sync overwrite pre-existing site
           * behavior without review.
           */
          { sha256: record.templateSha256 }
        ])
      )
    });
  }
  return {
    applied: apply,
    adopted: adopted.length,
    protected: protectedRecords.map((record) => record.path),
    missing: profile.records.length - adopted.length
  };
}

export async function syncProfile({
  projectDirectory,
  packageDirectory,
  release,
  apply = false
}) {
  const state = await readState(projectDirectory);
  if (!state) {
    throw new Error(
      `Profile sync requires ${PROFILE_STATE_FILE}. Review the current mounts and run "carlinacms profile adopt --apply" first.`
    );
  }
  const profile = await inspectProfile({
    projectDirectory,
    packageDirectory
  });
  const safe = profile.records.filter(
    (record) =>
      record.status === 'update_available' ||
      record.status === 'new' ||
      record.status === 'synchronized'
  );
  const changed = safe.filter(
    (record) => record.status === 'update_available' || record.status === 'new'
  );
  const removed = profile.retiredRecords.filter(
    (record) => record.status === 'unchanged'
  );
  if (apply) {
    const templateRoot = path.join(packageDirectory, 'template', 'site');
    for (const record of changed) {
      const target = path.join(projectDirectory, record.path);
      await mkdir(path.dirname(target), { recursive: true });
      await copyFile(path.join(templateRoot, record.path), target);
    }
    for (const record of removed) {
      await rm(path.join(projectDirectory, record.path));
      await removeEmptyDirectories(projectDirectory, path.dirname(record.path));
    }
    const nextFiles = { ...state.files };
    for (const record of safe) {
      nextFiles[record.path] = {
        sha256: record.templateSha256
      };
    }
    for (const record of profile.retiredRecords) {
      if (record.status !== 'customized') delete nextFiles[record.path];
    }
    await writeState(projectDirectory, {
      formatVersion: 1,
      profile: DEFAULT_PROFILE_ID,
      release,
      files: nextFiles
    });
  }
  return {
    applied: apply,
    changed: changed.map((record) => record.path),
    protected: profile.records
      .filter(
        (record) =>
          record.status === 'customized' ||
          record.status === 'untracked' ||
          record.status === 'missing'
      )
      .map((record) => ({
        path: record.path,
        status: record.status
      })),
    blocked: profile.records
      .filter((record) => record.status === 'blocked')
      .map((record) => ({
        path: record.path,
        missingImports: record.missingImports
      })),
    removed: removed.map((record) => record.path),
    retired: profile.retiredRecords
      .filter((record) => record.status === 'customized')
      .map((record) => record.path)
  };
}
