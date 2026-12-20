import { randomUUID } from 'node:crypto';
import { and, eq, or } from 'drizzle-orm';
import {
  legacyMediaAltFields,
  mediaLocalizationMap
} from '@carlinacms/core/media-localization';
import { db } from '@carlinacms/sveltekit/server/db';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import {
  auditEvents,
  mediaAssetLocalizations,
  mediaAssets,
  mediaJobs,
  mediaUsages,
  mediaVariants,
  pages
} from '@carlinacms/sveltekit/server/db/schema/core';
import { getMediaStorage } from '@carlinacms/sveltekit/server/media-storage';
import type { SiteActor } from '@carlinacms/sveltekit/server/actor';
import { getServerApplicationRuntime } from '@carlinacms/sveltekit/server/application-runtime';

type MediaAdminResult<T> =
  | { ok: true; status: 200; data: T }
  | {
      ok: false;
      status: 403 | 404 | 409 | 503;
      message: string;
      code?: string;
      params?: Readonly<Record<string, string | number>>;
      details?: Record<string, unknown>;
    };

type MediaInUseRefusal = Extract<MediaAdminResult<never>, { ok: false }>;

/** Reads through the pool, or through the deletion's own transaction. */
type MediaUseReader = Pick<NonNullable<typeof db>, 'select'>;

/**
 * The 409 refusal when a page, a module or a usage row still uses the asset.
 * Modules answer through the pool, so the check under the deletion's own
 * transaction leaves them out: a transaction that waited for a pooled
 * connection could stall once concurrent deletions held them all.
 */
async function mediaAssetUses(
  reader: MediaUseReader,
  id: string,
  options: { modules: boolean }
): Promise<MediaInUseRefusal | null> {
  const [pageUse, moduleUse, recordedUse] = await Promise.all([
    reader
      .select({ id: pages.id })
      .from(pages)
      .where(or(eq(pages.heroMediaId, id), eq(pages.socialMediaId, id)))
      .limit(1),
    options.modules ? getServerApplicationRuntime().mediaUsages(id) : [],
    reader.select().from(mediaUsages).where(eq(mediaUsages.mediaId, id))
  ]);
  if (!pageUse.length && !moduleUse.length && !recordedUse.length) return null;
  return {
    ok: false,
    status: 409,
    message:
      'This media asset is in use. Remove all page and registered-content references first.',
    code: 'media.in_use',
    details: { pageUse, moduleUse, usages: recordedUse }
  };
}

export async function getMediaAsset(
  id: string
): Promise<MediaAdminResult<Record<string, unknown>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      code: 'media.database_not_configured'
    };
  const [asset] = await db
    .select()
    .from(mediaAssets)
    .where(eq(mediaAssets.id, id))
    .limit(1);
  if (!asset)
    return {
      ok: false,
      status: 404,
      message: 'Media asset not found.',
      code: 'media.not_found'
    };
  const [variants, localizations, usages] = await Promise.all([
    db.select().from(mediaVariants).where(eq(mediaVariants.mediaId, id)),
    db
      .select()
      .from(mediaAssetLocalizations)
      .where(eq(mediaAssetLocalizations.mediaId, id)),
    db.select().from(mediaUsages).where(eq(mediaUsages.mediaId, id))
  ]);
  const localizationMap = mediaLocalizationMap(localizations, asset);
  return {
    ok: true,
    status: 200,
    data: {
      ...asset,
      ...legacyMediaAltFields(localizationMap, asset),
      src: `/media/${id}`,
      variants,
      localizations: localizationMap,
      localizationRecords: localizations,
      usages
    }
  };
}

export async function deleteMediaAsset(
  id: string,
  lockVersion: number,
  actor: SiteActor
): Promise<MediaAdminResult<Record<string, unknown>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      code: 'media.database_not_configured'
    };
  if (!actor.isAdmin)
    return {
      ok: false,
      status: 403,
      message: 'Administrator access is required to delete media.',
      code: 'media.admin_required'
    };
  const [asset] = await db
    .select()
    .from(mediaAssets)
    .where(eq(mediaAssets.id, id))
    .limit(1);
  if (!asset)
    return {
      ok: false,
      status: 404,
      message: 'Media asset not found.',
      code: 'media.not_found'
    };
  if (asset.lockVersion !== lockVersion)
    return {
      ok: false,
      status: 409,
      message:
        'This media asset changed elsewhere. Read it again before deleting.',
      code: 'media.changed_elsewhere',
      details: { currentLockVersion: asset.lockVersion }
    };
  const inUse = await mediaAssetUses(db, id, { modules: true });
  if (inUse) return inUse;
  let usedUnderLock: MediaInUseRefusal | null = null;
  const storedFilenames = await db.transaction(async (tx) => {
    // The derivative worker takes this same asset lock before publishing.
    // Capture cleanup keys after the lock, so a just-published file is retained
    // in the deletion receipt rather than orphaned by an earlier snapshot.
    const [lockedAsset] = await tx
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.id, id))
      .limit(1)
      .for('update');
    if (!lockedAsset || lockedAsset.lockVersion !== lockVersion) return null;
    const variants = await tx
      .select()
      .from(mediaVariants)
      .where(eq(mediaVariants.mediaId, id))
      .for('update');
    // The check above ran before this lock, so a page save may have linked the
    // asset since. A save holds a shared lock on the asset row while it
    // commits its usage row, which the lock above waited for: reading again
    // now, in a snapshot that starts after the lock, sees every committed
    // link, and a save that follows must find the asset gone.
    usedUnderLock = await mediaAssetUses(tx, id, { modules: false });
    if (usedUnderLock) return null;
    const filenames = [
      ...new Set([
        lockedAsset.storedFilename,
        ...variants.map((variant) => variant.storedFilename)
      ])
    ];
    const result = await tx
      .delete(mediaAssets)
      .where(
        and(eq(mediaAssets.id, id), eq(mediaAssets.lockVersion, lockVersion))
      );
    if (affectedRowCount(result) !== 1) return null;
    await tx.delete(mediaJobs).where(eq(mediaJobs.mediaId, id));
    await tx
      .delete(mediaAssetLocalizations)
      .where(eq(mediaAssetLocalizations.mediaId, id));
    await tx.delete(mediaVariants).where(eq(mediaVariants.mediaId, id));
    await tx.insert(auditEvents).values({
      id: randomUUID(),
      actorId: actor.userId,
      action: 'media.delete',
      entityType: 'media',
      entityId: id,
      payload: {
        filename: asset.originalFilename,
        storedFilenames: filenames,
        surface: actor.surface,
        apiKeyId: actor.apiKeyId,
        ...(actor.operatorAttested ? { operatorAttested: true } : {})
      },
      ipAddress: actor.ipAddress
    });
    return filenames;
  });
  if (usedUnderLock) return usedUnderLock;
  if (!storedFilenames)
    return {
      ok: false,
      status: 409,
      message:
        'This media asset changed elsewhere. Read it again before deleting.',
      code: 'media.changed_elsewhere'
    };
  const storage = getMediaStorage();
  const failedFiles: string[] = [];
  for (const filename of storedFilenames) {
    try {
      // Legacy imports can share a key; deleting one asset must not remove
      // bytes still referenced by another original or derivative.
      const [originalReferences, variantReferences] = await Promise.all([
        db
          .select({ id: mediaAssets.id })
          .from(mediaAssets)
          .where(eq(mediaAssets.storedFilename, filename))
          .limit(1),
        db
          .select({ id: mediaVariants.id })
          .from(mediaVariants)
          .where(eq(mediaVariants.storedFilename, filename))
          .limit(1)
      ]);
      if (originalReferences.length || variantReferences.length) continue;
      await storage.delete(filename);
    } catch {
      failedFiles.push(filename);
    }
  }
  if (failedFiles.length) {
    return {
      ok: false,
      status: 503,
      message:
        'The media record was deleted, but file cleanup is incomplete. An administrator must retry the recorded storage cleanup.',
      code: 'media.cleanup_incomplete',
      details: { id, deleted: true, failedFiles }
    };
  }
  return {
    ok: true,
    status: 200,
    data: { id, filename: asset.originalFilename, deleted: true }
  };
}
