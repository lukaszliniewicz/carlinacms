import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { access, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConnection } from 'mysql2/promise';

const REPOSITORY_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);
const ENGINES = Object.freeze({
  mariadb: Object.freeze({
    // Fully qualified: podman refuses short names without a TTY prompt,
    // unless the image happens to be cached already.
    image: 'docker.io/library/mariadb:11.8',
    container: 'carlinacms-ci-mariadb'
  }),
  mysql: Object.freeze({
    image: 'docker.io/library/mysql:8.4',
    container: 'carlinacms-ci-mysql'
  })
});
const ENGINE_NAMES = Object.freeze(Object.keys(ENGINES));
const GROUPS = Object.freeze([
  'migrations',
  'booking',
  'payments',
  'privacy',
  'content'
]);
const ONLY_JOBS = Object.freeze([
  'platform',
  'packed',
  'expanded',
  'domains',
  'browser'
]);
const BETTER_AUTH_SECRET = 'ci-only-secret-that-is-at-least-32-characters';
const PING_SCRIPT =
  'if command -v mariadb-admin >/dev/null 2>&1; then ' +
  'mariadb-admin ping --protocol=tcp --host=127.0.0.1 --user=root --password=root --silent; ' +
  'else mysqladmin ping --protocol=tcp --host=127.0.0.1 --user=root --password=root --silent; fi';
const HOST_DATABASES = Object.freeze([
  ['test', 'test'],
  ['starter', 'starter_test'],
  ['crm', 'crm_starter_test'],
  ['browser', 'browser_test']
]);

const HELP = `Usage: node scripts/ci-local.mjs [options]

Run the hosted distribution CI jobs locally, using podman (or docker) for the
database containers. The checkout is assumed to be installed already.

Options:
  --only <list>          Comma-separated jobs: platform, packed, expanded,
                         domains, browser. Default: all of them.
  --engine <engine>      Only this engine (mariadb or mysql) for the expanded
                         and domains jobs. packed-consumer and browser
                         always use MariaDB 11.8, as in CI.
  --group <name>         Only this domain group: migrations, booking,
                         payments, privacy, content.
  --keep-databases       Leave the database containers running at the end.
  --jobs <n>             Maximum number of jobs running at once (default: 2).
  --help                 Show this help.

Examples:
  node scripts/ci-local.mjs
  node scripts/ci-local.mjs --only domains --engine mariadb --group migrations
  node scripts/ci-local.mjs --only platform,domains --jobs 1
  node scripts/ci-local.mjs --only browser`;

const activeChildren = new Set();
const results = new Map();
let interrupted = false;
let interruptSignal = null;
let keepDatabases = false;
let runtimeName = null;
let runDirectory = null;
let containers = [];
let semaphore = null;

function usageError(message) {
  const error = new Error(message);
  error.code = 'ERR_CI_USAGE';
  return error;
}

function interruptedError() {
  const error = new Error('Interrupted.');
  error.code = 'ERR_CI_INTERRUPTED';
  return error;
}

function isInterruptedError(error) {
  return error?.code === 'ERR_CI_INTERRUPTED';
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function scrub(text) {
  const clean = String(text ?? '')
    .replace(/\b(?:mysql|mariadb):\/\/[^\s'"<>]+/giu, '[redacted database URL]')
    .replace(
      /((?:PASSWORD|password|passwd|pwd)\s*[:=]\s*)\S+/gu,
      '$1[redacted]'
    )
    .replace(/(--password\s+)\S+/gu, '$1[redacted]');
  return clean.length > 1000 ? `${clean.slice(0, 1000)}...` : clean;
}

function parseArgs(args) {
  const options = {
    only: null,
    engine: null,
    group: null,
    jobs: 2,
    keepDatabases: false,
    help: false
  };
  const values = ['--only', '--engine', '--group', '--jobs'];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const [name, inlineValue] = arg.includes('=')
      ? arg.split(/=(.*)/su).slice(0, 2)
      : [arg, undefined];
    if (name === '--help' || name === '-h') {
      options.help = true;
    } else if (name === '--keep-databases') {
      if (inlineValue !== undefined)
        throw usageError('--keep-databases takes no value.');
      options.keepDatabases = true;
    } else if (values.includes(name)) {
      let value = inlineValue;
      if (value === undefined) {
        index += 1;
        value = args[index];
      }
      if (value === undefined || value === '')
        throw usageError(`${name} needs a value.`);
      if (name === '--only') options.only = value;
      if (name === '--engine') options.engine = value;
      if (name === '--group') options.group = value;
      if (name === '--jobs') options.jobs = value;
    } else {
      throw usageError(`Unknown option: ${arg}`);
    }
  }
  if (options.only !== null) {
    const list = options.only
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    if (list.length === 0) throw usageError('--only needs at least one job.');
    for (const item of list) {
      if (!ONLY_JOBS.includes(item))
        throw usageError(
          `--only jobs must be among: ${ONLY_JOBS.join(', ')}. Got: ${item}`
        );
    }
    options.only = [...new Set(list)];
  }
  if (options.engine !== null && !Object.hasOwn(ENGINES, options.engine)) {
    throw usageError(
      `--engine must be one of: ${ENGINE_NAMES.join(', ')}. Got: ${options.engine}`
    );
  }
  if (options.group !== null && !GROUPS.includes(options.group)) {
    throw usageError(
      `--group must be one of: ${GROUPS.join(', ')}. Got: ${options.group}`
    );
  }
  const jobs = Number(options.jobs);
  if (!Number.isInteger(jobs) || jobs < 1) {
    throw usageError(`--jobs must be a positive integer. Got: ${options.jobs}`);
  }
  options.jobs = jobs;
  return options;
}

function selectedJobs(options) {
  return new Set(options.only ?? ONLY_JOBS);
}

function selectedEngines(options) {
  return options.engine ? [options.engine] : [...ENGINE_NAMES];
}

function selectedGroups(options) {
  return options.group ? [options.group] : [...GROUPS];
}

class Semaphore {
  constructor(limit) {
    this.limit = limit;
    this.active = 0;
    this.waiters = [];
  }

  async acquire() {
    if (interrupted) throw interruptedError();
    if (this.active < this.limit) {
      this.active += 1;
      return;
    }
    await new Promise((resolve, reject) => {
      this.waiters.push({ resolve, reject });
    });
    if (interrupted) {
      this.release();
      throw interruptedError();
    }
  }

  release() {
    const next = this.waiters.shift();
    if (next && !interrupted) {
      next.resolve();
      return;
    }
    if (next) next.reject(interruptedError());
    this.active -= 1;
  }

  cancel() {
    const waiters = this.waiters.splice(0);
    for (const waiter of waiters) waiter.reject(interruptedError());
  }
}

function terminateChild(child, signal) {
  if (process.platform !== 'win32' && child.pid) {
    try {
      process.kill(-child.pid, signal);
      return;
    } catch (error) {
      if (error?.code !== 'ESRCH') {
        // Fall through and signal the child itself.
      }
    }
  }
  try {
    child.kill(signal);
  } catch {
    // The child has already gone.
  }
}

function handleSignal(signal) {
  if (interrupted) {
    for (const child of activeChildren) terminateChild(child, 'SIGKILL');
    process.exit(signal === 'SIGINT' ? 130 : 143);
  }
  interrupted = true;
  interruptSignal = signal;
  semaphore?.cancel();
  for (const child of activeChildren) terminateChild(child, 'SIGTERM');
}

function appendCapped(current, chunk) {
  const next = current + chunk;
  return next.length > 65_536 ? next.slice(-65_536) : next;
}

function runCapture(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: REPOSITORY_ROOT,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    activeChildren.add(child);
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      activeChildren.delete(child);
      callback(value);
    };
    child.stdout.on('data', (chunk) => {
      stdout = appendCapped(stdout, chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr = appendCapped(stderr, chunk);
    });
    child.once('error', (error) => {
      finish(reject, interrupted ? interruptedError() : error);
    });
    child.once('close', (code, signal) => {
      finish(resolve, { code, signal, stdout, stderr });
    });
  });
}

async function detectRuntime() {
  for (const candidate of ['podman', 'docker']) {
    try {
      const result = await runCapture(candidate, ['--version']);
      if (result.code === 0) return candidate;
    } catch {
      // Try the next candidate.
    }
  }
  throw new Error(
    'ci:local needs podman or docker to run the database containers.'
  );
}

async function containerRunning(name) {
  let result;
  try {
    result = await runCapture(runtimeName, [
      'inspect',
      '--format',
      '{{.State.Running}}',
      name
    ]);
  } catch {
    return null;
  }
  if (result.code !== 0) return null;
  return result.stdout.trim() === 'true';
}

async function containerPort(name) {
  let result;
  try {
    result = await runCapture(runtimeName, ['port', name, '3306/tcp']);
  } catch {
    return null;
  }
  if (result.code !== 0) return null;
  const lines = result.stdout
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean);
  const match = /:(\d+)$/u.exec(lines.at(-1) ?? '');
  return match ? Number(match[1]) : null;
}

async function readContainerPort(name) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (interrupted) throw interruptedError();
    const port = await containerPort(name);
    if (port) return port;
    await sleep(250);
  }
  return null;
}

function containerFailure(action, name, result) {
  const detail = scrub(result.stderr || result.stdout).trim();
  return new Error(
    `Could not ${action} ${name}${detail ? `: ${detail}` : '.'}`
  );
}

async function createContainer(engineKey) {
  const { image, container } = ENGINES[engineKey];
  const result = await runCapture(runtimeName, [
    'run',
    '-d',
    '--name',
    container,
    '-p',
    '127.0.0.1::3306',
    '-e',
    'MYSQL_ROOT_PASSWORD=root',
    '-e',
    'MYSQL_ROOT_HOST=%',
    '-e',
    'MARIADB_ROOT_PASSWORD=root',
    '-e',
    'MARIADB_ROOT_HOST=%',
    image
  ]);
  if (result.code !== 0) throw containerFailure('start', container, result);
}

async function waitForPing(engineKey) {
  const { container } = ENGINES[engineKey];
  const deadline = Date.now() + 5 * 60 * 1000;
  while (Date.now() < deadline) {
    if (interrupted) throw interruptedError();
    const result = await runCapture(runtimeName, [
      'exec',
      container,
      'sh',
      '-c',
      PING_SCRIPT
    ]);
    if (result.code === 0) return;
    if ((await containerRunning(container)) === false) {
      throw new Error(`${container} exited during startup.`);
    }
    await sleep(1000);
  }
  throw new Error(`${container} did not answer a ping within five minutes.`);
}

async function ensureContainer(engineKey) {
  const { image, container } = ENGINES[engineKey];
  if (!containers.includes(container)) containers.push(container);
  const running = await containerRunning(container);
  if (running === null) {
    console.log(`==> database ${engineKey}: starting ${image} as ${container}`);
    await createContainer(engineKey);
  } else if (!(await containerPort(container))) {
    console.log(
      `==> database ${engineKey}: recreating ${container} (no published 3306 port)`
    );
    const removed = await runCapture(runtimeName, ['rm', '-f', container]);
    if (removed.code !== 0)
      throw containerFailure('remove', container, removed);
    await createContainer(engineKey);
  } else if (running === false) {
    console.log(`==> database ${engineKey}: starting existing ${container}`);
    const result = await runCapture(runtimeName, ['start', container]);
    if (result.code !== 0) throw containerFailure('start', container, result);
  } else {
    console.log(`==> database ${engineKey}: reusing running ${container}`);
  }
  const port = await readContainerPort(container);
  if (!port)
    throw new Error(`Could not read the published port of ${container}.`);
  await waitForPing(engineKey);
  return port;
}

function databaseNeeds(engineKey, options) {
  const selected = selectedJobs(options);
  const engines = selectedEngines(options);
  const needs = { test: false, starter: false, crm: false, browser: false };
  if (selected.has('domains') && engines.includes(engineKey)) needs.test = true;
  if (selected.has('expanded') && engines.includes(engineKey)) needs.crm = true;
  if (selected.has('packed') && engineKey === 'mariadb') needs.starter = true;
  if (selected.has('browser') && engineKey === 'mariadb') needs.browser = true;
  return needs;
}

async function prepareEngine(engineKey, port, needs) {
  const statements = [];
  for (const [flag, database] of HOST_DATABASES) {
    if (!needs[flag]) continue;
    // Starter verifiers require a fresh empty schema, so a reused container
    // gets its disposable databases reset rather than merely created.
    statements.push(`DROP DATABASE IF EXISTS \`${database}\``);
    statements.push(`CREATE DATABASE \`${database}\``);
  }
  if (needs.starter) {
    statements.push(
      "CREATE USER IF NOT EXISTS 'starter'@'%' IDENTIFIED BY 'starter'",
      "ALTER USER 'starter'@'%' IDENTIFIED BY 'starter'",
      "GRANT ALL PRIVILEGES ON `starter_test`.* TO 'starter'@'%'",
      'FLUSH PRIVILEGES'
    );
  }
  let connection;
  let lastError;
  const deadline = Date.now() + 30 * 1000;
  while (!connection && Date.now() < deadline) {
    if (interrupted) throw interruptedError();
    try {
      connection = await createConnection({
        connectTimeout: 5000,
        host: '127.0.0.1',
        password: 'root',
        port,
        user: 'root'
      });
      await connection.query('SELECT 1');
    } catch (error) {
      lastError = error;
      if (connection) await connection.end().catch(() => {});
      connection = undefined;
      await sleep(1000);
    }
  }
  if (!connection) {
    throw new Error(
      `Could not connect to the ${engineKey} container: ${scrub(lastError?.message ?? 'connection timed out')}`
    );
  }
  try {
    for (const statement of statements) await connection.query(statement);
  } finally {
    await connection.end().catch(() => {});
  }
}

function step(id, command, args, extra = {}) {
  return { id, command, args, ...extra };
}

function installToolsStep() {
  return step('install-tools', 'bash', ['quality/install-tools.sh'], {
    skipIfToolsExist: true
  });
}

function siteEnvironment(origin) {
  return {
    DATABASE_URL: '',
    BETTER_AUTH_SECRET,
    ORIGIN: origin,
    PUBLIC_SITE_URL: origin,
    MEDIA_ROOT: '',
    ALLOW_CONTENT_FALLBACK: 'true'
  };
}

function buildJobs(options, ports) {
  const selected = selectedJobs(options);
  const engines = selectedEngines(options);
  const jobs = [];
  if (selected.has('platform')) {
    jobs.push({
      id: 'platform',
      lane: 'platform',
      env: siteEnvironment('http://127.0.0.1:4173'),
      steps: [
        step('doctor', 'pnpm', ['carlinacms:doctor']),
        installToolsStep(),
        step('quality-static', 'pnpm', ['quality:static']),
        step('test', 'pnpm', ['test']),
        step('reference-verify', 'pnpm', ['reference:verify'], {
          env: {
            NODE_OPTIONS: '--max-old-space-size=4096',
            ORIGIN: 'http://127.0.0.1:4174',
            PUBLIC_SITE_URL: 'http://127.0.0.1:4174'
          }
        })
      ]
    });
  }
  if (selected.has('packed')) {
    jobs.push({
      id: 'packed-consumer',
      lane: 'packed',
      env: {
        ...siteEnvironment('http://127.0.0.1:4175'),
        STARTER_DATABASE_URL: `mysql://starter:starter@127.0.0.1:${ports.mariadb}/starter_test`
      },
      steps: [
        step('packages-verify', 'pnpm', ['packages:verify']),
        installToolsStep(),
        step('starter-verify', 'pnpm', ['starter:verify'])
      ]
    });
  }
  if (selected.has('expanded')) {
    for (const engine of engines) {
      jobs.push({
        id: `expanded-${engine}`,
        lane: 'packed',
        env: {
          ...siteEnvironment('http://127.0.0.1:4175'),
          CRM_STARTER_TEST_DATABASE_URL: `mysql://root:root@127.0.0.1:${ports[engine]}/crm_starter_test`
        },
        steps: [
          installToolsStep(),
          step('starter-verify', 'pnpm', [
            'starter:verify:crm-consent-booking-payments-stripe-checkout-calendar'
          ])
        ]
      });
    }
  }
  if (selected.has('domains')) {
    for (const engine of engines) {
      for (const group of selectedGroups(options)) {
        jobs.push({
          id: `domains-${engine}-${group}`,
          lane: 'domains',
          env: {
            DOMAIN_TEST_DATABASE_URL: `mysql://root:root@127.0.0.1:${ports[engine]}/test`,
            DOMAIN_TEST_GROUP: group
          },
          steps: [
            step('verify-domain-matrix', 'node', [
              'scripts/verify-domain-matrix.mjs'
            ])
          ]
        });
      }
    }
  }
  if (selected.has('browser')) {
    jobs.push({
      id: 'browser',
      lane: 'browser',
      env: {
        ...siteEnvironment('http://127.0.0.1:4173'),
        BROWSER_TEST_DATABASE_URL: `mysql://root:root@127.0.0.1:${ports.mariadb}/browser_test`
      },
      steps: [
        step('install-chromium', 'pnpm', [
          'exec',
          'playwright',
          'install',
          'chromium'
        ]),
        step('browser-verify', 'pnpm', ['browser:verify'])
      ]
    });
  }
  return jobs;
}

async function qualityToolsExist() {
  try {
    await Promise.all([
      access(path.join(REPOSITORY_ROOT, '.temp/quality-tools/actionlint')),
      access(path.join(REPOSITORY_ROOT, '.temp/quality-tools/shellcheck'))
    ]);
    return true;
  } catch {
    return false;
  }
}

function formatCommand(stepDefinition) {
  return [stepDefinition.command, ...stepDefinition.args].join(' ');
}

function formatDuration(milliseconds) {
  if (milliseconds === null || milliseconds === undefined) return '-';
  if (milliseconds < 1000) return `${Math.round(milliseconds)}ms`;
  const totalSeconds = milliseconds / 1000;
  if (totalSeconds < 60) return `${totalSeconds.toFixed(1)}s`;
  let minutes = Math.floor(totalSeconds / 60);
  let seconds = Math.round(totalSeconds - minutes * 60);
  if (seconds === 60) {
    minutes += 1;
    seconds = 0;
  }
  return `${minutes}m${seconds}s`;
}

function logPathFor(job, stepDefinition) {
  return path.join(runDirectory, `${job.id}-${stepDefinition.id}.log`);
}

function recordResult(job, stepDefinition, status, durationMs) {
  const key = `${job.id}/${stepDefinition.id}`;
  results.set(key, {
    label: key,
    status,
    durationMs,
    logPath: path.relative(REPOSITORY_ROOT, logPathFor(job, stepDefinition))
  });
}

async function recordSkipped(job, stepDefinition, reason) {
  await writeFile(logPathFor(job, stepDefinition), `${reason}\n`);
  console.log(`==> ${job.id}/${stepDefinition.id} skipped (${reason})`);
  recordResult(job, stepDefinition, 'skipped', null);
}

async function runStepCommand(job, stepDefinition) {
  const logPath = logPathFor(job, stepDefinition);
  const stream = createWriteStream(logPath);
  stream.write(`$ ${formatCommand(stepDefinition)}\n`);
  const child = spawn(stepDefinition.command, stepDefinition.args, {
    cwd: REPOSITORY_ROOT,
    detached: process.platform !== 'win32',
    env: { ...process.env, ...job.env, ...stepDefinition.env },
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  activeChildren.add(child);
  child.stdout.pipe(stream, { end: false });
  child.stderr.pipe(stream, { end: false });
  const outcome = await new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      activeChildren.delete(child);
      stream.end(() => resolve(value));
    };
    child.once('error', (error) => {
      stream.write(`\nCould not start: ${scrub(error.message)}\n`);
      finish({ code: null, signal: null, error });
    });
    child.once('close', (code, signal) => finish({ code, signal }));
  });
  return outcome;
}

async function runJob(job) {
  let failed = false;
  for (const stepDefinition of job.steps) {
    const label = `${job.id}/${stepDefinition.id}`;
    if (interrupted) {
      await recordSkipped(job, stepDefinition, 'interrupted');
      continue;
    }
    if (failed) {
      await recordSkipped(
        job,
        stepDefinition,
        'an earlier step in this job failed'
      );
      continue;
    }
    if (stepDefinition.skipIfToolsExist && (await qualityToolsExist())) {
      await recordSkipped(
        job,
        stepDefinition,
        '.temp/quality-tools/actionlint and shellcheck already exist'
      );
      continue;
    }
    console.log(`==> ${label}: ${formatCommand(stepDefinition)}`);
    const started = Date.now();
    const outcome = await runStepCommand(job, stepDefinition);
    const durationMs = Date.now() - started;
    const passed = !outcome.error && outcome.code === 0 && !outcome.signal;
    console.log(
      `<== ${label} ${passed ? 'passed' : 'failed'} in ${formatDuration(durationMs)}`
    );
    recordResult(job, stepDefinition, passed ? 'passed' : 'failed', durationMs);
    if (!passed) failed = true;
  }
  return failed;
}

async function runJobLimited(job, limit) {
  let acquired = false;
  try {
    await limit.acquire();
    acquired = true;
    return await runJob(job);
  } catch (error) {
    if (isInterruptedError(error) || interrupted) {
      await runJob(job);
      return false;
    }
    throw error;
  } finally {
    if (acquired) limit.release();
  }
}

// Domain concurrency, checked against verify-domain-matrix.mjs: each
// invocation creates schemas named by createVerifierSchemaName — a
// test/verify marker, the sanitised command and a 16-hex nonce from
// randomBytes(8) — runs one verifier at a time in its own fresh schema and
// drops it afterwards. disposable-database.mjs only validates the base URL.
// Different groups (and engines, on separate containers) therefore share a
// server safely, with no overlapping schemas, so domain jobs run
// concurrently subject to the --jobs semaphore. That semaphore is shared
// with the packed lane below. Packed jobs themselves stay sequential
// because packing replaces the shared artifacts/packages directory.
async function runPlan(jobs, options) {
  semaphore = new Semaphore(options.jobs);
  for (const job of jobs.filter((item) => item.lane === 'platform')) {
    await runJob(job);
  }
  const packedJobs = jobs.filter((item) => item.lane === 'packed');
  const packedLane = (async () => {
    for (const job of packedJobs) await runJobLimited(job, semaphore);
  })();
  const domainJobs = jobs.filter((item) => item.lane === 'domains');
  const domainLane = Promise.all(
    domainJobs.map((job) => runJobLimited(job, semaphore))
  );
  // The browser job builds the reference site in place and serves it from
  // its own browser_test schema, so it shares neither output nor database
  // with the packed or domain lanes. It still runs after the platform
  // lane above, whose reference verification builds the same site.
  const browserJobs = jobs.filter((item) => item.lane === 'browser');
  const browserLane = Promise.all(
    browserJobs.map((job) => runJobLimited(job, semaphore))
  );
  await Promise.all([packedLane, domainLane, browserLane]);
}

async function removeContainers() {
  if (containers.length === 0) return;
  if (keepDatabases) {
    console.log(`==> database containers kept: ${containers.join(', ')}`);
    return;
  }
  console.log('==> removing database containers');
  for (const name of containers) {
    try {
      const result = await runCapture(runtimeName, ['rm', '-f', name]);
      if (result.code !== 0)
        console.error(`Warning: could not remove container ${name}.`);
    } catch {
      console.error(`Warning: could not remove container ${name}.`);
    }
  }
}

function printSummary(jobs) {
  console.log('');
  console.log('Summary');
  const rows = [];
  for (const job of jobs) {
    for (const stepDefinition of job.steps) {
      const result = results.get(`${job.id}/${stepDefinition.id}`);
      if (result) rows.push(result);
    }
  }
  if (rows.length === 0) {
    console.log('No steps ran.');
    return;
  }
  const labelWidth = Math.max(
    'STEP'.length,
    ...rows.map((row) => row.label.length)
  );
  const durationWidth = Math.max(
    'DURATION'.length,
    ...rows.map((row) => formatDuration(row.durationMs).length)
  );
  console.log(
    `${'STEP'.padEnd(labelWidth)}  ${'STATUS'.padEnd(8)}  ${'DURATION'.padEnd(durationWidth)}  LOG`
  );
  for (const row of rows) {
    console.log(
      `${row.label.padEnd(labelWidth)}  ${row.status.padEnd(8)}  ${formatDuration(row.durationMs).padEnd(durationWidth)}  ${row.logPath}`
    );
  }
}

async function main(args) {
  let options;
  try {
    options = parseArgs(args);
  } catch (error) {
    if (error?.code === 'ERR_CI_USAGE') {
      console.error(`ci:local: ${error.message}`);
      console.error('Run with --help for usage.');
      return 1;
    }
    throw error;
  }
  if (options.help) {
    console.log(HELP);
    return 0;
  }
  keepDatabases = options.keepDatabases;
  const onSigint = () => handleSignal('SIGINT');
  const onSigterm = () => handleSignal('SIGTERM');
  process.on('SIGINT', onSigint);
  process.on('SIGTERM', onSigterm);
  let jobs = [];
  let fatalError = null;
  try {
    runDirectory = path.join(
      REPOSITORY_ROOT,
      '.temp/ci-local',
      new Date().toISOString().replaceAll(':', '-')
    );
    await mkdir(runDirectory, { recursive: true });
    const needed = ENGINE_NAMES.filter((engine) =>
      Object.values(databaseNeeds(engine, options)).some(Boolean)
    );
    const ports = {};
    if (needed.length > 0) runtimeName = await detectRuntime();
    for (const engine of needed) {
      ports[engine] = await ensureContainer(engine);
      await prepareEngine(
        engine,
        ports[engine],
        databaseNeeds(engine, options)
      );
    }
    jobs = buildJobs(options, ports);
    await runPlan(jobs, options);
  } catch (error) {
    fatalError = error;
  } finally {
    try {
      await removeContainers();
    } catch (error) {
      console.error(
        `Warning: container cleanup failed: ${scrub(error?.message ?? error)}`
      );
    }
    process.off('SIGINT', onSigint);
    process.off('SIGTERM', onSigterm);
  }
  if (fatalError) {
    console.error(
      `ci:local failed: ${scrub(fatalError.message ?? fatalError)}`
    );
  }
  printSummary(jobs);
  if (interrupted) return interruptSignal === 'SIGTERM' ? 143 : 130;
  if (fatalError) return 1;
  const anyFailed = [...results.values()].some(
    (result) => result.status === 'failed'
  );
  return anyFailed ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = await main(process.argv.slice(2));
}
