import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPool, type Pool } from 'mysql2/promise';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';
import {
  createTableSql,
  peopleFixtureTable
} from '../support/people-schema-fixture';

// Characterisation coverage for the People module before plan item P1.5 moves
// its storage. One test per pinned behaviour; this file does not try to fix
// anything the service does today.

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
const peopleMigrationRoot = path.join(
  repositoryRoot,
  'packages/modules/people/migrations'
);
const testDatabaseUrl = process.env.MIGRATION_TEST_DATABASE_URL?.trim();

if (!testDatabaseUrl) {
  throw new Error(
    'people:verify:mariadb requires MIGRATION_TEST_DATABASE_URL for a disposable MariaDB database.'
  );
}

const parsedDatabaseUrl = new URL(testDatabaseUrl);
const databaseName = decodeURIComponent(
  parsedDatabaseUrl.pathname.replace(/^\/+/, '')
);
if (!['mysql:', 'mariadb:'].includes(parsedDatabaseUrl.protocol)) {
  throw new Error(
    'MIGRATION_TEST_DATABASE_URL must use mysql:// or mariadb://.'
  );
}
if (!['127.0.0.1', 'localhost', '::1'].includes(parsedDatabaseUrl.hostname)) {
  throw new Error(
    'MIGRATION_TEST_DATABASE_URL must target a loopback disposable database.'
  );
}
if (
  !/^[A-Za-z0-9_]+$/.test(databaseName) ||
  !/(^|[_-])(test|verify)([_-]|$)/iu.test(databaseName)
) {
  throw new Error(
    'MIGRATION_TEST_DATABASE_URL must name a simple database containing test or verify.'
  );
}

// The engine's database singleton reads DATABASE_URL when it is first imported,
// so point it at the disposable schema before any engine module loads. Every
// engine import in this file is dynamic for that reason.
process.env.DATABASE_URL = testDatabaseUrl;

const moduleTables = [
  'team_member_publications',
  'team_members',
  'team_member_groups'
] as const;
const truncatedTables = [
  ...moduleTables,
  'media_usages',
  'revisions',
  'audit_events',
  'api_idempotency_keys'
] as const;

const imageAssetId = 'people-image-asset';
const secondImageAssetId = 'people-second-image-asset';
const pdfAssetId = 'people-pdf-asset';

let pool: Pool | undefined;
let engine: Engine;
let ownsSchema = false;

function requirePool(): Pool {
  if (!pool) throw new Error('The MariaDB test pool was not initialized.');
  return pool;
}

async function loadEngine() {
  // The reference site bootstrap configures the CMS application context and the
  // server application runtime that the engine services read.
  await import('$lib/site/application');
  const [
    database,
    service,
    publicModule,
    translation,
    runtimeModule,
    definitionModule,
    operationsModule,
    agentOperations,
    cms,
    restHandler,
    serverCache
  ] = await Promise.all([
    import('@carlinacms/sveltekit/server/db'),
    import('@carlinacms/module-people/server/service'),
    import('@carlinacms/module-people/server/public'),
    import('@carlinacms/module-people/server/translation'),
    import('@carlinacms/module-people/server/runtime'),
    import('@carlinacms/module-people/definition'),
    import('@carlinacms/module-people/server/operations'),
    import('@carlinacms/sveltekit/server/operations'),
    import('@carlinacms/core/cms-registry'),
    import('@carlinacms/agent/rest-handler'),
    import('@carlinacms/sveltekit/server/server-cache')
  ]);
  if (!database.pool) {
    throw new Error('The People test database singleton was not configured.');
  }
  return {
    pool: database.pool,
    service,
    publicModule,
    translation,
    createPeopleApplicationRuntime:
      runtimeModule.createPeopleApplicationRuntime,
    peopleCmsModule: definitionModule.peopleCmsModule,
    peopleOperationRegistrations: operationsModule.peopleOperationRegistrations,
    createServerOperationRegistry:
      agentOperations.createServerOperationRegistry,
    operationContextFromCredential:
      agentOperations.operationContextFromCredential,
    operationContextFromEditor: agentOperations.operationContextFromEditor,
    createCmsRegistry: cms.createCmsRegistry,
    CMS_ENGINE_VERSION: cms.CMS_ENGINE_VERSION,
    idempotentJson: restHandler.idempotentJson,
    invalidateServerCache: serverCache.invalidateServerCache
  };
}

type Engine = Awaited<ReturnType<typeof loadEngine>>;
type Service = Engine['service'];
type ApiCredential = Parameters<Engine['idempotentJson']>[1];

const adminActor: Parameters<Service['createTeamMember']>[1] = {
  userId: 'staff-people-admin',
  isAdmin: true,
  ipAddress: '198.51.100.210',
  surface: 'admin'
};
const editorActor: Parameters<Service['createTeamMember']>[1] = {
  userId: 'staff-people-editor',
  isAdmin: false,
  ipAddress: '198.51.100.211',
  surface: 'admin'
};

const publisherCredential: ApiCredential = {
  id: 'people-rest-credential',
  kind: 'app-password',
  userId: 'staff-people-api',
  clientId: 'people-rest-client',
  name: 'People REST publisher',
  roles: ['admin'],
  isAdmin: true,
  canPublish: true,
  scopes: ['content:publish', 'content:write', 'content:read'],
  ipAddress: '198.51.100.212',
  token: 'people-rest-token'
};

async function scalar<
  T extends Record<string, unknown> = Record<string, unknown>
>(sql: string, params: (string | number | null)[] = []): Promise<T> {
  const [result] = await requirePool().query(sql, params);
  const row = Array.isArray(result) ? result[0] : undefined;
  if (!row || typeof row !== 'object')
    throw new Error('Expected a MariaDB result row.');
  return row as T;
}

async function rows<
  T extends Record<string, unknown> = Record<string, unknown>
>(sql: string, params: (string | number | null)[] = []): Promise<T[]> {
  const [result] = await requirePool().query(sql, params);
  if (!Array.isArray(result)) throw new Error('Expected MariaDB result rows.');
  return result as T[];
}

function parseJson<T>(value: unknown): T {
  return typeof value === 'string' ? (JSON.parse(value) as T) : (value as T);
}

async function expectContract(sql: string, label: string): Promise<void> {
  const [result] = await requirePool().query(sql);
  const candidates = Array.isArray(result)
    ? result.flatMap((candidate) =>
        Array.isArray(candidate) ? candidate : [candidate]
      )
    : [];
  const row = [...candidates]
    .reverse()
    .find(
      (candidate) =>
        candidate && typeof candidate === 'object' && 'ok' in candidate
    ) as { ok: number; message: string } | undefined;
  if (!row)
    throw new Error(`${label}: contract query did not return an ok row.`);
  if (Number(row.ok) !== 1) throw new Error(`${label}: ${row.message}`);
}

/**
 * The People module ships no baseline table bundle: an installation generates
 * `team_member_groups`, `team_members` and `team_member_publications` from
 * `src/server/db-schema.ts`, and the module bundle under test is the 0001
 * locale/order index. Those three tables are generated here from
 * `tests/support/people-schema-fixture.ts`, which the unit suite checks against
 * drizzle's own table configuration, so the baseline cannot drift silently.
 */
async function installFreshSchema(): Promise<void> {
  const existing = await rows<{ table_name: string }>(
    'SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()'
  );
  if (existing.length > 0) {
    throw new Error(
      `Refusing non-empty disposable database "${databaseName}".`
    );
  }
  ownsSchema = true;

  await requirePool().query(`
    CREATE TABLE site_locales (
      code VARCHAR(35) NOT NULL,
      english_name VARCHAR(120) NOT NULL,
      native_name VARCHAR(120) NOT NULL,
      direction VARCHAR(3) NOT NULL DEFAULT 'ltr',
      og_locale VARCHAR(35) NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'draft',
      sort_order INT NOT NULL DEFAULT 0,
      lock_version INT NOT NULL DEFAULT 1,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT site_locales_code PRIMARY KEY (code),
      INDEX site_locales_status_order_idx (status, sort_order)
    ) ENGINE=InnoDB;

    CREATE TABLE site_configuration (
      id VARCHAR(32) NOT NULL,
      primary_locale VARCHAR(35) NOT NULL DEFAULT 'en',
      news_enabled TINYINT(1) NOT NULL DEFAULT 1,
      news_slug VARCHAR(180) NOT NULL DEFAULT 'news',
      translation_review_policy VARCHAR(16) NOT NULL DEFAULT 'advisory',
      lock_version INT NOT NULL DEFAULT 1,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT site_configuration_id PRIMARY KEY (id)
    ) ENGINE=InnoDB;

    CREATE TABLE audit_events (
      id VARCHAR(36) NOT NULL,
      actor_id VARCHAR(36),
      action VARCHAR(120) NOT NULL,
      entity_type VARCHAR(40),
      entity_id VARCHAR(36),
      payload JSON,
      ip_address VARCHAR(64),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT audit_events_id PRIMARY KEY (id),
      INDEX audit_entity_idx (entity_type, entity_id),
      INDEX audit_created_idx (created_at, id)
    ) ENGINE=InnoDB;

    CREATE TABLE media_assets (
      id VARCHAR(36) NOT NULL,
      seed_key VARCHAR(100),
      checksum VARCHAR(64) NOT NULL,
      original_filename VARCHAR(255) NOT NULL,
      stored_filename VARCHAR(255) NOT NULL,
      mime_type VARCHAR(120) NOT NULL,
      byte_size BIGINT NOT NULL,
      width INT,
      height INT,
      source_url VARCHAR(1000),
      credit VARCHAR(500),
      credit_pending TINYINT(1) NOT NULL DEFAULT 0,
      alt_en VARCHAR(500) NOT NULL DEFAULT '',
      alt_de VARCHAR(500) NOT NULL DEFAULT '',
      focal_x INT NOT NULL DEFAULT 50,
      focal_y INT NOT NULL DEFAULT 50,
      lock_version INT NOT NULL DEFAULT 1,
      created_by VARCHAR(36),
      seed_owned TINYINT(1) NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT media_assets_id PRIMARY KEY (id),
      CONSTRAINT media_checksum_unique UNIQUE (checksum),
      INDEX media_assets_created_id_idx (created_at, id)
    ) ENGINE=InnoDB;

    CREATE TABLE media_usages (
      id VARCHAR(36) NOT NULL,
      media_id VARCHAR(36) NOT NULL,
      owner_type VARCHAR(40) NOT NULL,
      owner_id VARCHAR(36) NOT NULL,
      field VARCHAR(80) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT media_usages_id PRIMARY KEY (id),
      INDEX media_usages_media_idx (media_id),
      INDEX media_usages_owner_idx (owner_type, owner_id),
      CONSTRAINT media_usages_media_fk FOREIGN KEY (media_id)
        REFERENCES media_assets (id) ON DELETE CASCADE
    ) ENGINE=InnoDB;

    CREATE TABLE media_variants (
      id VARCHAR(36) NOT NULL,
      media_id VARCHAR(36) NOT NULL,
      kind VARCHAR(40) NOT NULL,
      format VARCHAR(16) NOT NULL,
      width INT NOT NULL,
      height INT NOT NULL,
      byte_size BIGINT NOT NULL,
      stored_filename VARCHAR(255) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT media_variants_id PRIMARY KEY (id),
      CONSTRAINT media_variant_unique UNIQUE (media_id, kind, format, width),
      CONSTRAINT media_variants_media_fk FOREIGN KEY (media_id)
        REFERENCES media_assets (id) ON DELETE CASCADE
    ) ENGINE=InnoDB;

    CREATE TABLE revisions (
      id VARCHAR(36) NOT NULL,
      entity_type VARCHAR(40) NOT NULL,
      entity_id VARCHAR(36) NOT NULL,
      locale VARCHAR(35),
      revision_number INT NOT NULL,
      snapshot JSON NOT NULL,
      created_by VARCHAR(36),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT revisions_id PRIMARY KEY (id),
      CONSTRAINT revision_entity_number_unique UNIQUE (entity_type, entity_id, revision_number)
    ) ENGINE=InnoDB;

    CREATE TABLE api_idempotency_keys (
      id VARCHAR(36) NOT NULL,
      api_key_id VARCHAR(36) NOT NULL,
      idempotency_key VARCHAR(120) NOT NULL,
      request_hash VARCHAR(64) NOT NULL,
      status_code INT NOT NULL,
      response JSON NOT NULL,
      expires_at DATETIME NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT api_idempotency_keys_id PRIMARY KEY (id),
      CONSTRAINT api_idempotency_key_unique UNIQUE (api_key_id, idempotency_key),
      INDEX api_idempotency_expiry_idx (expires_at)
    ) ENGINE=InnoDB;

    ${createTableSql(peopleFixtureTable('team_member_groups'))}

    ${createTableSql(peopleFixtureTable('team_members'))}

    ${createTableSql(peopleFixtureTable('team_member_publications'))}

    INSERT INTO site_locales
      (code, english_name, native_name, direction, og_locale, status, sort_order)
    VALUES
      ('en', 'English', 'English', 'ltr', 'en_US', 'active', 0),
      ('pl', 'Polish', 'Polski', 'ltr', 'pl_PL', 'active', 1),
      ('de', 'German', 'Deutsch', 'ltr', 'de_DE', 'active', 2);

    INSERT INTO site_configuration
      (id, primary_locale, translation_review_policy)
    VALUES ('site', 'en', 'advisory');

    INSERT INTO media_assets
      (id, checksum, original_filename, stored_filename, mime_type, byte_size, width, height)
    VALUES
      ('${imageAssetId}', 'checksum-${imageAssetId}', 'portrait.png', 'portrait.png', 'image/png', 2048, 800, 600),
      ('${secondImageAssetId}', 'checksum-${secondImageAssetId}', 'second-portrait.png', 'second-portrait.png', 'image/png', 4096, 640, 480),
      ('${pdfAssetId}', 'checksum-${pdfAssetId}', 'leaflet.pdf', 'leaflet.pdf', 'application/pdf', 4096, NULL, NULL);
  `);

  const artifact = (file: string) =>
    readFile(path.join(peopleMigrationRoot, file), 'utf8');
  await expectContract(
    await artifact('0001-team-locale-order-index.preflight.sql'),
    'People 0001 preflight'
  );
  await requirePool().query(await artifact('0001-team-locale-order-index.sql'));
  await expectContract(
    await artifact('0001-team-locale-order-index.postflight.sql'),
    'People 0001 postflight'
  );
}

async function cleanFreshSchema(): Promise<void> {
  await requirePool().query(`
    SET FOREIGN_KEY_CHECKS = 0;
    DROP TABLE IF EXISTS team_member_publications;
    DROP TABLE IF EXISTS team_members;
    DROP TABLE IF EXISTS team_member_groups;
    DROP TABLE IF EXISTS revisions;
    DROP TABLE IF EXISTS media_variants;
    DROP TABLE IF EXISTS media_usages;
    DROP TABLE IF EXISTS media_assets;
    DROP TABLE IF EXISTS api_idempotency_keys;
    DROP TABLE IF EXISTS audit_events;
    DROP TABLE IF EXISTS site_configuration;
    DROP TABLE IF EXISTS site_locales;
    SET FOREIGN_KEY_CHECKS = 1;
  `);
}

function memberInput(
  name: string,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    locale: 'en',
    name,
    summary: `Summary for ${name}`,
    biographyHtml: `<p>Biography for ${name}</p>`,
    portraitMediaId: imageAssetId,
    portraitAlt: `Portrait of ${name}`,
    ...overrides
  };
}

async function createMember(
  name: string,
  overrides: Record<string, unknown> = {}
) {
  const result = await engine.service.createTeamMember(
    memberInput(name, overrides),
    adminActor
  );
  if (!result.ok)
    throw new Error(
      `Expected member fixture "${name}", got ${result.status}: ${result.message}`
    );
  return result.data;
}

function sourceSnapshotOf(member: {
  name: string;
  summary: string;
  biographyHtml: string;
  alt: string;
}) {
  return {
    name: member.name,
    summary: member.summary,
    biographyHtml: member.biographyHtml,
    portraitAlt: member.alt
  };
}

async function createTranslation(sourceId: string, lockVersion: number) {
  const result = await engine.service.createTeamTranslation(
    sourceId,
    { locale: 'pl', sourceLockVersion: lockVersion },
    adminActor
  );
  if (!result.ok)
    throw new Error(
      `Expected translation fixture, got ${result.status}: ${result.message}`
    );
  return result.data;
}

function publishRegistry() {
  const publish = engine.peopleCmsModule.operations.find(
    (operation) => operation.id === 'people.publish'
  );
  if (!publish)
    throw new Error('The people.publish operation definition was not found.');
  const cms = engine.createCmsRegistry({
    engineVersion: engine.CMS_ENGINE_VERSION,
    modules: [
      {
        id: 'people',
        label: 'People',
        version: '1.0.0',
        engineVersion: `^${engine.CMS_ENGINE_VERSION}`,
        operations: [publish]
      }
    ]
  });
  return engine.createServerOperationRegistry(
    cms,
    engine.peopleOperationRegistrations
  );
}

/**
 * The exact object snapshot() in src/server/service.ts writes into publication
 * rows and revision rows. `member.alt` is the PersonRecord spelling of
 * `portraitAlt`.
 */
function publicationSnapshotOf(
  member: {
    id: string;
    locale: string;
    name: string;
    summary: string;
    biographyHtml: string;
    alt: string;
    appearanceOverride?: string;
    needsReview?: boolean;
    translationStatus?: string;
    sourceContentHash?: string;
    sourceSnapshot?: unknown;
  },
  portraitMediaId = imageAssetId,
  overrides: {
    name?: string;
    summary?: string;
    biographyHtml?: string;
    portraitAlt?: string;
  } = {}
) {
  return {
    id: member.id,
    locale: member.locale,
    name: overrides.name ?? member.name,
    summary: overrides.summary ?? member.summary,
    biographyHtml: overrides.biographyHtml ?? member.biographyHtml,
    portraitMediaId,
    portraitAlt: overrides.portraitAlt ?? member.alt,
    appearanceOverride: member.appearanceOverride ?? null,
    needsReview: member.needsReview ?? false,
    translationStatus: member.translationStatus ?? 'current',
    sourceContentHash: member.sourceContentHash ?? null,
    sourceSnapshot: member.sourceSnapshot ?? null
  };
}

async function publicationRow(memberId: string) {
  const [row] = await rows<{
    locale: string;
    snapshot: unknown;
    published_at: Date | string | null;
    published_by: string | null;
  }>(
    'SELECT locale, snapshot, published_at, published_by FROM team_member_publications WHERE member_id = ?',
    [memberId]
  );
  return row;
}

async function revisionRows(entityId: string) {
  return rows<{
    revision_number: number;
    locale: string | null;
    created_by: string | null;
    snapshot: unknown;
  }>(
    "SELECT revision_number, locale, created_by, snapshot FROM revisions WHERE entity_type = 'team_member' AND entity_id = ? ORDER BY revision_number",
    [entityId]
  );
}

async function auditRow(action: string, entityId: string) {
  const [row] = await rows<{
    actor_id: string | null;
    action: string;
    entity_type: string | null;
    entity_id: string | null;
    payload: unknown;
    ip_address: string | null;
  }>(
    'SELECT actor_id, action, entity_type, entity_id, payload, ip_address FROM audit_events WHERE action = ? AND entity_id = ? ORDER BY created_at DESC, id DESC LIMIT 1',
    [action, entityId]
  );
  return row;
}

async function usageRows(ownerId: string) {
  return rows<{ media_id: string; field: string }>(
    "SELECT media_id, field FROM media_usages WHERE owner_type = 'team_member' AND owner_id = ? ORDER BY field",
    [ownerId]
  );
}

async function publishMember(
  id: string,
  lockVersion: number,
  overrides: Record<string, unknown> = {}
) {
  const result = await engine.service.saveTeamMember(
    id,
    { lockVersion, ...overrides },
    'publish',
    adminActor
  );
  if (!result.ok)
    throw new Error(
      `Expected publish of ${id}, got ${result.status}: ${result.message}`
    );
  return result.data;
}

describe('People team service MariaDB behaviour', () => {
  beforeAll(async () => {
    pool = createPool({
      uri: testDatabaseUrl,
      multipleStatements: true,
      timezone: 'Z',
      connectionLimit: 10
    });
    await requirePool().query('SELECT 1');
    await installFreshSchema();
    engine = await loadEngine();
  });

  beforeEach(async () => {
    await requirePool().query('SET FOREIGN_KEY_CHECKS = 0');
    for (const table of truncatedTables) {
      await requirePool().query(`TRUNCATE TABLE ${table}`);
    }
    await requirePool().query('SET FOREIGN_KEY_CHECKS = 1');
    await requirePool().query(
      "UPDATE site_configuration SET primary_locale = 'en', translation_review_policy = 'advisory' WHERE id = 'site'"
    );
    engine.invalidateServerCache();
  });

  afterAll(async () => {
    if (pool) {
      try {
        if (ownsSchema && process.env.KEEP_PEOPLE_VERIFY_DB !== '1')
          await cleanFreshSchema();
      } finally {
        await pool.end();
        pool = undefined;
        ownsSchema = false;
      }
    }
    await engine?.pool.end().catch(() => undefined);
  });

  it('save on a published member returns draft status and keeps one publication row that the published list still serves', async () => {
    const member = await createMember('Published person');
    const published = await engine.service.saveTeamMember(
      member.id,
      { lockVersion: 1 },
      'publish',
      adminActor
    );
    expect(published).toMatchObject({
      ok: true,
      data: { status: 'published', lockVersion: 2 }
    });
    const saved = await engine.service.saveTeamMember(
      member.id,
      { lockVersion: 2, name: 'Draft edit name' },
      'save',
      adminActor
    );
    expect(saved).toMatchObject({
      ok: true,
      data: { status: 'draft', name: 'Draft edit name', lockVersion: 3 }
    });
    expect(
      await scalar<{ publications: number }>(
        'SELECT COUNT(*) publications FROM team_member_publications WHERE member_id = ?',
        [member.id]
      )
    ).toEqual({ publications: 1 });
    const listed = await engine.publicModule.publicPeopleQuery.list('en');
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      id: member.id,
      name: 'Published person'
    });
  });

  it('a stale lockVersion on save returns 409 with the current lock version', async () => {
    const member = await createMember('Stale lock person');
    await expect(
      engine.service.saveTeamMember(
        member.id,
        { lockVersion: 9, name: 'Stale edit' },
        'save',
        adminActor
      )
    ).resolves.toMatchObject({
      ok: false,
      status: 409,
      details: { currentLockVersion: 1 }
    });
  });

  it('publish as a non-admin returns 403 before any write', async () => {
    const member = await createMember('Editor publish person');
    await expect(
      engine.service.saveTeamMember(member.id, {}, 'publish', editorActor)
    ).resolves.toMatchObject({
      ok: false,
      status: 403,
      message: 'Publisher access is required to publish a team member.'
    });
    expect(
      await scalar<{ lock_version: number; status: string }>(
        'SELECT lock_version, status FROM team_members WHERE id = ?',
        [member.id]
      )
    ).toEqual({ lock_version: 1, status: 'draft' });
    expect(
      await scalar<{ audits: number }>(
        "SELECT COUNT(*) audits FROM audit_events WHERE action = 'team.update.publish'"
      )
    ).toEqual({ audits: 0 });
  });

  it('advisory review with translation warnings and no decision returns 422 with the review summary', async () => {
    const source = await createMember('Advisory source');
    const translation = await createTranslation(source.id, 1);
    const refused = await engine.service.saveTeamMember(
      translation.member.id,
      { lockVersion: 1 },
      'publish',
      adminActor
    );
    expect(refused).toMatchObject({
      ok: false,
      status: 422,
      details: {
        translationReview: {
          policy: 'advisory',
          status: 'needs_review',
          hasWarnings: true,
          requiresAcknowledgement: true,
          canPublish: false
        }
      }
    });
    expect(
      await scalar<{ publications: number }>(
        'SELECT COUNT(*) publications FROM team_member_publications WHERE member_id = ?',
        [translation.member.id]
      )
    ).toEqual({ publications: 0 });
  });

  it('advisory review with publish_anyway publishes the translation', async () => {
    const source = await createMember('Advisory acknowledgement source');
    const translation = await createTranslation(source.id, 1);
    await expect(
      engine.service.saveTeamMember(
        translation.member.id,
        { lockVersion: 1, reviewDecision: 'publish_anyway' },
        'publish',
        adminActor
      )
    ).resolves.toMatchObject({
      ok: true,
      data: { status: 'published', lockVersion: 2 }
    });
    expect(
      await scalar<{ publications: number }>(
        'SELECT COUNT(*) publications FROM team_member_publications WHERE member_id = ?',
        [translation.member.id]
      )
    ).toEqual({ publications: 1 });
  });

  it('required review with an outdated translation returns 422 even when acknowledged', async () => {
    await requirePool().query(
      "UPDATE site_configuration SET translation_review_policy = 'required' WHERE id = 'site'"
    );
    engine.invalidateServerCache();
    const source = await createMember('Required source');
    const translation = await createTranslation(source.id, 1);
    await engine.service.saveTeamMember(
      source.id,
      { lockVersion: 1, name: 'Required source renamed' },
      'save',
      adminActor
    );
    const stale = await scalar<{
      lock_version: number;
      translation_status: string;
    }>(
      'SELECT lock_version, translation_status FROM team_members WHERE id = ?',
      [translation.member.id]
    );
    expect(stale).toEqual({
      lock_version: 2,
      translation_status: 'outdated'
    });
    await expect(
      engine.service.saveTeamMember(
        translation.member.id,
        { lockVersion: 2, reviewDecision: 'publish_anyway' },
        'publish',
        adminActor
      )
    ).resolves.toMatchObject({
      ok: false,
      status: 422,
      details: {
        translationReview: {
          policy: 'required',
          status: 'outdated',
          canPublish: false,
          requiresAcknowledgement: false
        }
      }
    });
  });

  it('markTranslationReviewed makes the translation current with the current source hash and snapshot', async () => {
    const source = await createMember('Reviewed source');
    const translation = await createTranslation(source.id, 1);
    const reviewed = await engine.service.saveTeamMember(
      translation.member.id,
      { lockVersion: 1, markTranslationReviewed: true },
      'save',
      adminActor
    );
    const expectedHash = engine.translation.teamTranslationSourceHash(
      sourceSnapshotOf(source)
    );
    const expectedSnapshot = sourceSnapshotOf(source);
    expect(reviewed).toMatchObject({
      ok: true,
      data: {
        needsReview: false,
        translationStatus: 'current',
        sourceContentHash: expectedHash,
        sourceSnapshot: expectedSnapshot,
        lockVersion: 2
      }
    });
    const stored = await scalar<{
      needs_review: number;
      translation_status: string;
      source_content_hash: string;
      source_snapshot: unknown;
    }>(
      'SELECT needs_review, translation_status, source_content_hash, source_snapshot FROM team_members WHERE id = ?',
      [translation.member.id]
    );
    expect(stored).toMatchObject({
      needs_review: 0,
      translation_status: 'current',
      source_content_hash: expectedHash
    });
    expect(parseJson(stored.source_snapshot)).toEqual(expectedSnapshot);
  });

  it('a source name edit marks every dependent translation outdated and bumps its lockVersion', async () => {
    const source = await createMember('Outdating source');
    const polish = await createTranslation(source.id, 1);
    const german = await engine.service.createTeamTranslation(
      source.id,
      { locale: 'de', sourceLockVersion: 1 },
      adminActor
    );
    if (!german.ok) throw new Error('Expected the German translation fixture.');
    await engine.service.saveTeamMember(
      source.id,
      { lockVersion: 1, name: 'Outdating source renamed' },
      'save',
      adminActor
    );
    const dependents = await rows<{
      id: string;
      needs_review: number;
      translation_status: string;
      lock_version: number;
    }>(
      'SELECT id, needs_review, translation_status, lock_version FROM team_members WHERE source_member_id = ? ORDER BY id',
      [source.id]
    );
    expect(dependents).toEqual(
      [polish.member.id, german.data.member.id].sort().map((id) => ({
        id,
        needs_review: 1,
        translation_status: 'outdated',
        lock_version: 2
      }))
    );
    const audit = await scalar<{ payload: unknown }>(
      "SELECT payload FROM audit_events WHERE action = 'team.update.draft' AND entity_id = ? ORDER BY created_at DESC, id DESC LIMIT 1",
      [source.id]
    );
    expect(
      parseJson<{ outdatedTranslationIds: string[] }>(audit.payload)
        .outdatedTranslationIds
    ).toEqual([polish.member.id, german.data.member.id].sort());
  });

  it('a translation edit with an unchanged source hash but changed target text yields needs_review, not outdated', async () => {
    const source = await createMember('Target edit source');
    const translation = await createTranslation(source.id, 1);
    await engine.service.saveTeamMember(
      translation.member.id,
      { lockVersion: 1, markTranslationReviewed: true },
      'save',
      adminActor
    );
    const edited = await engine.service.saveTeamMember(
      translation.member.id,
      { lockVersion: 2, name: 'Przetłumaczone imię' },
      'save',
      adminActor
    );
    expect(edited).toMatchObject({
      ok: true,
      data: {
        needsReview: true,
        translationStatus: 'needs_review',
        sourceContentHash: engine.translation.teamTranslationSourceHash(
          sourceSnapshotOf(source)
        ),
        lockVersion: 3
      }
    });
  });

  it('first publish writes revision 1 and the second revision 2 while one publication row remains', async () => {
    const member = await createMember('Revision person');
    await engine.service.saveTeamMember(
      member.id,
      { lockVersion: 1 },
      'publish',
      adminActor
    );
    await engine.service.saveTeamMember(
      member.id,
      { lockVersion: 2, summary: 'Second publication summary' },
      'publish',
      adminActor
    );
    const revisions = await rows<{ revision_number: number }>(
      "SELECT revision_number FROM revisions WHERE entity_type = 'team_member' AND entity_id = ? ORDER BY revision_number",
      [member.id]
    );
    expect(revisions.map((row) => row.revision_number)).toEqual([1, 2]);
    expect(
      await scalar<{ publications: number }>(
        'SELECT COUNT(*) publications FROM team_member_publications WHERE member_id = ?',
        [member.id]
      )
    ).toEqual({ publications: 1 });
  });

  it('the publish audit payload contains translationReview and outdatedTranslationIds', async () => {
    const source = await createMember('Audit payload source');
    const translation = await createTranslation(source.id, 1);
    await engine.service.saveTeamMember(
      translation.member.id,
      { lockVersion: 1, reviewDecision: 'publish_anyway' },
      'publish',
      adminActor
    );
    const audit = await scalar<{ payload: unknown }>(
      "SELECT payload FROM audit_events WHERE action = 'team.update.publish' AND entity_id = ?",
      [translation.member.id]
    );
    const payload = parseJson<{
      translationReview: Record<string, unknown>;
      outdatedTranslationIds: string[];
    }>(audit.payload);
    expect(payload).toHaveProperty('outdatedTranslationIds');
    expect(payload.outdatedTranslationIds).toEqual([]);
    expect(payload.translationReview).toMatchObject({
      policy: 'advisory',
      status: 'needs_review',
      hasWarnings: true,
      canPublish: true,
      requiresAcknowledgement: false
    });
  });

  it('createTeamMember in a non-primary locale returns 400', async () => {
    await expect(
      engine.service.createTeamMember(
        memberInput('Polish draft', { locale: 'pl' }),
        adminActor
      )
    ).resolves.toMatchObject({ ok: false, status: 400 });
    expect(
      await scalar<{ members: number }>(
        'SELECT COUNT(*) members FROM team_members'
      )
    ).toEqual({ members: 0 });
  });

  it('createTeamMember assigns sortOrder max+1, lockVersion 1 and one portrait-draft media usage', async () => {
    const first = await createMember('First ordered person');
    const second = await createMember('Second ordered person');
    expect(first).toMatchObject({ order: 1, lockVersion: 1 });
    expect(second).toMatchObject({ order: 2, lockVersion: 1 });
    for (const member of [first, second]) {
      expect(
        await rows<{ media_id: string; field: string }>(
          "SELECT media_id, field FROM media_usages WHERE owner_type = 'team_member' AND owner_id = ?",
          [member.id]
        )
      ).toEqual([{ media_id: imageAssetId, field: 'portrait-draft' }]);
    }
  });

  it('createTeamMember rejects a non-image media id with 400', async () => {
    await expect(
      engine.service.createTeamMember(
        memberInput('Pdf portrait person', { portraitMediaId: pdfAssetId }),
        adminActor
      )
    ).resolves.toMatchObject({
      ok: false,
      status: 400,
      message: 'Choose an image from the media library.'
    });
    expect(
      await scalar<{ members: number }>(
        'SELECT COUNT(*) members FROM team_members'
      )
    ).toEqual({ members: 0 });
  });

  it('createTeamTranslation with a stale sourceLockVersion returns 409', async () => {
    const source = await createMember('Stale translation source');
    await expect(
      engine.service.createTeamTranslation(
        source.id,
        { locale: 'pl', sourceLockVersion: 9 },
        adminActor
      )
    ).resolves.toMatchObject({
      ok: false,
      status: 409,
      details: { currentLockVersion: 1 }
    });
    expect(
      await scalar<{ members: number }>(
        'SELECT COUNT(*) members FROM team_members'
      )
    ).toEqual({ members: 1 });
  });

  it('createTeamTranslation for a locale that already exists returns 409', async () => {
    const source = await createMember('Duplicate translation source');
    await createTranslation(source.id, 1);
    await expect(
      engine.service.createTeamTranslation(
        source.id,
        { locale: 'pl', sourceLockVersion: 1 },
        adminActor
      )
    ).resolves.toMatchObject({
      ok: false,
      status: 409,
      message: 'That team translation already exists.'
    });
    expect(
      await scalar<{ members: number }>(
        "SELECT COUNT(*) members FROM team_members WHERE locale = 'pl'"
      )
    ).toEqual({ members: 1 });
  });

  it('createTeamTranslation copies the fields and stores hash and snapshot with needs_review', async () => {
    const source = await createMember('Copied source person', {
      summary: 'Copied summary',
      biographyHtml: '<p>Copied biography</p>',
      portraitAlt: 'Copied portrait alternative text'
    });
    const created = await createTranslation(source.id, 1);
    const expectedHash = engine.translation.teamTranslationSourceHash(
      sourceSnapshotOf(source)
    );
    const expectedSnapshot = sourceSnapshotOf(source);
    expect(created.sourceLockVersion).toBe(1);
    expect(created.member).toMatchObject({
      locale: 'pl',
      name: 'Copied source person',
      summary: 'Copied summary',
      biographyHtml: '<p>Copied biography</p>',
      alt: 'Copied portrait alternative text',
      needsReview: true,
      translationStatus: 'needs_review',
      sourceContentHash: expectedHash,
      sourceSnapshot: expectedSnapshot,
      status: 'draft',
      lockVersion: 1,
      order: source.order,
      sourceMemberId: source.id,
      translationGroupId: source.translationGroupId
    });
    expect(created.member.id).toEqual(expect.any(String));
    expect(
      await rows<{ media_id: string; field: string }>(
        "SELECT media_id, field FROM media_usages WHERE owner_type = 'team_member' AND owner_id = ?",
        [created.member.id]
      )
    ).toEqual([{ media_id: imageAssetId, field: 'portrait-draft' }]);
    expect(
      await scalar<{ audits: number }>(
        "SELECT COUNT(*) audits FROM audit_events WHERE action = 'team.translation.create' AND entity_id = ?",
        [created.member.id]
      )
    ).toEqual({ audits: 1 });
  });

  it('createTeamTranslation on a source without a group assigns the group and returns sourceLockVersion + 1', async () => {
    const source = await createMember('Legacy ungrouped source');
    const groupId = `team:editor:${source.id}`;
    await requirePool().query(
      'UPDATE team_members SET translation_group_id = NULL, seed_key = NULL, lock_version = 5 WHERE id = ?',
      [source.id]
    );
    await requirePool().query('DELETE FROM team_member_groups WHERE id = ?', [
      groupId
    ]);
    const created = await createTranslation(source.id, 5);
    expect(created.sourceLockVersion).toBe(6);
    expect(
      await scalar<{
        translation_group_id: string | null;
        lock_version: number;
      }>(
        'SELECT translation_group_id, lock_version FROM team_members WHERE id = ?',
        [source.id]
      )
    ).toEqual({ translation_group_id: groupId, lock_version: 6 });
    expect(
      await scalar<{ source_member_id: string | null }>(
        'SELECT source_member_id FROM team_member_groups WHERE id = ?',
        [groupId]
      )
    ).toEqual({ source_member_id: source.id });
    expect(
      await scalar<{ translation_group_id: string }>(
        'SELECT translation_group_id FROM team_members WHERE id = ?',
        [created.member.id]
      )
    ).toEqual({ translation_group_id: groupId });
  });

  it('a duplicate-key race on translation create returns a 409 conflict and rolls back', async () => {
    const source = await createMember('Duplicate race source');
    await requirePool().query(`
      CREATE TRIGGER people_translation_duplicate_race
      BEFORE INSERT ON team_members
      FOR EACH ROW
      BEGIN
        IF NEW.source_member_id IS NOT NULL AND NEW.locale = 'pl' THEN
          SIGNAL SQLSTATE '23000' SET MYSQL_ERRNO = 1062,
            MESSAGE_TEXT = 'people duplicate translation fixture';
        END IF;
      END
    `);
    // Drizzle wraps the driver's ER_DUP_ENTRY in a DrizzleQueryError; the
    // service must still recognise it through the cause chain.
    let result: unknown;
    try {
      result = await engine.service.createTeamTranslation(
        source.id,
        { locale: 'pl', sourceLockVersion: 1 },
        adminActor
      );
    } finally {
      await requirePool().query(
        'DROP TRIGGER people_translation_duplicate_race'
      );
    }
    expect(result).toEqual({
      ok: false,
      status: 409,
      code: 'record.translation_exists',
      message: 'That team translation was created concurrently.'
    });
    expect(
      await scalar<{ members: number }>(
        "SELECT COUNT(*) members FROM team_members WHERE locale = 'pl'"
      )
    ).toEqual({ members: 0 });
    expect(
      await scalar<{ audits: number }>(
        "SELECT COUNT(*) audits FROM audit_events WHERE action = 'team.translation.create'"
      )
    ).toEqual({ audits: 0 });
  });

  it('reorder with a partial id list returns 409', async () => {
    const first = await createMember('Partial reorder person');
    await createMember('Partial reorder second person');
    await expect(
      engine.service.reorderTeamMembers(
        'en',
        [{ id: first.id, lockVersion: 1 }],
        adminActor
      )
    ).resolves.toMatchObject({
      ok: false,
      status: 409,
      message: 'The team list changed. Read it again before reordering.'
    });
    expect(
      await rows<{ lock_version: number }>(
        'SELECT lock_version FROM team_members ORDER BY id'
      )
    ).toEqual([{ lock_version: 1 }, { lock_version: 1 }]);
  });

  it('reorder with one stale lockVersion returns 409 naming that id', async () => {
    const first = await createMember('Stale reorder person');
    const second = await createMember('Stale reorder second person');
    await expect(
      engine.service.reorderTeamMembers(
        'en',
        [
          { id: first.id, lockVersion: 1 },
          { id: second.id, lockVersion: 9 }
        ],
        adminActor
      )
    ).resolves.toMatchObject({
      ok: false,
      status: 409,
      details: { id: second.id, currentLockVersion: 1 }
    });
  });

  it('reorder leaves rows already in place at their lockVersion', async () => {
    const first = await createMember('In-place reorder person');
    const second = await createMember('In-place reorder second person');
    const third = await createMember('In-place reorder third person');
    await engine.service.reorderTeamMembers(
      'en',
      [
        { id: first.id, lockVersion: 1 },
        { id: second.id, lockVersion: 1 },
        { id: third.id, lockVersion: 1 }
      ],
      adminActor
    );
    const reordered = await engine.service.reorderTeamMembers(
      'en',
      [
        { id: first.id, lockVersion: 2 },
        { id: third.id, lockVersion: 2 },
        { id: second.id, lockVersion: 2 }
      ],
      adminActor
    );
    expect(reordered).toEqual({
      ok: true,
      status: 200,
      data: [
        { id: first.id, order: 0, lockVersion: 2 },
        { id: third.id, order: 1, lockVersion: 3 },
        { id: second.id, order: 2, lockVersion: 3 }
      ]
    });
    expect(
      await rows<{ id: string; sort_order: number; lock_version: number }>(
        'SELECT id, sort_order, lock_version FROM team_members ORDER BY sort_order'
      )
    ).toEqual([
      { id: first.id, sort_order: 0, lock_version: 2 },
      { id: third.id, sort_order: 1, lock_version: 3 },
      { id: second.id, sort_order: 2, lock_version: 3 }
    ]);
  });

  it('delete returns 403 for a non-admin, 409 with dependents, and on success removes revisions, media usages and an empty group', async () => {
    const source = await createMember('Deleted source person');
    const translation = await createTranslation(source.id, 1);
    await engine.service.saveTeamMember(
      translation.member.id,
      { lockVersion: 1, reviewDecision: 'publish_anyway' },
      'publish',
      adminActor
    );
    await engine.service.saveTeamMember(
      source.id,
      { lockVersion: 1 },
      'publish',
      adminActor
    );

    await expect(
      engine.service.deleteTeamMember(translation.member.id, 2, editorActor)
    ).resolves.toMatchObject({ ok: false, status: 403 });

    await expect(
      engine.service.deleteTeamMember(source.id, 2, adminActor)
    ).resolves.toMatchObject({
      ok: false,
      status: 409,
      message:
        'Remove this person’s translated records before removing the primary source record.'
    });

    await expect(
      engine.service.deleteTeamMember(translation.member.id, 2, adminActor)
    ).resolves.toMatchObject({
      ok: true,
      data: { id: translation.member.id, name: 'Deleted source person' }
    });
    expect(
      await scalar<{
        members: number;
        revisions: number;
        usages: number;
        member_groups: number;
      }>(
        `SELECT
          (SELECT COUNT(*) FROM team_members WHERE id = ?) members,
          (SELECT COUNT(*) FROM revisions WHERE entity_id = ?) revisions,
          (SELECT COUNT(*) FROM media_usages WHERE owner_id = ?) usages,
          (SELECT COUNT(*) FROM team_member_groups WHERE id = ?) member_groups`,
        [
          translation.member.id,
          translation.member.id,
          translation.member.id,
          source.translationGroupId ?? ''
        ]
      )
    ).toEqual({ members: 0, revisions: 0, usages: 0, member_groups: 1 });

    await expect(
      engine.service.deleteTeamMember(source.id, 2, adminActor)
    ).resolves.toMatchObject({ ok: true, data: { id: source.id } });
    expect(
      await scalar<{
        members: number;
        revisions: number;
        usages: number;
        member_groups: number;
      }>(
        `SELECT
          (SELECT COUNT(*) FROM team_members WHERE id = ?) members,
          (SELECT COUNT(*) FROM revisions WHERE entity_id = ?) revisions,
          (SELECT COUNT(*) FROM media_usages WHERE owner_id = ?) usages,
          (SELECT COUNT(*) FROM team_member_groups WHERE id = ?) member_groups`,
        [source.id, source.id, source.id, source.translationGroupId ?? '']
      )
    ).toEqual({ members: 0, revisions: 0, usages: 0, member_groups: 0 });
  });

  it('the published list overlays the publication snapshot, strips editorial keys, and omits a never-published draft', async () => {
    const publishedMember = await createMember('Snapshot person');
    await engine.service.saveTeamMember(
      publishedMember.id,
      { lockVersion: 1 },
      'publish',
      adminActor
    );
    await engine.service.saveTeamMember(
      publishedMember.id,
      {
        lockVersion: 2,
        name: 'Unpublished edit name',
        summary: 'Unpublished edit summary'
      },
      'save',
      adminActor
    );
    const draftOnly = await createMember('Never published person');

    const listed = await engine.publicModule.publicPeopleQuery.list('en');
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      id: publishedMember.id,
      locale: 'en',
      name: 'Snapshot person',
      summary: 'Summary for Snapshot person',
      order: 1
    });
    expect(listed.some((person) => person.id === draftOnly.id)).toBe(false);
    for (const key of [
      'sourceMemberId',
      'creditPending',
      'needsReview',
      'translationStatus',
      'sourceContentHash',
      'sourceSnapshot',
      'portraitMediaId',
      'lockVersion',
      'status'
    ]) {
      expect(listed[0]).not.toHaveProperty(key);
    }
  });

  it('includeDrafts returns the raw row including lockVersion and status', async () => {
    const member = await createMember('Draft view person');
    await engine.service.saveTeamMember(
      member.id,
      { lockVersion: 1 },
      'publish',
      adminActor
    );
    await engine.service.saveTeamMember(
      member.id,
      { lockVersion: 2, name: 'Draft view edit' },
      'save',
      adminActor
    );
    const listed = await engine.service.listTeamMembers('en');
    if (!listed.ok) throw new Error('Expected the draft listing.');
    expect(listed.data).toHaveLength(1);
    expect(listed.data[0]).toMatchObject({
      id: member.id,
      name: 'Draft view edit',
      status: 'draft',
      lockVersion: 3,
      needsReview: false,
      translationStatus: 'current'
    });
  });

  it('getTeamMember returns the draft row, not the publication snapshot', async () => {
    const member = await createMember('Read draft person');
    await engine.service.saveTeamMember(
      member.id,
      { lockVersion: 1 },
      'publish',
      adminActor
    );
    await engine.service.saveTeamMember(
      member.id,
      { lockVersion: 2, name: 'Read draft edit' },
      'save',
      adminActor
    );
    await expect(
      engine.service.getTeamMember(member.id)
    ).resolves.toMatchObject({
      ok: true,
      data: {
        id: member.id,
        name: 'Read draft edit',
        status: 'draft',
        lockVersion: 3
      }
    });
  });

  it('listTeamMembers rejects an unknown locale and reports an unconfigured database', async () => {
    await expect(engine.service.listTeamMembers('zz')).resolves.toMatchObject({
      ok: false,
      status: 400,
      message: 'Unknown configured locale.'
    });

    const configuredUrl = process.env.DATABASE_URL;
    vi.resetModules();
    delete process.env.DATABASE_URL;
    try {
      const unconfigured =
        await import('@carlinacms/module-people/server/service');
      await expect(unconfigured.listTeamMembers()).resolves.toEqual({
        ok: false,
        status: 503,
        code: 'database_not_configured',
        message: 'The database is not configured.'
      });
    } finally {
      process.env.DATABASE_URL = configuredUrl;
      vi.resetModules();
    }
  });

  it('localeReadiness counts published groups only and lists missing group ids', async () => {
    const runtime = engine.createPeopleApplicationRuntime();
    const translated = await createMember('Readiness translated person');
    const untranslated = await createMember('Readiness missing person');
    await createMember('Readiness draft person');
    await engine.service.saveTeamMember(
      translated.id,
      { lockVersion: 1 },
      'publish',
      adminActor
    );
    await engine.service.saveTeamMember(
      untranslated.id,
      { lockVersion: 1 },
      'publish',
      adminActor
    );
    const translation = await createTranslation(translated.id, 2);
    await engine.service.saveTeamMember(
      translation.member.id,
      { lockVersion: 1, reviewDecision: 'publish_anyway' },
      'publish',
      adminActor
    );
    await createTranslation(untranslated.id, 2);

    const localeReadiness = runtime.localeReadiness;
    if (!localeReadiness)
      throw new Error('People locale readiness is missing.');
    await expect(localeReadiness.call(runtime, 'pl', 'en')).resolves.toEqual({
      moduleId: 'people',
      coverageKey: 'teamMembers',
      coverage: {
        available: 1,
        expected: 2,
        missingTranslationGroupIds: [untranslated.translationGroupId]
      },
      warnings: ['1 team translation is not published yet.']
    });
  });

  it('mediaUsages maps rows to people.media.usage entries', async () => {
    const runtime = engine.createPeopleApplicationRuntime();
    const first = await createMember('Media usage person');
    const second = await createMember('Second media usage person');
    const mediaUsages = runtime.mediaUsages;
    if (!mediaUsages) throw new Error('People media usages are missing.');
    const usages = await mediaUsages.call(runtime, imageAssetId);
    expect(
      [...usages].sort((left, right) =>
        String(left.ownerId).localeCompare(String(right.ownerId))
      )
    ).toEqual(
      [first.id, second.id].sort().map((ownerId) => ({
        moduleId: 'people',
        providerId: 'people.media.usage',
        ownerType: 'team_member',
        ownerId,
        field: 'portrait'
      }))
    );
    await expect(mediaUsages.call(runtime, 'unused-media')).resolves.toEqual(
      []
    );
  });

  it('invoking the people publish operation through the registry without lockVersion returns 400 missing_lock_version', async () => {
    const registry = publishRegistry();
    await expect(
      registry.invoke(
        'people.publish',
        { id: 'missing-lock-version', input: {} },
        engine.operationContextFromEditor(
          { user: { id: 'staff-people-admin' }, isAdmin: true },
          '198.51.100.210'
        )
      )
    ).rejects.toMatchObject({
      status: 400,
      code: 'missing_lock_version'
    });
  });

  it('the same idempotency key with a different body returns 409 and the identical body replays', async () => {
    const registry = publishRegistry();
    const member = await createMember('Idempotent publish person');
    const target = `http://localhost/api/v1/team/${member.id}/publish`;
    const idempotencyKey = 'people-publish-idempotency-key';
    const request = (rawBody: string) =>
      new Request(target, {
        method: 'POST',
        headers: { 'idempotency-key': idempotencyKey },
        body: rawBody
      });
    const perform = async (rawBody: string) => {
      const result = await registry.invoke(
        'people.publish',
        JSON.parse(rawBody) as Record<string, unknown>,
        engine.operationContextFromCredential(
          publisherCredential,
          'rest',
          idempotencyKey
        )
      );
      return Response.json(result, {
        status: (result as { ok: boolean }).ok ? 200 : 422
      });
    };
    const firstBody = JSON.stringify({
      id: member.id,
      input: { lockVersion: 1 }
    });
    const first = await engine.idempotentJson(
      request(firstBody),
      publisherCredential,
      firstBody,
      () => perform(firstBody)
    );
    expect(first.status).toBe(200);
    const firstPayload = await first.json();
    expect(firstPayload).toMatchObject({
      ok: true,
      data: { status: 'published', lockVersion: 2 }
    });
    // The REST credential becomes the audit actor and payload apiKeyId.
    const restAudit = await auditRow('team.update.publish', member.id);
    expect({
      actor_id: restAudit.actor_id,
      ip_address: restAudit.ip_address
    }).toEqual({
      actor_id: publisherCredential.userId,
      ip_address: publisherCredential.ipAddress
    });
    expect(parseJson(restAudit.payload)).toEqual({
      locale: 'en',
      lockVersion: 2,
      outdatedTranslationIds: [],
      surface: 'rest',
      apiKeyId: publisherCredential.id
    });

    const replay = await engine.idempotentJson(
      request(firstBody),
      publisherCredential,
      firstBody,
      () => perform(firstBody)
    );
    expect(replay.headers.get('Idempotency-Replayed')).toBe('true');
    expect(await replay.json()).toEqual(firstPayload);

    const conflictingBody = JSON.stringify({
      id: member.id,
      input: { lockVersion: 2 }
    });
    const conflict = await engine.idempotentJson(
      request(conflictingBody),
      publisherCredential,
      conflictingBody,
      () => perform(conflictingBody)
    );
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({
      error: { code: 'idempotency_conflict' }
    });
    expect(
      await scalar<{ revisions: number; lock_version: number }>(
        `SELECT
          (SELECT COUNT(*) FROM revisions WHERE entity_id = ?) revisions,
          (SELECT lock_version FROM team_members WHERE id = ?) lock_version`,
        [member.id, member.id]
      )
    ).toEqual({ revisions: 1, lock_version: 2 });
  });

  it('delete removes the publication row through the cascade and the published list no longer returns the person', async () => {
    const member = await createMember('Cascade delete person');
    await publishMember(member.id, 1);
    expect(
      await scalar<{ publications: number }>(
        'SELECT COUNT(*) publications FROM team_member_publications WHERE member_id = ?',
        [member.id]
      )
    ).toEqual({ publications: 1 });
    expect(
      (await engine.publicModule.publicPeopleQuery.list('en')).map(
        (person) => person.id
      )
    ).toEqual([member.id]);

    // The service does not delete the publication row itself: only the
    // ON DELETE CASCADE foreign key removes it.
    await expect(
      engine.service.deleteTeamMember(member.id, 2, adminActor)
    ).resolves.toMatchObject({ ok: true, data: { id: member.id } });

    expect(
      await scalar<{ publications: number }>(
        'SELECT COUNT(*) publications FROM team_member_publications WHERE member_id = ?',
        [member.id]
      )
    ).toEqual({ publications: 0 });
    expect(await engine.publicModule.publicPeopleQuery.list('en')).toEqual([]);
  });

  it('publish writes a publication row with the full source snapshot, locale, publisher and timestamp', async () => {
    const member = await createMember('Publication snapshot source');
    await publishMember(member.id, 1);

    const row = await publicationRow(member.id);
    expect(row.locale).toBe('en');
    expect(row.published_by).toBe(adminActor.userId);
    expect(row.published_at).toBeInstanceOf(Date);
    const snapshot = parseJson<Record<string, unknown>>(row.snapshot);
    expect(snapshot).toEqual(publicationSnapshotOf(member));
    expect(Object.keys(snapshot).sort()).toEqual([
      'appearanceOverride',
      'biographyHtml',
      'id',
      'locale',
      'name',
      'needsReview',
      'portraitAlt',
      'portraitMediaId',
      'sourceContentHash',
      'sourceSnapshot',
      'summary',
      'translationStatus'
    ]);
    // The snapshot carries no display order, status or lock version.
    expect(snapshot).not.toHaveProperty('order');
    expect(snapshot).not.toHaveProperty('sortOrder');
    expect(snapshot).not.toHaveProperty('status');
    expect(snapshot).not.toHaveProperty('lockVersion');
  });

  it('publish keeps a legacy appearance override in the publication snapshot', async () => {
    const member = await createMember('Appearance override person', {
      appearanceOverride: 'muted'
    });
    await publishMember(member.id, 1);
    const snapshot = parseJson<{ appearanceOverride: unknown }>(
      (await publicationRow(member.id)).snapshot
    );
    expect(snapshot.appearanceOverride).toBe('muted');
    expect(snapshot).toEqual(publicationSnapshotOf(member));
  });

  it('publish writes a translation publication row with its reviewed source hash and snapshot', async () => {
    const source = await createMember('Publication translation source');
    const translation = await createTranslation(source.id, 1);
    await publishMember(translation.member.id, 1, {
      reviewDecision: 'publish_anyway'
    });

    const row = await publicationRow(translation.member.id);
    expect(row).toMatchObject({
      locale: 'pl',
      published_by: adminActor.userId
    });
    expect(row.published_at).toBeInstanceOf(Date);
    const snapshot = parseJson<{
      needsReview: unknown;
      translationStatus: unknown;
      sourceContentHash: unknown;
      sourceSnapshot: unknown;
    }>(row.snapshot);
    expect(snapshot).toEqual(publicationSnapshotOf(translation.member));
    expect(snapshot).toMatchObject({
      needsReview: true,
      translationStatus: 'needs_review',
      sourceContentHash: engine.translation.teamTranslationSourceHash(
        sourceSnapshotOf(source)
      ),
      sourceSnapshot: sourceSnapshotOf(source)
    });
  });

  it('publish writes revisions 1 and 2 with snapshot, locale and author, and a draft save writes no revision', async () => {
    const member = await createMember('Revision contents person');
    await expect(
      engine.service.saveTeamMember(
        member.id,
        { lockVersion: 1 },
        'save',
        adminActor
      )
    ).resolves.toMatchObject({ ok: true, data: { lockVersion: 2 } });
    expect(await revisionRows(member.id)).toEqual([]);

    await publishMember(member.id, 2);
    await publishMember(member.id, 3, { summary: 'Second revision summary' });

    const revisions = (await revisionRows(member.id)).map((row) => ({
      ...row,
      snapshot: parseJson(row.snapshot)
    }));
    expect(revisions).toEqual([
      {
        revision_number: 1,
        locale: 'en',
        created_by: adminActor.userId,
        snapshot: publicationSnapshotOf(member)
      },
      {
        revision_number: 2,
        locale: 'en',
        created_by: adminActor.userId,
        snapshot: publicationSnapshotOf(member, imageAssetId, {
          summary: 'Second revision summary'
        })
      }
    ]);

    await engine.service.saveTeamMember(
      member.id,
      { lockVersion: 4, name: 'Draft after publish' },
      'save',
      adminActor
    );
    expect(
      (await revisionRows(member.id)).map((row) => row.revision_number)
    ).toEqual([1, 2]);
  });

  it('a published row without a publication row gets one backfilled on the next save', async () => {
    const member = await createMember('Legacy publication person');
    await requirePool().query(
      "UPDATE team_members SET status = 'published' WHERE id = ?",
      [member.id]
    );
    // Seed a revision so only the missing-publication branch runs.
    await requirePool().query(
      `INSERT INTO revisions (id, entity_type, entity_id, locale, revision_number, snapshot, created_by)
       VALUES ('legacy-publication-revision', 'team_member', ?, 'en', 1, '{}', 'seed-actor')`,
      [member.id]
    );

    await expect(
      engine.service.saveTeamMember(
        member.id,
        { lockVersion: 1 },
        'save',
        adminActor
      )
    ).resolves.toMatchObject({
      ok: true,
      data: { status: 'draft', lockVersion: 2 }
    });

    const row = await publicationRow(member.id);
    expect(row).toMatchObject({
      locale: 'en',
      published_by: adminActor.userId
    });
    expect(row.published_at).toBeInstanceOf(Date);
    expect(parseJson(row.snapshot)).toEqual(publicationSnapshotOf(member));
    expect(await usageRows(member.id)).toEqual([
      { media_id: imageAssetId, field: 'portrait-draft' },
      { media_id: imageAssetId, field: 'portrait-published' }
    ]);
    // The seeded revision stays the only one: a draft save never adds one.
    const revisions = await revisionRows(member.id);
    expect(revisions.map((revision) => revision.revision_number)).toEqual([1]);
    expect(revisions[0].created_by).toBe('seed-actor');
  });

  it('a published row without a revision gets revision 1 backfilled on the next save', async () => {
    const member = await createMember('Legacy revision person');
    await requirePool().query(
      "UPDATE team_members SET status = 'published' WHERE id = ?",
      [member.id]
    );
    await requirePool().query(
      `INSERT INTO team_member_publications (id, member_id, locale, snapshot, published_by)
       VALUES ('legacy-publication-row', ?, 'en', '{"name":"Legacy publication snapshot"}', 'legacy-publisher')`,
      [member.id]
    );

    await expect(
      engine.service.saveTeamMember(
        member.id,
        { lockVersion: 1, summary: 'Legacy save summary' },
        'save',
        adminActor
      )
    ).resolves.toMatchObject({ ok: true });

    const revisions = (await revisionRows(member.id)).map((row) => ({
      ...row,
      snapshot: parseJson(row.snapshot)
    }));
    expect(revisions).toEqual([
      {
        revision_number: 1,
        locale: 'en',
        created_by: adminActor.userId,
        snapshot: publicationSnapshotOf(member)
      }
    ]);
    // The existing publication row is left untouched by a draft save.
    const publication = await publicationRow(member.id);
    expect(parseJson(publication.snapshot)).toEqual({
      name: 'Legacy publication snapshot'
    });
    expect(publication.published_by).toBe('legacy-publisher');
  });

  it('publish writes both portrait usages and a save replaces only the portrait-draft usage', async () => {
    const member = await createMember('Portrait usage person');
    await publishMember(member.id, 1);
    expect(await usageRows(member.id)).toEqual([
      { media_id: imageAssetId, field: 'portrait-draft' },
      { media_id: imageAssetId, field: 'portrait-published' }
    ]);

    await expect(
      engine.service.saveTeamMember(
        member.id,
        { lockVersion: 2, portraitMediaId: secondImageAssetId },
        'save',
        adminActor
      )
    ).resolves.toMatchObject({
      ok: true,
      data: { portraitMediaId: secondImageAssetId, lockVersion: 3 }
    });

    expect(await usageRows(member.id)).toEqual([
      { media_id: secondImageAssetId, field: 'portrait-draft' },
      { media_id: imageAssetId, field: 'portrait-published' }
    ]);
  });

  it('a non-image portrait on save returns 400 and writes nothing', async () => {
    const member = await createMember('Invalid portrait person');
    await publishMember(member.id, 1);
    const before = await scalar<{
      lock_version: number;
      portrait_media_id: string;
      name: string;
    }>(
      'SELECT lock_version, portrait_media_id, name FROM team_members WHERE id = ?',
      [member.id]
    );

    await expect(
      engine.service.saveTeamMember(
        member.id,
        {
          lockVersion: 2,
          portraitMediaId: pdfAssetId,
          name: 'Rejected rename'
        },
        'save',
        adminActor
      )
    ).resolves.toMatchObject({
      ok: false,
      status: 400,
      message: 'Choose an image from the media library.'
    });

    expect(
      await scalar<{
        lock_version: number;
        portrait_media_id: string;
        name: string;
      }>(
        'SELECT lock_version, portrait_media_id, name FROM team_members WHERE id = ?',
        [member.id]
      )
    ).toEqual(before);
    expect(await usageRows(member.id)).toEqual([
      { media_id: imageAssetId, field: 'portrait-draft' },
      { media_id: imageAssetId, field: 'portrait-published' }
    ]);
    expect(
      (await revisionRows(member.id)).map((row) => row.revision_number)
    ).toEqual([1]);
    expect(
      await scalar<{ publications: number }>(
        'SELECT COUNT(*) publications FROM team_member_publications WHERE member_id = ?',
        [member.id]
      )
    ).toEqual({ publications: 1 });
    expect(
      await scalar<{ audits: number }>(
        "SELECT COUNT(*) audits FROM audit_events WHERE action = 'team.update.draft'"
      )
    ).toEqual({ audits: 0 });
  });

  it('draft save and publish audit rows pin the payload, actor and IP address', async () => {
    const member = await createMember('Audit payload person');
    await engine.service.saveTeamMember(
      member.id,
      { lockVersion: 1, name: 'Audit renamed' },
      'save',
      adminActor
    );

    const draft = await auditRow('team.update.draft', member.id);
    expect({
      actor_id: draft.actor_id,
      action: draft.action,
      entity_type: draft.entity_type,
      entity_id: draft.entity_id,
      ip_address: draft.ip_address
    }).toEqual({
      actor_id: adminActor.userId,
      action: 'team.update.draft',
      entity_type: 'team_member',
      entity_id: member.id,
      ip_address: adminActor.ipAddress
    });
    // An admin actor has no API key, and a source save has no translation
    // review, so neither key reaches the JSON payload.
    expect(parseJson(draft.payload)).toEqual({
      locale: 'en',
      lockVersion: 2,
      outdatedTranslationIds: [],
      surface: 'admin'
    });

    await publishMember(member.id, 2);
    const publish = await auditRow('team.update.publish', member.id);
    expect({
      actor_id: publish.actor_id,
      action: publish.action,
      entity_type: publish.entity_type,
      entity_id: publish.entity_id,
      ip_address: publish.ip_address
    }).toEqual({
      actor_id: adminActor.userId,
      action: 'team.update.publish',
      entity_type: 'team_member',
      entity_id: member.id,
      ip_address: adminActor.ipAddress
    });
    expect(parseJson(publish.payload)).toEqual({
      locale: 'en',
      lockVersion: 3,
      outdatedTranslationIds: [],
      surface: 'admin'
    });
  });

  it('a translation publish audit row pins the full translation review object', async () => {
    const source = await createMember('Audit review source');
    const translation = await createTranslation(source.id, 1);
    await publishMember(translation.member.id, 1, {
      reviewDecision: 'publish_anyway'
    });
    const audit = await auditRow('team.update.publish', translation.member.id);
    expect(parseJson(audit.payload)).toEqual({
      locale: 'pl',
      lockVersion: 2,
      translationReview: {
        policy: 'advisory',
        status: 'needs_review',
        hasWarnings: true,
        requiresAcknowledgement: false,
        canPublish: true,
        guidance: 'Review suggestions were acknowledged for this publication.'
      },
      outdatedTranslationIds: [],
      surface: 'admin'
    });
  });

  it('create, reorder and delete audit rows pin the payload, actor and IP address', async () => {
    const member = await createMember('Audit trail person');

    const created = await auditRow('team.create.draft', member.id);
    expect({
      actor_id: created.actor_id,
      action: created.action,
      entity_type: created.entity_type,
      entity_id: created.entity_id,
      ip_address: created.ip_address
    }).toEqual({
      actor_id: adminActor.userId,
      action: 'team.create.draft',
      entity_type: 'team_member',
      entity_id: member.id,
      ip_address: adminActor.ipAddress
    });
    expect(parseJson(created.payload)).toEqual({
      locale: 'en',
      surface: 'admin'
    });

    await expect(
      engine.service.reorderTeamMembers(
        'en',
        [{ id: member.id, lockVersion: 1 }],
        adminActor
      )
    ).resolves.toMatchObject({ ok: true });
    const [reordered] = await rows<{
      actor_id: string | null;
      entity_type: string | null;
      entity_id: string | null;
      payload: unknown;
      ip_address: string | null;
    }>(
      "SELECT actor_id, entity_type, entity_id, payload, ip_address FROM audit_events WHERE action = 'team.reorder'"
    );
    expect(reordered).toMatchObject({
      actor_id: adminActor.userId,
      entity_type: 'team_member',
      entity_id: null,
      ip_address: adminActor.ipAddress
    });
    expect(parseJson(reordered.payload)).toEqual({
      locale: 'en',
      orderedIds: [member.id],
      surface: 'admin'
    });

    await expect(
      engine.service.deleteTeamMember(member.id, 2, adminActor)
    ).resolves.toMatchObject({ ok: true });
    const deleted = await auditRow('team.delete', member.id);
    expect({
      actor_id: deleted.actor_id,
      action: deleted.action,
      entity_type: deleted.entity_type,
      entity_id: deleted.entity_id,
      ip_address: deleted.ip_address
    }).toEqual({
      actor_id: adminActor.userId,
      action: 'team.delete',
      entity_type: 'team_member',
      entity_id: member.id,
      ip_address: adminActor.ipAddress
    });
    expect(parseJson(deleted.payload)).toEqual({
      locale: 'en',
      name: 'Audit trail person',
      surface: 'admin'
    });
  });

  it('a stale lockVersion on save and on publish leaves the row, revisions and publications unchanged', async () => {
    const member = await createMember('Stale write person');
    await publishMember(member.id, 1);
    const state = () =>
      scalar<{
        lock_version: number;
        revisions: number;
        publications: number;
        draft_audits: number;
        publish_audits: number;
      }>(
        `SELECT
          (SELECT lock_version FROM team_members WHERE id = ?) lock_version,
          (SELECT COUNT(*) FROM revisions WHERE entity_id = ?) revisions,
          (SELECT COUNT(*) FROM team_member_publications WHERE member_id = ?) publications,
          (SELECT COUNT(*) FROM audit_events WHERE action = 'team.update.draft') draft_audits,
          (SELECT COUNT(*) FROM audit_events WHERE action = 'team.update.publish') publish_audits`,
        [member.id, member.id, member.id]
      );
    const before = {
      lock_version: 2,
      revisions: 1,
      publications: 1,
      draft_audits: 0,
      publish_audits: 1
    };
    expect(await state()).toEqual(before);

    await expect(
      engine.service.saveTeamMember(
        member.id,
        { lockVersion: 1, name: 'Stale save' },
        'save',
        adminActor
      )
    ).resolves.toMatchObject({
      ok: false,
      status: 409,
      details: { currentLockVersion: 2 }
    });
    await expect(
      engine.service.saveTeamMember(
        member.id,
        { lockVersion: 1, name: 'Stale publish' },
        'publish',
        adminActor
      )
    ).resolves.toMatchObject({
      ok: false,
      status: 409,
      details: { currentLockVersion: 2 }
    });
    expect(await state()).toEqual(before);
  });

  it('the published list order follows the live sort order after a reorder, not the snapshot', async () => {
    const first = await createMember('Ordering first person');
    const second = await createMember('Ordering second person');
    await publishMember(first.id, 1);
    await publishMember(second.id, 1);
    expect(
      (await engine.publicModule.publicPeopleQuery.list('en')).map(
        (person) => person.id
      )
    ).toEqual([first.id, second.id]);

    await expect(
      engine.service.reorderTeamMembers(
        'en',
        [
          { id: second.id, lockVersion: 2 },
          { id: first.id, lockVersion: 2 }
        ],
        adminActor
      )
    ).resolves.toMatchObject({ ok: true });

    const listed = await engine.publicModule.publicPeopleQuery.list('en');
    expect(listed.map((person) => person.id)).toEqual([second.id, first.id]);
    expect(listed.map((person) => person.name)).toEqual([
      'Ordering second person',
      'Ordering first person'
    ]);
    // The snapshot has no order field: the public list orders the live rows.
    expect(
      parseJson((await publicationRow(second.id)).snapshot)
    ).not.toHaveProperty('order');
    expect(
      await scalar<{ sort_orders: string }>(
        "SELECT GROUP_CONCAT(sort_order ORDER BY sort_order) sort_orders FROM team_members WHERE locale = 'en'"
      )
    ).toEqual({ sort_orders: '0,1' });
  });

  it('save, get and delete of an unknown id return 404 without writing an audit row', async () => {
    await expect(
      engine.service.saveTeamMember(
        'missing-team-member',
        { lockVersion: 1 },
        'save',
        adminActor
      )
    ).resolves.toEqual({
      ok: false,
      status: 404,
      message: 'Team member not found.',
      code: 'record.not_found'
    });
    await expect(
      engine.service.getTeamMember('missing-team-member')
    ).resolves.toEqual({
      ok: false,
      status: 404,
      message: 'Team member not found.',
      code: 'record.not_found'
    });
    await expect(
      engine.service.deleteTeamMember('missing-team-member', 1, adminActor)
    ).resolves.toEqual({
      ok: false,
      status: 404,
      message: 'Team member not found.',
      code: 'record.not_found'
    });
    expect(
      await scalar<{ audits: number }>(
        'SELECT COUNT(*) audits FROM audit_events'
      )
    ).toEqual({ audits: 0 });
  });

  it('save stores the sanitised biography HTML', async () => {
    const member = await createMember('Sanitised biography person');
    const biography =
      '<h2 id="valid-id" onclick="x()">Heading</h2><p class="content-highlight" style="color:red" data-block-id="b1">Body<script>alert(1)</script><a href="https://example.com" target="_blank">link</a><a href="javascript:alert(1)">bad</a></p><img src="https://evil.example/x.png" alt="remote"><img src="/media/local.png" alt="local"><iframe src="https://evil"></iframe><style>p{}</style><!-- comment --><ul><li>One</li></ul>';
    // Script, iframe, style and comment nodes go with their content; remote
    // images and javascript: hrefs are dropped; https links gain rel.
    const sanitised =
      '<h2 id="valid-id">Heading</h2><p class="content-highlight" data-block-id="b1">Body<a href="https://example.com" rel="noopener noreferrer">link</a><a>bad</a></p><img src="/media/local.png" alt="local" /><ul><li>One</li></ul>';

    await expect(
      engine.service.saveTeamMember(
        member.id,
        { lockVersion: 1, biographyHtml: biography },
        'save',
        adminActor
      )
    ).resolves.toMatchObject({ ok: true, data: { biographyHtml: sanitised } });
    expect(
      await scalar<{ biography_html: string }>(
        'SELECT biography_html FROM team_members WHERE id = ?',
        [member.id]
      )
    ).toEqual({ biography_html: sanitised });
  });

  it('an explicit needsReview false marks the translation reviewed and publishes without acknowledgement', async () => {
    const source = await createMember('Explicit review source');
    const translation = await createTranslation(source.id, 1);
    const expectedHash = engine.translation.teamTranslationSourceHash(
      sourceSnapshotOf(source)
    );

    await expect(
      engine.service.saveTeamMember(
        translation.member.id,
        { lockVersion: 1, needsReview: false },
        'save',
        adminActor
      )
    ).resolves.toMatchObject({
      ok: true,
      data: {
        needsReview: false,
        translationStatus: 'current',
        sourceContentHash: expectedHash,
        sourceSnapshot: sourceSnapshotOf(source),
        lockVersion: 2
      }
    });

    await expect(
      engine.service.saveTeamMember(
        translation.member.id,
        { lockVersion: 2 },
        'publish',
        adminActor
      )
    ).resolves.toMatchObject({
      ok: true,
      data: { status: 'published', lockVersion: 3 }
    });
    expect(
      await scalar<{ publications: number }>(
        'SELECT COUNT(*) publications FROM team_member_publications WHERE member_id = ?',
        [translation.member.id]
      )
    ).toEqual({ publications: 1 });
  });

  it('a reorder and a portrait change on the source do not mark dependent translations outdated', async () => {
    const source = await createMember('Non-linguistic source');
    const translation = await createTranslation(source.id, 1);
    const dependentState = () =>
      scalar<{
        needs_review: number;
        translation_status: string;
        lock_version: number;
      }>(
        'SELECT needs_review, translation_status, lock_version FROM team_members WHERE id = ?',
        [translation.member.id]
      );
    const before = {
      needs_review: 1,
      translation_status: 'needs_review',
      lock_version: 1
    };
    expect(await dependentState()).toEqual(before);

    await expect(
      engine.service.reorderTeamMembers(
        'en',
        [{ id: source.id, lockVersion: 1 }],
        adminActor
      )
    ).resolves.toMatchObject({ ok: true, data: [{ id: source.id, order: 0 }] });
    expect(await dependentState()).toEqual(before);

    await expect(
      engine.service.saveTeamMember(
        source.id,
        { lockVersion: 2, portraitMediaId: secondImageAssetId },
        'save',
        adminActor
      )
    ).resolves.toMatchObject({ ok: true, data: { lockVersion: 3 } });
    expect(await dependentState()).toEqual(before);
    expect(
      parseJson<{ outdatedTranslationIds: string[] }>(
        (await auditRow('team.update.draft', source.id)).payload
      ).outdatedTranslationIds
    ).toEqual([]);
  });

  // P1.5 fix round: these pin behaviour of the pre-store code that the first
  // port lost.

  function peopleRegistry(ids: readonly string[]) {
    const cms = engine.createCmsRegistry({
      engineVersion: engine.CMS_ENGINE_VERSION,
      modules: [
        {
          id: 'people',
          label: 'People',
          version: '1.0.0',
          engineVersion: `^${engine.CMS_ENGINE_VERSION}`,
          operations: engine.peopleCmsModule.operations.filter((operation) =>
            ids.includes(operation.id)
          )
        }
      ]
    });
    return engine.createServerOperationRegistry(
      cms,
      engine.peopleOperationRegistrations
    );
  }

  const editorContext = () =>
    engine.operationContextFromEditor(
      { user: { id: 'staff-people-admin' }, isAdmin: true },
      '198.51.100.210'
    );

  async function creditedPortraitAsset() {
    const id = 'people-presented-portrait';
    await requirePool().query('DELETE FROM media_assets WHERE id = ?', [id]);
    await requirePool().query(
      `INSERT INTO media_assets
        (id, checksum, original_filename, stored_filename, mime_type, byte_size, width, height, credit, credit_pending)
       VALUES (?, 'checksum-presented', 'presented.png', 'presented.png', 'image/png', 1024, 720, 480, 'Studio credit', 1)`,
      [id]
    );
    return id;
  }

  it('operation results carry the portrait dimensions and credit the pre-store code returned', async () => {
    const portraitMediaId = await creditedPortraitAsset();
    const member = await createMember('Presented portrait person', {
      portraitMediaId
    });
    const registry = peopleRegistry([
      'people.read',
      'people.list',
      'people.update'
    ]);
    const expected = {
      imageWidth: 720,
      imageHeight: 480,
      credit: 'Studio credit',
      creditPending: true
    };

    await expect(
      registry.invoke('people.read', { id: member.id }, editorContext())
    ).resolves.toMatchObject({
      ok: true,
      data: { id: member.id, ...expected }
    });

    await expect(
      registry.invoke('people.list', { locale: 'en' }, editorContext())
    ).resolves.toMatchObject({
      ok: true,
      data: [{ id: member.id, ...expected }]
    });

    await expect(
      registry.invoke(
        'people.update',
        {
          id: member.id,
          input: { lockVersion: 1, summary: 'Presented summary' }
        },
        editorContext()
      )
    ).resolves.toMatchObject({
      ok: true,
      data: { id: member.id, ...expected }
    });
  });

  it('keeps a raw appearance override through save, lists, a translation copy and the publication snapshot', async () => {
    const source = await createMember('Raw appearance source');
    await requirePool().query(
      "UPDATE team_members SET appearance_override = 'legacy-x' WHERE id = ?",
      [source.id]
    );
    const storedOverride = () =>
      scalar<{ appearance_override: string | null }>(
        'SELECT appearance_override FROM team_members WHERE id = ?',
        [source.id]
      );

    // A save that omits the field keeps the stored value untouched.
    await expect(
      engine.service.saveTeamMember(
        source.id,
        { lockVersion: 1, summary: 'Raw appearance summary' },
        'save',
        adminActor
      )
    ).resolves.toMatchObject({ ok: true, data: { lockVersion: 2 } });
    expect(await storedOverride()).toEqual({ appearance_override: 'legacy-x' });

    // The draft list returns it exactly as stored, and the by-id read keeps
    // the editor's normalised view.
    const drafts = await engine.service.listTeamMembers('en');
    if (!drafts.ok) throw new Error('Expected the draft listing.');
    expect(drafts.data[0]?.appearanceOverride).toBe('legacy-x');
    await expect(
      engine.service.getTeamMember(source.id)
    ).resolves.toMatchObject({
      ok: true,
      data: { appearanceOverride: undefined }
    });

    // A translation copies the raw value into its own column.
    const translation = await createTranslation(source.id, 2);
    expect(
      await scalar<{ appearance_override: string | null }>(
        'SELECT appearance_override FROM team_members WHERE id = ?',
        [translation.member.id]
      )
    ).toEqual({ appearance_override: 'legacy-x' });

    // Publication stores the raw value and the public list serves it.
    await expect(
      engine.service.saveTeamMember(
        source.id,
        { lockVersion: 2 },
        'publish',
        adminActor
      )
    ).resolves.toMatchObject({ ok: true, data: { lockVersion: 3 } });
    expect(
      parseJson<{ appearanceOverride: unknown }>(
        (await publicationRow(source.id)).snapshot
      )
    ).toMatchObject({ appearanceOverride: 'legacy-x' });
    const published = await engine.publicModule.publicPeopleQuery.list('en');
    expect(published[0]?.appearanceOverride).toBe('legacy-x');
  });

  it('falls back to site-owned records only when no database is configured', async () => {
    const fallbackPerson = {
      id: 'fallback-person',
      locale: 'en' as const,
      name: 'Fallback person',
      summary: 'Fallback summary',
      biographyHtml: '<p>Fallback biography</p>',
      image: '/media/fallback',
      imageWidth: 150,
      imageHeight: 150,
      alt: 'Fallback portrait',
      order: 0
    };
    const query = engine.publicModule.createPublicPeopleQuery({
      fallback: () => [fallbackPerson]
    });
    await expect(query.list('xx')).resolves.toEqual([]);
    await expect(query.list('en', { includeDrafts: true })).resolves.toEqual(
      []
    );

    // The same query serves the site fallback when no database is configured.
    const configuredUrl = process.env.DATABASE_URL;
    vi.resetModules();
    delete process.env.DATABASE_URL;
    try {
      const unconfigured =
        await import('@carlinacms/module-people/server/public');
      const fallbackQuery = unconfigured.createPublicPeopleQuery({
        fallback: () => [fallbackPerson]
      });
      await expect(fallbackQuery.list('en')).resolves.toEqual([fallbackPerson]);
    } finally {
      process.env.DATABASE_URL = configuredUrl;
      vi.resetModules();
    }
  });
});
