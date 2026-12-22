import { existsSync, readFileSync } from 'node:fs';
import adapterNode from '@sveltejs/adapter-node';
import adapterStatic from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { sveltekit } from '@sveltejs/kit/vite';
import {
  carlinaCms,
  carlinaCmsCodeSplitting,
  carlinaCmsCsrf
} from '@carlinacms/sveltekit/vite';
import { defineConfig } from 'vite';

// `"carlinacms": { "tier": "static" }` in package.json builds plain files for
// a static host (docs/static-hosting.md); otherwise the site is a Node server.
const manifest = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8')
) as { carlinacms?: { tier?: string } };
const staticTier = manifest.carlinacms?.tier === 'static';

// Prerendering follows links from page to page. A static host answers a
// redirect from content/redirects.json, which the build has no server to
// answer, so a link to one is not a broken link. Any other error fails the
// build.
const redirectsFile = new URL('./content/redirects.json', import.meta.url);
const redirectSources = new Set(
  staticTier && existsSync(redirectsFile)
    ? (
        JSON.parse(readFileSync(redirectsFile, 'utf8')) as {
          redirects: { from: string }[];
        }
      ).redirects.map((redirect) => redirect.from.toLowerCase())
    : []
);

export default defineConfig({
  plugins: [
    sveltekit({
      preprocess: vitePreprocess(),
      adapter: staticTier
        ? adapterStatic({
            pages: 'build',
            assets: 'build',
            // Administration and API routes exist but are never prerendered;
            // scripts/static-output.ts checks that every public page was.
            strict: false
          })
        : adapterNode({ out: 'build' }),
      // createSiteHandle in src/hooks.server.ts applies the cross-site request
      // check instead, so agents can sign in. Keep the two together.
      csrf: carlinaCmsCsrf,
      ...(staticTier
        ? {
            // Absolute asset addresses, so a page reached at /en/about/ still
            // finds its styles and scripts.
            paths: { relative: false },
            prerender: {
              handleHttpError: ({ status, path, message }) => {
                if (status === 404 && redirectSources.has(path.toLowerCase())) {
                  return;
                }
                throw new Error(message);
              }
            }
          }
        : {})
    }),
    carlinaCms()
  ],
  build: {
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        codeSplitting: carlinaCmsCodeSplitting()
      }
    }
  },
  server: { host: '127.0.0.1', port: 5173 },
  preview: { host: '127.0.0.1', port: 4173 }
});
