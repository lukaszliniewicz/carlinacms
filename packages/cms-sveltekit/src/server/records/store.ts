/**
 * The localized record store.
 *
 * A module owns its draft record table, its publication table and an optional
 * translation group table. This module owns everything else those records
 * share with page content: lock versions, publication snapshots, revisions,
 * translation state, media usage rows, audit rows, ordering, removal and the
 * result envelope that operation adapters return.
 *
 * Tables arrive as Drizzle tables with a column map, so the store reads and
 * writes rows as untyped objects at this boundary and converts them with the
 * definition's `fromRow`.
 */
import { randomUUID } from 'node:crypto';
import {
  and,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  max,
  ne
} from 'drizzle-orm';
import type {
  MySqlColumn,
  MySqlInsertValue,
  MySqlTable,
  MySqlUpdateSetSource
} from 'drizzle-orm/mysql-core';
import { db } from '../db';
import {
  afterAmbientCommit,
  ambientTransaction
} from '../db/ambient-transaction';
import { isDuplicateKeyError } from '../db/errors';
import { fromJsonColumn } from '../db/json';
import { affectedRowCount } from '../db/results';
import {
  auditEvents,
  mediaAssets,
  mediaUsages,
  revisions
} from '../db/schema/core';
import { siteConfiguration } from '../db/schema/configuration';
import { findMissingReferences } from '../references';
import {
  getSiteConfiguration,
  getSiteLocale,
  getSiteLocales,
  normalizeTranslationReviewPolicy
} from '../locale';
import {
  decideTranslationReview,
  translationHash
} from '../content/translation-metadata';
import {
  defaultLocalizedRecordMessages,
  type LocalizedRecordStoreMessages
} from './messages';
import type {
  LocalizedRecordActor,
  LocalizedRecordFailure,
  LocalizedRecordListOptions,
  LocalizedRecordLocaleReadiness,
  LocalizedRecordMediaAsset,
  LocalizedRecordPresentContext,
  LocalizedRecordResult,
  LocalizedRecordReview,
  LocalizedRecordReorderResult,
  LocalizedRecordRow,
  LocalizedRecordStore,
  LocalizedRecordStoreDefinition,
  LocalizedRecordTransaction
} from './types';

type Row = Record<string, unknown>;
type Database = NonNullable<typeof db>;
type Recording = Database | LocalizedRecordTransaction;

/** Rolls a creation back when its slug is taken. */
class SlugTaken extends Error {}
/** Rolls a creation back when its locale holds its most records. */
class LocaleFull extends Error {}

/**
 * Where a write runs: inside the API idempotency envelope's transaction when
 * there is one, as a savepoint, so the record and the stored replay commit
 * or roll back together; otherwise on the pool. Only called after `db` was
 * checked, so it is defined.
 */
const writer = (): Database =>
  (ambientTransaction() as Database | undefined) ?? (db as Database);

/** Canonical JSON with sorted object keys, for the default snapshot hash. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Row)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * The default translation snapshot hash: the engine's `translationHash` over a
 * canonical (sorted-key) JSON encoding, so key order never changes a stored
 * source hash.
 */
export function localizedRecordSnapshotHash(snapshot: unknown): string {
  return translationHash(canonicalJson(snapshot));
}

/** The drizzle property name of one column, used for column-keyed patches. */
function columnKey(
  table: MySqlTable,
  column: MySqlColumn,
  label: string
): string {
  for (const [key, candidate] of Object.entries(getTableColumns(table))) {
    if (candidate === column) return key;
  }
  throw new Error(
    `The localized record column "${label}" is not in its table.`
  );
}

const failure = (
  status: LocalizedRecordFailure['status'],
  message: string,
  details?: Record<string, unknown>
): LocalizedRecordFailure => ({ ok: false, status, message, details });

/** A 503 for a store with no database, coded as every service codes it. */
const databaseMissing = (
  messages: LocalizedRecordStoreMessages
): LocalizedRecordFailure => ({
  ok: false,
  status: 503,
  message: messages.databaseNotConfigured,
  code: 'database_not_configured'
});

/**
 * The code of each conflict the store reports. A record, its source or its
 * list that changed since it was read clears on reading again; the others
 * are refusals that repeat.
 */
const conflictCodes = {
  saveConflict: 'record.changed_elsewhere',
  removeConflict: 'record.changed_elsewhere',
  unpublishConflict: 'record.changed_elsewhere',
  reorderLockConflict: 'record.changed_elsewhere',
  sourceConflict: 'record.source_changed',
  sourceLockConflict: 'record.source_changed',
  groupSaveConflict: 'record.group_changed',
  reorderListChanged: 'record.list_changed',
  reorderConflict: 'record.list_changed',
  slugTaken: 'record.slug_taken',
  translationExists: 'record.translation_exists',
  translationCreateConflict: 'record.translation_exists',
  removeDependants: 'record.has_translations',
  unpublishNotPublished: 'record.not_published',
  localeFull: 'record.list_full'
} as const satisfies Partial<
  Record<keyof LocalizedRecordStoreMessages, string>
>;

/** The code of each refusal the store reports outside conflicts. */
const refusalCodes = {
  notFound: 'record.not_found',
  unknownLocale: 'record.unknown_locale',
  createPrimaryLocaleOnly: 'record.primary_locale_only',
  targetLocale: 'record.target_locale',
  sourceNotFound: 'record.source_not_found',
  translationFromPrimary: 'record.translate_from_primary',
  publishRequiresAdmin: 'record.publish_requires_publisher',
  removeRequiresAdmin: 'record.remove_requires_admin',
  missingLockVersion: 'record.lock_version_missing',
  reorderPayload: 'record.reorder_invalid'
} as const satisfies Partial<
  Record<keyof LocalizedRecordStoreMessages, string>
>;

/** A refusal from the store, with its message and code. */
const refusal = (
  status: LocalizedRecordFailure['status'],
  key: keyof typeof refusalCodes,
  messages: LocalizedRecordStoreMessages
): LocalizedRecordFailure => ({
  ok: false,
  status,
  message: messages[key],
  code: refusalCodes[key]
});

/** A 409 from the store, with its message and code. */
const conflict = (
  key: keyof typeof conflictCodes,
  messages: LocalizedRecordStoreMessages,
  details?: Record<string, unknown>
): LocalizedRecordFailure => ({
  ok: false,
  status: 409,
  message: messages[key],
  code: conflictCodes[key],
  ...(details ? { details } : {})
});

export function createLocalizedRecordStore<
  TRecord,
  TRecordTable extends MySqlTable = MySqlTable,
  TPublicationTable extends MySqlTable = MySqlTable,
  TGroupTable extends MySqlTable = MySqlTable,
  TSnapshot = unknown
>(
  definition: LocalizedRecordStoreDefinition<
    TRecord,
    TRecordTable,
    TPublicationTable,
    TGroupTable,
    TSnapshot
  >
): LocalizedRecordStore<TRecord> {
  const { columns, publicationColumns, groupColumns } = definition;
  const messages: LocalizedRecordStoreMessages = {
    ...defaultLocalizedRecordMessages,
    ...definition.messages
  };
  const records = definition.tables.records;
  const publications = definition.tables.publications;
  const groups = definition.tables.groups;
  const hash =
    definition.translation.hash ??
    ((snapshot: TSnapshot) => localizedRecordSnapshotHash(snapshot));
  const label = definition.label;
  const idColumn = columns.id as MySqlColumn;
  const localeColumn = columns.locale as MySqlColumn;
  const lockVersionColumn = columns.lockVersion as MySqlColumn;
  const sourceIdColumn = columns.sourceId as MySqlColumn;
  const translationGroupIdColumn = columns.translationGroupId as MySqlColumn;
  const sortOrderColumn = columns.sortOrder as MySqlColumn | undefined;
  const scope = definition.scope;
  const scopeColumn = scope?.column as MySqlColumn | undefined;
  const publicationScopeColumn = scope?.publicationColumn as
    MySqlColumn | undefined;
  // `and()` drops an undefined condition, so an unscoped store is unchanged.
  const inScope =
    scope && scopeColumn ? eq(scopeColumn, scope.value) : undefined;
  const inPublicationScope =
    scope && publicationScopeColumn
      ? eq(publicationScopeColumn, scope.value)
      : undefined;
  const slugColumn = definition.slug?.column as MySqlColumn | undefined;
  const publicationSlugColumn = definition.slug?.publicationColumn as
    MySqlColumn | undefined;

  const keys = {
    id: columnKey(records, idColumn, 'id'),
    locale: columnKey(records, localeColumn, 'locale'),
    status: columnKey(records, columns.status, 'status'),
    lockVersion: columnKey(records, lockVersionColumn, 'lockVersion'),
    createdAt: columns.createdAt
      ? columnKey(records, columns.createdAt as MySqlColumn, 'createdAt')
      : undefined,
    updatedAt: columnKey(records, columns.updatedAt, 'updatedAt'),
    translationGroupId: columnKey(
      records,
      translationGroupIdColumn,
      'translationGroupId'
    ),
    sourceId: columnKey(records, sourceIdColumn, 'sourceId'),
    needsReview: columnKey(records, columns.needsReview, 'needsReview'),
    translationStatus: columnKey(
      records,
      columns.translationStatus,
      'translationStatus'
    ),
    sourceContentHash: columnKey(
      records,
      columns.sourceContentHash,
      'sourceContentHash'
    ),
    sourceSnapshot: columnKey(
      records,
      columns.sourceSnapshot,
      'sourceSnapshot'
    ),
    sortOrder: sortOrderColumn
      ? columnKey(records, sortOrderColumn, 'sortOrder')
      : undefined,
    scope: scopeColumn ? columnKey(records, scopeColumn, 'scope') : undefined,
    slug: slugColumn ? columnKey(records, slugColumn, 'slug') : undefined,
    createdBy: columns.createdBy
      ? columnKey(records, columns.createdBy as MySqlColumn, 'createdBy')
      : undefined,
    seedKey: columns.seedKey
      ? columnKey(records, columns.seedKey as MySqlColumn, 'seedKey')
      : undefined,
    seedOwned: columns.seedOwned
      ? columnKey(records, columns.seedOwned as MySqlColumn, 'seedOwned')
      : undefined,
    editedSinceSeed: columns.editedSinceSeed
      ? columnKey(
          records,
          columns.editedSinceSeed as MySqlColumn,
          'editedSinceSeed'
        )
      : undefined
  };
  const publicationKeys = {
    id: columnKey(publications, publicationColumns.id, 'id'),
    recordId: columnKey(publications, publicationColumns.recordId, 'recordId'),
    locale: columnKey(publications, publicationColumns.locale, 'locale'),
    snapshot: columnKey(publications, publicationColumns.snapshot, 'snapshot'),
    publishedAt: columnKey(
      publications,
      publicationColumns.publishedAt,
      'publishedAt'
    ),
    publishedBy: columnKey(
      publications,
      publicationColumns.publishedBy,
      'publishedBy'
    ),
    scope: publicationScopeColumn
      ? columnKey(publications, publicationScopeColumn, 'scope')
      : undefined
  };
  const scopeValues = (key: string | undefined): Row =>
    key && scope ? { [key]: scope.value } : {};
  /** The store's own publication columns plus the definition's projection. */
  const publicationValues = (current: TRecord, row: Row): Row => ({
    ...(definition.publicationProjection?.(
      current,
      row as unknown as LocalizedRecordRow<TRecordTable>
    ) ?? {}),
    ...scopeValues(publicationKeys.scope)
  });
  const publicationRecordIdColumn = publicationColumns.recordId as MySqlColumn;
  const publicationLocaleColumn = publicationColumns.locale as MySqlColumn;
  const groupKeys =
    groups && groupColumns
      ? {
          id: columnKey(groups, groupColumns.id, 'id'),
          sourceRecordId: columnKey(
            groups,
            groupColumns.sourceRecordId,
            'sourceRecordId'
          )
        }
      : undefined;
  const groupIdColumn = groupColumns?.id as MySqlColumn | undefined;

  const record = (row: Row) =>
    definition.fromRow(row as unknown as LocalizedRecordRow<TRecordTable>);
  const sourceSnapshot = (current: TRecord) =>
    definition.translation.snapshot(current);
  const sourceHash = (current: TRecord) => hash(sourceSnapshot(current));
  const publicationSnapshot = (current: TRecord, row: Row) =>
    definition.publicationSnapshot(
      current,
      row as unknown as LocalizedRecordRow<TRecordTable>
    ) as Row;

  async function present(
    items: readonly TRecord[],
    operation: LocalizedRecordPresentContext['operation']
  ): Promise<TRecord[]> {
    if (!definition.present) return [...items];
    return [...(await definition.present(items, { operation }))];
  }

  async function presentOne(
    item: TRecord,
    operation: LocalizedRecordPresentContext['operation']
  ): Promise<TRecord> {
    const [presented] = await present([item], operation);
    return presented ?? item;
  }

  function review(
    policy: ReturnType<typeof normalizeTranslationReviewPolicy>,
    status: string,
    needsReview: boolean,
    acknowledged: boolean
  ): LocalizedRecordReview {
    const hasWarnings = needsReview || status !== 'current';
    return {
      policy,
      status,
      hasWarnings,
      ...decideTranslationReview(policy, hasWarnings, acknowledged),
      guidance: definition.translation.guidance(
        policy,
        hasWarnings,
        acknowledged
      )
    };
  }

  async function loadMediaAsset(
    run: Recording,
    mediaId: string
  ): Promise<LocalizedRecordMediaAsset | undefined> {
    const [asset] = await run
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.id, mediaId))
      .limit(1);
    return asset;
  }

  async function insertMediaUsages(
    run: Pick<LocalizedRecordTransaction, 'insert'>,
    ownerId: string,
    current: TRecord,
    phase: 'draft' | 'published'
  ) {
    for (const reference of definition.media?.references(current, phase) ??
      []) {
      await run.insert(mediaUsages).values({
        id: randomUUID(),
        mediaId: reference.mediaId,
        ownerType: definition.entityType,
        ownerId,
        field: reference.field
      });
    }
  }

  async function replaceMediaUsages(
    run: Pick<LocalizedRecordTransaction, 'delete' | 'insert'>,
    ownerId: string,
    current: TRecord,
    phase: 'draft' | 'published'
  ) {
    for (const field of definition.media?.fields[phase] ?? []) {
      await run
        .delete(mediaUsages)
        .where(
          and(
            eq(mediaUsages.ownerType, definition.entityType),
            eq(mediaUsages.ownerId, ownerId),
            eq(mediaUsages.field, field)
          )
        );
    }
    await insertMediaUsages(run, ownerId, current, phase);
  }

  async function insertAudit(
    run: Pick<LocalizedRecordTransaction, 'insert'>,
    actor: LocalizedRecordActor,
    action: string,
    entityId: string | undefined,
    payload: Row
  ) {
    await run.insert(auditEvents).values({
      id: randomUUID(),
      actorId: actor.userId,
      action,
      entityType: definition.entityType,
      entityId,
      payload,
      ipAddress: actor.ipAddress
    });
  }

  const auditPayload = (actor: LocalizedRecordActor, payload: Row): Row => ({
    ...(scope ? { [scope.auditKey]: scope.value } : {}),
    ...payload,
    surface: actor.surface,
    apiKeyId: actor.apiKeyId,
    ...(actor.operatorAttested ? { operatorAttested: true } : {})
  });

  /**
   * Whether another record in the scope and locale holds this slug, as a
   * draft or as a publication.
   */
  /**
   * Whether a locale already holds its most records. The count is a locking
   * read, so two writers cannot both take the last place.
   */
  async function localeFull(run: Recording, locale: string) {
    const limit = definition.creation.maxPerLocale;
    if (limit === undefined) return false;
    const [{ total }] = await run
      .select({ total: count() })
      .from(records)
      .where(and(eq(localeColumn, locale), inScope))
      .for('update');
    return Number(total) >= limit;
  }

  async function slugTaken(
    run: Recording,
    locale: string,
    slug: unknown,
    recordId: string | undefined
  ): Promise<boolean> {
    if (!slugColumn || !publicationSlugColumn) return false;
    if (typeof slug !== 'string' || !slug) return false;
    const [draft] = (await run
      .select({ id: idColumn })
      .from(records)
      .where(
        and(
          eq(localeColumn, locale),
          eq(slugColumn, slug),
          inScope,
          recordId === undefined ? undefined : ne(idColumn, recordId)
        )
      )
      .limit(1)) as unknown as Row[];
    if (draft) return true;
    const [published] = (await run
      .select({ id: publicationColumns.id })
      .from(publications)
      .where(
        and(
          eq(publicationLocaleColumn, locale),
          eq(publicationSlugColumn, slug),
          inPublicationScope,
          recordId === undefined
            ? undefined
            : ne(publicationRecordIdColumn, recordId)
        )
      )
      .limit(1)) as unknown as Row[];
    return Boolean(published);
  }

  const slugFailure = (slug: unknown) =>
    conflict('slugTaken', messages, { field: 'slug', slug });

  /**
   * Writes the record's publication row. Without a slug the only unique key
   * besides the id is the record id, so an upsert is exact. With a slug the
   * publication table carries a second unique key, and an upsert colliding on
   * it would rewrite another record's publication; the row is then updated by
   * its record id or inserted, so a slug collision raises a duplicate key.
   */
  async function writePublication(
    run: Recording,
    recordId: string,
    insert: Row,
    update: Row
  ): Promise<void> {
    if (!publicationSlugColumn) {
      await run
        .insert(publications)
        .values(insert as unknown as MySqlInsertValue<TPublicationTable>)
        .onDuplicateKeyUpdate({
          set: update as unknown as MySqlUpdateSetSource<TPublicationTable>
        });
      return;
    }
    const [own] = (await run
      .select({ id: publicationColumns.id })
      .from(publications)
      .where(eq(publicationRecordIdColumn, recordId))
      .limit(1)
      .for('update')) as unknown as Row[];
    if (own) {
      await run
        .update(publications)
        .set(update as unknown as MySqlUpdateSetSource<TPublicationTable>)
        .where(eq(publicationRecordIdColumn, recordId));
      return;
    }
    await run
      .insert(publications)
      .values(insert as unknown as MySqlInsertValue<TPublicationTable>);
  }

  const ordered = sortOrderColumn ? asc(sortOrderColumn) : asc(idColumn);

  const readLocale = async (
    database: Database,
    locale: string,
    options: LocalizedRecordListOptions
  ): Promise<TRecord[]> => {
    const includeDrafts = options.includeDrafts === true;
    const rows = (await database
      .select()
      .from(records)
      .where(and(eq(localeColumn, locale), inScope))
      .orderBy(ordered)) as unknown as Row[];
    const published = new Map<string, Row>();
    if (rows.length && !includeDrafts) {
      const snapshots = (await database
        .select()
        .from(publications)
        .where(
          and(eq(publicationLocaleColumn, locale), inPublicationScope)
        )) as unknown as Row[];
      for (const item of snapshots) {
        published.set(
          String(item[publicationKeys.recordId]),
          fromJsonColumn<Row>(item[publicationKeys.snapshot])
        );
      }
    }
    const visible = rows.flatMap((row) => {
      if (includeDrafts) return [row];
      const snapshot = published.get(String(row[keys.id]));
      if (!snapshot) return row[keys.status] === 'published' ? [row] : [];
      const merged: Row = {
        ...row,
        ...snapshot,
        [keys.status]: 'published'
      };
      if (!definition.overlayPublished) return [merged];
      return [
        definition.overlayPublished(
          merged as unknown as LocalizedRecordRow<TRecordTable>,
          snapshot
        ) as unknown as Row
      ];
    });
    return present(
      visible.map((row) => record(row)),
      'list'
    );
  };

  const listRecords = async (
    locale: string | undefined,
    options: LocalizedRecordListOptions
  ): Promise<LocalizedRecordResult<TRecord[]>> => {
    if (!db) return databaseMissing(messages);
    const database = db;
    if (locale === undefined) {
      const locales = await getSiteLocales({ includeDrafts: true });
      const groups = await Promise.all(
        locales.map((item) => readLocale(database, item.code, options))
      );
      return { ok: true, status: 200, data: groups.flat() };
    }
    if (!(await getSiteLocale(locale, { includeDrafts: true })))
      return refusal(400, 'unknownLocale', messages);
    return {
      ok: true,
      status: 200,
      data: await readLocale(database, locale, options)
    };
  };

  const base: Omit<LocalizedRecordStore<TRecord>, 'reorder'> = {
    async create(input: Record<string, unknown>, actor: LocalizedRecordActor) {
      if (!db) return databaseMissing(messages);
      const database = writer();
      const configuration = await getSiteConfiguration();
      const locale = String(input.locale ?? configuration.primaryLocale);
      const configured = await getSiteLocale(locale, { includeDrafts: true });
      if (
        !configured ||
        (definition.creation.primaryLocaleOnly &&
          locale !== configuration.primaryLocale)
      ) {
        return refusal(
          400,
          definition.creation.primaryLocaleOnly
            ? 'createPrimaryLocaleOnly'
            : 'unknownLocale',
          messages
        );
      }
      const validation = await definition.input.create(input, {
        mediaAsset: (mediaId) => loadMediaAsset(database, mediaId),
        findMissingReferences: (values) =>
          findMissingReferences(database, values),
        intent: 'create',
        actor
      });
      if (!validation.ok) return validation;
      const patch = validation.patch;
      let sortOrder: number | undefined;
      if (sortOrderColumn) {
        const [{ highest }] = await database
          .select({ highest: max(sortOrderColumn) })
          .from(records)
          .where(and(eq(localeColumn, locale), inScope));
        sortOrder = Number(highest ?? 0) + 1;
      }
      const id = randomUUID();
      const identity = definition.creation.identity(id);
      const now = new Date();
      const row: Row = {
        ...patch,
        [keys.id]: id,
        ...scopeValues(keys.scope),
        ...(keys.createdBy ? { [keys.createdBy]: actor.userId } : {}),
        ...(keys.seedKey ? { [keys.seedKey]: identity.seedKey } : {}),
        [keys.translationGroupId]: identity.translationGroupId,
        [keys.sourceId]: null,
        [keys.locale]: locale,
        [keys.needsReview]: input.needsReview === true,
        [keys.translationStatus]: 'current',
        [keys.sourceContentHash]: null,
        [keys.sourceSnapshot]: null,
        [keys.status]: 'draft',
        ...(keys.sortOrder ? { [keys.sortOrder]: sortOrder ?? 0 } : {}),
        [keys.lockVersion]: 1,
        ...(keys.seedOwned ? { [keys.seedOwned]: false } : {}),
        ...(keys.editedSinceSeed ? { [keys.editedSinceSeed]: true } : {}),
        ...(keys.createdAt ? { [keys.createdAt]: now } : {}),
        [keys.updatedAt]: now
      };
      const created = record(row);
      try {
        await database.transaction(async (tx) => {
          // Checked with the write, so a slug another record took meanwhile,
          // as a draft or a publication, refuses this one.
          if (
            keys.slug &&
            (await slugTaken(tx, locale, patch[keys.slug], undefined))
          )
            throw new SlugTaken();
          if (await localeFull(tx, locale)) throw new LocaleFull();
          if (groups && groupKeys) {
            await tx.insert(groups).values({
              [groupKeys.id]: identity.translationGroupId,
              [groupKeys.sourceRecordId]: id
            } as unknown as MySqlInsertValue<TGroupTable>);
          }
          await tx
            .insert(records)
            .values(row as unknown as MySqlInsertValue<TRecordTable>);
          await insertMediaUsages(tx, id, created, 'draft');
          await insertAudit(
            tx,
            actor,
            definition.audit.create,
            id,
            auditPayload(actor, { locale })
          );
        });
      } catch (cause) {
        if (cause instanceof LocaleFull)
          return conflict('localeFull', messages);
        if (
          keys.slug &&
          (cause instanceof SlugTaken || isDuplicateKeyError(cause))
        )
          return slugFailure(patch[keys.slug]);
        throw cause;
      }
      afterAmbientCommit(() => definition.invalidate(locale));
      return {
        ok: true,
        status: 201,
        data: await presentOne(created, 'create')
      };
    },

    async createTranslation(
      sourceId: string,
      input: { locale: string; sourceLockVersion: number },
      actor: LocalizedRecordActor
    ) {
      if (!db) return databaseMissing(messages);
      const database = writer();
      const [targetDefinition, configuration] = await Promise.all([
        getSiteLocale(input.locale, { includeDrafts: true }),
        getSiteConfiguration()
      ]);
      if (!targetDefinition || input.locale === configuration.primaryLocale)
        return refusal(400, 'targetLocale', messages);
      let outcome: LocalizedRecordResult<{
        record: TRecord;
        sourceLockVersion: number;
      }>;
      try {
        outcome = await database.transaction(async (tx) => {
          const [found] = (await tx
            .select()
            .from(records)
            .where(and(eq(idColumn, sourceId), inScope))
            .limit(1)
            .for('update')) as unknown as Row[];
          if (!found) return refusal(404, 'sourceNotFound', messages);
          if (found[keys.lockVersion] !== input.sourceLockVersion)
            return conflict('sourceLockConflict', messages, {
              currentLockVersion: found[keys.lockVersion]
            });
          if (
            found[keys.locale] !== configuration.primaryLocale ||
            found[keys.sourceId]
          )
            return refusal(400, 'translationFromPrimary', messages);
          const source = record(found);
          const sourceRow =
            found as unknown as LocalizedRecordRow<TRecordTable>;
          const groupId = definition.translation.newGroupId(source, sourceRow);
          const [existing] = (await tx
            .select({ id: idColumn })
            .from(records)
            .where(
              and(
                eq(translationGroupIdColumn, groupId),
                eq(localeColumn, input.locale),
                inScope
              )
            )
            .limit(1)) as unknown as Row[];
          if (existing) return conflict('translationExists', messages);
          if (await localeFull(tx, input.locale))
            return conflict('localeFull', messages);
          if (groups && groupKeys && groupIdColumn) {
            const [group] = (await tx
              .select({ id: groupIdColumn })
              .from(groups)
              .where(eq(groupIdColumn, groupId))
              .limit(1)) as unknown as Row[];
            if (!group)
              await tx.insert(groups).values({
                [groupKeys.id]: groupId,
                [groupKeys.sourceRecordId]: sourceId
              } as unknown as MySqlInsertValue<TGroupTable>);
          }
          let sourceLockVersion = found[keys.lockVersion] as number;
          if (!found[keys.translationGroupId]) {
            sourceLockVersion += 1;
            const update = await tx
              .update(records)
              .set({
                [keys.translationGroupId]: groupId,
                [keys.sourceId]: null,
                [keys.lockVersion]: sourceLockVersion,
                ...(keys.editedSinceSeed
                  ? { [keys.editedSinceSeed]: true }
                  : {}),
                [keys.updatedAt]: new Date()
              } as unknown as MySqlUpdateSetSource<TRecordTable>)
              .where(
                and(
                  eq(idColumn, sourceId),
                  eq(lockVersionColumn, found[keys.lockVersion])
                )
              );
            if (affectedRowCount(update) !== 1)
              return conflict('sourceLockConflict', messages);
          }
          const id = randomUUID();
          const copied: Row = {
            ...definition.translation.copyForTranslation(source, sourceRow)
          };
          // A copied slug that another record in the target language holds
          // is cleared; the translator chooses one before publishing.
          if (
            keys.slug &&
            (await slugTaken(tx, input.locale, copied[keys.slug], undefined))
          )
            copied[keys.slug] = null;
          const row: Row = {
            ...copied,
            [keys.id]: id,
            ...scopeValues(keys.scope),
            ...(keys.createdBy ? { [keys.createdBy]: actor.userId } : {}),
            ...(keys.seedKey ? { [keys.seedKey]: groupId } : {}),
            [keys.translationGroupId]: groupId,
            [keys.sourceId]: sourceId,
            [keys.locale]: input.locale,
            [keys.needsReview]: true,
            [keys.translationStatus]: 'needs_review',
            [keys.sourceContentHash]: sourceHash(source),
            [keys.sourceSnapshot]: sourceSnapshot(source),
            [keys.status]: 'draft',
            ...(keys.sortOrder
              ? { [keys.sortOrder]: found[keys.sortOrder] }
              : {}),
            [keys.lockVersion]: 1,
            ...(keys.seedOwned ? { [keys.seedOwned]: false } : {}),
            ...(keys.editedSinceSeed ? { [keys.editedSinceSeed]: true } : {})
          };
          const created = record(row);
          await tx
            .insert(records)
            .values(row as unknown as MySqlInsertValue<TRecordTable>);
          await insertMediaUsages(tx, id, created, 'draft');
          await insertAudit(
            tx,
            actor,
            definition.audit.translate,
            id,
            auditPayload(actor, { sourceId, locale: input.locale })
          );
          return {
            ok: true as const,
            status: 201 as const,
            data: { record: created, sourceLockVersion }
          };
        });
      } catch (cause) {
        if (isDuplicateKeyError(cause))
          return conflict('translationCreateConflict', messages);
        throw cause;
      }
      if (!outcome.ok) return outcome;
      afterAmbientCommit(() => definition.invalidate());
      return {
        ok: true as const,
        status: outcome.status,
        data: {
          record: await presentOne(outcome.data.record, 'createTranslation'),
          sourceLockVersion: outcome.data.sourceLockVersion
        }
      };
    },

    async save(
      id: string,
      input: Record<string, unknown>,
      intent: 'save' | 'publish',
      actor: LocalizedRecordActor
    ) {
      if (!db) return databaseMissing(messages);
      const database = writer();
      if (intent === 'publish' && !(actor.canPublish ?? actor.isAdmin))
        return refusal(403, 'publishRequiresAdmin', messages);
      const expectedVersion = Number(input.lockVersion);
      if (!Number.isInteger(expectedVersion) || expectedVersion < 1)
        return refusal(400, 'missingLockVersion', messages);

      const [discovered] = (await database
        .select({ id: idColumn, sourceId: sourceIdColumn })
        .from(records)
        .where(and(eq(idColumn, id), inScope))
        .limit(1)) as unknown as Row[];
      if (!discovered) return refusal(404, 'notFound', messages);
      const discoveredSourceId = discovered.sourceId;

      class WriteConflict extends Error {
        constructor(readonly details?: Record<string, unknown>) {
          super('Concurrent localized record update');
        }
      }

      let outcome: LocalizedRecordResult<TRecord>;
      // The slug the write attempts, for a duplicate-key answer.
      let attemptedSlug: unknown = input.slug;
      try {
        outcome = await database.transaction(
          async (tx): Promise<LocalizedRecordResult<TRecord>> => {
            const [sourceRow] = discoveredSourceId
              ? ((await tx
                  .select()
                  .from(records)
                  .where(and(eq(idColumn, String(discoveredSourceId)), inScope))
                  .limit(1)
                  .for('update')) as unknown as Row[])
              : [];
            const [found] = (await tx
              .select()
              .from(records)
              .where(and(eq(idColumn, id), inScope))
              .limit(1)
              .for('update')) as unknown as Row[];
            if (!found) return refusal(404, 'notFound', messages);
            const current = record(found);
            const currentRow =
              found as unknown as LocalizedRecordRow<TRecordTable>;
            if (found[keys.lockVersion] !== expectedVersion)
              return conflict('saveConflict', messages, {
                currentLockVersion: found[keys.lockVersion]
              });
            if (
              found[keys.sourceId] &&
              (!sourceRow || sourceRow[keys.id] !== found[keys.sourceId])
            )
              return conflict('sourceConflict', messages);
            const dependents = found[keys.sourceId]
              ? []
              : ((await tx
                  .select()
                  .from(records)
                  .where(
                    and(eq(sourceIdColumn, String(found[keys.id])), inScope)
                  )
                  .orderBy(asc(idColumn))
                  .for('update')) as unknown as Row[]);
            const [configuration] = await tx
              .select({
                translationReviewPolicy:
                  siteConfiguration.translationReviewPolicy
              })
              .from(siteConfiguration)
              .where(eq(siteConfiguration.id, 'site'))
              .limit(1);
            const reviewPolicy = normalizeTranslationReviewPolicy(
              configuration?.translationReviewPolicy
            );
            const validation = await definition.input.update(
              input,
              current,
              currentRow,
              {
                mediaAsset: (mediaId) => loadMediaAsset(tx, mediaId),
                findMissingReferences: (values) =>
                  findMissingReferences(tx, values),
                intent,
                actor,
                ...(sourceRow ? { source: record(sourceRow) } : {})
              }
            );
            if (!validation.ok) return validation;
            const patch = validation.patch;
            if (keys.slug) {
              const slug =
                keys.slug in patch ? patch[keys.slug] : found[keys.slug];
              attemptedSlug = slug;
              if (
                (slug !== found[keys.slug] || intent === 'publish') &&
                (await slugTaken(
                  tx,
                  String(found[keys.locale]),
                  slug,
                  String(found[keys.id])
                ))
              )
                return slugFailure(slug);
            }
            const next = record({ ...found, ...patch });
            const linguisticContentChanged =
              definition.translation.fieldsChanged(current, next);
            let needsReview =
              input.needsReview === undefined
                ? found[keys.needsReview]
                : input.needsReview === true;
            let translationStatus = found[keys.translationStatus];
            let sourceContentHash = found[keys.sourceContentHash];
            let storedSourceSnapshot = fromJsonColumn<unknown>(
              found[keys.sourceSnapshot]
            );
            if (sourceRow) {
              const source = record(sourceRow);
              const currentSourceHash = sourceHash(source);
              const markReviewed =
                input.markTranslationReviewed === true ||
                input.needsReview === false;
              if (markReviewed) {
                needsReview = false;
                translationStatus = 'current';
                sourceContentHash = currentSourceHash;
                storedSourceSnapshot = sourceSnapshot(source);
              } else if (sourceContentHash !== currentSourceHash) {
                needsReview = true;
                translationStatus = 'outdated';
              } else if (linguisticContentChanged) {
                needsReview = true;
                translationStatus = 'needs_review';
              }
            } else {
              needsReview = input.needsReview === true;
              translationStatus = 'current';
              sourceContentHash = null;
              storedSourceSnapshot = null;
            }
            const translationReview = sourceRow
              ? review(
                  reviewPolicy,
                  String(translationStatus),
                  needsReview === true,
                  input.reviewDecision === 'publish_anyway'
                )
              : undefined;
            if (
              intent === 'publish' &&
              translationReview &&
              !translationReview.canPublish
            ) {
              return failure(422, translationReview.guidance, {
                translationReview
              });
            }
            const [[latest], [currentPublication]] = await Promise.all([
              tx
                .select()
                .from(revisions)
                .where(
                  and(
                    eq(revisions.entityType, definition.entityType),
                    eq(revisions.entityId, String(found[keys.id]))
                  )
                )
                .orderBy(desc(revisions.revisionNumber))
                .limit(1),
              tx
                .select({ id: publicationColumns.id })
                .from(publications)
                .where(eq(publicationRecordIdColumn, String(found[keys.id])))
                .limit(1)
            ]);
            let revisionNumber = latest?.revisionNumber ?? 0;
            if (found[keys.status] === 'published' && !currentPublication) {
              await replaceMediaUsages(
                tx,
                String(found[keys.id]),
                current,
                'published'
              );
              await writePublication(
                tx,
                String(found[keys.id]),
                {
                  [publicationKeys.id]: randomUUID(),
                  [publicationKeys.recordId]: found[keys.id],
                  [publicationKeys.locale]: found[keys.locale],
                  [publicationKeys.snapshot]: publicationSnapshot(
                    current,
                    found
                  ),
                  [publicationKeys.publishedBy]: actor.userId,
                  ...publicationValues(current, found)
                },
                {
                  ...publicationValues(current, found),
                  [publicationKeys.locale]: found[keys.locale],
                  [publicationKeys.snapshot]: publicationSnapshot(
                    current,
                    found
                  ),
                  [publicationKeys.publishedAt]: new Date(),
                  [publicationKeys.publishedBy]: actor.userId
                }
              );
            }
            if (found[keys.status] === 'published' && !latest) {
              revisionNumber = 1;
              await tx.insert(revisions).values({
                id: randomUUID(),
                entityType: definition.entityType,
                entityId: String(found[keys.id]),
                locale: String(found[keys.locale]),
                revisionNumber,
                snapshot: publicationSnapshot(current, found),
                createdBy: actor.userId
              });
            }
            const nextVersion = (found[keys.lockVersion] as number) + 1;
            const status = intent === 'publish' ? 'published' : 'draft';
            const now = new Date();
            const values: Row = {
              ...patch,
              [keys.needsReview]: needsReview,
              [keys.translationStatus]: translationStatus,
              [keys.sourceContentHash]: sourceContentHash,
              [keys.sourceSnapshot]: storedSourceSnapshot,
              [keys.status]: status,
              [keys.lockVersion]: nextVersion,
              ...(keys.editedSinceSeed ? { [keys.editedSinceSeed]: true } : {}),
              [keys.updatedAt]: now
            };
            const update = await tx
              .update(records)
              .set(values as unknown as MySqlUpdateSetSource<TRecordTable>)
              .where(
                and(
                  eq(idColumn, String(found[keys.id])),
                  eq(lockVersionColumn, found[keys.lockVersion])
                )
              );
            if (affectedRowCount(update) !== 1)
              throw new WriteConflict({ id: found[keys.id] });
            const updated: Row = { ...found, ...values };
            const updatedRecord = record(updated);
            const outdatedTranslationIds: string[] = [];
            if (!sourceRow && linguisticContentChanged) {
              for (const dependent of dependents) {
                const dependentUpdate = await tx
                  .update(records)
                  .set({
                    [keys.needsReview]: true,
                    [keys.translationStatus]: 'outdated',
                    [keys.lockVersion]:
                      (dependent[keys.lockVersion] as number) + 1,
                    [keys.updatedAt]: now
                  } as unknown as MySqlUpdateSetSource<TRecordTable>)
                  .where(
                    and(
                      eq(idColumn, String(dependent[keys.id])),
                      eq(lockVersionColumn, dependent[keys.lockVersion])
                    )
                  );
                if (affectedRowCount(dependentUpdate) !== 1) {
                  throw new WriteConflict({
                    id: dependent[keys.id],
                    currentLockVersion: dependent[keys.lockVersion]
                  });
                }
                outdatedTranslationIds.push(String(dependent[keys.id]));
              }
            }
            await replaceMediaUsages(
              tx,
              String(found[keys.id]),
              updatedRecord,
              'draft'
            );
            if (intent === 'publish') {
              await replaceMediaUsages(
                tx,
                String(found[keys.id]),
                updatedRecord,
                'published'
              );
              await tx.insert(revisions).values({
                id: randomUUID(),
                entityType: definition.entityType,
                entityId: String(found[keys.id]),
                locale: String(found[keys.locale]),
                revisionNumber: revisionNumber + 1,
                snapshot: publicationSnapshot(updatedRecord, updated),
                createdBy: actor.userId
              });
              await writePublication(
                tx,
                String(found[keys.id]),
                {
                  [publicationKeys.id]: randomUUID(),
                  [publicationKeys.recordId]: found[keys.id],
                  [publicationKeys.locale]: found[keys.locale],
                  [publicationKeys.snapshot]: publicationSnapshot(
                    updatedRecord,
                    updated
                  ),
                  [publicationKeys.publishedAt]: now,
                  [publicationKeys.publishedBy]: actor.userId,
                  ...publicationValues(updatedRecord, updated)
                },
                {
                  ...publicationValues(updatedRecord, updated),
                  [publicationKeys.locale]: found[keys.locale],
                  [publicationKeys.snapshot]: publicationSnapshot(
                    updatedRecord,
                    updated
                  ),
                  [publicationKeys.publishedAt]: now,
                  [publicationKeys.publishedBy]: actor.userId
                }
              );
            }
            await insertAudit(
              tx,
              actor,
              intent === 'publish'
                ? definition.audit.publish
                : definition.audit.update,
              String(found[keys.id]),
              auditPayload(actor, {
                locale: found[keys.locale],
                lockVersion: nextVersion,
                translationReview,
                outdatedTranslationIds
              })
            );
            return { ok: true, status: 200, data: updatedRecord };
          }
        );
      } catch (cause) {
        if (cause instanceof WriteConflict)
          return conflict('groupSaveConflict', messages, cause.details);
        // Only the slug keys can collide on a save; a concurrent writer took
        // the slug between the check and the write.
        if (keys.slug && isDuplicateKeyError(cause))
          return slugFailure(attemptedSlug);
        throw cause;
      }
      if (!outcome.ok) return outcome;
      afterAmbientCommit(() => definition.invalidate());
      return {
        ok: true,
        status: outcome.status,
        data: await presentOne(outcome.data, 'save')
      };
    },

    async remove(id: string, lockVersion: number, actor: LocalizedRecordActor) {
      if (!db) return databaseMissing(messages);
      const database = writer();
      if (!actor.isAdmin) return refusal(403, 'removeRequiresAdmin', messages);
      const outcome = await database.transaction(
        async (
          tx
        ): Promise<LocalizedRecordResult<{ id: string; name?: string }>> => {
          const [found] = (await tx
            .select()
            .from(records)
            .where(and(eq(idColumn, id), inScope))
            .limit(1)
            .for('update')) as unknown as Row[];
          if (!found) return refusal(404, 'notFound', messages);
          if (found[keys.lockVersion] !== lockVersion)
            return conflict('removeConflict', messages, {
              currentLockVersion: found[keys.lockVersion]
            });
          const current = record(found);
          const [dependent] = (await tx
            .select({ id: idColumn })
            .from(records)
            .where(and(eq(sourceIdColumn, String(found[keys.id])), inScope))
            .limit(1)) as unknown as Row[];
          if (dependent) return conflict('removeDependants', messages);
          const removed = await tx
            .delete(records)
            .where(
              and(
                eq(idColumn, String(found[keys.id])),
                eq(lockVersionColumn, lockVersion)
              )
            );
          if (affectedRowCount(removed) !== 1)
            return conflict('removeConflict', messages);
          await tx
            .delete(mediaUsages)
            .where(
              and(
                eq(mediaUsages.ownerType, definition.entityType),
                eq(mediaUsages.ownerId, String(found[keys.id]))
              )
            );
          await tx
            .delete(revisions)
            .where(
              and(
                eq(revisions.entityType, definition.entityType),
                eq(revisions.entityId, String(found[keys.id]))
              )
            );
          if (
            groups &&
            groupKeys &&
            groupIdColumn &&
            found[keys.translationGroupId]
          ) {
            const [remaining] = (await tx
              .select({ id: idColumn })
              .from(records)
              .where(
                eq(translationGroupIdColumn, found[keys.translationGroupId])
              )
              .limit(1)) as unknown as Row[];
            if (!remaining)
              await tx
                .delete(groups)
                .where(eq(groupIdColumn, found[keys.translationGroupId]));
          }
          await insertAudit(
            tx,
            actor,
            definition.audit.remove,
            String(found[keys.id]),
            auditPayload(actor, {
              locale: found[keys.locale],
              ...(label ? { name: label(current) } : {})
            })
          );
          return {
            ok: true,
            status: 200,
            data: {
              id: String(found[keys.id]),
              ...(label ? { name: label(current) } : {})
            }
          };
        }
      );
      if (outcome.ok) afterAmbientCommit(() => definition.invalidate());
      return outcome;
    },

    async get(id: string) {
      if (!db) return databaseMissing(messages);
      const [found] = (await db
        .select()
        .from(records)
        .where(and(eq(idColumn, id), inScope))
        .limit(1)) as unknown as Row[];
      if (!found) return refusal(404, 'notFound', messages);
      return {
        ok: true,
        status: 200,
        data: await presentOne(record(found), 'get')
      };
    },

    async list(
      locale?: string,
      options: LocalizedRecordListOptions = {}
    ): Promise<LocalizedRecordResult<TRecord[]>> {
      return listRecords(locale, options);
    },

    async localeReadiness(
      sourceLocale: string,
      targetLocale: string
    ): Promise<LocalizedRecordLocaleReadiness> {
      if (!db)
        return {
          available: 0,
          expected: 0,
          missingTranslationGroupIds: []
        };
      const database = db;
      const coverage = async (locale: string) =>
        (await database
          .select({
            id: idColumn,
            translationGroupId: translationGroupIdColumn
          })
          .from(publications)
          .innerJoin(records, eq(publicationRecordIdColumn, idColumn))
          .where(
            and(eq(publicationLocaleColumn, locale), inPublicationScope)
          )) as unknown as {
          id: string;
          translationGroupId: string | null;
        }[];
      const [sourceRows, targetRows] = await Promise.all([
        coverage(sourceLocale),
        coverage(targetLocale)
      ]);
      const groupOf = (row: {
        id: string;
        translationGroupId: string | null;
      }) => row.translationGroupId ?? row.id;
      const sourceGroups = [...new Set(sourceRows.map(groupOf))];
      const targetGroups = new Set(targetRows.map(groupOf));
      const missingTranslationGroupIds = sourceGroups.filter(
        (groupId) => !targetGroups.has(groupId)
      );
      return {
        available: sourceGroups.length - missingTranslationGroupIds.length,
        expected: sourceGroups.length,
        missingTranslationGroupIds
      };
    }
  };

  const unpublishAction = definition.audit.unpublish;
  const unpublish = async (
    id: string,
    lockVersion: number,
    actor: LocalizedRecordActor
  ): Promise<LocalizedRecordResult<TRecord>> => {
    if (!db) return databaseMissing(messages);
    const database = writer();
    if (!(actor.canPublish ?? actor.isAdmin))
      return refusal(403, 'publishRequiresAdmin', messages);
    if (!Number.isInteger(lockVersion) || lockVersion < 1)
      return refusal(400, 'missingLockVersion', messages);
    const outcome = await database.transaction(
      async (tx): Promise<LocalizedRecordResult<TRecord>> => {
        const [found] = (await tx
          .select()
          .from(records)
          .where(and(eq(idColumn, id), inScope))
          .limit(1)
          .for('update')) as unknown as Row[];
        if (!found) return refusal(404, 'notFound', messages);
        if (found[keys.lockVersion] !== lockVersion)
          return conflict('unpublishConflict', messages, {
            currentLockVersion: found[keys.lockVersion]
          });
        const removed = await tx
          .delete(publications)
          .where(eq(publicationRecordIdColumn, String(found[keys.id])));
        if (
          affectedRowCount(removed) === 0 &&
          found[keys.status] !== 'published'
        )
          return conflict('unpublishNotPublished', messages);
        for (const field of definition.media?.fields.published ?? []) {
          await tx
            .delete(mediaUsages)
            .where(
              and(
                eq(mediaUsages.ownerType, definition.entityType),
                eq(mediaUsages.ownerId, String(found[keys.id])),
                eq(mediaUsages.field, field)
              )
            );
        }
        const nextVersion = (found[keys.lockVersion] as number) + 1;
        const values: Row = {
          [keys.status]: 'draft',
          [keys.lockVersion]: nextVersion,
          [keys.updatedAt]: new Date()
        };
        const update = await tx
          .update(records)
          .set(values as unknown as MySqlUpdateSetSource<TRecordTable>)
          .where(
            and(
              eq(idColumn, String(found[keys.id])),
              eq(lockVersionColumn, lockVersion)
            )
          );
        if (affectedRowCount(update) !== 1)
          return conflict('unpublishConflict', messages);
        await insertAudit(
          tx,
          actor,
          unpublishAction ?? definition.audit.publish,
          String(found[keys.id]),
          auditPayload(actor, {
            locale: found[keys.locale],
            lockVersion: nextVersion
          })
        );
        return { ok: true, status: 200, data: record({ ...found, ...values }) };
      }
    );
    if (!outcome.ok) return outcome;
    afterAmbientCommit(() => definition.invalidate());
    return {
      ok: true,
      status: 200,
      data: await presentOne(outcome.data, 'save')
    };
  };
  const withUnpublish: Omit<
    LocalizedRecordStore<TRecord>,
    'reorder'
  > = unpublishAction ? { ...base, unpublish } : base;

  if (!sortOrderColumn) return withUnpublish;

  const sortOrderKey = keys.sortOrder as string;
  const reorder = async (
    locale: string,
    items: readonly { id: string; lockVersion: number }[],
    actor: LocalizedRecordActor
  ): Promise<LocalizedRecordResult<LocalizedRecordReorderResult[]>> => {
    if (!db) return databaseMissing(messages);
    const database = writer();
    if (!(await getSiteLocale(locale, { includeDrafts: true })))
      return refusal(400, 'unknownLocale', messages);
    if (
      !items.length ||
      new Set(items.map((item) => item.id)).size !== items.length ||
      items.some(
        (item) => !Number.isInteger(item.lockVersion) || item.lockVersion < 1
      )
    ) {
      return refusal(400, 'reorderPayload', messages);
    }
    class ReorderConflict extends Error {
      constructor(readonly details?: Record<string, unknown>) {
        super('Concurrent localized record reorder');
      }
    }
    let outcome: LocalizedRecordResult<LocalizedRecordReorderResult[]>;
    try {
      outcome = await database.transaction(async (tx) => {
        const current = (await tx
          .select()
          .from(records)
          .where(and(eq(localeColumn, locale), inScope))
          .orderBy(asc(idColumn))
          .for('update')) as unknown as Row[];
        if (
          current.length !== items.length ||
          current.some((row) => !items.some((item) => item.id === row[keys.id]))
        ) {
          return conflict('reorderListChanged', messages);
        }
        const byId = new Map(current.map((row) => [String(row[keys.id]), row]));
        for (const item of items) {
          const row = byId.get(item.id);
          if (!row || row[keys.lockVersion] !== item.lockVersion)
            return conflict('reorderLockConflict', messages, {
              id: item.id,
              currentLockVersion: row?.[keys.lockVersion]
            });
        }
        const result: LocalizedRecordReorderResult[] = [];
        for (const [index, item] of items.entries()) {
          const row = byId.get(item.id)!;
          if (row[sortOrderKey] === index) {
            result.push({
              id: item.id,
              order: index,
              lockVersion: row[keys.lockVersion] as number
            });
            continue;
          }
          const nextVersion = (row[keys.lockVersion] as number) + 1;
          const update = await tx
            .update(records)
            .set({
              [sortOrderKey]: index,
              [keys.lockVersion]: nextVersion,
              ...(keys.editedSinceSeed ? { [keys.editedSinceSeed]: true } : {}),
              [keys.updatedAt]: new Date()
            } as unknown as MySqlUpdateSetSource<TRecordTable>)
            .where(
              and(
                eq(idColumn, item.id),
                eq(lockVersionColumn, row[keys.lockVersion])
              )
            );
          if (affectedRowCount(update) !== 1)
            throw new ReorderConflict({ id: item.id });
          result.push({ id: item.id, order: index, lockVersion: nextVersion });
        }
        await insertAudit(
          tx,
          actor,
          definition.audit.reorder,
          undefined,
          auditPayload(actor, {
            locale,
            orderedIds: items.map((item) => item.id)
          })
        );
        return { ok: true, status: 200, data: result };
      });
    } catch (cause) {
      if (cause instanceof ReorderConflict)
        return conflict('reorderConflict', messages, cause.details);
      throw cause;
    }
    if (outcome.ok) afterAmbientCommit(() => definition.invalidate(locale));
    return outcome;
  };

  return { ...withUnpublish, reorder };
}
