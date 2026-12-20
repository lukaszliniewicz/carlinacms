import { randomUUID } from 'node:crypto';
import { legacyMediaAltFields } from '@carlinacms/core/media-localization';
import { db } from '@carlinacms/sveltekit/server/db';
import { auditEvents } from '@carlinacms/sveltekit/server/db/schema/core';
import { importUpload } from '@carlinacms/sveltekit/server/media';
import {
  downloadOpenverseImage,
  getOpenverseImage,
  normalizeOpenverseImportCandidate,
  OpenverseApiError,
  type OpenverseCredentials
} from '@carlinacms/sveltekit/server/openverse';
import type { SiteActor } from '@carlinacms/sveltekit/server/actor';

type OpenverseImportOptions = {
  credentials?: OpenverseCredentials;
  fallbackCandidate?: Record<string, unknown>;
};

export async function importOpenverseMedia(
  id: string,
  actor: SiteActor,
  options: OpenverseImportOptions = {}
) {
  if (!db)
    return {
      ok: false as const,
      status: 503,
      message: 'The database is not configured.',
      code: 'database_not_configured'
    };
  try {
    let image;
    try {
      image = await getOpenverseImage(id, options.credentials);
    } catch (cause) {
      const candidate = options.fallbackCandidate
        ? normalizeOpenverseImportCandidate(options.fallbackCandidate)
        : null;
      if (
        !(cause instanceof OpenverseApiError) ||
        !cause.allowsAnonymousBrowserFallback ||
        !candidate
      )
        throw cause;
      image = candidate;
    }

    const file = await downloadOpenverseImage(image);
    const result = await importUpload(file, actor.userId, actor.isAdmin, {
      sourceUrl: image.landingUrl,
      credit: image.attribution
    });
    const asset = result.asset;
    await db.insert(auditEvents).values({
      id: randomUUID(),
      actorId: actor.userId,
      action: 'media.openverse.import',
      entityType: 'media',
      entityId: asset.id,
      payload: {
        openverseId: image.id,
        sourceUrl: image.landingUrl,
        licence: image.licence,
        duplicate: result.duplicate,
        surface: actor.surface,
        apiKeyId: actor.apiKeyId
      },
      ipAddress: actor.ipAddress
    });

    return {
      ok: true as const,
      status: result.duplicate ? 200 : 202,
      data: {
        duplicate: result.duplicate,
        code: result.duplicate
          ? 'media.openverse_already_exists'
          : 'media.openverse_imported',
        message: result.duplicate
          ? 'This Openverse image was already in the media library.'
          : 'Openverse image imported; responsive variants are being prepared.',
        asset: {
          id: asset.id,
          filename: asset.originalFilename,
          mimeType: asset.mimeType,
          width: asset.width,
          height: asset.height,
          ...legacyMediaAltFields(result.localizations, asset),
          localizations: result.localizations,
          credit: asset.credit ?? '',
          creditPending: asset.creditPending,
          sourceUrl: asset.sourceUrl ?? image.landingUrl,
          focalX: asset.focalX ?? 50,
          focalY: asset.focalY ?? 50,
          lockVersion: asset.lockVersion,
          src: `/media/${asset.id}`,
          thumbnail: `/media/${asset.id}`
        }
      }
    };
  } catch (cause) {
    const status =
      cause instanceof OpenverseApiError && cause.status === 429
        ? 429
        : cause instanceof OpenverseApiError
          ? 502
          : 400;
    return {
      ok: false as const,
      status,
      message:
        cause instanceof Error ? cause.message : 'Openverse import failed.'
    };
  }
}
