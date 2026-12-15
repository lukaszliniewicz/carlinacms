import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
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
    setupFiles: ['./tests/setup.ts'],
    environment: 'node'
  }
});
