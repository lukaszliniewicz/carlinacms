import { describe, expect, it } from 'vitest';
import {
  createBackupReceipt,
  createPackageMigrationPlan,
  executePackageMigrationPlan
} from '../../packages/cms-cli/src/migration-executor.mjs';

const at = {
  plan: '2026-07-26T00:00:00.000Z',
  backup: '2026-07-26T01:00:00.000Z',
  verified: '2026-07-26T02:00:00.000Z',
  execute: new Date('2026-07-26T03:00:00.000Z')
};

const artifact = (character: string, sql: string) => ({
  checksum: character.repeat(64),
  sql
});

const migration = (
  sequence: string,
  dependsOn: readonly string[] = [],
  adoption?: {
    coversPostflightOf: readonly string[];
    postflight?: { checksum: string; sql: string };
  }
) =>
  ({
    id: `@carlinacms/sveltekit:${sequence}`,
    owner: '@carlinacms/sveltekit',
    introducedIn: '0.2.0',
    packageVersion: '0.2.0',
    checksum: sequence[sequence.length - 1].repeat(64),
    dependsOn,
    sql: `APPLY ${sequence}`,
    ...(adoption
      ? {
          adoption: {
            coversPostflightOf: adoption.coversPostflightOf,
            postflight:
              adoption.postflight ?? artifact('e', `ADOPT ${sequence}`)
          }
        }
      : {}),
    safety: {
      backup: {
        required: true,
        maxAgeHours: 24,
        restoreVerificationRequired: true
      },
      preflight: artifact('a', `PRE ${sequence}`),
      postflight: artifact('b', `POST ${sequence}`),
      rollback: artifact('c', `ROLLBACK ${sequence}`),
      postRollback: artifact('d', `POST ROLLBACK ${sequence}`)
    }
  }) satisfies Parameters<
    typeof createPackageMigrationPlan
  >[0]['migrations'][number];

const crmMigration = (
  sequence: string,
  dependsOn: readonly string[] = [],
  adoption?: {
    coversPostflightOf: readonly string[];
    postflight?: { checksum: string; sql: string };
  }
) => ({
  ...migration(sequence, dependsOn, adoption),
  id: `@carlinacms/module-crm:${sequence}`,
  owner: '@carlinacms/module-crm'
});

function fakeAdapter(
  initial: Array<{
    id: string;
    owner: string;
    packageVersion: string;
    checksum: string;
  }> = [],
  options: {
    failPostflight?: string;
    recordThenFail?: string;
    removeThenFail?: string;
    failRelease?: boolean;
    releaseFailure?: unknown;
    schemaIds?: string[];
  } = {}
) {
  const applied = [...initial];
  const schema = new Set(
    options.schemaIds ?? initial.map((record) => record.id)
  );
  const calls: string[] = [];
  return {
    calls,
    applied,
    schema,
    async databaseFingerprint() {
      return 'database-fixture';
    },
    async acquireLock() {
      calls.push('lock');
      return async () => {
        calls.push('unlock');
        if (options.failRelease) throw options.releaseFailure;
      };
    },
    async listApplied() {
      return [...applied];
    },
    async validate(
      _sql: string,
      context: { migrationId: string; stage: string }
    ) {
      calls.push(`${context.stage}:${context.migrationId}`);
      if (
        options.failPostflight === context.migrationId &&
        [
          'postflight',
          'adoption-validation',
          'adoption-aggregate-validation'
        ].includes(context.stage)
      ) {
        return { ok: false, message: 'fixture postflight failure' };
      }
      if (context.stage === 'preflight') {
        return { ok: !schema.has(context.migrationId) };
      }
      if (
        context.stage === 'postflight' ||
        context.stage === 'adoption-validation' ||
        context.stage === 'adoption-aggregate-validation' ||
        context.stage === 'rollback-recovery-validation'
      ) {
        return { ok: schema.has(context.migrationId) };
      }
      return { ok: !schema.has(context.migrationId) };
    },
    async execute(
      _sql: string,
      context: { migrationId: string; stage: string }
    ) {
      calls.push(`${context.stage}:${context.migrationId}`);
      if (context.stage === 'apply' || context.stage === 'rollback-recovery') {
        schema.add(context.migrationId);
      } else {
        schema.delete(context.migrationId);
      }
    },
    async recordApplied(record: (typeof initial)[number]) {
      calls.push(`record:${record.id}`);
      applied.push(record);
      if (options.recordThenFail === record.id) {
        throw new Error('fixture ambiguous ledger insert');
      }
    },
    async removeApplied(id: string) {
      calls.push(`remove:${id}`);
      const index = applied.findIndex((record) => record.id === id);
      if (index === -1) throw new Error('missing ledger record');
      applied.splice(index, 1);
      if (options.removeThenFail === id) {
        throw new Error('fixture ambiguous ledger delete');
      }
    }
  };
}

function receipt(plan: ReturnType<typeof createPackageMigrationPlan>) {
  return createBackupReceipt({
    plan,
    provider: 'fixture',
    reference: 'backup-20260726',
    completedAt: at.backup,
    verifiedAt: at.verified,
    restorable: true
  });
}

// Compile-time consumer assertions; these types emit no runtime test cases.
type MigrationPlanInput = Parameters<typeof createPackageMigrationPlan>[0];
type AssertTrue<Value extends true> = Value;
type AssertFalse<Value extends false> = Value;
type TestAppliedMigrationRecord = NonNullable<
  Parameters<typeof fakeAdapter>[0]
>[number];
type _AcceptsNonEmptyReadonlyInputs = AssertTrue<
  {
    migrations: readonly [ReturnType<typeof migration>];
    applied: readonly [TestAppliedMigrationRecord];
    databaseFingerprint: string;
    migrationIds: readonly [string];
    rollbackIds: readonly [string];
  } extends MigrationPlanInput
    ? true
    : false
>;
type _RejectsInvalidMigrationElements = AssertFalse<
  {
    migrations: readonly [string];
    databaseFingerprint: string;
  } extends MigrationPlanInput
    ? true
    : false
>;
type _RejectsInvalidLedgerRows = AssertFalse<
  {
    migrations: readonly [ReturnType<typeof migration>];
    applied: readonly [string];
    databaseFingerprint: string;
  } extends MigrationPlanInput
    ? true
    : false
>;
type _RejectsInvalidMigrationIds = AssertFalse<
  {
    migrations: readonly [ReturnType<typeof migration>];
    databaseFingerprint: string;
    migrationIds: readonly [number];
  } extends MigrationPlanInput
    ? true
    : false
>;
type _RejectsInvalidRollbackIds = AssertFalse<
  {
    migrations: readonly [ReturnType<typeof migration>];
    databaseFingerprint: string;
    rollbackIds: readonly [number];
  } extends MigrationPlanInput
    ? true
    : false
>;

describe('guarded package migration execution', () => {
  it('creates a deterministic pending plan from ledger state', () => {
    const first = migration('0001');
    const second = migration('0002', [first.id]);
    const applied = [
      {
        id: first.id,
        owner: first.owner,
        packageVersion: first.packageVersion,
        checksum: first.checksum
      }
    ];

    const plan = createPackageMigrationPlan({
      migrations: [second, first],
      applied,
      databaseFingerprint: 'database-fixture',
      generatedAt: at.plan
    });

    expect(plan.migrations.map((item) => item.id)).toEqual([second.id]);
    expect(plan.approvalDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(
      createPackageMigrationPlan({
        migrations: [first, second],
        applied,
        databaseFingerprint: 'database-fixture',
        generatedAt: at.plan
      }).approvalDigest
    ).toBe(plan.approvalDigest);
  });

  it('creates dependency-safe scoped apply plans', () => {
    const first = migration('0001');
    const second = migration('0002', [first.id]);
    const firstRecord = {
      id: first.id,
      owner: first.owner,
      packageVersion: first.packageVersion,
      checksum: first.checksum
    };

    const firstOnly = createPackageMigrationPlan({
      migrations: [second, first],
      databaseFingerprint: 'database-fixture',
      migrationIds: [first.id],
      generatedAt: at.plan
    });
    expect(firstOnly.migrations.map((item) => item.id)).toEqual([first.id]);

    expect(() =>
      createPackageMigrationPlan({
        migrations: [first, second],
        databaseFingerprint: 'database-fixture',
        migrationIds: [second.id],
        generatedAt: at.plan
      })
    ).toThrow(/cannot be applied before/);

    const secondOnly = createPackageMigrationPlan({
      migrations: [first, second],
      applied: [firstRecord],
      databaseFingerprint: 'database-fixture',
      migrationIds: [second.id],
      generatedAt: at.plan
    });
    expect(secondOnly.migrations.map((item) => item.id)).toEqual([second.id]);

    expect(() =>
      createPackageMigrationPlan({
        migrations: [first, second],
        applied: [firstRecord],
        databaseFingerprint: 'database-fixture',
        migrationIds: [first.id],
        generatedAt: at.plan
      })
    ).toThrow(/already recorded/);

    expect(() =>
      createPackageMigrationPlan({
        migrations: [first, second],
        databaseFingerprint: 'database-fixture',
        migrationIds: ['@carlinacms/sveltekit:9999'],
        generatedAt: at.plan
      })
    ).toThrow(/unknown migration/);
  });

  it('requires the reviewed digest and a fresh database-bound backup', async () => {
    const item = migration('0001');
    const plan = createPackageMigrationPlan({
      migrations: [item],
      databaseFingerprint: 'database-fixture',
      generatedAt: at.plan
    });

    await expect(
      executePackageMigrationPlan({
        plan,
        migrations: [item],
        backupReceipt: receipt(plan),
        approvalDigest: 'e'.repeat(64),
        adapter: fakeAdapter(),
        now: at.execute
      })
    ).rejects.toThrow(/exact reviewed approval digest/);

    await expect(
      executePackageMigrationPlan({
        plan,
        migrations: [item],
        backupReceipt: {
          ...receipt(plan),
          databaseFingerprint: 'another-database'
        },
        approvalDigest: plan.approvalDigest,
        adapter: fakeAdapter(),
        now: at.execute
      })
    ).rejects.toThrow(/bound to this plan and database/);

    await expect(
      executePackageMigrationPlan({
        plan: {
          ...plan,
          generatedAt: '2026-07-25T00:00:00.000Z'
        },
        migrations: [item],
        backupReceipt: receipt(plan),
        approvalDigest: plan.approvalDigest,
        adapter: fakeAdapter(),
        now: at.execute
      })
    ).rejects.toThrow(/changed after its approval digest/);
  });

  it('applies validated SQL under a lock and records the ledger last', async () => {
    const item = migration('0001');
    const plan = createPackageMigrationPlan({
      migrations: [item],
      databaseFingerprint: 'database-fixture',
      generatedAt: at.plan
    });
    const adapter = fakeAdapter();

    const result = await executePackageMigrationPlan({
      plan,
      migrations: [item],
      backupReceipt: receipt(plan),
      approvalDigest: plan.approvalDigest,
      adapter,
      now: at.execute
    });

    expect(result.completed).toEqual([item.id]);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.completed)).toBe(true);
    expect(adapter.applied.map((record) => record.id)).toEqual([item.id]);
    expect(adapter.calls).toEqual([
      'lock',
      `preflight:${item.id}`,
      `apply:${item.id}`,
      `postflight:${item.id}`,
      `record:${item.id}`,
      'unlock'
    ]);
    expect(adapter.calls.filter((call) => call === 'unlock')).toHaveLength(1);
  });

  it('preserves a primary execution failure when lock cleanup succeeds', async () => {
    const item = migration('0001');
    const plan = createPackageMigrationPlan({
      migrations: [item],
      databaseFingerprint: 'database-fixture',
      generatedAt: at.plan
    });
    const primaryFailure = new Error('fixture fingerprint failure');
    const adapter = fakeAdapter();
    adapter.databaseFingerprint = async () => {
      throw primaryFailure;
    };

    const failure = await executePackageMigrationPlan({
      plan,
      migrations: [item],
      backupReceipt: receipt(plan),
      approvalDigest: plan.approvalDigest,
      adapter,
      now: at.execute
    }).catch((cause: unknown) => cause);

    expect(failure).toBe(primaryFailure);
    expect(adapter.calls.filter((call) => call === 'unlock')).toHaveLength(1);
  });

  it('propagates a lock cleanup failure after successful execution', async () => {
    const item = migration('0001');
    const plan = createPackageMigrationPlan({
      migrations: [item],
      databaseFingerprint: 'database-fixture',
      generatedAt: at.plan
    });
    const releaseFailure = new Error('fixture lock cleanup failure');
    const adapter = fakeAdapter([], {
      failRelease: true,
      releaseFailure
    });

    await expect(
      executePackageMigrationPlan({
        plan,
        migrations: [item],
        backupReceipt: receipt(plan),
        approvalDigest: plan.approvalDigest,
        adapter,
        now: at.execute
      })
    ).rejects.toBe(releaseFailure);
    expect(adapter.calls.filter((call) => call === 'unlock')).toHaveLength(1);
  });

  it('adopts ordinary postflights before recording the complete reviewed set', async () => {
    const first = migration('0001');
    const second = migration('0002', [first.id]);
    const adapter = fakeAdapter([], {
      schemaIds: [first.id, second.id]
    });
    const plan = createPackageMigrationPlan({
      migrations: [first, second],
      direction: 'adopt',
      migrationIds: [first.id, second.id],
      databaseFingerprint: 'database-fixture',
      generatedAt: at.plan
    });

    const result = await executePackageMigrationPlan({
      plan,
      migrations: [first, second],
      backupReceipt: receipt(plan),
      approvalDigest: plan.approvalDigest,
      adapter,
      now: at.execute
    });

    expect(result.completed).toEqual([first.id, second.id]);
    expect(adapter.calls).toEqual([
      'lock',
      `adoption-validation:${first.id}`,
      `adoption-validation:${second.id}`,
      `record:${first.id}`,
      `record:${second.id}`,
      'unlock'
    ]);
  });

  it('uses an aggregate adoption proof in place of covered ordinary postflights', async () => {
    const first = migration('0001');
    const second = migration('0002', [first.id]);
    const third = migration('0003', [second.id]);
    const fourth = migration('0004', [third.id]);
    const fifth = migration('0005', [fourth.id]);
    const sixth = migration('0006', [fifth.id], {
      coversPostflightOf: [fourth.id, '@carlinacms/sveltekit:0006']
    });
    const migrations = [first, second, third, fourth, fifth, sixth];
    const adapter = fakeAdapter([], {
      schemaIds: migrations.map((item) => item.id)
    });
    const plan = createPackageMigrationPlan({
      migrations,
      direction: 'adopt',
      migrationIds: migrations.map((item) => item.id),
      databaseFingerprint: 'database-fixture',
      generatedAt: at.plan
    });

    await executePackageMigrationPlan({
      plan,
      migrations,
      backupReceipt: receipt(plan),
      approvalDigest: plan.approvalDigest,
      adapter,
      now: at.execute
    });

    expect(adapter.calls).toEqual([
      'lock',
      `adoption-validation:${first.id}`,
      `adoption-validation:${second.id}`,
      `adoption-validation:${third.id}`,
      `adoption-validation:${fifth.id}`,
      `adoption-aggregate-validation:${sixth.id}`,
      `record:${first.id}`,
      `record:${second.id}`,
      `record:${third.id}`,
      `record:${fourth.id}`,
      `record:${fifth.id}`,
      `record:${sixth.id}`,
      'unlock'
    ]);
  });

  it('uses only CRM 0006 as the full-history adoption validator and writes no rows when it fails', async () => {
    const first = crmMigration('0001');
    const second = crmMigration('0002', [first.id]);
    const third = crmMigration('0003', [second.id]);
    const fourth = crmMigration('0004', [third.id]);
    const fifth = crmMigration('0005', [fourth.id]);
    const sixth = crmMigration('0006', [fifth.id], {
      coversPostflightOf: [
        first.id,
        second.id,
        third.id,
        fourth.id,
        fifth.id,
        '@carlinacms/module-crm:0006'
      ]
    });
    const migrations = [first, second, third, fourth, fifth, sixth];
    const plan = createPackageMigrationPlan({
      migrations,
      direction: 'adopt',
      migrationIds: migrations.map((item) => item.id),
      databaseFingerprint: 'database-fixture',
      generatedAt: at.plan
    });

    const adapter = fakeAdapter([], {
      schemaIds: migrations.map((item) => item.id)
    });
    await executePackageMigrationPlan({
      plan,
      migrations,
      backupReceipt: receipt(plan),
      approvalDigest: plan.approvalDigest,
      adapter,
      now: at.execute
    });
    expect(adapter.calls).toEqual([
      'lock',
      `adoption-aggregate-validation:${sixth.id}`,
      `record:${first.id}`,
      `record:${second.id}`,
      `record:${third.id}`,
      `record:${fourth.id}`,
      `record:${fifth.id}`,
      `record:${sixth.id}`,
      'unlock'
    ]);

    const failingAdapter = fakeAdapter([], {
      schemaIds: migrations.map((item) => item.id),
      failPostflight: sixth.id
    });
    await expect(
      executePackageMigrationPlan({
        plan,
        migrations,
        backupReceipt: receipt(plan),
        approvalDigest: plan.approvalDigest,
        adapter: failingAdapter,
        now: at.execute
      })
    ).rejects.toThrow(/adoption aggregate validation failed/);
    expect(failingAdapter.applied).toHaveLength(0);
    expect(
      failingAdapter.calls.some((call) => call.startsWith('record:'))
    ).toBe(false);
  });

  it('does not write an adoption ledger row until every ordinary or aggregate proof passes', async () => {
    const first = migration('0001');
    const second = migration('0002', [first.id]);
    const third = migration('0003', [second.id]);
    const aggregate = migration('0004', [third.id], {
      coversPostflightOf: [third.id, '@carlinacms/sveltekit:0004']
    });
    const migrations = [first, second, third, aggregate];
    const plan = createPackageMigrationPlan({
      migrations,
      direction: 'adopt',
      migrationIds: migrations.map((item) => item.id),
      databaseFingerprint: 'database-fixture',
      generatedAt: at.plan
    });

    for (const failure of [second.id, aggregate.id]) {
      const adapter = fakeAdapter([], {
        schemaIds: migrations.map((item) => item.id),
        failPostflight: failure
      });
      await expect(
        executePackageMigrationPlan({
          plan,
          migrations,
          backupReceipt: receipt(plan),
          approvalDigest: plan.approvalDigest,
          adapter,
          now: at.execute
        })
      ).rejects.toThrow(
        /fixture postflight failure|adoption aggregate validation failed/
      );
      expect(adapter.applied).toHaveLength(0);
      expect(adapter.calls.some((call) => call.startsWith('record:'))).toBe(
        false
      );
    }
  });

  it('allows aggregate coverage that is already ledger-recorded but rejects partial coverage', async () => {
    const first = migration('0001');
    const second = migration('0002', [first.id]);
    const third = migration('0003', [second.id]);
    const aggregate = migration('0004', [third.id], {
      coversPostflightOf: [third.id, '@carlinacms/sveltekit:0004']
    });
    const migrations = [first, second, third, aggregate];
    const alreadyApplied = [first, second, third].map((item) => ({
      id: item.id,
      owner: item.owner,
      packageVersion: item.packageVersion,
      checksum: item.checksum
    }));
    const plan = createPackageMigrationPlan({
      migrations,
      applied: alreadyApplied,
      direction: 'adopt',
      migrationIds: [aggregate.id],
      databaseFingerprint: 'database-fixture',
      generatedAt: at.plan
    });
    const adapter = fakeAdapter(alreadyApplied, {
      schemaIds: migrations.map((item) => item.id)
    });

    await executePackageMigrationPlan({
      plan,
      migrations,
      backupReceipt: receipt(plan),
      approvalDigest: plan.approvalDigest,
      adapter,
      now: at.execute
    });
    expect(adapter.applied.map((item) => item.id)).toEqual(
      migrations.map((item) => item.id)
    );

    expect(() =>
      createPackageMigrationPlan({
        migrations,
        applied: alreadyApplied.slice(0, 2),
        direction: 'adopt',
        migrationIds: [aggregate.id],
        databaseFingerprint: 'database-fixture',
        generatedAt: at.plan
      })
    ).toThrow(/cannot be adopted before|selected or already recorded/);
  });

  it('supersedes nested aggregate postflights and binds aggregate metadata into the digest', () => {
    const first = migration('0001');
    const second = migration('0002', [first.id]);
    const third = migration('0003', [second.id]);
    const fourth = migration('0004', [third.id], {
      coversPostflightOf: [third.id, '@carlinacms/sveltekit:0004']
    });
    const fifthAdoption = {
      coversPostflightOf: [third.id, fourth.id, '@carlinacms/sveltekit:0005'],
      postflight: artifact('e', 'ADOPT 0005')
    };
    const fifth = migration('0005', [fourth.id], fifthAdoption);
    const migrations = [first, second, third, fourth, fifth];
    const plan = createPackageMigrationPlan({
      migrations,
      direction: 'adopt',
      migrationIds: migrations.map((item) => item.id),
      databaseFingerprint: 'database-fixture',
      generatedAt: at.plan
    });
    const changedCoverage = createPackageMigrationPlan({
      migrations: [
        first,
        second,
        third,
        fourth,
        {
          ...fifth,
          adoption: {
            ...fifthAdoption,
            coversPostflightOf: [second.id, third.id, fourth.id, fifth.id]
          }
        }
      ],
      direction: 'adopt',
      migrationIds: migrations.map((item) => item.id),
      databaseFingerprint: 'database-fixture',
      generatedAt: at.plan
    });
    const changedArtifact = createPackageMigrationPlan({
      migrations: [
        first,
        second,
        third,
        fourth,
        {
          ...fifth,
          adoption: {
            ...fifthAdoption,
            postflight: artifact('f', 'DIFFERENT ADOPTION PROOF')
          }
        }
      ],
      direction: 'adopt',
      migrationIds: migrations.map((item) => item.id),
      databaseFingerprint: 'database-fixture',
      generatedAt: at.plan
    });

    expect(plan.approvalDigest).not.toBe(changedCoverage.approvalDigest);
    expect(plan.approvalDigest).not.toBe(changedArtifact.approvalDigest);
  });

  it('runs only the latest selected nested aggregate proof', async () => {
    const first = migration('0001');
    const second = migration('0002', [first.id]);
    const third = migration('0003', [second.id]);
    const fourth = migration('0004', [third.id], {
      coversPostflightOf: [third.id, '@carlinacms/sveltekit:0004']
    });
    const fifth = migration('0005', [fourth.id], {
      coversPostflightOf: [third.id, fourth.id, '@carlinacms/sveltekit:0005']
    });
    const migrations = [first, second, third, fourth, fifth];
    const plan = createPackageMigrationPlan({
      migrations,
      direction: 'adopt',
      migrationIds: migrations.map((item) => item.id),
      databaseFingerprint: 'database-fixture',
      generatedAt: at.plan
    });
    const adapter = fakeAdapter([], {
      schemaIds: migrations.map((item) => item.id)
    });

    await executePackageMigrationPlan({
      plan,
      migrations,
      backupReceipt: receipt(plan),
      approvalDigest: plan.approvalDigest,
      adapter,
      now: at.execute
    });

    expect(adapter.calls).toContain(
      `adoption-aggregate-validation:${fifth.id}`
    );
    expect(adapter.calls).not.toContain(
      `adoption-aggregate-validation:${fourth.id}`
    );
  });

  it.each([false, true])(
    'handles a throwing predecessor probe without weakening final rollback validation (persistent failure: %s)',
    async (persistentFailure) => {
      const item = migration('0001');
      const applyCause = new Error('fixture postflight failure');
      const rollbackCause = new Error(
        'fixture SQL predecessor guard rejected the schema'
      );
      const adapter = fakeAdapter([]);
      const validate = adapter.validate.bind(adapter);
      adapter.validate = async (sql, context) => {
        if (context.stage === 'postflight') throw applyCause;
        if (
          context.stage === 'post-rollback' &&
          (persistentFailure || adapter.schema.has(item.id))
        ) {
          throw rollbackCause;
        }
        return validate(sql, context);
      };
      const plan = createPackageMigrationPlan({
        migrations: [item],
        databaseFingerprint: 'database-fixture',
        generatedAt: at.plan
      });
      const failure = await executePackageMigrationPlan({
        plan,
        migrations: [item],
        backupReceipt: receipt(plan),
        approvalDigest: plan.approvalDigest,
        adapter,
        now: at.execute
      }).catch((cause: unknown) => cause);
      if (!(failure instanceof Error)) {
        throw new Error('Expected migration apply to fail with an Error.');
      }
      expect(failure.constructor).toBe(Error);
      expect(failure.name).toBe('Error');
      expect(failure.message).toMatch(
        persistentFailure
          ? /automatic rollback also failed.*Restore backup/s
          : /failed and was rolled back/
      );
      if (persistentFailure) {
        const combinedCause = failure.cause;
        expect(combinedCause).toBeInstanceOf(AggregateError);
        if (!(combinedCause instanceof AggregateError)) {
          throw new Error(
            'Expected apply and rollback failures to be aggregated.'
          );
        }
        expect(combinedCause.errors).toHaveLength(2);
        expect(combinedCause.errors[0]).toBe(applyCause);
        expect(combinedCause.errors[1]).toBe(rollbackCause);
        expect(combinedCause.cause).toBe(applyCause);
      } else {
        expect(failure.cause).toBe(applyCause);
      }
      expect(adapter.calls).toContain(`automatic-rollback:${item.id}`);
      expect(adapter.schema.has(item.id)).toBe(false);
      expect(adapter.applied).toHaveLength(0);
      expect(adapter.calls.at(-1)).toBe('unlock');
    }
  );

  it.each([false, true])(
    'handles a throwing forward-recovery probe while requiring final proof (persistent failure: %s)',
    async (persistentFailure) => {
      const item = migration('0001');
      const rollbackCause = new Error('fixture post-rollback failure');
      const recoveryCause = new Error(
        'fixture SQL applied-state guard rejected the schema'
      );
      const record = {
        id: item.id,
        owner: item.owner,
        packageVersion: item.packageVersion,
        checksum: item.checksum
      };
      const adapter = fakeAdapter([record]);
      const validate = adapter.validate.bind(adapter);
      adapter.validate = async (sql, context) => {
        if (context.stage === 'post-rollback') throw rollbackCause;
        if (
          context.stage === 'rollback-recovery-validation' &&
          (persistentFailure || !adapter.schema.has(item.id))
        ) {
          throw recoveryCause;
        }
        return validate(sql, context);
      };
      const plan = createPackageMigrationPlan({
        migrations: [item],
        applied: [record],
        direction: 'rollback',
        rollbackIds: [item.id],
        databaseFingerprint: 'database-fixture',
        generatedAt: at.plan
      });
      const failure = await executePackageMigrationPlan({
        plan,
        migrations: [item],
        backupReceipt: receipt(plan),
        approvalDigest: plan.approvalDigest,
        adapter,
        now: at.execute
      }).catch((cause: unknown) => cause);
      if (!(failure instanceof Error)) {
        throw new Error('Expected migration rollback to fail with an Error.');
      }
      expect(failure.constructor).toBe(Error);
      expect(failure.name).toBe('Error');
      expect(failure.message).toMatch(
        persistentFailure
          ? /forward recovery also failed.*Restore backup/s
          : /its applied state was recovered/
      );
      if (persistentFailure) {
        const combinedCause = failure.cause;
        expect(combinedCause).toBeInstanceOf(AggregateError);
        if (!(combinedCause instanceof AggregateError)) {
          throw new Error(
            'Expected rollback and recovery failures to be aggregated.'
          );
        }
        expect(combinedCause.errors).toHaveLength(2);
        expect(combinedCause.errors[0]).toBe(rollbackCause);
        expect(combinedCause.errors[1]).toBe(recoveryCause);
        expect(combinedCause.cause).toBe(rollbackCause);
      } else {
        expect(failure.cause).toBe(rollbackCause);
      }
      expect(adapter.calls).toContain(`rollback-recovery:${item.id}`);
      expect(adapter.schema.has(item.id)).toBe(true);
      expect(adapter.applied).toEqual([record]);
      expect(adapter.calls.at(-1)).toBe('unlock');
    }
  );

  it('preserves rollback recovery diagnostics when lock cleanup also fails', async () => {
    const item = migration('0001');
    const applyCause = new Error('fixture postflight failure');
    const rollbackCause = new Error('fixture persistent rollback failure');
    const releaseFailure = new Error('fixture lock cleanup failure');
    const adapter = fakeAdapter([], {
      failRelease: true,
      releaseFailure
    });
    const validate = adapter.validate.bind(adapter);
    adapter.validate = async (sql, context) => {
      if (context.stage === 'postflight') throw applyCause;
      if (context.stage === 'post-rollback') throw rollbackCause;
      return validate(sql, context);
    };
    const plan = createPackageMigrationPlan({
      migrations: [item],
      databaseFingerprint: 'database-fixture',
      generatedAt: at.plan
    });

    const failure = await executePackageMigrationPlan({
      plan,
      migrations: [item],
      backupReceipt: receipt(plan),
      approvalDigest: plan.approvalDigest,
      adapter,
      now: at.execute
    }).catch((cause: unknown) => cause);

    expect(failure).toBeInstanceOf(AggregateError);
    if (!(failure instanceof AggregateError)) {
      throw new Error(
        'Expected execution and lock cleanup failures to aggregate.'
      );
    }
    expect(failure.errors).toHaveLength(2);
    const primaryFailure = failure.errors[0];
    expect(primaryFailure).toBeInstanceOf(Error);
    if (!(primaryFailure instanceof Error)) {
      throw new Error(
        'Expected the migration recovery failure to remain intact.'
      );
    }
    expect(primaryFailure.message).toMatch(
      /automatic rollback also failed.*Restore backup/s
    );
    expect(failure.errors[1]).toBe(releaseFailure);
    expect(failure.message).toBe(
      `${primaryFailure.message} Lock cleanup also failed.`
    );
    expect(failure.cause).toBe(primaryFailure);
    expect(primaryFailure.cause).toBeInstanceOf(AggregateError);
    if (!(primaryFailure.cause instanceof AggregateError)) {
      throw new Error(
        'Expected the original recovery diagnostics to remain aggregated.'
      );
    }
    expect(primaryFailure.cause.errors).toEqual([applyCause, rollbackCause]);
    expect(primaryFailure.cause.cause).toBe(applyCause);
    expect(adapter.calls.at(-1)).toBe('unlock');
    expect(adapter.calls.filter((call) => call === 'unlock')).toHaveLength(1);
  });

  it.each([undefined, false])(
    'tracks a falsy primary failure when lock cleanup also fails (%s)',
    async (primaryFailure) => {
      const item = migration('0001');
      const releaseFailure = new Error('fixture lock cleanup failure');
      const adapter = fakeAdapter([], {
        failRelease: true,
        releaseFailure
      });
      adapter.databaseFingerprint = async () => {
        throw primaryFailure;
      };
      const plan = createPackageMigrationPlan({
        migrations: [item],
        databaseFingerprint: 'database-fixture',
        generatedAt: at.plan
      });

      const failure = await executePackageMigrationPlan({
        plan,
        migrations: [item],
        backupReceipt: receipt(plan),
        approvalDigest: plan.approvalDigest,
        adapter,
        now: at.execute
      }).catch((cause: unknown) => cause);

      expect(failure).toBeInstanceOf(AggregateError);
      if (!(failure instanceof AggregateError)) {
        throw new Error(
          'Expected both migration and cleanup failures to aggregate.'
        );
      }
      expect(failure.errors).toEqual([primaryFailure, releaseFailure]);
      expect(failure.cause).toBe(primaryFailure);
      expect(failure.message).toBe(
        `${String(primaryFailure)} Lock cleanup also failed.`
      );
      expect(adapter.calls.filter((call) => call === 'unlock')).toHaveLength(1);
    }
  );

  it('runs and verifies rollback when postflight validation fails', async () => {
    const item = migration('0001');
    const plan = createPackageMigrationPlan({
      migrations: [item],
      databaseFingerprint: 'database-fixture',
      generatedAt: at.plan
    });
    const adapter = fakeAdapter([], { failPostflight: item.id });

    await expect(
      executePackageMigrationPlan({
        plan,
        migrations: [item],
        backupReceipt: receipt(plan),
        approvalDigest: plan.approvalDigest,
        adapter,
        now: at.execute
      })
    ).rejects.toThrow(/failed and was rolled back/);
    expect(adapter.schema.has(item.id)).toBe(false);
    expect(adapter.applied).toHaveLength(0);
    expect(adapter.calls).toEqual(
      expect.arrayContaining([
        `automatic-rollback:${item.id}`,
        `post-rollback:${item.id}`,
        'unlock'
      ])
    );
  });

  it('reconciles ambiguous ledger acknowledgements after mutation', async () => {
    const item = migration('0001');
    const plan = createPackageMigrationPlan({
      migrations: [item],
      databaseFingerprint: 'database-fixture',
      generatedAt: at.plan
    });
    const applyAdapter = fakeAdapter([], {
      recordThenFail: item.id
    });

    await expect(
      executePackageMigrationPlan({
        plan,
        migrations: [item],
        backupReceipt: receipt(plan),
        approvalDigest: plan.approvalDigest,
        adapter: applyAdapter,
        now: at.execute
      })
    ).resolves.toMatchObject({ completed: [item.id] });
    expect(applyAdapter.applied).toHaveLength(1);

    const record = applyAdapter.applied[0];
    const rollbackPlan = createPackageMigrationPlan({
      migrations: [item],
      applied: [record],
      databaseFingerprint: 'database-fixture',
      direction: 'rollback',
      rollbackIds: [item.id],
      generatedAt: at.plan
    });
    const rollbackAdapter = fakeAdapter([record], {
      removeThenFail: item.id
    });

    await expect(
      executePackageMigrationPlan({
        plan: rollbackPlan,
        migrations: [item],
        backupReceipt: receipt(rollbackPlan),
        approvalDigest: rollbackPlan.approvalDigest,
        adapter: rollbackAdapter,
        now: at.execute
      })
    ).resolves.toMatchObject({ completed: [item.id] });
    expect(rollbackAdapter.applied).toHaveLength(0);
  });

  it('rejects stale plans and dependent rollbacks', async () => {
    const first = migration('0001');
    const second = migration('0002', [first.id]);
    const firstRecord = {
      id: first.id,
      owner: first.owner,
      packageVersion: first.packageVersion,
      checksum: first.checksum
    };
    const secondRecord = {
      id: second.id,
      owner: second.owner,
      packageVersion: second.packageVersion,
      checksum: second.checksum
    };

    expect(() =>
      createPackageMigrationPlan({
        migrations: [first, second],
        applied: [firstRecord, secondRecord],
        databaseFingerprint: 'database-fixture',
        direction: 'rollback',
        rollbackIds: [first.id],
        generatedAt: at.plan
      })
    ).toThrow(/depends on it/);

    const plan = createPackageMigrationPlan({
      migrations: [first, second],
      applied: [firstRecord],
      databaseFingerprint: 'database-fixture',
      generatedAt: at.plan
    });
    await expect(
      executePackageMigrationPlan({
        plan,
        migrations: [first, second],
        backupReceipt: receipt(plan),
        approvalDigest: plan.approvalDigest,
        adapter: fakeAdapter([firstRecord, secondRecord]),
        now: at.execute
      })
    ).rejects.toThrow(/ledger changed/);
  });

  it('executes an explicit rollback in reverse dependency order', async () => {
    const first = migration('0001');
    const second = migration('0002', [first.id]);
    const records = [first, second].map((item) => ({
      id: item.id,
      owner: item.owner,
      packageVersion: item.packageVersion,
      checksum: item.checksum
    }));
    const plan = createPackageMigrationPlan({
      migrations: [first, second],
      applied: records,
      databaseFingerprint: 'database-fixture',
      direction: 'rollback',
      rollbackIds: [first.id, second.id],
      generatedAt: at.plan
    });
    const adapter = fakeAdapter(records);

    const result = await executePackageMigrationPlan({
      plan,
      migrations: [first, second],
      backupReceipt: receipt(plan),
      approvalDigest: plan.approvalDigest,
      adapter,
      now: at.execute
    });

    expect(result.completed).toEqual([second.id, first.id]);
    expect(adapter.applied).toHaveLength(0);
  });

  it('adopts a site-history schema only after postflight verification', async () => {
    const item = migration('0001');
    const adapter = fakeAdapter();
    adapter.schema.add(item.id);
    const plan = createPackageMigrationPlan({
      migrations: [item],
      databaseFingerprint: 'database-fixture',
      direction: 'adopt',
      rollbackIds: [item.id],
      generatedAt: at.plan
    });

    const result = await executePackageMigrationPlan({
      plan,
      migrations: [item],
      backupReceipt: receipt(plan),
      approvalDigest: plan.approvalDigest,
      adapter,
      now: at.execute
    });

    expect(result.completed).toEqual([item.id]);
    expect(adapter.calls).toEqual([
      'lock',
      `adoption-validation:${item.id}`,
      `record:${item.id}`,
      'unlock'
    ]);
    expect(adapter.schema.has(item.id)).toBe(true);
  });
});
