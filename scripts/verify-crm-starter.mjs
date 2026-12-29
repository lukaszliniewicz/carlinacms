import { createSourceVerification } from './verification/crm-starter/source-verification.mjs';
import { createPublicVerification } from './verification/crm-starter/public-verification.mjs';
import { createSchemaVerification } from './verification/crm-starter/schema-verification.mjs';
import { createStarterProfile } from './verification/crm-starter/profile.mjs';
import { verifyDevAdmin as verifyDevelopmentAdmin } from './verification/dev-admin.mjs';
import {
  createCommandRunner,
  createSiteServer,
  createWorkerVerification,
  allocatePort
} from './verification/crm-starter/process.mjs';
import { createHash, randomBytes } from 'node:crypto';
import { createConnection } from 'mysql2/promise';
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * This verifier is deliberately an installation test, rather than another
 * unit-level copy of the migration executor. It creates the CRM overlay with
 * the packed CLI, installs only packed platform artifacts, and then exercises
 * the generated site against a database that this process owns. Passing
 * `crm-consent`, `crm-booking`, `crm-consent-booking`, and
 * `crm-consent-booking-payments` and
 * `crm-consent-booking-payments-stripe-checkout` and its inherited
 * `crm-consent-booking-payments-stripe-checkout-calendar` profile verify deliberate joined
 * profiles with the same proof while keeping each composition explicit.
 */
const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);
const suppliedPackageArtifacts =
  process.env.CARLINACMS_VERIFICATION_ARTIFACTS_DIR?.trim();
const artifactDirectory = suppliedPackageArtifacts
  ? path.resolve(suppliedPackageArtifacts)
  : path.join(repositoryRoot, 'artifacts', 'packages');
const creationFeature = process.argv[2] ?? 'crm';
const {
  includesCalendar,
  isStripeCheckout,
  includesPayments,
  isCombined,
  includesConsent,
  includesBooking,
  installedBookingSchemaVersion,
  adoptedBookingSchemaVersion,
  crmMigrationIds,
  consentMigrationIds,
  bookingMigrationIds,
  installedBookingMigrationIds,
  paymentsMigrationIds,
  calendarMigrationIds,
  altchaMigrationIds,
  sveltekitMigrationIds,
  expectedAdoptionMigrationCount,
  expectedCrmTables,
  expectedConsentTables,
  expectedAltchaTables,
  expectedCrmSourceFiles,
  forbiddenClientIdentifiers,
  expectedBookingTables,
  expectedBookingColumns,
  expectedBookingIndexes,
  expectedBookingForeignKeys,
  expectedBookingChecks,
  expectedBookingCompletionProofColumnSignature,
  expectedBookingCommunicationDispatchColumnSignature,
  expectedPaymentsColumns,
  expectedPaymentsIndexes,
  expectedPaymentsForeignKeys,
  expectedPaymentsChecks
} = createStarterProfile(creationFeature);
const externalDatabaseUrl = process.env.CRM_STARTER_TEST_DATABASE_URL?.trim();
const { run, pnpm, assertSecretFailureRedaction } =
  createCommandRunner(repositoryRoot);
const withServer = createSiteServer({
  getSiteDirectory: () => siteDirectory,
  getVerificationDirectory: () => verificationDirectory,
  isStripeCheckout,
  writeStripeVerifierPreload
});
const verifyWorkers = createWorkerVerification({
  getSiteDirectory: () => siteDirectory,
  getVerificationDirectory: () => verificationDirectory,
  isStripeCheckout,
  writeStripeVerifierPreload
});

let verificationDirectory;
let siteDirectory;
let database;
let containerName;
let bookingPublicFixture;

function fail(message) {
  throw new Error(message);
}

function assert(condition, message) {
  if (!condition) fail(message);
}

function compareBinary(left, right) {
  return Buffer.compare(Buffer.from(left, 'utf8'), Buffer.from(right, 'utf8'));
}

async function pathExists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

async function readJson(target) {
  return JSON.parse(await readFile(target, 'utf8'));
}

async function sha256(target) {
  return createHash('sha256')
    .update(await readFile(target))
    .digest('hex');
}

async function directorySnapshot(directory, prefix = '') {
  const result = {};
  const entries = await readdir(directory, { withFileTypes: true });
  entries.sort((left, right) => compareBinary(left.name, right.name));
  for (const entry of entries) {
    const relative = path.join(prefix, entry.name).replaceAll('\\', '/');
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      Object.assign(result, await directorySnapshot(target, relative));
    } else {
      result[relative] = await sha256(target);
    }
  }
  return result;
}

function assertUnderTemp(target) {
  const temporaryRoot = path.resolve(tmpdir());
  const resolved = path.resolve(target);
  const relative = path.relative(temporaryRoot, resolved);
  assert(
    path
      .basename(resolved)
      .startsWith('carlinacms-crm-starter-verification-') &&
      !relative.startsWith('..') &&
      !path.isAbsolute(relative),
    `Refusing to remove an unsafe verification path: ${target}`
  );
}

async function createPackedArtifacts() {
  if (!suppliedPackageArtifacts) {
    await run('node', ['scripts/verify-package-artifacts.mjs']);
  }
  const manifest = await readJson(
    path.join(artifactDirectory, 'manifest.json')
  );
  assert(
    manifest.formatVersion === 1 &&
      typeof manifest.release === 'string' &&
      manifest.release.length > 0 &&
      Array.isArray(manifest.packages),
    'The package artifact manifest is invalid.'
  );
  const expectedPackageNames = await releaseTrainPackageNames();
  const packageNames = manifest.packages.map((item) => item.name).sort();
  assert(
    new Set(packageNames).size === packageNames.length,
    'Packed artifact names are not unique.'
  );
  assert(
    JSON.stringify(packageNames) === JSON.stringify(expectedPackageNames),
    'The release did not produce exactly the platform release-train artifacts.'
  );
  const artifactFiles = new Set();
  for (const artifact of manifest.packages) {
    assert(
      typeof artifact.file === 'string' &&
        /^[a-z0-9][a-z0-9._-]*\.tgz$/.test(artifact.file) &&
        /^[a-f0-9]{64}$/.test(artifact.sha256) &&
        artifact.version === manifest.release &&
        !artifactFiles.has(artifact.file),
      'The package artifact manifest has an invalid entry.'
    );
    artifactFiles.add(artifact.file);
    assert(
      (await sha256(path.join(artifactDirectory, artifact.file))) ===
        artifact.sha256,
      `The ${artifact.name} tarball does not match its SHA-256.`
    );
  }
  return manifest;
}

async function releaseTrainPackageNames() {
  const names = [];
  for (const parent of ['packages', 'packages/modules']) {
    const directory = path.join(repositoryRoot, parent);
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (
        !entry.isDirectory() ||
        (parent === 'packages' && entry.name === 'modules')
      )
        continue;
      try {
        const manifest = await readJson(
          path.join(directory, entry.name, 'package.json')
        );
        if (manifest.carlinacms?.releaseTrain === 'platform')
          names.push(manifest.name);
      } catch (cause) {
        if (cause?.code !== 'ENOENT') throw cause;
      }
    }
  }
  return names.sort();
}

async function extractCli(manifest) {
  const cli = manifest.packages.find((item) => item.name === '@carlinacms/cli');
  assert(cli, 'The packed CLI artifact is missing.');
  const extractDirectory = path.join(verificationDirectory, 'cli');
  await mkdir(extractDirectory, { recursive: true });
  await run(
    'tar',
    ['-xf', path.join(artifactDirectory, cli.file), '-C', extractDirectory],
    verificationDirectory
  );
  const entry = path.join(extractDirectory, 'package', 'src', 'cli.mjs');
  assert(await pathExists(entry), 'The packed CLI entry point is missing.');
  return {
    entry,
    packageRoot: path.join(extractDirectory, 'package')
  };
}

async function createViaCli(
  cliEntry,
  target,
  syntax = '--with',
  feature = true
) {
  const args = [
    cliEntry,
    'create',
    target,
    '--name',
    'CRM Starter Verification',
    '--site-id',
    `crm-starter-${path.basename(target).slice(-12)}`,
    '--package-name',
    `crm-starter-${path.basename(target).slice(-12)}`,
    '--site-url',
    'http://127.0.0.1:4178',
    '--country-code',
    'PL',
    '--mail-from',
    'website@example.invalid'
  ];
  if (feature) {
    if (syntax === '--with=') {
      args.push(`--with=${creationFeature}`);
    } else args.push('--with', creationFeature);
  }
  await run(process.execPath, args, verificationDirectory);
}

async function installTarballs(manifest) {
  const packageJsonPath = path.join(siteDirectory, 'package.json');
  const packageJson = await readJson(packageJsonPath);
  const overrides = manifest.packages.map((item) => {
    const archive = path
      .relative(siteDirectory, path.join(artifactDirectory, item.file))
      .replaceAll('\\', '/');
    return `  '${item.name}': 'file:${archive}'`;
  });
  await writeFile(
    path.join(siteDirectory, 'pnpm-workspace.yaml'),
    `packages: []\n\noverrides:\n${overrides.join('\n')}\n\nallowBuilds:\n  esbuild: true\n  sharp: true\n`,
    'utf8'
  );
  assert(
    Object.values({
      ...(packageJson.dependencies ?? {}),
      ...(packageJson.devDependencies ?? {})
    }).every((value) => !String(value).startsWith('workspace:')),
    'Generated site has a workspace dependency before install.'
  );
  await pnpm(['install'], siteDirectory);
  for (const item of manifest.packages) {
    const declared =
      packageJson.dependencies?.[item.name] ??
      packageJson.devDependencies?.[item.name];
    if (!declared) continue;
    const installed = await realpath(
      path.join(siteDirectory, 'node_modules', ...item.name.split('/'))
    );
    assert(
      !installed.startsWith(path.join(repositoryRoot, 'packages') + path.sep),
      `${item.name} resolved to workspace source.`
    );
    assert(
      installed.includes('node_modules/.pnpm') ||
        installed.includes('node_modules'),
      `${item.name} did not resolve as an installed package.`
    );
    const installedManifest = await readJson(
      path.join(installed, 'package.json')
    );
    assert(
      installedManifest.version === item.version,
      `${item.name} resolved to ${installedManifest.version}, expected ${item.version}.`
    );
  }
}

async function runGeneratedGates(databaseUrl) {
  const env = { DATABASE_URL: databaseUrl ?? '' };
  await pnpm(['db:generate'], siteDirectory, { env });
  const first = await directorySnapshot(path.join(siteDirectory, 'drizzle'));
  const generatedMigration = Object.keys(first)
    .filter((relative) => /^\d+_[^/]+\.sql$/u.test(relative))
    .sort();
  assert(
    generatedMigration.length > 0,
    'db:generate did not produce the site-owned initial SQL migration.'
  );
  const journal = await readJson(
    path.join(siteDirectory, 'drizzle/meta/_journal.json')
  );
  assert(
    Array.isArray(journal.entries) && journal.entries.length > 0,
    'db:generate did not record the site-owned migration journal entry.'
  );
  await pnpm(['db:generate'], siteDirectory, { env });
  const second = await directorySnapshot(path.join(siteDirectory, 'drizzle'));
  assert(
    JSON.stringify(first) === JSON.stringify(second),
    'Second db:generate changed the generated schema journal.'
  );
  await pnpm(['quality:static'], siteDirectory, { env });
  await pnpm(['test'], siteDirectory, { env });
  const doctor = await pnpm(
    ['exec', 'carlinacms', 'doctor', '--json'],
    siteDirectory,
    { capture: true, env, allowFailure: true }
  );
  const report = JSON.parse(doctor.stdout);
  if (doctor.exitCode !== 0) {
    const failures =
      report.checks?.filter((check) => check.status !== 'ok') ?? [];
    fail(
      `Installed ${creationFeature} doctor failed: ${JSON.stringify(failures)}`
    );
  }
  assert(
    report.ok === true && report.warnings === 0,
    `Installed CRM doctor is not warning-free: ${doctor.stdout.slice(-4_000)}.`
  );
  await pnpm(['build'], siteDirectory, { env });
}

async function scanClientOutput() {
  const output = path.join(siteDirectory, '.svelte-kit', 'output', 'client');
  const generated = path.join(
    siteDirectory,
    '.svelte-kit',
    'generated',
    'client-optimized'
  );
  for (const root of [output, generated]) {
    if (!(await pathExists(root))) continue;
    async function scan(directory) {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const target = path.join(directory, entry.name);
        if (entry.isDirectory()) await scan(target);
        else if (/\.(?:js|css|html|json)$/u.test(entry.name)) {
          const source = await readFile(target, 'utf8');
          for (const forbidden of forbiddenClientIdentifiers)
            assert(
              !source.includes(forbidden),
              `Client output leaked ${forbidden}: ${path.relative(siteDirectory, target)}.`
            );
        }
      }
    }
    await scan(root);
  }
}

async function startMariaDb() {
  containerName = `carlinacms-crm-verifier-${process.pid}-${Date.now()}`;
  const port = await allocatePort();
  const databaseName = `crm_verify_${process.pid}_${Date.now()}`;
  const username = 'carlinacms_verifier';
  const password = randomBytes(24).toString('base64url');
  const rootPassword = randomBytes(24).toString('base64url');
  const result = await run(
    'docker',
    [
      'run',
      '-d',
      '--rm',
      '--name',
      containerName,
      '--label',
      'carlinacms.verifier=crm-starter',
      '-e',
      `MARIADB_DATABASE=${databaseName}`,
      '-e',
      `MARIADB_USER=${username}`,
      '-e',
      `MARIADB_PASSWORD=${password}`,
      '-e',
      `MARIADB_ROOT_PASSWORD=${rootPassword}`,
      '-p',
      `127.0.0.1:${port}:3306`,
      'mariadb:11.8'
    ],
    verificationDirectory,
    {
      capture: true,
      sensitiveValues: [password, rootPassword]
    }
  );
  const id = result.stdout.trim();
  assert(
    /^[0-9a-f]{12,64}$/u.test(id),
    'MariaDB container did not return a valid container ID.'
  );
  database = {
    name: databaseName,
    url: `mysql://${encodeURIComponent(username)}:${encodeURIComponent(password)}@127.0.0.1:${port}/${databaseName}`,
    backupReference: `container://${containerName}/${databaseName}`
  };
  let lastError;
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      const connection = await createConnection(database.url);
      await connection.query('SELECT 1');
      await connection.end();
      return database;
    } catch (cause) {
      lastError = cause;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  fail(
    `MariaDB 11.8 did not become ready: ${lastError instanceof Error ? lastError.message : String(lastError)}`
  );
}

async function useExternalDisposableDatabase() {
  const parsed = new URL(externalDatabaseUrl);
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  assert(
    ['mysql:', 'mariadb:'].includes(parsed.protocol) &&
      ['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname) &&
      /^[A-Za-z0-9_]+$/u.test(databaseName) &&
      /(^|[_-])(test|verify)([_-]|$)/iu.test(databaseName),
    'CRM_STARTER_TEST_DATABASE_URL must identify a loopback disposable test/verify MariaDB or MySQL database.'
  );
  const connection = await createConnection(externalDatabaseUrl);
  try {
    const [rows] = await connection.execute(
      'SELECT COUNT(*) AS tableCount FROM information_schema.tables WHERE table_schema = ?',
      [databaseName]
    );
    assert(
      Number(rows[0]?.tableCount) === 0,
      'External CRM starter verification database must be empty.'
    );
  } finally {
    await connection.end();
  }
  database = {
    name: databaseName,
    url: externalDatabaseUrl,
    backupReference: `external-disposable://${parsed.hostname}:${parsed.port || '3306'}/${databaseName}`
  };
  return database;
}

async function queryDatabase(sql, parameters = []) {
  const connection = await createConnection(database.url);
  try {
    const [rows] = await connection.execute(sql, parameters);
    return rows;
  } finally {
    await connection.end();
  }
}

async function queryInstalledMigrationOracle(owner, file) {
  const parsed = new URL(database.url);
  const connection = await createConnection({
    host: parsed.hostname,
    port: Number(parsed.port || 3306),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: decodeURIComponent(parsed.pathname.replace(/^\/+/, '')),
    multipleStatements: true
  });
  try {
    const sql = await readFile(
      path.join(
        siteDirectory,
        'node_modules',
        ...owner.split('/'),
        'migrations',
        file
      ),
      'utf8'
    );
    const [results] = await connection.query(sql);
    const resultSets = Array.isArray(results) ? results : [];
    const contractRows = resultSets.filter(
      (result) =>
        Array.isArray(result) &&
        result.length > 0 &&
        typeof result[0] === 'object' &&
        result[0] !== null &&
        'ok' in result[0]
    );
    assert(
      contractRows.length === 1,
      `${owner} ${file} returned ${contractRows.length} oracle result sets, expected exactly one.`
    );
    const rows = contractRows[0];
    assert(
      rows?.length === 1,
      `${owner} ${file} did not return one oracle row.`
    );
    return rows[0];
  } finally {
    await connection.end();
  }
}

function consentContentHash({
  documentCode,
  versionLabel,
  locale,
  title,
  bodyHtml
}) {
  return createHash('sha256')
    .update(
      `carlinacms:consent-localized-snapshot:v1\n${JSON.stringify([
        documentCode,
        versionLabel,
        locale,
        title,
        bodyHtml
      ])}`,
      'utf8'
    )
    .digest('hex');
}

async function seedPublishedLegalDocuments() {
  if (!includesConsent) return;
  const createdAt = new Date('2026-08-01T12:00:00.000Z');
  const publishedV1 = new Date('2026-08-02T12:00:00.000Z');
  const publishedV2 = new Date('2026-08-03T12:00:00.000Z');
  const documentCode = 'verification-notice';
  await queryDatabase(
    `INSERT INTO consent_documents
      (id, code, kind, enabled, lock_version, created_at, updated_at)
     VALUES (?, ?, 'privacy-notice', TRUE, 1, ?, ?)`,
    ['verification-notice-document', documentCode, createdAt, createdAt]
  );
  for (const version of [
    {
      id: 'verification-notice-v1',
      versionLabel: 'v1',
      publishedAt: publishedV1,
      title: 'Verification notice version one',
      bodyHtml: '<p>Immutable verification notice version one.</p>'
    },
    {
      id: 'verification-notice-v2',
      versionLabel: 'v2',
      publishedAt: publishedV2,
      title: 'Verification notice version two',
      bodyHtml: '<p>Current verification notice version two.</p>'
    }
  ]) {
    await queryDatabase(
      `INSERT INTO consent_document_versions
        (id, document_id, version_label, state, effective_at, published_at,
         published_by, lock_version, created_at, updated_at)
       VALUES (?, ?, ?, 'published', ?, ?, 'packed-starter-verifier', 1, ?, ?)`,
      [
        version.id,
        'verification-notice-document',
        version.versionLabel,
        version.publishedAt,
        version.publishedAt,
        createdAt,
        createdAt
      ]
    );
    await queryDatabase(
      `INSERT INTO consent_document_localizations
        (id, version_id, locale, title, body_html, content_hash,
         lock_version, created_at, updated_at)
       VALUES (?, ?, 'en', ?, ?, ?, 1, ?, ?)`,
      [
        `${version.id}-en`,
        version.id,
        version.title,
        version.bodyHtml,
        consentContentHash({
          documentCode,
          versionLabel: version.versionLabel,
          locale: 'en',
          title: version.title,
          bodyHtml: version.bodyHtml
        }),
        createdAt,
        createdAt
      ]
    );
  }
  for (const document of [
    {
      id: 'booking-terms-document',
      localizationId: 'booking-terms-localization-en',
      code: 'terms-and-conditions',
      kind: 'terms',
      title: 'Booking terms and conditions',
      bodyHtml: '<p>Verification booking terms and conditions.</p>'
    },
    {
      id: 'booking-privacy-document',
      localizationId: 'booking-privacy-localization-en',
      code: 'privacy-policy',
      kind: 'privacy-notice',
      title: 'Booking privacy policy',
      bodyHtml: '<p>Verification booking privacy policy.</p>'
    }
  ]) {
    const versionId = `${document.id}-2026-08-01`;
    await queryDatabase(
      `INSERT INTO consent_documents
        (id, code, kind, enabled, lock_version, created_at, updated_at)
       VALUES (?, ?, ?, TRUE, 1, ?, ?)`,
      [document.id, document.code, document.kind, createdAt, createdAt]
    );
    await queryDatabase(
      `INSERT INTO consent_document_versions
        (id, document_id, version_label, state, effective_at, published_at,
         published_by, lock_version, created_at, updated_at)
       VALUES (?, ?, '2026-08-01', 'published', ?, ?, 'packed-starter-verifier', 1, ?, ?)`,
      [versionId, document.id, publishedV2, publishedV2, createdAt, createdAt]
    );
    await queryDatabase(
      `INSERT INTO consent_document_localizations
        (id, version_id, locale, title, body_html, content_hash,
         lock_version, created_at, updated_at)
       VALUES (?, ?, 'en', ?, ?, ?, 1, ?, ?)`,
      [
        document.localizationId,
        versionId,
        document.title,
        document.bodyHtml,
        consentContentHash({
          documentCode: document.code,
          versionLabel: '2026-08-01',
          locale: 'en',
          title: document.title,
          bodyHtml: document.bodyHtml
        }),
        createdAt,
        createdAt
      ]
    );
  }
}

async function applyAndAdoptMigrations() {
  const env = { DATABASE_URL: database.url, ALLOW_CONTENT_FALLBACK: 'false' };
  if (isCombined) {
    const altchaAdoptionOracle = await queryInstalledMigrationOracle(
      '@carlinacms/integration-altcha',
      '0001-altcha-challenge-ledger.adoption-postflight.sql'
    );
    assert(
      Number(altchaAdoptionOracle.ok) === 1,
      `Generated ALTCHA schema fails the installed v1 adoption oracle: ${JSON.stringify(altchaAdoptionOracle)}`
    );
  }
  if (includesBooking) {
    // The newest migration's check covers every earlier one.
    const { migrations } = await readJson(
      path.join(
        siteDirectory,
        'node_modules/@carlinacms/module-booking/migrations/manifest.json'
      )
    );
    const bookingAdoptionOracle = await queryInstalledMigrationOracle(
      '@carlinacms/module-booking',
      path.basename(migrations.at(-1).adoption.postflight.file)
    );
    assert(
      Number(bookingAdoptionOracle.ok) === 1,
      `Generated Booking schema fails the installed v${adoptedBookingSchemaVersion} adoption oracle: ${JSON.stringify(bookingAdoptionOracle)}`
    );
  }
  if (includesPayments) {
    const paymentsAdoptionOracle = await queryInstalledMigrationOracle(
      '@carlinacms/module-payments',
      '0003-reconciliation-fingerprint.adoption-postflight.sql'
    );
    assert(
      Number(paymentsAdoptionOracle.ok) === 1,
      `Generated Payments schema fails the installed v3 adoption oracle: ${JSON.stringify(paymentsAdoptionOracle)}`
    );
  }
  if (includesCalendar) {
    const calendarAdoptionOracle = await queryInstalledMigrationOracle(
      '@carlinacms/module-calendar',
      '0002-publication-range-evidence.adoption-postflight.sql'
    );
    assert(
      Number(calendarAdoptionOracle.ok) === 1,
      `Generated Calendar schema fails the installed v2 adoption oracle: ${JSON.stringify(calendarAdoptionOracle)}`
    );
  }
  const adoptionManifest = await readJson(
    path.join(siteDirectory, 'carlinacms.schema.json')
  );
  const adoptedMigrationIds = Object.entries(adoptionManifest.owners ?? {})
    .filter(([, owner]) => owner?.mode === 'site-history')
    .flatMap(([, owner]) => owner.adoptedMigrations ?? []);
  assert(
    adoptedMigrationIds.length === expectedAdoptionMigrationCount,
    `Generated site adoption manifest contains ${adoptedMigrationIds.length} migrations, expected ${expectedAdoptionMigrationCount}.`
  );
  assert(
    new Set(adoptedMigrationIds).size === adoptedMigrationIds.length,
    'Generated site adoption manifest contains duplicate migration identities.'
  );
  assert(
    JSON.stringify(
      adoptionManifest.owners['@carlinacms/sveltekit']?.adoptedMigrations
    ) === JSON.stringify(sveltekitMigrationIds),
    'Generated site adoption manifest does not declare the exact SvelteKit prerequisite chain.'
  );
  assert(
    JSON.stringify(
      adoptionManifest.owners['@carlinacms/module-crm']?.adoptedMigrations
    ) === JSON.stringify(crmMigrationIds),
    'Generated site adoption manifest does not declare the exact CRM migration chain.'
  );
  if (includesConsent) {
    assert(
      JSON.stringify(
        adoptionManifest.owners['@carlinacms/module-consent']?.adoptedMigrations
      ) === JSON.stringify(consentMigrationIds),
      'Generated site adoption manifest does not declare the exact Consent migration chain.'
    );
  }
  if (isCombined) {
    assert(
      JSON.stringify(
        adoptionManifest.owners['@carlinacms/integration-altcha']
          ?.adoptedMigrations
      ) === JSON.stringify(altchaMigrationIds),
      'Generated site adoption manifest does not declare ALTCHA:0001.'
    );
  }
  if (includesPayments) {
    assert(
      JSON.stringify(
        adoptionManifest.owners['@carlinacms/module-payments']
          ?.adoptedMigrations
      ) === JSON.stringify(paymentsMigrationIds),
      'Generated site adoption manifest does not declare the exact Payments migration chain.'
    );
  }
  if (includesCalendar) {
    assert(
      JSON.stringify(
        adoptionManifest.owners['@carlinacms/module-calendar']
          ?.adoptedMigrations
      ) === JSON.stringify(calendarMigrationIds),
      'Generated site adoption manifest does not declare Calendar:0001-0002.'
    );
  }
  for (const owner of Object.keys(adoptionManifest.owners ?? {})) {
    const ownerManifest = await readJson(
      path.join(
        siteDirectory,
        'node_modules',
        ...owner.split('/'),
        'migrations/manifest.json'
      )
    );
    const installedMigrationIds = new Set(
      ownerManifest.migrations.map((migration) => migration.id)
    );
    for (const id of adoptionManifest.owners[owner].adoptedMigrations ?? []) {
      assert(
        installedMigrationIds.has(id),
        `Generated site adoption identity ${id} is absent from the installed package manifest.`
      );
    }
  }
  const ids = adoptedMigrationIds.join(',');
  await pnpm(
    [
      'exec',
      'carlinacms',
      'migrate',
      'plan',
      '--direction',
      'adopt',
      '--ids',
      ids
    ],
    siteDirectory,
    { env }
  );
  const planPath = path.join(siteDirectory, 'carlinacms-migration-plan.json');
  const plan = await readJson(planPath);
  assert(
    plan.direction === 'adopt',
    'Generated package migration plan is not an adoption plan.'
  );
  assert(
    JSON.stringify(
      plan.migrations
        .map((migration) => migration.id)
        .slice()
        .sort()
    ) === JSON.stringify(adoptedMigrationIds.slice().sort()),
    'Generated package adoption plan does not contain exactly the identities declared by the installed site manifest.'
  );
  const planIds = plan.migrations.map((migration) => migration.id);
  assert(
    planIds.indexOf('@carlinacms/sveltekit:0001') <
      planIds.indexOf('@carlinacms/module-crm:0001'),
    'Generated package adoption plan did not order the SvelteKit prerequisite before CRM:0001.'
  );
  if (includesConsent) {
    assert(
      planIds.indexOf('@carlinacms/sveltekit:0001') <
        planIds.indexOf('@carlinacms/module-consent:0001'),
      'Generated package adoption plan did not order the SvelteKit prerequisite before Consent:0001.'
    );
  }
  if (includesBooking) {
    assert(
      planIds.indexOf('@carlinacms/sveltekit:0001') <
        planIds.indexOf('@carlinacms/module-booking:0001'),
      'Generated package adoption plan did not order the SvelteKit prerequisite before Booking:0001.'
    );
    assert(
      planIds.indexOf('@carlinacms/module-booking:0001') <
        planIds.indexOf('@carlinacms/module-booking:0002'),
      'Generated package adoption plan did not order Booking:0001 before Booking:0002.'
    );
    assert(
      planIds.indexOf('@carlinacms/module-booking:0002') <
        planIds.indexOf('@carlinacms/module-booking:0003'),
      'Generated package adoption plan did not order Booking:0002 before Booking:0003.'
    );
    assert(
      planIds.indexOf('@carlinacms/module-booking:0003') <
        planIds.indexOf('@carlinacms/module-booking:0004'),
      'Generated package adoption plan did not order Booking:0003 before Booking:0004.'
    );
    assert(
      planIds.indexOf('@carlinacms/module-booking:0004') <
        planIds.indexOf('@carlinacms/module-booking:0005'),
      'Generated package adoption plan did not order Booking:0004 before Booking:0005.'
    );
    assert(
      planIds.indexOf('@carlinacms/module-booking:0005') <
        planIds.indexOf('@carlinacms/module-booking:0006'),
      'Generated package adoption plan did not order Booking:0005 before Booking:0006.'
    );
    assert(
      planIds.indexOf('@carlinacms/module-booking:0006') <
        planIds.indexOf('@carlinacms/module-booking:0007'),
      'Generated package adoption plan did not order Booking:0006 before Booking:0007.'
    );
    assert(
      planIds.indexOf('@carlinacms/module-booking:0007') <
        planIds.indexOf('@carlinacms/module-booking:0008'),
      'Generated package adoption plan did not order Booking:0007 before Booking:0008.'
    );
    assert(
      planIds.indexOf('@carlinacms/module-booking:0008') <
        planIds.indexOf('@carlinacms/module-booking:0009'),
      'Generated package adoption plan did not order Booking:0008 before Booking:0009.'
    );
    assert(
      planIds.indexOf('@carlinacms/module-booking:0009') <
        planIds.indexOf('@carlinacms/module-booking:0010'),
      'Generated package adoption plan did not order Booking:0009 before Booking:0010.'
    );
    assert(
      planIds.indexOf('@carlinacms/module-booking:0010') <
        planIds.indexOf('@carlinacms/module-booking:0011'),
      'Generated package adoption plan did not order Booking:0010 before Booking:0011.'
    );
    assert(
      planIds.indexOf('@carlinacms/module-booking:0011') <
        planIds.indexOf('@carlinacms/module-booking:0012'),
      'Generated package adoption plan did not order Booking:0011 before Booking:0012.'
    );
    assert(
      planIds.indexOf('@carlinacms/module-booking:0012') <
        planIds.indexOf('@carlinacms/module-booking:0013'),
      'Generated package adoption plan did not order Booking:0012 before Booking:0013.'
    );
    assert(
      planIds.indexOf('@carlinacms/module-booking:0013') <
        planIds.indexOf('@carlinacms/module-booking:0014'),
      'Generated package adoption plan did not order Booking:0013 before Booking:0014.'
    );
    assert(
      planIds.indexOf('@carlinacms/module-booking:0014') <
        planIds.indexOf('@carlinacms/module-booking:0015'),
      'Generated package adoption plan did not order Booking:0014 before Booking:0015.'
    );
  }
  if (includesPayments) {
    assert(
      planIds.indexOf('@carlinacms/sveltekit:0001') <
        planIds.indexOf('@carlinacms/module-payments:0001'),
      'Generated package adoption plan did not order the SvelteKit prerequisite before Payments:0001.'
    );
    assert(
      planIds.indexOf('@carlinacms/module-payments:0001') <
        planIds.indexOf('@carlinacms/module-payments:0002') &&
        planIds.indexOf('@carlinacms/module-payments:0002') <
          planIds.indexOf('@carlinacms/module-payments:0003'),
      'Generated package adoption plan did not preserve the Payments 0001-0003 dependency order.'
    );
  }
  if (includesCalendar) {
    assert(
      planIds.indexOf('@carlinacms/sveltekit:0001') <
        planIds.indexOf('@carlinacms/module-calendar:0001') &&
        planIds.indexOf('@carlinacms/module-calendar:0001') <
          planIds.indexOf('@carlinacms/module-calendar:0002'),
      'Generated package adoption plan did not preserve the Calendar prerequisite and 0001-0002 order.'
    );
  }
  const completedAt = new Date().toISOString();
  await pnpm(
    [
      'exec',
      'carlinacms',
      'migrate',
      'backup-receipt',
      '--plan',
      'carlinacms-migration-plan.json',
      '--provider',
      'disposable-mariadb-verifier',
      '--reference',
      database.backupReference,
      '--completed-at',
      completedAt,
      '--verified-at',
      completedAt,
      '--restorable'
    ],
    siteDirectory,
    { env }
  );
  await pnpm(
    [
      'exec',
      'carlinacms',
      'migrate',
      'execute',
      '--plan',
      'carlinacms-migration-plan.json',
      '--backup-receipt',
      'carlinacms-backup-receipt.json',
      '--approve',
      plan.approvalDigest
    ],
    siteDirectory,
    { env }
  );
  const rows = await queryDatabase(
    'SELECT id, owner, package_version AS packageVersion, checksum FROM carlinacms_migrations ORDER BY id'
  );
  assert(
    rows.length === adoptedMigrationIds.length,
    `Package ledger contains ${rows.length} records, expected ${adoptedMigrationIds.length}.`
  );
  assert(
    JSON.stringify(rows.map((row) => row.id)) ===
      JSON.stringify(adoptedMigrationIds.slice().sort()),
    'Package ledger identities are incomplete, reordered, or unexpected.'
  );
  assert(
    new Set(rows.map((row) => row.id)).size === rows.length,
    'Package ledger contains duplicate identities.'
  );
  const crmRows = rows.filter((row) => row.owner === '@carlinacms/module-crm');
  assert(
    crmRows.length === crmMigrationIds.length,
    `CRM package ledger contains ${crmRows.length} records, expected six.`
  );
  assert(
    JSON.stringify(crmRows.map((row) => row.id)) ===
      JSON.stringify(crmMigrationIds),
    'CRM package ledger identities are incomplete or reordered.'
  );
  const installedManifest = await readJson(
    path.join(
      siteDirectory,
      'node_modules/@carlinacms/module-crm/migrations/manifest.json'
    )
  );
  const expectedChecksums = new Map(
    installedManifest.migrations.map((item) => [item.id, item.checksum])
  );
  for (const row of crmRows)
    assert(
      row.checksum === expectedChecksums.get(row.id),
      `Ledger checksum drifted for ${row.id}.`
    );
  if (includesConsent) {
    const consentRows = rows.filter(
      (row) => row.owner === '@carlinacms/module-consent'
    );
    const consentManifest = await readJson(
      path.join(
        siteDirectory,
        'node_modules/@carlinacms/module-consent/migrations/manifest.json'
      )
    );
    const installedConsentMigrationIds = consentManifest.migrations.map(
      (item) => item.id
    );
    assert(
      JSON.stringify(installedConsentMigrationIds) ===
        JSON.stringify(consentMigrationIds),
      'Installed Consent manifest migrations differ from the expected v8 chain.'
    );
    assert(
      consentRows.length === installedConsentMigrationIds.length,
      `Consent package ledger contains ${consentRows.length} records, expected ${installedConsentMigrationIds.length}.`
    );
    assert(
      JSON.stringify(consentRows.map((row) => row.id)) ===
        JSON.stringify(installedConsentMigrationIds),
      'Consent package ledger identities are incomplete or reordered.'
    );
    const consentChecksums = new Map(
      consentManifest.migrations.map((item) => [item.id, item.checksum])
    );
    for (const row of consentRows)
      assert(
        row.checksum === consentChecksums.get(row.id),
        `Ledger checksum drifted for ${row.id}.`
      );
  }
  if (isCombined) {
    const altchaRows = rows.filter(
      (row) => row.owner === '@carlinacms/integration-altcha'
    );
    const altchaManifest = await readJson(
      path.join(
        siteDirectory,
        'node_modules/@carlinacms/integration-altcha/migrations/manifest.json'
      )
    );
    assert(
      altchaManifest.schemaVersion === 1,
      'Installed ALTCHA migration manifest is not schema version 1.'
    );
    assert(
      JSON.stringify(altchaRows.map((row) => row.id)) ===
        JSON.stringify(altchaMigrationIds),
      'ALTCHA package ledger identity is missing or unexpected.'
    );
    const altchaChecksums = new Map(
      altchaManifest.migrations.map((item) => [item.id, item.checksum])
    );
    for (const row of altchaRows)
      assert(
        row.checksum === altchaChecksums.get(row.id),
        `Ledger checksum drifted for ${row.id}.`
      );
    const altchaTables = await queryDatabase(
      "SELECT table_name AS tableName FROM information_schema.tables WHERE table_schema = ? AND table_name LIKE 'altcha_%' ORDER BY BINARY table_name",
      [database.name]
    );
    assert(
      JSON.stringify(altchaTables.map((row) => row.tableName)) ===
        JSON.stringify(expectedAltchaTables),
      `Generated ALTCHA schema tables differ from the exact v1 package contract: ${altchaTables.map((row) => row.tableName).join(', ')}`
    );
  }
  if (includesBooking) {
    const bookingRows = rows.filter(
      (row) => row.owner === '@carlinacms/module-booking'
    );
    const bookingManifest = await readJson(
      path.join(
        siteDirectory,
        'node_modules/@carlinacms/module-booking/migrations/manifest.json'
      )
    );
    assert(
      bookingManifest.schemaVersion === installedBookingSchemaVersion,
      `Installed Booking migration manifest is not schema version ${installedBookingSchemaVersion}.`
    );
    const installedManifestMigrationIds = bookingManifest.migrations.map(
      (item) => item.id
    );
    assert(
      JSON.stringify(installedManifestMigrationIds) ===
        JSON.stringify(installedBookingMigrationIds),
      `Installed Booking migration manifest does not contain exactly the v1-v${installedBookingSchemaVersion} chain.`
    );
    assert(
      bookingRows.length === bookingMigrationIds.length,
      `Booking package ledger contains ${bookingRows.length} records, expected ${bookingMigrationIds.length} for adopted v${adoptedBookingSchemaVersion}.`
    );
    assert(
      JSON.stringify(bookingRows.map((row) => row.id)) ===
        JSON.stringify(bookingMigrationIds),
      `Booking package ledger identities are incomplete or reordered for adopted v${adoptedBookingSchemaVersion}.`
    );
    const bookingChecksums = new Map(
      bookingManifest.migrations.map((item) => [item.id, item.checksum])
    );
    for (const row of bookingRows)
      assert(
        row.checksum === bookingChecksums.get(row.id),
        `Ledger checksum drifted for ${row.id}.`
      );
  }
  if (includesPayments) {
    const paymentsRows = rows.filter(
      (row) => row.owner === '@carlinacms/module-payments'
    );
    const paymentsManifest = await readJson(
      path.join(
        siteDirectory,
        'node_modules/@carlinacms/module-payments/migrations/manifest.json'
      )
    );
    assert(
      paymentsManifest.schemaVersion === 3,
      'Installed Payments migration manifest is not schema version 3.'
    );
    assert(
      JSON.stringify(paymentsManifest.migrations.map((item) => item.id)) ===
        JSON.stringify(paymentsMigrationIds),
      'Installed Payments migration manifest does not contain exactly the v1-v3 chain.'
    );
    assert(
      JSON.stringify(paymentsRows.map((row) => row.id)) ===
        JSON.stringify(paymentsMigrationIds),
      'Payments package ledger identities are incomplete or reordered.'
    );
    const paymentsChecksums = new Map(
      paymentsManifest.migrations.map((item) => [item.id, item.checksum])
    );
    for (const row of paymentsRows)
      assert(
        row.checksum === paymentsChecksums.get(row.id),
        `Ledger checksum drifted for ${row.id}.`
      );
  }
  if (includesCalendar) {
    const calendarRows = rows.filter(
      (row) => row.owner === '@carlinacms/module-calendar'
    );
    const calendarManifest = await readJson(
      path.join(
        siteDirectory,
        'node_modules/@carlinacms/module-calendar/migrations/manifest.json'
      )
    );
    assert(
      calendarManifest.schemaVersion === 2,
      'Installed Calendar migration manifest is not schema version 2.'
    );
    assert(
      JSON.stringify(calendarRows.map((row) => row.id)) ===
        JSON.stringify(calendarMigrationIds),
      'Calendar package ledger identity is missing or unexpected.'
    );
    const calendarChecksums = new Map(
      calendarManifest.migrations.map((item) => [item.id, item.checksum])
    );
    for (const row of calendarRows)
      assert(
        row.checksum === calendarChecksums.get(row.id),
        `Ledger checksum drifted for ${row.id}.`
      );
  }
  const tables = await queryDatabase(
    "SELECT table_name AS tableName FROM information_schema.tables WHERE table_schema = ? AND table_name LIKE 'crm_%' ORDER BY BINARY table_name",
    [database.name]
  );
  assert(
    JSON.stringify(tables.map((row) => row.tableName)) ===
      JSON.stringify(expectedCrmTables.slice().sort(compareBinary)),
    `Generated CRM schema tables differ from the exact package contract: ${tables.map((row) => row.tableName).join(', ')}`
  );
  if (includesConsent) {
    const consentTables = await queryDatabase(
      "SELECT table_name AS tableName FROM information_schema.tables WHERE table_schema = ? AND table_name LIKE 'consent_%' ORDER BY BINARY table_name",
      [database.name]
    );
    assert(
      JSON.stringify(consentTables.map((row) => row.tableName)) ===
        JSON.stringify(expectedConsentTables.slice().sort(compareBinary)),
      `Generated Consent schema tables differ from the exact package contract: ${consentTables.map((row) => row.tableName).join(', ')}`
    );
  }
  const {
    assertBookingSchemaShape,
    assertPaymentsSchemaShape,
    assertCalendarSchemaShape
  } = createSchemaVerification({
    adoptedBookingSchemaVersion,
    assert,
    compareBinary,
    database,
    expectedBookingChecks,
    expectedBookingColumns,
    expectedBookingCommunicationDispatchColumnSignature,
    expectedBookingCompletionProofColumnSignature,
    expectedBookingForeignKeys,
    expectedBookingIndexes,
    expectedBookingTables,
    expectedPaymentsChecks,
    expectedPaymentsColumns,
    expectedPaymentsForeignKeys,
    expectedPaymentsIndexes,
    includesConsent,
    queryDatabase
  });
  if (includesBooking) await assertBookingSchemaShape();
  if (includesPayments) await assertPaymentsSchemaShape();
  if (includesCalendar) await assertCalendarSchemaShape();
  if (includesCalendar) {
    const calendarTables = await queryDatabase(
      "SELECT table_name AS tableName FROM information_schema.tables WHERE table_schema = ? AND table_name LIKE 'calendar_%' ORDER BY BINARY table_name",
      [database.name]
    );
    assert(
      JSON.stringify(calendarTables.map((row) => row.tableName)) ===
        JSON.stringify([
          'calendar_command_receipts',
          'calendar_connections',
          'calendar_events',
          'calendar_publications',
          'calendar_sync_states',
          'calendar_transition_audits'
        ]),
      `Generated Calendar schema tables differ from the exact v2 package contract: ${calendarTables.map((row) => row.tableName).join(', ')}`
    );
  }
  const duplicates = await queryDatabase(
    'SELECT id, COUNT(*) AS count FROM carlinacms_migrations GROUP BY id HAVING count > 1'
  );
  assert(duplicates.length === 0, 'Migration ledger contains duplicate rows.');
}

/**
 * Seed the active Booking aggregate through the public admin service. The
 * generated starter deliberately has no permanent admin fixture surface, so
 * the verifier writes a bounded, disposable TypeScript harness into its
 * temporary site and removes it with the rest of the verification directory.
 */
async function seedPublishedBookingConfiguration() {
  if (!isCombined) return undefined;
  // Keep the harness inside the generated installation so bare package imports
  // resolve from that installation's packed node_modules rather than from the
  // verifier repository or the temporary parent directory.
  const seedScript = path.join(siteDirectory, 'seed-booking-public-fixture.ts');
  await writeFile(
    seedScript,
    `
import { randomUUID } from 'node:crypto';
import { pool } from '@carlinacms/sveltekit/server/db';
import { createBookingAdminService } from '@carlinacms/module-booking/server/service';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import { getSiteDatabase } from './src/lib/site/server/site-database.ts';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('The Booking fixture requires DATABASE_URL.');
if (!pool) throw new Error('The generated Booking database pool is unavailable.');
const database = getSiteDatabase() as unknown as BookingDatabase;
const actor = Object.freeze({
  userId: 'packed-starter-seed',
  ipAddress: '127.0.0.1',
  surface: 'admin' as const
});
const service = createBookingAdminService({
  database,
  idFactory: { next: randomUUID }
});

const requireSuccess = (result: unknown, label: string) => {
  if (!result || typeof result !== 'object' || !('ok' in result) || result.ok !== true) {
    throw new Error(\`Booking fixture \${label} failed.\`);
  }
  return result;
};

try {
  const resourceResult = requireSuccess(await service.createResource({
    code: 'packed-starter-booking',
    label: 'Packed starter Booking verification',
    timezone: 'Europe/Warsaw',
    currency: 'PLN'
  }, 'packed-starter-resource', actor), 'resource creation');
  const resourceId = resourceResult.data.id;
  const pricingDraft = requireSuccess(await service.createPricingPlanDraft({
    resourceId,
    label: 'Packed starter no-payment pricing',
    currency: 'PLN'
  }, 'packed-starter-pricing-draft', actor), 'pricing draft creation');
  const pricingRules = requireSuccess(await service.replacePricingPlanRules({
    planId: pricingDraft.data.id,
    lockVersion: pricingDraft.data.version,
    rules: [
      { kind: 'nightly-base', priority: 0, rateMinor: 10000 },
      { kind: 'cleaning-fee', priority: 0, basis: 'per-stay', amountMinor: 5000 }
    ]
  }, 'packed-starter-pricing-rules', actor), 'pricing rule replacement');
  requireSuccess(await service.publishPricingPlan({
    planId: pricingDraft.data.id,
    lockVersion: pricingRules.data.version
  }, 'packed-starter-pricing-publish', actor), 'pricing publication');
  const policyDraft = requireSuccess(await service.createReservationPolicyDraft({
    resourceId,
    label: '${isStripeCheckout ? 'Packed starter deposit reservation policy' : 'Packed starter no-payment reservation policy'}',
    deposit: ${
      isStripeCheckout
        ? "{ mode: 'fixed-minor', amountMinor: 5000, dueWithinHours: 1 }"
        : "{ mode: 'none' }"
    },
    balanceDue: { mode: 'on-arrival' },
    cancellation: { mode: 'non-refundable' }
  }, 'packed-starter-policy-draft', actor), 'reservation policy creation');
  requireSuccess(await service.publishReservationPolicy({
    policyId: policyDraft.data.id,
    lockVersion: policyDraft.data.lockVersion
  }, 'packed-starter-policy-publish', actor), 'reservation policy publication');
  process.stdout.write(JSON.stringify({ resourceId }));
} finally {
  await pool.end();
}
`,
    'utf8'
  );
  const result = await pnpm(['exec', 'tsx', seedScript], siteDirectory, {
    capture: true,
    env: { DATABASE_URL: database.url }
  });
  let fixture;
  try {
    fixture = JSON.parse(result.stdout.trim());
  } catch {
    fail('Booking fixture did not return valid JSON.');
  }
  assert(
    fixture &&
      typeof fixture.resourceId === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
        fixture.resourceId
      ),
    'Booking fixture did not return a UUID resource identifier.'
  );
  return Object.freeze({ resourceId: fixture.resourceId });
}

/** Disposable runtime-only Stripe transport: never ships with the profile. */
async function writeStripeVerifierPreload() {
  const preload = path.join(
    verificationDirectory,
    'stripe-verifier-preload.cjs'
  );
  await writeFile(
    preload,
    String.raw`
const { EventEmitter } = require('node:events');
const https = require('node:https');
const querystring = require('node:querystring');
const sessions = new Map();
const fail = (message) => new Error('Packed Stripe verifier rejected transport: ' + message);
const response = (request, value) => {
  const stream = new EventEmitter();
  stream.statusCode = 200;
  stream.headers = { 'content-type': 'application/json', 'request-id': 'req_packed_verifier' };
  stream.complete = true;
  stream.setEncoding = () => {};
  request.emit('response', stream);
  setImmediate(() => {
    stream.emit('data', JSON.stringify(value));
    stream.emit('end');
  });
};
https.request = function patchedStripeRequest(options, ...rest) {
  const host = options && (options.host || options.hostname);
  if (host !== 'api.stripe.com'
    || (options.protocol !== undefined && options.protocol !== 'https:')
    || (options.port !== undefined && String(options.port) !== '443')) {
    throw fail('unexpected HTTPS destination');
  }
  const request = new EventEmitter();
  if (typeof rest[0] === 'function') request.once('response', rest[0]);
  const chunks = [];
  request.setTimeout = () => request;
  request.write = (chunk) => { chunks.push(Buffer.from(chunk)); return true; };
  request.destroy = (cause) => request.emit('error', cause);
  request.end = (chunk) => {
    if (chunk) chunks.push(Buffer.from(chunk));
    setImmediate(() => {
      try {
        const headers = Object.fromEntries(Object.entries(options.headers || {}).map(([key, value]) => [key.toLowerCase(), String(value)]));
        if (headers['stripe-version'] !== '2026-12-16.endive') throw fail('missing pinned Stripe-Version');
        if (options.path === '/v1/checkout/sessions' && options.method === 'POST') {
          if (headers.authorization !== 'Bearer rk_test_verifier'
            || headers['content-type'] !== 'application/x-www-form-urlencoded'
            || !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(headers['idempotency-key'] || '')) {
            throw fail('missing Checkout Session create headers');
          }
          const fields = querystring.parse(Buffer.concat(chunks).toString('utf8'));
          const required = [
            'mode', 'line_items[0][price_data][currency]', 'line_items[0][price_data][unit_amount]',
            'line_items[0][price_data][product_data][name]', 'line_items[0][quantity]',
            'expires_at', 'client_reference_id', 'success_url', 'cancel_url',
            'metadata[carlinacms_attempt_id]', 'metadata[carlinacms_correlation_id]', 'metadata[carlinacms_obligation_id]',
            'payment_intent_data[metadata][carlinacms_attempt_id]',
            'payment_intent_data[metadata][carlinacms_correlation_id]',
            'payment_intent_data[metadata][carlinacms_obligation_id]'
          ];
          if (Object.keys(fields).length !== required.length
            || Object.keys(fields).some((key) => !required.includes(key))
            || required.some((key) => typeof fields[key] !== 'string')
            || fields.mode !== 'payment'
            || fields['line_items[0][price_data][currency]'] !== 'pln'
            || fields['line_items[0][price_data][unit_amount]'] !== '5000'
            || fields['line_items[0][price_data][product_data][name]'] !== 'Reservation payment'
            || fields['line_items[0][quantity]'] !== '1'
            || !/^[1-9][0-9]*$/u.test(fields.expires_at)
            || Number(fields.expires_at) <= Math.floor(Date.now() / 1000)
            || !/^cc_[A-Za-z0-9_-]+$/u.test(fields.client_reference_id)
            || fields.success_url !== 'https://example.invalid/booking/payment/complete'
            || fields.cancel_url !== 'https://example.invalid/booking/payment/cancel'
            || fields['payment_intent_data[metadata][carlinacms_attempt_id]'] !== fields['metadata[carlinacms_attempt_id]']
            || fields['payment_intent_data[metadata][carlinacms_correlation_id]'] !== fields['metadata[carlinacms_correlation_id]']
            || fields['payment_intent_data[metadata][carlinacms_obligation_id]'] !== fields['metadata[carlinacms_obligation_id]']) {
            throw fail('invalid Checkout Session create payload');
          }
          const id = 'cs_test_packed_verifier';
          const metadata = {
            carlinacms_attempt_id: fields['metadata[carlinacms_attempt_id]'],
            carlinacms_correlation_id: fields['metadata[carlinacms_correlation_id]'],
            carlinacms_obligation_id: fields['metadata[carlinacms_obligation_id]']
          };
          const session = {
            id, object: 'checkout.session', mode: 'payment', livemode: false,
            amount_total: Number(fields['line_items[0][price_data][unit_amount]']),
            currency: fields['line_items[0][price_data][currency]'],
            client_reference_id: fields.client_reference_id, metadata,
            expires_at: Number(fields.expires_at), status: 'open',
            url: 'https://checkout.stripe.com/c/pay/' + id,
            success_url: fields.success_url, cancel_url: fields.cancel_url
          };
          sessions.set(id, session);
          response(request, session);
          return;
        }
        if (options.method === 'GET' && /^\/v1\/checkout\/sessions\/cs_test_packed_verifier$/u.test(options.path)) {
          const session = sessions.get('cs_test_packed_verifier');
          if (!session) throw fail('unknown Checkout Session retrieve');
          response(request, session);
          return;
        }
        throw fail('unexpected Stripe API path');
      } catch (cause) { request.emit('error', cause); }
    });
  };
  process.nextTick(() => request.emit('socket', { connecting: false }));
  return request;
};
`,
    'utf8'
  );
  return preload;
}

try {
  await assertSecretFailureRedaction();
  verificationDirectory = await mkdtemp(
    path.join(tmpdir(), 'carlinacms-crm-starter-verification-')
  );
  assertUnderTemp(verificationDirectory);
  const manifest = await createPackedArtifacts();
  const packedCli = await extractCli(manifest);
  const cliEntry = packedCli.entry;
  siteDirectory = path.join(verificationDirectory, 'crm-site');
  const equalsSite = path.join(verificationDirectory, 'crm-equals-site');
  const defaultSite = path.join(verificationDirectory, 'default-site');
  await createViaCli(cliEntry, siteDirectory, '--with');
  await createViaCli(cliEntry, equalsSite, '--with=');
  await createViaCli(cliEntry, defaultSite, '--with', false);
  const { assertDefaultAndOverlaySources } = createSourceVerification({
    adoptedBookingSchemaVersion,
    altchaMigrationIds,
    assert,
    bookingMigrationIds,
    calendarMigrationIds,
    consentMigrationIds,
    creationFeature,
    crmMigrationIds,
    directorySnapshot,
    expectedCrmSourceFiles,
    includesBooking,
    includesCalendar,
    includesConsent,
    includesPayments,
    isCombined,
    isStripeCheckout,
    pathExists,
    paymentsMigrationIds,
    readJson,
    siteDirectory,
    sveltekitMigrationIds,
    verificationDirectory
  });
  await assertDefaultAndOverlaySources(manifest, packedCli.packageRoot);
  await installTarballs(manifest);
  await runGeneratedGates();
  await scanClientOutput();
  if (externalDatabaseUrl) await useExternalDisposableDatabase();
  else await startMariaDb();
  const databaseEnvironment = {
    DATABASE_URL: database.url,
    ALLOW_CONTENT_FALLBACK: 'false'
  };
  await pnpm(['db:migrate'], siteDirectory, {
    capture: true,
    env: databaseEnvironment
  });
  await pnpm(['db:seed'], siteDirectory, { env: databaseEnvironment });
  await runGeneratedGates(database.url);
  await applyAndAdoptMigrations();
  await seedPublishedLegalDocuments();
  bookingPublicFixture = await seedPublishedBookingConfiguration();
  const { assertPublicAndPrivateBoundaries, exerciseAuthenticatedCrmPath } =
    createPublicVerification({
      assert,
      bookingPublicFixture,
      compareBinary,
      consentContentHash,
      database,
      includesBooking,
      includesCalendar,
      includesConsent,
      includesPayments,
      isCombined,
      isStripeCheckout,
      pnpm,
      queryDatabase,
      siteDirectory,
      verifyDevAdmin: (environment) =>
        verifyDevelopmentAdmin(siteDirectory, {
          mediaRoot: path.join(verificationDirectory, 'dev-media'),
          environment
        }),
      verifyWorkers,
      withServer
    });
  await assertPublicAndPrivateBoundaries();
  await exerciseAuthenticatedCrmPath();
  const [databaseServer] = await queryDatabase(
    'SELECT @@version AS version, @@version_comment AS versionComment'
  );
  const databaseServerLabel = [
    databaseServer?.versionComment,
    databaseServer?.version
  ]
    .filter((value) => typeof value === 'string' && value.length > 0)
    .join(' ');
  console.log(
    `Verified packed ${creationFeature} starter, ${databaseServerLabel || 'MySQL-compatible database'} adoption, health, and private directory boundaries.`
  );
} finally {
  if (containerName) {
    await run(
      'docker',
      ['rm', '-f', containerName],
      verificationDirectory ?? repositoryRoot,
      { capture: true }
    ).catch(() => undefined);
  }
  if (verificationDirectory) {
    assertUnderTemp(verificationDirectory);
    await rm(verificationDirectory, { recursive: true, force: true });
  }
}
