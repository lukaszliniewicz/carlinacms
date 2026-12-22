import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import path from 'node:path';
import { chromium } from '@playwright/test';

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

/**
 * The admin interface under `vite dev`: the sign-in page must hydrate, and the
 * dependency scan must resolve every import. A server-rendered form alone
 * proves nothing; the interface-language fallback button exists only before
 * hydration, and its removal is client-side code. It also catches a server
 * module that Node loads natively, such as a CMS package Vite externalised for
 * SSR: that fails while SvelteKit evaluates the admin layout, before the form
 * can be rendered.
 *
 * `environment` overrides the defaults, so a verifier with a database and
 * module settings can supply them. This check proves the development server,
 * not the production build or any module configuration.
 */
export async function verifyDevAdmin(
  directory,
  { mediaRoot, environment = {} }
) {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  // Vite's own bin through Node: no `.cmd` shim on Windows, and the stop
  // signal reaches the server itself rather than a shell around it.
  const child = spawn(
    process.execPath,
    [
      path.join(directory, 'node_modules', 'vite', 'bin', 'vite.js'),
      'dev',
      '--port',
      String(port),
      '--strictPort'
    ],
    {
      cwd: directory,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        CI: 'true',
        DATABASE_URL: '',
        BETTER_AUTH_SECRET:
          'starter-verification-secret-with-at-least-32-characters',
        ORIGIN: origin,
        PUBLIC_SITE_URL: origin,
        MEDIA_ROOT: mediaRoot,
        ALLOW_CONTENT_FALLBACK: 'true',
        ...environment
      }
    }
  );
  let output = '';
  child.stdout.on('data', (chunk) => {
    output += chunk;
  });
  child.stderr.on('data', (chunk) => {
    output += chunk;
  });
  const exited = new Promise((resolve) => {
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
  const pause = (milliseconds) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds));
  let browser;
  try {
    const deadline = Date.now() + 60_000;
    let ready = false;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) {
        throw new Error(
          `The dev server exited early with code ${child.exitCode}.\n${output}`
        );
      }
      try {
        const response = await fetch(`${origin}/admin/login`);
        if (response.status === 200) {
          ready = true;
          break;
        }
      } catch {
        // The server is not listening yet.
      }
      await pause(250);
    }
    if (!ready) {
      throw new Error(`The dev server did not serve /admin/login.\n${output}`);
    }

    browser = await chromium.launch();
    const page = await browser.newPage();
    const failures = [];
    const pageErrors = [];
    let networkChanged = false;
    page.on('requestfailed', (request) => {
      if (request.failure()?.errorText === 'net::ERR_NETWORK_CHANGED') {
        networkChanged = true;
      }
    });
    page.on('response', (response) => {
      if (response.status() >= 500) {
        failures.push(`${response.status()} ${response.url()}`);
      }
    });
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') pageErrors.push(message.text());
    });
    await page.goto(`${origin}/admin/login`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000
    });
    // Vite may optimise a dependency on the first request and reload once.
    const hydrationDeadline = Date.now() + 60_000;
    let hydrated = false;
    while (Date.now() < hydrationDeadline) {
      try {
        // Chromium drops its requests when a network interface of the host
        // changes, for example when a container starts. Load the page again.
        if (networkChanged) {
          networkChanged = false;
          pageErrors.length = 0;
          await page.reload({ waitUntil: 'domcontentloaded' });
        }
        const fallback = await page
          .locator('form.interface-language button[type=submit]')
          .count();
        const email = await page.locator('#login-email').count();
        const password = await page.locator('#login-password').count();
        if (fallback === 0 && email === 1 && password === 1) {
          hydrated = true;
          break;
        }
      } catch {
        // The page is between loads; try again.
      }
      await pause(500);
    }
    if (!hydrated) {
      throw new Error(
        [
          'The sign-in page did not hydrate with its email and password fields.',
          `Failing responses: ${failures.join(', ') || 'none'}`,
          `Browser errors: ${pageErrors.join(' | ') || 'none'}`,
          `Dev server output:\n${output.slice(-4000)}`
        ].join('\n')
      );
    }
    if (failures.length > 0) {
      throw new Error(
        `The sign-in page requested failing resources: ${failures.join(', ')}`
      );
    }
    if (/UNRESOLVED_IMPORT/u.test(output) || /\b504\b/u.test(output)) {
      throw new Error(
        `The dev server reported an unresolved import or a 504.\n${output}`
      );
    }
    console.log('The admin sign-in page hydrates under vite dev.');
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (child.exitCode === null) child.kill('SIGTERM');
    const grace = new Promise((resolve) => setTimeout(resolve, 10_000));
    await Promise.race([exited, grace]);
    if (child.exitCode === null) child.kill('SIGKILL');
    await exited;
  }
}
