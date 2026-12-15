import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  createBackupReceipt,
  createPackageMigrationPlan,
  executePackageMigrationPlan
} from '../../packages/cms-cli/src/migration-executor.mjs';

// People 0001 adds an index that a site baseline generated from People's
// Drizzle schema already contains. `apply` must refuse that schema (it never
// replays over existing shape); the sanctioned route is site-history
// adoption, which runs only the ordinary postflight and records the ledger.
// This pins that contract on the real manifest and SQL. The database-backed
// proof of the same SQL is in `pnpm migrations:verify`.

const packageRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../packages/modules/people'
);
const manifest = JSON.parse(
  readFileSync(path.join(packageRoot, 'migrations/manifest.json'), 'utf8')
);
const definition = manifest.migrations[0];

const read = (file: string) =>
  readFileSync(path.join(packageRoot, file), 'utf8');
const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');
const artifact = (entry: { file: string; checksum: string }) => ({
  checksum: entry.checksum,
  sql: read(entry.file)
});

const migration = {
  id: definition.id as string,
  owner: manifest.owner as string,
  introducedIn: definition.introducedIn as string,
  packageVersion: '0.8.0',
  checksum: definition.checksum as string,
  dependsOn: definition.dependsOn as string[],
  sql: read(definition.file),
  safety: {
    backup: definition.safety.backup,
    preflight: artifact(definition.safety.preflight),
    postflight: artifact(definition.safety.postflight),
    rollback: artifact(definition.safety.rollback),
    postRollback: artifact(definition.safety.postRollback)
  }
};

const at = {
  plan: '2026-12-10T00:00:00.000Z',
  backup: '2026-12-10T01:00:00.000Z',
  verified: '2026-12-10T02:00:00.000Z',
  execute: new Date('2026-12-10T03:00:00.000Z')
};

/** A database whose People baseline already contains the index. */
function adapterWithIndex() {
  const calls: string[] = [];
  const recorded: string[] = [];
  const ledger: Array<{
    id: string;
    owner: string;
    packageVersion: string;
    checksum: string;
  }> = [];
  return {
    calls,
    recorded,
    async databaseFingerprint() {
      return 'people-fixture';
    },
    async acquireLock() {
      return async () => undefined;
    },
    async listApplied() {
      return [...ledger];
    },
    async validate(sql: string, context: { stage: string }) {
      calls.push(context.stage);
      // The preflight demands an absent index, the postflight a present one.
      return { ok: sql === migration.safety.postflight.sql };
    },
    async execute(_sql: string, context: { stage: string }) {
      calls.push(`execute:${context.stage}`);
    },
    async recordApplied(record: (typeof ledger)[number]) {
      recorded.push(record.id);
      ledger.push(record);
    },
    async removeApplied() {}
  };
}

function plan(direction: 'apply' | 'adopt') {
  const planned = createPackageMigrationPlan({
    migrations: [migration],
    databaseFingerprint: 'people-fixture',
    direction,
    rollbackIds: [migration.id],
    generatedAt: at.plan
  });
  const backupReceipt = createBackupReceipt({
    plan: planned,
    provider: 'fixture',
    reference: 'backup-20261210',
    completedAt: at.backup,
    verifiedAt: at.verified,
    restorable: true
  });
  return { planned, backupReceipt };
}

describe('People 0001 adoption of an existing locale-order index', () => {
  it('matches the checksums its manifest declares', () => {
    expect(sha256(migration.sql)).toBe(definition.checksum);
    for (const key of ['preflight', 'postflight', 'rollback', 'postRollback']) {
      const entry = definition.safety[key];
      expect(sha256(read(entry.file)), key).toBe(entry.checksum);
    }
    // One ordinary postflight is the adoption proof; an aggregate would only
    // duplicate it for a single dependency-free migration.
    expect(definition.adoption).toBeUndefined();
  });

  it('refuses to apply over a schema that already has the index', async () => {
    const adapter = adapterWithIndex();
    const { planned, backupReceipt } = plan('apply');

    await expect(
      executePackageMigrationPlan({
        plan: planned,
        migrations: [migration],
        backupReceipt,
        approvalDigest: planned.approvalDigest,
        adapter,
        now: at.execute
      })
    ).rejects.toThrow(/preflight/i);
    expect(adapter.calls).toEqual(['preflight']);
    expect(adapter.recorded).toEqual([]);
  });

  it('adopts that schema on the ordinary postflight without replaying the apply SQL', async () => {
    const adapter = adapterWithIndex();
    const { planned, backupReceipt } = plan('adopt');

    const result = await executePackageMigrationPlan({
      plan: planned,
      migrations: [migration],
      backupReceipt,
      approvalDigest: planned.approvalDigest,
      adapter,
      now: at.execute
    });

    expect(result.completed).toEqual([migration.id]);
    expect(adapter.calls).toEqual(['adoption-validation']);
    expect(adapter.recorded).toEqual([migration.id]);
  });
});
