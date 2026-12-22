import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConnection } from 'mysql2/promise';
import { parseDisposableDatabaseUrl } from './verification/disposable-database.mjs';

const REPOSITORY_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);
const REFERENCE_SITE = path.join(REPOSITORY_ROOT, 'apps/reference-site');
const TERMINATION_GRACE_MS = 3000;

const activeChildren = new Set();
let interruptSignal = null;
let temporaryDirectory;

function scrub(text, secrets) {
  let clean = String(text ?? '');
  for (const secret of secrets) {
    if (secret) clean = clean.replaceAll(secret, '[redacted]');
  }
  clean = clean
    .replace(/\b(?:mysql|mariadb):\/\/[^\s'"<>]+/giu, '[redacted database URL]')
    .replace(
      /((?:PASSWORD|password|passwd|pwd)\s*[:=]\s*)\S+/gu,
      '$1[redacted]'
    )
    .replace(/(--password\s+)\S+/gu, '$1[redacted]');
  return clean.length > 4000 ? `${clean.slice(-4000)}` : clean;
}

function parseBrowserTestDatabaseUrl(value) {
  let target;
  try {
    target = parseDisposableDatabaseUrl(value, 'BROWSER_TEST_DATABASE_URL');
  } catch {
    throw new Error(
      'BROWSER_TEST_DATABASE_URL must be a mysql:// URL for a loopback test/verify schema on a valid TCP port with a username.'
    );
  }
  if (target.sourceUrl.protocol !== 'mysql:')
    throw new Error(
      'BROWSER_TEST_DATABASE_URL must be a mysql:// URL for a loopback test/verify schema on a valid TCP port with a username.'
    );
  return target;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        server.close(() => reject(new Error('Could not allocate a port.')));
        return;
      }
      server.close((error) => {
        if (error) reject(error);
        else resolve(address.port);
      });
    });
  });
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
  if (interruptSignal) {
    for (const child of activeChildren) terminateChild(child, 'SIGKILL');
    process.exit(signal === 'SIGINT' ? 130 : 143);
  }
  interruptSignal = signal;
  for (const child of activeChildren) terminateChild(child, 'SIGTERM');
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function spawnChild(command, args, options = {}) {
  const viaCommandPrompt = process.platform === 'win32' && command === 'pnpm';
  const executable = viaCommandPrompt
    ? (process.env.ComSpec ?? 'cmd.exe')
    : command;
  const spawnArguments = viaCommandPrompt
    ? [
        '/d',
        '/s',
        '/c',
        [command, ...args]
          .map((value) =>
            /^[A-Za-z0-9_@./:=+,\\-]+$/.test(value)
              ? value
              : `"${value.replaceAll('"', '""')}"`
          )
          .join(' ')
      ]
    : args;
  const child = spawn(executable, spawnArguments, {
    cwd: options.cwd ?? REPOSITORY_ROOT,
    detached: process.platform !== 'win32',
    env: options.env ?? process.env,
    shell: false,
    stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit'
  });
  activeChildren.add(child);
  return child;
}

function run(command, args, options = {}) {
  const secrets = options.secrets ?? [];
  return new Promise((resolve, reject) => {
    const child = spawnChild(command, args, options);
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr?.on('data', (chunk) => {
      stderr += chunk;
    });
    child.once('error', (error) => {
      activeChildren.delete(child);
      reject(
        new Error(
          `${command} ${args.join(' ')} could not start: ${scrub(error.message, secrets)}`
        )
      );
    });
    child.once('exit', (code, signal) => {
      activeChildren.delete(child);
      if (options.capture) {
        if (options.echoCaptured && (stdout || stderr)) {
          console.log(scrub(stdout, secrets));
          if (stderr) console.error(scrub(stderr, secrets));
        }
      }
      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }
      const detail = options.capture ? scrub(stderr || stdout, secrets) : '';
      reject(
        new Error(
          `${command} ${args.join(' ')} failed${
            signal ? ` with signal ${signal}` : ` with exit code ${code}`
          }.${detail ? `\n${detail}` : ''}`
        )
      );
    });
  });
}

async function withServerConnection(target, callback) {
  const connection = await createConnection({
    connectTimeout: 5000,
    host: target.host,
    port: target.port,
    user: target.username,
    password: target.password
  });
  try {
    return await callback(connection);
  } finally {
    await connection.end().catch(() => {});
  }
}

async function resetSchema(target) {
  await withServerConnection(target, async (connection) => {
    await connection.query(
      `DROP DATABASE IF EXISTS \`${target.databaseName}\``
    );
    await connection.query(`CREATE DATABASE \`${target.databaseName}\``);
  });
}

async function dropSchema(target) {
  await withServerConnection(target, async (connection) => {
    await connection.query(
      `DROP DATABASE IF EXISTS \`${target.databaseName}\``
    );
  });
}

async function startProductionServer(environment, origin) {
  const child = spawnChild(process.execPath, ['build'], {
    cwd: REFERENCE_SITE,
    env: environment
  });
  let output = '';
  child.stdout?.on('data', (chunk) => {
    output = `${output}${chunk}`.slice(-65_536);
  });
  child.stderr?.on('data', (chunk) => {
    output = `${output}${chunk}`.slice(-65_536);
  });
  const exited = new Promise((resolve) => {
    child.once('exit', (code, signal) => {
      activeChildren.delete(child);
      resolve({ code, signal });
    });
  });
  const stop = async () => {
    if (child.exitCode !== null) return;
    terminateChild(child, 'SIGTERM');
    await Promise.race([exited, sleep(TERMINATION_GRACE_MS)]);
    if (child.exitCode === null) terminateChild(child, 'SIGKILL');
    await exited;
  };

  let lastFailure;
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (interruptSignal) break;
    if (child.exitCode !== null) {
      throw new Error(
        `The reference-site server exited early with code ${child.exitCode}.\n${scrub(output, [environment.DATABASE_URL])}`
      );
    }
    try {
      const response = await fetch(`${origin}/healthz`);
      if (response.status === 200) return { stop };
      lastFailure = new Error(`healthz returned ${response.status}`);
    } catch (cause) {
      lastFailure = cause;
    }
    await sleep(250);
  }
  await stop();
  if (interruptSignal) throw new Error('Interrupted.');
  throw new Error(
    `The reference-site server did not become ready: ${
      lastFailure instanceof Error ? lastFailure.message : String(lastFailure)
    }.\n${scrub(output, [environment.DATABASE_URL])}`
  );
}

async function main() {
  const target = parseBrowserTestDatabaseUrl(
    process.env.BROWSER_TEST_DATABASE_URL
  );
  const databaseUrl = target.sourceUrl.href;
  const secrets = [databaseUrl, target.password];
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const authSecret = randomBytes(32).toString('base64url');
  secrets.push(authSecret);
  temporaryDirectory = await mkdtemp(
    path.join(tmpdir(), 'carlinacms-browser-verification-')
  );
  const mediaRoot = path.join(temporaryDirectory, 'media');
  const siteEnvironment = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    BETTER_AUTH_SECRET: authSecret,
    ORIGIN: origin,
    PUBLIC_SITE_URL: origin,
    MEDIA_ROOT: mediaRoot,
    ALLOW_CONTENT_FALLBACK: 'true'
  };

  let server;
  let temporaryPassword;
  const chosenPassword = `Chosen-${randomBytes(18).toString('base64url')}`;
  secrets.push(chosenPassword);
  try {
    console.log(
      `==> browser:verify schema ${target.databaseName} on ${target.host}:${target.port}`
    );
    await resetSchema(target);

    console.log('==> browser:verify migrate reference site');
    await run(
      'pnpm',
      ['--filter', '@carlinacms/reference-site', 'run', 'db:migrate'],
      {
        env: siteEnvironment,
        capture: true,
        echoCaptured: true,
        secrets
      }
    );

    console.log('==> browser:verify seed reference site');
    await run(
      'pnpm',
      ['--filter', '@carlinacms/reference-site', 'run', 'db:seed'],
      {
        env: siteEnvironment,
        capture: true,
        echoCaptured: true,
        secrets
      }
    );

    console.log('==> browser:verify bootstrap administrator');
    const bootstrapEmail = `browser-suite-${randomBytes(6).toString('hex')}@example.test`;
    const bootstrap = await run(
      'pnpm',
      ['--filter', '@carlinacms/reference-site', 'run', 'db:bootstrap-admin'],
      {
        env: {
          ...siteEnvironment,
          BOOTSTRAP_ADMIN_EMAIL: bootstrapEmail,
          BOOTSTRAP_ADMIN_NAME: 'Browser Suite Administrator'
        },
        capture: true,
        secrets
      }
    );
    temporaryPassword = /One-time generated password: (\S+)/u.exec(
      bootstrap.stdout
    )?.[1];
    if (!temporaryPassword) {
      throw new Error(
        'The administrator bootstrap did not report a generated temporary password.'
      );
    }
    secrets.push(temporaryPassword);
    console.log('==> browser:verify build reference site');
    await run(
      'pnpm',
      ['--filter', '@carlinacms/reference-site', 'run', 'build'],
      {
        env: {
          ...siteEnvironment,
          DATABASE_URL: '',
          NODE_OPTIONS: '--max-old-space-size=4096'
        }
      }
    );

    server = await startProductionServer(
      {
        ...siteEnvironment,
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: String(port),
        // Uploads get their derivatives, as on a site with its workers up.
        CARLINACMS_WORKERS: 'inline'
      },
      origin
    );
    console.log(`==> browser:verify serving ${origin}`);

    console.log('==> browser:verify run playwright');
    await run(
      'pnpm',
      ['exec', 'playwright', 'test', '--config', 'playwright.config.ts'],
      {
        env: {
          ...process.env,
          CI: process.env.CI ?? 'true',
          BROWSER_TEST_BASE_URL: origin,
          BROWSER_TEST_EMAIL: bootstrapEmail,
          BROWSER_TEST_TEMPORARY_PASSWORD: temporaryPassword,
          BROWSER_TEST_PASSWORD: chosenPassword,
          BROWSER_TEST_AUTH_STATE: path.join(
            temporaryDirectory,
            'auth-state.json'
          )
        },
        secrets
      }
    );
    console.log('==> browser:verify passed');
    return 0;
  } catch (error) {
    console.error(
      `browser:verify failed: ${scrub(error?.message ?? error, secrets)}`
    );
    return 1;
  } finally {
    if (server) {
      try {
        await server.stop();
      } catch (error) {
        console.error(
          `Warning: could not stop the reference-site server: ${scrub(error?.message ?? error, secrets)}`
        );
      }
    }
    try {
      await dropSchema(target);
      console.log(`==> browser:verify dropped schema ${target.databaseName}`);
    } catch (error) {
      console.error(
        `Warning: could not drop schema ${target.databaseName}: ${scrub(error?.message ?? error, secrets)}`
      );
    }
    if (temporaryDirectory) {
      await rm(temporaryDirectory, {
        recursive: true,
        force: true
      }).catch(() => {});
    }
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const onSigint = () => handleSignal('SIGINT');
  const onSigterm = () => handleSignal('SIGTERM');
  process.on('SIGINT', onSigint);
  process.on('SIGTERM', onSigterm);
  let code = 1;
  try {
    code = await main();
  } catch (error) {
    console.error(
      `browser:verify failed: ${scrub(error?.message ?? error, [])}`
    );
  } finally {
    process.off('SIGINT', onSigint);
    process.off('SIGTERM', onSigterm);
  }
  process.exitCode = interruptSignal
    ? interruptSignal === 'SIGTERM'
      ? 143
      : 130
    : code;
}
