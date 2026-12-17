import { readFileSync } from 'node:fs';
import adapterNode from '@sveltejs/adapter-node';
import adapterStatic from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

// `"carlinacms": { "tier": "static" }` in package.json builds plain files for
// a static host (docs/static-hosting.md); otherwise the site is a Node server.
const manifest = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8')
);
const staticTier = manifest.carlinacms?.tier === 'static';

export default {
  preprocess: vitePreprocess(),
  kit: {
    adapter: staticTier
      ? adapterStatic({
          pages: 'build',
          assets: 'build',
          fallback: '404.html',
          // Administration and API routes exist but are never prerendered;
          // scripts/static-output.ts checks that every public page was.
          strict: false
        })
      : adapterNode({ out: 'build' })
  }
};
