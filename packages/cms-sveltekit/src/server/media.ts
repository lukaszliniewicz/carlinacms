import { createHash, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { and, eq } from 'drizzle-orm';
import {
  applyMediaLocalizationChanges,
  legacyMediaAltFields,
  mediaLocalizationChanges,
  mediaLocalizationMap,
  type MediaLocalizationInput
} from '@carlinacms/core/media-localization';
import { db } from '@carlinacms/sveltekit/server/db';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import {
  mediaAssetLocalizations,
  mediaAssets,
  mediaJobs,
  siteLocales
} from '@carlinacms/sveltekit/server/db/schema/core';
import { getMediaStorage } from '@carlinacms/sveltekit/server/media-storage';
import { prepareSvgUpload } from '@carlinacms/sveltekit/server/svg-media';

const imageTypes = new Map([
  ['image/jpeg', ['jpeg', '.jpg']],
  ['image/png', ['png', '.png']],
  ['image/webp', ['webp', '.webp']],
  ['image/avif', ['heif', '.avif']]
]);

const videoTypes = new Map([
  ['video/mp4', '.mp4'],
  ['video/webm', '.webm']
]);

const captionTypes = new Map([['text/vtt', '.vtt']]);

export function validateWebVttUpload(buffer: Uint8Array): '.vtt' {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true })
      .decode(buffer)
      .replace(/^\uFEFF/, '');
  } catch {
    throw new Error('WebVTT captions must use valid UTF-8 text.');
  }
  if (
    !/^WEBVTT(?:[ \t][^\r\n]*)?(?:\r\n|\n|\r)/.test(text) ||
    // eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
    /\u0000/.test(text)
  ) {
    throw new Error('The file does not contain a valid WebVTT header.');
  }
  return '.vtt';
}

export function validateBrowserVideoUpload(
  mimeType: string,
  buffer: Uint8Array
): '.mp4' | '.webm' | undefined {
  if (mimeType === 'video/mp4') {
    const hasFtyp =
      buffer.length >= 12 &&
      Buffer.from(buffer.subarray(4, 8)).equals(Buffer.from('ftyp'));
    if (!hasFtyp) {
      throw new Error(
        'The file does not contain a valid MP4 file-type signature.'
      );
    }
    return '.mp4';
  }
  if (mimeType === 'video/webm') {
    const signature = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);
    if (
      buffer.length < signature.length ||
      !Buffer.from(buffer.subarray(0, 4)).equals(signature)
    ) {
      throw new Error(
        'The file does not contain a valid WebM container signature.'
      );
    }
    return '.webm';
  }
  return undefined;
}

type MediaImportMetadata = MediaLocalizationInput & {
  sourceUrl?: string | null;
  credit?: string | null;
};

export function orientedImageDimensions(metadata: {
  width?: number;
  height?: number;
  autoOrient?: { width?: number; height?: number };
}) {
  return {
    width: metadata.autoOrient?.width ?? metadata.width ?? null,
    height: metadata.autoOrient?.height ?? metadata.height ?? null
  };
}

export async function importUpload(
  file: File,
  actorId: string,
  isAdmin: boolean,
  metadata: MediaImportMetadata = {},
  options: { preserveExistingMetadata?: boolean } = {}
) {
  if (!db) throw new Error('The database is not configured.');
  const mimeType = file.type.toLowerCase();
  const maximumBytes = videoTypes.has(mimeType)
    ? 100 * 1024 * 1024
    : captionTypes.has(mimeType)
      ? 2 * 1024 * 1024
      : 25 * 1024 * 1024;
  if (file.size <= 0 || file.size > maximumBytes) {
    throw new Error(
      videoTypes.has(mimeType)
        ? 'Videos must be between 1 byte and 100 MB.'
        : captionTypes.has(mimeType)
          ? 'WebVTT captions must be between 1 byte and 2 MB.'
          : 'Files must be between 1 byte and 25 MB.'
    );
  }

  const storage = getMediaStorage();
  await storage.ensureReady();
  const availableBytes = await storage.availableBytes();
  if (availableBytes !== null && availableBytes < 512 * 1024 * 1024) {
    throw new Error(
      'Upload paused because less than 512 MB of free disk space remains.'
    );
  }

  let buffer = Buffer.from(await file.arrayBuffer());
  let width: number | null = null;
  let height: number | null = null;
  let extension: string;
  if (imageTypes.has(mimeType)) {
    const decoded = await sharp(buffer, {
      failOn: 'error',
      limitInputPixels: 40_000_000
    }).metadata();
    const [expectedFormat, expectedExtension] = imageTypes.get(mimeType)!;
    if (
      decoded.format !== expectedFormat &&
      !(mimeType === 'image/avif' && decoded.format === 'heif')
    ) {
      throw new Error(
        'The decoded image type does not match its declared type.'
      );
    }
    ({ width, height } = orientedImageDimensions(decoded));
    extension = expectedExtension;
    if (!width || !height || width * height > 40_000_000)
      throw new Error('Images must be no larger than 40 megapixels.');
  } else if (mimeType === 'application/pdf') {
    if (!buffer.subarray(0, 5).equals(Buffer.from('%PDF-')))
      throw new Error('The file does not contain a valid PDF signature.');
    extension = '.pdf';
  } else if (mimeType === 'image/svg+xml' && isAdmin) {
    const prepared = await prepareSvgUpload(buffer);
    buffer = prepared.buffer;
    width = prepared.width;
    height = prepared.height;
    extension = '.svg';
  } else if (videoTypes.has(mimeType)) {
    extension = validateBrowserVideoUpload(mimeType, buffer)!;
  } else if (captionTypes.has(mimeType)) {
    extension = validateWebVttUpload(buffer);
  } else {
    throw new Error(
      'Accepted formats are JPEG, PNG, WebP, AVIF, MP4, WebM, WebVTT and PDF. Administrators may also upload sanitized SVG branding.'
    );
  }

  const checksum = createHash('sha256').update(buffer).digest('hex');
  const [found] = await db
    .select()
    .from(mediaAssets)
    .where(eq(mediaAssets.checksum, checksum))
    .limit(1);
  let duplicate = found;
  if (found && !(await storage.stat(found.storedFilename))) {
    // The row and the stored original recover independently. The bytes in hand
    // match the row's checksum, so a lost original is written back rather than
    // reported as imported while it cannot be served. The write holds the
    // asset's lock, as a deletion does: a deletion that committed first leaves
    // no row, and the file is imported as a new asset; one that follows waits
    // and then cleans the restored file up with the rest.
    [duplicate] = await db.transaction(async (tx) => {
      const [locked] = await tx
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.id, found.id))
        .limit(1)
        .for('update');
      if (locked && !(await storage.stat(locked.storedFilename)))
        await storage.write(locked.storedFilename, buffer, { overwrite: true });
      return [locked];
    });
  }
  if (duplicate) {
    const rows = await db
      .select()
      .from(mediaAssetLocalizations)
      .where(eq(mediaAssetLocalizations.mediaId, duplicate.id));
    const currentLocalizations = mediaLocalizationMap(rows, duplicate);
    if (options.preserveExistingMetadata) {
      return {
        asset: duplicate,
        localizations: currentLocalizations,
        duplicate: true
      };
    }

    const configuredLocales = await db
      .select({ code: siteLocales.code })
      .from(siteLocales);
    const submittedLocalizations = mediaLocalizationChanges(metadata);
    const localizations = { ...currentLocalizations };
    const configured = new Set(configuredLocales.map((locale) => locale.code));
    for (const locale of configured) {
      const submitted = submittedLocalizations[locale] ?? '';
      if (
        !Object.hasOwn(localizations, locale) ||
        (!localizations[locale] && submitted)
      ) {
        localizations[locale] = submitted;
      }
    }

    const enrichment = {
      sourceUrl:
        duplicate.sourceUrl || metadata.sourceUrl?.slice(0, 1000) || null,
      credit:
        duplicate.credit ||
        metadata.credit?.normalize('NFC').trim().slice(0, 500) ||
        null,
      ...legacyMediaAltFields(localizations, duplicate)
    };
    let resolvedDuplicate = duplicate;
    const rowsByLocale = new Map(rows.map((row) => [row.locale, row]));
    const saved = await db.transaction(async (tx) => {
      const changed =
        enrichment.sourceUrl !== duplicate.sourceUrl ||
        enrichment.credit !== duplicate.credit ||
        enrichment.altEn !== duplicate.altEn ||
        enrichment.altDe !== duplicate.altDe;
      if (changed) {
        const result = await tx
          .update(mediaAssets)
          .set({
            ...enrichment,
            lockVersion: duplicate.lockVersion + 1,
            updatedAt: new Date()
          })
          .where(
            and(
              eq(mediaAssets.id, duplicate.id),
              eq(mediaAssets.lockVersion, duplicate.lockVersion)
            )
          );
        if (affectedRowCount(result) !== 1) return false;
        resolvedDuplicate = {
          ...duplicate,
          ...enrichment,
          lockVersion: duplicate.lockVersion + 1
        };
      }
      for (const locale of configured) {
        const localized = rowsByLocale.get(locale);
        const alt = localizations[locale] ?? '';
        if (!localized) {
          await tx.insert(mediaAssetLocalizations).values({
            id: randomUUID(),
            mediaId: duplicate.id,
            locale,
            alt,
            lockVersion: 1
          });
        } else if (!localized.alt && alt) {
          await tx
            .update(mediaAssetLocalizations)
            .set({
              alt,
              lockVersion: localized.lockVersion + 1,
              updatedAt: new Date()
            })
            .where(
              and(
                eq(mediaAssetLocalizations.id, localized.id),
                eq(mediaAssetLocalizations.lockVersion, localized.lockVersion)
              )
            );
        }
      }
      return true;
    });
    if (!saved) {
      [resolvedDuplicate] = await db
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.id, duplicate.id))
        .limit(1);
      const latestRows = await db
        .select()
        .from(mediaAssetLocalizations)
        .where(eq(mediaAssetLocalizations.mediaId, duplicate.id));
      return {
        asset: resolvedDuplicate,
        localizations: mediaLocalizationMap(latestRows, resolvedDuplicate),
        duplicate: true
      };
    }
    return { asset: resolvedDuplicate, localizations, duplicate: true };
  }

  const id = randomUUID();
  const storedFilename = `originals/${id}${extension}`;
  await storage.write(storedFilename, buffer);
  const configuredLocales = await db
    .select({ code: siteLocales.code })
    .from(siteLocales);
  const configuredCodes = new Set(
    configuredLocales.map((locale) => locale.code)
  );
  const localizations = applyMediaLocalizationChanges(
    Object.fromEntries(configuredLocales.map((locale) => [locale.code, ''])),
    Object.fromEntries(
      Object.entries(mediaLocalizationChanges(metadata)).filter(([locale]) =>
        configuredCodes.has(locale)
      )
    )
  );
  const asset = {
    id,
    checksum,
    originalFilename: file.name.normalize('NFC'),
    storedFilename,
    mimeType,
    byteSize: buffer.byteLength,
    width,
    height,
    sourceUrl: metadata.sourceUrl?.slice(0, 1000) || null,
    credit: metadata.credit?.normalize('NFC').trim().slice(0, 500) || null,
    creditPending: false,
    ...legacyMediaAltFields(localizations),
    focalX: 50,
    focalY: 50,
    createdBy: actorId,
    seedOwned: false,
    lockVersion: 1
  };
  try {
    await db.transaction(async (tx) => {
      await tx.insert(mediaAssets).values(asset);
      if (configuredLocales.length) {
        await tx.insert(mediaAssetLocalizations).values(
          configuredLocales.map(({ code: locale }) => ({
            id: randomUUID(),
            mediaId: id,
            locale,
            alt: localizations[locale] ?? '',
            lockVersion: 1
          }))
        );
      }
      if (imageTypes.has(mimeType))
        await tx
          .insert(mediaJobs)
          .values({ id: randomUUID(), mediaId: id, status: 'queued' });
    });
  } catch (cause) {
    await storage.delete(storedFilename).catch(() => undefined);
    throw cause;
  }
  return { asset, localizations, duplicate: false };
}
