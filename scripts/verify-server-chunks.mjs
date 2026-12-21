#!/usr/bin/env node
/**
 * Fail when a chunk of the adapter-node server build imports something a
 * production install cannot resolve from `build/`.
 *
 * adapter-node 6 leaves the site's `dependencies` external and bundles
 * everything else (`@sveltejs/adapter-server`, `bundleRuntime`). A bundled
 * package can still leave one of its own imports external; such an import
 * resolves in a workspace checkout, where the devDependencies and their
 * hoisted transitive packages sit beside the build, and fails in a production
 * install, where they do not.
 *
 * Every static import of every JavaScript file below `build/` is resolved from
 * that file's own directory, as Node resolves it at runtime, and every bare
 * package must also be a production dependency of the site. A package bundled
 * inside `build/` counts as shipped. Dynamic imports are outside this check;
 * they run only when their code path does.
 *
 * Usage: node scripts/verify-server-chunks.mjs [site-directory] (default: the current directory)
 */
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';

// Parsing a module without evaluating it needs the VM module API.
if (!vm.SourceTextModule) {
  const child = spawnSync(
    process.execPath,
    [
      '--experimental-vm-modules',
      '--no-warnings',
      fileURLToPath(import.meta.url),
      ...process.argv.slice(2)
    ],
    { stdio: 'inherit' }
  );
  process.exit(child.status ?? 1);
}

const siteDir = path.resolve(process.argv[2] ?? '.');
const buildDir = path.join(siteDir, 'build');
const manifestPath = path.join(siteDir, 'package.json');

if (!existsSync(buildDir)) {
  console.error(`No build directory at ${buildDir}. Run the site build first.`);
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const production = new Set([
  ...Object.keys(manifest.dependencies ?? {}),
  ...Object.keys(manifest.optionalDependencies ?? {})
]);
const builtins = new Set(builtinModules);

function packageName(specifier) {
  return specifier.startsWith('@')
    ? specifier.split('/').slice(0, 2).join('/')
    : specifier.split('/')[0];
}

function isBuiltin(specifier) {
  const bare = specifier.startsWith('node:')
    ? specifier.slice('node:'.length)
    : specifier;
  return builtins.has(bare) || builtins.has(specifier);
}

// adapter-node serves these to browsers; Node never imports them.
const servedOnly = new Set(['client', 'prerendered']);

function javascriptFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory)) {
    const entryPath = path.join(directory, entry);
    if (statSync(entryPath).isDirectory()) {
      if (directory === buildDir && servedOnly.has(entry)) continue;
      files.push(...javascriptFiles(entryPath));
    } else if (entry.endsWith('.js')) files.push(entryPath);
  }
  return files;
}

/**
 * `import.meta.resolve` applies the ESM conditions and `exports` map a chunk
 * gets at runtime, which `createRequire().resolve` does not. One probe per
 * directory keeps the resolution parent identical to the imported file's.
 */
const probes = new Map();
async function resolverFor(directory) {
  let probe = probes.get(directory);
  if (!probe) {
    const file = path.join(directory, `.carlinacms-resolve-${process.pid}.mjs`);
    writeFileSync(
      file,
      'export const resolve = (specifier) => import.meta.resolve(specifier);\n'
    );
    const module = await import(pathToFileURL(file).href);
    probe = { file, resolve: module.resolve };
    probes.set(directory, probe);
  }
  return probe.resolve;
}

const isFile = (target) => {
  try {
    return statSync(target).isFile();
  } catch {
    return false;
  }
};
// A target ships only if both its path and the file it really is lie inside
// build/: a link in either direction across the boundary is not shipped.
const realBuildDir = realpathSync(buildDir);
const within = (root, target) =>
  target === root || target.startsWith(`${root}${path.sep}`);
const insideBuild = (target) => {
  if (!within(buildDir, target)) return false;
  try {
    return within(realBuildDir, realpathSync(target));
  } catch {
    return true;
  }
};

const files = javascriptFiles(buildDir);
const problems = [];
const context = vm.createContext({});

try {
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    const relative = path.relative(buildDir, file).split(path.sep).join('/');
    let module;
    try {
      module = new vm.SourceTextModule(source, { identifier: file, context });
    } catch (error) {
      problems.push(
        `${relative}: cannot be parsed as a module (${error.message})`
      );
      continue;
    }

    const resolve = await resolverFor(path.dirname(file));
    for (const specifier of module.dependencySpecifiers) {
      // A relative or absolute import ships only if it lands on a file inside
      // build/: a path into the checkout exists here and nowhere else.
      if (
        specifier.startsWith('.') ||
        specifier.startsWith('/') ||
        specifier.startsWith('file:')
      ) {
        // Resolve as Node does: a query or fragment is not part of the file
        // name, and percent-escapes are decoded.
        const target = fileURLToPath(new URL(specifier, pathToFileURL(file)));
        if (!insideBuild(target)) {
          problems.push(
            `${relative}: "${specifier}" points outside the build directory`
          );
        } else if (!isFile(target)) {
          problems.push(
            `${relative}: "${specifier}" is missing from the build`
          );
        }
        continue;
      }
      if (isBuiltin(specifier)) continue;

      let resolved;
      try {
        resolved = new URL(resolve(specifier));
      } catch {
        problems.push(`${relative}: cannot resolve "${specifier}"`);
        continue;
      }

      if (resolved.protocol === 'file:') {
        const target = fileURLToPath(resolved);
        // import.meta.resolve answers with a URL even when the package's
        // exports point at a file that is not there.
        if (!isFile(target)) {
          problems.push(
            `${relative}: "${specifier}" resolves to a missing file`
          );
          continue;
        }
        if (insideBuild(target)) continue;
      }

      const name = packageName(specifier);
      if (!production.has(name)) {
        problems.push(
          `${relative}: "${specifier}" resolves, but ${name} is not a production dependency of ${manifest.name}`
        );
      }
    }
  }
} finally {
  for (const { file } of probes.values()) unlinkSync(file);
}

if (problems.length > 0) {
  console.error(
    `The server build under ${path.relative(process.cwd(), buildDir)} does not stand alone:`
  );
  for (const problem of problems) console.error(`  ${problem}`);
  console.error(
    'Bundle the package through carlinaCms() or declare it in the site dependencies; a production install has no devDependencies.'
  );
  process.exit(1);
}

console.log(
  `Verified ${files.length} server chunks: every static import resolves from ${manifest.name} and its production dependencies.`
);
