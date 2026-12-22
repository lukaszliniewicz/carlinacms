import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { sveltekit } from '@sveltejs/kit/vite';
import {
  carlinaCmsCodeSplitting,
  carlinaCmsCsrf,
  carlinaCmsSsrNoExternal
} from '@carlinacms/sveltekit/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    sveltekit({
      preprocess: vitePreprocess(),
      adapter: adapter({ out: 'build' }),
      // src/hooks.server.ts applies this check through createSiteHandle.
      csrf: carlinaCmsCsrf
    })
  ],
  ssr: { noExternal: [...carlinaCmsSsrNoExternal] },
  build: {
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        codeSplitting: carlinaCmsCodeSplitting()
      }
    }
  },
  server: { host: '127.0.0.1', port: 5174 },
  preview: { host: '127.0.0.1', port: 4174 },
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['./tests/setup.ts'],
    environment: 'node'
  }
});
