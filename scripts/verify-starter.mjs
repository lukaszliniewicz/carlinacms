import { createHash } from 'node:crypto';
import {
  access,
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { verifyPublicSite } from '../packages/cms-cli/src/public-acceptance.mjs';
import { createConnection } from 'mysql2/promise';
import sharp from 'sharp';
import { verifyDevAdmin } from './verification/dev-admin.mjs';
import { parseDisposableDatabaseUrl } from './verification/disposable-database.mjs';
import { verifyWorkerStarts } from './verification/worker-start.mjs';
import {
  formatAnonymousPublicBundleLine,
  verifyAnonymousPublicBundle
} from './lib/public-bundle-gate.mjs';

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);
const artifactRoot = path.join(repositoryRoot, 'artifacts');
const suppliedPackageArtifacts =
  process.env.CARLINACMS_VERIFICATION_ARTIFACTS_DIR?.trim();
const packageArtifactDirectory = suppliedPackageArtifacts
  ? path.resolve(suppliedPackageArtifacts)
  : path.join(artifactRoot, 'packages');
let verificationDirectory;
let siteDirectory;
const starterDatabaseUrl = process.env.STARTER_DATABASE_URL?.trim();
// Validate before packing or starting a generated consumer. This verifier
// migrates and seeds the supplied schema; it is never an installation probe.
const starterDatabaseTarget = starterDatabaseUrl
  ? parseDisposableDatabaseUrl(starterDatabaseUrl, 'STARTER_DATABASE_URL')
  : undefined;

async function assertEmptyStarterSchema() {
  if (!starterDatabaseTarget) return;
  const connection = await createConnection({
    host: starterDatabaseTarget.host,
    port: starterDatabaseTarget.port,
    user: starterDatabaseTarget.username,
    password: starterDatabaseTarget.password,
    database: starterDatabaseTarget.databaseName
  });
  try {
    const [rows] = await connection.query(
      'SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()'
    );
    if (!Array.isArray(rows) || rows.length !== 0) {
      throw new Error(
        'STARTER_DATABASE_URL must identify a fresh empty disposable schema.'
      );
    }
  } finally {
    await connection.end();
  }
}

await assertEmptyStarterSchema();

async function pathExists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

function assertSafeTarget(target) {
  const temporaryRoot = path.resolve(tmpdir());
  const resolved = path.resolve(target);
  const relative = path.relative(temporaryRoot, resolved);
  if (
    !path.basename(resolved).startsWith('carlinacms-starter-verification-') ||
    relative.startsWith('..') ||
    path.isAbsolute(relative)
  ) {
    throw new Error(`Refusing to replace unsafe path ${target}.`);
  }
}

function run(command, arguments_, cwd = repositoryRoot, options = {}) {
  return new Promise((resolve, reject) => {
    const viaCommandPrompt = process.platform === 'win32' && command === 'pnpm';
    const executable = viaCommandPrompt
      ? (process.env.ComSpec ?? 'cmd.exe')
      : command;
    const spawnArguments = viaCommandPrompt
      ? [
          '/d',
          '/s',
          '/c',
          [command, ...arguments_]
            .map((value) =>
              /^[A-Za-z0-9_@./:=+,\\-]+$/.test(value)
                ? value
                : `"${value.replaceAll('"', '""')}"`
            )
            .join(' ')
        ]
      : arguments_;
    const child = spawn(executable, spawnArguments, {
      cwd,
      shell: false,
      stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
      env: {
        ...process.env,
        CI: 'true',
        DATABASE_URL: '',
        BETTER_AUTH_SECRET:
          'starter-verification-secret-with-at-least-32-characters',
        ORIGIN: 'http://127.0.0.1:4175',
        PUBLIC_SITE_URL: 'http://127.0.0.1:4175',
        MEDIA_ROOT: '',
        ALLOW_CONTENT_FALLBACK: 'true',
        ...(options.env ?? {})
      }
    });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr?.on('data', (chunk) => {
      stderr += chunk;
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }
      reject(
        new Error(
          `${command} ${arguments_.join(' ')} failed${
            signal ? ` with signal ${signal}` : ` with exit code ${code}`
          }.\n${stderr || stdout}`
        )
      );
    });
  });
}

const productionOrigin = 'http://127.0.0.1:4175';

/**
 * `--kit2` turns each generated site back into a SvelteKit 2.70.1 site with
 * adapter-node 5.5.7, so the packed packages are proven on both majors while
 * their peer range accepts both. It is a small explicit transformation, not a
 * second template: the configuration returns to svelte.config.js, the
 * environment modules to their Kit 2 names and the manifest to Kit 2 versions.
 * `#lib` subpath imports stay; Vite resolves package `imports` under Kit 2 too.
 */
const kitTwoVariant = process.argv.includes('--kit2');

const kitTwoSvelteConfig = `import { existsSync, readFileSync } from 'node:fs';
import adapterNode from '@sveltejs/adapter-node';
import adapterStatic from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { carlinaCmsCsrf } from '@carlinacms/sveltekit/vite';

// \`"carlinacms": { "tier": "static" }\` in package.json builds plain files for
// a static host (docs/static-hosting.md); otherwise the site is a Node server.
const manifest = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8')
);
const staticTier = manifest.carlinacms?.tier === 'static';

// Prerendering follows links from page to page. A static host answers a
// redirect from content/redirects.json, which the build has no server to
// answer, so a link to one is not a broken link. Any other error fails the
// build.
const redirectsFile = new URL('./content/redirects.json', import.meta.url);
const redirectSources = new Set(
  staticTier && existsSync(redirectsFile)
    ? JSON.parse(readFileSync(redirectsFile, 'utf8')).redirects.map(
        (redirect) => redirect.from.toLowerCase()
      )
    : []
);

export default {
  preprocess: vitePreprocess(),
  kit: {
    adapter: staticTier
      ? adapterStatic({
          pages: 'build',
          assets: 'build',
          // Administration and API routes exist but are never prerendered;
          // scripts/static-output.ts checks that every public page was.
          strict: false
        })
      : adapterNode({ out: 'build' }),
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
  }
};
`;

const kitTwoViteConfig = `import { sveltekit } from '@sveltejs/kit/vite';
import {
  carlinaCms,
  carlinaCmsCodeSplitting
} from '@carlinacms/sveltekit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [sveltekit(), carlinaCms()],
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
`;

const kitTwoTsconfig = `{
  "extends": "./.svelte-kit/tsconfig.json",
  "compilerOptions": {
    "allowJs": true,
    "checkJs": true,
    "esModuleInterop": true,
    "forceConsistentCasingInFileNames": true,
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "skipLibCheck": true,
    "noEmit": true,
    "allowImportingTsExtensions": true,
    "sourceMap": true,
    "strict": true,
    "types": ["node"]
  }
}
`;

const kitTwoTsconfigQuality = `{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "allowJs": true,
    "checkJs": false
  },
  "include": [
    ".svelte-kit/ambient.d.ts",
    ".svelte-kit/env.d.ts",
    ".svelte-kit/non-ambient.d.ts",
    ".svelte-kit/types/**/*.d.ts",
    "src/**/*.ts",
    "src/**/*.svelte",
    "src/routes/.well-known/**/*.ts",
    "tests/**/*.ts",
    "scripts/**/*.ts",
    "*.ts"
  ],
  "exclude": [
    "node_modules",
    "build",
    "dist",
    "drizzle",
    "var",
    ".platform-source"
  ]
}
`;

/** Replaces each exact text once, failing when a file no longer has it. */
async function rewriteGeneratedFile(directory, relative, replacements) {
  const file = path.join(directory, relative);
  let payload = await readFile(file, 'utf8');
  for (const [from, to] of replacements) {
    const first = payload.indexOf(from);
    if (first === -1 || payload.indexOf(from, first + 1) !== -1) {
      throw new Error(
        `${relative} does not have exactly one ${JSON.stringify(from)} to rewrite for the Kit 2 variant.`
      );
    }
    payload = `${payload.slice(0, first)}${to}${payload.slice(first + from.length)}`;
  }
  await writeFile(file, payload, 'utf8');
}

async function convertStarterToKitTwo(directory) {
  const manifestPath = path.join(directory, 'package.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  delete manifest.dependencies['@opentelemetry/api'];
  delete manifest.devDependencies['@sveltejs/kit'];
  manifest.dependencies['@sveltejs/kit'] = '2.70.1';
  manifest.devDependencies['@sveltejs/adapter-node'] = '5.5.7';
  manifest.devDependencies['@sveltejs/adapter-static'] = '3.0.11';
  await writeFile(
    manifestPath,
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8'
  );
  for (const [relative, payload] of [
    ['svelte.config.js', kitTwoSvelteConfig],
    ['vite.config.ts', kitTwoViteConfig],
    ['tsconfig.json', kitTwoTsconfig],
    ['tsconfig.quality.json', kitTwoTsconfigQuality]
  ]) {
    await writeFile(path.join(directory, relative), payload, 'utf8');
  }
  await rm(path.join(directory, 'src', 'env.ts'));
  const knipPath = path.join(directory, 'knip.json');
  const knip = JSON.parse(await readFile(knipPath, 'utf8'));
  knip.entry = knip.entry.filter((entry) => entry !== 'src/env.ts');
  knip.ignoreDependencies = (knip.ignoreDependencies ?? []).filter(
    (name) => name !== '@opentelemetry/api'
  );
  await writeFile(knipPath, `${JSON.stringify(knip, null, 2)}\n`, 'utf8');

  await rewriteGeneratedFile(directory, 'src/hooks.server.ts', [
    ["from '$app/env'", "from '$app/environment'"]
  ]);
  await rewriteGeneratedFile(
    directory,
    'src/lib/site/server/load-public-page.ts',
    [["from '$app/env'", "from '$app/environment'"]]
  );
  await rewriteGeneratedFile(
    directory,
    'src/routes/[locale]/+layout.server.ts',
    [
      [
        "import { PUBLIC_SITE_URL } from '$app/env/public';",
        "import { env } from '$env/dynamic/public';"
      ],
      ['siteUrl: PUBLIC_SITE_URL', 'siteUrl: env.PUBLIC_SITE_URL']
    ]
  );
  await rewriteGeneratedFile(directory, 'src/routes/robots.txt/+server.ts', [
    [
      "import { PUBLIC_SITE_URL } from '$app/env/public';",
      "import { env } from '$env/dynamic/public';"
    ],
    ['handleRobotsTxt(PUBLIC_SITE_URL)', 'handleRobotsTxt(env.PUBLIC_SITE_URL)']
  ]);
  await rewriteGeneratedFile(directory, 'src/routes/sitemap.xml/+server.ts', [
    [
      "import { PUBLIC_SITE_URL } from '$app/env/public';",
      "import { env } from '$env/dynamic/public';"
    ],
    ['siteUrl: PUBLIC_SITE_URL', 'siteUrl: env.PUBLIC_SITE_URL']
  ]);
  console.log(
    `The Kit 2 variant of ${path.basename(directory)} uses SvelteKit 2.70.1 and adapter-node 5.5.7.`
  );
}

/**
 * Start the built starter exactly as production does, wait for /healthz, run
 * the callback and stop it again.
 */
async function withProductionServer(directory, environment, callback) {
  const origin = productionOrigin;
  const child = spawn(process.execPath, ['build'], {
    cwd: directory,
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      CI: 'true',
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: '4175',
      DATABASE_URL: '',
      BETTER_AUTH_SECRET:
        'starter-verification-secret-with-at-least-32-characters',
      ORIGIN: origin,
      PUBLIC_SITE_URL: origin,
      MEDIA_ROOT: path.join(verificationDirectory, 'runtime-media'),
      ALLOW_CONTENT_FALLBACK: 'true',
      ...environment
    }
  });
  let output = '';
  child.stdout.on('data', (chunk) => {
    output += chunk;
  });
  child.stderr.on('data', (chunk) => {
    output += chunk;
  });
  const exited = new Promise((resolve) => {
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
  const pause = (milliseconds) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds));
  const cancellablePause = (milliseconds) => {
    let handle;
    const promise = new Promise((resolve) => {
      handle = setTimeout(resolve, milliseconds);
    });
    return { promise, cancel: () => clearTimeout(handle) };
  };

  try {
    let ready = false;
    let lastFailure;
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) {
        throw new Error(
          `The generated production server exited early with code ${
            child.exitCode
          }.\n${output}`
        );
      }
      try {
        const response = await fetch(`${origin}/healthz`);
        if (response.status === 200) {
          ready = true;
          break;
        }
        lastFailure = new Error(`healthz returned ${response.status}`);
      } catch (cause) {
        lastFailure = cause;
      }
      await pause(250);
    }
    if (!ready) {
      throw new Error(
        `The generated production server did not become ready: ${
          lastFailure instanceof Error
            ? lastFailure.message
            : String(lastFailure)
        }.\n${output}`
      );
    }
    await callback(origin);
    // The server stops by itself on SIGTERM: inline workers finish their
    // jobs and the pool closes. One that lingers would hang a deploy.
    child.kill('SIGTERM');
    const stopLimit = cancellablePause(60_000);
    const stopped = await Promise.race([exited, stopLimit.promise]).finally(
      stopLimit.cancel
    );
    if (!stopped || stopped.code !== 0) {
      throw new Error(
        `The production server did not stop cleanly after SIGTERM (${
          stopped ? `exit code ${stopped.code}` : 'still running after 60 s'
        }).\n${output}`
      );
    }
  } finally {
    if (child.exitCode === null) child.kill('SIGTERM');
    const exitGrace = cancellablePause(3_000);
    await Promise.race([exited, exitGrace.promise]).finally(exitGrace.cancel);
    if (child.exitCode === null) child.kill('SIGKILL');
  }
}

/**
 * The site handle, not SvelteKit, checks cross-site requests: another site's
 * form is refused, and an agent's token request and Bearer request, which
 * carry no Origin, are answered by the endpoint itself.
 */
async function verifyCrossSiteCheck(origin) {
  const refusal = /^Cross-site \w+ form submissions are forbidden$/u;
  const form = 'application/x-www-form-urlencoded';
  const request = async (pathname, method, headers, body) => {
    const response = await fetch(`${origin}${pathname}`, {
      method,
      headers,
      body,
      redirect: 'manual'
    });
    return {
      status: response.status,
      refused: response.status === 403 && refusal.test(await response.text())
    };
  };
  const elsewhere = 'https://elsewhere.example';
  const answers = {
    foreignForm: await request(
      '/admin/login',
      'POST',
      { 'content-type': form, origin: elsewhere },
      'email=a%40b.example'
    ),
    foreignRegistration: await request(
      '/api/auth/oauth2/register',
      'POST',
      { 'content-type': form, origin: elsewhere },
      'client_name=x'
    ),
    foreignBasic: await request('/api/v1/site', 'DELETE', {
      origin: elsewhere,
      authorization: 'Basic dXNlcjpwYXNz'
    }),
    bareDelete: await request('/api/v1/site', 'DELETE', {}),
    tokenRequest: await request(
      '/api/auth/oauth2/token',
      'POST',
      { 'content-type': form },
      'grant_type=authorization_code&code=invalid&client_id=invalid'
    ),
    bearerDelete: await request('/api/v1/site', 'DELETE', {
      authorization: 'Bearer invalid'
    })
  };
  const mustRefuse = [
    'foreignForm',
    'foreignRegistration',
    'foreignBasic',
    'bareDelete'
  ];
  const wrong = Object.entries(answers).filter(
    ([name, answer]) => answer.refused !== mustRefuse.includes(name)
  );
  if (
    wrong.length ||
    // The OAuth provider's own answer to the invalid grant, not just any other.
    answers.tokenRequest.status !== 400 ||
    answers.bearerDelete.status !== 405
  ) {
    throw new Error(
      `The cross-site request check answered unexpectedly: ${JSON.stringify(answers)}.`
    );
  }
}

async function verifyProductionStart(directory) {
  await withProductionServer(directory, {}, async (origin) => {
    const acceptanceConfiguration = JSON.parse(
      await readFile(path.join(directory, 'quality/public-site.json'), 'utf8')
    );
    const publicReceipts = await verifyPublicSite(acceptanceConfiguration, {
      origin
    });
    console.log(`Public route receipts: ${JSON.stringify(publicReceipts)}`);

    const discovery = await fetch(`${origin}/.well-known/opencode`);
    const discoveryBody = await discovery.json();
    if (
      discovery.status !== 200 ||
      discoveryBody?.mcp?.['carlina-starter']?.url !== `${origin}/api/mcp`
    ) {
      throw new Error(
        'The generated OpenCode discovery response is incomplete.'
      );
    }

    const openApi = await fetch(`${origin}/api/v1/openapi.json`);
    const openApiBody = await openApi.json();
    if (
      openApi.status !== 200 ||
      openApiBody?.openapi !== '3.1.0' ||
      !openApiBody?.paths?.['/api/v1/site'] ||
      !openApiBody?.paths?.['/api/v1/pages']
    ) {
      throw new Error(
        'The generated OpenAPI discovery response is incomplete.'
      );
    }

    const login = await fetch(`${origin}/admin/login`);
    const loginHtml = await login.text();
    if (
      login.status !== 200 ||
      !loginHtml.includes('class="auth-card"') ||
      !loginHtml.includes('id="carlinacms-theme"') ||
      !loginHtml.includes('id="carlinacms-theme-preference"')
    ) {
      throw new Error(
        'The generated authentication route did not receive the shared theme and auth shell.'
      );
    }

    const override = await fetch(`${origin}/admin/forgot-password`);
    const overrideHtml = await override.text();
    const engineScreen = await fetch(`${origin}/admin/reset-password`);
    const engineScreenHtml = await engineScreen.text();
    if (
      override.status !== 200 ||
      !overrideHtml.includes('data-site-override="forgot-password"') ||
      engineScreen.status !== 200 ||
      !engineScreenHtml.includes('Choose a password') ||
      engineScreenHtml.includes('data-site-override')
    ) {
      throw new Error(
        'A site route file did not replace its engine screen, or the engine mount stopped serving the others.'
      );
    }
    const unknownScreen = await fetch(`${origin}/admin/not-a-screen`, {
      redirect: 'manual'
    });
    const unknownEndpoint = await fetch(`${origin}/api/v1/not-an-endpoint`);
    const wrongMethod = await fetch(`${origin}/api/v1/site`, {
      method: 'DELETE',
      // The site handle refuses an unsafe request without a matching Origin
      // before the route answers, so the router's own 405 is what this checks.
      headers: { origin }
    });
    const unauthenticatedRest = await fetch(`${origin}/api/v1/site`);
    if (
      unknownScreen.status !== 303 ||
      !unknownScreen.headers.get('location')?.endsWith('/admin/login') ||
      unknownEndpoint.status !== 404 ||
      wrongMethod.status !== 405 ||
      wrongMethod.headers.get('allow') !== 'GET, HEAD' ||
      unauthenticatedRest.status !== 401
    ) {
      throw new Error(
        `The engine route mount answered unexpectedly: screen ${unknownScreen.status}, endpoint ${unknownEndpoint.status}, method ${wrongMethod.status} (${wrongMethod.headers.get('allow')}), REST ${unauthenticatedRest.status}.`
      );
    }

    await verifyCrossSiteCheck(origin);

    const publicDataResponse = await fetch(`${origin}/en/__data.json`);
    const publicData = await publicDataResponse.text();
    const forbiddenPublicKeys = [
      'creditPending',
      'definition',
      'editableSurfaces',
      'editorProfile',
      'editorTheme',
      'hasUnpublishedChanges',
      'issues',
      'isLive',
      'lockVersion',
      'needsReview',
      'persistenceAvailable',
      'sourceContentHash',
      'sourceMemberId',
      'sourcePageId',
      'sourceRevisionNumber',
      'sourceSnapshot',
      'stored',
      'translationBlockState',
      'translationFieldState',
      'translationReviewPolicy',
      'translationStatus'
    ];
    const leakedPublicKeys = forbiddenPublicKeys.filter((key) =>
      publicData.includes(`"${key}"`)
    );
    if (publicDataResponse.status !== 200 || leakedPublicKeys.length > 0) {
      throw new Error(
        `The generated anonymous page exposed private loader data: ${
          leakedPublicKeys.join(', ') || publicDataResponse.status
        }.`
      );
    }

    const protectedResource = await fetch(
      `${origin}/.well-known/oauth-protected-resource/api/mcp`
    );
    const protectedBody = await protectedResource.json();
    if (
      protectedResource.status !== 200 ||
      protectedBody?.resource !== `${origin}/api/mcp` ||
      !protectedBody?.authorization_servers?.length
    ) {
      throw new Error(
        'The generated protected-resource metadata is incomplete.'
      );
    }

    const unauthenticatedMcp = await fetch(`${origin}/api/mcp`);
    if (
      unauthenticatedMcp.status !== 401 ||
      !unauthenticatedMcp.headers.get('www-authenticate')
    ) {
      throw new Error(
        `The generated MCP endpoint returned ${
          unauthenticatedMcp.status
        } instead of an authentication challenge.`
      );
    }

    const missingMedia = await fetch(`${origin}/media/not-a-real-media-id`);
    if (missingMedia.status !== 404) {
      throw new Error(
        `The generated media endpoint returned ${
          missingMedia.status
        } instead of 404 for an unknown asset.`
      );
    }
  });
}

const firstRunAdministrator = {
  email: 'first-run-admin@starter.example',
  name: 'Starter First Run',
  password: 'first-run-temporary-Password-1',
  replacement: 'first-run-chosen-Password-2'
};

/**
 * Scenario A, last leg: the site that `pnpm run setup` prepared is served from
 * its database, the administrator it created signs in, replaces the temporary
 * password, edits the home page and publishes, and an anonymous visitor sees it.
 */
async function verifyFirstRunEditor(
  directory,
  environment,
  pageId,
  contentMediaId
) {
  const admin = firstRunAdministrator;
  await withProductionServer(directory, environment, async (origin) => {
    const about = await fetch(`${origin}/en/about`).then((response) =>
      response.text()
    );
    if (!about.includes(`/media/${contentMediaId}/social.jpg`)) {
      throw new Error(
        'The about page does not share the social image its content file names.'
      );
    }
    const social = await fetch(`${origin}/media/${contentMediaId}/social.jpg`);
    if (
      social.status !== 200 ||
      !social.headers.get('content-type')?.startsWith('image/')
    ) {
      throw new Error(
        `The social image the about page shares is served as ${social.status} ${social.headers.get('content-type')}.`
      );
    }
    const readHome = async () => {
      const response = await fetch(`${origin}/en`);
      return { status: response.status, html: await response.text() };
    };
    const before = await readHome();
    if (before.status !== 200 || !before.html.includes('A clear place')) {
      throw new Error(
        `The first-run site did not serve its seeded home page (${before.status}).`
      );
    }
    const login = await fetch(`${origin}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ email: admin.email, password: admin.password })
    });
    const cookies = (login.headers.getSetCookie?.() ?? []).map(
      (value) => value.split(';', 1)[0]
    );
    if (login.status !== 200 || cookies.length === 0) {
      throw new Error(
        `The first administrator could not sign in (${login.status}).`
      );
    }
    const cookie = cookies.join('; ');
    const gated = await fetch(`${origin}/admin`, {
      redirect: 'manual',
      headers: { accept: 'text/html', cookie }
    });
    if (
      gated.status !== 303 ||
      gated.headers.get('location') !== '/admin/change-password'
    ) {
      throw new Error(
        'The temporary-password gate did not hold the first administrator at the password change.'
      );
    }
    const change = await fetch(`${origin}/admin/change-password?/change`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        accept: 'text/html',
        'content-type': 'application/x-www-form-urlencoded',
        cookie,
        origin
      },
      body: new URLSearchParams({
        currentPassword: admin.password,
        newPassword: admin.replacement,
        confirmPassword: admin.replacement
      })
    });
    if (change.status !== 303 || change.headers.get('location') !== '/admin') {
      throw new Error(
        `The first administrator could not choose a password (${change.status}).`
      );
    }
    const dashboard = await fetch(`${origin}/admin`, {
      headers: { accept: 'text/html', cookie }
    });
    if (dashboard.status !== 200) {
      throw new Error(
        `The first administrator's dashboard returned ${dashboard.status}.`
      );
    }
    const headline = 'Edited on the first run.';
    const published = await fetch(`${origin}/api/admin/pages/${pageId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie, origin },
      body: JSON.stringify({ lockVersion: 1, h1: headline, intent: 'publish' })
    });
    if (published.status !== 200) {
      throw new Error(
        `Publishing an edit as the first administrator returned ${published.status}: ${await published.text()}`
      );
    }
    const after = await readHome();
    if (after.status !== 200 || !after.html.includes(headline)) {
      throw new Error(
        'The published edit is not visible to an anonymous visitor.'
      );
    }
    await verifyContentPresetPost(
      origin,
      cookie,
      'First post from the content preset'
    );
    await verifyInlineWorkers(origin, cookie, pageId);
  });
}

/** Polls `read` until it returns a value, for up to a minute. */
async function eventually(read, what) {
  const deadline = Date.now() + 60_000;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${what}.`);
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

async function queryStarterDatabase(sql, values = []) {
  const connection = await createConnection({
    host: starterDatabaseTarget.host,
    port: starterDatabaseTarget.port,
    user: starterDatabaseTarget.username,
    password: starterDatabaseTarget.password,
    database: starterDatabaseTarget.databaseName,
    timezone: 'Z'
  });
  try {
    const [rows] = await connection.query(sql, values);
    return rows;
  } finally {
    await connection.end();
  }
}

/**
 * The card preset runs its queues inside the web process. With no worker
 * process running, an uploaded image gets its derivatives and a scheduled
 * page is published. Making the schedule due in the database stands in for
 * the minute a publisher must wait.
 */
async function verifyInlineWorkers(origin, cookie, pageId) {
  const image = await sharp({
    create: {
      width: 800,
      height: 500,
      channels: 3,
      background: { r: 49, g: 95, b: 83 }
    }
  })
    .png()
    .toBuffer();
  const upload = new FormData();
  upload.set(
    'file',
    new File([image], 'inline-workers.png', { type: 'image/png' })
  );
  const uploaded = await fetch(`${origin}/api/admin/media`, {
    method: 'POST',
    headers: { cookie, origin },
    body: upload
  });
  const uploadBody = await uploaded.json().catch(() => ({}));
  const mediaId = uploadBody?.asset?.id ?? uploadBody?.data?.id;
  if (uploaded.status !== 200 || typeof mediaId !== 'string') {
    throw new Error(
      `Uploading an image returned ${uploaded.status}: ${JSON.stringify(uploadBody)}`
    );
  }
  const variants = await eventually(async () => {
    const [job] = await queryStarterDatabase(
      'SELECT status FROM media_jobs WHERE media_id = ?',
      [mediaId]
    );
    if (job?.status === 'failed') {
      throw new Error('The inline media worker failed the derivative job.');
    }
    if (job?.status !== 'completed') return undefined;
    const [row] = await queryStarterDatabase(
      'SELECT COUNT(*) AS total FROM media_variants WHERE media_id = ?',
      [mediaId]
    );
    return Number(row?.total ?? 0);
  }, 'the inline media worker to make derivatives');
  if (variants < 1) {
    throw new Error('The inline media worker completed without derivatives.');
  }

  const [page] = await queryStarterDatabase(
    'SELECT lock_version AS lockVersion FROM pages WHERE id = ?',
    [pageId]
  );
  const schedule = await fetch(`${origin}/admin/edit/en/_home?/schedule`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/x-www-form-urlencoded',
      'x-sveltekit-action': 'true',
      cookie,
      origin
    },
    body: new URLSearchParams({
      pageId,
      lockVersion: String(page?.lockVersion ?? ''),
      // The home page of a new site has never been scheduled.
      scheduleVersion: '0',
      publishAtIso: new Date(Date.now() + 10 * 60_000).toISOString()
    })
  });
  const scheduleBody = await schedule.text();
  if (schedule.status !== 200 || !scheduleBody.includes('page.scheduled')) {
    throw new Error(
      `Scheduling the home page returned ${schedule.status}: ${scheduleBody}`
    );
  }
  await queryStarterDatabase(
    'UPDATE page_publication_schedules SET publish_at = ? WHERE page_id = ? AND completed_at IS NULL AND cancelled_at IS NULL',
    [new Date(Date.now() - 1_000), pageId]
  );
  await eventually(async () => {
    const [row] = await queryStarterDatabase(
      'SELECT completed_at AS completedAt, error FROM page_publication_schedules WHERE page_id = ?',
      [pageId]
    );
    if (row?.error) {
      throw new Error(`The scheduled publication failed: ${row.error}`);
    }
    return row?.completedAt ? true : undefined;
  }, 'the inline publication worker to publish the scheduled page');
  console.log(
    `Inline workers made ${variants} derivatives and published a scheduled page in the web process.`
  );
}

/**
 * A site without the CRM, Booking, Payments or Calendar modules installs no
 * domain contracts: the engine never depends on them. The overrides name
 * every artifact, so only resolved packages count, never the override list.
 */
async function assertNoDomainContracts(directory) {
  const lockfile = await readFile(
    path.join(directory, 'pnpm-lock.yaml'),
    'utf8'
  );
  const store = await readdir(path.join(directory, 'node_modules', '.pnpm'));
  if (
    /@carlinacms\/domain-contracts@/.test(lockfile) ||
    store.some((entry) => entry.startsWith('@carlinacms+domain-contracts@'))
  ) {
    throw new Error(
      'The core-only starter installed @carlinacms/domain-contracts.'
    );
  }
  console.log('The core-only starter installs no domain contracts.');
}

/**
 * The rich-text editor relies on one copy of prosemirror-model: two copies
 * break its instanceof checks and node identity.
 */
async function assertSingleProseMirrorModel(directory) {
  const store = await readdir(path.join(directory, 'node_modules', '.pnpm'));
  const copies = store.filter((entry) =>
    entry.startsWith('prosemirror-model@')
  );
  if (copies.length !== 1) {
    throw new Error(
      `The starter installed ${copies.length} copies of prosemirror-model: ${
        copies.join(', ') || 'none'
      }.`
    );
  }
  console.log(`The starter installs one prosemirror-model (${copies[0]}).`);
}

/** Installs a generated site from the packed tarballs, never the registry. */
async function writeArtifactWorkspace(directory) {
  const overrideLines = artifactManifest.packages
    .map((artifact) => {
      const relativeArchive = path
        .relative(directory, path.join(packageArtifactDirectory, artifact.file))
        .replaceAll('\\', '/');
      return `  '${artifact.name}': 'file:${relativeArchive}'`;
    })
    .join('\n');
  await writeFile(
    path.join(directory, 'pnpm-workspace.yaml'),
    `packages: []\n\n` +
      `overrides:\n${overrideLines}\n\n` +
      `allowBuilds:\n` +
      `  esbuild: true\n` +
      `  sharp: true\n`,
    'utf8'
  );
}

const contentFixtureKey = 'fixture-harbour';

/**
 * Scenario A edits content files, not code: an image joins
 * content/media.json, the home page uses it as its hero and the about page
 * as its social image. The full tier's setup must import and link it.
 */
async function addContentFixture(directory) {
  const file = `${contentFixtureKey}.jpg`;
  const image = await sharp({
    create: {
      width: 1600,
      height: 900,
      channels: 3,
      background: { r: 168, g: 198, b: 168 }
    }
  })
    .jpeg({ quality: 80 })
    .toBuffer();
  await writeFile(path.join(directory, 'content', 'media', file), image);
  const mediaPath = path.join(directory, 'content', 'media.json');
  const media = JSON.parse(await readFile(mediaPath, 'utf8'));
  media.assets.push({
    key: contentFixtureKey,
    file,
    sha256: createHash('sha256').update(image).digest('hex'),
    mimeType: 'image/jpeg',
    alt: { en: 'A pale green field', pl: 'Bladozielone pole' }
  });
  await writeFile(mediaPath, `${JSON.stringify(media, null, 2)}\n`, 'utf8');
  const pagesPath = path.join(directory, 'content', 'pages.json');
  const content = JSON.parse(await readFile(pagesPath, 'utf8'));
  const home = content.pages.find((page) => page.key === 'home');
  const about = content.pages.find((page) => page.key === 'about');
  home.hero = { media: contentFixtureKey };
  about.translations.en.seo.socialImage = contentFixtureKey;
  await writeFile(pagesPath, `${JSON.stringify(content, null, 2)}\n`, 'utf8');
}

/** The seed linked the fixture image to both pages and protected it. */
/**
 * After an editor has published a change, running the seed again (as a
 * repeated `pnpm run setup` does) must leave every page and publication as
 * it was.
 */
async function verifySeedLeavesEditsAlone(directory, environment) {
  const state = () =>
    queryStarterDatabase(
      `SELECT p.id, p.status, p.lock_version AS lockVersion, p.h1,
         p.translation_status AS translationStatus,
         CAST(pp.snapshot AS CHAR) AS snapshot
       FROM pages p LEFT JOIN page_publications pp ON pp.page_id = p.id
       ORDER BY p.id`
    ).then((rows) => JSON.stringify(rows));
  const before = await state();
  await run('pnpm', ['db:seed'], directory, { env: environment });
  if ((await state()) !== before) {
    throw new Error('Running the seed again changed pages after an edit.');
  }
}

async function verifyContentMediaLinks(seedPrefix) {
  const [home] = await queryStarterDatabase(
    'SELECT hero_media_id AS heroMediaId FROM pages WHERE id = ?',
    [`${seedPrefix}-home-en`]
  );
  const [about] = await queryStarterDatabase(
    'SELECT social_media_id AS socialMediaId FROM pages WHERE id = ?',
    [`${seedPrefix}-about-en`]
  );
  const [asset] = await queryStarterDatabase(
    'SELECT id FROM media_assets WHERE original_filename = ?',
    [`${contentFixtureKey}.jpg`]
  );
  if (
    !asset?.id ||
    home?.heroMediaId !== asset.id ||
    about?.socialMediaId !== asset.id
  ) {
    throw new Error(
      'Setup did not link the content image to the pages that use it.'
    );
  }
  const usages = await queryStarterDatabase(
    "SELECT owner_id AS ownerId, field FROM media_usages WHERE media_id = ? AND owner_type = 'page' ORDER BY owner_id",
    [asset.id]
  );
  const fields = usages.map((usage) => `${usage.ownerId}:${usage.field}`);
  for (const expected of [
    `${seedPrefix}-about-en:social`,
    `${seedPrefix}-home-en:hero`,
    `${seedPrefix}-home-pl:hero`
  ]) {
    if (!fields.includes(expected)) {
      throw new Error(
        `The content image has no ${expected} usage: ${fields.join(', ')}.`
      );
    }
  }
  const [publication] = await queryStarterDatabase(
    'SELECT snapshot FROM page_publications WHERE page_id = ?',
    [`${seedPrefix}-home-en`]
  );
  const snapshot =
    typeof publication?.snapshot === 'string'
      ? JSON.parse(publication.snapshot)
      : publication?.snapshot;
  if (snapshot?.hero !== `/media/${asset.id}`) {
    throw new Error('The home page publication does not carry its hero.');
  }
  // Setup seeds before it imports the media, so the seed's first revision
  // must be completed when the media is linked, or restoring it drops the
  // image.
  const [revision] = await queryStarterDatabase(
    "SELECT snapshot FROM revisions WHERE entity_type = 'page' AND entity_id = ? AND revision_number = 1",
    [`${seedPrefix}-home-en`]
  );
  const revisionSnapshot =
    typeof revision?.snapshot === 'string'
      ? JSON.parse(revision.snapshot)
      : revision?.snapshot;
  if (revisionSnapshot?.hero !== `/media/${asset.id}`) {
    throw new Error("The home page's first revision does not carry its hero.");
  }
  return asset.id;
}

const staticSiteId = 'carlina-static';

/** Drops every table the previous leg left, so a second setup starts empty. */
async function emptyStarterSchema() {
  const connection = await createConnection({
    host: starterDatabaseTarget.host,
    port: starterDatabaseTarget.port,
    user: starterDatabaseTarget.username,
    password: starterDatabaseTarget.password,
    database: starterDatabaseTarget.databaseName
  });
  try {
    const [tables] = await connection.query(
      'SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE()'
    );
    await connection.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const table of tables) {
      await connection.query(`DROP TABLE \`${table.name}\``);
    }
    await connection.query('SET FOREIGN_KEY_CHECKS = 1');
  } finally {
    await connection.end();
  }
  await assertEmptyStarterSchema();
}

const htmlTitle = (html) => /<title>([^<]*)<\/title>/u.exec(html)?.[1];

/**
 * The content preset declares a posts collection with no module of its own.
 * The signed-in administrator saves and publishes a post through the same
 * form actions the collection editor uses, then an anonymous visitor reads it
 * on its detail page and in the list.
 */
async function verifyContentPresetPost(origin, cookie, title) {
  const action = async (pathname, fields) => {
    const response = await fetch(`${origin}${pathname}`, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/x-www-form-urlencoded',
        'x-sveltekit-action': 'true',
        cookie,
        origin
      },
      body: new URLSearchParams(fields)
    });
    return {
      status: response.status,
      body: await response.json().catch(() => null)
    };
  };
  const values = JSON.stringify({
    title,
    summary: 'Created through the collection action the admin editor uses.',
    body: '<p>Read back anonymously from the public detail page.</p>'
  });
  const created = await action('/admin/collections/posts/new?/save', {
    values,
    slug: 'first-content-post',
    tags: '',
    lockVersion: '0'
  });
  const location =
    created.body?.type === 'redirect' ? created.body.location : '';
  const recordId = /\/admin\/collections\/posts\/([^/?]+)/u.exec(location)?.[1];
  if (created.status !== 200 || !recordId) {
    throw new Error(
      `Creating a post returned ${created.status}: ${JSON.stringify(created.body)}`
    );
  }
  const published = await action(
    `/admin/collections/posts/${recordId}?/publish`,
    {
      values,
      slug: 'first-content-post',
      tags: '',
      lockVersion: '1',
      markTranslationReviewed: 'true'
    }
  );
  if (
    published.status !== 200 ||
    published.body?.type !== 'success' ||
    !JSON.stringify(published.body).includes('collections.published')
  ) {
    throw new Error(
      `Publishing a post returned ${published.status}: ${JSON.stringify(published.body)}`
    );
  }
  const detail = await fetch(`${origin}/en/posts/first-content-post`);
  const detailHtml = await detail.text();
  if (detail.status !== 200 || !detailHtml.includes(title)) {
    throw new Error(
      `The published post is not on its detail page (${detail.status}).`
    );
  }
  const list = await fetch(`${origin}/en/posts`);
  const listHtml = await list.text();
  if (list.status !== 200 || !listHtml.includes(title)) {
    throw new Error(
      `The published post is not in the public list (${list.status}).`
    );
  }
  const dataResponse = await fetch(
    `${origin}/en/posts/first-content-post/__data.json`
  );
  const data = await dataResponse.text();
  if (dataResponse.status !== 200 || !data.includes(title)) {
    throw new Error(
      `The published post's page data did not load (${dataResponse.status}).`
    );
  }
  if (
    data.includes('"editableSurfaces"') ||
    data.includes('"sourceSnapshot"') ||
    data.includes('"editorProfile"')
  ) {
    throw new Error('The public post data exposed editorial fields.');
  }
  console.log('The content preset created, published and served a post.');
}

/**
 * Scenario A on the static tier: create, install from the tarballs, edit the
 * content files (a new page, a navigation entry, a redirect and an image),
 * check and build with no database, and serve the result as the supported
 * hosts do. With a database, the same site then moves to the full tier:
 * one setup seeds it from the same files, images linked, and its server
 * serves the same pages.
 */
async function verifyStaticTier(cliPackageRoot, workDirectory) {
  const directory = path.join(workDirectory, 'static-site');
  await run(
    'node',
    [
      path.join(cliPackageRoot, 'src', 'cli.mjs'),
      'create',
      directory,
      ...creationArguments.map((value) =>
        value === 'carlina-starter' ? staticSiteId : value
      ),
      '--tier',
      'static'
    ],
    workDirectory
  );
  if (kitTwoVariant) await convertStarterToKitTwo(directory);
  const manifestPath = path.join(directory, 'package.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (manifest.carlinacms?.tier !== 'static') {
    throw new Error('create --tier static did not mark the site static.');
  }
  await writeArtifactWorkspace(directory);

  // An agent's content edit: a page with a navigation entry, a redirect
  // from its old address, and an image.
  await addContentFixture(directory);
  const pagesPath = path.join(directory, 'content', 'pages.json');
  const content = JSON.parse(await readFile(pagesPath, 'utf8'));
  const contactPage = (slug, title, description) => ({
    slug,
    updatedAt: '2026-12-17',
    title,
    introduction: description,
    body: `<p>${description}</p>`,
    seo: { description }
  });
  content.pages.push({
    key: 'contact',
    translations: {
      en: {
        ...contactPage('contact', 'Contact us', 'How to reach the team.'),
        // A link to a redirected address must not stop the prerender.
        body: '<p>How to reach the team, also at <a href="/en/reach-us">the old address</a>.</p>'
      },
      pl: contactPage('kontakt', 'Kontakt', 'Jak skontaktować się z zespołem.')
    }
  });
  await writeFile(pagesPath, `${JSON.stringify(content, null, 2)}\n`, 'utf8');
  const navigationPath = path.join(directory, 'content', 'navigation.json');
  const navigation = JSON.parse(await readFile(navigationPath, 'utf8'));
  navigation.areas.primary.push({
    page: 'contact',
    labels: { en: 'Contact', pl: 'Kontakt' }
  });
  await writeFile(
    navigationPath,
    `${JSON.stringify(navigation, null, 2)}\n`,
    'utf8'
  );
  const redirectsPath = path.join(directory, 'content', 'redirects.json');
  const redirects = JSON.parse(await readFile(redirectsPath, 'utf8'));
  redirects.redirects.push({
    from: '/en/reach-us',
    to: '/en/contact',
    status: 301
  });
  await writeFile(
    redirectsPath,
    `${JSON.stringify(redirects, null, 2)}\n`,
    'utf8'
  );

  await run('pnpm', ['install'], directory);
  await assertSingleProseMirrorModel(directory);
  await run('pnpm', ['content:verify'], directory);
  const doctor = await run(
    'pnpm',
    ['exec', 'carlinacms', 'doctor', '--json'],
    directory,
    { capture: true }
  );
  if (!doctor.stdout.includes('Static tier')) {
    throw new Error('doctor did not recognise the static tier.');
  }
  await run('pnpm', ['quality:static'], directory);
  await run('pnpm', ['test'], directory, { env: { DATABASE_URL: '' } });
  await run('pnpm', ['build'], directory, { env: { DATABASE_URL: '' } });

  const build = path.join(directory, 'build');
  const read = (relative) => readFile(path.join(build, relative), 'utf8');
  for (const relative of [
    'index.html',
    '404.html',
    'en.html',
    'pl.html',
    'en/about.html',
    'pl/o-stronie.html',
    'en/contact.html',
    'pl/kontakt.html',
    'sitemap.xml',
    'robots.txt',
    '_headers',
    '_redirects',
    `media/${contentFixtureKey}/social.jpg`
  ]) {
    if (!(await pathExists(path.join(build, relative)))) {
      throw new Error(`The static build has no ${relative}.`);
    }
  }
  for (const relative of [
    'index.js',
    'handler.js',
    'admin',
    'api',
    'healthz'
  ]) {
    if (await pathExists(path.join(build, relative))) {
      throw new Error(`The static build contains ${relative}.`);
    }
  }
  const home = await read('en.html');
  const pictureSources = [...home.matchAll(/srcset="([^"]+)"/gu)].flatMap(
    (match) => match[1].split(',').map((entry) => entry.trim().split(' ')[0])
  );
  if (!home.includes('<picture') || pictureSources.length === 0) {
    throw new Error('The static home page does not render its hero picture.');
  }
  for (const source of pictureSources) {
    if (!(await pathExists(path.join(build, source)))) {
      throw new Error(`The hero picture names ${source}, which was not built.`);
    }
  }
  if (
    !(await read('en/about.html')).includes(
      `/media/${contentFixtureKey}/social.jpg`
    )
  ) {
    throw new Error('The static about page does not share its social image.');
  }
  if (!/href="[./]*en\/contact"/u.test(await read('en.html'))) {
    throw new Error('The new navigation entry is not in the static header.');
  }
  if ((await read('en.html')).includes('/admin/login')) {
    throw new Error(
      'The static footer links to an editor that does not exist.'
    );
  }
  const chooser = await read('index.html');
  if (
    !chooser.includes('/choose-language.js') ||
    !chooser.includes('url=/en') ||
    !chooser.includes('hreflang="pl"')
  ) {
    throw new Error('The static / does not choose a language.');
  }
  // Pages outside a locale route take the default locale, not a placeholder.
  for (const page of [chooser, await read('404.html')]) {
    if (!page.includes('<html lang="en" dir="ltr">')) {
      throw new Error(
        'A static page outside the locale routes lacks the default locale.'
      );
    }
  }
  // The sitemap dates each page from its content file, not from the build.
  if (!(await read('sitemap.xml')).includes('<lastmod>2026-07-25')) {
    throw new Error('The static sitemap has no lastmod from the content.');
  }
  if ((await read('_redirects')).trim() !== '/en/reach-us /en/contact 301') {
    throw new Error('The static _redirects file does not hold the redirect.');
  }

  // Served as Cloudflare Pages and Netlify serve it.
  await run('pnpm', ['test:public'], directory);
  const server = spawn(
    process.execPath,
    ['scripts/static-server.mjs', '4181'],
    { cwd: directory, stdio: ['ignore', 'pipe', 'inherit'] }
  );
  const titles = new Map();
  try {
    await new Promise((resolve, reject) => {
      server.stdout.once('data', resolve);
      server.once('exit', () => reject(new Error('The static server exited.')));
    });
    const origin = 'http://127.0.0.1:4181';
    const page = await fetch(`${origin}/en/about`);
    for (const [name, expected] of [
      ['x-content-type-options', 'nosniff'],
      ['referrer-policy', 'strict-origin-when-cross-origin'],
      ['cross-origin-opener-policy', 'same-origin']
    ]) {
      if (page.headers.get(name) !== expected) {
        throw new Error(`The static site does not send ${name}: ${expected}.`);
      }
    }
    if (
      !page.headers
        .get('content-security-policy')
        ?.startsWith("default-src 'self';")
    ) {
      throw new Error('The static site sends no Content-Security-Policy.');
    }
    const missing = await fetch(`${origin}/en/no-such-page`);
    if (
      missing.status !== 404 ||
      !(await missing.text()).includes('Page not found.')
    ) {
      throw new Error(
        `An unknown static path returned ${missing.status} without the 404 page.`
      );
    }
    const slashed = await fetch(`${origin}/en/about/`, { redirect: 'manual' });
    if (
      slashed.status !== 308 ||
      slashed.headers.get('location') !== '/en/about'
    ) {
      throw new Error('The static server kept a trailing-slash address.');
    }
    const moved = await fetch(`${origin}/en/reach-us`, { redirect: 'manual' });
    if (
      moved.status !== 301 ||
      moved.headers.get('location') !== '/en/contact'
    ) {
      throw new Error('The static redirect did not answer 301 to /en/contact.');
    }
    for (const pagePath of ['/en', '/pl', '/en/about', '/pl/kontakt']) {
      titles.set(
        pagePath,
        htmlTitle(await (await fetch(`${origin}${pagePath}`)).text())
      );
    }
  } finally {
    server.kill();
  }
  if (!starterDatabaseUrl) return [];

  // The same site moves to the full tier: one field and one setup.
  delete manifest.carlinacms.tier;
  await writeFile(
    manifestPath,
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8'
  );
  await emptyStarterSchema();
  const environment = {
    DATABASE_URL: starterDatabaseUrl,
    MEDIA_ROOT: path.join(workDirectory, 'static-site-media'),
    ALLOW_CONTENT_FALLBACK: 'false'
  };
  await run(
    'pnpm',
    [
      'run',
      'setup',
      '--email',
      'static-admin@starter.example',
      '--name',
      'Static Admin'
    ],
    directory,
    {
      env: {
        ...environment,
        BOOTSTRAP_ADMIN_PASSWORD: firstRunAdministrator.password
      }
    }
  );
  await rm(path.join(directory, '.env'));
  const seedPrefix = `site-${createHash('sha256')
    .update(staticSiteId)
    .digest('hex')
    .slice(0, 12)}`;
  const mediaId = await verifyContentMediaLinks(seedPrefix);
  await run('pnpm', ['build'], directory);
  await withProductionServer(
    directory,
    { ...environment, ALLOW_CONTENT_FALLBACK: 'true' },
    async (origin) => {
      for (const [pagePath, title] of titles) {
        const response = await fetch(`${origin}${pagePath}`);
        const html = await response.text();
        if (response.status !== 200 || htmlTitle(html) !== title) {
          throw new Error(
            `The full tier serves ${pagePath} as "${htmlTitle(html)}" (${response.status}); the static build had "${title}".`
          );
        }
      }
      const about = await (await fetch(`${origin}/en/about`)).text();
      if (!about.includes(`/media/${mediaId}/social.jpg`)) {
        throw new Error('The full tier lost the about page’s social image.');
      }
      const moved = await fetch(`${origin}/en/reach-us`, {
        redirect: 'manual',
        headers: { accept: 'text/html' }
      });
      if (
        !new URL(moved.headers.get('location') ?? '', origin).pathname.endsWith(
          '/en/contact'
        )
      ) {
        throw new Error('The full tier did not seed the content redirect.');
      }
    }
  );
  return ['static-to-full-tier-seed'];
}

const creationArguments = [
  '--name',
  'CarlinaStarterVerification',
  '--site-id',
  'carlina-starter',
  '--package-name',
  'carlina-starter-verification',
  '--site-url',
  'https://starter.example',
  '--country-code',
  'FI',
  '--mail-from',
  'website@starter.example'
];

function captureNode(arguments_, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, arguments_, {
      cwd,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.once('error', reject);
    child.once('exit', (code) => resolve({ code, stdout, stderr }));
  });
}

/**
 * Every former creation profile is built twice by the packed CLI: directly with
 * `create --with`, and from the ordinary starter by `add`ing its recipes one at
 * a time. The two trees must be identical, and doctor's recipe check must pass
 * on both. The full profile is also built in the opposite order. No packages
 * are installed and no database is touched.
 */
async function verifyRecipeAdditions(cliPackageRoot, workDirectory) {
  const cli = path.join(cliPackageRoot, 'src', 'cli.mjs');
  const recipeRoot = path.join(cliPackageRoot, 'template', 'recipes');
  const catalogue = JSON.parse(
    await readFile(path.join(recipeRoot, 'catalogue.json'), 'utf8')
  );
  const recipes = new Map();
  for (const entry of await readdir(recipeRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    recipes.set(
      entry.name,
      JSON.parse(
        await readFile(path.join(recipeRoot, entry.name, 'recipe.json'), 'utf8')
      )
    );
  }
  const closure = (names) => {
    const found = new Set();
    const visit = (id) => {
      if (found.has(id)) return;
      found.add(id);
      for (const required of recipes.get(id).requires ?? []) visit(required);
    };
    names.forEach(visit);
    return [...found].sort((a, b) => recipes.get(a).rank - recipes.get(b).rank);
  };
  const create = (directory, extra = []) =>
    run(
      'node',
      [cli, 'create', directory, ...creationArguments, ...extra],
      workDirectory,
      { capture: true }
    );
  const recipeCheck = async (directory) => {
    const { stdout } = await captureNode(
      [cli, 'doctor', '--json', '--cwd', directory],
      workDirectory
    );
    const state = JSON.parse(stdout).checks.find(
      (check) => check.code === 'recipe-state'
    );
    if (state?.status !== 'ok') {
      throw new Error(
        `doctor did not verify the recipes in ${path.basename(directory)}: ${state?.message ?? 'no recipe check'}`
      );
    }
  };
  const compare = async (left, right, label) => {
    const [a, b] = await Promise.all([
      directorySnapshot(left),
      directorySnapshot(right)
    ]);
    const different = [
      ...new Set([...Object.keys(a), ...Object.keys(b)])
    ].filter((file) => a[file] !== b[file]);
    if (different.length > 0) {
      throw new Error(
        `${label}: adding recipes one at a time differs from direct creation in ${different.join(', ')}.`
      );
    }
  };
  const base = path.join(workDirectory, 'recipe-additions');
  await mkdir(base, { recursive: true });
  let built = 0;
  for (const [profile, names] of Object.entries(catalogue.profiles)) {
    const ids = closure(names);
    const direct = path.join(base, `${profile}-direct`);
    const added = path.join(base, `${profile}-added`);
    await create(direct, ['--with', profile]);
    await create(added);
    for (const id of ids) {
      await run('node', [cli, 'add', id, '--cwd', added], workDirectory, {
        capture: true
      });
    }
    await compare(added, direct, profile);
    await recipeCheck(direct);
    await recipeCheck(added);
    built += 1;
  }
  const full = Object.keys(catalogue.profiles).at(-1);
  const reversed = path.join(base, 'reversed');
  await create(reversed);
  for (const id of closure(catalogue.profiles[full]).reverse()) {
    await run('node', [cli, 'add', id, '--cwd', reversed], workDirectory, {
      capture: true
    });
  }
  await compare(
    reversed,
    path.join(base, `${full}-direct`),
    `${full} reversed`
  );
  console.log(
    `Recipes: ${built} creation profiles built by adding recipes one at a time equal their direct creation.`
  );
}

async function fileDigest(target) {
  return createHash('sha256')
    .update(await readFile(target))
    .digest('hex');
}

async function directorySnapshot(directory, prefix = '') {
  const result = {};
  for (const entry of await readdir(directory, {
    withFileTypes: true
  })) {
    const relative = path.join(prefix, entry.name);
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      Object.assign(result, await directorySnapshot(target, relative));
    } else {
      result[relative.replaceAll('\\', '/')] = await fileDigest(target);
    }
  }
  return result;
}

async function unresolvedTemplateTokens(directory, prefix = '') {
  const result = [];
  for (const entry of await readdir(directory, {
    withFileTypes: true
  })) {
    const relative = path.join(prefix, entry.name);
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      result.push(...(await unresolvedTemplateTokens(target, relative)));
      continue;
    }
    if (
      !/\.(?:css|example|html|js|json|md|mjs|svelte|svg|ts|yaml|yml)$/.test(
        entry.name
      )
    ) {
      continue;
    }
    const tokens = (await readFile(target, 'utf8')).match(
      /__(?:CARLINACMS|PACKAGE|SITE)_[A-Z0-9_]+__/g
    );
    for (const token of tokens ?? []) {
      result.push(`${relative.replaceAll('\\', '/')}: ${token}`);
    }
  }
  return result;
}

if (!suppliedPackageArtifacts) {
  await run('node', ['scripts/verify-package-artifacts.mjs']);
}
const artifactManifest = JSON.parse(
  await readFile(path.join(packageArtifactDirectory, 'manifest.json'), 'utf8')
);
if (
  typeof artifactManifest.release !== 'string' ||
  !artifactManifest.release ||
  !Array.isArray(artifactManifest.packages) ||
  artifactManifest.packages.length === 0
) {
  throw new Error('The package artifact manifest is empty or invalid.');
}
const artifactNames = new Set();
const artifactFiles = new Set();
for (const artifact of artifactManifest.packages) {
  if (
    !/^@carlinacms\/[a-z0-9-]+$/.test(artifact.name) ||
    !/^[a-z0-9][a-z0-9._-]*\.tgz$/.test(artifact.file) ||
    !/^[a-f0-9]{64}$/.test(artifact.sha256) ||
    artifact.version !== artifactManifest.release ||
    artifactNames.has(artifact.name) ||
    artifactFiles.has(artifact.file)
  ) {
    throw new Error('The package artifact manifest has an invalid entry.');
  }
  artifactNames.add(artifact.name);
  artifactFiles.add(artifact.file);
  if (
    (await fileDigest(path.join(packageArtifactDirectory, artifact.file))) !==
    artifact.sha256
  ) {
    throw new Error(`The ${artifact.name} tarball does not match its SHA-256.`);
  }
}

verificationDirectory = await mkdtemp(
  path.join(tmpdir(), 'carlinacms-starter-verification-')
);
assertSafeTarget(verificationDirectory);
siteDirectory = path.join(verificationDirectory, 'site');

let completed = false;
try {
  const cliArtifact = artifactManifest.packages.find(
    (item) => item.name === '@carlinacms/cli'
  );
  if (!cliArtifact) {
    throw new Error('The packed CLI artifact is missing.');
  }
  const cliExtractDirectory = path.join(verificationDirectory, 'cli-package');
  await mkdir(cliExtractDirectory, { recursive: true });
  await run(
    'tar',
    [
      '-xf',
      path.join(packageArtifactDirectory, cliArtifact.file),
      '-C',
      cliExtractDirectory
    ],
    verificationDirectory
  );
  await run(
    'node',
    [
      path.join(cliExtractDirectory, 'package', 'src', 'cli.mjs'),
      'create',
      siteDirectory,
      ...creationArguments,
      // The content preset: pages, a posts collection, inline queues.
      '--preset',
      'content'
    ],
    verificationDirectory
  );
  if (kitTwoVariant) await convertStarterToKitTwo(siteDirectory);

  await verifyRecipeAdditions(
    path.join(cliExtractDirectory, 'package'),
    verificationDirectory
  );

  const manifestPath = path.join(siteDirectory, 'package.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  await writeArtifactWorkspace(siteDirectory);

  const generatedSource = await directorySnapshot(
    path.join(siteDirectory, 'src')
  );
  const unresolvedTokens = await unresolvedTemplateTokens(siteDirectory);
  const requiredGeneratedFiles = [
    'AGENTS.md',
    '.env.example',
    '.env.production.example',
    '.github/dependabot.yml',
    '.github/workflows/ci.yml',
    'scripts/media-worker.ts',
    'scripts/durable-work-worker.ts',
    'scripts/seed.ts',
    'src/routes/admin/+layout.server.ts',
    'src/routes/admin/+layout.svelte',
    'src/routes/admin/[...path]/+page.server.ts',
    'src/routes/admin/[...path]/+page.ts',
    'src/routes/admin/[...path]/+page.svelte',
    'src/routes/api/[...path]/+server.ts',
    'src/routes/.well-known/oauth-authorization-server/+server.ts',
    'src/routes/.well-known/opencode/+server.ts',
    'src/routes/healthz/+server.ts',
    'src/lib/site/collections.ts',
    'src/routes/[locale]/posts/+page.server.ts',
    'src/routes/[locale]/posts/[slug]/+page.server.ts'
  ];
  const missingGeneratedFiles = [];
  for (const relative of requiredGeneratedFiles) {
    if (!(await pathExists(path.join(siteDirectory, relative)))) {
      missingGeneratedFiles.push(relative);
    }
  }
  const siteModuleSource = await readFile(
    path.join(siteDirectory, 'src/lib/site/module.ts'),
    'utf8'
  );
  if (!siteModuleSource.includes('collections: siteCollections')) {
    throw new Error(
      'The content preset did not declare its posts collection in the site module.'
    );
  }
  if (
    Object.keys(generatedSource).length === 0 ||
    missingGeneratedFiles.length > 0
  ) {
    throw new Error(
      `Starter generation is missing required files: ${
        missingGeneratedFiles.join(', ') || 'generated source'
      }.`
    );
  }
  // The engine mounts administration screens and API endpoints through two
  // rest routes; a starter keeps at most eight route files for both.
  const mountFiles = Object.keys(generatedSource).filter(
    (relative) =>
      relative.startsWith('routes/admin/') || relative.startsWith('routes/api/')
  );
  if (mountFiles.length > 8) {
    throw new Error(
      `The starter writes ${mountFiles.length} administration and API route files; at most eight are expected: ${mountFiles.join(', ')}.`
    );
  }
  if (unresolvedTokens.length > 0) {
    throw new Error(
      `Starter generation left unresolved tokens: ${unresolvedTokens.join(
        ', '
      )}.`
    );
  }

  await addContentFixture(siteDirectory);
  await run('pnpm', ['install'], siteDirectory);
  await assertNoDomainContracts(siteDirectory);
  await assertSingleProseMirrorModel(siteDirectory);
  await run('pnpm', ['content:verify'], siteDirectory);

  const installedCarlinaPackages = new Set(
    [
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.devDependencies ?? {})
    ].filter((name) => name.startsWith('@carlinacms/'))
  );
  for (const artifact of artifactManifest.packages.filter((item) =>
    installedCarlinaPackages.has(item.name)
  )) {
    const installedPath = path.join(
      siteDirectory,
      'node_modules',
      ...artifact.name.split('/')
    );
    const resolved = await realpath(installedPath);
    if (resolved.startsWith(path.join(repositoryRoot, 'packages') + path.sep)) {
      throw new Error(
        `${artifact.name} resolved to workspace source instead of a tarball.`
      );
    }
  }

  const snapshotMigrations = () =>
    directorySnapshot(path.join(siteDirectory, 'drizzle'));
  const seedPrefix = `site-${createHash('sha256')
    .update('carlina-starter')
    .digest('hex')
    .slice(0, 12)}`;
  let persistentEnvironment;
  let contentMediaId;
  if (starterDatabaseUrl) {
    // Scenario A: `pnpm run setup` alone prepares the environment, the initial
    // migration, the schema, the baseline and seed, and the administrator.
    await assertEmptyStarterSchema();
    persistentEnvironment = {
      DATABASE_URL: starterDatabaseUrl,
      MEDIA_ROOT: path.join(verificationDirectory, 'media'),
      ALLOW_CONTENT_FALLBACK: 'false'
    };
    const setupArguments = [
      'run',
      'setup',
      '--email',
      firstRunAdministrator.email,
      '--name',
      firstRunAdministrator.name
    ];
    const firstSetup = await run('pnpm', setupArguments, siteDirectory, {
      capture: true,
      env: {
        ...persistentEnvironment,
        BOOTSTRAP_ADMIN_PASSWORD: firstRunAdministrator.password
      }
    });
    for (const expected of [
      'Initial migration',
      'Migrations',
      'Site baseline and seed content',
      'Created administrator',
      'Content media',
      'pnpm dev'
    ]) {
      if (!firstSetup.stdout.includes(expected)) {
        throw new Error(`The first setup run did not report "${expected}".`);
      }
    }
    const generatedEnvironment = await readFile(
      path.join(siteDirectory, '.env'),
      'utf8'
    );
    if (
      !/^BETTER_AUTH_SECRET=(?!replace-with)\S{32,}$/mu.test(
        generatedEnvironment
      ) ||
      !/^MEDIA_ROOT=\.\/var\/media$/mu.test(generatedEnvironment) ||
      !generatedEnvironment
        .split(/\r?\n/u)
        .includes(`DATABASE_URL=${starterDatabaseUrl}`) ||
      firstSetup.stdout.includes(starterDatabaseUrl) ||
      firstSetup.stderr.includes(starterDatabaseUrl)
    ) {
      throw new Error('Setup wrote an unexpected .env.');
    }
    const pagesWithoutRevision = await queryStarterDatabase(
      "SELECT p.id FROM pages p LEFT JOIN revisions r ON r.entity_type = 'page' AND r.entity_id = p.id WHERE p.published_at IS NOT NULL AND r.id IS NULL"
    );
    if (pagesWithoutRevision.length > 0) {
      throw new Error(
        `Seeded pages have no first revision: ${pagesWithoutRevision
          .map((row) => row.id)
          .join(', ')}.`
      );
    }
    contentMediaId = await verifyContentMediaLinks(seedPrefix);
    const afterSetup = await snapshotMigrations();
    await run('pnpm', ['db:generate'], siteDirectory);
    if (
      JSON.stringify(afterSetup) !== JSON.stringify(await snapshotMigrations())
    ) {
      throw new Error(
        'Generating the schema after setup changed the schema journal.'
      );
    }
    const repeatedSetup = await run('pnpm', setupArguments, siteDirectory, {
      capture: true,
      env: persistentEnvironment
    });
    if (
      !repeatedSetup.stdout.includes('already applied') ||
      !repeatedSetup.stdout.includes('An administrator already exists')
    ) {
      throw new Error(
        'A repeated setup did not report its seed guard and the existing administrator.'
      );
    }
    // Later gates run exactly as before, without the setup's environment.
    await rm(path.join(siteDirectory, '.env'));
  } else {
    await run('pnpm', ['db:generate'], siteDirectory);
    const firstMigrationSnapshot = await snapshotMigrations();
    await run('pnpm', ['db:generate'], siteDirectory);
    if (
      JSON.stringify(firstMigrationSnapshot) !==
      JSON.stringify(await snapshotMigrations())
    ) {
      throw new Error(
        'A second starter migration generation changed the schema journal.'
      );
    }
  }

  if (persistentEnvironment) {
    await verifyWorkerStarts({
      siteDirectory,
      environment: {
        ...persistentEnvironment,
        BETTER_AUTH_SECRET:
          'starter-verification-secret-with-at-least-32-characters',
        ORIGIN: 'http://127.0.0.1:4175',
        PUBLIC_SITE_URL: 'http://127.0.0.1:4175'
      },
      redact: (text) => text.replaceAll(starterDatabaseUrl, '[redacted]')
    });
  }

  await run('pnpm', ['exec', 'carlinacms', 'doctor', '--json'], siteDirectory);
  await run('pnpm', ['quality:static'], siteDirectory);
  await run('pnpm', ['test'], siteDirectory);
  await verifyDevAdmin(siteDirectory, {
    mediaRoot: path.join(verificationDirectory, 'dev-media')
  });
  // A site replaces one engine screen with a more specific route file. The
  // override is added after the static and unit gates, for the build only.
  const overrideDirectory = path.join(
    siteDirectory,
    'src/routes/admin/forgot-password'
  );
  await mkdir(overrideDirectory, { recursive: true });
  await writeFile(
    path.join(overrideDirectory, '+page.svelte'),
    '<p data-site-override="forgot-password">Site-owned recovery</p>\n',
    'utf8'
  );
  await run('pnpm', ['build'], siteDirectory);
  // adapter-node 6's runtime-import surface; the Kit 2 variant uses adapter-node 5.
  if (!kitTwoVariant) {
    await run('pnpm', ['verify:server-chunks'], siteDirectory);
  }
  console.log(
    formatAnonymousPublicBundleLine(
      await verifyAnonymousPublicBundle(siteDirectory)
    )
  );
  await verifyProductionStart(siteDirectory);
  if (persistentEnvironment) {
    // A production server refuses a plain-HTTP origin unless content fallback
    // is allowed. The database is still the source: the edit below only shows
    // up for visitors if it was stored and published there.
    await verifyFirstRunEditor(
      siteDirectory,
      {
        ...persistentEnvironment,
        ALLOW_CONTENT_FALLBACK: 'true',
        PUBLICATION_POLL_MS: '1000'
      },
      `${seedPrefix}-home-en`,
      contentMediaId
    );
    await verifySeedLeavesEditsAlone(siteDirectory, persistentEnvironment);
  }

  const staticChecks = await verifyStaticTier(
    path.join(cliExtractDirectory, 'package'),
    verificationDirectory
  );

  await writeFile(
    path.join(artifactRoot, 'starter-verification.json'),
    `${JSON.stringify(
      {
        formatVersion: 1,
        release: artifactManifest.release,
        variant: kitTwoVariant ? 'kit2' : 'kit3',
        verifiedAt: new Date().toISOString(),
        packages: artifactManifest.packages.map(
          ({ name, version, sha256 }) => ({
            name,
            version,
            sha256
          })
        ),
        checks: [
          'generated-site-owned-source',
          'agent-ownership-guidance',
          'auth-recovery-password-change-and-oauth-consent',
          'engine-route-mount-and-screen-override',
          'generated-ci',
          'health-endpoint',
          'media-worker-mount',
          'persistent-site-seed',
          'content-files-verify',
          ...(starterDatabaseUrl
            ? [
                'persistent-database-seed',
                'content-media-import-and-links',
                'seed-rerun-leaves-edits-alone',
                'first-run-setup',
                'first-run-editor-published-edit',
                'inline-workers-derivatives-and-scheduled-publication',
                'content-preset-post-published-and-read',
                'worker-start'
              ]
            : []),
          'tarball-only-install',
          'migration-generation-idempotent',
          'recipe-additions-equal-direct-creation',
          'doctor',
          'check',
          'test',
          'dev-server-admin-hydration',
          'build',
          'anonymous-public-bundle-excludes-editor',
          'built-public-seo-payload-and-asset-budgets',
          'production-start',
          'media-and-mcp-module-load',
          'static-tier-create-content-edit-build',
          'static-tier-headers-redirects-and-404',
          'static-tier-hero-picture-and-derivatives',
          ...staticChecks
        ]
      },
      null,
      2
    )}\n`,
    'utf8'
  );
  completed = true;
  console.log(
    `Verified the clean CarlinaCMS starter against ${
      artifactManifest.packages.length
    } packed packages.`
  );
} finally {
  if (completed) {
    await rm(verificationDirectory, {
      recursive: true,
      force: true
    });
  } else {
    console.error(
      `Starter verification workspace retained at ${verificationDirectory}.`
    );
  }
}
