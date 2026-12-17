import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { verifyPublicSite } from '@carlinacms/cli/public-acceptance';

const configuration = JSON.parse(
  await readFile(
    new URL('../quality/public-site.json', import.meta.url),
    'utf8'
  )
);
const manifest = JSON.parse(
  await readFile(new URL('../package.json', import.meta.url), 'utf8')
);
const staticTier = manifest.carlinacms?.tier === 'static';
const externalOrigin = process.env.PUBLIC_ACCEPTANCE_ORIGIN;
const origin = externalOrigin ?? 'http://127.0.0.1:4180';
// The static tier's build is served as its hosts serve it, headers included.
const serverEntry = staticTier
  ? ['scripts/static-server.mjs', '4180']
  : ['build/index.js'];
const child = externalOrigin
  ? undefined
  : spawn(process.execPath, serverEntry, {
      env: {
        ...process.env,
        HOST: '127.0.0.1',
        PORT: '4180',
        ORIGIN: origin,
        PUBLIC_SITE_URL: origin,
        STAGING_NOINDEX: 'false',
        ALLOW_CONTENT_FALLBACK: 'true',
        BETTER_AUTH_SECRET:
          process.env.BETTER_AUTH_SECRET ??
          randomBytes(32).toString('base64url')
      },
      stdio: ['ignore', 'ignore', 'pipe']
    });
let startupError = '';
child?.stderr.on('data', (chunk) => {
  startupError = (startupError + chunk).slice(-2000);
});
try {
  if (child) {
    let ready = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      if (child.exitCode !== null)
        throw new Error(`Built server exited: ${startupError}`);
      try {
        if (
          (
            await fetch(new URL(configuration.routes[0].path, origin), {
              signal: AbortSignal.timeout(1000)
            })
          ).ok
        ) {
          ready = true;
          break;
        }
      } catch {
        /* bounded startup retry */
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    if (!ready) throw new Error('Built server did not become ready.');
  }
  console.log(
    JSON.stringify(
      {
        schemaVersion: 1,
        checkedAt: new Date().toISOString(),
        origin,
        routes: await verifyPublicSite(configuration, { origin })
      },
      null,
      2
    )
  );
} finally {
  child?.kill();
}
