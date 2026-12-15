export interface PackageMigrationArtifact {
  readonly file: string;
  readonly checksum: string;
}

export interface PackageMigrationSafety {
  readonly backup: {
    readonly required: true;
    readonly maxAgeHours: number;
    readonly restoreVerificationRequired: boolean;
  };
  readonly preflight: PackageMigrationArtifact;
  readonly postflight: PackageMigrationArtifact;
  readonly rollback: PackageMigrationArtifact;
  readonly postRollback: PackageMigrationArtifact;
}

/**
 * A checked current-schema proof which may supersede the ordinary postflight
 * checks for the listed historical migrations during site-history adoption.
 *
 * This is deliberately metadata on an immutable migration rather than an
 * executor shortcut: the replacement proof is itself checksummed, reviewed,
 * and bound into the adoption plan.
 */
export interface PackageMigrationAdoption {
  readonly coversPostflightOf: readonly string[];
  readonly postflight: PackageMigrationArtifact;
}

export interface PackageMigrationDefinition {
  readonly id: string;
  readonly introducedIn: string;
  readonly checksum: string;
  readonly file: string;
  readonly dependsOn?: readonly string[];
  readonly description?: string;
  readonly safety: PackageMigrationSafety;
  readonly adoption?: PackageMigrationAdoption;
}

export interface PackageMigrationManifest {
  readonly formatVersion: 1;
  readonly owner: string;
  readonly schemaVersion: number;
  readonly migrations: readonly PackageMigrationDefinition[];
}

export interface AppliedPackageMigration {
  readonly id: string;
  readonly owner: string;
  readonly packageVersion: string;
  readonly checksum: string;
}

export interface PlannedPackageMigration extends PackageMigrationDefinition {
  readonly owner: string;
  readonly schemaVersion: number;
}

const checksumPattern = /^[a-f0-9]{64}$/;
const semanticVersionPattern = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

function validArtifact(artifact: PackageMigrationArtifact | undefined) {
  return Boolean(
    safeRelativeArtifactPath(artifact?.file) &&
    checksumPattern.test(artifact.checksum)
  );
}

function safeRelativeArtifactPath(file: unknown): file is string {
  return (
    typeof file === 'string' &&
    file.length > 0 &&
    file.trim() === file &&
    !file.startsWith('/') &&
    !file.includes('\\') &&
    !/^[A-Za-z]:/.test(file) &&
    file
      .split('/')
      .every(
        (segment) => segment.length > 0 && segment !== '.' && segment !== '..'
      )
  );
}

function migrationClosure(
  migration: PlannedPackageMigration,
  migrations: ReadonlyMap<string, PlannedPackageMigration>
) {
  const closure = new Set<string>();
  const visit = (id: string) => {
    if (closure.has(id)) return;
    closure.add(id);
    for (const dependency of migrations.get(id)?.dependsOn ?? []) {
      visit(dependency);
    }
  };
  visit(migration.id);
  return closure;
}

function validateAdoptionContracts(
  migrations: ReadonlyMap<string, PlannedPackageMigration>
) {
  const coverage = new Map<string, ReadonlySet<string>>();

  for (const migration of migrations.values()) {
    const adoption = migration.adoption;
    if (!adoption) continue;
    const covered = adoption.coversPostflightOf;
    if (
      !Array.isArray(covered) ||
      covered.length === 0 ||
      new Set(covered).size !== covered.length ||
      covered.some((id: unknown) => typeof id !== 'string') ||
      !validArtifact(adoption.postflight) ||
      !covered.includes(migration.id)
    ) {
      throw new Error(`Invalid adoption contract for ${migration.id}.`);
    }

    const transitiveDependencies = migrationClosure(migration, migrations);
    for (const id of covered) {
      const definition = migrations.get(id);
      if (
        !definition ||
        definition.owner !== migration.owner ||
        !transitiveDependencies.has(id)
      ) {
        throw new Error(
          `${migration.id} adoption coverage must contain only same-owner transitive dependencies.`
        );
      }
    }
    coverage.set(migration.id, new Set(covered));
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
      const intersection = [...leftCoverage].filter((id) =>
        rightCoverage.has(id)
      );
      if (!intersection.length) continue;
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

/**
 * Validates immutable package migration metadata and returns pending
 * migrations in a deterministic dependency order. It performs no I/O and
 * never applies a migration.
 */
export function planPackageMigrations(
  manifests: readonly PackageMigrationManifest[],
  applied: readonly AppliedPackageMigration[] = []
): readonly PlannedPackageMigration[] {
  const migrations = new Map<string, PlannedPackageMigration>();
  const owners = new Set<string>();

  for (const manifest of manifests) {
    if (
      manifest.formatVersion !== 1 ||
      !manifest.owner.startsWith('@carlinacms/') ||
      !Number.isInteger(manifest.schemaVersion) ||
      manifest.schemaVersion < 1 ||
      !Array.isArray(manifest.migrations)
    ) {
      throw new Error(
        `Invalid package migration manifest for ${manifest.owner || 'unknown owner'}.`
      );
    }
    if (owners.has(manifest.owner)) {
      throw new Error(
        `Duplicate package migration manifest for ${manifest.owner}.`
      );
    }
    owners.add(manifest.owner);

    for (const migration of manifest.migrations) {
      if (
        !migration.id.startsWith(`${manifest.owner}:`) ||
        !semanticVersionPattern.test(migration.introducedIn) ||
        !checksumPattern.test(migration.checksum) ||
        !migration.file ||
        !Array.isArray(migration.dependsOn ?? []) ||
        (migration.dependsOn ?? []).some(
          (dependency: unknown) => typeof dependency !== 'string'
        ) ||
        migration.safety?.backup?.required !== true ||
        !Number.isFinite(migration.safety?.backup?.maxAgeHours) ||
        migration.safety.backup.maxAgeHours <= 0 ||
        typeof migration.safety.backup.restoreVerificationRequired !==
          'boolean' ||
        !validArtifact(migration.safety.preflight) ||
        !validArtifact(migration.safety.postflight) ||
        !validArtifact(migration.safety.rollback) ||
        !validArtifact(migration.safety.postRollback)
      ) {
        throw new Error(
          `Invalid package migration ${migration.id || 'without an ID'}.`
        );
      }
      if (migrations.has(migration.id)) {
        throw new Error(
          `Duplicate package migration identity ${migration.id}.`
        );
      }
      migrations.set(migration.id, {
        ...migration,
        dependsOn: [...(migration.dependsOn ?? [])],
        owner: manifest.owner,
        schemaVersion: manifest.schemaVersion
      });
    }
  }

  const appliedById = new Map<string, AppliedPackageMigration>();
  for (const record of applied) {
    if (appliedById.has(record.id)) {
      throw new Error(`Duplicate applied package migration ${record.id}.`);
    }
    const definition = migrations.get(record.id);
    if (!definition) {
      throw new Error(
        `Applied package migration ${record.id} is absent from the active manifests.`
      );
    }
    if (
      record.owner !== definition.owner ||
      record.checksum !== definition.checksum
    ) {
      throw new Error(
        `Applied package migration ${record.id} has drifted from its immutable manifest.`
      );
    }
    appliedById.set(record.id, record);
  }

  for (const migration of migrations.values()) {
    for (const dependency of migration.dependsOn ?? []) {
      if (!migrations.has(dependency)) {
        throw new Error(
          `${migration.id} depends on unknown package migration ${dependency}.`
        );
      }
    }
    if (
      appliedById.has(migration.id) &&
      (migration.dependsOn ?? []).some(
        (dependency) => !appliedById.has(dependency)
      )
    ) {
      throw new Error(
        `Applied package migration ${migration.id} has an unapplied dependency.`
      );
    }
  }

  validateAdoptionContracts(migrations);

  const pending = new Set(
    [...migrations.keys()].filter((id) => !appliedById.has(id))
  );
  const resolved = new Set(appliedById.keys());
  const ordered: PlannedPackageMigration[] = [];

  while (pending.size > 0) {
    const ready = [...pending]
      .filter((id) =>
        (migrations.get(id)?.dependsOn ?? []).every((dependency) =>
          resolved.has(dependency)
        )
      )
      .sort();
    if (ready.length === 0) {
      throw new Error('Package migration dependencies contain a cycle.');
    }
    for (const id of ready) {
      pending.delete(id);
      resolved.add(id);
      ordered.push(migrations.get(id)!);
    }
  }

  return Object.freeze(ordered);
}
