import type { TranslationReviewPolicy } from '@carlinacms/core/content-types';
import type { StructuredReferenceValue } from '@carlinacms/core/editable-surfaces';
import type { MySqlTable } from 'drizzle-orm/mysql-core';
import type { db } from '../db';
import type { mediaAssets } from '../db/schema/core';
import type { LocalizedRecordStoreMessages } from './messages';

/**
 * The transaction handle the store passes to a module's media lookups.
 *
 * Derived from the engine database client so a definition receives the same
 * transaction type its own tables are written with.
 */
export type LocalizedRecordTransaction = Parameters<
  NonNullable<typeof db>['transaction']
>[0] extends (transaction: infer T) => unknown
  ? T
  : never;

/** One media asset row, as the store reads it for a definition. */
export type LocalizedRecordMediaAsset = typeof mediaAssets.$inferSelect;

/** A column of the table a definition passes in. */
export type LocalizedRecordColumn<TTable extends MySqlTable> =
  TTable['_']['columns'][keyof TTable['_']['columns']];

/** One draft or published row of the record table. */
export type LocalizedRecordRow<TTable extends MySqlTable> =
  TTable['$inferSelect'];

/**
 * A module-owned column patch, keyed by Drizzle property name.
 *
 * The definition returns a patch because the store owns the mechanical
 * columns (identity, locale, lock version, status and timestamps).
 */
export type LocalizedRecordPatch = Readonly<Record<string, unknown>>;

/**
 * A publication or revision snapshot, keyed by column name.
 *
 * Snapshots are opaque to the store: it writes them to the publication,
 * revision and source-snapshot columns and overlays them on prototype reads.
 */
export type LocalizedRecordSnapshot = Readonly<Record<string, unknown>>;

export type LocalizedRecordActor = {
  userId: string;
  isAdmin: boolean;
  /** Publish capability; omitted legacy actors mean "same as isAdmin". */
  canPublish?: boolean;
  ipAddress: string;
  apiKeyId?: string;
  surface: 'admin' | 'rest' | 'mcp';
  /** Set when an agent attested that its operator confirmed the command. */
  operatorAttested?: true;
};

export type LocalizedRecordFailure = {
  ok: false;
  status: 400 | 403 | 404 | 409 | 422 | 503;
  message: string;
  /**
   * The stable code of a conflict: `record.changed_elsewhere` and the other
   * `…_changed` codes clear when the record is read again; the rest are
   * refusals.
   */
  code?: string;
  details?: Record<string, unknown>;
};

export type LocalizedRecordResult<T> =
  { ok: true; status: 200 | 201; data: T } | LocalizedRecordFailure;

/** A 400 result a definition returns instead of a column patch. */
export type LocalizedRecordPatchResult =
  { ok: true; patch: LocalizedRecordPatch } | LocalizedRecordFailure;

/** The values the store derives for one record before and after a write. */
export interface LocalizedRecordReview {
  policy: TranslationReviewPolicy;
  status: string;
  hasWarnings: boolean;
  requiresAcknowledgement: boolean;
  canPublish: boolean;
  guidance: string;
}

export interface LocalizedRecordReviewGuidance {
  (
    policy: TranslationReviewPolicy,
    hasWarnings: boolean,
    acknowledged: boolean
  ): string;
}

/** The store call that produced the records `present` receives. */
export interface LocalizedRecordPresentContext {
  operation: 'get' | 'list' | 'create' | 'createTranslation' | 'save';
}

/**
 * The capabilities a definition's validation may use.
 *
 * The store owns data access: a definition validates and asks for the media
 * asset it needs to accept or refuse a reference.
 */
export interface LocalizedRecordInputContext<TRecord = unknown> {
  mediaAsset(mediaId: string): Promise<LocalizedRecordMediaAsset | undefined>;
  /** Reference targets that do not exist in this write's connection. */
  findMissingReferences(
    values: readonly StructuredReferenceValue[]
  ): Promise<StructuredReferenceValue[]>;
  /** The write being validated; publication may need stricter checks. */
  intent: 'create' | 'save' | 'publish';
  actor: LocalizedRecordActor;
  /** The source record when a translation is saved. */
  source?: TRecord;
}

export interface LocalizedRecordCreateIdentity {
  translationGroupId: string;
  seedKey?: string;
}

export interface LocalizedRecordMediaReferences {
  /** Media fields a draft state owns, whether or not they are set. */
  draft: readonly string[];
  /** Media fields a published state owns, whether or not they are set. */
  published: readonly string[];
}

export interface LocalizedRecordStoreDefinition<
  TRecord,
  TRecordTable extends MySqlTable = MySqlTable,
  TPublicationTable extends MySqlTable = MySqlTable,
  TGroupTable extends MySqlTable = MySqlTable,
  TSnapshot = unknown
> {
  /** Revision, audit and media-usage entity type, for example `team_member`. */
  entityType: string;
  tables: {
    records: TRecordTable;
    publications: TPublicationTable;
    groups?: TGroupTable;
  };
  /** Columns of the draft record table the store owns. */
  columns: {
    id: LocalizedRecordColumn<TRecordTable>;
    locale: LocalizedRecordColumn<TRecordTable>;
    status: LocalizedRecordColumn<TRecordTable>;
    lockVersion: LocalizedRecordColumn<TRecordTable>;
    createdAt?: LocalizedRecordColumn<TRecordTable>;
    updatedAt: LocalizedRecordColumn<TRecordTable>;
    translationGroupId: LocalizedRecordColumn<TRecordTable>;
    sourceId: LocalizedRecordColumn<TRecordTable>;
    needsReview: LocalizedRecordColumn<TRecordTable>;
    translationStatus: LocalizedRecordColumn<TRecordTable>;
    sourceContentHash: LocalizedRecordColumn<TRecordTable>;
    sourceSnapshot: LocalizedRecordColumn<TRecordTable>;
    sortOrder?: LocalizedRecordColumn<TRecordTable>;
    /** Set to the acting user on create and translation. */
    createdBy?: LocalizedRecordColumn<TRecordTable>;
    seedKey?: LocalizedRecordColumn<TRecordTable>;
    seedOwned?: LocalizedRecordColumn<TRecordTable>;
    editedSinceSeed?: LocalizedRecordColumn<TRecordTable>;
  };
  /** Columns of the one-row-per-record publication table. */
  publicationColumns: {
    id: LocalizedRecordColumn<TPublicationTable>;
    recordId: LocalizedRecordColumn<TPublicationTable>;
    locale: LocalizedRecordColumn<TPublicationTable>;
    snapshot: LocalizedRecordColumn<TPublicationTable>;
    publishedAt: LocalizedRecordColumn<TPublicationTable>;
    publishedBy: LocalizedRecordColumn<TPublicationTable>;
  };
  /**
   * A fixed equality that scopes the store to part of shared tables, such as
   * one collection. Every read, lock, write and readiness query filters by it,
   * inserts set it, and audit payloads carry it under `auditKey`.
   */
  scope?: {
    column: LocalizedRecordColumn<TRecordTable>;
    publicationColumn: LocalizedRecordColumn<TPublicationTable>;
    value: string;
    auditKey: string;
  };
  /**
   * Slug columns. A slug is unique per locale (inside the scope) among draft
   * rows and among publications, since a draft may rename its slug while the
   * publication keeps the old one. A taken slug answers 409 with
   * `details.field = 'slug'`.
   */
  slug?: {
    column: LocalizedRecordColumn<TRecordTable>;
    publicationColumn: LocalizedRecordColumn<TPublicationTable>;
  };
  /**
   * Publication columns written with every snapshot besides the store's own,
   * keyed by Drizzle property name, for example a title or slug that public
   * queries filter and sort by.
   */
  publicationProjection?(
    record: TRecord,
    row: LocalizedRecordRow<TRecordTable>
  ): LocalizedRecordPatch;
  /** Columns of the optional translation group table. */
  groupColumns?: {
    id: LocalizedRecordColumn<TGroupTable>;
    sourceRecordId: LocalizedRecordColumn<TGroupTable>;
  };
  /** Audit action names for the commands. */
  audit: {
    create: string;
    translate: string;
    update: string;
    publish: string;
    reorder: string;
    remove: string;
    /** Present when the store offers `unpublish`. */
    unpublish?: string;
  };
  /** Map one draft row to the module's record type. */
  fromRow(row: LocalizedRecordRow<TRecordTable>): TRecord;
  /**
   * Add presentation values the row does not carry.
   *
   * The store awaits one call per returned record or record set, so a list
   * stays one batched query. The operation names the store call that produced
   * the records.
   */
  present?(
    records: readonly TRecord[],
    context: LocalizedRecordPresentContext
  ): readonly TRecord[] | Promise<readonly TRecord[]>;
  /**
   * The publication and revision snapshot of a record.
   *
   * Keys are the record table's column names so a stored snapshot can be
   * overlaid onto a live row. The raw row is the state being snapshotted, so a
   * column the record type normalises is stored as it is.
   */
  publicationSnapshot(
    record: TRecord,
    row: LocalizedRecordRow<TRecordTable>
  ): LocalizedRecordSnapshot;
  /**
   * Apply a stored publication snapshot to a live row before `fromRow`.
   *
   * The default merges the snapshot over the row. A module may need to reset a
   * column the snapshot does not carry; it receives the row after the merge.
   */
  overlayPublished?(
    row: LocalizedRecordRow<TRecordTable>,
    snapshot: LocalizedRecordSnapshot
  ): LocalizedRecordRow<TRecordTable>;
  /** The audit name of a record; without it removal reports only the id. */
  label?(record: TRecord): string;
  input: {
    create(
      input: Record<string, unknown>,
      context: LocalizedRecordInputContext<TRecord>
    ): Promise<LocalizedRecordPatchResult>;
    update(
      input: Record<string, unknown>,
      current: TRecord,
      row: LocalizedRecordRow<TRecordTable>,
      context: LocalizedRecordInputContext<TRecord>
    ): Promise<LocalizedRecordPatchResult>;
  };
  translation: {
    /** The translatable content of a record. */
    snapshot(record: TRecord): TSnapshot;
    /** Hash a snapshot; defaults to `localizedRecordSnapshotHash`. */
    hash?(snapshot: TSnapshot): string;
    /** Whether the linguistic content of the records differs. */
    fieldsChanged(before: TRecord, after: TRecord): boolean;
    /** Content columns copied into a new translation draft. */
    copyForTranslation(
      source: TRecord,
      row: LocalizedRecordRow<TRecordTable>
    ): LocalizedRecordPatch;
    /** Translation group id used for a source record's translations. */
    newGroupId(record: TRecord, row: LocalizedRecordRow<TRecordTable>): string;
    /** Review guidance copy for the current decision. */
    guidance: LocalizedRecordReviewGuidance;
  };
  media?: {
    /** The media fields each state owns; removal clears all of them. */
    fields: LocalizedRecordMediaReferences;
    /** Media references of a record in its draft or published state. */
    references(
      record: TRecord,
      phase: 'draft' | 'published'
    ): readonly { mediaId: string; field: string }[];
  };
  creation: {
    /** Refuse creation outside the configured primary locale. */
    primaryLocaleOnly: boolean;
    /** Translation group and seed identity of a new editor record. */
    identity(id: string): LocalizedRecordCreateIdentity;
    /**
     * The most records one locale may hold. Creation and translation into a
     * full locale are refused with 409, checked with the write.
     */
    maxPerLocale?: number;
  };
  /** Drop cached public projections; omit the locale for the whole module. */
  invalidate(locale?: string): void;
  /** Result copy; omitted keys keep the neutral default. */
  messages?: Partial<LocalizedRecordStoreMessages>;
}

export interface LocalizedRecordListOptions {
  includeDrafts?: boolean;
}

export interface LocalizedRecordLocaleReadiness {
  available: number;
  expected: number;
  missingTranslationGroupIds: string[];
}

export interface LocalizedRecordReorderResult {
  id: string;
  order: number;
  lockVersion: number;
}

export interface LocalizedRecordStore<TRecord> {
  create(
    input: Record<string, unknown>,
    actor: LocalizedRecordActor
  ): Promise<LocalizedRecordResult<TRecord>>;
  createTranslation(
    sourceId: string,
    input: { locale: string; sourceLockVersion: number },
    actor: LocalizedRecordActor
  ): Promise<
    LocalizedRecordResult<{ record: TRecord; sourceLockVersion: number }>
  >;
  save(
    id: string,
    input: Record<string, unknown>,
    intent: 'save' | 'publish',
    actor: LocalizedRecordActor
  ): Promise<LocalizedRecordResult<TRecord>>;
  /** Present only when the record table declares a sort-order column. */
  reorder?(
    locale: string,
    items: readonly { id: string; lockVersion: number }[],
    actor: LocalizedRecordActor
  ): Promise<LocalizedRecordResult<LocalizedRecordReorderResult[]>>;
  remove(
    id: string,
    lockVersion: number,
    actor: LocalizedRecordActor
  ): Promise<LocalizedRecordResult<{ id: string; name?: string }>>;
  /**
   * Withdraw the publication and keep the draft. Present only when the
   * definition names an `unpublish` audit action.
   */
  unpublish?(
    id: string,
    lockVersion: number,
    actor: LocalizedRecordActor
  ): Promise<LocalizedRecordResult<TRecord>>;
  get(id: string): Promise<LocalizedRecordResult<TRecord>>;
  /**
   * Visible records, ordered by sort order.
   *
   * Without a locale the store lists every configured locale in site order.
   * An unknown locale, or no configured database, returns the same envelope
   * the write operations use.
   */
  list(
    locale?: string,
    options?: LocalizedRecordListOptions
  ): Promise<LocalizedRecordResult<TRecord[]>>;
  localeReadiness(
    sourceLocale: string,
    targetLocale: string
  ): Promise<LocalizedRecordLocaleReadiness>;
}
