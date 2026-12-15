import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  allocatePort,
  createCommandRunner,
  createSiteServer,
  redact
} from '../../scripts/verification/crm-starter/process.mjs';

const repositoryRoot = path.resolve(fileURLToPath(import.meta.url), '../../..');
const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true }))
  );
});

describe('CRM starter process helpers', () => {
  it('imports without application, database, or server work', () => {
    const moduleUrl = new URL(
      '../../scripts/verification/crm-starter/process.mjs',
      import.meta.url
    );
    const result = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `await import(${JSON.stringify(moduleUrl.href)}); process.stdout.write('imported');`
      ],
      { cwd: tmpdir(), encoding: 'utf8', timeout: 5_000 }
    );

    expect(result.status).toBe(0);
    expect(result.stdout).toBe('imported');
    expect(result.stderr).toBe('');
  });

  it('redacts explicit secrets, named credentials, and database URLs before truncation', () => {
    expect(
      redact(
        'secret-one MARIADB_PASSWORD=second CRM_RECTIFICATION_HMAC_KEY=third mysql://user:pass@localhost/db',
        ['secret-one']
      )
    ).toBe(
      '[redacted] MARIADB_PASSWORD=[redacted] CRM_RECTIFICATION_HMAC_KEY=[redacted] mysql://[redacted]:[redacted]@localhost/db'
    );
    const longOutput = redact('x'.repeat(30_000));
    expect(longOutput.length).toBe(24_026);
    expect(longOutput).toContain('[...output truncated...]');
  });

  it('runs a child with explicit env precedence and captures successful output', async () => {
    const { run } = createCommandRunner(repositoryRoot);
    const result = await run(
      process.execPath,
      [
        '-e',
        "process.stdout.write([process.env.CI, process.env.CRM_PROCESS_TEST_VALUE].join(':')); process.stderr.write('stderr-marker')"
      ],
      undefined,
      {
        capture: true,
        env: { CI: 'override', CRM_PROCESS_TEST_VALUE: 'present' }
      }
    );

    expect(result).toEqual({
      stdout: 'override:present',
      stderr: 'stderr-marker',
      exitCode: 0
    });
  });

  it('redacts a failing child but preserves allowFailure capture and the probe', async () => {
    const { run, pnpm, assertSecretFailureRedaction } =
      createCommandRunner(repositoryRoot);
    expect(typeof pnpm).toBe('function');
    const secret = 'crm-process-test-secret-value';
    const script =
      'process.stderr.write(process.env.CRM_RECTIFICATION_HMAC_KEY); process.exit(23)';
    await expect(
      run(process.execPath, ['-e', script], undefined, {
        env: { CRM_RECTIFICATION_HMAC_KEY: secret }
      })
    ).rejects.toThrow(/failed with exit code 23\n\n\[redacted\]/u);
    try {
      await run(process.execPath, ['-e', script], undefined, {
        env: { CRM_RECTIFICATION_HMAC_KEY: secret }
      });
    } catch (cause) {
      expect(String(cause)).not.toContain(secret);
    }
    expect(
      await run(process.execPath, ['-e', script], undefined, {
        capture: true,
        allowFailure: true,
        env: { CRM_RECTIFICATION_HMAC_KEY: secret }
      })
    ).toEqual({ stdout: '', stderr: secret, exitCode: 23 });
    await expect(assertSecretFailureRedaction()).resolves.toBeUndefined();
  });

  it('starts and stops a local server using current directory callbacks', async () => {
    const directory = await mkdtemp(
      path.join(tmpdir(), 'carlina-starter-process-tests-')
    );
    temporaryDirectories.push(directory);
    await writeFile(
      path.join(directory, 'build'),
      `const http = require('node:http');
http.createServer((request, response) => {
  response.setHeader('content-type', 'application/json');
  response.end(JSON.stringify({
    path: request.url,
    ci: process.env.CI,
    host: process.env.HOST,
    origin: process.env.ORIGIN,
    mediaRoot: process.env.MEDIA_ROOT,
    custom: process.env.CRM_PROCESS_TEST_VALUE
  }));
}).listen(Number(process.env.PORT), process.env.HOST);`
    );
    let currentSiteDirectory = path.join(directory, 'missing');
    const preload = vi.fn(async () => path.join(directory, 'preload.cjs'));
    const withServer = createSiteServer({
      getSiteDirectory: () => currentSiteDirectory,
      getVerificationDirectory: () => directory,
      isStripeCheckout: false,
      writeStripeVerifierPreload: preload
    });
    currentSiteDirectory = directory;
    let usedOrigin = '';
    await withServer(
      { CRM_PROCESS_TEST_VALUE: 'chosen' },
      async (origin: string) => {
        usedOrigin = origin;
        const response = await fetch(`${origin}/healthz`);
        expect(await response.json()).toEqual({
          path: '/healthz',
          ci: 'true',
          host: '127.0.0.1',
          origin,
          mediaRoot: path.join(directory, 'media'),
          custom: 'chosen'
        });
      }
    );
    expect(usedOrigin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/u);
    expect(preload).not.toHaveBeenCalled();
    expect(await allocatePort()).toBeGreaterThan(0);
  });
});
