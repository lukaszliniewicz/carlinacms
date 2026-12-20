import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  importMoves,
  resolveExportTarget,
  unreleasedImportMoves
} from '../packages/cms-cli/src/import-rewrites.mjs';

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);

const packageDirectories = [
  'packages/cms-core',
  'packages/domain-contracts',
  'packages/cms-sveltekit',
  'packages/cms-agent',
  'packages/cms-media',
  'packages/cms-cli',
  'packages/integration-altcha',
  'packages/integration-google-calendar',
  'packages/integration-icalendar',
  'packages/integration-stripe-checkout',
  'packages/integration-turnstile',
  'packages/modules/calendar',
  'packages/modules/documentation',
  'packages/modules/news',
  'packages/modules/people',
  'packages/modules/contact',
  'packages/modules/consent',
  'packages/modules/crm',
  'packages/modules/booking',
  'packages/modules/payments'
];
const packageRepository =
  'git+https://github.com/lukaszliniewicz/carlinacms.git';
const packageHomepage = 'https://github.com/lukaszliniewicz/carlinacms';
const packageBugs = 'https://github.com/lukaszliniewicz/carlinacms/issues';

async function readJson(relativePath) {
  return JSON.parse(
    await readFile(path.join(repositoryRoot, relativePath), 'utf8')
  );
}

async function writeJson(relativePath, value) {
  await writeFile(
    path.join(repositoryRoot, relativePath),
    `${JSON.stringify(value, null, 2)}\n`,
    'utf8'
  );
}

const packages = await Promise.all(
  packageDirectories.map(async (directory) => ({
    directory,
    manifest: await readJson(`${directory}/package.json`)
  }))
);
const versions = [...new Set(packages.map(({ manifest }) => manifest.version))];
if (versions.length !== 1) {
  throw new Error(
    `The fixed CarlinaCMS release train has mismatched versions: ${versions.join(
      ', '
    )}.`
  );
}
const version = versions[0];

for (const entry of packages) {
  entry.manifest.repository = {
    ...(entry.manifest.repository ?? {}),
    type: 'git',
    url: packageRepository
  };
  entry.manifest.license = 'MIT';
  entry.manifest.homepage = packageHomepage;
  entry.manifest.bugs = packageBugs;
  // Trusted publishing adds provenance in CI; a manual first publish has none.
  entry.manifest.publishConfig = { access: 'public' };
  for (const section of [
    'dependencies',
    'devDependencies',
    'optionalDependencies'
  ]) {
    for (const dependency of Object.keys(entry.manifest[section] ?? {})) {
      if (dependency.startsWith('@carlinacms/')) {
        entry.manifest[section][dependency] = `workspace:${version}`;
      }
    }
  }
  await writeJson(`${entry.directory}/package.json`, entry.manifest);
}

for (const consumerPath of [
  'package.json',
  'apps/reference-site/package.json'
]) {
  const manifest = await readJson(consumerPath);
  for (const section of [
    'dependencies',
    'devDependencies',
    'optionalDependencies'
  ]) {
    for (const dependency of Object.keys(manifest[section] ?? {})) {
      if (dependency.startsWith('@carlinacms/')) {
        manifest[section][dependency] = `workspace:${version}`;
      }
    }
  }
  await writeJson(consumerPath, manifest);
}

const templateManifestPath = 'packages/cms-cli/template/site/package.json';
try {
  const template = await readJson(templateManifestPath);
  for (const section of ['dependencies', 'devDependencies']) {
    for (const dependency of Object.keys(template[section] ?? {})) {
      if (dependency.startsWith('@carlinacms/')) {
        template[section][dependency] = version;
      }
    }
  }
  await writeJson(templateManifestPath, template);
} catch (cause) {
  if (cause?.code !== 'ENOENT') throw cause;
}

const presetRoot = 'packages/cms-cli/template/presets';
// Only a missing presets folder means no presets; any other failure stops
// the sync rather than leaving a preset on the previous train.
async function presetSiteModules() {
  let presets;
  try {
    presets = await readdir(path.join(repositoryRoot, presetRoot));
  } catch (cause) {
    if (cause?.code === 'ENOENT') return [];
    throw cause;
  }
  return presets
    .sort()
    .map((preset) => `${presetRoot}/${preset}/src/lib/site/module.ts`);
}
const replacements = [
  {
    path: 'packages/cms-core/src/cms-registry.ts',
    pattern: /export const CMS_ENGINE_VERSION = '[^']+';/,
    replacement: `export const CMS_ENGINE_VERSION = '${version}';`
  },
  ...[
    'packages/cms-core/src/core-module.ts',
    'packages/integration-altcha/src/definition.ts',
    'packages/integration-google-calendar/src/definition.ts',
    'packages/integration-icalendar/src/definition.ts',
    'packages/integration-stripe-checkout/src/definition.ts',
    'packages/integration-turnstile/src/definition.ts',
    'packages/modules/documentation/src/definition.ts',
    'packages/modules/news/src/definition.ts',
    'packages/modules/people/src/definition.ts',
    'packages/modules/contact/src/definition.ts',
    'packages/modules/consent/src/definition.ts',
    'packages/modules/crm/src/definition.ts',
    'packages/modules/calendar/src/definition.ts',
    'packages/modules/booking/src/definition.ts',
    'packages/modules/payments/src/definition.ts',
    'src/lib/site/module.ts',
    'apps/reference-site/src/lib/site/module.ts',
    'packages/cms-cli/template/site/src/lib/site/module.ts',
    // A preset that replaces the site module carries its own engine range.
    ...(await presetSiteModules())
  ].map((sourcePath) => ({
    path: sourcePath,
    pattern: /engineVersion: ['"]\^[^'"]+['"]/,
    replacement: `engineVersion: '^${version}'`
  }))
];

// A train that removes a moved entry point must be the release from which
// `carlinacms upgrade` rewrites it, or sites would lose the import.
async function stillResolves(specifier) {
  const entry = packages.find(
    ({ manifest }) =>
      specifier === manifest.name || specifier.startsWith(`${manifest.name}/`)
  );
  // A specifier of a package outside the train has nothing to check.
  if (!entry) return true;
  const target = resolveExportTarget(
    entry.manifest.exports,
    specifier.slice(entry.manifest.name.length + 1)
  );
  if (target === null) return false;
  return readFile(path.join(repositoryRoot, entry.directory, target)).then(
    () => true,
    () => false
  );
}

const resolvable = new Map();
for (const move of importMoves) {
  resolvable.set(move.from, await stillResolves(move.from));
}
const unreleasedMoves = unreleasedImportMoves(version, (specifier) =>
  resolvable.get(specifier)
);
if (unreleasedMoves.length) {
  throw new Error(
    `Release ${version} removes ${[
      ...new Set(unreleasedMoves.map((move) => move.from))
    ].join(', ')}, but carlinacms upgrade rewrites it only from ${[
      ...new Set(unreleasedMoves.map((move) => move.since))
    ].join(', ')}. Align the move's since with this release.`
  );
}

const recipeRoot = 'packages/cms-cli/template/recipes';
for (const entry of await readdir(path.join(repositoryRoot, recipeRoot), {
  withFileTypes: true
})) {
  if (!entry.isDirectory()) continue;
  const manifestPath = `${recipeRoot}/${entry.name}/recipe.json`;
  const recipe = await readJson(manifestPath);
  let changed = recipe.platformVersion !== version;
  recipe.platformVersion = version;
  // A recipe's own dependencies and those it adds when another recipe is
  // also selected (`with`) all follow the train.
  for (const fragment of [recipe, ...Object.values(recipe.with ?? {})]) {
    for (const dependency of Object.keys(fragment.dependencies ?? {})) {
      if (dependency.startsWith('@carlinacms/')) {
        changed ||= fragment.dependencies[dependency] !== version;
        fragment.dependencies[dependency] = version;
      }
    }
  }
  if (changed) await writeJson(manifestPath, recipe);
}

for (const replacement of replacements) {
  const target = path.join(repositoryRoot, replacement.path);
  let source;
  try {
    source = await readFile(target, 'utf8');
  } catch (cause) {
    if (cause?.code === 'ENOENT') continue;
    throw cause;
  }
  const updated = source.replace(replacement.pattern, replacement.replacement);
  if (updated === source && !source.includes(replacement.replacement)) {
    throw new Error(
      `Unable to update release metadata in ${replacement.path}.`
    );
  }
  if (updated !== source) {
    await writeFile(target, updated, 'utf8');
  }
}

console.log(`Synchronized CarlinaCMS release ${version}.`);
