import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, lt, or, sql, type SQL } from 'drizzle-orm';
import {
  applyMediaLocalizationChanges,
  groupMediaLocalizations,
  legacyMediaAltFields,
  mediaLocalizationChanges,
  mediaLocalizationMap,
  normalizeMediaAlt
} from '@carlinacms/core/media-localization';
import { db } from '@carlinacms/sveltekit/server/db';
import {
  auditEvents,
  mediaAssetLocalizations,
  mediaAssets,
  mediaVariants,
  pages
} from '@carlinacms/sveltekit/server/db/schema/core';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import { fromJsonColumn } from '@carlinacms/sveltekit/server/db/json';
import { importUpload } from '@carlinacms/sveltekit/server/media';
import {
  pageDraftSchema,
  validateForPublish
} from '@carlinacms/sveltekit/server/content/validation';
import { normalizeTopLevelBlockIds } from '@carlinacms/sveltekit/server/content/block-ids';
import {
  cleanSubmittedRichText,
  markupRefusal,
  markupWarnings
} from '@carlinacms/sveltekit/server/content/removed-markup';
import {
  reconcileTranslationMetadata,
  translationNeedsAttention
} from '@carlinacms/sveltekit/server/content/translation-metadata';
import type {
  TranslationBlockState,
  TranslationFieldState
} from '@carlinacms/core/content-types';
import {
  assembleApiBlocks,
  mergeApiBlockMetadata,
  validateRawBodyIdentity
} from './block-input';
import { apiPage, type ApiActor } from './operations';
import {
  decodeDateIdCursor,
  encodeDateIdCursor
} from '@carlinacms/sveltekit/server/keyset-cursor';
import { getSiteLocale } from '@carlinacms/sveltekit/server/locale';
import {
  getSiteConfiguration,
  getSiteLocales
} from '@carlinacms/sveltekit/server/locale';
import {
  getPage,
  getPageVariants
} from '@carlinacms/sveltekit/server/content/repository';
import { resolveSeoPresentation } from '@carlinacms/sveltekit/seo';
import {
  richTextMediaIds,
  richTextMediaReferences,
  validateRichTextMediaReferences
} from '@carlinacms/sveltekit/server/content/media-references';
import type { ResolvedBrandProfile } from '@carlinacms/core/brand';
import type { SiteSeoPayload } from '@carlinacms/core/site-seo';
import {
  getConfiguredCmsRegistry,
  getConfiguredSiteDefinition
} from '@carlinacms/core/application-context';
import {
  mediaKind,
  structuredMediaReferences,
  structuredPlainText,
  validatePageStructuredContent
} from '@carlinacms/sveltekit/server/content/structured-content';
import {
  dataBlockMediaReferences,
  dataBlockReferenceValues,
  storedPageReferenceValues,
  validatePageBlocks
} from '@carlinacms/sveltekit/server/content/page-blocks';
import { structuredReferenceValues } from '@carlinacms/core/editable-surfaces';
import { findFirstMissingReference } from '@carlinacms/sveltekit/server/references';
import { publicSiteOrigin } from '@carlinacms/sveltekit/server/public-origin';
import { readPageSchedule } from '@carlinacms/sveltekit/server/content/page-schedule-service';

export type PageListInput = {
  locale?: string;
  status?: 'draft' | 'published';
  translationStatus?:
    'missing' | 'in_progress' | 'needs_review' | 'current' | 'outdated';
  limit: number;
  cursor?: string;
};
export type MediaListInput = {
  limit: number;
  cursor?: string;
  query?: string;
  mimeTypes?: readonly string[];
};

function escapedMediaLikeValue(value: string) {
  return value.replace(/[!%_]/g, '!$&');
}

function mediaFilenameMatches(value: string) {
  return sql`${mediaAssets.originalFilename} LIKE ${`%${escapedMediaLikeValue(value)}%`} ESCAPE '!'`;
}

export async function listApiPages(input: PageListInput) {
  if (!db)
    return {
      ok: false as const,
      status: 503,
      message: 'The database is not configured.'
    };
  if (
    input.locale &&
    !(await getSiteLocale(input.locale, { includeDrafts: true }))
  ) {
    return {
      ok: false as const,
      status: 400,
      message: 'Unknown configured locale.'
    };
  }
  const cursor = decodeDateIdCursor(input.cursor);
  const conditions: SQL[] = [];
  if (input.locale) conditions.push(eq(pages.locale, input.locale));
  if (input.status) conditions.push(eq(pages.status, input.status));
  if (input.translationStatus)
    conditions.push(eq(pages.translationStatus, input.translationStatus));
  if (cursor)
    conditions.push(
      or(
        lt(pages.updatedAt, cursor.at),
        and(eq(pages.updatedAt, cursor.at), lt(pages.id, cursor.id))
      )!
    );
  const rows = await db
    .select()
    .from(pages)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(pages.updatedAt), desc(pages.id))
    .limit(input.limit + 1);
  const hasMore = rows.length > input.limit;
  const selected = rows.slice(0, input.limit);
  return {
    ok: true as const,
    status: 200,
    pages: selected.map((page) => ({
      id: page.id,
      pageGroupId: page.pageGroupId,
      locale: page.locale,
      slug: page.slug,
      kind: page.kind,
      status: page.status,
      translationStatus: page.translationStatus,
      h1: page.h1,
      lockVersion: page.lockVersion,
      updatedAt: page.updatedAt
    })),
    nextCursor:
      hasMore && selected.length
        ? encodeDateIdCursor({
            at: selected.at(-1)!.updatedAt,
            id: selected.at(-1)!.id
          })
        : null
  };
}

export async function validateApiPageMutation(
  pageId: string,
  input: Record<string, unknown>,
  actorRole: 'editor' | 'admin' = 'editor'
) {
  if (!db)
    return {
      ok: false as const,
      status: 503,
      message: 'The database is not configured.'
    };
  const [current] = await db
    .select()
    .from(pages)
    .where(eq(pages.id, pageId))
    .limit(1);
  if (!current)
    return { ok: false as const, status: 404, message: 'Page not found.' };
  if (Number(input.lockVersion) !== current.lockVersion) {
    return {
      ok: false as const,
      status: 409,
      message: 'The draft changed. Read it again before validating.',
      details: {
        code: 'page.changed_elsewhere',
        currentLockVersion: current.lockVersion
      }
    };
  }

  let proposedBodyHtml = input.bodyHtml ?? current.bodyHtml;
  let submittedTranslationBlockState = input.translationBlockState;
  if (input.blocks !== undefined) {
    const assembled = assembleApiBlocks(input.blocks);
    if (!assembled.ok)
      return { ok: false as const, status: 400, message: assembled.message };
    proposedBodyHtml = assembled.bodyHtml;
    if (Object.keys(assembled.metadata).length) {
      if (input.translationBlockState !== undefined)
        return {
          ok: false as const,
          status: 400,
          message:
            'Send block translation metadata inline or in translationBlockState, not both.'
        };
      const mergedMetadata = mergeApiBlockMetadata(
        fromJsonColumn<TranslationBlockState | null>(
          current.translationBlockState
        ),
        assembled.metadata
      );
      if (!mergedMetadata.ok)
        return {
          ok: false as const,
          status: 400,
          message: mergedMetadata.message
        };
      submittedTranslationBlockState = mergedMetadata.state;
    }
  } else if (input.bodyHtml !== undefined) {
    const identity = validateRawBodyIdentity(
      current.bodyHtml,
      String(input.bodyHtml)
    );
    if (!identity.ok)
      return { ok: false as const, status: 400, message: identity.message };
  }

  const requestedHero = input.heroMediaId;
  const heroMediaId =
    requestedHero === undefined
      ? current.heroMediaId
      : requestedHero
        ? String(requestedHero)
        : null;
  if (heroMediaId) {
    const [asset] = await db
      .select({ id: mediaAssets.id, mimeType: mediaAssets.mimeType })
      .from(mediaAssets)
      .where(eq(mediaAssets.id, heroMediaId))
      .limit(1);
    if (!asset?.mimeType.startsWith('image/'))
      return {
        ok: false as const,
        status: 400,
        message: 'Choose an image from the media library for the hero.'
      };
  }
  const requestedSocial = input.socialMediaId;
  const socialMediaId =
    requestedSocial === undefined
      ? current.socialMediaId
      : requestedSocial
        ? String(requestedSocial)
        : null;
  if (socialMediaId) {
    const [asset] = await db
      .select({ id: mediaAssets.id, mimeType: mediaAssets.mimeType })
      .from(mediaAssets)
      .where(eq(mediaAssets.id, socialMediaId))
      .limit(1);
    if (!asset?.mimeType.startsWith('image/'))
      return {
        ok: false as const,
        status: 400,
        message: 'Choose an image from the media library for social sharing.'
      };
  }

  const proposal = {
    h1: input.h1 ?? current.h1,
    eyebrow: input.eyebrow ?? current.eyebrow ?? '',
    introduction: input.introduction ?? current.introduction,
    bodyHtml: proposedBodyHtml,
    heroVariant: input.heroVariant ?? current.heroVariant,
    heroAlt: input.heroAlt ?? current.heroAlt ?? '',
    heroDecorative: input.heroDecorative ?? current.heroDecorative,
    heroFocalX: input.heroFocalX ?? current.heroFocalX,
    heroFocalY: input.heroFocalY ?? current.heroFocalY,
    seoTitle: input.seoTitle ?? current.seoTitle,
    metaDescription: input.metaDescription ?? current.metaDescription,
    socialTitle: input.socialTitle ?? current.socialTitle ?? '',
    socialDescription:
      input.socialDescription ?? current.socialDescription ?? '',
    socialMediaId,
    socialImageAlt: input.socialImageAlt ?? current.socialImageAlt,
    excludeFromSearch: input.excludeFromSearch ?? current.excludeFromSearch,
    ...(input.structuredContent !== undefined
      ? { structuredContent: input.structuredContent }
      : {}),
    ...(submittedTranslationBlockState !== undefined
      ? { translationBlockState: submittedTranslationBlockState }
      : {}),
    ...(input.translationFieldState !== undefined
      ? { translationFieldState: input.translationFieldState }
      : {}),
    lockVersion: current.lockVersion
  };
  const parsed = pageDraftSchema.safeParse(proposal);
  if (!parsed.success) {
    return {
      ok: true as const,
      status: 422,
      validation: {
        valid: false,
        fieldErrors: parsed.error.flatten().fieldErrors,
        currentLockVersion: current.lockVersion
      }
    };
  }

  const cleanedBody = cleanSubmittedRichText(
    String(proposedBodyHtml),
    current.bodyHtml
  );
  const normalizedBody = normalizeTopLevelBlockIds(cleanedBody.html).html;
  const embeddedMedia = richTextMediaReferences(normalizedBody);
  const embeddedMediaIds = richTextMediaIds(embeddedMedia);
  if (embeddedMediaIds.length) {
    const assets = await db
      .select({
        id: mediaAssets.id,
        mimeType: mediaAssets.mimeType
      })
      .from(mediaAssets)
      .where(inArray(mediaAssets.id, embeddedMediaIds));
    const validation = validateRichTextMediaReferences(embeddedMedia, assets);
    if (!validation.ok)
      return {
        ok: false as const,
        status: 400,
        message: validation.message
      };
  }
  const [source] = current.sourcePageId
    ? await db
        .select()
        .from(pages)
        .where(eq(pages.id, current.sourcePageId))
        .limit(1)
    : [];
  if (current.sourcePageId && !source) {
    return {
      ok: false as const,
      status: 409,
      message: 'The source page changed or was removed.',
      details: {
        code: 'page.source_changed_elsewhere',
        currentLockVersion: current.lockVersion
      }
    };
  }
  const currentStructured = fromJsonColumn(current.structuredContent);
  const registry = getConfiguredCmsRegistry();
  const structured = validatePageStructuredContent({
    raw:
      input.structuredContent !== undefined
        ? parsed.data.structuredContent
        : currentStructured,
    current: currentStructured,
    source: source ? fromJsonColumn(source.structuredContent) : undefined,
    registry,
    pageKind: current.kind,
    mode: 'publish',
    actorRole
  });
  if (!structured.valid) {
    return {
      ok: true as const,
      status: 422,
      validation: {
        valid: false,
        structuredContentIssues: structured.issues,
        currentLockVersion: current.lockVersion
      }
    };
  }
  const blocks = validatePageBlocks({
    bodyHtml: normalizedBody,
    registry,
    pageKind: current.kind,
    mode: 'publish',
    actorRole,
    current: current.bodyHtml,
    ...(source ? { source: source.bodyHtml } : {}),
    translationBlockState: {
      ...(fromJsonColumn<TranslationBlockState | null>(
        current.translationBlockState
      ) ?? {}),
      ...(parsed.data.translationBlockState as
        TranslationBlockState | undefined)
    }
  });
  if (!blocks.valid) {
    return {
      ok: true as const,
      status: 422,
      validation: {
        valid: false,
        blockIssues: blocks.issues,
        currentLockVersion: current.lockVersion
      }
    };
  }
  const structuredMedia = [
    ...structuredMediaReferences(structured.payload, structured.surfaces),
    ...dataBlockMediaReferences(normalizedBody, registry)
  ];
  const structuredMediaIds = [
    ...new Set(structuredMedia.map((item) => item.mediaId))
  ];
  if (structuredMediaIds.length) {
    const assets = await db
      .select({
        id: mediaAssets.id,
        mimeType: mediaAssets.mimeType
      })
      .from(mediaAssets)
      .where(inArray(mediaAssets.id, structuredMediaIds));
    const byId = new Map(assets.map((asset) => [asset.id, asset]));
    const invalid = structuredMedia.find((reference) => {
      const asset = byId.get(reference.mediaId);
      return (
        !asset ||
        (reference.acceptedKinds?.length &&
          !reference.acceptedKinds.includes(mediaKind(asset.mimeType)))
      );
    });
    if (invalid) {
      return {
        ok: false as const,
        status: 400,
        message: `Structured media field ${invalid.path} references a missing or unsupported media item.`
      };
    }
  }
  // The same reference check the save runs, so a valid dry run saves.
  const missingReference = await findFirstMissingReference(
    db,
    [
      ...structuredReferenceValues(structured.payload, structured.surfaces),
      ...dataBlockReferenceValues(normalizedBody, registry)
    ],
    storedPageReferenceValues(current, registry)
  );
  if (missingReference) {
    return {
      ok: false as const,
      status: 400,
      message: `Reference field ${missingReference.path} points to a missing page or record.`,
      details: {
        code: 'reference_not_found',
        field: missingReference.path,
        path: missingReference.path
      }
    };
  }
  let nextBlockState = fromJsonColumn<TranslationBlockState | null>(
    current.translationBlockState
  );
  let nextFieldState = fromJsonColumn<TranslationFieldState | null>(
    current.translationFieldState
  );
  let translationAttention = false;
  if (current.sourcePageId) {
    const nextTarget = {
      ...current,
      ...parsed.data,
      bodyHtml: normalizedBody,
      structuredContent: structured.payload
    };
    const metadata = reconcileTranslationMetadata({
      source,
      currentTarget: current,
      nextTarget,
      existingBlocks: nextBlockState,
      existingFields: nextFieldState,
      submittedBlocks: parsed.data.translationBlockState as
        TranslationBlockState | undefined,
      submittedFields: parsed.data.translationFieldState as
        TranslationFieldState | undefined,
      surfaces: structured.surfaces
    });
    nextBlockState = metadata.blocks;
    nextFieldState = metadata.fields;
    // As the page writer computes it on save.
    translationAttention = translationNeedsAttention(
      source,
      nextTarget,
      nextBlockState,
      nextFieldState,
      structured.surfaces
    );
  }
  const checks = await validateForPublish({
    ...parsed.data,
    hero: heroMediaId ? `/media/${heroMediaId}` : undefined,
    socialImage: socialMediaId
      ? `/media/${socialMediaId}/social.jpg`
      : undefined
  });
  if (translationAttention)
    checks.errors.push(
      'Resolve missing or outdated translation units before publishing.'
    );
  const removedMarkup = [
    ...markupWarnings(cleanedBody.removed),
    ...structured.removedMarkup
  ];
  for (const { code, message, params } of removedMarkup) {
    checks.warnings.push(message);
    checks.codedWarnings.push({ code, message, params });
  }
  // The save would be refused for these, so the dry run is not valid either.
  const refusal = markupRefusal(removedMarkup, input.acknowledgeRemovedMarkup);
  if (refusal) {
    checks.errors.push(refusal.message);
    checks.codedErrors.push({ code: refusal.code, message: refusal.message });
  }
  return {
    ok: true as const,
    status: 200,
    validation: {
      valid: checks.errors.length === 0,
      checks,
      ...(removedMarkup.length ? { removedMarkup } : {}),
      currentLockVersion: current.lockVersion,
      proposed: {
        ...proposal,
        bodyHtml: normalizedBody,
        structuredContent: structured.payload,
        heroMediaId,
        socialMediaId,
        translationBlockState: nextBlockState,
        translationFieldState: nextFieldState
      }
    }
  };
}

export async function listApiMedia(input: MediaListInput) {
  if (!db)
    return {
      ok: false as const,
      status: 503,
      message: 'The database is not configured.'
    };
  const cursor = decodeDateIdCursor(input.cursor);
  const conditions: SQL[] = [];
  if (cursor) {
    conditions.push(
      or(
        lt(mediaAssets.createdAt, cursor.at),
        and(eq(mediaAssets.createdAt, cursor.at), lt(mediaAssets.id, cursor.id))
      )!
    );
  }
  const filenameQuery = (input.query ?? '')
    .normalize('NFC')
    .trim()
    .slice(0, 120);
  if (filenameQuery) conditions.push(mediaFilenameMatches(filenameQuery));
  if (input.mimeTypes?.length) {
    conditions.push(inArray(mediaAssets.mimeType, [...input.mimeTypes]));
  }
  const rows = await db
    .select()
    .from(mediaAssets)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(mediaAssets.createdAt), desc(mediaAssets.id))
    .limit(input.limit + 1);
  const selected = rows.slice(0, input.limit);
  const [variants, localizationRows] = selected.length
    ? await Promise.all([
        db
          .select()
          .from(mediaVariants)
          .where(
            inArray(
              mediaVariants.mediaId,
              selected.map((asset) => asset.id)
            )
          ),
        db
          .select()
          .from(mediaAssetLocalizations)
          .where(
            inArray(
              mediaAssetLocalizations.mediaId,
              selected.map((asset) => asset.id)
            )
          )
      ])
    : [[], []];
  const byMedia = new Map<string, typeof variants>();
  for (const variant of variants)
    byMedia.set(variant.mediaId, [
      ...(byMedia.get(variant.mediaId) ?? []),
      variant
    ]);
  const localizationsByMedia = groupMediaLocalizations(localizationRows);
  return {
    ok: true as const,
    status: 200,
    assets: selected.map((asset) => {
      const localizations = mediaLocalizationMap(
        Object.entries(localizationsByMedia.get(asset.id) ?? {}).map(
          ([locale, alt]) => ({ locale, alt })
        ),
        asset
      );
      return {
        ...asset,
        ...legacyMediaAltFields(localizations, asset),
        localizations,
        src: `/media/${asset.id}`,
        variants: byMedia.get(asset.id) ?? []
      };
    }),
    nextCursor:
      rows.length > input.limit && selected.length
        ? encodeDateIdCursor({
            at: selected.at(-1)!.createdAt,
            id: selected.at(-1)!.id
          })
        : null
  };
}

export async function uploadApiMedia(
  input: { filename: string; mimeType: string; dataBase64: string },
  actor: ApiActor
) {
  const compact = input.dataBase64.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(compact) || compact.length % 4 !== 0) {
    return {
      ok: false as const,
      status: 400,
      message: 'dataBase64 is not valid standard Base64.'
    };
  }
  const bytes = Buffer.from(compact, 'base64');
  if (!bytes.length || bytes.length > 20 * 1024 * 1024)
    return {
      ok: false as const,
      status: 413,
      message: 'Media uploads must be between 1 byte and 20 MiB.'
    };
  try {
    const uploaded = await importUpload(
      new File([bytes], input.filename, { type: input.mimeType }),
      actor.userId,
      actor.isAdmin
    );
    if (db)
      await db.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'api.media.upload',
        entityType: 'media',
        entityId: uploaded.asset.id,
        payload: { apiKeyId: actor.apiKeyId, duplicate: uploaded.duplicate },
        ipAddress: actor.ipAddress
      });
    return {
      ok: true as const,
      status: uploaded.duplicate ? 200 : 202,
      asset: {
        ...uploaded.asset,
        ...legacyMediaAltFields(uploaded.localizations, uploaded.asset),
        localizations: uploaded.localizations,
        src: `/media/${uploaded.asset.id}`,
        duplicate: uploaded.duplicate
      }
    };
  } catch (cause) {
    return {
      ok: false as const,
      status: 400,
      message: cause instanceof Error ? cause.message : 'Upload failed.'
    };
  }
}

export async function updateApiMedia(
  mediaId: string,
  input: Record<string, unknown>,
  actor: ApiActor
) {
  if (!db)
    return {
      ok: false as const,
      status: 503,
      message: 'The database is not configured.'
    };
  const [current] = await db
    .select()
    .from(mediaAssets)
    .where(eq(mediaAssets.id, mediaId))
    .limit(1);
  if (!current)
    return {
      ok: false as const,
      status: 404,
      message: 'Media asset not found.'
    };
  if (Number(input.lockVersion) !== current.lockVersion)
    return {
      ok: false as const,
      status: 409,
      message:
        'This media asset changed elsewhere. Read it again before saving.',
      details: {
        code: 'media.changed_elsewhere',
        currentLockVersion: current.lockVersion
      }
    };
  const currentRows = await db
    .select()
    .from(mediaAssetLocalizations)
    .where(eq(mediaAssetLocalizations.mediaId, current.id));
  const currentLocalizations = mediaLocalizationMap(currentRows, current);
  const localizationChanges = mediaLocalizationChanges({
    localizations:
      input.localizations && typeof input.localizations === 'object'
        ? (input.localizations as Record<string, unknown>)
        : undefined,
    altEn: input.altEn as string | undefined,
    altDe: input.altDe as string | undefined
  });
  for (const locale of Object.keys(localizationChanges)) {
    if (!(await getSiteLocale(locale, { includeDrafts: true })))
      return {
        ok: false as const,
        status: 400,
        message: `Unknown configured locale: ${locale}`
      };
  }
  const nextLocalizations = applyMediaLocalizationChanges(
    currentLocalizations,
    localizationChanges
  );
  const focalPoint = (value: unknown, fallback: number) => {
    if (value === undefined) return fallback;
    const numeric = Number(value);
    return Number.isFinite(numeric)
      ? Math.min(100, Math.max(0, Math.round(numeric)))
      : fallback;
  };
  const update = {
    ...legacyMediaAltFields(nextLocalizations, current),
    credit:
      input.credit === undefined
        ? current.credit
        : normalizeMediaAlt(input.credit) || null,
    creditPending:
      input.creditPending === undefined
        ? current.creditPending
        : Boolean(input.creditPending),
    focalX: focalPoint(input.focalX, current.focalX),
    focalY: focalPoint(input.focalY, current.focalY),
    lockVersion: current.lockVersion + 1,
    updatedAt: new Date()
  };
  const saved = await db.transaction(async (tx) => {
    const result = await tx
      .update(mediaAssets)
      .set(update)
      .where(
        and(
          eq(mediaAssets.id, current.id),
          eq(mediaAssets.lockVersion, current.lockVersion)
        )
      );
    if (affectedRowCount(result) !== 1) return false;
    for (const [locale, alt] of Object.entries(localizationChanges)) {
      const [localized] = await tx
        .select()
        .from(mediaAssetLocalizations)
        .where(
          and(
            eq(mediaAssetLocalizations.mediaId, current.id),
            eq(mediaAssetLocalizations.locale, locale)
          )
        )
        .limit(1);
      if (localized)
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
      else
        await tx.insert(mediaAssetLocalizations).values({
          id: randomUUID(),
          mediaId: current.id,
          locale,
          alt,
          lockVersion: 1
        });
    }
    await tx.insert(auditEvents).values({
      id: randomUUID(),
      actorId: actor.userId,
      action: 'api.media.update',
      entityType: 'media',
      entityId: current.id,
      payload: {
        apiKeyId: actor.apiKeyId,
        locales: Object.keys(localizationChanges),
        surface: actor.surface ?? 'rest'
      },
      ipAddress: actor.ipAddress
    });
    return true;
  });
  if (!saved)
    return {
      ok: false as const,
      status: 409,
      message:
        'This media asset changed elsewhere. Read it again before saving.',
      details: { code: 'media.changed_elsewhere' }
    };
  const savedRows = await db
    .select()
    .from(mediaAssetLocalizations)
    .where(eq(mediaAssetLocalizations.mediaId, current.id));
  const savedLocalizations = mediaLocalizationMap(savedRows, update);
  return {
    ok: true as const,
    status: 200,
    asset: {
      ...current,
      ...update,
      ...legacyMediaAltFields(savedLocalizations, update),
      localizations: savedLocalizations,
      src: `/media/${current.id}`
    }
  };
}

type PageDecorator = <
  T extends import('@carlinacms/core/content-types').CorePageContent<string>
>(
  page: T
) => Promise<T>;

export interface PageSeoContext {
  defaultSocialImage?: string;
  brand?: ResolvedBrandProfile;
  siteSeo?: SiteSeoPayload;
  organization?: {
    name?: string;
    siteName?: string;
    street?: string;
    postalCode?: string;
    city?: string;
    phone?: string;
    email?: string;
  };
}

export type PageSeoContextLoader = (locale: string) => Promise<PageSeoContext>;

export async function getApiPage(pageId: string, decoratePage?: PageDecorator) {
  if (!db)
    return {
      ok: false as const,
      status: 503,
      message: 'The database is not configured.'
    };
  const [page] = await db
    .select()
    .from(pages)
    .where(eq(pages.id, pageId))
    .limit(1);
  if (!page)
    return { ok: false as const, status: 404, message: 'Page not found.' };
  const read = decoratePage ? await decoratePage(apiPage(page)) : apiPage(page);
  const schedule = await readPageSchedule(page.id);
  return {
    ok: true as const,
    status: 200,
    // The pending scheduled publication, as the page editor shows it, and
    // the version scheduling or cancelling must name.
    page: {
      ...read,
      scheduledPublication: schedule.pending,
      scheduleVersion: schedule.scheduleVersion
    }
  };
}

export async function previewApiPageSeo(
  pageId: string,
  decoratePage?: PageDecorator,
  loadSeoContext?: PageSeoContextLoader,
  source: 'draft' | 'published' = 'draft',
  siteUrl?: string
) {
  if (!db)
    return {
      ok: false as const,
      status: 503,
      message: 'The database is not configured.'
    };
  const [current] = await db
    .select()
    .from(pages)
    .where(eq(pages.id, pageId))
    .limit(1);
  if (!current)
    return { ok: false as const, status: 404, message: 'Page not found.' };
  const rawPage =
    source === 'published'
      ? await getPage(
          current.locale,
          { pageGroupId: current.pageGroupId },
          false
        )
      : apiPage(current);
  if (!rawPage || rawPage.id !== current.id) {
    return {
      ok: false as const,
      status: 404,
      message: 'This page does not have a current publication.'
    };
  }
  const [rawVariants, seoContext, configuration, locales] = await Promise.all([
    getPageVariants(current.pageGroupId, source === 'draft'),
    loadSeoContext
      ? loadSeoContext(current.locale)
      : Promise.resolve<PageSeoContext>({}),
    getSiteConfiguration(),
    getSiteLocales()
  ]);
  const page = decoratePage ? await decoratePage(rawPage) : rawPage;
  const variants = decoratePage
    ? await Promise.all(rawVariants.map((variant) => decoratePage(variant)))
    : rawVariants;
  const alternates = variants.filter((variant) => variant.id !== current.id);
  const siteDefinition = getConfiguredSiteDefinition();
  const presentation = resolveSeoPresentation(page, alternates, {
    site: siteDefinition,
    primaryLocale: configuration.primaryLocale,
    defaultSocialImage: seoContext.defaultSocialImage,
    organization: seoContext.organization,
    locales,
    brand: seoContext.brand,
    siteSeo: seoContext.siteSeo,
    siteUrl: publicSiteOrigin(siteUrl)
  });
  const seo = presentation.metadata;
  const structuredText = structuredPlainText(
    page.structuredContent,
    getConfiguredCmsRegistry().getEditableSurfacesFor('page', page.kind)
  );
  const extractedText = [
    page.h1,
    page.introduction,
    page.bodyHtml.replace(/<[^>]+>/g, ' '),
    structuredText
  ]
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  return {
    ok: true as const,
    status: 200,
    preview: {
      pageId,
      revision: {
        source,
        pageId: page.id,
        lockVersion: page.lockVersion,
        publishedAt: page.publishedAt ?? null,
        hasUnpublishedChanges:
          source === 'draft' ? Boolean(page.hasUnpublishedChanges) : false
      },
      lockVersion: page.lockVersion,
      ...seo,
      robots: seo.noindex ? 'noindex, nofollow' : 'index, follow',
      openGraph: {
        type: page.seo.openGraph?.type ?? 'website',
        locale:
          locales.find((locale) => locale.code === page.locale)?.ogLocale ??
          page.locale.replace('-', '_')
      },
      twitterCard: 'summary_large_image',
      contentExtraction: {
        characters: extractedText.length,
        words: extractedText ? extractedText.split(/\s+/).length : 0,
        structuredCharacters: structuredText.length
      },
      structuredData: presentation.structuredData
    }
  };
}
