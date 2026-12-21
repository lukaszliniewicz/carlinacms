#!/usr/bin/env node

import { createHash } from 'node:crypto';
import {
  chmod,
  cp,
  lstat,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile
} from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import {
  createBackupReceipt,
  createPackageMigrationPlan,
  executePackageMigrationPlan
} from './migration-executor.mjs';
import { createMysqlMigrationAdapter } from './mysql-migration-adapter.mjs';
import {
  adoptProfile,
  inspectProfile,
  PROFILE_STATE_FILE,
  syncProfile
} from './profile-manager.mjs';
import { planSiteModuleEngineUpdate } from './site-module-engine.mjs';
import { planSvelteConfigMove } from './svelte-config-migration.mjs';
import {
  importMovesForTarget,
  planImportRewrites,
  planSourceImportRewrites
} from './import-rewrites.mjs';
import {
  applyRecipes,
  loadRecipeCatalogue,
  recordedRecipeDependencies,
  recordedRecipeDifferences,
  recipesForName
} from './recipes.mjs';
import {
  carlinaDependencies,
  createProjectInspector,
  declaredVersion,
  pathExists,
  readJson
} from './project-inspection.mjs';

const cliDirectory = path.dirname(fileURLToPath(import.meta.url));
const packageDirectory = path.resolve(cliDirectory, '..');
const cliManifest = JSON.parse(
  await readFile(path.join(packageDirectory, 'package.json'), 'utf8')
);
const SITE_MODULE_FILE = ['src', 'lib', 'site', 'module.ts'].join('/');
const exactVersionPattern =
  /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const inspectProject = createProjectInspector({ packageDirectory });

/**
 * Replace a source file through a temporary sibling and a rename, so a
 * failed write never leaves it half written, and keep its mode.
 */
async function replaceFile(target, payload) {
  const temporary = `${target}.carlinacms-${process.pid}.tmp`;
  const { mode } = await stat(target);
  try {
    await writeFile(temporary, payload, 'utf8');
    await chmod(temporary, mode & 0o7777);
    await rename(temporary, target);
  } catch (cause) {
    await rm(temporary, { force: true });
    throw cause;
  }
}

function parseArguments(values) {
  const positionals = [];
  const flags = new Map();
  const flagOccurrences = new Map();

  const setFlag = (key, value) => {
    flags.set(key, value);
    flagOccurrences.set(key, (flagOccurrences.get(key) ?? 0) + 1);
  };

  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (!value.startsWith('--')) {
      positionals.push(value);
      continue;
    }

    const separator = value.indexOf('=');
    if (separator !== -1) {
      setFlag(value.slice(2, separator), value.slice(separator + 1));
      continue;
    }

    const key = value.slice(2);
    const next = values[index + 1];
    if (next && !next.startsWith('--')) {
      setFlag(key, next);
      index += 1;
    } else {
      setFlag(key, true);
    }
  }

  return { positionals, flags, flagOccurrences };
}

function flagString(flags, key, fallback) {
  const value = flags.get(key);
  if (typeof value === 'string' && value.trim()) return value.trim();
  return fallback;
}

function isEnabled(flags, key) {
  return flags.get(key) === true;
}

async function selectedCreationRecipes(flags, flagOccurrences) {
  const catalogue = await loadRecipeCatalogue(
    packageDirectory,
    cliManifest.version
  );
  for (const key of ['with', 'preset']) {
    const occurrences = flagOccurrences.get(key) ?? 0;
    if (occurrences > 1) {
      throw new Error(
        `create accepts --${key} once; list several names separated by commas.`
      );
    }
    if (occurrences === 1) {
      const value = flags.get(key);
      if (typeof value !== 'string' || !value.trim()) {
        throw new Error(
          `create --${key} requires a name. Run carlinacms add --list for the recipes, profiles and presets.`
        );
      }
    }
  }
  const names = [];
  const preset = flags.get('preset');
  if (typeof preset === 'string') {
    const selected = catalogue.presets.get(preset.trim());
    if (!selected) {
      throw new Error(
        `Unknown preset "${preset}". Presets: ${[...catalogue.presets.keys()].join(', ')}.`
      );
    }
    names.push(...selected.recipes);
  }
  const requested = flags.get('with');
  if (typeof requested === 'string') {
    for (const name of requested.split(',').map((item) => item.trim())) {
      if (!name) throw new Error('create --with has an empty name.');
      names.push(...recipesForName(catalogue, name));
    }
  }
  const selectedPreset =
    typeof preset === 'string'
      ? catalogue.presets.get(preset.trim())
      : undefined;
  return {
    ids: [...new Set(names)],
    preset: typeof preset === 'string' ? preset.trim() : undefined,
    presetSummary: selectedPreset?.summary,
    overlay: selectedPreset?.overlay,
    // Where the queues run: a preset may choose inline workers; otherwise
    // each queue is its own supervised process, as before.
    workers: selectedPreset?.workers ?? 'separate'
  };
}

function normalizeDirectory(value) {
  return path.resolve(value ?? process.cwd());
}

function printDoctorReport(report) {
  console.log(`CarlinaCMS doctor — ${report.projectName}`);
  for (const check of report.checks) {
    const marker =
      check.status === 'ok' ? '✓' : check.status === 'warning' ? '!' : '✗';
    console.log(`${marker} ${check.message}`);
  }
  console.log(
    report.ok
      ? `Healthy${
          report.warnings
            ? ` with ${report.warnings} warning${
                report.warnings === 1 ? '' : 's'
              }`
            : ''
        }.`
      : `Unhealthy: ${report.errors} error${
          report.errors === 1 ? '' : 's'
        }, ${report.warnings} warning${report.warnings === 1 ? '' : 's'}.`
  );
}

async function doctor(flags) {
  const projectDirectory = normalizeDirectory(
    flagString(flags, 'cwd', process.cwd())
  );
  const { report } = await inspectProject(projectDirectory, {
    allowWorkspace: isEnabled(flags, 'workspace')
  });
  if (isEnabled(flags, 'json')) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printDoctorReport(report);
  }
  if (!report.ok) process.exitCode = 1;
}

async function runCommand(command, arguments_, cwd) {
  await new Promise((resolve, reject) => {
    const viaCommandPrompt =
      process.platform === 'win32' && ['npm', 'pnpm'].includes(command);
    const executable = viaCommandPrompt
      ? (process.env.ComSpec ?? 'cmd.exe')
      : command;
    const spawnArguments = viaCommandPrompt
      ? [
          '/d',
          '/s',
          '/c',
          [command, ...arguments_]
            .map((value) =>
              /^[A-Za-z0-9_@./:=+,\\-]+$/.test(value)
                ? value
                : `"${value.replaceAll('"', '""')}"`
            )
            .join(' ')
        ]
      : arguments_;
    const child = spawn(executable, spawnArguments, {
      cwd,
      stdio: 'inherit',
      shell: false
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(
        new Error(
          `${command} ${arguments_.join(' ')} failed${
            signal ? ` with signal ${signal}` : ` with exit code ${code}`
          }.`
        )
      );
    });
  });
}

async function verifyRegistryVersions(packages, target, cwd) {
  for (const packageName of packages) {
    await runCommand(
      'npm',
      [
        'view',
        `${packageName}@${target}`,
        'version',
        '--registry=https://registry.npmjs.org'
      ],
      cwd
    );
  }
}

function migrationPlan(report, fromVersions, target) {
  return {
    formatVersion: 1,
    generatedAt: new Date().toISOString(),
    targetRelease: target,
    packages: report.packages.map((item) => ({
      name: item.name,
      from: fromVersions[item.name],
      to: item.version
    })),
    migrations: report.migrations.map((migration) => ({
      id: migration.id,
      owner: migration.owner,
      introducedIn: migration.introducedIn,
      packageVersion: migration.packageVersion,
      checksum: migration.checksum,
      dependsOn: migration.dependsOn,
      description: migration.description,
      safety: migration.safety
    })),
    databaseMutationPerformed: false,
    nextChecks: [
      'Review package release notes.',
      'Review this migration plan.',
      'Install quality tools, then run pnpm quality:static, pnpm test, and pnpm build.',
      'Apply any approved database plan through the deployment migration gate.'
    ]
  };
}

// A version or range that admits one major only: `3.5.3`, `^3.5.3`, `~3.5`, `3.x`.
const SINGLE_MAJOR_RANGE =
  /^(?:[\^~=]|v)?(\d+)(?:\.(?:\d+|[xX*])){0,2}(?:-[\w.]+)?$/u;

/**
 * The site's SvelteKit major: the one its manifest declares, since that is
 * what `--apply` installs, and otherwise its installed copy. Only a
 * declaration whose every `||` alternative admits one and the same major
 * decides: `^2.70.1 || ^3`, `<3` or `>=2` defer to the installed copy, and
 * with nothing installed there is no answer.
 */
async function svelteKitMajor(manifest, projectDirectory) {
  const declared = ['dependencies', 'devDependencies', 'peerDependencies']
    .map((section) => manifest[section]?.['@sveltejs/kit'])
    .find(Boolean);
  const alternatives = String(declared ?? '')
    .split('||')
    .map((range) => range.trim().match(SINGLE_MAJOR_RANGE));
  const majors = new Set(
    alternatives.filter(Boolean).map((match) => Number(match[1]))
  );
  if (alternatives.every(Boolean) && majors.size === 1) {
    return [...majors][0];
  }
  const installed = path.join(
    projectDirectory,
    'node_modules',
    '@sveltejs',
    'kit',
    'package.json'
  );
  if (await pathExists(installed)) {
    const version = JSON.parse(await readFile(installed, 'utf8')).version;
    const major = Number.parseInt(String(version).split('.')[0], 10);
    if (Number.isInteger(major)) return major;
  }
  return undefined;
}

async function upgrade(flags) {
  const projectDirectory = normalizeDirectory(
    flagString(flags, 'cwd', process.cwd())
  );
  const target = flagString(flags, 'to');
  if (!target || !exactVersionPattern.test(target)) {
    throw new Error(
      'upgrade requires an exact semantic version through --to <version>.'
    );
  }

  const manifestPath = path.join(projectDirectory, 'package.json');
  const originalPayload = await readFile(manifestPath, 'utf8');
  const manifest = JSON.parse(originalPayload);
  const dependencies = carlinaDependencies(manifest);
  if (dependencies.length === 0) {
    throw new Error('No @carlinacms dependencies were found.');
  }

  const workspace = isEnabled(flags, 'workspace');
  const changes = dependencies.map((dependency) => ({
    ...dependency,
    from: dependency.declared,
    to: workspace ? `workspace:${target}` : target
  }));
  // This CLI knows the import moves up to its own release; it applies those
  // whose first release is the target or an earlier one.
  const moves = importMovesForTarget(target);
  const sourcePlan = moves.length
    ? await planSourceImportRewrites(projectDirectory, moves)
    : undefined;
  // This CLI's recipe catalogue describes its own release, so for that
  // release or a later one a recorded recipe's new packages are declared.
  const [targetParts, cliParts] = [target, cliManifest.version].map((value) =>
    value
      .split(/[-+]/, 1)[0]
      .split('.')
      .map((part) => Number(part))
  );
  const recipePackages =
    (targetParts[0] - cliParts[0] ||
      targetParts[1] - cliParts[1] ||
      targetParts[2] - cliParts[2]) >= 0
      ? await recordedRecipeDependencies(
          await loadRecipeCatalogue(packageDirectory, cliManifest.version),
          manifest
        )
      : [];
  // This CLI can only compare against its own recipe output; a target older
  // than this CLI cannot have newer recipes.
  const recipeRefresh =
    (targetParts[0] - cliParts[0] ||
      targetParts[1] - cliParts[1] ||
      targetParts[2] - cliParts[2]) >= 0
      ? await recordedRecipeDifferences({
          projectDirectory,
          packageDirectory,
          platformVersion: cliManifest.version,
          packageManifest: manifest
        }).catch(() => ({ ids: [], files: [], retiredFiles: [] }))
      : { ids: [], files: [], retiredFiles: [] };
  const addedDependencies = new Set();
  for (const name of new Set([
    ...(sourcePlan?.importedPackages ?? []),
    ...recipePackages.filter((name) => name.startsWith('@carlinacms/'))
  ])) {
    if (dependencies.some((dependency) => dependency.name === name)) continue;
    addedDependencies.add(name);
    changes.push({
      name,
      declared: undefined,
      section:
        dependencies.find(
          (dependency) => dependency.name === '@carlinacms/core'
        )?.section ?? 'dependencies',
      from: '(not declared)',
      to: workspace ? `workspace:${target}` : target
    });
  }
  const fromVersions = Object.fromEntries(
    changes.map((change) => {
      const parsed = declaredVersion(change.from, true);
      return [change.name, parsed?.version ?? change.from];
    })
  );
  const siteModulePath = path.resolve(projectDirectory, SITE_MODULE_FILE);
  let originalSiteModulePayload;
  let siteModuleChange;
  if (await pathExists(siteModulePath)) {
    originalSiteModulePayload = await readFile(siteModulePath, 'utf8');
    try {
      siteModuleChange = planSiteModuleEngineUpdate(
        originalSiteModulePayload,
        target
      );
    } catch (cause) {
      throw new Error(
        `Unable to plan ${SITE_MODULE_FILE} compatibility update: ${
          cause instanceof Error ? cause.message : String(cause)
        }`,
        { cause }
      );
    }
  }
  // SvelteKit 3 refuses svelte.config.js; its options move into the
  // sveltekit() call of vite.config.ts. A Kit 2 site keeps its configuration.
  const svelteConfigPath = path.join(projectDirectory, 'svelte.config.js');
  const viteConfigPath = path.join(projectDirectory, 'vite.config.ts');
  let originalSvelteConfig;
  let originalViteConfig;
  let svelteConfigPlan = { status: 'none' };
  if (
    (await svelteKitMajor(manifest, projectDirectory)) === 3 &&
    (await pathExists(svelteConfigPath))
  ) {
    originalSvelteConfig = await readFile(svelteConfigPath, 'utf8');
    if (await pathExists(viteConfigPath)) {
      originalViteConfig = await readFile(viteConfigPath, 'utf8');
      svelteConfigPlan = planSvelteConfigMove({
        svelteConfig: originalSvelteConfig,
        viteConfig: originalViteConfig
      });
    } else {
      svelteConfigPlan = {
        status: 'refused',
        reason: 'svelte.config.js cannot move: there is no vite.config.ts'
      };
    }
  }

  console.log(
    `CarlinaCMS upgrade plan for ${manifest.name ?? projectDirectory}`
  );
  for (const change of changes) {
    const marker = change.from === change.to ? '=' : '→';
    console.log(`${marker} ${change.name}: ${change.from} -> ${change.to}`);
  }
  if (siteModuleChange) {
    const marker = siteModuleChange.changed ? '→' : '=';
    console.log(
      `${marker} ${SITE_MODULE_FILE} engineVersion: ` +
        `${siteModuleChange.from} -> ${siteModuleChange.to}`
    );
  } else {
    console.warn(
      `! ${SITE_MODULE_FILE} is missing; its engine compatibility cannot be updated automatically.`
    );
  }
  const sourceFiles = sourcePlan?.files ?? [];
  const manualChanges = sourceFiles.flatMap((file) =>
    file.manual.map((item) => `${file.path}:${item.line} ${item.reason}`)
  );
  if (sourcePlan && sourceFiles.length === 0) {
    console.log('= No moved imports in the site source.');
  }
  for (const file of sourceFiles) {
    for (const rewrite of file.rewrites) {
      console.log(
        `→ ${file.path}:${rewrite.line} ${rewrite.from} -> ${rewrite.to.join(' + ')}`
      );
    }
  }
  for (const item of manualChanges) console.warn(`! ${item}`);
  if (svelteConfigPlan.status === 'move') {
    console.log(
      `→ svelte.config.js -> vite.config.ts sveltekit(): ${svelteConfigPlan.options.join(', ')}`
    );
  } else if (svelteConfigPlan.status === 'refused') {
    console.warn(
      `! ${svelteConfigPlan.reason}. Move it into sveltekit({...}) in vite.config.ts by hand.`
    );
  }
  if (recipeRefresh.files.length > 0) {
    console.log(
      `! ${recipeRefresh.files.length} recorded recipe file${
        recipeRefresh.files.length === 1 ? '' : 's'
      } differ from this CLI's recipe output:`
    );
    for (const file of recipeRefresh.files) {
      console.log(`  ${file.path}`);
    }
    console.log(
      `  Refresh them with: carlinacms add ${recipeRefresh.ids.join(' ')} --force`
    );
  } else if (recipeRefresh.ids.length > 0) {
    console.log('= Recorded recipe files match this CLI’s recipe output.');
  }
  if (recipeRefresh.retiredFiles.length > 0) {
    console.log(
      `! ${recipeRefresh.retiredFiles.length} recipe file${
        recipeRefresh.retiredFiles.length === 1 ? '' : 's'
      } this CLI’s recipes no longer write:`
    );
    for (const file of recipeRefresh.retiredFiles) {
      console.log(`  ${file.path}`);
    }
    console.log('  Each can be removed once the site no longer imports it.');
  }
  console.log('Database migrations will not be executed by this command.');

  if (!isEnabled(flags, 'apply')) {
    console.log('Preview only. Re-run with --apply after review.');
    return;
  }

  if (!workspace && !isEnabled(flags, 'skip-registry')) {
    await verifyRegistryVersions(
      changes.map((change) => change.name),
      target,
      projectDirectory
    );
  } else if (isEnabled(flags, 'skip-registry')) {
    console.warn(
      'Registry verification was explicitly skipped; use only for a reviewed local artifact workflow.'
    );
  }

  for (const change of changes) {
    manifest[change.section] ??= {};
    manifest[change.section][change.name] = change.to;
    if (addedDependencies.has(change.name)) {
      manifest[change.section] = Object.fromEntries(
        Object.entries(manifest[change.section]).sort(([left], [right]) =>
          left.localeCompare(right)
        )
      );
    }
  }
  const rewrittenFiles = sourceFiles.filter((file) => file.changed);
  // The site module may need both its engine range and a moved import.
  const siteModuleRewrite = rewrittenFiles.find(
    (file) => file.absolutePath === siteModulePath
  );
  if (siteModuleRewrite && siteModuleChange?.changed) {
    siteModuleRewrite.payload = planImportRewrites(
      siteModuleChange.payload,
      moves
    ).payload;
  }
  const writtenFiles = [];
  const restoreDeclarations = async () => {
    await writeFile(manifestPath, originalPayload, 'utf8');
    if (siteModuleChange?.changed) {
      await replaceFile(siteModulePath, originalSiteModulePayload);
    }
    const unrestored = [];
    for (const file of writtenFiles) {
      const restore = file.removed
        ? writeFile(file.absolutePath, file.original, 'utf8')
        : replaceFile(file.absolutePath, file.original);
      await restore.catch(() => unrestored.push(file.path));
    }
    if (unrestored.length) {
      throw new Error(
        `These rewritten files could not be restored: ${unrestored.join(', ')}.`
      );
    }
  };
  try {
    await writeFile(
      manifestPath,
      `${JSON.stringify(manifest, null, 2)}\n`,
      'utf8'
    );
    if (siteModuleChange?.changed) {
      await replaceFile(siteModulePath, siteModuleChange.payload);
    }
    for (const file of rewrittenFiles) {
      await replaceFile(file.absolutePath, file.payload);
      writtenFiles.push(file);
    }
    if (svelteConfigPlan.status === 'move') {
      await replaceFile(viteConfigPath, svelteConfigPlan.viteConfig);
      writtenFiles.push({
        absolutePath: viteConfigPath,
        path: 'vite.config.ts',
        original: originalViteConfig
      });
      await rm(svelteConfigPath);
      writtenFiles.push({
        absolutePath: svelteConfigPath,
        path: 'svelte.config.js',
        original: originalSvelteConfig,
        removed: true
      });
    }
  } catch (cause) {
    await restoreDeclarations();
    throw new Error(
      `Upgrade declarations could not be written and were restored. ${
        cause instanceof Error ? cause.message : String(cause)
      }`,
      { cause }
    );
  }

  if (!isEnabled(flags, 'no-install')) {
    try {
      await runCommand('pnpm', ['install'], projectDirectory);
    } catch (cause) {
      await restoreDeclarations();
      throw new Error(
        `Dependency installation failed and upgrade declarations were restored. ${
          cause instanceof Error ? cause.message : String(cause)
        }`,
        { cause }
      );
    }
  }

  const { report } = await inspectProject(projectDirectory, {
    allowWorkspace: workspace
  });
  const planPath = path.join(
    projectDirectory,
    'node_modules',
    '.cache',
    'carlinacms',
    'carlinacms-upgrade-plan.json'
  );
  await mkdir(path.dirname(planPath), { recursive: true });
  await writeFile(
    planPath,
    `${JSON.stringify(migrationPlan(report, fromVersions, target), null, 2)}\n`,
    'utf8'
  );
  printDoctorReport(report);
  console.log(
    `Wrote ${path.relative(projectDirectory, planPath).split(path.sep).join('/')}.`
  );
  if (rewrittenFiles.length) {
    console.log(
      `Rewrote imports in ${rewrittenFiles.length} source file(s); run the site's formatter on them.`
    );
  }
  if (manualChanges.length) {
    console.warn(
      `${manualChanges.length} moved import(s) need a change by hand before the site builds:`
    );
    for (const item of manualChanges) console.warn(`! ${item}`);
    process.exitCode = 1;
  }
  if (svelteConfigPlan.status === 'refused') process.exitCode = 1;
  if (!report.ok) process.exitCode = 1;
}

function printProfileInspection(profile) {
  console.log(`CarlinaCMS profile — ${profile.profile}`);
  if (!profile.statePresent) {
    console.log(`! ${PROFILE_STATE_FILE} has not been adopted.`);
  }
  for (const [status, count] of Object.entries(profile.counts)) {
    if (count) console.log(`${status}: ${count}`);
  }
  if (profile.retired.length) {
    console.log(`retired: ${profile.retired.length}`);
  }
}

async function profileCommand(positionals, flags) {
  const action = positionals.shift() ?? 'status';
  const projectDirectory = normalizeDirectory(
    flagString(flags, 'cwd', process.cwd())
  );
  if (action === 'status') {
    const profile = await inspectProfile({
      projectDirectory,
      packageDirectory
    });
    if (isEnabled(flags, 'json')) {
      console.log(JSON.stringify(profile, null, 2));
    } else {
      printProfileInspection(profile);
    }
    return;
  }
  if (action === 'adopt') {
    const apply = isEnabled(flags, 'apply');
    const result = await adoptProfile({
      projectDirectory,
      packageDirectory,
      release: cliManifest.version,
      apply
    });
    console.log(
      `${apply ? 'Adopted' : 'Would adopt'} ${result.adopted} existing profile mount${
        result.adopted === 1 ? '' : 's'
      }; ${result.protected.length} pre-existing difference${
        result.protected.length === 1 ? '' : 's'
      } protected; ${result.missing} missing.`
    );
    if (!apply) {
      console.log(
        'Preview only. Re-run with --apply after reviewing customized mounts.'
      );
    }
    return;
  }
  if (action === 'sync') {
    const apply = isEnabled(flags, 'apply');
    const result = await syncProfile({
      projectDirectory,
      packageDirectory,
      release: cliManifest.version,
      apply
    });
    console.log(
      `${apply ? 'Updated' : 'Would update'} ${result.changed.length} safe profile mount${
        result.changed.length === 1 ? '' : 's'
      }.`
    );
    if (result.removed.length) {
      console.log(
        `${apply ? 'Removed' : 'Would remove'} ${result.removed.length} unchanged retired mount${
          result.removed.length === 1 ? '' : 's'
        } that the engine now serves: ${result.removed.join(', ')}.`
      );
    }
    if (result.blocked.length) {
      console.log(
        `Held back ${result.blocked.length} update${
          result.blocked.length === 1 ? '' : 's'
        } that import${
          result.blocked.length === 1 ? 's' : ''
        } site modules the site lacks: ${result.blocked
          .map(
            (record) => `${record.path} (${record.missingImports.join(', ')})`
          )
          .join('; ')}.`
      );
    }
    if (result.protected.length) {
      console.log(
        `Protected ${result.protected.length} customized or intentionally missing mount${
          result.protected.length === 1 ? '' : 's'
        }.`
      );
    }
    if (result.retired.length) {
      console.log(
        `Kept ${result.retired.length} customized retired mount${
          result.retired.length === 1 ? '' : 's'
        } as site-owned overrides: ${result.retired.join(', ')}.`
      );
    }
    if (!apply) {
      console.log('Preview only. Re-run with --apply after review.');
    }
    return;
  }
  throw new Error(
    `Unknown profile action "${action}". Use status, adopt, or sync.`
  );
}

async function loadDatabaseUrl(projectDirectory, flags) {
  const envFile = path.resolve(
    projectDirectory,
    flagString(flags, 'env-file', '.env')
  );
  if (await pathExists(envFile)) {
    process.loadEnvFile(envFile);
  }
  const variable = flagString(flags, 'database-url-env', 'DATABASE_URL');
  const databaseUrl = process.env[variable];
  if (!databaseUrl?.trim()) {
    throw new Error(
      `Database URL environment variable ${variable} is not configured.`
    );
  }
  return databaseUrl;
}

async function migrationProject(projectDirectory, flags) {
  const inspected = await inspectProject(projectDirectory, {
    allowWorkspace: isEnabled(flags, 'workspace')
  });
  if (!inspected.report.ok) {
    printDoctorReport(inspected.report);
    throw new Error(
      'Migration planning requires a healthy CarlinaCMS installation.'
    );
  }
  return inspected;
}

async function planMigrations(flags) {
  const projectDirectory = normalizeDirectory(
    flagString(flags, 'cwd', process.cwd())
  );
  const requestedDirection = flagString(flags, 'direction');
  const requestedIds = flagString(flags, 'ids', '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  const inspected = await migrationProject(projectDirectory, flags);
  const adapter = await createMysqlMigrationAdapter(
    await loadDatabaseUrl(projectDirectory, flags)
  );
  try {
    const applied = await adapter.listApplied();
    const appliedIds = new Set(applied.map((record) => record.id));
    const pendingAdoptions = Object.values(inspected.adoption?.owners ?? {})
      .flatMap((owner) =>
        owner.mode === 'site-history' ? (owner.adoptedMigrations ?? []) : []
      )
      .filter((id) => !appliedIds.has(id));
    const direction =
      requestedDirection ?? (pendingAdoptions.length ? 'adopt' : 'apply');
    const migrationIds = requestedIds.length
      ? requestedIds
      : direction === 'adopt'
        ? pendingAdoptions
        : [];
    const plan = createPackageMigrationPlan({
      migrations: inspected.resolvedMigrations,
      applied,
      databaseFingerprint: await adapter.databaseFingerprint(),
      direction,
      migrationIds
    });
    const output = path.resolve(
      projectDirectory,
      flagString(flags, 'out', 'carlinacms-migration-plan.json')
    );
    await writeFile(output, `${JSON.stringify(plan, null, 2)}\n`, 'utf8');
    console.log(`Wrote ${path.relative(projectDirectory, output)}.`);
    console.log(
      `${
        plan.direction === 'apply'
          ? 'Pending'
          : plan.direction === 'adopt'
            ? 'Adoption'
            : 'Rollback'
      } migrations: ${plan.migrations.length}.`
    );
    for (const migration of plan.migrations) {
      console.log(`  ${migration.id}`);
      if (migration.adoption) {
        console.log(
          `    adoption aggregate proof covers: ${migration.adoption.coversPostflightOf.join(', ')}`
        );
      }
    }
    console.log(`Approval digest: ${plan.approvalDigest}`);
    if (plan.migrations.length) {
      console.log(
        'Take and verify a database backup, then create a receipt bound to this digest.'
      );
    }
  } finally {
    await adapter.close();
  }
}

async function writeBackupReceipt(flags) {
  const projectDirectory = normalizeDirectory(
    flagString(flags, 'cwd', process.cwd())
  );
  const planPath = path.resolve(
    projectDirectory,
    flagString(flags, 'plan', 'carlinacms-migration-plan.json')
  );
  const plan = await readJson(planPath, 'package migration plan');
  const completedAt = flagString(flags, 'completed-at');
  const verifiedAt = flagString(flags, 'verified-at');
  if (!completedAt || !verifiedAt) {
    throw new Error(
      'backup-receipt requires --completed-at and --verified-at ISO timestamps.'
    );
  }
  const receipt = createBackupReceipt({
    plan,
    provider: flagString(flags, 'provider'),
    reference: flagString(flags, 'reference'),
    completedAt,
    verifiedAt,
    restorable: isEnabled(flags, 'restorable')
  });
  const output = path.resolve(
    projectDirectory,
    flagString(flags, 'out', 'carlinacms-backup-receipt.json')
  );
  await writeFile(output, `${JSON.stringify(receipt, null, 2)}\n`, 'utf8');
  console.log(
    `Wrote ${path.relative(projectDirectory, output)} for ${receipt.reference}.`
  );
}

async function executeMigrations(flags) {
  const projectDirectory = normalizeDirectory(
    flagString(flags, 'cwd', process.cwd())
  );
  const inspected = await migrationProject(projectDirectory, flags);
  const plan = await readJson(
    path.resolve(
      projectDirectory,
      flagString(flags, 'plan', 'carlinacms-migration-plan.json')
    ),
    'package migration plan'
  );
  const receipt = plan.migrations?.length
    ? await readJson(
        path.resolve(
          projectDirectory,
          flagString(flags, 'backup-receipt', 'carlinacms-backup-receipt.json')
        ),
        'database backup receipt'
      )
    : undefined;
  const approval = flagString(flags, 'approve');
  if (!approval) {
    throw new Error('migrate execute requires --approve <reviewed-digest>.');
  }

  const adapter = await createMysqlMigrationAdapter(
    await loadDatabaseUrl(projectDirectory, flags)
  );
  try {
    const result = await executePackageMigrationPlan({
      plan,
      migrations: inspected.resolvedMigrations,
      backupReceipt: receipt,
      approvalDigest: approval,
      adapter
    });
    console.log(
      `${
        result.direction === 'apply'
          ? 'Applied'
          : result.direction === 'adopt'
            ? 'Adopted'
            : 'Rolled back'
      } ${result.completed.length} package migration${
        result.completed.length === 1 ? '' : 's'
      }.`
    );
    for (const id of result.completed) console.log(`  ${id}`);
  } finally {
    await adapter.close();
  }
}

async function migrate(positionals, flags) {
  const subcommand = positionals.shift();
  if (subcommand === 'plan') {
    await planMigrations(flags);
    return;
  }
  if (subcommand === 'backup-receipt') {
    await writeBackupReceipt(flags);
    return;
  }
  if (subcommand === 'execute') {
    await executeMigrations(flags);
    return;
  }
  throw new Error('migrate requires plan, backup-receipt, or execute.');
}

function humanize(value) {
  return value
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => `${part[0]?.toUpperCase() ?? ''}${part.slice(1)}`)
    .join(' ');
}

function safeIdentifier(value) {
  const normalized = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!normalized) {
    throw new Error('Unable to derive a safe site identifier.');
  }
  const identifier = /^[a-z]/.test(normalized)
    ? normalized
    : `site-${normalized}`;
  if (identifier.length > 63) {
    throw new Error(
      'The site identifier must be at most 63 characters after normalization.'
    );
  }
  return identifier;
}

function displayName(value) {
  const normalized = value.trim();
  if (
    !normalized ||
    normalized.length > 120 ||
    // eslint-disable-next-line no-control-regex -- Intentional display-name grammar rejects C0 controls, DEL, and Unicode line separators.
    /[\u0000-\u001f\u007f\u2028\u2029]/.test(normalized) ||
    /__(?:CARLINACMS|PACKAGE|SITE)_[A-Z0-9_]+__/.test(normalized)
  ) {
    throw new Error(
      'The display name must be 1–120 characters without control characters or template tokens.'
    );
  }
  return normalized;
}

function packageIdentifier(value) {
  const normalized = value.trim();
  if (
    normalized.length > 214 ||
    !/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(normalized)
  ) {
    throw new Error(
      `"${value}" is not a supported lowercase npm package name.`
    );
  }
  return normalized;
}

function siteOrigin(value) {
  let parsed;
  try {
    parsed = new URL(value.trim());
  } catch {
    throw new Error(`"${value}" is not a valid absolute site URL.`);
  }
  if (
    !['http:', 'https:'].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== '/' ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error(
      'The site URL must be an HTTP(S) origin without credentials, a path, a query, or a fragment.'
    );
  }
  return parsed.origin;
}

function countryCode(value) {
  const normalized = value.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(normalized)) {
    throw new Error(`"${value}" is not a two-letter ISO country code.`);
  }
  return normalized;
}

function mailAddress(value) {
  const normalized = value.trim();
  if (
    normalized.length > 254 ||
    !/^[^\s@]+@[^\s@]+$/.test(normalized) ||
    // eslint-disable-next-line no-control-regex -- Intentional mail-address grammar rejects C0 controls, DEL, and Unicode line separators.
    /[\u0000-\u001f\u007f\u2028\u2029]/.test(normalized)
  ) {
    throw new Error(`"${value}" is not a supported mail address.`);
  }
  return normalized;
}

function javascriptStringFragment(value) {
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll("'", "\\'")
    .replaceAll('`', '\\`')
    .replaceAll('${', '\\${');
}

function markupFragment(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
    .replaceAll('{', '&#123;')
    .replaceAll('}', '&#125;');
}

function jsonStringFragment(value) {
  return JSON.stringify(value).slice(1, -1);
}

function replacementForTarget(token, value, target) {
  if (
    [
      '__SITE_NAME__',
      '__SITE_ORIGIN__',
      '__SITE_COUNTRY_CODE__',
      '__SITE_MAIL_FROM__'
    ].includes(token)
  ) {
    if (/\.(?:js|mjs|ts)$/.test(target)) {
      return javascriptStringFragment(value);
    }
    if (/\.(?:html|svelte|svg)$/.test(target)) {
      return markupFragment(value);
    }
  }
  if (/\.json$/.test(target)) {
    return jsonStringFragment(value);
  }
  return value;
}

async function ensureEmptyTarget(target) {
  let metadata;
  try {
    metadata = await lstat(target);
  } catch (cause) {
    if (cause && typeof cause === 'object' && cause.code === 'ENOENT') return;
    throw cause;
  }
  if (metadata.isSymbolicLink()) {
    throw new Error(`Target ${target} must not be a symbolic link.`);
  }
  if (!metadata.isDirectory()) {
    throw new Error(`Target ${target} exists and is not a directory.`);
  }
  if ((await readdir(target)).length > 0) {
    throw new Error(`Target ${target} exists and is not empty.`);
  }
}

async function materializeTemplateEntry(target, templateName, generatedName) {
  const source = path.join(target, templateName);
  const destination = path.join(target, generatedName);
  const sourceStat = await stat(source);
  await cp(source, destination, {
    recursive: sourceStat.isDirectory(),
    force: false,
    errorOnExist: true
  });
  await rm(source, {
    recursive: sourceStat.isDirectory(),
    force: false
  });
}

async function replaceTemplateTokens(directory, replacements) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await replaceTemplateTokens(target, replacements);
      continue;
    }
    if (
      !/\.(?:css|example|html|js|json|md|mjs|svelte|svg|ts|yaml|yml)$/.test(
        entry.name
      )
    ) {
      continue;
    }
    let content = await readFile(target, 'utf8');
    for (const [token, replacement] of Object.entries(replacements)) {
      const targetReplacement = replacementForTarget(
        token,
        replacement,
        target
      );
      content = content.replaceAll(token, () => targetReplacement);
    }
    await writeFile(target, content, 'utf8');
  }
}

/**
 * The starter declares separate worker processes; a preset that chooses
 * inline workers switches the one declaration line.
 */
async function useInlineWorkers(target) {
  const file = path.join(target, 'src', 'lib', 'site', 'server', 'workers.ts');
  const source = await readFile(file, 'utf8');
  const declaration = "\n  mode: 'separate',\n";
  if (source.split(declaration).length !== 2) {
    throw new Error(
      'The packaged starter does not declare its worker mode in the expected form.'
    );
  }
  await writeFile(
    file,
    source.replace(declaration, "\n  mode: 'inline',\n"),
    'utf8'
  );
}

/**
 * The static tier is one field of the site's package.json: the build, the
 * routes and doctor read it. Removing it moves the site to the full tier.
 */
async function useStaticTier(target) {
  const file = path.join(target, 'package.json');
  const manifest = JSON.parse(await readFile(file, 'utf8'));
  manifest.carlinacms = { ...manifest.carlinacms, tier: 'static' };
  await writeFile(file, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

/**
 * A preset's overlay is site-owned scaffolding: the content preset's posts
 * collection and its public routes. It replaces the starter defaults and adds
 * routes; recipes do not write these paths.
 */
async function applyPresetOverlay(target, overlay) {
  const source = path.join(packageDirectory, 'template', 'presets', overlay);
  await cp(source, target, {
    recursive: true,
    force: true
  });
}

async function createSite(positionals, flags, flagOccurrences) {
  const requestedTarget = positionals[0];
  if (!requestedTarget) {
    throw new Error('create requires a target directory.');
  }
  const target = normalizeDirectory(requestedTarget);
  const tier = flagString(flags, 'tier', 'full');
  if (!['full', 'static'].includes(tier)) {
    throw new Error('create --tier must be full or static.');
  }
  if (tier === 'static' && (flags.has('with') || flags.has('preset'))) {
    throw new Error(
      'create --tier static makes a site of core pages only and takes no --with or --preset. Modules need the full tier (docs/static-hosting.md says how a site moves).'
    );
  }
  await ensureEmptyTarget(target);
  const selection = await selectedCreationRecipes(flags, flagOccurrences);

  const siteId = safeIdentifier(
    flagString(flags, 'site-id', path.basename(target))
  );
  const siteName = displayName(flagString(flags, 'name', humanize(siteId)));
  const packageName = packageIdentifier(
    flagString(flags, 'package-name', siteId)
  );
  const origin = siteOrigin(
    flagString(flags, 'site-url', 'http://127.0.0.1:5173')
  );
  const organizationCountryCode = countryCode(
    flagString(flags, 'country-code', 'PL')
  );
  const defaultMailFrom = mailAddress(
    flagString(flags, 'mail-from', 'editor@example.com')
  );
  const seedPrefix = `site-${createHash('sha256')
    .update(siteId)
    .digest('hex')
    .slice(0, 12)}`;
  const template = path.join(packageDirectory, 'template', 'site');
  if (!(await pathExists(template))) {
    throw new Error('The packaged CarlinaCMS site template is missing.');
  }

  await mkdir(target, { recursive: true });
  await cp(template, target, { recursive: true, force: false });
  const applied =
    selection.ids.length > 0
      ? await applyRecipes({
          targetDirectory: target,
          packageDirectory,
          platformVersion: cliManifest.version,
          add: selection.ids
        })
      : undefined;
  if (selection.overlay) await applyPresetOverlay(target, selection.overlay);
  await replaceTemplateTokens(target, {
    __CARLINACMS_VERSION__: cliManifest.version,
    __PACKAGE_NAME__: packageName,
    __SITE_ID__: siteId,
    __SITE_NAME__: siteName,
    __SITE_IDENTIFIER__: siteId.replaceAll('-', '_'),
    __SITE_SEED_PREFIX__: seedPrefix,
    __SITE_ORIGIN__: origin,
    __SITE_COUNTRY_CODE__: organizationCountryCode,
    __SITE_MAIL_FROM__: defaultMailFrom
  });
  if (selection.workers === 'inline') await useInlineWorkers(target);
  if (tier === 'static') await useStaticTier(target);
  await materializeTemplateEntry(target, 'gitignore.template', '.gitignore');
  await materializeTemplateEntry(target, 'github.template', '.github');
  await adoptProfile({
    projectDirectory: target,
    packageDirectory,
    release: cliManifest.version,
    apply: true
  });

  console.log(`Created ${siteName} in ${target}.`);
  if (selection.preset) {
    console.log(`Preset ${selection.preset}: ${selection.presetSummary}`);
  }
  if (applied) {
    console.log(`Recipes: ${applied.recipes.join(', ')}.`);
  }
  if (tier === 'static') {
    console.log(
      'Tier: static. pnpm build writes plain files for Cloudflare Pages or Netlify (docs/static-hosting.md).'
    );
  } else {
    console.log(
      selection.workers === 'inline'
        ? 'Workers: inline, inside the web process (docs/workers.md).'
        : 'Workers: separate processes; see docs/workers.md for inline mode.'
    );
  }
  console.log('Next:');
  console.log(`  cd ${path.relative(process.cwd(), target) || '.'}`);
  console.log('  pnpm install');
  if (tier === 'static') {
    console.log('  pnpm dev');
    console.log('  pnpm content:verify && pnpm build');
  } else {
    console.log('  pnpm run setup --email you@example.com');
    console.log('  pnpm dev');
    console.log('For production: pnpm build, then pnpm start.');
  }
  console.log(
    'Before the first commit: pnpm carlinacms:doctor, bash quality/install-tools.sh,'
  );
  console.log('pnpm quality:static and pnpm test.');
}

function printRecipeCatalogue(catalogue) {
  console.log('Recipes (one per module; carlinacms add <recipe>):');
  for (const recipe of [...catalogue.recipes.values()].sort(
    (left, right) => left.rank - right.rank
  )) {
    const requires =
      recipe.requires.length > 0
        ? ` (needs ${recipe.requires.join(', ')})`
        : '';
    console.log(`  ${recipe.id}${requires}: ${recipe.summary}`);
  }
  console.log('Presets (create --preset <name>):');
  for (const [name, preset] of catalogue.presets) {
    console.log(`  ${name}: ${preset.summary}`);
  }
  console.log(
    'Profiles (create --with <name>, the recipe sets that shipped first):'
  );
  for (const [name, ids] of catalogue.profiles) {
    console.log(`  ${name}: ${ids.join(', ')}`);
  }
}

function printOverwrittenGroups(groups, verb) {
  const entries = Object.entries(groups).sort(([left], [right]) =>
    left.localeCompare(right)
  );
  if (entries.length === 0) return;
  console.log(`${verb} these files that differed from the recipe output:`);
  for (const [recipe, paths] of entries) {
    console.log(`  ${recipe}:`);
    for (const file of paths) console.log(`    ${file}`);
  }
}

async function addCommand(positionals, flags) {
  const catalogue = await loadRecipeCatalogue(
    packageDirectory,
    cliManifest.version
  );
  if (isEnabled(flags, 'list')) {
    printRecipeCatalogue(catalogue);
    return;
  }
  if (positionals.length === 0) {
    throw new Error(
      'add requires at least one recipe. Run carlinacms add --list.'
    );
  }
  const ids = [
    ...new Set(positionals.flatMap((name) => recipesForName(catalogue, name)))
  ];
  const projectDirectory = normalizeDirectory(
    flagString(flags, 'cwd', process.cwd())
  );
  const dryRun = isEnabled(flags, 'dry-run');
  const force = isEnabled(flags, 'force');
  const result = await applyRecipes({
    targetDirectory: projectDirectory,
    packageDirectory,
    platformVersion: cliManifest.version,
    add: ids,
    force,
    dryRun,
    beforeWrite: ({ overwrittenByRecipe }) => {
      console.warn(
        'Commit first: --force is about to replace files that differ from the recipe output.'
      );
      printOverwrittenGroups(overwrittenByRecipe, 'Replaces');
    }
  });
  const nameList = `${ids.join(', ')} ${
    ids.length === 1 ? 'is' : 'are'
  } already recorded`;
  const manifestChanges =
    result.addedDependencies.length +
    result.addedOwners.length +
    result.addedEnvironment.length;
  if (
    result.added.length === 0 &&
    result.recipeFiles.length === 0 &&
    manifestChanges === 0
  ) {
    console.log(
      `Nothing to change: ${nameList} and ${
        ids.length === 1 ? 'its files match' : 'their files match'
      } the recipe output.`
    );
  } else if (result.added.length === 0) {
    console.log(
      `${dryRun ? 'Would refresh' : 'Refreshed'} ${ids.join(', ')}: ${
        result.recipeFiles.length
      } recorded file${result.recipeFiles.length === 1 ? '' : 's'} differ from the recipe output.`
    );
    if (result.addedDependencies.length > 0) {
      console.log(
        `${dryRun ? 'Would restore' : 'Restored'} dependencies the recipes declare: ${result.addedDependencies.join(', ')}.`
      );
    }
  } else {
    console.log(
      `${dryRun ? 'Would add' : 'Added'} ${result.added.join(', ')}.`
    );
    if (result.implied.length > 0) {
      console.log(`Also required: ${result.implied.join(', ')}.`);
    }
    if (result.convertedLegacyRecord) {
      console.log(
        'Converted the carlinacms.features record to carlinacms.recipes.'
      );
    }
  }
  for (const file of result.files) {
    if (
      file.path === 'package.json' ||
      file.path === 'carlinacms.schema.json'
    ) {
      continue;
    }
    console.log(`  ${file.action === 'create' ? '+' : '~'} ${file.path}`);
  }
  if (dryRun && result.overwritten.length > 0) {
    printOverwrittenGroups(
      result.overwrittenByRecipe,
      'Would replace (--force)'
    );
  }
  if (result.retiredFiles.length > 0) {
    console.log(
      `No longer written by the refreshed recipes (not deleted): ${result.retiredFiles.join(', ')}. Each can be removed once the site no longer imports it.`
    );
  }
  // A dependency the recipes stopped declaring may still be imported by the
  // site's own source, so it is named apart from the ones nothing imports.
  const retiredOnly = result.retiredDependencies.filter(
    (name) => !result.unusedDependencies.includes(name)
  );
  if (retiredOnly.length > 0) {
    console.log(
      `No longer declared by the refreshed recipes (not removed; check the site source before removing them): ${retiredOnly.join(', ')}.`
    );
  }
  if (result.unusedDependencies.length > 0) {
    console.log(
      `Declared but not imported by the site source or a recorded recipe (not removed): ${[...result.unusedDependencies].sort().join(', ')}.`
    );
  }
  if (result.addedEnvironment.length > 0) {
    console.log(
      `New settings in .env.example, to be given real values: ${result.addedEnvironment.join(', ')}.`
    );
  }
  if (dryRun) return;
  if (result.added.length === 0 && result.addedDependencies.length > 0) {
    console.log('Next:');
    console.log('  pnpm install');
  }
  if (result.added.length > 0) {
    console.log('Next:');
    console.log('  pnpm install');
    console.log(
      '  pnpm db:generate   # writes the site migration for the new tables; review and commit it'
    );
    console.log('  pnpm carlinacms doctor');
    console.log(
      'No database was touched. Apply the reviewed migration with the guarded migration workflow.'
    );
  }
}

async function users(positionals, flags) {
  const projectDirectory = normalizeDirectory(
    flagString(flags, 'cwd', process.cwd())
  );
  const script = path.join(projectDirectory, 'scripts', 'users.ts');
  if (!(await pathExists(script))) {
    throw new Error(
      `No CarlinaCMS user-maintenance entry point exists at ${script}. ` +
        'Update or deliberately adopt the current default profile first.'
    );
  }
  const arguments_ = ['--import', 'tsx', script, ...positionals];
  const supportedFlags = new Set([
    'json',
    'password-stdin',
    'name',
    'role',
    'method',
    'actor',
    'reason',
    'until'
  ]);
  for (const [key, value] of flags) {
    if (key === 'cwd') continue;
    if (!supportedFlags.has(key)) {
      throw new Error(`Unknown users flag --${key}.`);
    }
    arguments_.push(value === true ? `--${key}` : `--${key}=${value}`);
  }
  await runCommand(process.execPath, arguments_, projectDirectory);
}

function printHelp() {
  console.log(`CarlinaCMS CLI ${cliManifest.version}

Usage:
  carlinacms create <directory> [--name <display-name>] [--site-id <id>]
    [--package-name <name>] [--site-url <origin>]
    [--country-code <code>] [--mail-from <address>]
    [--preset card|content] [--with <name>[,<name>...]] [--tier full|static]
    A creation selects recipes, one per module, from a preset and from --with
    names, which are recipe ids or the profile names crm, crm-consent,
    crm-booking, crm-consent-booking, crm-consent-booking-payments,
    crm-consent-booking-payments-stripe-checkout and
    crm-consent-booking-payments-stripe-checkout-calendar. A recipe's
    requirements come with it. Ordinary create remains CRM-, Consent-, and
    Booking-free. The card preset runs the site's queues inside the web
    process (inline workers); other sites run each queue as its own
    process. The generated site's next steps are pnpm install,
    pnpm run setup --email <address> and pnpm dev; build for production
    with pnpm build and run it with pnpm start. --tier static makes a
    site of core pages with no database or server, built into plain files
    for Cloudflare Pages or Netlify; it takes no --with or --preset.
  carlinacms add <recipe>... [--cwd <directory>] [--dry-run] [--force]
  carlinacms add --list
    Adds a module's recipe to an existing site: its dependency, registry
    entry, admin screens, schema export, contribution and migration
    adoption, plus any route files. Files the site edited by hand are not
    replaced unless --force is given. It prepares files only; pnpm install,
    pnpm db:generate and the guarded migration remain separate steps.
  carlinacms doctor [--cwd <directory>] [--json] [--workspace]
  carlinacms users list [--cwd <directory>] [--json]
  carlinacms users invite <email> --name <name>
    [--role editor|admin] [--method email_link|temporary_password]
    [--actor <admin-email-or-id>]
  carlinacms users reset-password <email-or-id> [--password-stdin]
    [--actor <admin-email-or-id>]
  carlinacms users set-role <email-or-id> <editor|admin>
    [--actor <admin-email-or-id>]
  carlinacms users suspend <email-or-id> [--reason <text>]
    [--until <rfc3339>] [--actor <admin-email-or-id>]
  carlinacms users unsuspend <email-or-id>
    [--actor <admin-email-or-id>]
  carlinacms profile status [--cwd <directory>] [--json]
  carlinacms profile adopt [--cwd <directory>] [--apply]
  carlinacms profile sync [--cwd <directory>] [--apply]
  carlinacms upgrade --to <version> [--apply] [--no-install]
  carlinacms migrate plan [--direction apply|adopt|rollback]
    [--ids <id,...>]
  carlinacms migrate backup-receipt --plan <file> --provider <name>
    --reference <recoverable-id> --completed-at <iso> --verified-at <iso>
    --restorable
  carlinacms migrate execute --plan <file> --backup-receipt <file>
    --approve <digest>

Safety:
  upgrade also rewrites site imports of modules that moved between packages,
  for a target at or after this CLI's own release; run it again after
  installing a new train so the new CLI applies its moves. On a SvelteKit 3
  site it moves svelte.config.js into the sveltekit() call of vite.config.ts,
  or refuses a configuration it cannot move mechanically.
  doctor and upgrade never mutate a database. migrate execute is a separate
  guarded action requiring an exact plan digest and database-bound backup
  receipt. users mutations run through the installation's audited maintenance
  service. Passwords are generated or read from stdin, never accepted as
  command flags. No command commits, pushes, or deploys an installation.`);
}

const parsed = parseArguments(process.argv.slice(2));
const command = parsed.positionals.shift();

try {
  if (!command || command === 'help' || isEnabled(parsed.flags, 'help')) {
    printHelp();
  } else if (command === 'version' || isEnabled(parsed.flags, 'version')) {
    console.log(cliManifest.version);
  } else if (command === 'doctor') {
    await doctor(parsed.flags);
  } else if (command === 'profile') {
    await profileCommand(parsed.positionals, parsed.flags);
  } else if (command === 'upgrade') {
    await upgrade(parsed.flags);
  } else if (command === 'migrate') {
    await migrate(parsed.positionals, parsed.flags);
  } else if (command === 'users') {
    await users(parsed.positionals, parsed.flags);
  } else if (command === 'add') {
    await addCommand(parsed.positionals, parsed.flags);
  } else if (command === 'create') {
    await createSite(parsed.positionals, parsed.flags, parsed.flagOccurrences);
  } else {
    throw new Error(`Unknown command "${command}". Run carlinacms help.`);
  }
} catch (cause) {
  console.error(
    `CarlinaCMS: ${cause instanceof Error ? cause.message : String(cause)}`
  );
  process.exitCode = 1;
}
