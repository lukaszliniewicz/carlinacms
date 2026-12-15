import { sql, type SQL } from 'drizzle-orm';
import type { MySqlTable } from 'drizzle-orm/mysql-core';
import type {
  ApplicationModuleRuntime,
  ModuleHealthContribution
} from '@carlinacms/core/application-runtime';

/** The only database member a storage probe uses. */
export interface StorageHealthDatabase {
  execute(query: SQL): Promise<unknown>;
}

export interface StorageHealthRuntimeOptions {
  /** The runtime's module id, for example 'crm-storage'. */
  readonly moduleId: string;
  /** The health contribution id, for example 'crm.health.storage'. */
  readonly id: string;
  /** The name the summaries use, for example 'CRM'. */
  readonly label: string;
  /** Read on every check; a contribution passes its lazy database. */
  database(): StorageHealthDatabase;
  /** Tables whose presence the probe proves. */
  readonly tables: readonly MySqlTable[];
}

function requireText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(
      `Storage health runtime ${field} must be a non-empty string.`
    );
  }
  return value;
}

/**
 * A readiness runtime that proves each named table is readable. It reports a
 * fixed summary either way: a probe never carries a database message.
 */
export function createStorageHealthRuntime(
  options: StorageHealthRuntimeOptions
): ApplicationModuleRuntime {
  const moduleId = requireText(options.moduleId, 'moduleId');
  const id = requireText(options.id, 'id');
  const label = requireText(options.label, 'label');
  if (!Array.isArray(options.tables) || options.tables.length === 0) {
    throw new TypeError(
      'Storage health runtime tables must be a non-empty array.'
    );
  }
  const tables = Object.freeze([...options.tables]);

  return Object.freeze({
    moduleId,
    async health(): Promise<readonly ModuleHealthContribution[]> {
      try {
        const database = options.database();
        for (const table of tables) {
          await database.execute(sql`select 1 from ${table} limit 1`);
        }
        return Object.freeze([
          Object.freeze({
            id,
            status: 'ok' as const,
            summary: `${label} storage is available.`
          })
        ]);
      } catch {
        return Object.freeze([
          Object.freeze({
            id,
            status: 'error' as const,
            summary: `${label} storage is unavailable.`
          })
        ]);
      }
    }
  });
}
