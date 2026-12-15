import { createHash } from 'node:crypto';

const migrationIdPattern = /^@carlinacms\/[a-z0-9][a-z0-9._-]*:[0-9]{4,}$/;
const checksumPattern = /^[a-f0-9]{64}$/;

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, stableValue(value[key])])
  );
}

function digest(value) {
  return createHash('sha256')
    .update(JSON.stringify(stableValue(value)))
    .digest('hex');
}

function migrationDescriptor(migration) {
  return {
    id: migration.id,
    owner: migration.owner,
    introducedIn: migration.introducedIn,
    packageVersion: migration.packageVersion,
    checksum: migration.checksum,
    dependsOn: [...(migration.dependsOn ?? [])].sort(),
    ...(migration.adoption
      ? {
          adoption: {
            coversPostflightOf: [
              ...migration.adoption.coversPostflightOf
            ].sort(),
            postflight: {
              checksum: migration.adoption.postflight.checksum
            }
          }
        }
      : {}),
    safety: {
      backup: {
        required: migration.safety.backup.required,
        maxAgeHours: migration.safety.backup.maxAgeHours,
        restoreVerificationRequired:
          migration.safety.backup.restoreVerificationRequired
      },
      preflight: {
        checksum: migration.safety.preflight.checksum
      },
      postflight: {
        checksum: migration.safety.postflight.checksum
      },
      rollback: {
        checksum: migration.safety.rollback.checksum
      },
      postRollback: {
        checksum: migration.safety.postRollback.checksum
      }
    }
  };
}

function validateResolvedAdoptionContract(migration) {
  if (!migration.adoption) return;
  const coverage = migration.adoption.coversPostflightOf;
  const artifact = migration.adoption.postflight;
  if (
    !Array.isArray(coverage) ||
    coverage.length === 0 ||
    new Set(coverage).size !== coverage.length ||
    coverage.some((id) => typeof id !== 'string') ||
    !coverage.includes(migration.id) ||
    !artifact ||
    !checksumPattern.test(artifact.checksum ?? '') ||
    typeof artifact.sql !== 'string' ||
    !artifact.sql.trim()
  ) {
    throw new Error(
      `Migration ${migration.id} has an invalid adoption postflight contract.`
    );
  }
}

function dependencyClosure(migration, byId) {
  const closure = new Set();
  const visit = (id) => {
    if (closure.has(id)) return;
    closure.add(id);
    for (const dependency of byId.get(id)?.dependsOn ?? []) {
      visit(dependency);
    }
  };
  visit(migration.id);
  return closure;
}

function validateResolvedAdoptionContracts(migrations, byId) {
  const coverage = new Map();
  for (const migration of migrations) {
    if (!migration.adoption) continue;
    validateResolvedAdoptionContract(migration);
    const dependencies = dependencyClosure(migration, byId);
    for (const id of migration.adoption.coversPostflightOf) {
      const covered = byId.get(id);
      if (
        !covered ||
        covered.owner !== migration.owner ||
        !dependencies.has(id)
      ) {
        throw new Error(
          `${migration.id} adoption coverage must contain only same-owner transitive dependencies.`
        );
      }
    }
    coverage.set(migration.id, new Set(migration.adoption.coversPostflightOf));
  }

  const entries = [...coverage.entries()].sort(([left], [right]) =>
    left.localeCompare(right)
  );
  for (let leftIndex = 0; leftIndex < entries.length; leftIndex += 1) {
    const [leftId, leftCoverage] = entries[leftIndex];
    for (
      let rightIndex = leftIndex + 1;
      rightIndex < entries.length;
      rightIndex += 1
    ) {
      const [rightId, rightCoverage] = entries[rightIndex];
      const overlap = [...leftCoverage].some((id) => rightCoverage.has(id));
      if (!overlap) continue;
      const leftContainsRight = [...rightCoverage].every((id) =>
        leftCoverage.has(id)
      );
      const rightContainsLeft = [...leftCoverage].every((id) =>
        rightCoverage.has(id)
      );
      if (!leftContainsRight && !rightContainsLeft) {
        throw new Error(
          `Adoption coverage for ${leftId} and ${rightId} overlaps without a complete supersession.`
        );
      }
    }
  }
}

function planIdentity(plan) {
  return {
    formatVersion: plan.formatVersion,
    kind: plan.kind,
    direction: plan.direction,
    generatedAt: plan.generatedAt,
    databaseFingerprint: plan.databaseFingerprint,
    ledgerFingerprint: plan.ledgerFingerprint,
    migrations: plan.migrations
  };
}

function ledgerFingerprint(applied) {
  return digest(
    [...applied]
      .map((record) => ({
        id: record.id,
        owner: record.owner,
        packageVersion: record.packageVersion,
        checksum: record.checksum
      }))
      .sort((left, right) => left.id.localeCompare(right.id))
  );
}

function validateResolvedMigration(migration) {
  if (
    !migration ||
    !migrationIdPattern.test(migration.id ?? '') ||
    !checksumPattern.test(migration.checksum ?? '') ||
    migration.owner !== migration.id.split(':')[0] ||
    !migration.packageVersion ||
    !migration.introducedIn ||
    !Array.isArray(migration.dependsOn ?? []) ||
    !migration.safety ||
    migration.safety.backup?.required !== true ||
    !Number.isFinite(migration.safety.backup?.maxAgeHours) ||
    migration.safety.backup.maxAgeHours <= 0 ||
    typeof migration.safety.backup.restoreVerificationRequired !== 'boolean'
  ) {
    throw new Error(
      `Migration ${migration?.id ?? 'without an ID'} lacks immutable safety metadata.`
    );
  }

  for (const key of ['preflight', 'postflight', 'rollback', 'postRollback']) {
    const artifact = migration.safety[key];
    if (
      !artifact ||
      !checksumPattern.test(artifact.checksum ?? '') ||
      typeof artifact.sql !== 'string' ||
      !artifact.sql.trim()
    ) {
      throw new Error(`${migration.id} has an invalid ${key} safety artifact.`);
    }
  }
  if (typeof migration.sql !== 'string' || !migration.sql.trim()) {
    throw new Error(`${migration.id} has no executable SQL payload.`);
  }
}

function orderMigrations(migrations) {
  const byId = new Map();
  for (const migration of migrations) {
    validateResolvedMigration(migration);
    if (byId.has(migration.id)) {
      throw new Error(`Duplicate migration ${migration.id}.`);
    }
    byId.set(migration.id, migration);
  }
  validateResolvedAdoptionContracts(migrations, byId);

  for (const migration of migrations) {
    for (const dependency of migration.dependsOn ?? []) {
      if (!byId.has(dependency)) {
        throw new Error(
          `${migration.id} depends on missing migration ${dependency}.`
        );
      }
    }
  }

  const pending = new Set(byId.keys());
  const resolved = new Set();
  const ordered = [];
  while (pending.size) {
    const ready = [...pending]
      .filter((id) =>
        (byId.get(id).dependsOn ?? []).every((dependency) =>
          resolved.has(dependency)
        )
      )
      .sort();
    if (!ready.length) {
      throw new Error('Package migration dependencies contain a cycle.');
    }
    for (const id of ready) {
      pending.delete(id);
      resolved.add(id);
      ordered.push(byId.get(id));
    }
  }
  return ordered;
}

function adoptionValidationSet(selected, records) {
  const selectedIds = new Set(selected.map((migration) => migration.id));
  const selectedIndex = new Map(
    selected.map((migration, index) => [migration.id, index])
  );
  const aggregates = selected.filter((migration) => migration.adoption);
  const activeAggregates = aggregates.filter(
    (migration) =>
      !aggregates.some(
        (candidate) =>
          candidate.id !== migration.id &&
          selectedIndex.get(candidate.id) > selectedIndex.get(migration.id) &&
          candidate.adoption.coversPostflightOf.includes(migration.id)
      )
  );
  const coveredByActiveAggregate = new Set();
  for (const aggregate of activeAggregates) {
    for (const id of aggregate.adoption.coversPostflightOf) {
      if (!selectedIds.has(id) && !records.has(id)) {
        throw new Error(
          `${aggregate.id} adoption aggregate requires covered migration ${id} to be selected or already recorded.`
        );
      }
      coveredByActiveAggregate.add(id);
    }
  }
  return {
    activeAggregates,
    ordinary: selected.filter(
      (migration) => !coveredByActiveAggregate.has(migration.id)
    )
  };
}

function appliedMap(applied, migrations) {
  const definitions = new Map(
    migrations.map((migration) => [migration.id, migration])
  );
  const records = new Map();
  for (const record of applied) {
    if (records.has(record.id)) {
      throw new Error(`Duplicate ledger record ${record.id}.`);
    }
    const definition = definitions.get(record.id);
    if (!definition) {
      throw new Error(
        `Ledger migration ${record.id} is absent from installed manifests.`
      );
    }
    if (
      definition.owner !== record.owner ||
      definition.checksum !== record.checksum
    ) {
      throw new Error(
        `Ledger migration ${record.id} has drifted from its immutable manifest.`
      );
    }
    records.set(record.id, record);
  }
  for (const [id] of records) {
    const definition = definitions.get(id);
    const missing = (definition.dependsOn ?? []).find(
      (dependency) => !records.has(dependency)
    );
    if (missing) {
      throw new Error(
        `Ledger migration ${id} is recorded before dependency ${missing}.`
      );
    }
  }
  return records;
}

/**
 * @typedef {object} ResolvedMigrationArtifact
 * @property {string} checksum
 * @property {string} sql
 */

/**
 * @typedef {object} ResolvedMigrationSafety
 * @property {{ required: true, maxAgeHours: number, restoreVerificationRequired: boolean }} backup
 * @property {ResolvedMigrationArtifact} preflight
 * @property {ResolvedMigrationArtifact} postflight
 * @property {ResolvedMigrationArtifact} rollback
 * @property {ResolvedMigrationArtifact} postRollback
 */

/**
 * @typedef {object} ResolvedPackageMigration
 * @property {string} id
 * @property {string} owner
 * @property {string} introducedIn
 * @property {string} packageVersion
 * @property {string} checksum
 * @property {readonly string[]} [dependsOn]
 * @property {string} sql
 * @property {ResolvedMigrationSafety} safety
 * @property {{ coversPostflightOf: readonly string[], postflight: ResolvedMigrationArtifact }} [adoption]
 */

/**
 * CLI-local materialized ledger row, aligned with the exported
 * AppliedPackageMigration contract in @carlinacms/core/migrations.
 *
 * @typedef {object} AppliedMigrationRecord
 * @property {string} id
 * @property {string} owner
 * @property {string} packageVersion
 * @property {string} checksum
 */

/**
 * @typedef {object} CreatePackageMigrationPlanOptions
 * @property {readonly ResolvedPackageMigration[]} migrations
 * @property {readonly AppliedMigrationRecord[]} [applied]
 * @property {string} databaseFingerprint
 * @property {'apply' | 'adopt' | 'rollback'} [direction]
 * @property {readonly string[]} [rollbackIds] Used when migrationIds is omitted.
 * @property {readonly string[]} [migrationIds] Requested migrations; defaults to rollbackIds.
 * @property {string} [generatedAt]
 */

/** @param {CreatePackageMigrationPlanOptions} options */
export function createPackageMigrationPlan({
  migrations,
  applied = [],
  databaseFingerprint,
  direction = 'apply',
  rollbackIds = [],
  migrationIds = rollbackIds,
  generatedAt = new Date().toISOString()
}) {
  if (!databaseFingerprint?.trim()) {
    throw new Error('A database fingerprint is required.');
  }
  if (!['apply', 'adopt', 'rollback'].includes(direction)) {
    throw new Error(`Unsupported migration direction "${direction}".`);
  }

  const ordered = orderMigrations(migrations);
  const records = appliedMap(applied, ordered);
  let selected;
  if (direction === 'apply') {
    const requested = new Set(migrationIds);
    if (requested.size) {
      selected = ordered.filter((migration) => requested.has(migration.id));
      if (selected.length !== requested.size) {
        throw new Error('An apply plan references an unknown migration.');
      }
      for (const migration of selected) {
        if (records.has(migration.id)) {
          throw new Error(
            `Cannot apply already recorded migration ${migration.id}.`
          );
        }
        const unresolved = (migration.dependsOn ?? []).find(
          (dependency) => !records.has(dependency) && !requested.has(dependency)
        );
        if (unresolved) {
          throw new Error(
            `${migration.id} cannot be applied before ${unresolved}.`
          );
        }
      }
    } else {
      selected = ordered.filter((migration) => !records.has(migration.id));
    }
  } else if (direction === 'adopt') {
    const requested = new Set(migrationIds);
    if (!requested.size) {
      throw new Error('An adoption plan needs at least one migration ID.');
    }
    selected = ordered.filter((migration) => requested.has(migration.id));
    if (selected.length !== requested.size) {
      throw new Error('An adoption plan references an unknown migration.');
    }
    for (const migration of selected) {
      if (records.has(migration.id)) {
        throw new Error(
          `Cannot adopt already recorded migration ${migration.id}.`
        );
      }
      const unresolved = (migration.dependsOn ?? []).find(
        (dependency) => !records.has(dependency) && !requested.has(dependency)
      );
      if (unresolved) {
        throw new Error(
          `${migration.id} cannot be adopted before ${unresolved}.`
        );
      }
    }
    adoptionValidationSet(selected, records);
  } else {
    const requested = new Set(migrationIds);
    if (!requested.size) {
      throw new Error('A rollback plan needs at least one migration ID.');
    }
    for (const id of requested) {
      if (!records.has(id)) {
        throw new Error(`Cannot roll back unapplied migration ${id}.`);
      }
    }
    for (const migration of ordered) {
      if (!records.has(migration.id) || requested.has(migration.id)) {
        continue;
      }
      const blockedBy = (migration.dependsOn ?? []).find((dependency) =>
        requested.has(dependency)
      );
      if (blockedBy) {
        throw new Error(
          `Cannot roll back ${blockedBy} while applied migration ${migration.id} depends on it.`
        );
      }
    }
    selected = ordered
      .filter((migration) => requested.has(migration.id))
      .reverse();
  }

  const plan = {
    formatVersion: 1,
    kind: 'carlinacms-package-migration-plan',
    direction,
    generatedAt,
    databaseFingerprint,
    ledgerFingerprint: ledgerFingerprint(applied),
    migrations: selected.map(migrationDescriptor)
  };
  return Object.freeze({
    ...plan,
    approvalDigest: digest(planIdentity(plan))
  });
}

export function createBackupReceipt({
  plan,
  provider,
  reference,
  completedAt,
  verifiedAt,
  restorable
}) {
  if (!provider?.trim() || !reference?.trim()) {
    throw new Error(
      'Backup receipts require a provider and recoverable reference.'
    );
  }
  return Object.freeze({
    formatVersion: 1,
    kind: 'carlinacms-database-backup-receipt',
    planDigest: plan.approvalDigest,
    databaseFingerprint: plan.databaseFingerprint,
    provider,
    reference,
    completedAt,
    verifiedAt,
    restorable: restorable === true
  });
}

function validatePlan(plan) {
  if (
    plan?.formatVersion !== 1 ||
    plan.kind !== 'carlinacms-package-migration-plan' ||
    !['apply', 'adopt', 'rollback'].includes(plan.direction) ||
    !Array.isArray(plan.migrations) ||
    !checksumPattern.test(plan.approvalDigest ?? '')
  ) {
    throw new Error('The package migration plan is invalid.');
  }
  const expected = digest(planIdentity(plan));
  if (expected !== plan.approvalDigest) {
    throw new Error(
      'The package migration plan changed after its approval digest was created.'
    );
  }
}

function validateBackupReceipt(plan, receipt, now = new Date()) {
  if (!plan.migrations.length) return;
  if (
    receipt?.formatVersion !== 1 ||
    receipt.kind !== 'carlinacms-database-backup-receipt' ||
    receipt.planDigest !== plan.approvalDigest ||
    receipt.databaseFingerprint !== plan.databaseFingerprint ||
    !receipt.provider?.trim() ||
    !receipt.reference?.trim() ||
    receipt.restorable !== true
  ) {
    throw new Error(
      'A restorable backup receipt bound to this plan and database is required.'
    );
  }

  const completedAt = new Date(receipt.completedAt);
  const generatedAt = new Date(plan.generatedAt);
  if (
    Number.isNaN(completedAt.valueOf()) ||
    Number.isNaN(generatedAt.valueOf()) ||
    completedAt < generatedAt ||
    completedAt > now
  ) {
    throw new Error(
      'The backup must be completed after planning and before execution.'
    );
  }
  const maxAgeHours = Math.min(
    ...plan.migrations.map((migration) => migration.safety.backup.maxAgeHours)
  );
  if (now.valueOf() - completedAt.valueOf() > maxAgeHours * 60 * 60 * 1000) {
    throw new Error(
      `The backup is older than the ${maxAgeHours}-hour plan limit.`
    );
  }
  if (
    plan.migrations.some(
      (migration) => migration.safety.backup.restoreVerificationRequired
    )
  ) {
    const verifiedAt = new Date(receipt.verifiedAt);
    if (
      Number.isNaN(verifiedAt.valueOf()) ||
      verifiedAt < completedAt ||
      verifiedAt > now
    ) {
      throw new Error(
        'This plan requires a restore verification completed after the backup.'
      );
    }
  }
}

function assertPlanMatchesInstalled(plan, migrations) {
  const installed = new Map(
    migrations.map((migration) => [
      migration.id,
      migrationDescriptor(migration)
    ])
  );
  for (const planned of plan.migrations) {
    const current = installed.get(planned.id);
    if (
      !current ||
      JSON.stringify(stableValue(current)) !==
        JSON.stringify(stableValue(planned))
    ) {
      throw new Error(
        `Planned migration ${planned.id} no longer matches the installed package.`
      );
    }
  }
}

async function runValidation(adapter, artifact, context) {
  const result = await adapter.validate(artifact.sql, context);
  if (!result?.ok) {
    throw new Error(
      result?.message ??
        `${context.migrationId} ${context.stage} validation failed.`
    );
  }
}

async function runAggregateAdoptionValidation(adapter, migration) {
  const coveredMigrationIds = [...migration.adoption.coversPostflightOf].sort();
  try {
    await runValidation(adapter, migration.adoption.postflight, {
      migrationId: migration.id,
      stage: 'adoption-aggregate-validation',
      coveredMigrationIds
    });
  } catch {
    throw new Error(
      `${migration.id} adoption aggregate validation failed for covered migrations ${coveredMigrationIds.join(', ')}.`
    );
  }
}

function matchingLedgerRecord(records, expected) {
  const matches = records.filter((record) => record.id === expected.id);
  if (matches.length > 1) {
    throw new Error(
      `Migration ledger contains duplicate records for ${expected.id}.`
    );
  }
  const record = matches[0];
  if (
    record &&
    (record.owner !== expected.owner ||
      record.packageVersion !== expected.packageVersion ||
      record.checksum !== expected.checksum)
  ) {
    throw new Error(
      `Migration ledger record ${expected.id} does not match the expected mutation.`
    );
  }
  return record;
}

async function ensureLedgerPresent(adapter, expected) {
  if (matchingLedgerRecord(await adapter.listApplied(), expected)) {
    return;
  }

  let mutationError;
  try {
    await adapter.recordApplied(expected);
  } catch (cause) {
    mutationError = cause;
  }
  if (matchingLedgerRecord(await adapter.listApplied(), expected)) {
    return;
  }
  if (mutationError) throw mutationError;
  throw new Error(
    `Migration ledger did not retain applied record ${expected.id}.`
  );
}

async function ensureLedgerAbsent(adapter, expected) {
  if (!matchingLedgerRecord(await adapter.listApplied(), expected)) {
    return;
  }

  let mutationError;
  try {
    await adapter.removeApplied(expected.id);
  } catch (cause) {
    mutationError = cause;
  }
  if (!matchingLedgerRecord(await adapter.listApplied(), expected)) {
    return;
  }
  if (mutationError) throw mutationError;
  throw new Error(
    `Migration ledger retained rolled-back record ${expected.id}.`
  );
}

export async function executePackageMigrationPlan({
  plan,
  migrations,
  backupReceipt,
  approvalDigest,
  adapter,
  now = new Date()
}) {
  validatePlan(plan);
  if (approvalDigest !== plan.approvalDigest) {
    throw new Error('Execution requires the exact reviewed approval digest.');
  }
  assertPlanMatchesInstalled(plan, migrations);
  validateBackupReceipt(plan, backupReceipt, now);

  const migrationById = new Map(
    migrations.map((migration) => [migration.id, migration])
  );
  const release = await adapter.acquireLock();
  let result;
  let executionFailed = false;
  let executionFailure;
  try {
    const databaseFingerprint = await adapter.databaseFingerprint();
    if (databaseFingerprint !== plan.databaseFingerprint) {
      throw new Error(
        'The connected database does not match the reviewed plan.'
      );
    }
    const applied = await adapter.listApplied();
    if (ledgerFingerprint(applied) !== plan.ledgerFingerprint) {
      throw new Error(
        'The migration ledger changed after this plan was created.'
      );
    }
    const records = appliedMap(applied, migrations);

    const completed = [];
    const adoptionValidations =
      plan.direction === 'adopt'
        ? adoptionValidationSet(
            plan.migrations.map((planned) => migrationById.get(planned.id)),
            records
          )
        : undefined;
    for (const planned of plan.migrations) {
      const migration = migrationById.get(planned.id);
      const startedAt = Date.now();
      if (plan.direction === 'apply') {
        await runValidation(adapter, migration.safety.preflight, {
          migrationId: migration.id,
          stage: 'preflight'
        });
        let mutationStarted = false;
        try {
          mutationStarted = true;
          await adapter.execute(migration.sql, {
            migrationId: migration.id,
            stage: 'apply'
          });
          await runValidation(adapter, migration.safety.postflight, {
            migrationId: migration.id,
            stage: 'postflight'
          });
          await ensureLedgerPresent(adapter, {
            id: migration.id,
            owner: migration.owner,
            packageVersion: migration.packageVersion,
            checksum: migration.checksum,
            executionMs: Date.now() - startedAt
          });
        } catch (cause) {
          if (mutationStarted) {
            try {
              // SQL guards may reject a non-predecessor schema by throwing.
              // That is not proof that rollback happened. Attempt the guarded
              // rollback, then require its final validation to succeed below.
              let alreadyUnapplied;
              try {
                alreadyUnapplied = await adapter.validate(
                  migration.safety.postRollback.sql,
                  {
                    migrationId: migration.id,
                    stage: 'post-rollback'
                  }
                );
              } catch {
                alreadyUnapplied = { ok: false };
              }
              if (!alreadyUnapplied?.ok) {
                await adapter.execute(migration.safety.rollback.sql, {
                  migrationId: migration.id,
                  stage: 'automatic-rollback'
                });
              }
              await runValidation(adapter, migration.safety.postRollback, {
                migrationId: migration.id,
                stage: 'post-rollback'
              });
              await ensureLedgerAbsent(adapter, {
                id: migration.id,
                owner: migration.owner,
                packageVersion: migration.packageVersion,
                checksum: migration.checksum
              });
            } catch (rollbackCause) {
              throw new Error(
                `${migration.id} failed and its automatic rollback also failed. ` +
                  `Restore backup ${backupReceipt.reference}. Original: ${
                    cause instanceof Error ? cause.message : String(cause)
                  }. Rollback: ${
                    rollbackCause instanceof Error
                      ? rollbackCause.message
                      : String(rollbackCause)
                  }`,
                {
                  // eslint-disable-next-line preserve-caught-error -- The outer cause aggregates both original and recovery failures without changing the Error contract.
                  cause: new AggregateError(
                    [cause, rollbackCause],
                    'Migration apply and recovery failed.',
                    { cause }
                  )
                }
              );
            }
          }
          throw new Error(
            `${migration.id} failed and was rolled back: ${
              cause instanceof Error ? cause.message : String(cause)
            }`,
            { cause }
          );
        }
      } else if (plan.direction === 'adopt') {
        // Adoption is deliberately handled in one all-validations-before-ledger
        // block below. Keeping this branch empty preserves apply/rollback's
        // per-migration recovery semantics without allowing partial adoption.
      } else {
        let mutationStarted = false;
        try {
          mutationStarted = true;
          await adapter.execute(migration.safety.rollback.sql, {
            migrationId: migration.id,
            stage: 'rollback'
          });
          await runValidation(adapter, migration.safety.postRollback, {
            migrationId: migration.id,
            stage: 'post-rollback'
          });
          await ensureLedgerAbsent(adapter, records.get(migration.id));
        } catch (cause) {
          if (mutationStarted) {
            try {
              // A throwing SQL guard is a failed probe, not evidence that
              // the applied schema is intact. Final validation remains strict.
              let stillApplied;
              try {
                stillApplied = await adapter.validate(
                  migration.safety.postflight.sql,
                  {
                    migrationId: migration.id,
                    stage: 'rollback-recovery-validation'
                  }
                );
              } catch {
                stillApplied = { ok: false };
              }
              if (!stillApplied?.ok) {
                await adapter.execute(migration.sql, {
                  migrationId: migration.id,
                  stage: 'rollback-recovery'
                });
              }
              await runValidation(adapter, migration.safety.postflight, {
                migrationId: migration.id,
                stage: 'rollback-recovery-validation'
              });
              await ensureLedgerPresent(adapter, records.get(migration.id));
            } catch (recoveryCause) {
              throw new Error(
                `${migration.id} rollback failed and forward recovery also failed. ` +
                  `Restore backup ${backupReceipt.reference}. Rollback: ${
                    cause instanceof Error ? cause.message : String(cause)
                  }. Recovery: ${
                    recoveryCause instanceof Error
                      ? recoveryCause.message
                      : String(recoveryCause)
                  }`,
                {
                  // eslint-disable-next-line preserve-caught-error -- The outer cause aggregates both original and recovery failures without changing the Error contract.
                  cause: new AggregateError(
                    [cause, recoveryCause],
                    'Migration rollback and recovery failed.',
                    { cause }
                  )
                }
              );
            }
          }
          throw new Error(
            `${migration.id} rollback failed; its applied state was recovered: ${
              cause instanceof Error ? cause.message : String(cause)
            }`,
            { cause }
          );
        }
      }
      completed.push(migration.id);
    }
    if (plan.direction === 'adopt') {
      for (const migration of adoptionValidations.ordinary) {
        await runValidation(adapter, migration.safety.postflight, {
          migrationId: migration.id,
          stage: 'adoption-validation'
        });
      }
      for (const migration of adoptionValidations.activeAggregates) {
        await runAggregateAdoptionValidation(adapter, migration);
      }
      for (const migration of plan.migrations) {
        if (records.has(migration.id)) continue;
        await ensureLedgerPresent(adapter, {
          id: migration.id,
          owner: migration.owner,
          packageVersion: migration.packageVersion,
          checksum: migration.checksum,
          executionMs: 0
        });
      }
    }
    result = Object.freeze({
      direction: plan.direction,
      completed: Object.freeze(completed)
    });
  } catch (cause) {
    executionFailed = true;
    executionFailure = cause;
  }

  let releaseFailed = false;
  let releaseFailure;
  try {
    await release();
  } catch (cause) {
    releaseFailed = true;
    releaseFailure = cause;
  }

  if (executionFailed) {
    if (releaseFailed) {
      const primaryMessage =
        executionFailure instanceof Error
          ? executionFailure.message
          : String(executionFailure);
      throw new AggregateError(
        [executionFailure, releaseFailure],
        `${primaryMessage} Lock cleanup also failed.`,
        { cause: executionFailure }
      );
    }
    throw executionFailure;
  }
  if (releaseFailed) throw releaseFailure;
  if (result === undefined)
    throw new Error('Migration execution did not produce a result.');
  return result;
}
