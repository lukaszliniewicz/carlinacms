import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Vite 8/Oxc cannot discover tsconfig from absolute Windows paths.
  oxc: process.platform === 'win32' ? ({ tsconfig: false } as any) : undefined,
  test: {
    include: ['tests/**/*.test.ts'],
    // Playwright specs live beside the unit tests but run through
    // playwright.config.ts, never through Vitest.
    exclude: ['**/e2e/**'],
    setupFiles: ['./tests/setup.ts'],
    environment: 'node'
  }
});
