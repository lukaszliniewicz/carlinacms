import { defineConfig } from 'vitest/config';

export default defineConfig({
  oxc: process.platform === 'win32' ? ({ tsconfig: false } as any) : undefined,
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['./tests/setup.ts'],
    environment: 'node'
  }
});
