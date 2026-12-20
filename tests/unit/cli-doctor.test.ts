import { execFile } from 'node:child_process';
import {
  access,
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

const execute = promisify(execFile);
const packageDirectory = path.resolve('packages/cms-cli');
const cli = path.join(packageDirectory, 'src', 'cli.mjs');
const version: string = JSON.parse(
  await readFile(path.join(packageDirectory, 'package.json'), 'utf8')
).version;

/**
 * A site with the one installed engine package doctor needs, no build output
 * and no database. `journal` and `sql` choose which migration state it is in.
 */
async function minimalSite(options: { journal?: boolean; sql?: boolean } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'carlinacms-doctor-'));
  const target = path.join(root, 'site');
  await mkdir(path.join(target, 'drizzle', 'meta'), { recursive: true });
  await mkdir(path.join(target, 'src', 'lib', 'site'), { recursive: true });
  await mkdir(path.join(target, 'node_modules', '@carlinacms', 'sveltekit'), {
    recursive: true
  });
  await writeFile(
    path.join(target, 'package.json'),
    `${JSON.stringify(
      {
        name: 'minimal-site',
        version: '0.1.0',
        type: 'module',
        dependencies: { '@carlinacms/sveltekit': version },
        carlinacms: {
          role: 'site',
          schema: {
            journal: 'drizzle/meta/_journal.json',
            adoptionManifest: 'carlinacms.schema.json',
            owners: { '@carlinacms/sveltekit': 10 }
          }
        }
      },
      null,
      2
    )}\n`
  );
  await writeFile(
    path.join(target, 'carlinacms.schema.json'),
    `${JSON.stringify(
      {
        formatVersion: 1,
        owners: {
          '@carlinacms/sveltekit': {
            schemaVersion: 10,
            mode: 'site-history',
            sourceJournal: 'drizzle/meta/_journal.json',
            adoptedMigrations: []
          }
        }
      },
      null,
      2
    )}\n`
  );
  await writeFile(
    path.join(target, 'src', 'lib', 'site', 'module.ts'),
    `export const siteModule = { engineVersion: '^${version}' };\n`
  );
  await writeFile(
    path.join(
      target,
      'node_modules',
      '@carlinacms',
      'sveltekit',
      'package.json'
    ),
    `${JSON.stringify(
      {
        name: '@carlinacms/sveltekit',
        version,
        carlinacms: {
          role: 'engine',
          releaseTrain: 'platform',
          schemaVersion: 10,
          migrationManifest: 'manifest.json'
        }
      },
      null,
      2
    )}\n`
  );
  await writeFile(
    path.join(
      target,
      'node_modules',
      '@carlinacms',
      'sveltekit',
      'manifest.json'
    ),
    `${JSON.stringify({
      formatVersion: 1,
      owner: '@carlinacms/sveltekit',
      schemaVersion: 10,
      migrations: []
    })}\n`
  );
  if (options.journal !== false) {
    await writeFile(
      path.join(target, 'drizzle', 'meta', '_journal.json'),
      `${JSON.stringify({
        version: '7',
        dialect: 'mysql',
        entries: [{ tag: '0000_test' }]
      })}\n`
    );
  }
  if (options.sql) {
    await writeFile(
      path.join(target, 'drizzle', '0000_test.sql'),
      'CREATE TABLE example (id int);\n'
    );
  }
  return { root, target };
}

async function doctorReport(target: string) {
  const result = await execute(process.execPath, [
    cli,
    'doctor',
    '--json',
    '--cwd',
    target
  ]).catch((error: unknown) => error as { code: number; stdout: string });
  return {
    code: 'code' in result ? result.code : 0,
    report: JSON.parse(result.stdout)
  };
}

const journalCheck = (report: {
  checks: { code: string; status: string; message: string }[];
}) => report.checks.find((check) => check.code === 'schema-journal');

describe('carlinacms doctor and the migration journal', () => {
  it('warns a site that has not run setup and names the command', async () => {
    const { root, target } = await minimalSite({ journal: false });
    try {
      const { code, report } = await doctorReport(target);
      const journal = journalCheck(report);
      expect(journal).toMatchObject({ status: 'warning' });
      expect(journal?.message).toContain('pnpm run setup');
      expect(report.ok).toBe(true);
      expect(code).toBe(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('keeps SQL without a journal an error', async () => {
    const { root, target } = await minimalSite({
      journal: false,
      sql: true
    });
    try {
      const { code, report } = await doctorReport(target);
      const journal = journalCheck(report);
      expect(journal).toMatchObject({ status: 'error' });
      expect(journal?.message).toContain('1 migration file exists');
      expect(report.ok).toBe(false);
      expect(code).toBe(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  // Permissions do not stop a root user or apply on Windows.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'reports an unreadable migration folder instead of a fresh site',
    async () => {
      const { root, target } = await minimalSite({ journal: false });
      const migrations = path.join(target, 'drizzle');
      await chmod(migrations, 0o000);
      try {
        const { code, report } = await doctorReport(target);
        const journal = journalCheck(report);
        expect(journal).toMatchObject({ status: 'error' });
        expect(journal?.message).toContain('could not be read');
        expect(report.ok).toBe(false);
        expect(code).toBe(1);
      } finally {
        await chmod(migrations, 0o755);
        await rm(root, { recursive: true, force: true });
      }
    }
  );

  it('accepts a journal with a unique entry', async () => {
    const { root, target } = await minimalSite();
    try {
      const { report } = await doctorReport(target);
      expect(journalCheck(report)).toMatchObject({ status: 'ok' });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('applies an upgrade on a fresh site and keeps the plan out of the root', async () => {
    const { root, target } = await minimalSite({ journal: false });
    try {
      const result = await execute(process.execPath, [
        cli,
        'upgrade',
        '--cwd',
        target,
        '--to',
        version,
        '--apply',
        '--no-install',
        '--skip-registry'
      ]);
      expect(result.stdout).toContain(
        'Wrote node_modules/.cache/carlinacms/carlinacms-upgrade-plan.json.'
      );
      const plan = JSON.parse(
        await readFile(
          path.join(
            target,
            'node_modules',
            '.cache',
            'carlinacms',
            'carlinacms-upgrade-plan.json'
          ),
          'utf8'
        )
      );
      expect(plan.targetRelease).toBe(version);
      await expect(
        access(path.join(target, 'carlinacms-upgrade-plan.json'))
      ).rejects.toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
