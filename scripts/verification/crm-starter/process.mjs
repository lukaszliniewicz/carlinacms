import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import path from 'node:path';
import { verifyWorkerStarts } from '../worker-start.mjs';

function fail(message) {
  throw new Error(message);
}

function assert(condition, message) {
  if (!condition) fail(message);
}

export function redact(value, secrets = []) {
  let redacted = String(value);
  for (const secret of secrets) {
    if (secret) redacted = redacted.replaceAll(String(secret), '[redacted]');
  }
  redacted = redacted
    .replaceAll(
      /(MARIADB_(?:PASSWORD|ROOT_PASSWORD)\s*[=:]\s*)[^\s\r\n]+/gu,
      '$1[redacted]'
    )
    .replaceAll(
      /((?:BOOKING_INTAKE_EVIDENCE_KEYS_JSON|CRM_(?:LOOKUP_KEYS_JSON|RECTIFICATION_HMAC_KEY)|CONSENT_SUBJECT_TOKEN_KEYS_JSON|STRIPE_CHECKOUT_RESTRICTED_API_KEY|STRIPE_WEBHOOK_(?:CURRENT|PREVIOUS)_ENDPOINT_SECRET)\s*[=:]\s*)[^\s\r\n]+/gu,
      '$1[redacted]'
    )
    .replaceAll(
      /(mariadb?|mysql):\/\/[^:@/]+:[^@/]+@/giu,
      '$1://[redacted]:[redacted]@'
    );
  return redacted.length <= 24_000
    ? redacted
    : `${redacted.slice(0, 8_000)}\n[...output truncated...]\n${redacted.slice(-16_000)}`;
}

export function createCommandRunner(repositoryRoot) {
  function run(command, arguments_, cwd = repositoryRoot, options = {}) {
    return new Promise((resolve, reject) => {
      const executable =
        process.platform === 'win32' && command === 'pnpm'
          ? (process.env.ComSpec ?? 'cmd.exe')
          : command;
      const spawnArguments =
        executable === (process.env.ComSpec ?? 'cmd.exe')
          ? ['/d', '/s', '/c', [command, ...arguments_].join(' ')]
          : arguments_;
      const sensitiveValues = [
        options.env?.DATABASE_URL,
        options.env?.MARIADB_PASSWORD,
        options.env?.MARIADB_ROOT_PASSWORD,
        options.env?.STRIPE_CHECKOUT_RESTRICTED_API_KEY,
        ...Object.entries(options.env ?? {})
          .filter(([name]) =>
            /(?:PASSWORD|SECRET|TOKEN|PRIVATE_KEY|HMAC_KEY|LOOKUP_KEYS_JSON|DATABASE_URL)$/u.test(
              name
            )
          )
          .map(([, value]) => value),
        ...(options.sensitiveValues ?? [])
      ].filter(Boolean);
      const protectedOutput = sensitiveValues.length > 0;
      const captureOutput = options.capture === true || protectedOutput;
      const child = spawn(executable, spawnArguments, {
        cwd,
        shell: false,
        stdio: captureOutput ? ['ignore', 'pipe', 'pipe'] : 'inherit',
        env: {
          ...process.env,
          CI: 'true',
          ...(options.env ?? {})
        }
      });
      let stdout = '';
      let stderr = '';
      child.stdout?.on('data', (chunk) => {
        stdout += chunk;
      });
      child.stderr?.on('data', (chunk) => {
        stderr += chunk;
      });
      child.once('error', reject);
      child.once('exit', (code, signal) => {
        if (code === 0 || options.allowFailure === true) {
          if (protectedOutput && options.capture !== true) {
            if (stdout) process.stdout.write(redact(stdout, sensitiveValues));
            if (stderr) process.stderr.write(redact(stderr, sensitiveValues));
          }
          resolve({ stdout, stderr, exitCode: code });
          return;
        }
        reject(
          new Error(
            `${redact([command, ...arguments_].join(' '), sensitiveValues)} failed${signal ? ` with ${signal}` : ` with exit code ${code}`}\n${redact(`${stdout}\n${stderr}`, sensitiveValues)}`
          )
        );
      });
    });
  }

  function pnpm(arguments_, cwd, options = {}) {
    return run('pnpm', arguments_, cwd, options);
  }

  async function assertSecretFailureRedaction() {
    const secret = `crm-verifier-redaction-${randomUUID()}`;
    try {
      await run(
        process.execPath,
        [
          '-e',
          'console.error(process.env.CRM_RECTIFICATION_HMAC_KEY); process.exit(23)'
        ],
        repositoryRoot,
        { env: { CRM_RECTIFICATION_HMAC_KEY: secret } }
      );
      fail('Secret redaction failure probe unexpectedly succeeded.');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      assert(
        !message.includes(secret),
        'Secret redaction failure probe exposed its secret.'
      );
      assert(
        message.includes('[redacted]'),
        'Secret redaction failure probe did not report a redacted value.'
      );
    }
  }

  return { run, pnpm, assertSecretFailureRedaction };
}

export async function allocatePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function waitForServer(origin, child) {
  let lastError;
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null)
      fail(
        `Generated server exited before becoming ready (code ${child.exitCode}).`
      );
    try {
      const response = await fetch(`${origin}/healthz`);
      return response;
    } catch (cause) {
      lastError = cause;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  fail(
    `Generated server did not start: ${lastError instanceof Error ? lastError.message : String(lastError)}`
  );
}

/**
 * Starts the generated site's worker scripts with the environment the server
 * gets, including the Stripe network stub, so a worker that cannot load or
 * refuses its configuration fails verification.
 */
export function createWorkerVerification({
  getSiteDirectory,
  getVerificationDirectory,
  isStripeCheckout,
  writeStripeVerifierPreload
}) {
  return async function verifyWorkers(env) {
    const stripePreload =
      isStripeCheckout && env.STRIPE_CHECKOUT_RESTRICTED_API_KEY
        ? await writeStripeVerifierPreload()
        : undefined;
    const origin = 'http://127.0.0.1:4175';
    return verifyWorkerStarts({
      siteDirectory: getSiteDirectory(),
      environment: {
        ORIGIN: origin,
        PUBLIC_SITE_URL: origin,
        MEDIA_ROOT: path.join(getVerificationDirectory(), 'media'),
        BETTER_AUTH_SECRET:
          'crm-verification-auth-secret-with-at-least-32-characters',
        ALLOW_CONTENT_FALLBACK: 'true',
        ...env,
        ...(stripePreload === undefined
          ? {}
          : {
              NODE_OPTIONS: [
                env.NODE_OPTIONS ?? process.env.NODE_OPTIONS,
                `--require=${stripePreload}`
              ]
                .filter(Boolean)
                .join(' ')
            })
      },
      redact: (text) => redact(text, Object.values(env))
    });
  };
}

export function createSiteServer({
  getSiteDirectory,
  getVerificationDirectory,
  isStripeCheckout,
  writeStripeVerifierPreload
}) {
  async function withServer(env, callback) {
    const port = await allocatePort();
    const origin = `http://127.0.0.1:${port}`;
    const stripePreload =
      isStripeCheckout && env.STRIPE_CHECKOUT_RESTRICTED_API_KEY
        ? await writeStripeVerifierPreload()
        : undefined;
    const child = spawn(process.execPath, ['build'], {
      cwd: getSiteDirectory(),
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        CI: 'true',
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: String(port),
        ORIGIN: origin,
        PUBLIC_SITE_URL: origin,
        MEDIA_ROOT: path.join(getVerificationDirectory(), 'media'),
        BETTER_AUTH_SECRET:
          'crm-verification-auth-secret-with-at-least-32-characters',
        ALLOW_CONTENT_FALLBACK: 'true',
        ...env,
        ...(stripePreload === undefined
          ? {}
          : {
              NODE_OPTIONS: [
                env.NODE_OPTIONS ?? process.env.NODE_OPTIONS,
                `--require=${stripePreload}`
              ]
                .filter(Boolean)
                .join(' ')
            })
      }
    });
    const exited = new Promise((resolve) => {
      child.once('exit', resolve);
    });
    const output = [];
    child.stdout.on('data', (chunk) => output.push(String(chunk)));
    child.stderr.on('data', (chunk) => output.push(String(chunk)));
    try {
      await waitForServer(origin, child);
      await callback(origin);
    } catch (cause) {
      // The caught error can contain secrets; retaining it as a cause would leak them.
      // eslint-disable-next-line preserve-caught-error
      throw new Error(
        `${redact(cause instanceof Error ? cause.message : String(cause), Object.values(env))}\n${redact(output.join('').slice(-8_000), Object.values(env))}`
      );
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
      await Promise.race([
        exited,
        new Promise((resolve) => setTimeout(resolve, 3_000))
      ]);
      if (child.exitCode === null) {
        child.kill('SIGKILL');
        await Promise.race([
          exited,
          new Promise((resolve) => setTimeout(resolve, 3_000))
        ]);
      }
    }
  }

  return withServer;
}
