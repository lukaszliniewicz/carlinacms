import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { createConnection } from 'mysql2/promise';
import { fileURLToPath } from 'node:url';
import { parseDisposableDatabaseUrl } from './verification/disposable-database.mjs';

const REPOSITORY_ROOT = fileURLToPath(new URL('..', import.meta.url));
const COMMAND_TIMEOUT_MS = 30 * 60 * 1000;
const TERMINATION_GRACE_MS = 10 * 1000;
const SAFE_DATABASE_NAME = /^[a-z][a-z0-9_]{0,63}$/u;
const TEST_DATABASE_MARKER = /(^|_)(?:test|verify)(_|$)/u;

// A verifier without `engines` runs on either server. A verifier that lists
// engines is skipped when the connected server is not one of them.
export const DATABASE_ENGINES = Object.freeze(['mariadb', 'mysql']);

export const DOMAIN_VERIFIERS = Object.freeze([
  { command: 'migrations:verify', databaseVariables: [] },
  { command: 'consent:verify:database', databaseVariables: [] },
  { command: 'booking:verify:database', databaseVariables: [] },
  { command: 'payments:verify:database', databaseVariables: [] },
  { command: 'calendar:verify:database', databaseVariables: [] },
  { command: 'consent:verify:runtime', databaseVariables: [] },
  {
    command: 'booking:verify:runtime',
    databaseVariables: ['BOOKING_TEST_DATABASE_URL']
  },
  {
    command: 'payments:verify:runtime',
    databaseVariables: ['PAYMENTS_RUNTIME_DATABASE_URL']
  },
  {
    command: 'payments:verify:reconciliation',
    databaseVariables: ['PAYMENTS_RUNTIME_DATABASE_URL']
  },
  {
    command: 'booking-payments:verify:runtime',
    databaseVariables: ['STRIPE_CHECKOUT_RUNTIME_DATABASE_URL']
  },
  {
    command: 'booking-scheduled-mail:verify:runtime',
    databaseVariables: ['BOOKING_SCHEDULED_TEST_DATABASE_URL']
  },
  {
    command: 'altcha:verify:runtime',
    databaseVariables: ['ALTCHA_RUNTIME_DATABASE_URL']
  },
  { command: 'crm-booking:verify:runtime', databaseVariables: [] },
  // The CRM directory suite reads MariaDB's INNODB_LOCK_WAITS catalog, which
  // MySQL 8.4 does not provide.
  {
    command: 'crm:verify:mariadb',
    databaseVariables: [],
    engines: ['mariadb']
  },
  // Every database test file migrates an empty schema of its own, so the
  // matrix runs the files one at a time, each in a fresh schema.
  {
    command: 'content:verify:database',
    databaseVariables: [],
    perFile: 'tests/database'
  },
  {
    command: 'people:verify:mariadb',
    databaseVariables: []
  }
]);

export const DOMAIN_VERIFIER_GROUPS = Object.freeze({
  migrations: Object.freeze([
    'migrations:verify',
    'consent:verify:database',
    'booking:verify:database',
    'payments:verify:database',
    'calendar:verify:database'
  ]),
  booking: Object.freeze([
    'booking:verify:runtime',
    'booking-payments:verify:runtime',
    'booking-scheduled-mail:verify:runtime',
    'altcha:verify:runtime'
  ]),
  payments: Object.freeze([
    'payments:verify:runtime',
    'payments:verify:reconciliation'
  ]),
  privacy: Object.freeze([
    'consent:verify:runtime',
    'crm-booking:verify:runtime',
    'crm:verify:mariadb'
  ]),
  content: Object.freeze(['content:verify:database', 'people:verify:mariadb'])
});

export function selectDomainVerifiers(group, engine) {
  if (group === undefined && engine === undefined) return DOMAIN_VERIFIERS;
  if (group !== undefined) {
    if (
      typeof group !== 'string' ||
      !Object.hasOwn(DOMAIN_VERIFIER_GROUPS, group)
    ) {
      throw new Error(
        `DOMAIN_TEST_GROUP must be one of: ${Object.keys(DOMAIN_VERIFIER_GROUPS).join(', ')}.`
      );
    }
  }
  if (engine !== undefined && !DATABASE_ENGINES.includes(engine)) {
    throw new Error(
      `The database engine must be one of: ${DATABASE_ENGINES.join(', ')}.`
    );
  }

  const verifiersByCommand = new Map(
    DOMAIN_VERIFIERS.map((verifier) => [verifier.command, verifier])
  );
  const selected =
    group === undefined
      ? [...DOMAIN_VERIFIERS]
      : DOMAIN_VERIFIER_GROUPS[group].map((command) => {
          const verifier = verifiersByCommand.get(command);
          if (!verifier)
            throw new Error(
              `DOMAIN_TEST_GROUP contains an unknown verifier: ${command}.`
            );
          return verifier;
        });
  return Object.freeze(
    engine === undefined
      ? selected
      : selected.filter(
          (verifier) => !verifier.engines || verifier.engines.includes(engine)
        )
  );
}

const INVALID_DATABASE_URL_MESSAGE =
  'DOMAIN_TEST_DATABASE_URL must be a mysql:// URL for a loopback test/verify schema on a valid TCP port with a username.';

export function parseDomainTestDatabaseUrl(value) {
  let target;
  try {
    target = parseDisposableDatabaseUrl(value, 'DOMAIN_TEST_DATABASE_URL');
  } catch {
    throw new Error(INVALID_DATABASE_URL_MESSAGE);
  }
  if (target.sourceUrl.protocol !== 'mysql:')
    throw new Error(INVALID_DATABASE_URL_MESSAGE);
  return target;
}

export function createVerifierSchemaName(baseName, command, nonce) {
  if (
    !SAFE_DATABASE_NAME.test(baseName) ||
    !TEST_DATABASE_MARKER.test(baseName)
  ) {
    throw new Error(
      'Refusing to create a schema from an unsafe test/verify database name.'
    );
  }
  if (!DOMAIN_VERIFIERS.some((verifier) => verifier.command === command)) {
    throw new Error('Refusing to create a schema for an unlisted verifier.');
  }
  if (!/^[a-f0-9]{16}$/u.test(nonce)) {
    throw new Error(
      'Refusing to create a schema with an invalid uniqueness suffix.'
    );
  }

  const commandName = command
    .replaceAll(/[^a-z0-9]+/gu, '_')
    .replace(/^_|_$/gu, '');
  const databaseMarker = /(?:^|_)(test|verify)(?:_|$)/u.exec(baseName)?.[1];
  const schemaName = `${databaseMarker}_${commandName}_${nonce}`;
  if (
    !SAFE_DATABASE_NAME.test(schemaName) ||
    !TEST_DATABASE_MARKER.test(schemaName)
  ) {
    throw new Error('Generated database schema name failed safety validation.');
  }
  return schemaName;
}

export function createVerifierEnvironment(
  verifier,
  databaseUrl,
  inheritedEnvironment = process.env
) {
  const environment = { ...inheritedEnvironment };
  for (const name of Object.keys(environment)) {
    if (name.endsWith('_DATABASE_URL')) delete environment[name];
  }

  environment.DATABASE_URL = databaseUrl;
  environment.MIGRATION_TEST_DATABASE_URL = databaseUrl;
  for (const name of verifier.databaseVariables)
    environment[name] = databaseUrl;
  return environment;
}

function redactedErrorMessage(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message
    .replace(/\b(?:mysql|mariadb):\/\/[^\s'"<>]+/giu, '[redacted database URL]')
    .replace(/\b(password|passwd|pwd)\s*[:=]\s*[^,\s;)]*/giu, '$1=[redacted]');
}

function databaseUrlForSchema(sourceUrl, schemaName) {
  const target = new URL(sourceUrl.href);
  target.pathname = `/${schemaName}`;
  target.search = '';
  target.hash = '';
  return target.href;
}

function terminateChild(child, signal) {
  if (process.platform !== 'win32' && child.pid) {
    try {
      process.kill(-child.pid, signal);
      return;
    } catch (error) {
      if (error?.code !== 'ESRCH') throw error;
    }
  }
  child.kill(signal);
}

/**
 * The argument lists a verifier runs with, one schema each: a single run, or
 * one run per test file for a verifier whose files each migrate their own.
 */
export async function listVerifierRuns(verifier, root = REPOSITORY_ROOT) {
  if (!verifier.perFile) return [[]];
  const entries = await readdir(new URL(verifier.perFile, `file://${root}/`), {
    recursive: true
  });
  const files = entries
    .map((entry) => entry.replaceAll('\\', '/'))
    .filter((entry) => entry.endsWith('.test.ts'))
    .sort();
  if (files.length === 0) {
    throw new Error(
      `${verifier.command} has no test files in ${verifier.perFile}.`
    );
  }
  return files.map((file) => [`${verifier.perFile}/${file}`]);
}

function runVerifier(command, environment, args = []) {
  console.log(`\n==> pnpm run ${[command, ...args].join(' ')}`);
  return new Promise((resolve, reject) => {
    const child = spawn('pnpm', ['run', command, ...args], {
      detached: process.platform !== 'win32',
      env: environment,
      shell: false,
      stdio: 'inherit'
    });
    let timedOut = false;
    let settled = false;
    let timeoutTimer;
    let killTimer;

    const finish = (callback, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutTimer);
      clearTimeout(killTimer);
      callback(result);
    };

    child.once('error', (error) => {
      finish(
        reject,
        new Error(`Could not start ${command}: ${redactedErrorMessage(error)}`)
      );
    });
    child.once('close', (code, signal) => {
      if (timedOut) {
        finish(
          reject,
          new Error(`${command} exceeded its 30-minute command timeout.`)
        );
      } else if (code === 0) {
        finish(resolve);
      } else {
        const outcome = signal ? `signal ${signal}` : `exit code ${code}`;
        finish(reject, new Error(`${command} failed with ${outcome}.`));
      }
    });

    timeoutTimer = setTimeout(() => {
      timedOut = true;
      try {
        terminateChild(child, 'SIGTERM');
      } catch (error) {
        finish(
          reject,
          new Error(
            `Could not stop timed-out ${command}: ${redactedErrorMessage(error)}`
          )
        );
        return;
      }
      killTimer = setTimeout(() => {
        try {
          terminateChild(child, 'SIGKILL');
        } catch (error) {
          finish(
            reject,
            new Error(
              `Could not kill timed-out ${command}: ${redactedErrorMessage(error)}`
            )
          );
        }
      }, TERMINATION_GRACE_MS);
    }, COMMAND_TIMEOUT_MS);
  });
}

export function databaseEngineForVersion(version) {
  const value = String(version ?? '');
  if (/mariadb/iu.test(value)) return 'mariadb';
  if (value.trim() !== '') return 'mysql';
  throw new Error('The test database did not report its server version.');
}

async function createDatabaseConnection(target) {
  try {
    return await createConnection({
      connectTimeout: 10_000,
      host: target.host,
      password: target.password,
      port: target.port,
      user: target.username
    });
  } catch (error) {
    throw new Error(
      `Could not connect to the loopback test database: ${redactedErrorMessage(error)}`,
      {
        cause: error
      }
    );
  }
}

async function detectDatabaseEngine(connection) {
  try {
    const [rows] = await connection.query('SELECT VERSION() AS version');
    return databaseEngineForVersion(rows?.[0]?.version);
  } catch (error) {
    throw new Error(
      `Could not read the test database engine: ${redactedErrorMessage(error)}`,
      {
        cause: error
      }
    );
  }
}

async function dropOwnedSchema(connection, schemaName) {
  if (!SAFE_DATABASE_NAME.test(schemaName)) {
    throw new Error('Refusing to drop an unsafe database schema name.');
  }
  try {
    await connection.query(`DROP DATABASE IF EXISTS \`${schemaName}\``);
  } catch (error) {
    throw new Error(
      `Could not drop owned test schema ${schemaName}: ${redactedErrorMessage(error)}`,
      {
        cause: error
      }
    );
  }
}

async function runDomainMatrix(databaseUrl, group) {
  const verifiers = selectDomainVerifiers(group);
  const target = parseDomainTestDatabaseUrl(databaseUrl);
  let connection;
  const ownedSchemas = new Set();
  const cleanupFailures = [];
  let runFailure;

  try {
    connection = await createDatabaseConnection(target);
    const engine = await detectDatabaseEngine(connection);
    const runnableVerifiers = selectDomainVerifiers(group, engine);
    console.log(
      `Connected to ${engine}; running ${runnableVerifiers.length} verifier(s).`
    );
    for (const verifier of verifiers) {
      if (runnableVerifiers.includes(verifier)) continue;
      console.log(
        `Skipping ${verifier.command}: it runs on ${verifier.engines.join(', ')} only.`
      );
    }
    if (runnableVerifiers.length === 0) {
      throw new Error(`No selected verifier runs on ${engine}.`);
    }

    for (const verifier of runnableVerifiers) {
      for (const args of await listVerifierRuns(verifier)) {
        const schemaName = createVerifierSchemaName(
          target.databaseName,
          verifier.command,
          randomBytes(8).toString('hex')
        );
        try {
          await connection.query(`CREATE DATABASE \`${schemaName}\``);
        } catch (error) {
          throw new Error(
            `Could not create isolated schema for ${verifier.command}: ${redactedErrorMessage(error)}`,
            {
              cause: error
            }
          );
        }
        ownedSchemas.add(schemaName);
        console.log(`Using owned schema ${schemaName}`);

        const schemaUrl = databaseUrlForSchema(target.sourceUrl, schemaName);
        await runVerifier(
          verifier.command,
          createVerifierEnvironment(verifier, schemaUrl),
          args
        );

        await dropOwnedSchema(connection, schemaName);
        ownedSchemas.delete(schemaName);
        console.log(`Dropped owned schema ${schemaName}`);
      }
    }
  } catch (error) {
    runFailure = redactedErrorMessage(error);
  } finally {
    if (connection) {
      for (const schemaName of ownedSchemas) {
        try {
          await dropOwnedSchema(connection, schemaName);
          ownedSchemas.delete(schemaName);
          console.log(`Dropped owned schema ${schemaName} during cleanup`);
        } catch (error) {
          cleanupFailures.push(redactedErrorMessage(error));
        }
      }
      try {
        await connection.end();
      } catch (error) {
        cleanupFailures.push(
          `Could not close the loopback database connection: ${redactedErrorMessage(error)}`
        );
      }
    }
  }

  if (runFailure || cleanupFailures.length > 0) {
    const failures = [
      ...(runFailure ? [`Verifier matrix failed: ${runFailure}`] : []),
      ...cleanupFailures.map((failure) => `Cleanup failed: ${failure}`)
    ];
    throw new Error(failures.join('\n'));
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.length !== 2) {
    throw new Error('This runner accepts no command-line arguments.');
  }
  await runDomainMatrix(
    process.env.DOMAIN_TEST_DATABASE_URL,
    process.env.DOMAIN_TEST_GROUP
  );
}
