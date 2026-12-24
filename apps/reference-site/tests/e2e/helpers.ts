import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { expect, type Browser, type Page } from '@playwright/test';

export const FIXTURE_IMAGE = 'browser-fixture.png';

interface BrowserCredentials {
  email: string;
  temporaryPassword: string;
  password: string;
}

function credentials(): BrowserCredentials {
  const email = process.env.BROWSER_TEST_EMAIL;
  const temporaryPassword = process.env.BROWSER_TEST_TEMPORARY_PASSWORD;
  const password = process.env.BROWSER_TEST_PASSWORD;
  if (!email || !temporaryPassword || !password) {
    throw new Error(
      'Browser credentials are missing. Run the suite through pnpm browser:verify, which generates them.'
    );
  }
  return { email, temporaryPassword, password };
}

/**
 * Sign in with the administrator's temporary password and choose the
 * permanent one at the gate. This is the first flow the suite exercises;
 * later tests reuse the session it leaves behind (see withSignedInPage).
 */
export async function signInWithTemporaryPassword(page: Page): Promise<void> {
  const { email, temporaryPassword, password } = credentials();
  await page.goto('/admin/login');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(temporaryPassword);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();

  await page.getByLabel('New password', { exact: true }).waitFor();
  await page.getByLabel('New password', { exact: true }).fill(password);
  await page.getByLabel('Confirm new password', { exact: true }).fill(password);
  await page
    .getByRole('button', { name: 'Save password and continue', exact: true })
    .click();

  await expect(
    page.getByRole('heading', { name: 'Dashboard', exact: true })
  ).toBeVisible();
}

/**
 * Where the signed-in session from the main-path test is kept. The
 * verifier points this at its temporary directory; the default is under
 * the gitignored test-results directory.
 */
function authStatePath(): string {
  return (
    process.env.BROWSER_TEST_AUTH_STATE ??
    path.join(process.cwd(), 'test-results', 'browser-auth.json')
  );
}

export async function saveAuthState(page: Page): Promise<void> {
  const target = authStatePath();
  await mkdir(path.dirname(target), { recursive: true });
  await page.context().storageState({ path: target });
}

/**
 * Run with a page signed in as the administrator whose password the
 * main-path test chose. Reusing that one session keeps the suite clear
 * of the sign-in rate limit, which a fresh sign-in per test would hit.
 * The main-path test must run first, as the suite's declaration order
 * and single worker guarantee.
 */
export async function withSignedInPage<T>(
  browser: Browser,
  run: (page: Page) => Promise<T>
): Promise<T> {
  const context = await browser.newContext({
    storageState: authStatePath()
  });
  try {
    return await run(await context.newPage());
  } finally {
    await context.close();
  }
}

/** The page-creation form on the pages screen, in English. */
export async function gotoPages(page: Page): Promise<void> {
  await page.goto('/admin/pages');
  await expect(
    page.getByRole('heading', { name: 'Pages and translations', exact: true })
  ).toBeVisible();
  await page.getByText('Add page', { exact: true }).click();
}
