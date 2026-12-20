#!/usr/bin/env node
// Regenerates the Better Auth Drizzle schema the engine ships.
//
// Better Auth's CLI is the source of truth for the shape. Two parts of its
// MySQL Drizzle output are not usable here:
//
// - It writes `text(name, { mode: 'json' })` and `json(name, { mode:
//   'json' })`, while drizzle-orm's MySQL text() has no `mode` option and
//   json() takes a name only. Both describe JSON columns, so the two forms
//   are rewritten to `json(name)`.
// - It infers `varchar(36)` for a string column that references another
//   table. That is right for an id, but the OAuth token and consent tables
//   reference `oauth_client.client_id`, which is varchar(255), and 1.6 kept
//   those columns at that width. Narrowing them needs every foreign key
//   dropped first and fails on any registered client whose id is longer than
//   36 characters, so the three references keep varchar(255).
//
// Re-run this script whenever better-auth changes, review the diff, and
// generate each site's migration from the result. Set DATABASE_URL to a
// disposable database to keep the generator's resource seeding quiet; it
// reads the configuration, not the data.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);
const output = path.join(
  repositoryRoot,
  'packages/cms-sveltekit/src/server/db/auth-schema.generated.ts'
);
const config = path.join(
  repositoryRoot,
  'apps/reference-site/src/lib/site/server/auth-cli.ts'
);

const packageJson = JSON.parse(
  readFileSync(
    path.join(repositoryRoot, 'packages/cms-sveltekit/package.json'),
    'utf8'
  )
);
const version = packageJson.dependencies['better-auth'];
if (!version || !/^\d+\.\d+\.\d+$/u.test(version)) {
  throw new Error(
    'packages/cms-sveltekit/package.json must pin an exact better-auth version'
  );
}

const temporaryDirectory = mkdtempSync(
  path.join(tmpdir(), 'carlinacms-auth-schema-')
);
const generatedPath = path.join(temporaryDirectory, 'auth-schema.ts');

try {
  execFileSync(
    'pnpm',
    [
      'dlx',
      `auth@${version}`,
      'generate',
      '--config',
      config,
      '--output',
      generatedPath,
      '--yes'
    ],
    {
      cwd: repositoryRoot,
      stdio: 'inherit',
      env: {
        ...process.env,
        // Schema generation reads the adapter configuration, not the
        // database, so a syntactically valid URL is enough.
        DATABASE_URL:
          process.env.DATABASE_URL ??
          'mysql://schema-generation:schema-generation@127.0.0.1:3306/auth_schema_generation'
      }
    }
  );

  const generated = readFileSync(generatedPath, 'utf8')
    .replace(
      /text\((['"])(\w+)\1,\s*\{\s*mode:\s*(['"])json\3,?\s*\}\)/gu,
      'json($1$2$1)'
    )
    .replace(
      /json\((['"])(\w+)\1,\s*\{\s*mode:\s*(['"])json\3,?\s*\}\)/gu,
      'json($1$2$1)'
    )
    .replace(
      /clientId: varchar\((['"])client_id\1, \{ length: 36 \}\)/gu,
      "clientId: varchar('client_id', { length: 255 })"
    );
  writeFileSync(output, generated);
} finally {
  rmSync(temporaryDirectory, { recursive: true, force: true });
}

execFileSync('pnpm', ['exec', 'prettier', '--write', output], {
  cwd: repositoryRoot,
  stdio: 'inherit'
});
