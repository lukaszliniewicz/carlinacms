import {
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { collectSourceFiles } from './import-rewrites.mjs';

/*
 * One recipe per module. A recipe is data: the dependency, the registry entry,
 * the admin screens, the schema export, the contribution and the migration
 * adoption a module needs in a site, plus the few files that are not a list
 * entry. The four composition files the site lists modules in
 * (`selected-*.ts`) are rendered from the selected set, so a site built by
 * `create --with` and one that `add` extended end up with the same files
 * whatever the order of the additions. The command prepares files and
 * never touches a database.
 */

const RECIPE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PACKAGE_NAME = /^@carlinacms\/[a-z0-9][a-z0-9-]*$/;
const EXACT_VERSION =
  /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const ENVIRONMENT_NAME = /^[A-Z][A-Z0-9_]*$/;
const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const MODULE_PATH =
  /^(?:@carlinacms\/[a-z0-9-]+(?:\/[A-Za-z0-9._-]+)*|\.\.?\/[A-Za-z0-9._/-]+)$/;
const MAX_FILES = 160;
const RECIPE_RECORD_KEY = 'recipes';
const LEGACY_RECORD_KEY = 'features';

export const SEAM_FILES = Object.freeze({
  modules: ['src', 'lib', 'site', 'selected-modules.ts'].join('/'),
  adminScreens: ['src', 'lib', 'site', 'selected-admin-screens.ts'].join('/'),
  contributions: [
    'src',
    'lib',
    'site',
    'server',
    'selected-contributions.ts'
  ].join('/'),
  schema: ['src', 'lib', 'site', 'server', 'selected-schema.ts'].join('/')
});

function fail(message) {
  throw new Error(`Invalid CarlinaCMS recipe: ${message}`);
}

function isPlainObject(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function hasOnlyKeys(value, keys, label) {
  for (const key of Object.keys(value)) {
    if (!keys.has(key)) fail(`${label} contains unsupported key "${key}".`);
  }
}

function sortedObject(value) {
  return Object.fromEntries(
    Object.entries(value).sort(([left], [right]) => left.localeCompare(right))
  );
}

function safeRelativePath(value, label) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 240 ||
    value.trim() !== value ||
    path.posix.isAbsolute(value) ||
    value.includes('\\') ||
    value.includes('\0') ||
    path.posix.normalize(value) !== value ||
    value
      .split('/')
      .some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    fail(`${label} is not a safe forward-relative path.`);
  }
  return value;
}

async function readJson(target, label) {
  let parsed;
  try {
    parsed = JSON.parse(await readFile(target, 'utf8'));
  } catch {
    fail(`${label} must be valid JSON.`);
  }
  if (!isPlainObject(parsed)) fail(`${label} must be an object.`);
  return parsed;
}

async function metadata(target) {
  try {
    return await lstat(target);
  } catch {
    return undefined;
  }
}

async function requireRegularFile(target, label) {
  const info = await metadata(target);
  if (!info || !info.isFile() || info.isSymbolicLink()) {
    fail(`${label} must be a regular file.`);
  }
  return info;
}

// ---------------------------------------------------------------------------
// Catalogue
// ---------------------------------------------------------------------------

const FRAGMENT_KEYS = new Set([
  'dependencies',
  'schemaOwners',
  'env',
  'scripts',
  'registry',
  'adminScreens',
  'schemaExports',
  'contributions',
  'contributionPatches',
  'files',
  'retiredFiles'
]);

function validateStringMap(value, label, check) {
  if (value === undefined) return {};
  if (!isPlainObject(value)) fail(`${label} must be an object.`);
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry !== 'string' || !check(key, entry)) {
      fail(`${label} contains an invalid entry "${key}".`);
    }
  }
  return sortedObject(value);
}

function validateImportSource(value, label) {
  if (typeof value !== 'string' || !MODULE_PATH.test(value)) {
    fail(`${label} is not a package or relative import path.`);
  }
  return value;
}

function validateOptions(value, label) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 16) {
    fail(`${label} must be a short array.`);
  }
  return value.map((option, index) => {
    if (
      !isPlainObject(option) ||
      typeof option.name !== 'string' ||
      !IDENTIFIER.test(option.name) ||
      typeof option.code !== 'string' ||
      option.code.trim() !== option.code ||
      option.code.length === 0 ||
      option.code.includes('\n')
    ) {
      fail(`${label}[${index}] must name an option and give its code.`);
    }
    hasOnlyKeys(option, new Set(['name', 'code']), `${label}[${index}]`);
    return { name: option.name, code: option.code };
  });
}

function validateFragment(value, label, platformVersion) {
  if (!isPlainObject(value)) fail(`${label} must be an object.`);
  const dependencies = validateStringMap(
    value.dependencies,
    `${label} dependencies`,
    (name, version) => PACKAGE_NAME.test(name) && version === platformVersion
  );
  const env = validateStringMap(
    value.env,
    `${label} env`,
    (name, entry) =>
      ENVIRONMENT_NAME.test(name) &&
      !/[\r\n\0]/.test(entry) &&
      entry.length <= 4096
  );
  const scripts = validateStringMap(
    value.scripts,
    `${label} scripts`,
    (name, command) =>
      /^[a-z0-9:-]+$/.test(name) &&
      command.length > 0 &&
      command.length <= 512 &&
      !/[\r\n\0]/.test(command)
  );
  const schemaOwners = {};
  if (value.schemaOwners !== undefined) {
    if (!isPlainObject(value.schemaOwners)) {
      fail(`${label} schemaOwners must be an object.`);
    }
    for (const [owner, entry] of Object.entries(value.schemaOwners)) {
      if (!PACKAGE_NAME.test(owner) || !isPlainObject(entry)) {
        fail(`${label} schemaOwners contains invalid metadata.`);
      }
      hasOnlyKeys(
        entry,
        new Set([
          'schemaVersion',
          'mode',
          'sourceJournal',
          'adoptedMigrations'
        ]),
        `${label} schema owner "${owner}"`
      );
      if (
        !Number.isSafeInteger(entry.schemaVersion) ||
        entry.schemaVersion < 1 ||
        entry.mode !== 'site-history' ||
        entry.sourceJournal !== 'drizzle/meta/_journal.json' ||
        !Array.isArray(entry.adoptedMigrations) ||
        entry.adoptedMigrations.length === 0 ||
        [...entry.adoptedMigrations]
          .sort()
          .some((id, index) => id !== entry.adoptedMigrations[index]) ||
        new Set(entry.adoptedMigrations).size !==
          entry.adoptedMigrations.length ||
        entry.adoptedMigrations.some(
          (id) => typeof id !== 'string' || !id.startsWith(`${owner}:`)
        )
      ) {
        fail(`${label} schema owner "${owner}" has invalid adoption metadata.`);
      }
      if (dependencies[owner] !== platformVersion) {
        fail(`${label} schema owner "${owner}" needs the same dependency.`);
      }
      schemaOwners[owner] = entry;
    }
  }
  const registry = (value.registry ?? []).map((entry, index) => {
    if (
      !isPlainObject(entry) ||
      !IDENTIFIER.test(entry.name) ||
      !Number.isSafeInteger(entry.order)
    ) {
      fail(`${label} registry[${index}] is invalid.`);
    }
    hasOnlyKeys(entry, new Set(['name', 'from', 'order']), `${label} registry`);
    return {
      name: entry.name,
      from: validateImportSource(
        entry.from,
        `${label} registry[${index}].from`
      ),
      order: entry.order
    };
  });
  const adminScreens = (value.adminScreens ?? []).map((entry, index) => {
    if (!isPlainObject(entry) || !IDENTIFIER.test(entry.name)) {
      fail(`${label} adminScreens[${index}] is invalid.`);
    }
    hasOnlyKeys(entry, new Set(['name', 'from']), `${label} adminScreens`);
    return {
      name: entry.name,
      from: validateImportSource(
        entry.from,
        `${label} adminScreens[${index}].from`
      )
    };
  });
  const schemaExports = (value.schemaExports ?? []).map((entry, index) =>
    validateImportSource(entry, `${label} schemaExports[${index}]`)
  );
  const contributions = (value.contributions ?? []).map((entry, index) => {
    if (
      !isPlainObject(entry) ||
      !RECIPE_ID.test(entry.id ?? '') ||
      !IDENTIFIER.test(entry.factory ?? '') ||
      !Number.isSafeInteger(entry.slot)
    ) {
      fail(`${label} contributions[${index}] is invalid.`);
    }
    hasOnlyKeys(
      entry,
      new Set([
        'id',
        'from',
        'factory',
        'slot',
        'options',
        'imports',
        'exportAs',
        'comment'
      ]),
      `${label} contributions[${index}]`
    );
    if (entry.exportAs !== undefined && !IDENTIFIER.test(entry.exportAs)) {
      fail(`${label} contributions[${index}].exportAs is invalid.`);
    }
    return {
      id: entry.id,
      from: validateImportSource(
        entry.from,
        `${label} contributions[${index}]`
      ),
      factory: entry.factory,
      slot: entry.slot,
      options: validateOptions(entry.options, `${label} contribution options`),
      imports: (entry.imports ?? []).map((item) => ({
        from: validateImportSource(item.from, `${label} contribution import`),
        names: item.names.map((name) => {
          if (!IDENTIFIER.test(name)) fail(`${label} import name is invalid.`);
          return name;
        })
      })),
      ...(entry.exportAs ? { exportAs: entry.exportAs } : {}),
      ...(entry.comment ? { comment: String(entry.comment) } : {})
    };
  });
  const contributionPatches = (value.contributionPatches ?? []).map(
    (entry, index) => {
      if (!isPlainObject(entry) || !RECIPE_ID.test(entry.id ?? '')) {
        fail(`${label} contributionPatches[${index}] is invalid.`);
      }
      hasOnlyKeys(
        entry,
        new Set(['id', 'options', 'exportAs', 'comment']),
        `${label} contributionPatches[${index}]`
      );
      return {
        id: entry.id,
        options: validateOptions(entry.options, `${label} patch options`),
        ...(entry.exportAs ? { exportAs: entry.exportAs } : {}),
        ...(entry.comment ? { comment: String(entry.comment) } : {})
      };
    }
  );
  const files = (value.files ?? []).map((entry, index) => {
    if (!isPlainObject(entry)) fail(`${label} files[${index}] is invalid.`);
    hasOnlyKeys(entry, new Set(['target', 'replaces']), `${label} files`);
    return {
      target: safeRelativePath(entry.target, `${label} files[${index}].target`),
      replaces: entry.replaces === true
    };
  });
  if (files.length > MAX_FILES) fail(`${label} has too many files.`);
  const retiredFiles = (value.retiredFiles ?? []).map((entry, index) =>
    safeRelativePath(entry, `${label} retiredFiles[${index}]`)
  );
  if (new Set(retiredFiles).size !== retiredFiles.length) {
    fail(`${label} names a retired file twice.`);
  }
  return {
    dependencies,
    schemaOwners,
    env,
    scripts,
    registry,
    adminScreens,
    schemaExports,
    contributions,
    contributionPatches,
    files,
    retiredFiles
  };
}

function recipeRoot(packageDirectory) {
  return path.join(packageDirectory, 'template', 'recipes');
}

/** Read and validate every packaged recipe, profile and preset. */
export async function loadRecipeCatalogue(packageDirectory, platformVersion) {
  if (!EXACT_VERSION.test(platformVersion)) {
    fail('platformVersion must be an exact semantic version.');
  }
  const root = recipeRoot(packageDirectory);
  const catalogueFile = await readJson(
    path.join(root, 'catalogue.json'),
    'catalogue.json'
  );
  hasOnlyKeys(
    catalogueFile,
    new Set(['formatVersion', 'profiles', 'presets']),
    'catalogue'
  );
  const recipes = new Map();
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const id = entry.name;
    if (!RECIPE_ID.test(id)) fail(`directory "${id}" is not a recipe id.`);
    const manifest = await readJson(
      path.join(root, id, 'recipe.json'),
      `recipe "${id}"`
    );
    hasOnlyKeys(
      manifest,
      new Set([
        'formatVersion',
        'id',
        'platformVersion',
        'summary',
        'rank',
        'requires',
        'with',
        ...FRAGMENT_KEYS
      ]),
      `recipe "${id}"`
    );
    if (
      manifest.formatVersion !== 1 ||
      manifest.id !== id ||
      manifest.platformVersion !== platformVersion ||
      typeof manifest.summary !== 'string' ||
      !Number.isSafeInteger(manifest.rank)
    ) {
      fail(`recipe "${id}" format, id, rank or platform version is wrong.`);
    }
    const requires = manifest.requires ?? [];
    if (
      !Array.isArray(requires) ||
      requires.some((item) => typeof item !== 'string' || item === id)
    ) {
      fail(`recipe "${id}" requires is invalid.`);
    }
    const base = validateFragment(manifest, `recipe "${id}"`, platformVersion);
    const withFragments = {};
    for (const [other, fragment] of Object.entries(manifest.with ?? {})) {
      if (!RECIPE_ID.test(other)) fail(`recipe "${id}" with "${other}".`);
      hasOnlyKeys(fragment, FRAGMENT_KEYS, `recipe "${id}" with "${other}"`);
      withFragments[other] = validateFragment(
        fragment,
        `recipe "${id}" with "${other}"`,
        platformVersion
      );
    }
    recipes.set(id, {
      id,
      summary: manifest.summary,
      rank: manifest.rank,
      requires,
      base,
      with: withFragments,
      directory: path.join(root, id)
    });
  }
  for (const recipe of recipes.values()) {
    for (const required of recipe.requires) {
      const other = recipes.get(required);
      if (!other) fail(`recipe "${recipe.id}" requires unknown "${required}".`);
      if (other.rank >= recipe.rank) {
        fail(`recipe "${recipe.id}" must rank after "${required}".`);
      }
    }
    for (const other of Object.keys(recipe.with)) {
      if (!recipes.has(other)) {
        fail(
          `recipe "${recipe.id}" has a "with" entry for unknown "${other}".`
        );
      }
    }
  }
  const profiles = new Map();
  for (const [name, ids] of Object.entries(catalogueFile.profiles ?? {})) {
    if (
      !RECIPE_ID.test(name) ||
      !Array.isArray(ids) ||
      ids.some((id) => !recipes.has(id))
    ) {
      fail(`profile "${name}" names an unknown recipe.`);
    }
    profiles.set(name, ids);
  }
  const presets = new Map();
  for (const [name, preset] of Object.entries(catalogueFile.presets ?? {})) {
    if (
      !RECIPE_ID.test(name) ||
      !isPlainObject(preset) ||
      !Array.isArray(preset.recipes) ||
      preset.recipes.some((id) => !recipes.has(id)) ||
      typeof preset.summary !== 'string' ||
      (preset.workers !== undefined &&
        !['inline', 'separate'].includes(preset.workers))
    ) {
      fail(`preset "${name}" is invalid.`);
    }
    hasOnlyKeys(
      preset,
      new Set(['summary', 'recipes', 'workers', 'overlay']),
      `preset "${name}"`
    );
    if (preset.overlay !== undefined) {
      if (
        typeof preset.overlay !== 'string' ||
        !RECIPE_ID.test(preset.overlay)
      ) {
        fail(`preset "${name}" overlay is not a preset directory name.`);
      }
      const overlay = await metadata(
        path.join(packageDirectory, 'template', 'presets', preset.overlay)
      );
      if (!overlay?.isDirectory()) {
        fail(`preset "${name}" overlay "${preset.overlay}" is missing.`);
      }
    }
    presets.set(name, preset);
  }
  return { recipes, profiles, presets, platformVersion };
}

/** The recipes a `--with` or `--preset` name selects, before requirements. */
export function recipesForName(catalogue, name) {
  if (catalogue.profiles.has(name)) return catalogue.profiles.get(name);
  if (catalogue.recipes.has(name)) return [name];
  throw new Error(
    `Unknown recipe or creation profile "${name}". Recipes: ${[
      ...catalogue.recipes.keys()
    ].join(', ')}. Profiles: ${[...catalogue.profiles.keys()].join(', ')}.`
  );
}

/** Close a selection over `requires` and order it by rank. */
export function resolveRecipeSet(catalogue, ids) {
  const resolved = new Set();
  const visit = (id) => {
    const recipe = catalogue.recipes.get(id);
    if (!recipe) throw new Error(`Unknown recipe "${id}".`);
    if (resolved.has(id)) return;
    resolved.add(id);
    for (const required of recipe.requires) visit(required);
  };
  for (const id of ids) visit(id);
  return [...resolved].sort(
    (left, right) =>
      catalogue.recipes.get(left).rank - catalogue.recipes.get(right).rank
  );
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function mergeInto(target, additions, label) {
  for (const [key, value] of Object.entries(additions)) {
    if (Object.hasOwn(target, key) && target[key] !== value) {
      fail(`${label} defines "${key}" twice with different values.`);
    }
    target[key] = value;
  }
}

function importLines(entries) {
  const byModule = new Map();
  for (const { from, name } of entries) {
    byModule.set(from, [...(byModule.get(from) ?? []), name]);
  }
  return [...byModule.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([from, names]) => {
      const unique = [...new Set(names)].sort();
      const line = `import { ${unique.join(', ')} } from '${from}';`;
      return line.length <= 80 || unique.length === 1
        ? line
        : `import {\n${unique.map((name) => `  ${name}`).join(',\n')}\n} from '${from}';`;
    });
}

function renderModules(registry) {
  const entries = [...registry].sort(
    (left, right) =>
      left.order - right.order || left.name.localeCompare(right.name)
  );
  return [
    "import type { CmsModule } from '@carlinacms/core/cms-registry';",
    ...importLines(entries),
    '',
    '/**',
    ' * Written by `carlinacms create` and `carlinacms add` from the recipes in',
    ' * package.json (carlinacms.recipes). This list reaches the browser.',
    ' */',
    'export const selectedCmsModules = [',
    entries.map((entry) => `  ${entry.name}`).join(',\n'),
    '] as const satisfies readonly CmsModule[];',
    ''
  ].join('\n');
}

function renderAdminScreens(adminScreens) {
  const entries = [...adminScreens].sort((left, right) =>
    left.name.localeCompare(right.name)
  );
  return [
    "import type { AdminScreenComponents } from '@carlinacms/sveltekit/admin/screens';",
    ...importLines(entries),
    '',
    '/**',
    ' * The components of the screens the selected contributions mount. This file',
    ' * reaches the browser: each component loads only when its screen opens.',
    ' */',
    'export const selectedAdminScreenComponents: AdminScreenComponents = {',
    entries.map((entry) => `  ...${entry.name}`).join(',\n'),
    '};',
    ''
  ].join('\n');
}

function renderSchema(schemaExports) {
  return [
    '/**',
    ' * Installation-owned schema composition, written by `carlinacms create` and',
    ' * `carlinacms add`. Only selected modules enter the migration history.',
    ' */',
    ...[...new Set(schemaExports)]
      .sort()
      .map((from) => `export * from '${from}';`),
    ''
  ].join('\n');
}

function renderOptions(options, indent) {
  return `{\n${options
    .map((option) => `${indent}  ${option.name}: ${option.code}`)
    .join(',\n')}\n${indent}}`;
}

function renderContributions(contributions) {
  const ordered = [...contributions].sort(
    (left, right) => left.slot - right.slot || left.id.localeCompare(right.id)
  );
  const factories = ordered.map((entry) => ({
    from: entry.from,
    name: entry.factory
  }));
  const lines = [
    "import type { SiteContribution } from '@carlinacms/sveltekit/server/composition';",
    ...importLines([
      ...factories,
      ...ordered.flatMap((entry) =>
        entry.imports.flatMap((item) =>
          item.names.map((name) => ({ from: item.from, name }))
        )
      )
    ]).filter((line) => line.length > 0),
    ''
  ];
  const listed = [];
  for (const entry of ordered) {
    const call = `${entry.factory}(${
      entry.options.length > 0 ? renderOptions(entry.options, '') : ''
    })`;
    if (entry.exportAs || entry.options.length > 0) {
      const name = entry.exportAs ?? entry.id.replaceAll('-', '_');
      if (entry.comment) lines.push(`/** ${entry.comment} */`);
      lines.push(
        `${entry.exportAs ? 'export ' : ''}const ${name} = ${call};`,
        ''
      );
      listed.push(name);
    } else {
      listed.push(call);
    }
  }
  lines.push(
    '/**',
    ' * Written by `carlinacms create` and `carlinacms add` from the recipes in',
    ' * package.json (carlinacms.recipes). Data subject retention participants run',
    ' * in list order and CRM finalizes the identity family, so it comes last.',
    ' */',
    'export const selectedContributions = [',
    listed.map((item) => `  ${item.replaceAll('\n', '\n  ')}`).join(',\n'),
    '] as const satisfies readonly SiteContribution<unknown, unknown>[];',
    ''
  );
  return lines.join('\n');
}

/**
 * Everything a recipe set adds to a site: merged manifests, the rendered
 * composition files and the copied files, as bytes.
 */
export async function renderRecipeSet(catalogue, selection) {
  const ids = resolveRecipeSet(catalogue, selection);
  const present = new Set(ids);
  const fragments = [];
  for (const id of ids) {
    const recipe = catalogue.recipes.get(id);
    fragments.push({
      recipe,
      fragment: recipe.base,
      label: id,
      subpath: 'files'
    });
    for (const other of [...Object.keys(recipe.with)].sort(
      (left, right) =>
        catalogue.recipes.get(left).rank - catalogue.recipes.get(right).rank
    )) {
      if (!present.has(other)) continue;
      fragments.push({
        recipe,
        fragment: recipe.with[other],
        label: `${id} with ${other}`,
        subpath: path.join('with', other, 'files')
      });
    }
  }

  const dependencies = {};
  const owners = {};
  const env = {};
  const scripts = {};
  const registry = new Map();
  const adminScreens = new Map();
  const schemaExports = [];
  const contributions = new Map();
  const patches = [];
  const files = new Map();
  const fileOwners = new Map();
  const retiredFiles = new Map();
  for (const { recipe, fragment, label, subpath } of fragments) {
    mergeInto(dependencies, fragment.dependencies, `${label} dependencies`);
    for (const [owner, entry] of Object.entries(fragment.schemaOwners)) {
      if (
        owners[owner] &&
        JSON.stringify(owners[owner]) !== JSON.stringify(entry)
      ) {
        fail(`${label} schema owner "${owner}" conflicts.`);
      }
      owners[owner] = entry;
    }
    mergeInto(env, fragment.env, `${label} env`);
    mergeInto(scripts, fragment.scripts, `${label} scripts`);
    for (const entry of fragment.registry) {
      registry.set(entry.name, entry);
    }
    for (const entry of fragment.adminScreens) {
      adminScreens.set(entry.name, entry);
    }
    schemaExports.push(...fragment.schemaExports);
    for (const entry of fragment.contributions) {
      const existing = contributions.get(entry.id);
      if (existing && JSON.stringify(existing) !== JSON.stringify(entry)) {
        fail(`${label} contribution "${entry.id}" conflicts.`);
      }
      contributions.set(entry.id, structuredClone(entry));
    }
    patches.push(...fragment.contributionPatches);
    for (const file of fragment.files) {
      if (files.has(file.target) && !file.replaces) {
        fail(`${label} writes "${file.target}" without declaring replaces.`);
      }
      files.set(file.target, {
        sourcePath: path.join(
          recipe.directory,
          subpath,
          ...file.target.split('/')
        )
      });
      fileOwners.set(file.target, [
        ...new Set([...(fileOwners.get(file.target) ?? []), recipe.id])
      ]);
    }
    for (const target of fragment.retiredFiles) {
      retiredFiles.set(target, [
        ...new Set([...(retiredFiles.get(target) ?? []), recipe.id])
      ]);
    }
  }
  for (const patch of patches) {
    const contribution = contributions.get(patch.id);
    if (!contribution)
      fail(`a patch names unknown contribution "${patch.id}".`);
    for (const option of patch.options) {
      const index = contribution.options.findIndex(
        (entry) => entry.name === option.name
      );
      if (index === -1) contribution.options.push(option);
      else contribution.options[index] = option;
    }
    if (patch.exportAs) contribution.exportAs = patch.exportAs;
    if (patch.comment) contribution.comment = patch.comment;
  }

  const rendered = new Map();
  if (ids.length > 0) {
    rendered.set(SEAM_FILES.modules, renderModules([...registry.values()]));
    rendered.set(
      SEAM_FILES.adminScreens,
      renderAdminScreens([...adminScreens.values()])
    );
    rendered.set(SEAM_FILES.schema, renderSchema(schemaExports));
    rendered.set(
      SEAM_FILES.contributions,
      renderContributions([...contributions.values()])
    );
  }
  const output = new Map();
  for (const [target, payload] of rendered) {
    output.set(target, Buffer.from(payload, 'utf8'));
  }
  for (const [target, { sourcePath }] of files) {
    if (output.has(target)) fail(`"${target}" is a rendered composition file.`);
    await requireRegularFile(sourcePath, `recipe file "${target}"`);
    output.set(target, await readFile(sourcePath));
  }
  return {
    ids,
    dependencies: sortedObject(dependencies),
    owners: sortedObject(owners),
    env: sortedObject(env),
    scripts: sortedObject(scripts),
    files: output,
    fileOwners,
    retiredFiles
  };
}

// ---------------------------------------------------------------------------
// Applying
// ---------------------------------------------------------------------------

function parseEnvironment(source, label) {
  const entries = new Map();
  for (const line of source.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const separator = line.indexOf('=');
    if (separator <= 0) fail(`${label} contains an invalid entry.`);
    const name = line.slice(0, separator);
    if (!ENVIRONMENT_NAME.test(name) || entries.has(name)) {
      fail(`${label} contains an invalid entry.`);
    }
    entries.set(name, line.slice(separator + 1));
  }
  return entries;
}

function legacyOrRecorded(packageManifest, catalogue) {
  const carlinacms = packageManifest.carlinacms ?? {};
  const recorded = carlinacms[RECIPE_RECORD_KEY];
  if (recorded !== undefined) {
    if (
      !Array.isArray(recorded) ||
      recorded.some((id) => !catalogue.recipes.has(id))
    ) {
      fail('package.json carlinacms.recipes must list known recipe ids.');
    }
    return { ids: recorded, legacy: false };
  }
  const legacy = carlinacms[LEGACY_RECORD_KEY];
  if (legacy !== undefined) {
    if (
      !Array.isArray(legacy) ||
      legacy.some((name) => !catalogue.profiles.has(name))
    ) {
      fail(
        'package.json carlinacms.features names an unknown creation profile.'
      );
    }
    // A legacy profile id names a cumulative creation profile, so what it
    // recorded is that profile's recipes closed over their requirements,
    // not only the last recipe in the list.
    return {
      ids: resolveRecipeSet(
        catalogue,
        legacy.flatMap((name) => catalogue.profiles.get(name))
      ),
      legacy: true
    };
  }
  return { ids: [], legacy: false };
}

async function templateDefault(packageDirectory, target) {
  try {
    return await readFile(
      path.join(packageDirectory, 'template', 'site', ...target.split('/'))
    );
  } catch {
    return undefined;
  }
}

async function ensureTargetPathIsSafe(targetDirectory, relativePath) {
  const target = path.join(targetDirectory, ...relativePath.split('/'));
  let current = targetDirectory;
  for (const segment of relativePath.split('/')) {
    current = path.join(current, segment);
    if ((await metadata(current))?.isSymbolicLink()) {
      fail(`target path "${relativePath}" traverses a symbolic link.`);
    }
  }
  return target;
}

async function replaceFileAtomically(source, target) {
  await mkdir(path.dirname(target), { recursive: true });
  const directory = await mkdtemp(
    path.join(path.dirname(target), '.carlinacms-recipe-write-')
  );
  try {
    await copyFile(source, path.join(directory, 'payload'));
    await rename(path.join(directory, 'payload'), target);
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(
      () => undefined
    );
  }
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The files and dependencies the last apply wrote, when the site recorded it. */
function recordedRecipeOutput(packageManifest) {
  const recorded = packageManifest.carlinacms?.recipeOutput;
  const strings = (value) =>
    Array.isArray(value)
      ? value.filter((item) => typeof item === 'string').sort()
      : [];
  return {
    files: strings(recorded?.files),
    dependencies: strings(recorded?.dependencies)
  };
}

/**
 * Declared CarlinaCMS packages that no site source imports, so a refresh can
 * name the ones it no longer needs without deleting them.
 */
async function unusedCarlinaDependencies(
  targetDirectory,
  dependencies,
  pending = []
) {
  const candidates = Object.keys(dependencies).filter((name) =>
    name.startsWith('@carlinacms/')
  );
  if (candidates.length === 0) return [];
  const replaced = new Set(pending.map((write) => write.path));
  const files = (await collectSourceFiles(targetDirectory)).filter(
    (file) =>
      !replaced.has(
        path.relative(targetDirectory, file).split(path.sep).join('/')
      )
  );
  // A few reads at a time, so a large site does not run out of descriptors.
  const sources = [];
  for (let index = 0; index < files.length; index += 32) {
    sources.push(
      ...(await Promise.all(
        files.slice(index, index + 32).map((file) => readFile(file, 'utf8'))
      ))
    );
  }
  sources.push(...pending.map((write) => write.payload.toString('utf8')));
  return candidates
    .filter((name) => {
      const pattern = new RegExp(
        `(['"\`])${escapeRegExp(name)}(?:/[^'"\`\\s]*)?\\1`
      );
      return !sources.some((source) => pattern.test(source));
    })
    .sort();
}

async function applyWrites(targetDirectory, writes) {
  const staging = await mkdtemp(
    path.join(tmpdir(), 'carlinacms-recipe-stage-')
  );
  const backup = await mkdtemp(
    path.join(tmpdir(), 'carlinacms-recipe-backup-')
  );
  const applied = [];
  try {
    for (const entry of writes) {
      const staged = path.join(staging, ...entry.path.split('/'));
      await mkdir(path.dirname(staged), { recursive: true });
      await writeFile(staged, entry.payload);
    }
    for (const entry of writes) {
      const target = await ensureTargetPathIsSafe(targetDirectory, entry.path);
      const existing = await metadata(target);
      if (existing && (!existing.isFile() || existing.isSymbolicLink())) {
        fail(`target path "${entry.path}" is not a regular file.`);
      }
      const staged = path.join(staging, ...entry.path.split('/'));
      if (existing) {
        const backupPath = path.join(backup, ...entry.path.split('/'));
        await mkdir(path.dirname(backupPath), { recursive: true });
        await copyFile(target, backupPath);
        await replaceFileAtomically(staged, target);
        applied.push({ target, backupPath });
      } else {
        await replaceFileAtomically(staged, target);
        applied.push({ target });
      }
    }
  } catch (cause) {
    for (const entry of applied.reverse()) {
      try {
        if (entry.backupPath) {
          await replaceFileAtomically(entry.backupPath, entry.target);
        } else {
          await rm(entry.target, { force: true });
        }
      } catch {
        throw new AggregateError(
          [cause],
          `Applying recipes failed and recovery was incomplete. Backup kept at ${backup}.`
        );
      }
    }
    throw new Error(
      `Applying recipes failed (${cause?.code ?? 'error'}); the site was restored.`,
      { cause }
    );
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined);
    await rm(backup, { recursive: true, force: true }).catch(() => undefined);
  }
}

/**
 * Add recipes to a site, or to a freshly copied starter. Only files that are
 * still the generated output of the recipes already recorded are replaced;
 * a hand-edited one stops the command unless `force` says to overwrite it.
 */
export async function applyRecipes({
  targetDirectory,
  packageDirectory,
  platformVersion,
  add,
  force = false,
  dryRun = false,
  beforeWrite = undefined
}) {
  const catalogue = await loadRecipeCatalogue(
    packageDirectory,
    platformVersion
  );
  const packagePath = path.join(targetDirectory, 'package.json');
  const adoptionPath = path.join(targetDirectory, 'carlinacms.schema.json');
  await requireRegularFile(packagePath, 'target package.json');
  await requireRegularFile(adoptionPath, 'target carlinacms.schema.json');
  const packageManifest = await readJson(packagePath, 'target package.json');
  const adoptionManifest = await readJson(
    adoptionPath,
    'target carlinacms.schema.json'
  );
  if (
    !isPlainObject(packageManifest.carlinacms) ||
    !isPlainObject(packageManifest.carlinacms.schema) ||
    !isPlainObject(packageManifest.carlinacms.schema.owners) ||
    adoptionManifest.formatVersion !== 1 ||
    !isPlainObject(adoptionManifest.owners)
  ) {
    fail(
      'the target is not a CarlinaCMS site (package.json or schema manifest).'
    );
  }
  const train = packageManifest.dependencies?.['@carlinacms/sveltekit'];
  if (EXACT_VERSION.test(train ?? '') && train !== platformVersion) {
    throw new Error(
      `This site is on CarlinaCMS ${train}, but this CLI is ${platformVersion}. Run the add command from the site's own @carlinacms/cli (pnpm carlinacms add), which is on its train.`
    );
  }

  const installed = legacyOrRecorded(packageManifest, catalogue);
  const before = resolveRecipeSet(catalogue, installed.ids);
  const after = resolveRecipeSet(catalogue, [...before, ...add]);
  const added = after.filter((id) => !before.includes(id));
  const requested = new Set(add);
  const implied = added.filter((id) => !requested.has(id));

  const previous = await renderRecipeSet(catalogue, before);
  const next = await renderRecipeSet(catalogue, after);

  const writes = [];
  const conflicts = [];
  const overwritten = [];
  for (const [relative, payload] of next.files) {
    const target = await ensureTargetPathIsSafe(targetDirectory, relative);
    const existing = await metadata(target);
    if (existing && (!existing.isFile() || existing.isSymbolicLink())) {
      fail(`target path "${relative}" is not a regular file.`);
    }
    const current = existing ? await readFile(target) : undefined;
    if (current && current.equals(payload)) continue;
    const baseline =
      previous.files.get(relative) ??
      (await templateDefault(packageDirectory, relative));
    if (current && !(baseline && current.equals(baseline))) {
      if (!force) {
        conflicts.push(relative);
        continue;
      }
      overwritten.push(relative);
    }
    writes.push({
      path: relative,
      payload,
      action: current ? 'update' : 'create'
    });
  }
  if (conflicts.length > 0) {
    throw new Error(
      `These files differ from what the recorded recipes generated, so they were not replaced: ${conflicts.join(', ')}. Merge the new entries by hand from a fresh \`carlinacms create\`, or pass --force to overwrite them (commit first).`
    );
  }

  const overwrittenByRecipe = {};
  for (const relative of overwritten) {
    const owners = Object.values(SEAM_FILES).includes(relative)
      ? ['composition']
      : (next.fileOwners.get(relative) ?? ['starter']);
    const label = [...new Set(owners)].sort().join(', ');
    overwrittenByRecipe[label] = [
      ...(overwrittenByRecipe[label] ?? []),
      relative
    ];
  }
  for (const paths of Object.values(overwrittenByRecipe)) paths.sort();
  const recorded = recordedRecipeOutput(packageManifest);
  const retired = new Set(
    recorded.files.filter((relative) => !next.files.has(relative))
  );
  // A recipe names files earlier releases wrote and it no longer does. They
  // are reported only while they exist; nothing is deleted.
  for (const relative of next.retiredFiles.keys()) {
    if (next.files.has(relative)) continue;
    if (await metadata(path.join(targetDirectory, ...relative.split('/')))) {
      retired.add(relative);
    }
  }
  const retiredFiles = [...retired].sort();
  const retiredDependencies = recorded.dependencies.filter(
    (name) => next.dependencies[name] === undefined
  );

  const dependencies = { ...(packageManifest.dependencies ?? {}) };
  const devDependencies = { ...(packageManifest.devDependencies ?? {}) };
  const addedDependencies = [];
  for (const [name, version] of Object.entries(next.dependencies)) {
    if (devDependencies[name] !== undefined) {
      fail(`${name} is in devDependencies; move it to dependencies first.`);
    }
    if (dependencies[name] !== undefined && dependencies[name] !== version) {
      fail(
        `package.json pins ${name} at ${dependencies[name]}, not ${version}.`
      );
    }
    if (dependencies[name] === undefined) addedDependencies.push(name);
    dependencies[name] = version;
  }
  const unusedDependencies =
    force || added.length === 0
      ? await unusedCarlinaDependencies(targetDirectory, dependencies, writes)
      : [];
  const scripts = { ...(packageManifest.scripts ?? {}) };
  for (const [name, command] of Object.entries(next.scripts)) {
    if (scripts[name] !== undefined && scripts[name] !== command) {
      fail(`package.json already defines the "${name}" script differently.`);
    }
    scripts[name] = command;
  }
  const packageOwners = { ...packageManifest.carlinacms.schema.owners };
  const adoptionOwners = { ...adoptionManifest.owners };
  const addedOwners = [];
  for (const [owner, entry] of Object.entries(next.owners)) {
    if (
      adoptionOwners[owner] !== undefined &&
      JSON.stringify(adoptionOwners[owner]) !== JSON.stringify(entry)
    ) {
      fail(`carlinacms.schema.json already records "${owner}" differently.`);
    }
    if (
      packageOwners[owner] !== undefined &&
      packageOwners[owner] !== entry.schemaVersion
    ) {
      fail(`package.json records a different schema version for "${owner}".`);
    }
    if (adoptionOwners[owner] === undefined) addedOwners.push(owner);
    packageOwners[owner] = entry.schemaVersion;
    adoptionOwners[owner] = entry;
  }
  const carlinacms = { ...packageManifest.carlinacms };
  delete carlinacms[LEGACY_RECORD_KEY];
  const updatedPackage = {
    ...packageManifest,
    dependencies: sortedObject(dependencies),
    devDependencies: sortedObject(devDependencies),
    ...(Object.keys(scripts).length > 0 || packageManifest.scripts
      ? { scripts: sortedObject(scripts) }
      : {}),
    carlinacms: {
      ...carlinacms,
      ...(after.length > 0 ? { [RECIPE_RECORD_KEY]: [...after].sort() } : {}),
      ...(after.length > 0
        ? {
            recipeOutput: {
              files: [...next.files.keys()].sort(),
              dependencies: Object.keys(next.dependencies).sort()
            }
          }
        : {}),
      schema: { ...carlinacms.schema, owners: sortedObject(packageOwners) }
    }
  };
  const updatedAdoption = {
    ...adoptionManifest,
    owners: sortedObject(adoptionOwners)
  };
  const addedEnvironment = [];
  const environmentWrites = [];
  for (const name of ['.env.example', '.env.production.example']) {
    const target = path.join(targetDirectory, name);
    const info = await metadata(target);
    if (!info) continue;
    if (!info.isFile() || info.isSymbolicLink()) {
      fail(`target ${name} must be a regular file.`);
    }
    const source = await readFile(target, 'utf8');
    const entries = parseEnvironment(source, name);
    const recipeKeys = new Set([
      ...Object.keys(previous.env),
      ...Object.keys(next.env)
    ]);
    // Settings that recipes own come last and sorted, so the file does not
    // depend on the order the recipes were added in.
    const ordered = [
      ...[...entries].filter(([key]) => !recipeKeys.has(key)),
      ...[...recipeKeys]
        .sort()
        .map((key) => [key, entries.get(key) ?? next.env[key]])
    ];
    for (const key of Object.keys(next.env)) {
      if (!entries.has(key) && name === '.env.example') {
        addedEnvironment.push(key);
      }
    }
    const payload = `${ordered.map(([key, value]) => `${key}=${value}`).join('\n')}\n`;
    if (payload !== source) {
      environmentWrites.push({
        path: name,
        payload: Buffer.from(payload),
        action: 'update'
      });
    }
  }
  const manifestWrites = [
    {
      path: 'package.json',
      payload: Buffer.from(`${JSON.stringify(updatedPackage, null, 2)}\n`),
      action: 'update'
    },
    {
      path: 'carlinacms.schema.json',
      payload: Buffer.from(`${JSON.stringify(updatedAdoption, null, 2)}\n`),
      action: 'update'
    }
  ].filter(
    (entry) =>
      entry.payload.toString() !==
      (entry.path === 'package.json'
        ? `${JSON.stringify(packageManifest, null, 2)}\n`
        : `${JSON.stringify(adoptionManifest, null, 2)}\n`)
  );
  const allWrites = [...writes, ...environmentWrites, ...manifestWrites].sort(
    (left, right) => left.path.localeCompare(right.path)
  );
  if (allWrites.length > MAX_FILES + 8) fail('too many files to write.');
  if (!dryRun && allWrites.length > 0) {
    if (beforeWrite && overwritten.length > 0) {
      beforeWrite({ overwrittenByRecipe });
    }
    await applyWrites(targetDirectory, allWrites);
  }
  return {
    recipes: after,
    added,
    implied,
    convertedLegacyRecord: installed.legacy,
    overwritten,
    overwrittenByRecipe,
    retiredFiles,
    retiredDependencies,
    unusedDependencies,
    recipeFiles: writes.map((write) => write.path).sort(),
    files: allWrites.map(({ path: file, action }) => ({ path: file, action })),
    addedDependencies: addedDependencies.sort(),
    addedOwners: addedOwners.sort(),
    addedEnvironment: addedEnvironment.sort(),
    dryRun
  };
}

// ---------------------------------------------------------------------------
// Doctor
// ---------------------------------------------------------------------------

/**
 * A site records a recipe's schema adoption exactly, except that its
 * adoptedMigrations may be a prefix of the recipe's list: a site whose
 * journal predates the package history adopts only the migrations its
 * journal covers, and the rest are applied by the guarded migration
 * workflow, not adopted. Every other field, schemaVersion included, must
 * match the recipe, and a gap, a reordering or an id the recipe does not
 * list is not a prefix.
 */
function adoptionMatchesRecipe(adopted, entry) {
  if (!isPlainObject(adopted) || !isPlainObject(entry)) return false;
  const adoptedKeys = Object.keys(adopted).sort();
  const entryKeys = Object.keys(entry).sort();
  if (
    adoptedKeys.length !== entryKeys.length ||
    adoptedKeys.some((key, index) => key !== entryKeys[index])
  ) {
    return false;
  }
  return (
    entryKeys.every(
      (key) =>
        key === 'adoptedMigrations' ||
        JSON.stringify(adopted[key]) === JSON.stringify(entry[key])
    ) &&
    Array.isArray(adopted.adoptedMigrations) &&
    Array.isArray(entry.adoptedMigrations) &&
    adopted.adoptedMigrations.length <= entry.adoptedMigrations.length &&
    adopted.adoptedMigrations.every(
      (id, index) => id === entry.adoptedMigrations[index]
    )
  );
}

/**
 * Check a site against the recipes it records. The checks read files only, so
 * they work before `pnpm install`.
 */
/**
 * The packages the site's recorded recipes declare in this catalogue, or
 * none when the site records no recipes or its record cannot be read.
 */
export async function recordedRecipeDependencies(catalogue, packageManifest) {
  try {
    const installed = legacyOrRecorded(packageManifest, catalogue);
    if (installed.ids.length === 0) return [];
    const rendered = await renderRecipeSet(
      catalogue,
      resolveRecipeSet(catalogue, installed.ids)
    );
    return Object.keys(rendered.dependencies).sort();
  } catch {
    return [];
  }
}

/**
 * The recorded recipe files whose bytes differ from this catalogue's output.
 * A site on the CLI's own train can refresh them with `add --force`.
 */
export async function recordedRecipeDifferences({
  projectDirectory,
  packageDirectory,
  platformVersion,
  packageManifest
}) {
  const catalogue = await loadRecipeCatalogue(
    packageDirectory,
    platformVersion
  );
  const installed = legacyOrRecorded(packageManifest, catalogue);
  if (installed.ids.length === 0)
    return { ids: [], files: [], retiredFiles: [] };
  const ids = resolveRecipeSet(catalogue, installed.ids);
  const rendered = await renderRecipeSet(catalogue, ids);
  const files = [];
  for (const [relative, payload] of rendered.files) {
    let current;
    try {
      current = await readFile(
        path.join(projectDirectory, ...relative.split('/'))
      );
    } catch {
      current = undefined;
    }
    if (!current || !current.equals(payload)) {
      files.push({
        path: relative,
        recipes: rendered.fileOwners.get(relative) ?? []
      });
    }
  }
  // Files the last recorded apply wrote, or an earlier release of a selected
  // recipe wrote, that the current recipes no longer write. Only those still
  // on disk are named: there is nothing left to remove otherwise.
  const retired = new Set(
    recordedRecipeOutput(packageManifest).files.filter(
      (relative) => !rendered.files.has(relative)
    )
  );
  for (const relative of rendered.retiredFiles.keys()) {
    if (!rendered.files.has(relative)) retired.add(relative);
  }
  const retiredFiles = [];
  for (const relative of [...retired].sort()) {
    if (await metadata(path.join(projectDirectory, ...relative.split('/')))) {
      retiredFiles.push({
        path: relative,
        recipes: rendered.retiredFiles.get(relative) ?? []
      });
    }
  }
  return {
    ids,
    files: files.sort((left, right) => left.path.localeCompare(right.path)),
    retiredFiles
  };
}

export async function inspectRecipes({
  projectDirectory,
  packageDirectory,
  platformVersion
}) {
  const results = [];
  const note = (status, code, message) =>
    results.push({ status, code, message });
  let catalogue;
  try {
    catalogue = await loadRecipeCatalogue(packageDirectory, platformVersion);
  } catch (cause) {
    note('error', 'recipe-catalogue', cause.message);
    return results;
  }
  let packageManifest;
  let adoption;
  try {
    packageManifest = JSON.parse(
      await readFile(path.join(projectDirectory, 'package.json'), 'utf8')
    );
    adoption = JSON.parse(
      await readFile(
        path.join(projectDirectory, 'carlinacms.schema.json'),
        'utf8'
      )
    );
  } catch {
    return results;
  }
  let installed;
  try {
    installed = legacyOrRecorded(packageManifest, catalogue);
  } catch (cause) {
    note('error', 'recipe-record', cause.message);
    return results;
  }
  if (installed.legacy) {
    note(
      'warning',
      'recipe-record',
      'package.json records creation profiles in carlinacms.features. `carlinacms add` converts them to carlinacms.recipes.'
    );
  }
  if (installed.ids.length === 0) {
    if (!installed.legacy) {
      note('ok', 'recipes', 'No optional recipes are selected.');
    }
    return results;
  }
  const closure = resolveRecipeSet(catalogue, installed.ids);
  const missingRequirements = closure.filter(
    (id) => !installed.ids.includes(id)
  );
  if (missingRequirements.length > 0) {
    note(
      'error',
      'recipe-requires',
      `The recorded recipes need ${missingRequirements.join(', ')} too. Run carlinacms add ${missingRequirements.join(' ')}.`
    );
  }
  const rendered = await renderRecipeSet(catalogue, closure);
  const problems = [];
  // Another release train than this CLI's is the train checks' finding; here
  // a recipe only needs its packages to be declared at the site's own train.
  const siteTrain = packageManifest.dependencies?.['@carlinacms/sveltekit'];
  for (const name of Object.keys(rendered.dependencies)) {
    const declared = packageManifest.dependencies?.[name];
    if (!declared) {
      problems.push(`${name} is not a dependency`);
    } else if (EXACT_VERSION.test(siteTrain ?? '') && declared !== siteTrain) {
      problems.push(`${name} is ${declared}, not ${siteTrain}`);
    }
  }
  for (const [owner, entry] of Object.entries(rendered.owners)) {
    if (
      packageManifest.carlinacms?.schema?.owners?.[owner] !==
        entry.schemaVersion ||
      !adoptionMatchesRecipe(adoption?.owners?.[owner], entry)
    ) {
      problems.push(
        `${owner} schema adoption is not recorded as the recipe has it`
      );
    }
  }
  const seamTexts = {};
  for (const [key, relative] of Object.entries(SEAM_FILES)) {
    try {
      seamTexts[key] = await readFile(
        path.join(projectDirectory, relative),
        'utf8'
      );
    } catch {
      problems.push(`${relative} is missing`);
    }
  }
  for (const id of closure) {
    const recipe = catalogue.recipes.get(id);
    const fragments = [
      recipe.base,
      ...Object.entries(recipe.with)
        .filter(([other]) => closure.includes(other))
        .map(([, fragment]) => fragment)
    ];
    for (const fragment of fragments) {
      for (const entry of fragment.registry) {
        if (
          !seamTexts.modules?.includes(`from '${entry.from}'`) ||
          !new RegExp(`\\b${entry.name}\\b`).test(seamTexts.modules)
        ) {
          problems.push(
            `${id}: ${entry.name} is not registered in ${SEAM_FILES.modules}`
          );
        }
      }
      for (const entry of fragment.adminScreens) {
        if (
          !new RegExp(`\\b${entry.name}\\b`).test(seamTexts.adminScreens ?? '')
        ) {
          problems.push(
            `${id}: ${entry.name} is not listed in ${SEAM_FILES.adminScreens}`
          );
        }
      }
      for (const from of fragment.schemaExports) {
        if (!seamTexts.schema?.includes(`'${from}'`)) {
          problems.push(
            `${id}: ${from} is not exported from ${SEAM_FILES.schema}`
          );
        }
      }
      for (const entry of fragment.contributions) {
        if (
          !new RegExp(`\\b${entry.factory}\\b`).test(
            seamTexts.contributions ?? ''
          )
        ) {
          problems.push(
            `${id}: ${entry.factory} is not listed in ${SEAM_FILES.contributions}`
          );
        }
      }
    }
  }
  for (const relative of rendered.files.keys()) {
    if (Object.values(SEAM_FILES).includes(relative)) continue;
    if (!(await metadata(path.join(projectDirectory, relative)))) {
      problems.push(`${relative} is missing`);
    }
  }
  const example = await readFile(
    path.join(projectDirectory, '.env.example'),
    'utf8'
  ).catch(() => undefined);
  const missingEnvironment =
    example === undefined
      ? []
      : Object.keys(rendered.env).filter(
          (key) => !parseEnvironment(example, '.env.example').has(key)
        );
  if (problems.length > 0) {
    note(
      'error',
      'recipe-state',
      `Recipes ${closure.join(', ')} are recorded but the site does not match: ${problems.join('; ')}.`
    );
  } else {
    note(
      'ok',
      'recipe-state',
      `Recipes ${closure.join(', ')} match the site's dependencies, registry, screens, schema, contributions and migration adoption.`
    );
  }
  if (missingEnvironment.length > 0) {
    note(
      'warning',
      'recipe-environment',
      `.env.example does not list ${missingEnvironment.join(', ')}.`
    );
  }
  return results;
}
