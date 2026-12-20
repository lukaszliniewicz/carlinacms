import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';
import { recipeOverlayResolver } from './tests/support/recipe-routes/overlay-resolver.ts';

export default defineConfig({
  // The resolver only touches imports made from recipe files under
  // packages/cms-cli/template/recipes, so route tests can run them in place.
  plugins: [svelte(), recipeOverlayResolver()],
  // Root unit tests transpile package and reference-site sources without
  // owning an application tsconfig. Type checking is covered separately by
  // the reference consumer, so keep Oxc from depending on generated
  // .svelte-kit metadata in a fresh checkout.
  oxc: { tsconfig: false } as any,
  resolve: {
    conditions: ['browser'],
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
      '$app/state': fileURLToPath(
        new URL('./tests/stubs/app-state.svelte.ts', import.meta.url)
      ),
      '$app/navigation': fileURLToPath(
        new URL('./tests/stubs/app-navigation.ts', import.meta.url)
      )
    }
  },
  test: {
    include: ['src/**/*.test.ts', 'tests/unit/**/*.test.ts'],
    setupFiles: ['./tests/setup.ts'],
    environment: 'node',
    testTimeout: 30_000
  }
});
