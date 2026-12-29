import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type {
  LocaleCode,
  TranslationFieldState
} from '@carlinacms/core/content-types';
import { db } from '@carlinacms/sveltekit/server/db';
import { fromJsonColumn } from '@carlinacms/sveltekit/server/db/json';
import { isDuplicateKeyError } from '@carlinacms/sveltekit/server/db/errors';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import {
  auditEvents,
  mediaAssets,
  pageGroups,
  pages,
  revisions
} from '@carlinacms/sveltekit/server/db/schema/core';
import {
  cloneBlocksForTranslation,
  normalizeTopLevelBlockIds,
  structuredBlocks,
  type TranslationBlockState
} from '@carlinacms/sveltekit/server/content/block-ids';
import {
  cleanSubmittedRichText,
  markupWarnings
} from '@carlinacms/sveltekit/server/content/removed-markup';
import {
  getSettings,
  mapDbPage
} from '@carlinacms/sveltekit/server/content/repository';
import { savePageMutation } from '@carlinacms/sveltekit/server/content/page-writer';
import {
  codedFieldErrors,
  pageDraftSchema
} from '@carlinacms/sveltekit/server/content/validation';
import {
  buildLegacyTranslationMetadata,
  createTranslationFieldState,
  evaluateTranslationReview
} from '@carlinacms/sveltekit/server/content/translation-metadata';
import {
  assembleApiBlocks,
  mergeApiBlockMetadata,
  validateRawBodyIdentity
} from './block-input';
import {
  getSiteConfiguration,
  getSiteLocale
} from '@carlinacms/sveltekit/server/locale';
import {
  getConfiguredCmsRegistry,
  getConfiguredSiteDefinition
} from '@carlinacms/core/application-context';
import type { ContentTypeLifecycle } from '@carlinacms/sveltekit/server/content/content-type-lifecycle';
import {
  cloneStructuredContentForTranslation,
  structuredReferenceValues
} from '@carlinacms/core/editable-surfaces';
import {
  mediaKind,
  structuredMediaReferences,
  validatePageStructuredContent
} from '@carlinacms/sveltekit/server/content/structured-content';
import {
  dataBlockMediaReferences,
  dataBlockReferenceValues,
  storedPageReferenceValues,
  validatePageBlocks
} from '@carlinacms/sveltekit/server/content/page-blocks';
import { findFirstMissingReference } from '@carlinacms/sveltekit/server/references';
import {
  richTextMediaIds,
  richTextMediaReferences,
  validateRichTextMediaReferences
} from '@carlinacms/sveltekit/server/content/media-references';
import {
  pageMediaReferences,
  replacePageMediaUsages
} from '@carlinacms/sveltekit/server/content/page-media-usages';
import {
  initialStructuredContentFor,
  isCreatablePageKind,
  standardPageKind
} from '@carlinacms/sveltekit/server/content/page-kinds';
import {
  activeRedirectFrom,
  collectionRouteForSlug,
  pagePath,
  slugCollectionRouteDetails
} from '@carlinacms/sveltekit/server/content/page-slug-service';
import {
  missingSiteLocaleConflict,
  siteBaselineConflict
} from '@carlinacms/sveltekit/server/site-baseline';

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const slugRedirected = (path: string) => ({
  ok: false as const,
  status: 409,
  message:
    'A redirect already leaves from this address, so the page could not be reached there. Remove the redirect first or choose another address.',
  details: { code: 'page.slug_redirected', params: { path } }
});

const slugCollectionRoute = (path: string, collection: { id: string }) => ({
  ok: false as const,
  status: 409,
  message:
    'A collection publishes its items under this address. Choose another address.',
  details: slugCollectionRouteDetails(path, collection)
});
export type ApiActor = {
  userId: string;
  apiKeyId: string;
  /**
   * Whether the actor may publish: a publisher or administrator staff
   * principal, or (on the legacy MCP surface) a credential holding the
   * `content:publish` scope. Distinct from `isAdmin`, which governs
   * admin-only fields and privileged media operations.
   */
  canPublish: boolean;
  isAdmin: boolean;
  ipAddress: string;
  surface?: 'admin' | 'frontend' | 'rest' | 'mcp';
};

export function apiPage(row: typeof pages.$inferSelect) {
  const page = mapDbPage(row);
  const { blocks } = structuredBlocks(
    page.bodyHtml,
    page.translationBlockState as TranslationBlockState | undefined
  );
  return { ...page, blocks };
}

export async function createSourcePage(
  input: Record<string, unknown>,
  actor: ApiActor
) {
  if (!db)
    return {
      ok: false as const,
      status: 503,
      message: 'The database is not configured.',
      details: { code: 'page.database_not_configured' }
    };
  const baselineConflict = await siteBaselineConflict();
  if (baselineConflict) return baselineConflict;
  const siteDefinition = getConfiguredSiteDefinition();
  const configuration = await getSiteConfiguration();
  const locale = String(input.locale ?? configuration.primaryLocale);
  if (
    !(await getSiteLocale(locale, { includeDrafts: true })) ||
    locale !== configuration.primaryLocale
  )
    return {
      ok: false as const,
      status: 400,
      message: 'Source pages must use the configured primary locale.',
      details: { code: 'page.primary_language_required' }
    };
  const h1 = String(input.h1 ?? '')
    .normalize('NFC')
    .trim();
  const slug = String(input.slug ?? '')
    .trim()
    .toLowerCase();
  const introduction = String(input.introduction ?? '')
    .normalize('NFC')
    .trim();
  if (!h1 || !introduction || !slugPattern.test(slug))
    return {
      ok: false as const,
      status: 400,
      message:
        'h1, introduction, and a lowercase hyphenated slug are required.',
      details: { code: 'page.create_fields_required' }
    };
  const registry = getConfiguredCmsRegistry();
  const kind =
    input.kind === undefined || input.kind === null || input.kind === ''
      ? standardPageKind
      : String(input.kind);
  if (!isCreatablePageKind(registry, kind))
    return {
      ok: false as const,
      status: 400,
      message:
        'Choose a page kind this site offers for new pages; the site overview lists them.',
      details: { code: 'page.kind_not_creatable' }
    };
  const defaultHeroVariant =
    (await getSettings(locale)).defaultHeroVariant === 'overlay'
      ? 'overlay'
      : 'split';
  const content = pageDraftSchema.safeParse({
    h1,
    eyebrow: String(input.eyebrow ?? ''),
    introduction,
    bodyHtml: String(input.bodyHtml ?? ''),
    heroVariant: input.heroVariant ?? defaultHeroVariant,
    heroAlt: String(input.heroAlt ?? ''),
    heroDecorative: Boolean(input.heroDecorative),
    heroFocalX: input.heroFocalX ?? 50,
    heroFocalY: input.heroFocalY ?? 50,
    seoTitle: String(input.seoTitle ?? `${h1} | ${siteDefinition.name}`),
    metaDescription: String(input.metaDescription ?? introduction),
    socialTitle: String(input.socialTitle ?? ''),
    socialDescription: String(input.socialDescription ?? ''),
    socialMediaId: input.socialMediaId ?? null,
    socialImageAlt: String(
      input.socialImageAlt ?? `${h1} — ${siteDefinition.name}`
    ),
    excludeFromSearch: Boolean(input.excludeFromSearch),
    structuredContent:
      input.structuredContent ??
      structuredClone(initialStructuredContentFor(registry, kind)),
    lockVersion: 1
  });
  if (!content.success)
    return {
      ok: false as const,
      status: 400,
      message: 'The page content is invalid or exceeds a field limit.',
      details: {
        code: 'page.content_invalid',
        codedFieldErrors: codedFieldErrors(content.error)
      }
    };
  const heroMediaId = input.heroMediaId ? String(input.heroMediaId) : null;
  const socialMediaId = input.socialMediaId
    ? String(input.socialMediaId)
    : null;
  for (const mediaId of [heroMediaId, socialMediaId].filter(
    (id): id is string => Boolean(id)
  )) {
    const [asset] = await db
      .select({ id: mediaAssets.id, mimeType: mediaAssets.mimeType })
      .from(mediaAssets)
      .where(eq(mediaAssets.id, mediaId))
      .limit(1);
    if (!asset?.mimeType.startsWith('image/'))
      return {
        ok: false as const,
        status: 400,
        message: 'Hero and social media must be images from the media library.',
        details: { code: 'page.hero_and_social_image_invalid' }
      };
  }
  const [owner] = await db
    .select({ id: pages.id })
    .from(pages)
    .where(and(eq(pages.locale, locale), eq(pages.slug, slug)))
    .limit(1);
  if (owner)
    return {
      ok: false as const,
      status: 409,
      message: 'That localized slug is already in use.',
      details: { code: 'page.slug_taken' }
    };
  const routedCollection = collectionRouteForSlug(slug);
  if (routedCollection)
    return slugCollectionRoute(pagePath(locale, slug), routedCollection);
  if (await activeRedirectFrom(db, pagePath(locale, slug)))
    return slugRedirected(pagePath(locale, slug));
  const groupId = randomUUID();
  const pageId = randomUUID();
  const cleanedBody = cleanSubmittedRichText(String(input.bodyHtml ?? ''));
  const bodyHtml = normalizeTopLevelBlockIds(cleanedBody.html).html;
  const embeddedMedia = richTextMediaReferences(bodyHtml);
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
        message: validation.message,
        details: { code: 'page.body_media_invalid' }
      };
  }
  const structured = validatePageStructuredContent({
    raw: content.data.structuredContent,
    registry,
    pageKind: kind,
    mode: 'draft',
    actorRole: actor.isAdmin ? 'admin' : 'editor'
  });
  if (!structured.valid) {
    return {
      ok: false as const,
      status: 400,
      message:
        'Structured page content does not match its registered editable surfaces.',
      details: { code: 'page.structured_content_invalid' },
      structuredContentIssues: structured.issues
    };
  }
  const blocks = validatePageBlocks({
    bodyHtml,
    registry,
    pageKind: kind,
    mode: 'draft',
    actorRole: actor.isAdmin ? 'admin' : 'editor'
  });
  if (!blocks.valid) {
    return {
      ok: false as const,
      status: 400,
      message:
        'Page blocks do not match this page kind or their registered data block schemas.',
      details: { code: 'page.blocks_invalid' },
      blockIssues: blocks.issues
    };
  }
  const structuredMedia = [
    ...structuredMediaReferences(structured.payload, structured.surfaces),
    ...dataBlockMediaReferences(bodyHtml, registry)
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
        message: `Structured media field ${invalid.path} references a missing or unsupported media item.`,
        details: { code: 'page.structured_media_invalid' }
      };
    }
  }
  const referenceEntries = [
    ...structuredReferenceValues(structured.payload, structured.surfaces),
    ...dataBlockReferenceValues(bodyHtml, registry)
  ];
  const creation = await db.transaction(async (tx) => {
    const missingReference = await findFirstMissingReference(
      tx,
      referenceEntries
    );
    if (missingReference) {
      return { ok: false as const, missingReference };
    }
    await tx.insert(pageGroups).values({
      id: groupId,
      defaultLocale: locale,
      sourcePageId: pageId,
      createdBy: actor.userId
    });
    await tx.insert(pages).values({
      id: pageId,
      seedKey: `page:custom:${groupId}`,
      pageGroupId: groupId,
      locale,
      slug,
      kind,
      status: 'draft',
      translationStatus: 'current',
      h1: content.data.h1,
      eyebrow: content.data.eyebrow || null,
      introduction: content.data.introduction,
      bodyHtml,
      structuredContent: structured.payload ?? null,
      heroVariant: content.data.heroVariant,
      heroMediaId,
      heroAlt: content.data.heroAlt || null,
      heroDecorative: content.data.heroDecorative,
      heroFocalX: content.data.heroFocalX,
      heroFocalY: content.data.heroFocalY,
      seoTitle: content.data.seoTitle || content.data.h1,
      metaDescription:
        content.data.metaDescription || content.data.introduction,
      socialTitle: content.data.socialTitle || null,
      socialDescription: content.data.socialDescription || null,
      socialMediaId,
      socialImageAlt: content.data.socialImageAlt || content.data.h1,
      excludeFromSearch: content.data.excludeFromSearch,
      lockVersion: 1,
      needsReview: false,
      seedOwned: false,
      editedSinceSeed: true
    });
    await replacePageMediaUsages(tx, pageId, [
      pageMediaReferences({
        heroMediaId,
        socialMediaId,
        bodyHtml,
        structuredMediaIds
      })
    ]);
    await tx.insert(auditEvents).values({
      id: randomUUID(),
      actorId: actor.userId,
      action: 'api.page.create-source',
      entityType: 'page',
      entityId: pageId,
      payload: {
        apiKeyId: actor.apiKeyId,
        pageGroupId: groupId,
        locale,
        kind,
        surface: actor.surface ?? 'rest'
      },
      ipAddress: actor.ipAddress
    });
    return { ok: true as const };
  });
  if (!creation.ok) {
    return {
      ok: false as const,
      status: 400,
      message: `Reference field ${creation.missingReference.path} points to a missing page or record.`,
      details: {
        code: 'reference_not_found',
        field: creation.missingReference.path,
        path: creation.missingReference.path
      }
    };
  }
  const [created] = await db
    .select()
    .from(pages)
    .where(eq(pages.id, pageId))
    .limit(1);
  // Nothing was on the page before, so removed markup is told, not refused.
  const removedMarkup = [
    ...markupWarnings(cleanedBody.removed),
    ...structured.removedMarkup
  ];
  return {
    ok: true as const,
    status: 201,
    page: apiPage(created),
    ...(removedMarkup.length ? { removedMarkup } : {})
  };
}

export async function createPageTranslation(
  sourcePageId: string,
  input: Record<string, unknown>,
  actor: ApiActor
) {
  if (!db)
    return {
      ok: false as const,
      status: 503,
      message: 'The database is not configured.',
      details: { code: 'page.database_not_configured' }
    };
  const targetLocale = String(input.locale ?? '');
  const [targetDefinition, configuration] = await Promise.all([
    getSiteLocale(targetLocale, { includeDrafts: true }),
    getSiteConfiguration()
  ]);
  const slug = String(input.slug ?? '')
    .trim()
    .toLowerCase();
  if (!targetDefinition || targetLocale === configuration.primaryLocale)
    return {
      ok: false as const,
      status: 400,
      message: 'A configured target locale is required.',
      details: { code: 'page.target_language_required' }
    };
  const localeConflict = await missingSiteLocaleConflict(targetLocale);
  if (localeConflict) return localeConflict;
  const targetId = randomUUID();
  try {
    const result = await db.transaction(async (tx) => {
      const [source] = await tx
        .select()
        .from(pages)
        .where(eq(pages.id, sourcePageId))
        .limit(1)
        .for('update');
      if (!source)
        return {
          ok: false as const,
          status: 404,
          message: 'Source page not found.',
          details: { code: 'page.source_not_found' }
        };
      if (source.locale !== configuration.primaryLocale || source.sourcePageId)
        return {
          ok: false as const,
          status: 400,
          message:
            'Translations must be created directly from the primary source page.',
          details: { code: 'page.translation_requires_original' }
        };
      if (!(source.kind === 'home' && slug === '') && !slugPattern.test(slug))
        return {
          ok: false as const,
          status: 400,
          message: 'A lowercase hyphenated slug is required.',
          details: { code: 'page.slug_invalid' }
        };
      if (source.locale === targetLocale)
        return {
          ok: false as const,
          status: 400,
          message: 'The target locale must differ from the source locale.',
          details: { code: 'page.translation_language_must_differ' }
        };
      const [existing] = await tx
        .select({ id: pages.id })
        .from(pages)
        .where(
          and(
            eq(pages.pageGroupId, source.pageGroupId),
            eq(pages.locale, targetLocale)
          )
        )
        .limit(1);
      const [slugOwner] = await tx
        .select({ id: pages.id })
        .from(pages)
        .where(and(eq(pages.locale, targetLocale), eq(pages.slug, slug)))
        .limit(1);
      if (existing)
        return {
          ok: false as const,
          status: 409,
          message: 'This translation already exists.',
          details: { code: 'page.translation_exists' }
        };
      if (slugOwner)
        return {
          ok: false as const,
          status: 409,
          message: 'That localized slug is already in use.',
          details: { code: 'page.slug_taken' }
        };
      const routedCollection = collectionRouteForSlug(slug);
      if (routedCollection)
        return slugCollectionRoute(
          pagePath(targetLocale, slug),
          routedCollection
        );
      if (await activeRedirectFrom(tx, pagePath(targetLocale, slug)))
        return slugRedirected(pagePath(targetLocale, slug));

      const cloned = cloneBlocksForTranslation(source.bodyHtml);
      const registry = getConfiguredCmsRegistry();
      const sourceValidation = validatePageStructuredContent({
        raw: fromJsonColumn(source.structuredContent),
        stored: fromJsonColumn(source.structuredContent),
        registry,
        pageKind: source.kind,
        mode: 'draft'
      });
      if (!sourceValidation.valid) {
        return {
          ok: false as const,
          status: 409,
          message:
            'The source structured content no longer matches its registered surface schema.',
          details: { code: 'page.structured_content_invalid' }
        };
      }
      const editableSurfaces = sourceValidation.surfaces;
      const sourceStructuredContent = sourceValidation.payload;
      const translatedStructured = cloneStructuredContentForTranslation(
        sourceStructuredContent,
        editableSurfaces
      );
      const translatedValidation = validatePageStructuredContent({
        raw: translatedStructured,
        current: undefined,
        // A translation starts with its source's layout, as its body does.
        stored: translatedStructured,
        source: sourceStructuredContent,
        registry,
        pageKind: source.kind,
        mode: 'draft',
        actorRole: 'code'
      });
      if (!translatedValidation.valid) {
        return {
          ok: false as const,
          status: 409,
          message:
            'The source structured content no longer matches its registered surface schema.',
          details: { code: 'page.structured_content_invalid' }
        };
      }
      const sourceBlocks = validatePageBlocks({
        bodyHtml: cloned.sourceHtml,
        registry,
        pageKind: source.kind,
        mode: 'draft',
        current: source.bodyHtml
      });
      const targetBlocks = validatePageBlocks({
        bodyHtml: cloned.targetHtml,
        registry,
        pageKind: source.kind,
        mode: 'draft',
        current: source.bodyHtml,
        source: cloned.sourceHtml,
        translationBlockState: cloned.state
      });
      if (!sourceBlocks.valid || !targetBlocks.valid) {
        return {
          ok: false as const,
          status: 409,
          message:
            'The source page blocks no longer match their registered data block schemas.',
          details: { code: 'page.blocks_invalid' },
          blockIssues: {
            source: sourceBlocks.issues,
            target: targetBlocks.issues
          }
        };
      }
      // A translation starts from its source, so only references the
      // source does not already hold are checked.
      const missingReference = await findFirstMissingReference(
        tx,
        [
          ...structuredReferenceValues(
            translatedValidation.payload,
            editableSurfaces
          ),
          ...dataBlockReferenceValues(cloned.targetHtml, registry)
        ],
        storedPageReferenceValues(source, registry)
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
      const [latest] = await tx
        .select()
        .from(revisions)
        .where(
          and(
            eq(revisions.entityType, 'page'),
            eq(revisions.entityId, source.id)
          )
        )
        .orderBy(desc(revisions.revisionNumber))
        .limit(1);
      if (cloned.sourceHtml !== source.bodyHtml) {
        const normalized = await tx
          .update(pages)
          .set({
            bodyHtml: cloned.sourceHtml,
            lockVersion: source.lockVersion + 1,
            updatedAt: new Date()
          })
          .where(
            and(
              eq(pages.id, source.id),
              eq(pages.lockVersion, source.lockVersion)
            )
          );
        if (affectedRowCount(normalized) !== 1)
          return {
            ok: false as const,
            status: 409,
            message:
              'The source page changed. Read it again before creating the translation.',
            details: { code: 'page.source_changed' }
          };
      }
      await tx.insert(pages).values({
        id: targetId,
        seedKey: source.seedKey,
        pageGroupId: source.pageGroupId,
        locale: targetLocale,
        slug,
        kind: source.kind,
        status: 'draft',
        needsReview: true,
        translationStatus: 'in_progress',
        sourcePageId: source.id,
        sourceRevisionNumber: latest?.revisionNumber ?? null,
        translationBlockState: cloned.state,
        translationFieldState: createTranslationFieldState(
          {
            ...source,
            structuredContent: sourceStructuredContent
          },
          'copied',
          editableSurfaces
        ),
        h1: source.h1,
        eyebrow: source.eyebrow,
        introduction: source.introduction,
        bodyHtml: cloned.targetHtml,
        structuredContent: translatedValidation.payload ?? null,
        heroVariant: source.heroVariant,
        heroMediaId: source.heroMediaId,
        heroAlt: source.heroAlt,
        heroDecorative: source.heroDecorative,
        heroFocalX: source.heroFocalX,
        heroFocalY: source.heroFocalY,
        seoTitle: source.seoTitle,
        metaDescription: source.metaDescription,
        socialTitle: source.socialTitle,
        socialDescription: source.socialDescription,
        socialMediaId: source.socialMediaId,
        socialImageAlt: source.socialImageAlt,
        excludeFromSearch: source.excludeFromSearch,
        lockVersion: 1,
        seedOwned: false,
        editedSinceSeed: true
      });
      await replacePageMediaUsages(tx, targetId, [
        pageMediaReferences({
          heroMediaId: source.heroMediaId,
          socialMediaId: source.socialMediaId,
          bodyHtml: cloned.targetHtml,
          structuredMediaIds: [
            ...structuredMediaReferences(
              translatedValidation.payload,
              editableSurfaces
            ).map((reference) => reference.mediaId),
            ...dataBlockMediaReferences(cloned.targetHtml, registry).map(
              (reference) => reference.mediaId
            )
          ]
        })
      ]);
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'api.translation.create',
        entityType: 'page',
        entityId: targetId,
        payload: {
          apiKeyId: actor.apiKeyId,
          sourcePageId: source.id,
          pageGroupId: source.pageGroupId,
          targetLocale,
          surface: actor.surface ?? 'rest'
        },
        ipAddress: actor.ipAddress
      });
      return { ok: true as const };
    });
    if (!result.ok) return result;
  } catch (cause) {
    if (isDuplicateKeyError(cause)) {
      return {
        ok: false as const,
        status: 409,
        message: 'This translation or localized slug was created concurrently.',
        details: { code: 'page.translation_created_concurrently' }
      };
    }
    throw cause;
  }
  const [created] = await db
    .select()
    .from(pages)
    .where(eq(pages.id, targetId))
    .limit(1);
  return { ok: true as const, status: 201, page: apiPage(created) };
}

export async function mutateApiPage(
  pageId: string,
  input: Record<string, unknown>,
  intent: 'save' | 'publish',
  actor: ApiActor,
  contentTypeLifecycle?: ContentTypeLifecycle,
  options: {
    auditAction?: string;
    auditContext?: Readonly<Record<string, unknown>>;
  } = {}
) {
  if (!db)
    return {
      ok: false as const,
      status: 503,
      body: {
        message: 'The database is not configured.',
        code: 'page.database_not_configured'
      }
    };
  if (intent === 'publish' && !actor.canPublish)
    return {
      ok: false as const,
      status: 403,
      body: {
        message: 'content:publish scope is required.',
        code: 'page.publish_scope_required'
      }
    };
  const [current] = await db
    .select()
    .from(pages)
    .where(eq(pages.id, pageId))
    .limit(1);
  if (!current)
    return {
      ok: false as const,
      status: 404,
      body: { message: 'Page not found.', code: 'page.not_found' }
    };
  let submittedBodyHtml = input.bodyHtml;
  let submittedTranslationBlockState = input.translationBlockState;
  if (input.blocks !== undefined) {
    const assembled = assembleApiBlocks(input.blocks);
    if (!assembled.ok)
      return {
        ok: false as const,
        status: 400,
        body: { message: assembled.message }
      };
    submittedBodyHtml = assembled.bodyHtml;
    if (Object.keys(assembled.metadata).length) {
      if (input.translationBlockState !== undefined)
        return {
          ok: false as const,
          status: 400,
          body: {
            message:
              'Send block translation metadata inline or in translationBlockState, not both.'
          }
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
          body: { message: mergedMetadata.message }
        };
      submittedTranslationBlockState = mergedMetadata.state;
    }
  } else if (input.bodyHtml !== undefined) {
    const identity = validateRawBodyIdentity(
      current.bodyHtml,
      String(input.bodyHtml)
    );
    if (!identity.ok)
      return {
        ok: false as const,
        status: 400,
        body: { message: identity.message }
      };
  }
  const merged = {
    h1: input.h1 ?? current.h1,
    eyebrow: input.eyebrow ?? current.eyebrow ?? '',
    introduction: input.introduction ?? current.introduction,
    bodyHtml: submittedBodyHtml ?? current.bodyHtml,
    heroMediaId:
      input.heroMediaId === undefined ? current.heroMediaId : input.heroMediaId,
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
    socialMediaId:
      input.socialMediaId === undefined
        ? current.socialMediaId
        : input.socialMediaId,
    socialImageAlt: input.socialImageAlt ?? current.socialImageAlt,
    excludeFromSearch: input.excludeFromSearch ?? current.excludeFromSearch,
    ...(submittedTranslationBlockState !== undefined
      ? { translationBlockState: submittedTranslationBlockState }
      : {}),
    ...(input.translationFieldState !== undefined
      ? { translationFieldState: input.translationFieldState }
      : {}),
    ...(input.structuredContent !== undefined
      ? { structuredContent: input.structuredContent }
      : {}),
    ...(input.reviewDecision !== undefined
      ? { reviewDecision: input.reviewDecision }
      : {}),
    ...(input.acknowledgeRemovedMarkup !== undefined
      ? { acknowledgeRemovedMarkup: input.acknowledgeRemovedMarkup }
      : {}),
    // Never borrow the stored version: a save without one must be refused.
    lockVersion: input.lockVersion
  };
  const result = await savePageMutation({
    pageId,
    input: merged,
    intent,
    access: {
      user: { id: actor.userId },
      isAdmin: actor.isAdmin,
      canPublish: actor.canPublish
    },
    ipAddress: actor.ipAddress,
    surface: actor.surface ?? 'rest',
    apiKeyId: actor.apiKeyId,
    contentTypeLifecycle,
    auditAction: options.auditAction,
    auditContext: options.auditContext
  });
  if (!result.ok)
    return { ok: false as const, status: result.status, body: result.body };
  const [updated] = await db
    .select()
    .from(pages)
    .where(eq(pages.id, pageId))
    .limit(1);
  return {
    ok: true as const,
    status: 200,
    body: { ...result.body, page: apiPage(updated) }
  };
}

export async function translationStatus(pageId: string) {
  if (!db) return null;
  const [page] = await db
    .select()
    .from(pages)
    .where(eq(pages.id, pageId))
    .limit(1);
  if (!page) return null;
  const [[latestSourceRevision], [source], configuration] = await Promise.all([
    page.sourcePageId
      ? db
          .select()
          .from(revisions)
          .where(
            and(
              eq(revisions.entityType, 'page'),
              eq(revisions.entityId, page.sourcePageId)
            )
          )
          .orderBy(desc(revisions.revisionNumber))
          .limit(1)
      : Promise.resolve([]),
    page.sourcePageId
      ? db.select().from(pages).where(eq(pages.id, page.sourcePageId)).limit(1)
      : Promise.resolve([]),
    getSiteConfiguration()
  ]);
  const blocks =
    fromJsonColumn<TranslationBlockState | null>(page.translationBlockState) ??
    {};
  const fields =
    fromJsonColumn<TranslationFieldState | null>(page.translationFieldState) ??
    {};
  const editableSurfaces = getConfiguredCmsRegistry().getEditableSurfacesFor(
    'page',
    page.kind
  );
  const metadata = source
    ? buildLegacyTranslationMetadata(source, page, blocks, fields, {
        surfaces: editableSurfaces
      })
    : { blocks, fields };
  const review = source
    ? evaluateTranslationReview(
        source,
        page,
        metadata.blocks,
        metadata.fields,
        configuration.translationReviewPolicy,
        false,
        editableSurfaces
      )
    : null;
  return {
    pageId: page.id,
    pageGroupId: page.pageGroupId,
    locale: page.locale as LocaleCode,
    status: page.translationStatus,
    sourcePageId: page.sourcePageId,
    translatedFromRevision: page.sourceRevisionNumber,
    latestSourceRevision: latestSourceRevision?.revisionNumber ?? null,
    outdated:
      page.translationStatus === 'outdated' ||
      Boolean(
        page.sourcePageId &&
        latestSourceRevision &&
        page.sourceRevisionNumber !== latestSourceRevision.revisionNumber
      ),
    needsReview: page.needsReview,
    reviewPolicy: configuration.translationReviewPolicy,
    review,
    blocks: metadata.blocks,
    fields: metadata.fields
  };
}
