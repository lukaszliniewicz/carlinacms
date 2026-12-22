import { and, desc, eq, inArray, lt, or, sql } from 'drizzle-orm';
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
import { downloadOpenversePreview } from '@carlinacms/media/server/openverse';
import { getMediaStorage } from '@carlinacms/media/server/storage';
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
import {
  requireAdmin,
  requireEditor
} from '@carlinacms/sveltekit/server/permissions';
import {
  operationContextFromEditor,
  type MediaOperationContract,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';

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

/**
 * The variant kinds `/media/<id>/<width>.<extension>` serves, in the order
 * that decides which one answers when two share a width and format.
 * `management` is the small copy the media library and the media picker show;
 * the original it is made from is public at `/media/<id>`.
 */
const servedVariantKinds = ['responsive', 'logo', 'management'] as const;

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
    for (const kind of servedVariantKinds) {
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

function adminContext(event: {
  locals: App.Locals;
  getClientAddress(): string;
}) {
  const access = requireEditor(event.locals);
  return operationContextFromEditor(access, event.getClientAddress(), 'admin');
}

export function createMediaAdminActions(registry: ServerOperationRegistry) {
  return {
    upload: async (event: {
      request: Request;
      locals: App.Locals;
      getClientAddress(): string;
    }) => {
      requireEditor(event.locals);
      const data = await event.request.formData();
      const file = data.get('file');
      if (!(file instanceof File)) {
        return fail(400, {
          success: false,
          message: 'Choose a file to upload.',
          code: 'media.choose_file'
        });
      }
      const result = await registry.invoke<
        MediaOperationContract['media.upload']['result']
      >('media.upload', { file }, adminContext(event));
      if (!result.ok) {
        return fail(400, {
          success: false,
          message: result.message
        });
      }
      const duplicate = result.data.duplicate === true;
      return {
        success: true,
        message: duplicate
          ? 'This file already exists in the media library.'
          : 'Upload accepted. Responsive variants are queued.',
        code: duplicate ? 'media.already_exists' : 'media.upload_accepted'
      };
    },
    delete: async (event: {
      request: Request;
      locals: App.Locals;
      getClientAddress(): string;
    }) => {
      requireAdmin(event.locals);
      const data = await event.request.formData();
      const result = await registry.invoke<
        MediaOperationContract['media.delete']['result']
      >(
        'media.delete',
        {
          id: String(data.get('id') ?? ''),
          lockVersion: Number(data.get('lockVersion'))
        },
        adminContext(event)
      );
      if (!result.ok) {
        return fail(result.status, {
          success: false,
          message: result.message,
          ...(result.code ? { code: result.code } : {}),
          ...(result.details ? { details: result.details } : {})
        });
      }
      return {
        success: true,
        message: `${String(result.data.filename)} was deleted.`,
        code: 'media.deleted',
        params: { label: String(result.data.filename) }
      };
    }
  };
}

export async function listMediaForPicker(
  event: {
    locals: App.Locals;
    url: URL;
    getClientAddress(): string;
  },
  registry: ServerOperationRegistry
) {
  const access = requireEditor(event.locals);
  const query = normalizedMediaQuery(event.url);
  const cursor = event.url.searchParams.get('cursor') ?? undefined;
  const acceptedMimeTypes = event.url.searchParams
    .getAll('mime')
    .map((value) => value.slice(0, 120))
    .filter(
      (value) =>
        /^(?:image|video|audio)\/[a-z0-9.+-]+$/i.test(value) ||
        value === 'application/pdf' ||
        value === 'text/vtt'
    );
  const mimeTypes = acceptedMimeTypes.length
    ? acceptedMimeTypes
    : ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/svg+xml'];
  const result = await registry.invoke<
    MediaOperationContract['media.list']['result']
  >(
    'media.list',
    {
      limit: mediaPageSize > 100 ? 100 : mediaPageSize,
      ...(cursor ? { cursor } : {}),
      ...(query ? { query } : {}),
      mimeTypes
    },
    operationContextFromEditor(access, event.getClientAddress(), 'admin')
  );
  if (!result.ok) {
    return Response.json(
      { success: false, message: result.message, assets: [] },
      { status: result.status }
    );
  }
  return Response.json({
    assets: result.assets.map((asset) => {
      const management = asset.variants.find(
        (variant) => variant.kind === 'management' && variant.format === 'webp'
      );
      // The picker's own field set: it renders `filename`, not the row's
      // `originalFilename`, and needs no storage keys.
      return {
        id: asset.id,
        filename: asset.originalFilename,
        mimeType: asset.mimeType,
        width: asset.width,
        height: asset.height,
        altEn: asset.altEn,
        altDe: asset.altDe,
        credit: asset.credit,
        creditPending: asset.creditPending,
        sourceUrl: asset.sourceUrl,
        focalX: asset.focalX,
        focalY: asset.focalY,
        lockVersion: asset.lockVersion,
        localizations: asset.localizations,
        src: `/media/${asset.id}`,
        thumbnail: management
          ? `/media/${asset.id}/${management.width}.webp`
          : `/media/${asset.id}`
      };
    }),
    hasMore: Boolean(result.nextCursor),
    nextCursor: result.nextCursor ?? undefined
  });
}

export async function uploadMediaForPicker(
  event: {
    request: Request;
    locals: App.Locals;
    getClientAddress(): string;
  },
  registry: ServerOperationRegistry
) {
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
  const result = await registry.invoke<
    MediaOperationContract['media.upload']['result']
  >(
    'media.upload',
    { file },
    operationContextFromEditor(access, event.getClientAddress(), 'admin')
  );
  if (!result.ok) {
    return Response.json(
      {
        success: false,
        message: result.message
      },
      { status: 400 }
    );
  }
  const asset = result.data;
  return Response.json({
    success: true,
    duplicate: asset.duplicate === true,
    code:
      asset.duplicate === true
        ? 'media.already_exists'
        : 'media.upload_accepted',
    message:
      asset.duplicate === true
        ? 'This media file already exists.'
        : String(asset.mimeType).startsWith('image/')
          ? 'Upload accepted; responsive variants are being prepared.'
          : 'Upload accepted.',
    asset: {
      ...asset,
      filename: asset.originalFilename,
      src: `/media/${String(asset.id)}`,
      thumbnail: `/media/${String(asset.id)}`
    }
  });
}

export async function updateMediaFromAdmin(
  event: {
    params: { id: string };
    request: Request;
    locals: App.Locals;
    getClientAddress(): string;
  },
  registry: ServerOperationRegistry
) {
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
  const result = await registry.invoke<
    MediaOperationContract['media.update']['result']
  >(
    'media.update',
    { id: event.params.id, input },
    operationContextFromEditor(access, event.getClientAddress(), 'admin')
  );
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

export async function searchOpenverseFromAdmin(
  event: {
    request: Request;
    locals: App.Locals;
    getClientAddress(): string;
  },
  registry: ServerOperationRegistry
) {
  const access = requireEditor(event.locals);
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
  const result = await registry.invoke<
    MediaOperationContract['media.openverse.search']['result']
  >(
    'media.openverse.search',
    {
      query: String(input.query ?? ''),
      page: Number(input.page ?? 1),
      credentials: {
        clientId: String(input.clientId ?? ''),
        clientSecret: String(input.clientSecret ?? '')
      }
    },
    operationContextFromEditor(access, event.getClientAddress(), 'admin')
  );
  return result.ok
    ? Response.json(
        { success: true, ...result.data },
        { headers: privateNoStore }
      )
    : Response.json(
        {
          success: false,
          message: result.message,
          fallback: result.fallback ?? null
        },
        {
          status: result.status,
          headers: privateNoStore
        }
      );
}

export async function importOpenverseFromAdmin(
  event: {
    request: Request;
    locals: App.Locals;
    getClientAddress(): string;
  },
  registry: ServerOperationRegistry
) {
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
  const result = await registry.invoke<
    MediaOperationContract['media.openverse.import']['result']
  >(
    'media.openverse.import',
    {
      id: String(input.id ?? ''),
      credentials: {
        clientId: String(input.clientId ?? ''),
        clientSecret: String(input.clientSecret ?? '')
      },
      ...(input.image &&
      typeof input.image === 'object' &&
      !Array.isArray(input.image)
        ? { fallbackCandidate: input.image as Record<string, unknown> }
        : {})
    },
    operationContextFromEditor(access, event.getClientAddress(), 'admin')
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
