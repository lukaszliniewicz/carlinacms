import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  // Vite 8.1/Oxc cannot discover tsconfig from absolute Windows paths.
  oxc: process.platform === 'win32' ? ({ tsconfig: false } as any) : undefined,
  resolve: {
    alias: {
      '$env/dynamic/public': fileURLToPath(
        new URL('./tests/stubs/env-dynamic-public.ts', import.meta.url)
      )
    }
  },
  test: {
    include: ['tests/**/*.test.ts'],
    // Playwright specs live beside the unit tests but run through
    // playwright.config.ts, never through Vitest.
    exclude: ['**/e2e/**'],
    setupFiles: ['./tests/setup.ts'],
    environment: 'node'
  }
});
