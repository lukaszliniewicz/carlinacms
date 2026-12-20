// First-run setup for a local installation: environment, database, schema,
// site baseline and seed, then the first administrator. Run it with
// `pnpm run setup`; a bare `pnpm setup` is pnpm's own command. It only ever
// touches a database on this machine and never deploys anything.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { access, copyFile, readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { parse } from 'dotenv';

// Must match compose.yaml.
const composeDatabaseUrl = 'mysql://site:site-local-only@127.0.0.1:3307/site';
const loopbackHosts = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

function usage() {
  console.log(`Usage: pnpm run setup [--email <address>] [--name <display name>]
                      [--no-compose]

Prepares a local installation:
  1. writes .env from .env.example when it is missing (a random auth secret,
     the compose database, ./var/media), fills blank values in an existing
     one, and records a DATABASE_URL supplied in the environment;
  2. starts the compose.yaml database, unless DATABASE_URL names another local
     database or --no-compose is given;
  3. generates the initial Drizzle migration when the site has none yet, then
     applies the migrations;
  4. creates the site baseline and the seed content (pnpm db:seed);
  5. creates the first administrator unless one exists. The email is never
     invented: pass --email, BOOTSTRAP_ADMIN_EMAIL, or answer the prompt.
     A one-time password is printed and must be changed at first sign-in;
  6. imports the images content/media.json lists into the media library and
     seeds again, which links them to the pages that use them.

Every step can be repeated safely. A database that is not on this machine is
refused; run the individual commands from the README for those.`);
}

function parseArguments(values) {
  const flags = new Map();
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (!value.startsWith('--')) {
      throw new Error(`Unexpected argument "${value}". Run with --help.`);
    }
    const separator = value.indexOf('=');
    if (separator !== -1) {
      flags.set(value.slice(2, separator), value.slice(separator + 1));
      continue;
    }
    const next = values[index + 1];
    if (next && !next.startsWith('--') && !value.startsWith('--no-')) {
      flags.set(value.slice(2), next);
      index += 1;
    } else {
      flags.set(value.slice(2), true);
    }
  }
  for (const key of flags.keys()) {
    if (!['help', 'email', 'name', 'no-compose'].includes(key)) {
      throw new Error(`Unknown option --${key}. Run with --help.`);
    }
  }
  return flags;
}

async function exists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

function run(command, arguments_, { env = {}, capture = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, arguments_, {
      stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
      shell: process.platform === 'win32',
      env: { ...process.env, ...env }
    });
    let stdout = '';
    child.stdout?.on('data', (chunk) => {
      stdout += chunk;
    });
    child.once('error', reject);
    child.once('exit', (code) => {
      if (code === 0) resolve(stdout);
      else reject(new Error(`${command} ${arguments_.join(' ')} failed.`));
    });
  });
}

function step(label) {
  console.log(`\n==> ${label}`);
}

/**
 * Fill blank or placeholder values; an existing choice is never replaced.
 * `forced` keys are set regardless: they only change together with a database
 * this script is introducing.
 */
function fillEnvironment(source, fills, forced = {}) {
  const wanted = { ...fills, ...forced };
  const present = new Set();
  const result = source.split(/\r?\n/).map((line) => {
    const separator = line.indexOf('=');
    if (separator <= 0 || line.startsWith('#')) return line;
    const key = line.slice(0, separator);
    if (!(key in wanted)) return line;
    present.add(key);
    const current = line.slice(separator + 1).trim();
    const blank = current === '' || current.startsWith('replace-with');
    return blank || key in forced ? `${key}=${wanted[key]}` : line;
  });
  for (const [key, value] of Object.entries(wanted)) {
    if (!present.has(key)) result.push(`${key}=${value}`);
  }
  return `${result.join('\n').replace(/\n+$/, '')}\n`;
}

async function prepareEnvironment() {
  if (!(await exists('.env'))) {
    if (!(await exists('.env.example'))) {
      throw new Error('.env.example is missing; run this from the site root.');
    }
    await copyFile('.env.example', '.env');
    console.log('Wrote .env from .env.example.');
  }
  const source = await readFile('.env', 'utf8');
  const current = parse(source);
  const suppliedDatabase = process.env.DATABASE_URL?.trim();
  // Refuse a supplied database before it reaches .env, so a rejected value
  // never replaces a working one.
  if (suppliedDatabase) assertLocalDatabase(suppliedDatabase);
  // A database is introduced when .env has none yet, whether it comes from the
  // environment or from compose.
  const introducesDatabase = !current.DATABASE_URL?.trim();
  const secret = current.BETTER_AUTH_SECRET?.trim();
  const fills = {
    MEDIA_ROOT: './var/media',
    ...(introducesDatabase && !suppliedDatabase
      ? { DATABASE_URL: composeDatabaseUrl }
      : {}),
    ...(!secret || secret.startsWith('replace-with')
      ? { BETTER_AUTH_SECRET: randomBytes(32).toString('base64url') }
      : {})
  };
  // A DATABASE_URL given for this run is written to .env too, so a later
  // `pnpm start` uses the same database. Its value is never printed.
  const forced = {
    ...(suppliedDatabase ? { DATABASE_URL: suppliedDatabase } : {}),
    // Content fallback serves seed content without a database; with one it
    // would hide a missing baseline.
    ...(introducesDatabase ? { ALLOW_CONTENT_FALLBACK: 'false' } : {})
  };
  const updated = fillEnvironment(source, fills, forced);
  if (updated !== source) {
    await writeFile('.env', updated, 'utf8');
    console.log(
      suppliedDatabase
        ? 'Updated .env with the supplied DATABASE_URL and any blank values.'
        : 'Filled blank values in .env.'
    );
  }
  return parse(updated);
}

function assertLocalDatabase(url) {
  let host;
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error('DATABASE_URL is not a valid URL.');
  }
  if (!loopbackHosts.has(host)) {
    throw new Error(
      'pnpm run setup only prepares a database on this machine. For another ' +
        'database run db:generate, db:migrate, db:seed and db:bootstrap-admin ' +
        'yourself after reviewing the migration and taking a backup.'
    );
  }
}

async function administrators(env) {
  const output = await run('pnpm', ['run', 'users', 'list', '--json'], {
    env,
    capture: true
  });
  const rows = JSON.parse(output.slice(output.indexOf('[')));
  return rows.filter((row) =>
    String(row.role ?? '')
      .split(',')
      .map((role) => role.trim())
      .includes('admin')
  );
}

async function contentMediaCount() {
  const manifest = JSON.parse(await readFile('content/media.json', 'utf8'));
  return Array.isArray(manifest.assets) ? manifest.assets.length : 0;
}

async function administratorDetails(flags, env) {
  const email = String(
    flags.get('email') ?? process.env.BOOTSTRAP_ADMIN_EMAIL ?? ''
  )
    .trim()
    .toLowerCase();
  const name = String(
    flags.get('name') ?? process.env.BOOTSTRAP_ADMIN_NAME ?? ''
  ).trim();
  if (email) return { email, name: name || 'Site administrator' };
  const fromFile = (env.BOOTSTRAP_ADMIN_EMAIL ?? '').trim().toLowerCase();
  if (fromFile) {
    return {
      email: fromFile,
      name: (env.BOOTSTRAP_ADMIN_NAME ?? '').trim() || 'Site administrator'
    };
  }
  if (!process.stdin.isTTY) {
    throw new Error(
      'The administrator email is required: pass --email <address> or set BOOTSTRAP_ADMIN_EMAIL. No default administrator is created.'
    );
  }
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout
  });
  try {
    const answer = (await prompt.question('Administrator email: '))
      .trim()
      .toLowerCase();
    if (!answer) throw new Error('An administrator email is required.');
    const display = (
      await prompt.question('Administrator name (Site administrator): ')
    ).trim();
    return { email: answer, name: display || 'Site administrator' };
  } finally {
    prompt.close();
  }
}

try {
  const flags = parseArguments(process.argv.slice(2));
  if (flags.has('help')) {
    usage();
  } else {
    step('Environment');
    const env = await prepareEnvironment();
    const databaseUrl = process.env.DATABASE_URL?.trim() || env.DATABASE_URL;
    assertLocalDatabase(databaseUrl);

    if (databaseUrl === composeDatabaseUrl && !flags.has('no-compose')) {
      step('Local database (docker compose)');
      await run('docker', ['compose', 'up', '--detach', '--wait']);
    }

    const childEnvironment = { DATABASE_URL: databaseUrl };
    if (!(await exists('drizzle/meta/_journal.json'))) {
      step('Initial migration (pnpm db:generate)');
      await run('pnpm', ['db:generate'], { env: childEnvironment });
      console.log(
        'Review and commit drizzle/ before you deploy; it is the migration history of this site.'
      );
    }
    step('Migrations (pnpm db:migrate)');
    await run('pnpm', ['db:migrate'], { env: childEnvironment });

    step('Site baseline and seed content (pnpm db:seed)');
    await run('pnpm', ['db:seed'], { env: childEnvironment });

    step('Administrator');
    if ((await administrators(childEnvironment)).length > 0) {
      console.log('An administrator already exists; nothing to create.');
    } else {
      const { email, name } = await administratorDetails(flags, env);
      await run('pnpm', ['db:bootstrap-admin'], {
        env: {
          ...childEnvironment,
          BOOTSTRAP_ADMIN_EMAIL: email,
          BOOTSTRAP_ADMIN_NAME: name
        }
      });
    }

    // The images content/media.json lists join the media library, and a
    // second seed links them to the pages that use them.
    if ((await contentMediaCount()) > 0) {
      step('Content media (pnpm media:manifest, then pnpm db:seed)');
      // The import records who added the images; a suspended account may not.
      const administrator = (await administrators(childEnvironment)).find(
        (row) => row.status === 'active'
      );
      if (!administrator) {
        throw new Error(
          'Importing content/media.json needs an administrator who is not suspended.'
        );
      }
      await run(
        'pnpm',
        [
          'media:manifest',
          '--manifest',
          'content/media.json',
          '--root',
          'content/media',
          '--apply',
          '--actor-id',
          administrator.id
        ],
        { env: childEnvironment }
      );
      await run('pnpm', ['db:seed'], { env: childEnvironment });
    }

    console.log(`
Done. Start the site with:

  pnpm dev

then open http://127.0.0.1:5173/admin/login, sign in with the administrator
above and choose a new password when asked.

For a production build, run pnpm build, then pnpm start.`);
  }
} catch (cause) {
  console.error(
    `CarlinaCMS setup: ${cause instanceof Error ? cause.message : String(cause)}`
  );
  process.exitCode = 1;
}
