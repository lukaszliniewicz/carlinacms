import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { open, realpath, stat } from 'node:fs/promises';
import { basename, isAbsolute, relative, resolve, sep, win32 } from 'node:path';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import { planMediaDerivatives } from '@carlinacms/core/media-derivatives';
import { eq, inArray } from 'drizzle-orm';
import { db } from '@carlinacms/sveltekit/server/db';
import {
  mediaAssets,
  mediaJobs,
  mediaUsages,
  mediaVariants,
  siteLocales
} from '@carlinacms/sveltekit/server/db/schema/core';
import { getMediaStorage } from '@carlinacms/sveltekit/server/media-storage';
import { importUpload } from '@carlinacms/sveltekit/server/media';

const maximumAssets = 500;
const maximumUsagesPerAsset = 100;
const maximumUsagesPerManifest = 5000;
const maximumVideoBytes = 100 * 1024 * 1024;
const maximumVttBytes = 2 * 1024 * 1024;
const maximumOtherBytes = 25 * 1024 * 1024;
const acceptedMimeTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/svg+xml',
  'video/mp4',
  'video/webm',
  'text/vtt',
  'application/pdf'
]);
const rasterMimeTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif'
]);

type MediaManifestUsage = {
  ownerType: string;
  ownerId: string;
  field: string;
};

type MediaManifestAsset = {
  key: string;
  file: string;
  sha256: string;
  mimeType: string;
  alt: Record<string, string>;
  sourceUrl?: string;
  credit?: string;
  usages: MediaManifestUsage[];
};

type PreparedAsset = MediaManifestAsset & {
  candidatePath: string;
  sourcePath?: string;
  sourceStat?: {
    dev: number;
    ino: number;
    size: number;
    mtimeMs: number;
  };
};

export interface MediaManifestReceiptItem {
  key: string;
  sourceSha256: string;
  mediaId: string | null;
  storedChecksum: string | null;
  duplicate: boolean | null;
  addedUsageCount: number;
}

export interface MediaManifestReceipt {
  schemaVersion: 1;
  ok: boolean;
  applied: boolean;
  partial: boolean;
  items: MediaManifestReceiptItem[];
  errors: Array<{ key?: string; code: string }>;
}

export interface MediaBatchStatusItem {
  mediaId: string;
  status: 'missing' | 'pending' | 'failed' | 'ready';
  missingOriginal: boolean;
  missingVariants: number;
  queuedJobs: number;
  processingJobs: number;
  failedJobs: number;
}

export interface MediaBatchStatus {
  ok: boolean;
  ready: boolean;
  counts: {
    total: number;
    ready: number;
    pending: number;
    failed: number;
    missing: number;
  };
  items: MediaBatchStatusItem[];
  errors: Array<{ code: string }>;
}

class ManifestFailure extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/**
 * The failure code `importMediaManifest` would give a manifest's format
 * (`invalid_asset`, `unsafe_file_path`, …), or undefined when the format is
 * acceptable. It reads neither the files nor the database, so a site can
 * check its manifest before setup imports it.
 */
export function mediaManifestFormatProblem(input: unknown): string | undefined {
  try {
    parseManifest(input);
    return undefined;
  } catch (cause) {
    if (cause instanceof ManifestFailure) return cause.code;
    throw cause;
  }
}

function failureReceipt(
  code: string,
  key?: string,
  items: MediaManifestReceiptItem[] = [],
  applied = false
): MediaManifestReceipt {
  return {
    schemaVersion: 1,
    ok: false,
    applied,
    partial: applied && items.length > 0,
    items,
    errors: [{ ...(key ? { key } : {}), code }]
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function dataRecord(value: unknown): Record<string, unknown> | null {
  if (!isRecord(value)) return null;
  const entries = Object.entries(Object.getOwnPropertyDescriptors(value));
  const result: Record<string, unknown> = Object.create(null);
  for (const [key, descriptor] of entries) {
    if (!descriptor.enumerable || !('value' in descriptor)) return null;
    result[key] = descriptor.value;
  }
  if (Reflect.ownKeys(value).some((key) => typeof key !== 'string'))
    return null;
  return result;
}

function hasOnlyKeys(
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = []
) {
  const allowed = new Set([...required, ...optional]);
  return (
    required.every((key) => Object.hasOwn(value, key)) &&
    Object.keys(value).every((key) => allowed.has(key))
  );
}

function safeText(
  value: unknown,
  maximum: number,
  allowEmpty = false
): value is string {
  if (typeof value !== 'string') return false;
  const length = [...value].length;
  return (
    (allowEmpty || value.trim().length > 0) &&
    length <= maximum &&
    // eslint-disable-next-line no-control-regex -- Manifest text fields reject control characters.
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

function validSourceUrl(value: unknown): value is string {
  if (!safeText(value, 1000)) return false;
  try {
    const url = new URL(value);
    if (
      (url.protocol !== 'http:' && url.protocol !== 'https:') ||
      url.username ||
      url.password ||
      url.hash
    ) {
      return false;
    }
    for (const name of url.searchParams.keys()) {
      const normalized = name.toLowerCase().replaceAll(/[^a-z0-9]/g, '');
      if (
        /(?:password|passwd|secret|token|credential|authorization|signature|bearer|csrf|session)/.test(
          normalized
        ) ||
        /^(?:api|access|refresh|private)?key$/.test(normalized)
      ) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function maximumBytesFor(mimeType: string) {
  if (mimeType === 'video/mp4' || mimeType === 'video/webm')
    return maximumVideoBytes;
  if (mimeType === 'text/vtt') return maximumVttBytes;
  return maximumOtherBytes;
}

function parseManifest(input: unknown): MediaManifestAsset[] {
  const manifest = dataRecord(input);
  if (
    !manifest ||
    !hasOnlyKeys(manifest, ['schemaVersion', 'assets']) ||
    manifest.schemaVersion !== 1 ||
    !Array.isArray(manifest.assets) ||
    manifest.assets.length > maximumAssets
  ) {
    throw new ManifestFailure('invalid_manifest');
  }

  const keys = new Set<string>();
  const assets: MediaManifestAsset[] = [];
  let manifestUsageCount = 0;
  for (const candidate of manifest.assets) {
    const record = dataRecord(candidate);
    if (
      !record ||
      !hasOnlyKeys(
        record,
        ['key', 'file', 'sha256', 'mimeType', 'alt'],
        ['sourceUrl', 'credit', 'usages']
      ) ||
      !safeText(record.key, 100) ||
      !safeText(record.file, 4096) ||
      typeof record.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/i.test(record.sha256) ||
      typeof record.mimeType !== 'string' ||
      record.mimeType.length > 120 ||
      !acceptedMimeTypes.has(record.mimeType.toLowerCase())
    ) {
      throw new ManifestFailure('invalid_asset');
    }
    const key = record.key;
    if (keys.has(key)) throw new ManifestFailure('duplicate_key');
    keys.add(key);

    const file = record.file;
    if (
      file.includes('\\') ||
      file.includes('\0') ||
      isAbsolute(file) ||
      win32.isAbsolute(file) ||
      /^[a-z]:/i.test(file) ||
      file.startsWith('/') ||
      file.split('/').some((part) => part === '..' || part === '.' || !part)
    ) {
      throw new ManifestFailure('unsafe_file_path');
    }
    const normalizedName = basename(file).normalize('NFC');
    if (!safeText(normalizedName, 255))
      throw new ManifestFailure('invalid_filename');

    const mimeType = record.mimeType.toLowerCase();
    const altRecord = dataRecord(record.alt);
    if (!altRecord) throw new ManifestFailure('invalid_alt');
    const alt: Record<string, string> = {};
    for (const [locale, text] of Object.entries(altRecord)) {
      if (!safeText(locale, 35) || !safeText(text, 500, true))
        throw new ManifestFailure('invalid_alt');
      if ([...text.normalize('NFC').trim()].length > 500)
        throw new ManifestFailure('invalid_alt');
      alt[locale] = text;
    }

    if (
      Object.hasOwn(record, 'sourceUrl') &&
      !validSourceUrl(record.sourceUrl)
    ) {
      throw new ManifestFailure('invalid_source_url');
    }
    if (
      Object.hasOwn(record, 'credit') &&
      (!safeText(record.credit, 500, true) ||
        [...record.credit.normalize('NFC').trim()].length > 500)
    ) {
      throw new ManifestFailure('invalid_credit');
    }

    const usages: MediaManifestUsage[] = [];
    if (Object.hasOwn(record, 'usages')) {
      if (!Array.isArray(record.usages))
        throw new ManifestFailure('invalid_usages');
      if (record.usages.length > maximumUsagesPerAsset)
        throw new ManifestFailure('too_many_usages_per_asset');
      manifestUsageCount += record.usages.length;
      if (manifestUsageCount > maximumUsagesPerManifest)
        throw new ManifestFailure('too_many_manifest_usages');
      const seenUsages = new Set<string>();
      for (const value of record.usages) {
        const usage = dataRecord(value);
        if (
          !usage ||
          !hasOnlyKeys(usage, ['ownerType', 'ownerId', 'field']) ||
          !safeText(usage.ownerType, 40) ||
          !safeText(usage.ownerId, 36) ||
          !safeText(usage.field, 80)
        ) {
          throw new ManifestFailure('invalid_usages');
        }
        const normalized = {
          ownerType: usage.ownerType,
          ownerId: usage.ownerId,
          field: usage.field
        };
        const identity = JSON.stringify([
          normalized.ownerType,
          normalized.ownerId,
          normalized.field
        ]);
        if (!seenUsages.has(identity)) {
          seenUsages.add(identity);
          usages.push(normalized);
        }
      }
    }

    assets.push({
      key,
      file,
      sha256: record.sha256.toLowerCase(),
      mimeType,
      alt,
      ...(typeof record.sourceUrl === 'string'
        ? { sourceUrl: record.sourceUrl }
        : {}),
      ...(typeof record.credit === 'string' ? { credit: record.credit } : {}),
      usages
    });
  }
  return assets;
}

function isWithinRoot(root: string, candidate: string) {
  const path = relative(root, candidate);
  return (
    path !== '' &&
    path !== '..' &&
    !path.startsWith(`..${sep}`) &&
    !isAbsolute(path)
  );
}

function sameFile(
  left: { dev: number; ino: number; size: number; mtimeMs: number },
  right: { dev: number; ino: number; size: number; mtimeMs: number }
) {
  return (
    left.dev === right.dev &&
    left.ino === right.ino &&
    left.size === right.size &&
    left.mtimeMs === right.mtimeMs
  );
}

async function hashSource(path: string, maximumBytes: number) {
  const before = await stat(path);
  if (!before.isFile()) throw new ManifestFailure('source_not_file');
  if (before.size <= 0) throw new ManifestFailure('empty_source');
  if (before.size > maximumBytes) throw new ManifestFailure('source_too_large');

  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || !sameFile(before, opened))
      throw new ManifestFailure('source_changed');
    const hash = createHash('sha256');
    const chunk = Buffer.allocUnsafe(64 * 1024);
    let offset = 0;
    while (offset < before.size) {
      const { bytesRead } = await handle.read(
        chunk,
        0,
        Math.min(chunk.length, before.size - offset),
        offset
      );
      if (bytesRead === 0) throw new ManifestFailure('source_changed');
      hash.update(chunk.subarray(0, bytesRead));
      offset += bytesRead;
    }
    const after = await handle.stat();
    if (!sameFile(before, after)) throw new ManifestFailure('source_changed');
    return {
      sha256: hash.digest('hex'),
      sourceStat: {
        dev: before.dev,
        ino: before.ino,
        size: before.size,
        mtimeMs: before.mtimeMs
      }
    };
  } finally {
    await handle.close();
  }
}

async function preflightSources(root: string, assets: PreparedAsset[]) {
  const errors: Array<{ key: string; code: string }> = [];
  for (const asset of assets) {
    try {
      const candidate = resolve(root, ...asset.file.split('/'));
      if (!isWithinRoot(root, candidate))
        throw new ManifestFailure('unsafe_file_path');
      const canonical = await realpath(candidate);
      if (!isWithinRoot(root, canonical))
        throw new ManifestFailure('symlink_escape');
      const result = await hashSource(
        canonical,
        maximumBytesFor(asset.mimeType)
      );
      if (result.sha256 !== asset.sha256)
        throw new ManifestFailure('checksum_mismatch');
      asset.candidatePath = candidate;
      asset.sourcePath = canonical;
      asset.sourceStat = result.sourceStat;
    } catch (cause) {
      errors.push({
        key: asset.key,
        code:
          cause instanceof ManifestFailure ? cause.code : 'source_unavailable'
      });
    }
  }
  return errors;
}

async function readVerifiedSource(asset: PreparedAsset, root: string) {
  if (!asset.sourcePath || !asset.sourceStat)
    throw new ManifestFailure('source_unavailable');
  const canonical = await realpath(asset.candidatePath);
  if (!isWithinRoot(root, canonical) || canonical !== asset.sourcePath)
    throw new ManifestFailure('source_changed');
  const before = await stat(canonical);
  if (!sameFile(before, asset.sourceStat))
    throw new ManifestFailure('source_changed');
  const handle = await open(
    canonical,
    constants.O_RDONLY | constants.O_NOFOLLOW
  );
  try {
    const opened = await handle.stat();
    if (!sameFile(opened, asset.sourceStat))
      throw new ManifestFailure('source_changed');
    const buffer = Buffer.allocUnsafe(asset.sourceStat.size);
    let offset = 0;
    const hash = createHash('sha256');
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(
        buffer,
        offset,
        Math.min(64 * 1024, buffer.length - offset),
        offset
      );
      if (bytesRead === 0) throw new ManifestFailure('source_changed');
      hash.update(buffer.subarray(offset, offset + bytesRead));
      offset += bytesRead;
    }
    const after = await handle.stat();
    if (
      !sameFile(after, asset.sourceStat) ||
      hash.digest('hex') !== asset.sha256
    ) {
      throw new ManifestFailure('source_changed');
    }
    return buffer;
  } finally {
    await handle.close();
  }
}

async function canonicalRoot(root: string) {
  if (!safeText(root, 4096)) throw new ManifestFailure('invalid_root');
  const canonical = await realpath(resolve(root));
  const details = await stat(canonical);
  if (!details.isDirectory()) throw new ManifestFailure('invalid_root');
  return canonical;
}

async function configuredLocaleCodes() {
  if (!db) throw new ManifestFailure('database_unavailable');
  const rows = await db.select({ code: siteLocales.code }).from(siteLocales);
  return new Set(rows.map((row) => row.code));
}

async function previewMatches(assets: readonly MediaManifestAsset[]) {
  if (!db) throw new ManifestFailure('database_unavailable');
  const hashes = [
    ...new Set(
      assets
        .filter((asset) => asset.mimeType !== 'image/svg+xml')
        .map((asset) => asset.sha256)
    )
  ];
  if (!hashes.length) return new Map<string, string>();
  const rows = await db
    .select({ id: mediaAssets.id, checksum: mediaAssets.checksum })
    .from(mediaAssets)
    .where(inArray(mediaAssets.checksum, hashes));
  return new Map(rows.map((row) => [row.checksum, row.id]));
}

function usageIdentity(usage: MediaManifestUsage) {
  return JSON.stringify([usage.ownerType, usage.ownerId, usage.field]);
}

async function registerUsages(
  mediaId: string,
  usages: readonly MediaManifestUsage[]
) {
  if (!usages.length) return 0;
  if (!db) throw new ManifestFailure('database_unavailable');
  return db.transaction(async (tx) => {
    const [asset] = await tx
      .select({ id: mediaAssets.id })
      .from(mediaAssets)
      .where(eq(mediaAssets.id, mediaId))
      .for('update');
    if (!asset) throw new ManifestFailure('usage_asset_missing');

    const existing = await tx
      .select({
        ownerType: mediaUsages.ownerType,
        ownerId: mediaUsages.ownerId,
        field: mediaUsages.field
      })
      .from(mediaUsages)
      .where(eq(mediaUsages.mediaId, mediaId));
    const existingKeys = new Set(existing.map(usageIdentity));
    const missing = usages.filter(
      (usage) => !existingKeys.has(usageIdentity(usage))
    );
    if (missing.length) {
      await tx.insert(mediaUsages).values(
        missing.map((usage) => ({
          id: randomUUID(),
          mediaId,
          ownerType: usage.ownerType,
          ownerId: usage.ownerId,
          field: usage.field
        }))
      );
    }
    return missing.length;
  });
}

function applyPermissionError(options: { actorId: string; isAdmin: boolean }) {
  if (options.isAdmin !== true) return 'admin_required';
  if (!safeText(options.actorId, 36)) return 'invalid_actor';
  return undefined;
}

export async function importMediaManifest(
  input: unknown,
  options: { root: string; actorId: string; isAdmin: boolean; apply?: boolean }
): Promise<MediaManifestReceipt> {
  if (!options || typeof options !== 'object')
    return failureReceipt('invalid_options');
  const applying = options?.apply === true;
  if (applying) {
    const permissionError = applyPermissionError(options);
    if (permissionError)
      return failureReceipt(permissionError, undefined, [], true);
  }

  let assets: MediaManifestAsset[];
  try {
    assets = parseManifest(input);
  } catch (cause) {
    return failureReceipt(
      cause instanceof ManifestFailure ? cause.code : 'invalid_manifest',
      undefined,
      [],
      applying
    );
  }

  let root: string;
  try {
    root = await canonicalRoot(options.root);
  } catch (cause) {
    return failureReceipt(
      cause instanceof ManifestFailure ? cause.code : 'invalid_root',
      undefined,
      [],
      applying
    );
  }

  const prepared = assets.map((asset) => ({
    ...asset,
    candidatePath: resolve(root, ...asset.file.split('/'))
  }));
  const sourceErrors = await preflightSources(root, prepared);
  if (sourceErrors.length) {
    return {
      schemaVersion: 1,
      ok: false,
      applied: applying,
      partial: false,
      items: [],
      errors: sourceErrors
    };
  }

  if (!db)
    return failureReceipt('database_unavailable', undefined, [], applying);

  let configured: Set<string>;
  try {
    configured = await configuredLocaleCodes();
  } catch {
    return failureReceipt('database_read_failed', undefined, [], applying);
  }
  const unknownLocales = prepared.flatMap((asset) =>
    Object.keys(asset.alt)
      .filter((locale) => !configured.has(locale))
      .map(() => ({ key: asset.key, code: 'unknown_locale' }))
  );
  if (unknownLocales.length) {
    return {
      schemaVersion: 1,
      ok: false,
      applied: applying,
      partial: false,
      items: [],
      errors: unknownLocales
    };
  }

  let existingMatches: Map<string, string>;
  try {
    existingMatches = await previewMatches(prepared);
  } catch {
    return failureReceipt('database_read_failed', undefined, [], applying);
  }

  if (!applying) {
    return {
      schemaVersion: 1,
      ok: true,
      applied: false,
      partial: false,
      items: prepared.map((asset) => {
        const matchedId =
          asset.mimeType === 'image/svg+xml'
            ? undefined
            : existingMatches.get(asset.sha256);
        return {
          key: asset.key,
          sourceSha256: asset.sha256,
          mediaId: matchedId ?? null,
          storedChecksum: matchedId ? asset.sha256 : null,
          duplicate:
            asset.mimeType === 'image/svg+xml' ? null : Boolean(matchedId),
          addedUsageCount: 0
        };
      }),
      errors: []
    };
  }

  const items: MediaManifestReceiptItem[] = [];
  for (const asset of prepared) {
    let buffer: Buffer;
    try {
      buffer = await readVerifiedSource(asset, root);
    } catch (cause) {
      const code =
        cause instanceof ManifestFailure ? cause.code : 'source_unavailable';
      return {
        schemaVersion: 1,
        ok: false,
        applied: true,
        partial: items.length > 0,
        items,
        errors: [{ key: asset.key, code }]
      };
    }

    let imported: Awaited<ReturnType<typeof importUpload>>;
    try {
      imported = await importUpload(
        new File(
          [buffer as unknown as Uint8Array<ArrayBuffer>],
          basename(asset.file),
          { type: asset.mimeType }
        ),
        options.actorId,
        true,
        {
          localizations: asset.alt,
          sourceUrl: asset.sourceUrl,
          credit: asset.credit
        },
        { preserveExistingMetadata: true }
      );
    } catch {
      return {
        schemaVersion: 1,
        ok: false,
        applied: true,
        partial: items.length > 0,
        items,
        errors: [{ key: asset.key, code: 'media_import_failed' }]
      };
    }

    const item: MediaManifestReceiptItem = {
      key: asset.key,
      sourceSha256: asset.sha256,
      mediaId: imported.asset.id,
      storedChecksum: imported.asset.checksum,
      duplicate: imported.duplicate,
      addedUsageCount: 0
    };
    try {
      item.addedUsageCount = await registerUsages(
        imported.asset.id,
        asset.usages
      );
    } catch {
      items.push(item);
      return {
        schemaVersion: 1,
        ok: false,
        applied: true,
        partial: true,
        items,
        errors: [{ key: asset.key, code: 'usage_registration_failed' }]
      };
    }
    items.push(item);
  }

  return {
    schemaVersion: 1,
    ok: true,
    applied: true,
    partial: false,
    items,
    errors: []
  };
}

function emptyBatchStatus(code: string): MediaBatchStatus {
  return {
    ok: false,
    ready: false,
    counts: { total: 0, ready: 0, pending: 0, failed: 0, missing: 0 },
    items: [],
    errors: [{ code }]
  };
}

function validMediaId(value: unknown): value is string {
  return safeText(value, 36) && !/\s/.test(value);
}

export async function readMediaBatchStatus(
  mediaIds: readonly string[]
): Promise<MediaBatchStatus> {
  if (
    !Array.isArray(mediaIds) ||
    mediaIds.length === 0 ||
    mediaIds.length > maximumAssets ||
    mediaIds.some((mediaId) => !validMediaId(mediaId))
  ) {
    return emptyBatchStatus('invalid_media_ids');
  }
  if (!db) return emptyBatchStatus('database_unavailable');

  const ids = [...new Set(mediaIds)];
  let assets: Array<{
    id: string;
    mimeType: string;
    width: number | null;
    storedFilename: string;
  }>;
  let jobs: Array<{ mediaId: string; status: string }>;
  let variants: Array<{
    mediaId: string;
    kind: string;
    format: string;
    width: number;
    storedFilename: string;
  }>;
  let recipes;
  try {
    recipes = getConfiguredCmsRegistry().mediaDerivatives;
    [assets, jobs, variants] = await Promise.all([
      db
        .select({
          id: mediaAssets.id,
          mimeType: mediaAssets.mimeType,
          width: mediaAssets.width,
          storedFilename: mediaAssets.storedFilename
        })
        .from(mediaAssets)
        .where(inArray(mediaAssets.id, ids)),
      db
        .select({ mediaId: mediaJobs.mediaId, status: mediaJobs.status })
        .from(mediaJobs)
        .where(inArray(mediaJobs.mediaId, ids)),
      db
        .select({
          mediaId: mediaVariants.mediaId,
          kind: mediaVariants.kind,
          format: mediaVariants.format,
          width: mediaVariants.width,
          storedFilename: mediaVariants.storedFilename
        })
        .from(mediaVariants)
        .where(inArray(mediaVariants.mediaId, ids))
    ]);
  } catch {
    return emptyBatchStatus('database_read_failed');
  }

  const assetsById = new Map(assets.map((asset) => [asset.id, asset]));
  const jobsById = new Map<string, string[]>();
  for (const job of jobs) {
    const current = jobsById.get(job.mediaId) ?? [];
    current.push(job.status);
    jobsById.set(job.mediaId, current);
  }
  const variantsById = new Map<string, typeof variants>();
  for (const variant of variants) {
    const current = variantsById.get(variant.mediaId) ?? [];
    current.push(variant);
    variantsById.set(variant.mediaId, current);
  }

  let storage: ReturnType<typeof getMediaStorage>;
  try {
    storage = getMediaStorage();
  } catch {
    return emptyBatchStatus('storage_unavailable');
  }
  const items: MediaBatchStatusItem[] = [];
  let storageReadFailed = false;
  for (const mediaId of ids) {
    const asset = assetsById.get(mediaId);
    if (!asset) {
      items.push({
        mediaId,
        status: 'missing',
        missingOriginal: true,
        missingVariants: 0,
        queuedJobs: 0,
        processingJobs: 0,
        failedJobs: 0
      });
      continue;
    }

    const statuses = jobsById.get(mediaId) ?? [];
    const queuedJobs = statuses.filter((status) => status === 'queued').length;
    const processingJobs = statuses.filter(
      (status) => status === 'processing'
    ).length;
    const failedJobs = statuses.filter((status) => status === 'failed').length;
    const hasCompletedJob = statuses.includes('completed');
    let missingOriginal = false;
    let missingVariants = 0;
    let itemStorageReadFailed = false;
    try {
      missingOriginal = !(await storage.stat(asset.storedFilename));
      if (rasterMimeTypes.has(asset.mimeType)) {
        const planned = planMediaDerivatives(recipes, asset.width ?? 0);
        const stored = variantsById.get(mediaId) ?? [];
        for (const expected of planned) {
          const variant = stored.find(
            (candidate) =>
              candidate.kind === expected.kind &&
              candidate.format === expected.format.format &&
              candidate.width === expected.width
          );
          if (!variant || !(await storage.stat(variant.storedFilename))) {
            missingVariants += 1;
          }
        }
      }
    } catch {
      storageReadFailed = true;
      itemStorageReadFailed = true;
    }

    let status: MediaBatchStatusItem['status'];
    if (failedJobs > 0) status = 'failed';
    else if (queuedJobs > 0 || processingJobs > 0) status = 'pending';
    else if (itemStorageReadFailed) status = 'missing';
    else if (missingOriginal) status = 'missing';
    else if (rasterMimeTypes.has(asset.mimeType) && missingVariants > 0)
      status = hasCompletedJob ? 'missing' : 'pending';
    else if (rasterMimeTypes.has(asset.mimeType) && !hasCompletedJob)
      status = 'pending';
    else status = 'ready';

    items.push({
      mediaId,
      status,
      missingOriginal,
      missingVariants,
      queuedJobs,
      processingJobs,
      failedJobs
    });
  }

  const counts = {
    total: items.length,
    ready: items.filter((item) => item.status === 'ready').length,
    pending: items.filter((item) => item.status === 'pending').length,
    failed: items.filter((item) => item.status === 'failed').length,
    missing: items.filter((item) => item.status === 'missing').length
  };
  const ready = counts.ready === counts.total;
  return {
    ok: !storageReadFailed,
    ready,
    counts,
    items,
    errors: storageReadFailed ? [{ code: 'storage_read_failed' }] : []
  };
}
