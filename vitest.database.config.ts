import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Database tests run engine server code against a real, freshly migrated
// schema. They resolve packages with the default Node conditions, not the
// browser conditions of the unit configuration. Each file migrates an empty
// schema of its own and refuses one that has tables, so the domain matrix runs
// the files one per schema; run directly, pass one file per fresh schema.
export default defineConfig({
  // As in the unit configuration, transpile reference-site sources without
  // depending on generated .svelte-kit metadata in a fresh checkout.
  oxc: { tsconfig: false } as any,
  resolve: {
    alias: {
      $lib: fileURLToPath(
        new URL('./apps/reference-site/src/lib', import.meta.url)
      ),
      '$env/dynamic/public': fileURLToPath(
        new URL('./tests/stubs/env-dynamic-public.ts', import.meta.url)
      ),
      '$app/paths': fileURLToPath(
        new URL('./tests/stubs/app-paths.ts', import.meta.url)
      ),
      '$app/forms': fileURLToPath(
        new URL('./tests/stubs/app-forms.ts', import.meta.url)
      ),
      '$app/navigation': fileURLToPath(
        new URL('./tests/stubs/app-navigation.ts', import.meta.url)
      )
    }
  },
  test: {
    include: ['tests/database/**/*.test.ts'],
    environment: 'node',
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 120_000,
    sequence: {
      concurrent: false,
      shuffle: false
    }
  }
});
