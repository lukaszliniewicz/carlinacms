// One description of the People module's three tables as the drizzle schema
// declares them. The MariaDB characterisation fixture generates its baseline
// DDL from this description and the unit suite compares it with drizzle's
// getTableConfig, so a schema change cannot leave the fixture behind silently.

type FixtureColumnDefault = string | number | boolean | { sql: string };

type FixtureColumn = {
  name: string;
  /** Drizzle's getSQLType() wording, for example "varchar(36)" or "boolean". */
  sqlType: string;
  nullable?: boolean;
  default?: FixtureColumnDefault;
  primaryKey?: boolean;
};

type FixtureIndex = {
  name: string;
  columns: string[];
  unique?: boolean;
  /**
   * Package migration that adds this index after the generated baseline. It is
   * part of the drizzle definition but not part of the baseline DDL.
   */
  migration?: string;
};

type FixtureForeignKey = {
  name: string;
  columns: string[];
  references: { table: string; columns: string[] };
  onDelete?: 'cascade';
};

export type FixtureTable = {
  name: string;
  columns: FixtureColumn[];
  indexes: FixtureIndex[];
  foreignKeys?: FixtureForeignKey[];
};

export const peopleSchemaFixture: FixtureTable[] = [
  {
    name: 'team_member_groups',
    columns: [
      { name: 'id', sqlType: 'varchar(100)', primaryKey: true },
      { name: 'source_member_id', sqlType: 'varchar(36)', nullable: true },
      {
        name: 'created_at',
        sqlType: 'datetime',
        default: { sql: 'CURRENT_TIMESTAMP' }
      },
      {
        name: 'updated_at',
        sqlType: 'datetime',
        default: { sql: 'CURRENT_TIMESTAMP' }
      }
    ],
    indexes: [
      { name: 'team_member_groups_source_idx', columns: ['source_member_id'] }
    ]
  },
  {
    name: 'team_members',
    columns: [
      { name: 'id', sqlType: 'varchar(36)', primaryKey: true },
      { name: 'seed_key', sqlType: 'varchar(100)', nullable: true },
      { name: 'translation_group_id', sqlType: 'varchar(100)', nullable: true },
      { name: 'source_member_id', sqlType: 'varchar(36)', nullable: true },
      { name: 'locale', sqlType: 'varchar(35)' },
      { name: 'name', sqlType: 'varchar(180)' },
      { name: 'summary', sqlType: 'text' },
      { name: 'biography_html', sqlType: 'longtext' },
      { name: 'portrait_media_id', sqlType: 'varchar(36)' },
      { name: 'portrait_alt', sqlType: 'varchar(500)' },
      { name: 'appearance_override', sqlType: 'varchar(16)', nullable: true },
      { name: 'needs_review', sqlType: 'boolean', default: false },
      {
        name: 'translation_status',
        sqlType: 'varchar(24)',
        default: 'current'
      },
      { name: 'source_content_hash', sqlType: 'varchar(64)', nullable: true },
      { name: 'source_snapshot', sqlType: 'json', nullable: true },
      { name: 'status', sqlType: 'varchar(16)', default: 'draft' },
      { name: 'sort_order', sqlType: 'int', default: 0 },
      { name: 'lock_version', sqlType: 'int', default: 1 },
      { name: 'seed_owned', sqlType: 'boolean', default: false },
      { name: 'edited_since_seed', sqlType: 'boolean', default: false },
      {
        name: 'created_at',
        sqlType: 'datetime',
        default: { sql: 'CURRENT_TIMESTAMP' }
      },
      {
        name: 'updated_at',
        sqlType: 'datetime',
        default: { sql: 'CURRENT_TIMESTAMP' }
      }
    ],
    indexes: [
      {
        name: 'team_seed_locale_unique',
        columns: ['seed_key', 'locale'],
        unique: true
      },
      {
        name: 'team_group_locale_unique',
        columns: ['translation_group_id', 'locale'],
        unique: true
      },
      { name: 'team_source_member_idx', columns: ['source_member_id'] },
      {
        name: 'team_locale_order_idx',
        columns: ['locale', 'sort_order'],
        migration: '0001'
      }
    ],
    foreignKeys: [
      {
        name: 'team_members_locale_fk',
        columns: ['locale'],
        references: { table: 'site_locales', columns: ['code'] }
      }
    ]
  },
  {
    name: 'team_member_publications',
    columns: [
      { name: 'id', sqlType: 'varchar(36)', primaryKey: true },
      { name: 'member_id', sqlType: 'varchar(36)' },
      { name: 'locale', sqlType: 'varchar(35)' },
      { name: 'snapshot', sqlType: 'json' },
      {
        name: 'published_at',
        sqlType: 'datetime',
        default: { sql: 'CURRENT_TIMESTAMP' }
      },
      { name: 'published_by', sqlType: 'varchar(36)', nullable: true }
    ],
    indexes: [
      {
        name: 'team_member_publications_member_unique',
        columns: ['member_id'],
        unique: true
      },
      {
        name: 'team_member_publications_locale_idx',
        columns: ['locale', 'published_at']
      }
    ],
    foreignKeys: [
      {
        name: 'team_member_publications_member_fk',
        columns: ['member_id'],
        references: { table: 'team_members', columns: ['id'] },
        onDelete: 'cascade'
      },
      {
        name: 'team_member_publications_locale_fk',
        columns: ['locale'],
        references: { table: 'site_locales', columns: ['code'] }
      }
    ]
  }
];

// Drizzle names a boolean column "boolean" while MySQL stores it as tinyint(1).
const columnTypes: Record<string, string> = { boolean: 'tinyint(1)' };

function defaultSql(value: FixtureColumnDefault): string {
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return `'${value}'`;
  return value.sql;
}

function columnSql(column: FixtureColumn): string {
  const parts = [
    column.name,
    (columnTypes[column.sqlType] ?? column.sqlType).toUpperCase()
  ];
  if (!column.nullable) parts.push('NOT NULL');
  if (column.default !== undefined)
    parts.push(`DEFAULT ${defaultSql(column.default)}`);
  return parts.join(' ');
}

export function peopleFixtureTable(name: string): FixtureTable {
  const table = peopleSchemaFixture.find((entry) => entry.name === name);
  if (!table) throw new Error(`No People fixture description for "${name}".`);
  return table;
}

/**
 * Baseline CREATE TABLE statement for a described table. Indexes that a package
 * migration adds later are left out; the integration fixture applies 0001
 * afterwards.
 */
export function createTableSql(table: FixtureTable): string {
  const lines = table.columns.map(columnSql);
  const primaryKey = table.columns
    .filter((column) => column.primaryKey)
    .map((column) => column.name);
  if (primaryKey.length)
    lines.push(
      `CONSTRAINT ${table.name}_primary PRIMARY KEY (${primaryKey.join(', ')})`
    );
  for (const index of table.indexes) {
    if (index.migration) continue;
    lines.push(
      `${index.unique ? 'UNIQUE ' : ''}INDEX ${index.name} (${index.columns.join(', ')})`
    );
  }
  for (const foreignKey of table.foreignKeys ?? []) {
    lines.push(
      `CONSTRAINT ${foreignKey.name} FOREIGN KEY (${foreignKey.columns.join(', ')}) REFERENCES ${foreignKey.references.table} (${foreignKey.references.columns.join(', ')})${
        foreignKey.onDelete === 'cascade' ? ' ON DELETE CASCADE' : ''
      }`
    );
  }
  return `CREATE TABLE ${table.name} (\n      ${lines.join(',\n      ')}\n    ) ENGINE=InnoDB;`;
}
