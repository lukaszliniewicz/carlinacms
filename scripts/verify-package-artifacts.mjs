import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { readPackageSourceProvenance } from './package-source-provenance.mjs';

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);
const artifactDirectory = path.join(repositoryRoot, 'artifacts', 'packages');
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
  'packages/modules/booking',
  'packages/modules/crm',
  'packages/modules/payments'
];

function assertSafeArtifactDirectory(target) {
  const relative = path.relative(repositoryRoot, target);
  if (
    !relative ||
    relative.startsWith('..') ||
    path.isAbsolute(relative) ||
    !relative.startsWith(`artifacts${path.sep}`)
  ) {
    throw new Error(`Refusing to replace unsafe artifact path ${target}.`);
  }
}

function run(command, arguments_, cwd = repositoryRoot) {
  return new Promise((resolve, reject) => {
    const viaCommandPrompt = process.platform === 'win32' && command === 'pnpm';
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
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }
      reject(
        new Error(
          `${command} ${arguments_.join(' ')} failed${
            signal ? ` with signal ${signal}` : ` with exit code ${code}`
          }.\n${stderr || stdout}`
        )
      );
    });
  });
}

function exportTargets(value) {
  if (typeof value === 'string') return [value];
  if (!value || typeof value !== 'object') return [];
  return Object.values(value).flatMap(exportTargets);
}

function archiveName(manifest) {
  return `${manifest.name
    .replace(/^@/, '')
    .replace('/', '-')}-${manifest.version}.tgz`;
}

async function checksum(target) {
  return createHash('sha256')
    .update(await readFile(target))
    .digest('hex');
}

assertSafeArtifactDirectory(artifactDirectory);
await rm(artifactDirectory, { recursive: true, force: true });
await mkdir(artifactDirectory, { recursive: true });

const packages = [];
let sourceProvenance;
for (const relativeDirectory of packageDirectories) {
  const packageDirectory = path.join(repositoryRoot, relativeDirectory);
  const sourceManifest = JSON.parse(
    await readFile(path.join(packageDirectory, 'package.json'), 'utf8')
  );
  if (
    sourceManifest.private ||
    sourceManifest.license !== 'MIT' ||
    sourceManifest.publishConfig?.access !== 'public' ||
    sourceManifest.publishConfig?.registry !== undefined ||
    sourceManifest.publishConfig?.provenance !== undefined ||
    sourceManifest.repository?.url !==
      'git+https://github.com/lukaszliniewicz/carlinacms.git' ||
    sourceManifest.carlinacms?.releaseTrain !== 'platform'
  ) {
    throw new Error(
      `${sourceManifest.name} is missing publish or release-train metadata.`
    );
  }

  const outputPath = path.join(artifactDirectory, archiveName(sourceManifest));
  if (sourceProvenance === undefined) {
    sourceProvenance = await readPackageSourceProvenance(repositoryRoot);
  }
  const packed = await run(
    'pnpm',
    ['pack', '--json', '--out', outputPath],
    packageDirectory
  );
  const packReport = JSON.parse(packed.stdout);
  const listedPaths = new Set(packReport.files.map((entry) => entry.path));
  const forbidden = packReport.files
    .map((entry) => entry.path)
    .filter(
      (entry) =>
        /(^|\/)(?:node_modules|apps|drizzle|build|\.svelte-kit)(\/|$)/.test(
          entry
        ) ||
        (/(^|\/)\.env(?:\.|$)/.test(entry) &&
          ![
            'template/site/.env.example',
            'template/site/.env.production.example'
          ].includes(entry))
    );
  if (forbidden.length > 0) {
    throw new Error(
      `${sourceManifest.name} contains forbidden files: ${forbidden.join(
        ', '
      )}.`
    );
  }
  if (!listedPaths.has('LICENSE')) {
    throw new Error(
      `${sourceManifest.name} archive does not contain a LICENSE file.`
    );
  }
  if (!listedPaths.has('CHANGELOG.md')) {
    throw new Error(
      `${sourceManifest.name} archive does not contain its CHANGELOG.md.`
    );
  }

  for (const target of exportTargets(sourceManifest.exports ?? {})) {
    const normalized = target.replace(/^\.\//, '');
    const exportRoot = normalized.split('*')[0].replace(/\/$/, '');
    if (
      exportRoot &&
      ![...listedPaths].some(
        (entry) => entry === exportRoot || entry.startsWith(`${exportRoot}/`)
      )
    ) {
      throw new Error(
        `${sourceManifest.name} export ${target} is absent from its tarball.`
      );
    }
  }
  for (const target of Object.values(sourceManifest.bin ?? {})) {
    if (!listedPaths.has(target.replace(/^\.\//, ''))) {
      throw new Error(
        `${sourceManifest.name} bin ${target} is absent from its tarball.`
      );
    }
  }

  const packedManifestResult = await run('tar', [
    '-xOf',
    outputPath,
    'package/package.json'
  ]);
  const packedManifest = JSON.parse(packedManifestResult.stdout);
  if (packedManifest.private) {
    throw new Error(`${sourceManifest.name} was packed as private.`);
  }
  for (const section of [
    'dependencies',
    'devDependencies',
    'optionalDependencies'
  ]) {
    for (const [dependency, version] of Object.entries(
      packedManifest[section] ?? {}
    )) {
      if (
        dependency.startsWith('@carlinacms/') &&
        (version !== sourceManifest.version || version.startsWith('workspace:'))
      ) {
        throw new Error(
          `${sourceManifest.name} packs ${dependency} as ${version}; ` +
            `expected exact ${sourceManifest.version}.`
        );
      }
    }
  }

  packages.push({
    name: sourceManifest.name,
    version: sourceManifest.version,
    file: path.basename(outputPath),
    sha256: await checksum(outputPath),
    files: packReport.files.length
  });
  console.log(
    `✓ ${sourceManifest.name} ${sourceManifest.version} ` +
      `(${packReport.files.length} files)`
  );
}

const versions = [...new Set(packages.map((item) => item.version))];
if (versions.length !== 1) {
  throw new Error(
    `Packed release train versions differ: ${versions.join(', ')}.`
  );
}

await writeFile(
  path.join(artifactDirectory, 'manifest.json'),
  `${JSON.stringify(
    {
      formatVersion: 1,
      release: versions[0],
      generatedAt: new Date().toISOString(),
      source: sourceProvenance,
      packages
    },
    null,
    2
  )}\n`,
  'utf8'
);
console.log(
  `Verified ${packages.length} CarlinaCMS package artifacts for ${versions[0]}.`
);
