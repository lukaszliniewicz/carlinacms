// `pnpm build`. The full tier builds the Node server. The static tier
// (`"carlinacms": { "tier": "static" }` in package.json) derives the images,
// prerenders every public page with no database, and writes the host files
// and checks the output (scripts/static-output.ts). See docs/static-hosting.md.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';

// The public address of the static site, used in canonical URLs, hreflang
// and the sitemap. PUBLIC_SITE_URL in the build environment overrides it.
const defaultSiteUrl = '__SITE_ORIGIN__';

function run(command, arguments_, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, arguments_, {
      stdio: 'inherit',
      shell: process.platform === 'win32',
      env: { ...process.env, ...env }
    });
    child.once('error', reject);
    child.once('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} ${arguments_.join(' ')} failed.`));
    });
  });
}

const manifest = JSON.parse(await readFile('package.json', 'utf8'));
try {
  if (manifest.carlinacms?.tier !== 'static') {
    await run('vite', ['build']);
  } else {
    const siteUrl = new URL(
      process.env.PUBLIC_SITE_URL?.trim() || defaultSiteUrl
    ).origin;
    // Prerendering runs the server code once, in production mode. The
    // database stays off, the content files are the source, and the
    // authentication secret exists only for this build, so no file can
    // carry a reusable one.
    const environment = {
      DATABASE_URL: '',
      ALLOW_CONTENT_FALLBACK: 'true',
      ORIGIN: siteUrl,
      PUBLIC_SITE_URL: siteUrl,
      BETTER_AUTH_SECRET: randomBytes(32).toString('base64url'),
      STAGING_NOINDEX: process.env.STAGING_NOINDEX === 'true' ? 'true' : 'false'
    };
    await run('tsx', ['scripts/media-derive.ts']);
    await run('vite', ['build'], environment);
    await run('tsx', ['scripts/static-output.ts'], environment);
  }
} catch (cause) {
  console.error(cause instanceof Error ? cause.message : String(cause));
  process.exitCode = 1;
}
