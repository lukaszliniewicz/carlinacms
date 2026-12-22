import { createHash } from 'node:crypto';
import { access, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { inspectProfile, PROFILE_STATE_FILE } from './profile-manager.mjs';
import { inspectRecipes } from './recipes.mjs';
import {
  inspectSiteModuleEngineSource,
  satisfiesSiteModuleEngineVersion
} from './site-module-engine.mjs';
import { collectSourceFiles, requiresKitThree } from './import-rewrites.mjs';
import { withoutComments } from './svelte-config-migration.mjs';
import { installedSvelteKitMajor, svelteKitMajor } from './sveltekit-major.mjs';

const CARLINA_SCOPE = '@carlinacms/';
const SITE_MODULE_FILE = ['src', 'lib', 'site', 'module.ts'].join('/');
const exactVersionPattern =
  /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

export async function pathExists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

export async function readJson(target, label = target) {
  try {
    return JSON.parse(await readFile(target, 'utf8'));
  } catch (cause) {
    throw new Error(
      `Unable to read ${label}: ${
        cause instanceof Error ? cause.message : String(cause)
      }`,
      { cause }
    );
  }
}

export function carlinaDependencies(manifest) {
  const dependencies = new Map();
  for (const section of [
    'dependencies',
    'devDependencies',
    'optionalDependencies'
  ]) {
    for (const [name, declared] of Object.entries(manifest[section] ?? {})) {
      if (!name.startsWith(CARLINA_SCOPE)) continue;
      const existing = dependencies.get(name);
      if (existing && existing.declared !== declared) {
        throw new Error(
          `${name} is declared with different versions in ` +
            `${existing.section} and ${section}.`
        );
      }
      dependencies.set(name, { name, declared, section });
    }
  }
  return [...dependencies.values()].sort((left, right) =>
    left.name.localeCompare(right.name)
  );
}

export function declaredVersion(specifier, allowWorkspace) {
  if (exactVersionPattern.test(specifier)) {
    return { version: specifier, workspace: false };
  }
  if (allowWorkspace && specifier.startsWith('workspace:')) {
    const version = specifier.slice('workspace:'.length);
    if (exactVersionPattern.test(version)) {
      return { version, workspace: true };
    }
  }
  return undefined;
}

function packageManifestPath(projectDirectory, packageName) {
  return path.join(
    projectDirectory,
    'node_modules',
    ...packageName.split('/'),
    'package.json'
  );
}

function addResult(report, status, code, message, detail) {
  report.checks.push({
    status,
    code,
    message,
    ...(detail === undefined ? {} : { detail })
  });
  if (status === 'error') report.errors += 1;
  if (status === 'warning') report.warnings += 1;
}

/** The text of each file that exists, without its comments. */
async function codeOf(projectDirectory, files) {
  const sources = [];
  for (const file of files) {
    const target = path.join(projectDirectory, file);
    if (!(await pathExists(target))) continue;
    const source = await readFile(target, 'utf8');
    try {
      sources.push(withoutComments(source));
    } catch {
      sources.push(source);
    }
  }
  return sources.join('\n');
}

/** Whether any source file of the site mentions `createSiteHandle`. */
async function mentionsSiteHandle(projectDirectory) {
  const source = path.join(projectDirectory, 'src');
  if (!(await pathExists(source))) return false;
  for (const file of await collectSourceFiles(source)) {
    const relative = path.relative(projectDirectory, file);
    if (
      /\bcreateSiteHandle\b/u.test(await codeOf(projectDirectory, [relative]))
    )
      return true;
  }
  return false;
}

/**
 * Whether the hooks export `createSiteHandle(...)` as the handle, alone or
 * first in `sequence()`. `unclear` when the site uses it in another way, which
 * this source check cannot follow, and `absent` only when no source file
 * mentions it: that is an error, and an error stops migrations.
 */
async function siteHandlePosition(projectDirectory, hooks) {
  const names = [
    ...hooks.matchAll(
      /\bconst\s+(\w+)\s*(?::[^=]+)?=\s*createSiteHandle\s*\(/gu
    )
  ].map((match) => match[1]);
  const first = [
    'createSiteHandle\\s*\\(',
    ...names.map((name) => `${name}\\b`)
  ];
  const exported = new RegExp(
    `\\bexport\\s+const\\s+handle\\s*(?::[^=]+)?=\\s*(?:sequence\\s*\\(\\s*)?(?:${first.join('|')})`,
    'u'
  );
  if (exported.test(hooks)) return 'first';
  return (await mentionsSiteHandle(projectDirectory)) ? 'unclear' : 'absent';
}

/**
 * SvelteKit's cross-site request check and the site handle's belong together.
 * With both off, any other site can submit this site's forms as a signed-in
 * visitor; with both on, no agent can finish an OAuth sign-in.
 */
async function inspectCrossSiteCheck(projectDirectory, report) {
  const configuration = await codeOf(
    projectDirectory,
    ['ts', 'js', 'mts', 'mjs'].map((extension) => `vite.config.${extension}`)
  );
  const hooks = await codeOf(projectDirectory, [
    'src/hooks.server.ts',
    'src/hooks.server.js',
    'src/hooks.server/index.ts',
    'src/hooks.server/index.js'
  ]);
  // Any mention counts, so an alias, a spread, a shorthand or a list kept in a
  // variable is not missed.
  const switchedOff =
    /\bcarlinaCmsCsrf\b/u.test(configuration) ||
    (/\btrustedOrigins\b/u.test(configuration) &&
      /(['"`])\*\1/u.test(configuration));
  const handle = await siteHandlePosition(projectDirectory, hooks);
  if (switchedOff && handle === 'absent') {
    addResult(
      report,
      'error',
      'cross-site-check',
      "SvelteKit's cross-site request check is switched off and the site does not use createSiteHandle, which would replace it, so any other site can submit this site's forms. Export the handle from createSiteHandle, or remove the csrf option."
    );
  } else if (switchedOff && handle === 'unclear') {
    addResult(
      report,
      'warning',
      'cross-site-check',
      "SvelteKit's cross-site request check is switched off, and src/hooks.server does not show that createSiteHandle, which replaces it, sees every request first. Export it as the handle, or as the first one in sequence(): whatever answers before it accepts forms from any other site."
    );
  } else if (switchedOff) {
    addResult(
      report,
      'ok',
      'cross-site-check',
      'The site handle applies the cross-site request check.'
    );
  } else if (handle !== 'absent') {
    addResult(
      report,
      'warning',
      'cross-site-check',
      "SvelteKit's own cross-site request check is on, so it refuses OAuth token requests and no agent can finish signing in. Set csrf: carlinaCmsCsrf, from @carlinacms/sveltekit/vite, in the SvelteKit options."
    );
  }
}

async function sha256(target) {
  const payload = await readFile(target);
  return createHash('sha256').update(payload).digest('hex');
}

function safeRelativeArtifactPath(directory, file) {
  if (
    typeof file !== 'string' ||
    !file.length ||
    file.trim() !== file ||
    file.startsWith('/') ||
    file.includes('\\') ||
    /^[A-Za-z]:/.test(file) ||
    !file
      .split('/')
      .every(
        (segment) => segment.length > 0 && segment !== '.' && segment !== '..'
      )
  ) {
    return undefined;
  }
  const resolved = path.resolve(directory, file);
  return resolved.startsWith(`${directory}${path.sep}`) ? resolved : undefined;
}

function validateMigrationAdoptionContracts(migrations, report) {
  const byId = new Map(
    migrations.map((migration) => [migration.id, migration])
  );
  const coverage = new Map();
  let valid = true;
  const closureOf = (migration) => {
    const closure = new Set();
    const visit = (id) => {
      if (closure.has(id)) return;
      closure.add(id);
      for (const dependency of byId.get(id)?.dependsOn ?? []) visit(dependency);
    };
    visit(migration.id);
    return closure;
  };

  for (const migration of migrations) {
    if (!migration.adoption) continue;
    const covered = migration.adoption.coversPostflightOf;
    const dependencies = closureOf(migration);
    if (
      !Array.isArray(covered) ||
      covered.length === 0 ||
      new Set(covered).size !== covered.length ||
      covered.some((id) => typeof id !== 'string') ||
      !covered.includes(migration.id) ||
      covered.some((id) => {
        const candidate = byId.get(id);
        return (
          !candidate ||
          candidate.owner !== migration.owner ||
          !dependencies.has(id)
        );
      })
    ) {
      addResult(
        report,
        'error',
        'migration-adoption',
        `${migration.id} has invalid same-owner transitive adoption coverage.`
      );
      valid = false;
      continue;
    }
    coverage.set(migration.id, new Set(covered));
  }

  const entries = [...coverage.entries()].sort(([left], [right]) =>
    left.localeCompare(right)
  );
  for (let leftIndex = 0; leftIndex < entries.length; leftIndex += 1) {
    const [leftId, leftCoverage] = entries[leftIndex];
    for (
      let rightIndex = leftIndex + 1;
      rightIndex < entries.length;
      rightIndex += 1
    ) {
      const [rightId, rightCoverage] = entries[rightIndex];
      const overlap = [...leftCoverage].some((id) => rightCoverage.has(id));
      const leftContainsRight = [...rightCoverage].every((id) =>
        leftCoverage.has(id)
      );
      const rightContainsLeft = [...leftCoverage].every((id) =>
        rightCoverage.has(id)
      );
      if (overlap && !leftContainsRight && !rightContainsLeft) {
        addResult(
          report,
          'error',
          'migration-adoption',
          `Adoption coverage for ${leftId} and ${rightId} overlaps without a complete supersession.`
        );
        valid = false;
      }
    }
  }
  return valid;
}

function validateMigrationOrder(migrations, report) {
  const byId = new Map(
    migrations.map((migration) => [migration.id, migration])
  );
  const visiting = new Set();
  const visited = new Set();

  function visit(id) {
    if (visited.has(id)) return;
    if (visiting.has(id)) {
      addResult(
        report,
        'error',
        'migration-cycle',
        `Package migrations contain a dependency cycle at ${id}.`
      );
      return;
    }
    visiting.add(id);
    for (const dependency of byId.get(id)?.dependsOn ?? []) {
      if (!byId.has(dependency)) {
        addResult(
          report,
          'error',
          'migration-dependency',
          `${id} depends on missing migration ${dependency}.`
        );
      } else {
        visit(dependency);
      }
    }
    visiting.delete(id);
    visited.add(id);
  }

  [...byId.keys()].sort().forEach(visit);
}

async function inspectMigrationManifest(installed, report, globalMigrationIds) {
  const relativeManifest = installed.manifest.carlinacms?.migrationManifest;
  if (!relativeManifest) return [];

  const target = path.resolve(installed.directory, relativeManifest);
  if (
    !target.startsWith(`${installed.directory}${path.sep}`) &&
    target !== installed.directory
  ) {
    addResult(
      report,
      'error',
      'migration-path',
      `${installed.name} has an unsafe migration manifest path.`
    );
    return [];
  }

  let manifest;
  try {
    manifest = await readJson(target, `${installed.name} migration manifest`);
  } catch (cause) {
    addResult(
      report,
      'error',
      'migration-manifest',
      cause instanceof Error ? cause.message : String(cause)
    );
    return [];
  }

  if (
    manifest.formatVersion !== 1 ||
    manifest.owner !== installed.name ||
    manifest.schemaVersion !== installed.manifest.carlinacms?.schemaVersion ||
    !Array.isArray(manifest.migrations)
  ) {
    addResult(
      report,
      'error',
      'migration-manifest',
      `${installed.name} has invalid migration manifest metadata.`
    );
    return [];
  }

  const validMigrations = [];
  for (const migration of manifest.migrations) {
    if (
      !migration ||
      typeof migration.id !== 'string' ||
      !migration.id.startsWith(`${installed.name}:`) ||
      typeof migration.introducedIn !== 'string' ||
      !exactVersionPattern.test(migration.introducedIn) ||
      typeof migration.file !== 'string' ||
      !/^[a-f0-9]{64}$/.test(migration.checksum ?? '') ||
      !Array.isArray(migration.dependsOn ?? []) ||
      (migration.dependsOn ?? []).some(
        (dependency) => typeof dependency !== 'string'
      ) ||
      migration.safety?.backup?.required !== true ||
      !Number.isFinite(migration.safety?.backup?.maxAgeHours) ||
      migration.safety.backup.maxAgeHours <= 0 ||
      typeof migration.safety.backup.restoreVerificationRequired !== 'boolean'
    ) {
      addResult(
        report,
        'error',
        'migration-entry',
        `${installed.name} contains an invalid migration entry.`
      );
      continue;
    }

    const safety = {};
    let safetyValid = true;
    for (const key of ['preflight', 'postflight', 'rollback', 'postRollback']) {
      const artifact = migration.safety?.[key];
      if (
        typeof artifact?.file !== 'string' ||
        !/^[a-f0-9]{64}$/.test(artifact?.checksum ?? '')
      ) {
        addResult(
          report,
          'error',
          'migration-safety',
          `${migration.id} has invalid ${key} safety metadata.`
        );
        safetyValid = false;
        continue;
      }
      const artifactPath = path.resolve(installed.directory, artifact.file);
      if (
        !artifactPath.startsWith(`${installed.directory}${path.sep}`) ||
        !(await pathExists(artifactPath))
      ) {
        addResult(
          report,
          'error',
          'migration-safety',
          `${migration.id} ${key} artifact is missing or unsafe.`
        );
        safetyValid = false;
        continue;
      }
      if ((await sha256(artifactPath)) !== artifact.checksum) {
        addResult(
          report,
          'error',
          'migration-safety-checksum',
          `${migration.id} ${key} checksum does not match its artifact.`
        );
        safetyValid = false;
        continue;
      }
      safety[key] = {
        ...artifact,
        sql: await readFile(artifactPath, 'utf8')
      };
    }
    if (!safetyValid) continue;

    let adoption;
    if (migration.adoption !== undefined) {
      const metadata = migration.adoption;
      const artifact = metadata?.postflight;
      const artifactPath = safeRelativeArtifactPath(
        installed.directory,
        artifact?.file
      );
      if (
        !Array.isArray(metadata?.coversPostflightOf) ||
        metadata.coversPostflightOf.length === 0 ||
        new Set(metadata.coversPostflightOf).size !==
          metadata.coversPostflightOf.length ||
        metadata.coversPostflightOf.some((id) => typeof id !== 'string') ||
        typeof artifact?.file !== 'string' ||
        !/^[a-f0-9]{64}$/.test(artifact?.checksum ?? '') ||
        !artifactPath ||
        !(await pathExists(artifactPath))
      ) {
        addResult(
          report,
          'error',
          'migration-adoption',
          `${migration.id} has an invalid or unsafe adoption postflight artifact.`
        );
        continue;
      }
      if ((await sha256(artifactPath)) !== artifact.checksum) {
        addResult(
          report,
          'error',
          'migration-adoption-checksum',
          `${migration.id} adoption postflight checksum does not match its artifact.`
        );
        continue;
      }
      adoption = {
        coversPostflightOf: [...metadata.coversPostflightOf],
        postflight: {
          ...artifact,
          sql: await readFile(artifactPath, 'utf8')
        }
      };
    }

    if (globalMigrationIds.has(migration.id)) {
      addResult(
        report,
        'error',
        'migration-duplicate',
        `Duplicate migration identity ${migration.id}.`
      );
      continue;
    }

    const payload = path.resolve(installed.directory, migration.file);
    if (!payload.startsWith(`${installed.directory}${path.sep}`)) {
      addResult(
        report,
        'error',
        'migration-path',
        `${migration.id} points outside its package.`
      );
      continue;
    }
    if (!(await pathExists(payload))) {
      addResult(
        report,
        'error',
        'migration-payload',
        `${migration.id} payload is missing.`
      );
      continue;
    }
    if ((await sha256(payload)) !== migration.checksum) {
      addResult(
        report,
        'error',
        'migration-checksum',
        `${migration.id} checksum does not match its payload.`
      );
      continue;
    }
    globalMigrationIds.add(migration.id);
    validMigrations.push({
      ...migration,
      owner: installed.name,
      packageVersion: installed.manifest.version,
      sql: await readFile(payload, 'utf8'),
      safety: {
        backup: { ...migration.safety.backup },
        ...safety
      },
      ...(adoption ? { adoption } : {})
    });
  }

  if (!validateMigrationAdoptionContracts(validMigrations, report)) {
    return [];
  }

  addResult(
    report,
    'ok',
    'migration-manifest',
    `${installed.name} migration manifest is valid ` +
      `(${validMigrations.length} migration${
        validMigrations.length === 1 ? '' : 's'
      }).`
  );
  return validMigrations;
}

export function createProjectInspector({ packageDirectory }) {
  async function inspectProject(projectDirectory, options = {}) {
    const manifestPath = path.join(projectDirectory, 'package.json');
    const manifest = await readJson(manifestPath, 'project package.json');
    const report = {
      ok: false,
      projectDirectory,
      projectName: manifest.name ?? path.basename(projectDirectory),
      releaseTrainVersion: undefined,
      packages: [],
      migrations: [],
      checks: [],
      errors: 0,
      warnings: 0
    };
    const resolvedMigrations = [];

    if (manifest.carlinacms?.role !== 'site') {
      addResult(
        report,
        'error',
        'site-metadata',
        'package.json must declare carlinacms.role as "site".'
      );
    } else {
      addResult(
        report,
        'ok',
        'site-metadata',
        'Site ownership metadata is present.'
      );
    }

    let dependencies;
    try {
      dependencies = carlinaDependencies(manifest);
    } catch (cause) {
      addResult(
        report,
        'error',
        'dependency-declaration',
        cause instanceof Error ? cause.message : String(cause)
      );
      dependencies = [];
    }

    if (dependencies.length === 0) {
      addResult(
        report,
        'error',
        'dependencies',
        'No @carlinacms packages are declared.'
      );
    }

    const installedPackages = [];
    for (const dependency of dependencies) {
      const expected = declaredVersion(
        dependency.declared,
        options.allowWorkspace === true
      );
      if (!expected) {
        addResult(
          report,
          'error',
          'dependency-pin',
          `${dependency.name} must use an exact version${
            options.allowWorkspace ? ' or exact workspace version' : ''
          }; found ${dependency.declared}.`
        );
        continue;
      }

      const installedManifestPath = packageManifestPath(
        projectDirectory,
        dependency.name
      );
      if (!(await pathExists(installedManifestPath))) {
        addResult(
          report,
          'error',
          'dependency-install',
          `${dependency.name} is not installed. Run the package manager first.`
        );
        continue;
      }

      let installedManifest;
      try {
        installedManifest = await readJson(
          installedManifestPath,
          `${dependency.name} package.json`
        );
      } catch (cause) {
        addResult(
          report,
          'error',
          'dependency-install',
          cause instanceof Error ? cause.message : String(cause)
        );
        continue;
      }

      if (
        installedManifest.name !== dependency.name ||
        installedManifest.version !== expected.version
      ) {
        addResult(
          report,
          'error',
          'dependency-version',
          `${dependency.name} declares ${expected.version} but installed ` +
            `${installedManifest.version ?? 'an unknown version'}.`
        );
        continue;
      }

      if (!installedManifest.carlinacms?.releaseTrain) {
        addResult(
          report,
          'error',
          'package-metadata',
          `${dependency.name} does not expose CarlinaCMS release metadata.`
        );
        continue;
      }

      const installed = {
        name: dependency.name,
        declared: dependency.declared,
        version: installedManifest.version,
        directory: path.dirname(installedManifestPath),
        manifest: installedManifest
      };
      installedPackages.push(installed);
      report.packages.push({
        name: dependency.name,
        version: installedManifest.version,
        role: installedManifest.carlinacms.role,
        schemaVersion: installedManifest.carlinacms.schemaVersion
      });
      addResult(
        report,
        'ok',
        'dependency-version',
        `${dependency.name} ${installedManifest.version} is pinned and installed.`
      );
    }

    const trainPackages = installedPackages.filter(
      (item) => item.manifest.carlinacms?.releaseTrain === 'platform'
    );
    const trainVersions = [
      ...new Set(trainPackages.map((item) => item.version))
    ];
    if (trainVersions.length > 1) {
      addResult(
        report,
        'error',
        'release-train',
        `CarlinaCMS packages span multiple release versions: ${trainVersions.join(
          ', '
        )}.`
      );
    } else if (trainVersions.length === 1) {
      report.releaseTrainVersion = trainVersions[0];
      addResult(
        report,
        'ok',
        'release-train',
        `All CarlinaCMS packages use release ${trainVersions[0]}.`
      );
    }

    if (
      report.releaseTrainVersion &&
      requiresKitThree(report.releaseTrainVersion)
    ) {
      const kitMajor =
        (await installedSvelteKitMajor(projectDirectory)) ??
        (await svelteKitMajor(manifest, projectDirectory));
      if (kitMajor < 3) {
        addResult(
          report,
          'error',
          'sveltekit-version',
          `Release ${report.releaseTrainVersion} needs SvelteKit 3 and the site uses SvelteKit ${kitMajor}.`
        );
      }
    }

    if (report.releaseTrainVersion) {
      const siteModulePath = path.resolve(projectDirectory, SITE_MODULE_FILE);
      if (!(await pathExists(siteModulePath))) {
        addResult(
          report,
          'warning',
          'site-module-engine-version',
          `${SITE_MODULE_FILE} is missing; site-module engine compatibility could not be inspected.`
        );
      } else {
        try {
          const inspected = inspectSiteModuleEngineSource(
            await readFile(siteModulePath, 'utf8')
          );
          report.siteModule = {
            path: SITE_MODULE_FILE,
            engineVersion: inspected.engineVersion
          };
          if (
            !satisfiesSiteModuleEngineVersion(
              report.releaseTrainVersion,
              inspected.engineVersion
            )
          ) {
            addResult(
              report,
              'error',
              'site-module-engine-version',
              `Site module requires CMS engine ${inspected.engineVersion}, but the installed release train is ${report.releaseTrainVersion}.`
            );
          } else {
            addResult(
              report,
              'ok',
              'site-module-engine-version',
              `Site module engine range ${inspected.engineVersion} accepts release ${report.releaseTrainVersion}.`
            );
          }
        } catch (cause) {
          addResult(
            report,
            'error',
            'site-module-engine-version',
            `Unable to inspect ${SITE_MODULE_FILE}: ${
              cause instanceof Error ? cause.message : String(cause)
            }`
          );
        }
      }
    }

    const schema = manifest.carlinacms?.schema;
    const schemaPackages = installedPackages.filter((item) =>
      Number.isInteger(item.manifest.carlinacms?.schemaVersion)
    );
    if (schemaPackages.length > 0 && !schema) {
      addResult(
        report,
        'error',
        'schema-metadata',
        'Site schema ownership metadata is missing.'
      );
    }

    const owners = schema?.owners ?? {};
    for (const installed of schemaPackages) {
      const declaredOwner = owners[installed.name];
      const declaredSchemaVersion =
        typeof declaredOwner === 'number'
          ? declaredOwner
          : declaredOwner?.schemaVersion;
      const installedSchemaVersion =
        installed.manifest.carlinacms.schemaVersion;
      if (declaredSchemaVersion !== installedSchemaVersion) {
        addResult(
          report,
          'error',
          'schema-version',
          `${installed.name} schema metadata is ${
            declaredSchemaVersion ?? 'missing'
          }; package requires ${installedSchemaVersion}.`
        );
      } else {
        addResult(
          report,
          'ok',
          'schema-version',
          `${installed.name} schema version ${installedSchemaVersion} is adopted.`
        );
      }
    }

    for (const owner of Object.keys(owners)) {
      if (!schemaPackages.some((item) => item.name === owner)) {
        addResult(
          report,
          'error',
          'schema-owner',
          `Schema owner ${owner} is recorded but not installed.`
        );
      }
    }

    const staticTier = manifest.carlinacms?.tier === 'static';
    if (
      manifest.carlinacms?.tier !== undefined &&
      !['static', 'full'].includes(manifest.carlinacms.tier)
    ) {
      addResult(
        report,
        'error',
        'site-tier',
        'package.json carlinacms.tier must be "static" or "full".'
      );
    } else if (staticTier) {
      const adapterInstalled = Boolean(
        manifest.devDependencies?.['@sveltejs/adapter-static'] ??
        manifest.dependencies?.['@sveltejs/adapter-static']
      );
      addResult(
        report,
        adapterInstalled ? 'ok' : 'error',
        'site-tier',
        adapterInstalled
          ? 'Static tier: pnpm build writes plain files; no database or server.'
          : 'The static tier needs @sveltejs/adapter-static.'
      );
    }

    if (schema?.journal) {
      const journalPath = path.resolve(projectDirectory, schema.journal);
      if (!(await pathExists(journalPath)) && staticTier) {
        // A static site has no database. The journal appears when the site
        // moves to the full tier and `pnpm run setup` generates it.
        addResult(
          report,
          'ok',
          'schema-journal',
          `Static tier: no migration journal until the site moves to the full tier.`
        );
      } else if (!(await pathExists(journalPath))) {
        // A site that has generated no migration at all has not run setup yet;
        // a site with SQL but no journal has lost part of its history. Drizzle
        // keeps the journal in `meta/`, so look beside it and one level up.
        // A missing directory has no migrations; any other read failure
        // leaves the history unknown, which is not a fresh site.
        const journalDirectory = path.dirname(journalPath);
        const unreadable = [];
        const migrationFiles = [
          ...new Set(
            (
              await Promise.all(
                [journalDirectory, path.dirname(journalDirectory)].map(
                  (directory) =>
                    readdir(directory)
                      .then((entries) =>
                        entries.filter((name) => name.endsWith('.sql'))
                      )
                      .catch((error) => {
                        if (error?.code !== 'ENOENT') {
                          unreadable.push(
                            `${path.relative(projectDirectory, directory) || '.'} (${error?.code ?? 'unreadable'})`
                          );
                        }
                        return [];
                      })
                )
              )
            ).flat()
          )
        ].sort();
        if (unreadable.length > 0) {
          addResult(
            report,
            'error',
            'schema-journal',
            `Site migration journal ${schema.journal} is missing and ${unreadable.join(', ')} could not be read.`
          );
        } else if (migrationFiles.length === 0) {
          addResult(
            report,
            'warning',
            'schema-journal',
            `Site migration journal ${schema.journal} is missing; run pnpm run setup to generate the initial migration.`
          );
        } else {
          addResult(
            report,
            'error',
            'schema-journal',
            `Site migration journal ${schema.journal} is missing while ${migrationFiles.length} migration file${
              migrationFiles.length === 1 ? '' : 's'
            } exist${migrationFiles.length === 1 ? 's' : ''}.`
          );
        }
      } else {
        try {
          const journal = await readJson(journalPath, 'site migration journal');
          const entries = Array.isArray(journal.entries)
            ? journal.entries
            : undefined;
          const identities = entries?.map((entry) => entry.tag);
          if (
            !entries ||
            identities.some((identity) => typeof identity !== 'string') ||
            new Set(identities).size !== identities.length
          ) {
            throw new Error('entries must have unique string tags');
          }
          addResult(
            report,
            'ok',
            'schema-journal',
            `Site migration journal contains ${entries.length} unique entries.`
          );
        } catch (cause) {
          addResult(
            report,
            'error',
            'schema-journal',
            `Invalid site migration journal: ${
              cause instanceof Error ? cause.message : String(cause)
            }`
          );
        }
      }
    } else if (schemaPackages.length > 0) {
      addResult(
        report,
        'error',
        'schema-journal',
        'carlinacms.schema.journal is required for schema-owning packages.'
      );
    }

    let adoption;
    if (schema?.adoptionManifest) {
      const adoptionPath = path.resolve(
        projectDirectory,
        schema.adoptionManifest
      );
      try {
        adoption = await readJson(adoptionPath, 'CarlinaCMS adoption manifest');
        if (
          adoption.formatVersion !== 1 ||
          !adoption.owners ||
          typeof adoption.owners !== 'object'
        ) {
          throw new Error('unsupported adoption manifest format');
        }
        addResult(
          report,
          'ok',
          'adoption-manifest',
          'Package schema adoption manifest is valid.'
        );
      } catch (cause) {
        addResult(
          report,
          'error',
          'adoption-manifest',
          cause instanceof Error ? cause.message : String(cause)
        );
      }
    } else if (schemaPackages.length > 0) {
      addResult(
        report,
        'error',
        'adoption-manifest',
        'carlinacms.schema.adoptionManifest is required.'
      );
    }

    if (adoption) {
      for (const installed of schemaPackages) {
        const adopted = adoption.owners[installed.name];
        if (
          adopted?.schemaVersion !==
            installed.manifest.carlinacms.schemaVersion ||
          !['site-history', 'package-ledger'].includes(adopted?.mode) ||
          !Array.isArray(adopted?.adoptedMigrations ?? []) ||
          (adopted?.adoptedMigrations ?? []).some(
            (id) => typeof id !== 'string'
          ) ||
          new Set(adopted?.adoptedMigrations ?? []).size !==
            (adopted?.adoptedMigrations ?? []).length
        ) {
          addResult(
            report,
            'error',
            'adoption-owner',
            `${installed.name} does not have valid schema adoption metadata.`
          );
        }
      }
    }

    const globalMigrationIds = new Set();
    for (const installed of schemaPackages) {
      const inspected = await inspectMigrationManifest(
        installed,
        report,
        globalMigrationIds
      );
      resolvedMigrations.push(...inspected);
      report.migrations.push(
        ...inspected.map((migration) => ({
          id: migration.id,
          owner: migration.owner,
          introducedIn: migration.introducedIn,
          packageVersion: migration.packageVersion,
          checksum: migration.checksum,
          file: migration.file,
          dependsOn: migration.dependsOn,
          ...(migration.adoption
            ? {
                adoption: {
                  coversPostflightOf: [
                    ...migration.adoption.coversPostflightOf
                  ],
                  postflight: {
                    file: migration.adoption.postflight.file,
                    checksum: migration.adoption.postflight.checksum
                  }
                }
              }
            : {}),
          safety: {
            backup: migration.safety.backup,
            preflight: {
              file: migration.safety.preflight.file,
              checksum: migration.safety.preflight.checksum
            },
            postflight: {
              file: migration.safety.postflight.file,
              checksum: migration.safety.postflight.checksum
            },
            rollback: {
              file: migration.safety.rollback.file,
              checksum: migration.safety.rollback.checksum
            },
            postRollback: {
              file: migration.safety.postRollback.file,
              checksum: migration.safety.postRollback.checksum
            }
          }
        }))
      );
    }
    validateMigrationOrder(report.migrations, report);
    if (adoption) {
      for (const [owner, metadata] of Object.entries(adoption.owners)) {
        for (const id of metadata.adoptedMigrations ?? []) {
          const migration = report.migrations.find(
            (candidate) => candidate.id === id
          );
          if (!migration || migration.owner !== owner) {
            addResult(
              report,
              'error',
              'adoption-migration',
              `${owner} adopts unknown package migration ${id}.`
            );
          }
        }
      }
    }

    if (!manifest.scripts?.['db:generate']) {
      addResult(
        report,
        'warning',
        'database-script',
        'The site does not declare a db:generate script.'
      );
    }
    if (!manifest.scripts?.check || !manifest.scripts?.build) {
      addResult(
        report,
        'warning',
        'verification-scripts',
        'The site should declare both check and build scripts.'
      );
    }

    for (const result of await inspectRecipes({
      projectDirectory,
      packageDirectory,
      platformVersion: JSON.parse(
        await readFile(path.join(packageDirectory, 'package.json'), 'utf8')
      ).version
    })) {
      addResult(report, result.status, result.code, result.message);
    }

    let profile;
    try {
      profile = await inspectProfile({
        projectDirectory,
        packageDirectory
      });
      report.profile = profile;
    } catch (cause) {
      addResult(
        report,
        'error',
        'profile-state',
        cause instanceof Error ? cause.message : String(cause)
      );
    }
    const missingDefaultMounts =
      profile?.records
        .filter(
          (record) =>
            record.status === 'missing' ||
            record.status === 'new' ||
            (record.status === 'blocked' && !record.localSha256)
        )
        .map((record) => record.path) ?? [];
    if (missingDefaultMounts.length) {
      addResult(
        report,
        'warning',
        'default-profile-mounts',
        `The default editorial profile is missing ${missingDefaultMounts.length} mount${
          missingDefaultMounts.length === 1 ? '' : 's'
        }: ${missingDefaultMounts.join(', ')}.`
      );
    } else {
      addResult(
        report,
        'ok',
        'default-profile-mounts',
        'The default editorial, media, agent, and discovery mounts are present.'
      );
    }
    if (profile && !profile.statePresent) {
      addResult(
        report,
        'warning',
        'profile-state',
        `Mount drift is not baselined. Review the profile and run "carlinacms profile adopt --apply" to create ${PROFILE_STATE_FILE}.`
      );
    } else if (profile) {
      const updates = profile.counts.update_available + profile.counts.new;
      const protectedFiles =
        profile.counts.customized +
        profile.counts.untracked +
        profile.counts.missing;
      if (updates) {
        addResult(
          report,
          'warning',
          'profile-drift',
          `${updates} safe profile update${
            updates === 1 ? ' is' : 's are'
          } available; preview with "carlinacms profile sync".`,
          {
            updateAvailable: profile.records
              .filter(
                (record) =>
                  record.status === 'update_available' ||
                  record.status === 'new'
              )
              .map((record) => record.path)
          }
        );
      } else {
        addResult(
          report,
          'ok',
          'profile-drift',
          profile.counts.blocked
            ? 'No profile update can be applied until the site has the modules listed under profile-blocked.'
            : 'Framework-managed mounts are synchronized with the installed profile.'
        );
      }
      const blocked = profile.records.filter(
        (record) => record.status === 'blocked'
      );
      if (blocked.length) {
        addResult(
          report,
          'warning',
          'profile-blocked',
          `${blocked.length} profile update${
            blocked.length === 1 ? ' is' : 's are'
          } held back until the site can build ${
            blocked.length === 1 ? 'it' : 'them'
          }: ${blocked
            .map(
              (record) => `${record.path} (${record.missingImports.join(', ')})`
            )
            .join('; ')}.`,
          {
            blocked: blocked.map((record) => ({
              path: record.path,
              missingImports: record.missingImports
            }))
          }
        );
      }
      const shadowing = profile.retiredRecords
        .filter((record) => record.status === 'unchanged')
        .map((record) => record.path);
      if (shadowing.length) {
        addResult(
          report,
          'warning',
          'profile-retired',
          `${shadowing.length} retired mount${
            shadowing.length === 1
              ? ' is an unchanged copy'
              : 's are unchanged copies'
          } of what the engine now serves and still take${
            shadowing.length === 1 ? 's' : ''
          } precedence; remove ${
            shadowing.length === 1 ? 'it' : 'them'
          } with "carlinacms profile sync --apply".`,
          { retired: shadowing }
        );
      }
      const overrides = profile.retiredRecords.filter(
        (record) => record.status === 'customized'
      ).length;
      const deleted = profile.retiredRecords.filter(
        (record) => record.status === 'removed'
      ).length;
      if (protectedFiles || overrides || deleted) {
        addResult(
          report,
          'ok',
          'profile-customizations',
          `${protectedFiles} customized or intentionally missing mount${
            protectedFiles === 1 ? ' is' : 's are'
          } protected from automatic updates${
            overrides
              ? `; ${overrides} customized retired mount${
                  overrides === 1 ? ' remains' : 's remain'
                } as site-owned override${overrides === 1 ? '' : 's'}`
              : ''
          }${
            deleted
              ? `; ${deleted} retired record${
                  deleted === 1 ? '' : 's'
                } for deleted files ${
                  deleted === 1 ? 'is' : 'are'
                } dropped at the next profile sync`
              : ''
          }.`
        );
      }
    }

    const mediaWorkerPath = 'scripts/media-worker.ts';
    const mediaWorkerPresent = await pathExists(
      path.join(projectDirectory, mediaWorkerPath)
    );
    if (!manifest.scripts?.['media:worker'] || !mediaWorkerPresent) {
      const missing = [
        ...(!manifest.scripts?.['media:worker']
          ? ['the media:worker package script']
          : []),
        ...(!mediaWorkerPresent ? [mediaWorkerPath] : [])
      ];
      addResult(
        report,
        'warning',
        'media-worker',
        `Media processing is not fully mounted; add ${missing.join(' and ')} and supervise it beside the web process.`
      );
    } else {
      addResult(
        report,
        'ok',
        'media-worker',
        'The supervised media worker entry point is configured.'
      );
    }

    await inspectCrossSiteCheck(projectDirectory, report);

    report.ok = report.errors === 0;
    return { manifest, report, resolvedMigrations, adoption };
  }
  return inspectProject;
}
