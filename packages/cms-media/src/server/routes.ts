import { and, desc, eq, inArray, like, lt, or, sql } from 'drizzle-orm';
import { error, fail } from '@sveltejs/kit';
import {
  getConfiguredCmsRegistry,
  getConfiguredSiteDefinition
} from '@carlinacms/core/application-context';
import { mediaDerivativeFormatForExtension } from '@carlinacms/media/derivatives';
import {
  groupMediaLocalizations,
  legacyMediaAltFields,
  mediaLocalizationMap
} from '@carlinacms/media/localization';
import { importOpenverseMedia } from '@carlinacms/media/server/openverse-import';
import {
  downloadOpenversePreview,
  OpenverseApiError,
  searchOpenverseImages
} from '@carlinacms/media/server/openverse';
import { importUpload } from '@carlinacms/media/server/library';
import { deleteMediaAsset } from '@carlinacms/media/server/admin';
import { getMediaStorage } from '@carlinacms/media/server/storage';
import { updateApiMedia } from '@carlinacms/sveltekit/server/api/agent-operations';
import { db } from '@carlinacms/sveltekit/server/db';
import {
  mediaAssetLocalizations,
  mediaAssets,
  mediaVariants
} from '@carlinacms/sveltekit/server/db/schema/core';
import {
  getSiteConfiguration,
  getSiteLocales
} from '@carlinacms/sveltekit/server/locale';
import { requireEditor } from '@carlinacms/sveltekit/server/permissions';

const privateNoStore = { 'cache-control': 'private, no-store' };
const mediaPageSize = 48;

function normalizedMediaQuery(url: URL) {
  return String(url.searchParams.get('q') ?? '')
    .normalize('NFC')
    .trim()
    .slice(0, 120);
}

function escapedLikeValue(value: string) {
  return value.replace(/[!%_]/g, '!$&');
}

function mediaFilenameMatches(value: string) {
  return sql`${mediaAssets.originalFilename} LIKE ${`%${escapedLikeValue(value)}%`} ESCAPE '!'`;
}

function parseMediaCursor(value: string | null) {
  if (!value) return undefined;
  const separator = value.lastIndexOf('|');
  if (separator < 1) return undefined;
  const id = value.slice(separator + 1);
  const timestamp = Date.parse(value.slice(0, separator));
  if (!id || id.length > 36 || !Number.isFinite(timestamp)) {
    return undefined;
  }
  return { id, createdAt: new Date(timestamp) };
}

function encodeMediaCursor(asset: { id: string; createdAt: Date }) {
  return `${asset.createdAt.toISOString()}|${asset.id}`;
}

const immutableCacheControl = 'public, max-age=31536000, immutable';
/** For an address whose representation can change, such as `social.jpg`. */
const revalidatedCacheControl = 'public, max-age=3600, must-revalidate';

function mediaResponse(
  body: Uint8Array,
  mimeType: string,
  contentDisposition = 'inline',
  options: {
    status?: number;
    cacheControl?: string;
    etag?: string;
    lastModified?: Date;
    range?: {
      start: number;
      end: number;
      total: number;
    };
  } = {}
) {
  const responseBody = body.buffer.slice(
    body.byteOffset,
    body.byteOffset + body.byteLength
  ) as ArrayBuffer;
  const headers: Record<string, string> = {
    'content-type': mimeType,
    'content-length': String(body.byteLength),
    'cache-control': options.cacheControl ?? immutableCacheControl,
    'content-disposition': contentDisposition,
    'x-content-type-options': 'nosniff'
  };
  if (options.etag) headers.etag = options.etag;
  if (options.lastModified) {
    headers['last-modified'] = options.lastModified.toUTCString();
  }
  if (mimeType === 'application/pdf' || mimeType.startsWith('video/')) {
    headers['accept-ranges'] = 'bytes';
  }
  if (options.range) {
    headers['content-range'] =
      `bytes ${options.range.start}-${options.range.end}/${options.range.total}`;
  }
  if (mimeType === 'image/svg+xml') {
    headers['content-security-policy'] =
      "default-src 'none'; script-src 'none'; object-src 'none'; base-uri 'none'; sandbox";
  }
  return new Response(responseBody, {
    status: options.status,
    headers
  });
}

function notModifiedMedia(
  mimeType: string,
  etag: string,
  lastModified: Date,
  cacheControl = immutableCacheControl
) {
  return new Response(null, {
    status: 304,
    headers: {
      etag,
      'last-modified': lastModified.toUTCString(),
      'cache-control': cacheControl,
      'x-content-type-options': 'nosniff',
      ...(mimeType === 'application/pdf' || mimeType.startsWith('video/')
        ? { 'accept-ranges': 'bytes' }
        : {})
    }
  });
}

export function mediaEtagMatches(value: string | null, etag: string) {
  if (!value) return false;
  return value.split(',').some((candidate) => {
    const normalized = candidate.trim();
    return normalized === '*' || normalized.replace(/^W\//, '') === etag;
  });
}

export function mediaIfRangeMatches(
  value: string | null,
  etag: string,
  lastModified: Date
) {
  if (!value) return true;
  const normalized = value.trim();
  if (normalized.startsWith('"') || normalized.startsWith('W/')) {
    return normalized === etag;
  }
  const timestamp = Date.parse(normalized);
  return (
    Number.isFinite(timestamp) &&
    Math.floor(lastModified.getTime() / 1_000) <= Math.floor(timestamp / 1_000)
  );
}

export function parseMediaByteRange(value: string | null, total: number) {
  if (!value) return undefined;
  const match = value.match(/^bytes=(\d*)-(\d*)$/);
  if (!match || total < 1) return null;
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return null;
  let start;
  let end;
  if (!rawStart) {
    const suffixLength = Number(rawEnd);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
      return null;
    }
    start = Math.max(0, total - suffixLength);
    end = total - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd ? Number(rawEnd) : total - 1;
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      end < start ||
      start >= total
    ) {
      return null;
    }
    end = Math.min(end, total - 1);
  }
  return { start, end };
}

export function serveOriginalMedia(event: {
  params: { id: string };
  request: Request;
}) {
  return originalMediaResponse(event, immutableCacheControl);
}

async function originalMediaResponse(
  event: { params: { id: string }; request: Request },
  cacheControl: string
) {
  if (!db) error(404, 'Media not found.');
  const [asset] = await db
    .select()
    .from(mediaAssets)
    .where(eq(mediaAssets.id, event.params.id))
    .limit(1);
  if (!asset) error(404, 'Media not found.');
  const etag = `"sha256-${asset.checksum}"`;
  if (mediaEtagMatches(event.request.headers.get('if-none-match'), etag)) {
    return notModifiedMedia(
      asset.mimeType,
      etag,
      asset.updatedAt,
      cacheControl
    );
  }
  const storage = getMediaStorage();
  const rangeEnabled =
    asset.mimeType === 'application/pdf' || asset.mimeType.startsWith('video/');
  const requestedRange = rangeEnabled
    ? parseMediaByteRange(event.request.headers.get('range'), asset.byteSize)
    : undefined;
  const honorRange =
    requestedRange !== undefined &&
    mediaIfRangeMatches(
      event.request.headers.get('if-range'),
      etag,
      asset.updatedAt
    );
  const range = honorRange && requestedRange ? requestedRange : undefined;
  if (requestedRange === null && honorRange) {
    return new Response(null, {
      status: 416,
      headers: {
        'content-range': `bytes */${asset.byteSize}`,
        'accept-ranges': 'bytes',
        etag,
        'last-modified': asset.updatedAt.toUTCString(),
        'cache-control': cacheControl,
        'x-content-type-options': 'nosniff'
      }
    });
  }
  const body = await (
    range && storage.readRange
      ? storage.readRange(asset.storedFilename, range.start, range.end + 1)
      : storage
          .read(asset.storedFilename)
          .then((data) =>
            range ? data.subarray(range.start, range.end + 1) : data
          )
  ).catch(() => null);
  if (!body) error(404, 'Media not found.');
  return mediaResponse(
    body,
    asset.mimeType,
    rangeEnabled
      ? `inline; filename="${asset.originalFilename.replace(/["\\]/g, '_')}"`
      : 'inline',
    {
      status: range ? 206 : undefined,
      cacheControl,
      etag,
      lastModified: asset.updatedAt,
      ...(range
        ? {
            range: {
              ...range,
              total: asset.byteSize
            }
          }
        : {})
    }
  );
}

export async function serveMediaVariant(event: {
  params: { id: string; variant: string };
  request: Request;
}) {
  if (!db) error(404, 'Media variant not found.');
  const match = event.params.variant.match(/^(\d+)\.([a-z0-9]+)$/);
  if (!match) error(404, 'Media variant not found.');
  const width = Number(match[1]);
  const recipes = getConfiguredCmsRegistry().mediaDerivatives;
  const resolved = await (async () => {
    for (const kind of ['responsive', 'logo'] as const) {
      const kindRecipes = recipes.filter((recipe) => recipe.kind === kind);
      const definition = mediaDerivativeFormatForExtension(
        kindRecipes,
        match[2]
      );
      if (!definition) continue;
      const [variant] = await db
        .select()
        .from(mediaVariants)
        .where(
          and(
            eq(mediaVariants.mediaId, event.params.id),
            eq(mediaVariants.kind, kind),
            eq(mediaVariants.width, width),
            eq(mediaVariants.format, definition.format)
          )
        )
        .limit(1);
      if (variant) return { definition, variant };
    }
    return undefined;
  })();
  if (!resolved) error(404, 'Media variant not found.');
  const response = await variantResponse(
    resolved.variant,
    resolved.definition,
    event.request
  );
  if (!response) error(404, 'Media variant not found.');
  return response;
}

/** Width of the JPEG a page's social preview is served as. */
const socialImageWidth = 1200;

/**
 * `/media/<id>/social.jpg`, the address a page's social image is written
 * under. Serves the responsive JPEG of that width, as the static tier's
 * `social.jpg` is a 1200 px JPEG, and falls back to the original while the
 * worker has not derived it yet, for a source narrower than the width, for a
 * site whose recipes have no JPEG, and when the worker has just replaced the
 * variant's file. The address is not content-addressed, so caches revalidate
 * it hourly instead of keeping it for a year.
 */
export async function serveSocialImage(event: {
  params: { id: string };
  request: Request;
}) {
  if (!db) error(404, 'Media not found.');
  const jpeg = getConfiguredCmsRegistry()
    .mediaDerivatives.filter((recipe) => recipe.kind === 'responsive')
    .flatMap((recipe) => recipe.formats)
    .find((format) => format.format === 'jpeg');
  if (jpeg) {
    const [variant] = await db
      .select()
      .from(mediaVariants)
      .where(
        and(
          eq(mediaVariants.mediaId, event.params.id),
          eq(mediaVariants.kind, 'responsive'),
          eq(mediaVariants.width, socialImageWidth),
          eq(mediaVariants.format, jpeg.format)
        )
      )
      .limit(1);
    const response =
      variant &&
      (await variantResponse(variant, jpeg, event.request, {
        cacheControl: revalidatedCacheControl
      }));
    if (response) return response;
  }
  return originalMediaResponse(event, revalidatedCacheControl);
}

/** The variant's response, or `undefined` when its stored file is missing. */
async function variantResponse(
  variant: typeof mediaVariants.$inferSelect,
  definition: { mimeType: string },
  request: Request,
  options: { cacheControl?: string } = {}
) {
  const etag = `"variant-${variant.id}-${variant.updatedAt.getTime()}-${variant.byteSize}"`;
  if (mediaEtagMatches(request.headers.get('if-none-match'), etag)) {
    return notModifiedMedia(
      definition.mimeType,
      etag,
      variant.updatedAt,
      options.cacheControl
    );
  }
  const body = await getMediaStorage()
    .read(variant.storedFilename)
    .catch(() => null);
  if (!body) return undefined;
  return mediaResponse(body, definition.mimeType, 'inline', {
    cacheControl: options.cacheControl,
    etag,
    lastModified: variant.updatedAt
  });
}

export async function loadMediaAdmin(event: { locals: App.Locals; url: URL }) {
  const access = requireEditor(event.locals);
  const [locales, configuration] = await Promise.all([
    getSiteLocales({ includeDrafts: true }),
    getSiteConfiguration()
  ]);
  const targetLocales = locales.filter(
    (locale) => locale.code !== configuration.primaryLocale
  );
  const targetLocale =
    targetLocales.find(
      (locale) => locale.code === event.url.searchParams.get('target')
    )?.code ?? targetLocales[0]?.code;
  const shared = {
    siteName: getConfiguredSiteDefinition().name,
    locales,
    targetLocales,
    targetLocale,
    primaryLocale: configuration.primaryLocale,
    isAdmin: access.isAdmin
  };
  if (!db) return { assets: [], variants: [], ...shared };
  const query = normalizedMediaQuery(event.url);
  const cursor = parseMediaCursor(event.url.searchParams.get('cursor'));
  const cursorCondition = cursor
    ? or(
        lt(mediaAssets.createdAt, cursor.createdAt),
        and(
          eq(mediaAssets.createdAt, cursor.createdAt),
          lt(mediaAssets.id, cursor.id)
        )
      )
    : undefined;
  const assetResult = await db
    .select()
    .from(mediaAssets)
    .where(
      and(
        ...(query ? [mediaFilenameMatches(query)] : []),
        ...(cursorCondition ? [cursorCondition] : [])
      )
    )
    .orderBy(desc(mediaAssets.createdAt), desc(mediaAssets.id))
    .limit(mediaPageSize + 1);
  const hasMore = assetResult.length > mediaPageSize;
  const assetRows = assetResult.slice(0, mediaPageSize);
  const assetIds = assetRows.map((asset) => asset.id);
  const [variants, localizationRows] = assetIds.length
    ? await Promise.all([
        db
          .select()
          .from(mediaVariants)
          .where(inArray(mediaVariants.mediaId, assetIds)),
        db
          .select()
          .from(mediaAssetLocalizations)
          .where(inArray(mediaAssetLocalizations.mediaId, assetIds))
      ])
    : [[], []];
  const byMedia = groupMediaLocalizations(localizationRows);
  const assets = assetRows.map((asset) => {
    const localizations = mediaLocalizationMap(
      Object.entries(byMedia.get(asset.id) ?? {}).map(([locale, alt]) => ({
        locale,
        alt
      })),
      asset
    );
    return {
      ...asset,
      ...legacyMediaAltFields(localizations, asset),
      localizations
    };
  });
  return {
    assets,
    variants,
    query,
    hasMore,
    nextCursor:
      hasMore && assetRows.length
        ? encodeMediaCursor(assetRows.at(-1)!)
        : undefined,
    ...shared
  };
}

export const mediaAdminActions = {
  upload: async (event: { request: Request; locals: App.Locals }) => {
    const access = requireEditor(event.locals);
    const data = await event.request.formData();
    const file = data.get('file');
    if (!(file instanceof File)) {
      return fail(400, {
        success: false,
        message: 'Choose a file to upload.',
        code: 'media.choose_file'
      });
    }
    try {
      const result = await importUpload(file, access.user.id, access.isAdmin);
      return {
        success: true,
        message: result.duplicate
          ? 'This file already exists in the media library.'
          : 'Upload accepted. Responsive variants are queued.',
        code: result.duplicate
          ? 'media.already_exists'
          : 'media.upload_accepted'
      };
    } catch (cause) {
      return fail(400, {
        success: false,
        message: cause instanceof Error ? cause.message : 'Upload failed.'
      });
    }
  },
  delete: async (event: {
    request: Request;
    locals: App.Locals;
    getClientAddress(): string;
  }) => {
    const access = requireEditor(event.locals);
    const data = await event.request.formData();
    const result = await deleteMediaAsset(
      String(data.get('id') ?? ''),
      Number(data.get('lockVersion')),
      {
        userId: access.user.id,
        isAdmin: access.isAdmin,
        ipAddress: event.getClientAddress(),
        surface: 'admin'
      }
    );
    if (!result.ok) {
      return fail(result.status, {
        success: false,
        message: result.message,
        ...(result.code ? { code: result.code } : {}),
        ...(result.params ? { params: result.params } : {}),
        details: result.details
      });
    }
    return {
      success: true,
      message: `${result.data.filename} was deleted.`,
      code: 'media.deleted',
      params: { label: result.data.filename }
    };
  }
};

export async function listMediaForPicker(event: {
  locals: App.Locals;
  url: URL;
}) {
  requireEditor(event.locals);
  if (!db) return Response.json({ assets: [] });
  const query = normalizedMediaQuery(event.url);
  const cursor = parseMediaCursor(event.url.searchParams.get('cursor'));
  const acceptedMimeTypes = event.url.searchParams
    .getAll('mime')
    .map((value) => value.slice(0, 120))
    .filter(
      (value) =>
        /^(?:image|video|audio)\/[a-z0-9.+-]+$/i.test(value) ||
        value === 'application/pdf' ||
        value === 'text/vtt'
    );
  const cursorCondition = cursor
    ? or(
        lt(mediaAssets.createdAt, cursor.createdAt),
        and(
          eq(mediaAssets.createdAt, cursor.createdAt),
          lt(mediaAssets.id, cursor.id)
        )
      )
    : undefined;
  const assetResult = await db
    .select({
      id: mediaAssets.id,
      filename: mediaAssets.originalFilename,
      mimeType: mediaAssets.mimeType,
      width: mediaAssets.width,
      height: mediaAssets.height,
      altEn: mediaAssets.altEn,
      altDe: mediaAssets.altDe,
      credit: mediaAssets.credit,
      creditPending: mediaAssets.creditPending,
      sourceUrl: mediaAssets.sourceUrl,
      focalX: mediaAssets.focalX,
      focalY: mediaAssets.focalY,
      lockVersion: mediaAssets.lockVersion,
      createdAt: mediaAssets.createdAt
    })
    .from(mediaAssets)
    .where(
      and(
        acceptedMimeTypes.length
          ? inArray(mediaAssets.mimeType, acceptedMimeTypes)
          : like(mediaAssets.mimeType, 'image/%'),
        ...(query ? [mediaFilenameMatches(query)] : []),
        ...(cursorCondition ? [cursorCondition] : [])
      )
    )
    .orderBy(desc(mediaAssets.createdAt), desc(mediaAssets.id))
    .limit(mediaPageSize + 1);
  const hasMore = assetResult.length > mediaPageSize;
  const assets = assetResult.slice(0, mediaPageSize);
  const assetIds = assets.map((asset) => asset.id);
  const [variants, localizations] = assetIds.length
    ? await Promise.all([
        db
          .select()
          .from(mediaVariants)
          .where(inArray(mediaVariants.mediaId, assetIds)),
        db
          .select()
          .from(mediaAssetLocalizations)
          .where(inArray(mediaAssetLocalizations.mediaId, assetIds))
      ])
    : [[], []];
  const management = new Map(
    variants
      .filter((item) => item.kind === 'management' && item.format === 'webp')
      .map((item) => [item.mediaId, item])
  );
  const byMedia = groupMediaLocalizations(localizations);
  return Response.json({
    assets: assets.map(({ createdAt: _createdAt, ...asset }) => {
      const localizationMap = mediaLocalizationMap(
        Object.entries(byMedia.get(asset.id) ?? {}).map(([locale, alt]) => ({
          locale,
          alt
        })),
        asset
      );
      const managementVariant = management.get(asset.id);
      return {
        ...asset,
        ...legacyMediaAltFields(localizationMap, asset),
        localizations: localizationMap,
        src: `/media/${asset.id}`,
        thumbnail: managementVariant
          ? `/media/${asset.id}/${managementVariant.width}.webp`
          : `/media/${asset.id}`
      };
    }),
    hasMore,
    nextCursor:
      hasMore && assets.length ? encodeMediaCursor(assets.at(-1)!) : undefined
  });
}

export async function uploadMediaForPicker(event: {
  request: Request;
  locals: App.Locals;
}) {
  const access = requireEditor(event.locals);
  const data = await event.request.formData();
  const file = data.get('file');
  if (!(file instanceof File)) {
    return Response.json(
      {
        success: false,
        message: 'Choose a media file to upload.',
        code: 'media.choose_file'
      },
      { status: 400 }
    );
  }
  try {
    const result = await importUpload(file, access.user.id, access.isAdmin);
    const asset = result.asset;
    return Response.json({
      success: true,
      duplicate: result.duplicate,
      code: result.duplicate ? 'media.already_exists' : 'media.upload_accepted',
      message: result.duplicate
        ? 'This media file already exists.'
        : asset.mimeType.startsWith('image/')
          ? 'Upload accepted; responsive variants are being prepared.'
          : 'Upload accepted.',
      asset: {
        id: asset.id,
        filename: asset.originalFilename,
        mimeType: asset.mimeType,
        width: asset.width,
        height: asset.height,
        ...legacyMediaAltFields(result.localizations, asset),
        localizations: result.localizations,
        credit: 'credit' in asset ? (asset.credit ?? '') : '',
        creditPending: asset.creditPending,
        sourceUrl: 'sourceUrl' in asset ? (asset.sourceUrl ?? null) : null,
        focalX: asset.focalX ?? 50,
        focalY: asset.focalY ?? 50,
        lockVersion: asset.lockVersion,
        src: `/media/${asset.id}`,
        thumbnail: `/media/${asset.id}`
      }
    });
  } catch (cause) {
    return Response.json(
      {
        success: false,
        message: cause instanceof Error ? cause.message : 'Upload failed.'
      },
      { status: 400 }
    );
  }
}

export async function updateMediaFromAdmin(event: {
  params: { id: string };
  request: Request;
  locals: App.Locals;
  getClientAddress(): string;
}) {
  const access = requireEditor(event.locals);
  const input = (await event.request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!input) {
    return Response.json(
      { success: false, message: 'Invalid media update.' },
      { status: 400 }
    );
  }
  const result = await updateApiMedia(event.params.id, input, {
    userId: access.user.id,
    apiKeyId: 'admin-session',
    canPublish: access.canPublish,
    isAdmin: access.isAdmin,
    ipAddress: event.getClientAddress(),
    surface: 'admin'
  });
  if (!result.ok) {
    return Response.json(
      {
        success: false,
        conflict: result.status === 409,
        lockVersion: result.details?.currentLockVersion,
        message: result.message,
        details: result.details
      },
      { status: result.status }
    );
  }
  return Response.json({
    success: true,
    asset: {
      ...result.asset,
      filename: result.asset.originalFilename,
      src: `/media/${result.asset.id}`
    },
    message: 'Media details saved.'
  });
}

export async function searchOpenverseFromAdmin(event: {
  request: Request;
  locals: App.Locals;
}) {
  requireEditor(event.locals);
  const input = (await event.request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!input) {
    return Response.json(
      { success: false, message: 'Invalid Openverse search.' },
      { status: 400 }
    );
  }
  try {
    const data = await searchOpenverseImages(
      String(input.query ?? ''),
      Number(input.page ?? 1),
      {
        clientId: String(input.clientId ?? ''),
        clientSecret: String(input.clientSecret ?? '')
      }
    );
    return Response.json(
      { success: true, ...data },
      { headers: privateNoStore }
    );
  } catch (cause) {
    const browserFallback =
      cause instanceof OpenverseApiError &&
      cause.allowsAnonymousBrowserFallback;
    return Response.json(
      {
        success: false,
        message:
          cause instanceof Error ? cause.message : 'Openverse search failed.',
        fallback: browserFallback ? 'direct-anonymous' : null
      },
      {
        status: browserFallback ? 502 : 400,
        headers: privateNoStore
      }
    );
  }
}

export async function importOpenverseFromAdmin(event: {
  request: Request;
  locals: App.Locals;
  getClientAddress(): string;
}) {
  const access = requireEditor(event.locals);
  const input = (await event.request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!input) {
    return Response.json(
      { success: false, message: 'Invalid Openverse import.' },
      { status: 400 }
    );
  }
  const result = await importOpenverseMedia(
    String(input.id ?? ''),
    {
      userId: access.user.id,
      isAdmin: access.isAdmin,
      ipAddress: event.getClientAddress(),
      surface: 'admin'
    },
    {
      credentials: {
        clientId: String(input.clientId ?? ''),
        clientSecret: String(input.clientSecret ?? '')
      },
      fallbackCandidate:
        input.image &&
        typeof input.image === 'object' &&
        !Array.isArray(input.image)
          ? (input.image as Record<string, unknown>)
          : undefined
    }
  );
  return result.ok
    ? Response.json(
        { success: true, ...result.data },
        { headers: privateNoStore }
      )
    : Response.json(
        { success: false, message: result.message },
        { status: result.status, headers: privateNoStore }
      );
}

export async function previewOpenverseFromAdmin(event: {
  params: { id: string };
  locals: App.Locals;
}) {
  requireEditor(event.locals);
  try {
    const preview = await downloadOpenversePreview(event.params.id);
    return new Response(preview.buffer, {
      headers: {
        'content-type': preview.mimeType,
        'cache-control': 'private, max-age=3600',
        'x-content-type-options': 'nosniff'
      }
    });
  } catch (cause) {
    return Response.json(
      {
        message:
          cause instanceof Error
            ? cause.message
            : 'Openverse preview unavailable.'
      },
      { status: 404, headers: privateNoStore }
    );
  }
}
