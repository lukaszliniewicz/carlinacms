import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '@carlinacms/sveltekit/server/db';
import { fromJsonColumn } from '@carlinacms/sveltekit/server/db/json';
import {
  auditEvents,
  mediaAssets,
  pagePublications,
  pages,
  revisions,
  siteConfiguration
} from '@carlinacms/sveltekit/server/db/schema/core';
import type {
  TranslationBlockState,
  TranslationFieldState
} from '@carlinacms/core/content-types';
import { structuredReferenceValues } from '@carlinacms/core/editable-surfaces';
import { normalizeTopLevelBlockIds, structuredBlocks } from './block-ids';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import { mapDbPage } from './repository';
import {
  evaluateTranslationReview,
  markTranslationMetadataOutdated,
  reconcilePairedTranslationMetadata,
  translationNeedsAttention
} from './translation-metadata';
import {
  codedFieldErrors,
  pageDraftSchema,
  validateForPublish
} from './validation';
import { normalizeTranslationReviewPolicy } from '@carlinacms/sveltekit/server/locale';
import type { ContentTypeLifecycle } from './content-type-lifecycle';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import {
  mediaKind,
  structuredContentChanged,
  structuredMediaReferences,
  validatePageStructuredContent
} from './structured-content';
import {
  dataBlockMediaReferences,
  dataBlockReferenceValues,
  storedPageReferenceValues,
  validatePageBlocks
} from './page-blocks';
import { findFirstMissingReference } from '@carlinacms/sveltekit/server/references';
import {
  richTextMediaIds,
  richTextMediaReferences,
  validateRichTextMediaReferences
} from './media-references';
import {
  pageMediaReferences,
  publishedPageMediaReferences,
  replacePageMediaUsages
} from './page-media-usages';
import { cancelPendingPageSchedule } from './page-schedules';
import {
  cleanSubmittedRichText,
  markupRefusal,
  markupWarnings
} from './removed-markup';
import {
  redirectHidesPageMessage,
  redirectHidingPage
} from './page-slug-service';
import { redirectGuardedTransaction } from './redirect-lock';

type EditorAccess = {
  user: { id: string };
  isAdmin: boolean;
  /** Publish capability; omitted legacy access means "same as isAdmin". */
  canPublish?: boolean;
};
export type PagePairIntent =
  'save' | 'publish-source' | 'publish-target' | 'publish-both';

type PagePairMutationArgs = {
  pageGroupId: string;
  sourcePageId: string;
  targetPageId: string;
  sourceInput: Record<string, unknown>;
  targetInput: Record<string, unknown>;
  intent: PagePairIntent;
  reviewDecision?: 'publish_anyway';
  /** Saves although blocks on either page would be taken apart. */
  acknowledgeRemovedMarkup?: boolean;
  access: EditorAccess;
  ipAddress: string;
  contentTypeLifecycle?: ContentTypeLifecycle;
};

export type PagePairMutationResult =
  | { ok: true; status: 200; body: Record<string, unknown> }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409 | 422 | 503;
      body: Record<string, unknown>;
    };

class PagePairWriteConflict extends Error {
  constructor(
    readonly sourceLockVersion?: number,
    readonly targetLockVersion?: number
  ) {
    super('Concurrent page-pair update');
  }
}

const comparablePage = (page: Record<string, any>) => ({
  h1: page.h1,
  introduction: page.introduction,
  bodyHtml: page.bodyHtml,
  structuredContent: fromJsonColumn(page.structuredContent) ?? null,
  heroVariant: page.heroVariant === 'overlay' ? 'overlay' : 'split',
  heroMediaId: page.heroMediaId ?? null,
  heroAlt: page.heroAlt ?? '',
  heroDecorative: Boolean(page.heroDecorative),
  heroFocalX: Number(page.heroFocalX ?? 50),
  heroFocalY: Number(page.heroFocalY ?? 50),
  seoTitle: page.seoTitle,
  metaDescription: page.metaDescription,
  socialTitle: page.socialTitle ?? '',
  socialDescription: page.socialDescription ?? '',
  socialMediaId: page.socialMediaId ?? null,
  socialImageAlt: page.socialImageAlt,
  excludeFromSearch: Boolean(page.excludeFromSearch)
});

export async function savePagePairMutation(
  args: PagePairMutationArgs
): Promise<PagePairMutationResult> {
  const {
    pageGroupId,
    sourcePageId,
    targetPageId,
    sourceInput,
    targetInput,
    intent,
    reviewDecision,
    acknowledgeRemovedMarkup,
    access,
    ipAddress
  } = args;
  if (!db)
    return {
      ok: false,
      status: 503,
      body: {
        success: false,
        code: 'page.database_not_configured',
        message: 'The database is not configured.'
      }
    };
  if (intent !== 'save' && !(access.canPublish ?? access.isAdmin)) {
    return {
      ok: false,
      status: 403,
      body: {
        success: false,
        code: 'page.publish_not_allowed',
        message: 'Publisher access is required to publish.'
      }
    };
  }
  if (!sourcePageId || !targetPageId || sourcePageId === targetPageId) {
    return {
      ok: false,
      status: 400,
      body: {
        success: false,
        code: 'page.pair_required',
        message: 'A valid source and target page pair is required.'
      }
    };
  }

  const parsedSource = pageDraftSchema.safeParse(sourceInput);
  const parsedTarget = pageDraftSchema.safeParse(targetInput);
  if (!parsedSource.success || !parsedTarget.success) {
    return {
      ok: false,
      status: 400,
      body: {
        success: false,
        code: 'page.review_fields_both_pages',
        message: 'Review the highlighted fields on both pages.',
        fieldErrors: {
          source: parsedSource.success
            ? {}
            : parsedSource.error.flatten().fieldErrors,
          target: parsedTarget.success
            ? {}
            : parsedTarget.error.flatten().fieldErrors
        },
        codedFieldErrors: {
          source: parsedSource.success
            ? {}
            : codedFieldErrors(parsedSource.error),
          target: parsedTarget.success
            ? {}
            : codedFieldErrors(parsedTarget.error)
        }
      }
    };
  }

  try {
    return await redirectGuardedTransaction(
      intent !== 'save',
      async (tx): Promise<PagePairMutationResult> => {
        const [configuration] = await tx
          .select({
            translationReviewPolicy: siteConfiguration.translationReviewPolicy
          })
          .from(siteConfiguration)
          .where(eq(siteConfiguration.id, 'site'))
          .limit(1);
        const reviewPolicy = normalizeTranslationReviewPolicy(
          configuration?.translationReviewPolicy
        );
        // Every writer uses source-first lock ordering to avoid pair deadlocks.
        const [currentSource] = await tx
          .select()
          .from(pages)
          .where(eq(pages.id, sourcePageId))
          .limit(1)
          .for('update');
        const lockedTargets = currentSource
          ? await tx
              .select()
              .from(pages)
              .where(
                and(
                  eq(pages.pageGroupId, pageGroupId),
                  eq(pages.sourcePageId, currentSource.id)
                )
              )
              .orderBy(asc(pages.id))
              .for('update')
          : [];
        const currentTarget = lockedTargets.find(
          (page) => page.id === targetPageId
        );
        if (!currentSource || !currentTarget)
          return {
            ok: false,
            status: 404,
            body: {
              success: false,
              code: 'page.pair_not_found',
              message: 'Page pair not found.'
            }
          };
        if (
          currentSource.pageGroupId !== pageGroupId ||
          currentTarget.pageGroupId !== pageGroupId ||
          currentSource.sourcePageId ||
          currentTarget.sourcePageId !== currentSource.id
        ) {
          return {
            ok: false,
            status: 409,
            body: {
              success: false,
              conflict: true,
              code: 'page.pair_relationship_changed',
              message: 'The page relationship changed. Reload before saving.'
            }
          };
        }
        if (
          currentSource.lockVersion !== parsedSource.data.lockVersion ||
          currentTarget.lockVersion !== parsedTarget.data.lockVersion
        ) {
          return {
            ok: false,
            status: 409,
            body: {
              success: false,
              conflict: true,
              code: 'page.pair_changed_elsewhere',
              sourceLockVersion: currentSource.lockVersion,
              targetLockVersion: currentTarget.lockVersion,
              message:
                'One side of this page pair changed in another session. Reload before saving.'
            }
          };
        }

        const resolveHero = async (
          raw: Record<string, unknown>,
          current: typeof currentSource
        ) => {
          const requested = raw.heroMediaId;
          const heroMediaId =
            requested === undefined
              ? current.heroMediaId
              : requested
                ? String(requested)
                : null;
          if (heroMediaId) {
            const [asset] = await tx
              .select({ id: mediaAssets.id, mimeType: mediaAssets.mimeType })
              .from(mediaAssets)
              .where(eq(mediaAssets.id, heroMediaId))
              .limit(1);
            if (!asset?.mimeType.startsWith('image/'))
              return { error: true as const, heroMediaId: null };
          }
          return { error: false as const, heroMediaId };
        };
        const sourceHero = await resolveHero(sourceInput, currentSource);
        const targetHero = await resolveHero(targetInput, currentTarget);
        if (sourceHero.error || targetHero.error) {
          return {
            ok: false,
            status: 400,
            body: {
              success: false,
              code: 'page.hero_image_invalid',
              message: 'A selected hero image no longer exists.'
            }
          };
        }

        // Same rule as the single-page writer: absent keeps the current social
        // image, null or empty removes it, and an id must name an image asset.
        const resolveSocialMedia = async (
          raw: Record<string, unknown>,
          current: typeof currentSource
        ) => {
          const requested = raw.socialMediaId;
          const socialMediaId =
            requested === undefined
              ? current.socialMediaId
              : requested
                ? String(requested)
                : null;
          if (socialMediaId) {
            const [asset] = await tx
              .select({ id: mediaAssets.id, mimeType: mediaAssets.mimeType })
              .from(mediaAssets)
              .where(eq(mediaAssets.id, socialMediaId))
              .limit(1);
            if (!asset?.mimeType.startsWith('image/'))
              return { error: true as const, socialMediaId: null };
          }
          return { error: false as const, socialMediaId };
        };
        const sourceSocial = await resolveSocialMedia(
          sourceInput,
          currentSource
        );
        const targetSocial = await resolveSocialMedia(
          targetInput,
          currentTarget
        );
        if (sourceSocial.error || targetSocial.error) {
          return {
            ok: false,
            status: 400,
            body: {
              success: false,
              code: 'page.social_image_invalid',
              message: 'A selected social image no longer exists.'
            }
          };
        }

        // Cleaned from the input, as the single-page writer does, so what the
        // clean-up takes out is known.
        const cleanedSource = cleanSubmittedRichText(
          String(sourceInput.bodyHtml),
          currentSource.bodyHtml
        );
        const cleanedTarget = cleanSubmittedRichText(
          String(targetInput.bodyHtml),
          currentTarget.bodyHtml
        );
        const sourceBody = normalizeTopLevelBlockIds(cleanedSource.html).html;
        const targetBody = normalizeTopLevelBlockIds(cleanedTarget.html).html;
        const sourceEmbeddedMedia = richTextMediaReferences(sourceBody);
        const targetEmbeddedMedia = richTextMediaReferences(targetBody);
        const embeddedMedia = [...sourceEmbeddedMedia, ...targetEmbeddedMedia];
        const embeddedMediaIds = richTextMediaIds(embeddedMedia);
        if (embeddedMediaIds.length) {
          const assets = await tx
            .select({
              id: mediaAssets.id,
              mimeType: mediaAssets.mimeType
            })
            .from(mediaAssets)
            .where(inArray(mediaAssets.id, embeddedMediaIds));
          const validation = validateRichTextMediaReferences(
            embeddedMedia,
            assets
          );
          if (!validation.ok)
            return {
              ok: false,
              status: 400,
              body: {
                success: false,
                code: 'page.body_media_invalid',
                message: validation.message
              }
            };
        }
        const publishSource =
          intent === 'publish-source' || intent === 'publish-both';
        const publishTarget =
          intent === 'publish-target' || intent === 'publish-both';
        const registry = getConfiguredCmsRegistry();
        const currentSourceStructured = fromJsonColumn(
          currentSource.structuredContent
        );
        const currentTargetStructured = fromJsonColumn(
          currentTarget.structuredContent
        );
        const sourceStructured = validatePageStructuredContent({
          raw: Object.prototype.hasOwnProperty.call(
            sourceInput,
            'structuredContent'
          )
            ? parsedSource.data.structuredContent
            : currentSourceStructured,
          current: currentSourceStructured,
          registry,
          pageKind: currentSource.kind,
          mode: publishSource ? 'publish' : 'draft',
          actorRole: access.isAdmin ? 'admin' : 'editor'
        });
        const targetStructured = validatePageStructuredContent({
          raw: Object.prototype.hasOwnProperty.call(
            targetInput,
            'structuredContent'
          )
            ? parsedTarget.data.structuredContent
            : currentTargetStructured,
          current: currentTargetStructured,
          source: sourceStructured.payload,
          registry,
          pageKind: currentTarget.kind,
          mode: publishTarget ? 'publish' : 'draft',
          actorRole: access.isAdmin ? 'admin' : 'editor'
        });
        if (!sourceStructured.valid || !targetStructured.valid) {
          return {
            ok: false,
            status: publishSource || publishTarget ? 422 : 400,
            body: {
              success: false,
              code: 'page.structured_content_invalid',
              message:
                'Structured page content does not match its registered editable surfaces.',
              structuredContentIssues: {
                source: sourceStructured.issues,
                target: targetStructured.issues
              },
              sourceLockVersion: currentSource.lockVersion,
              targetLockVersion: currentTarget.lockVersion
            }
          };
        }
        const actorRole = access.isAdmin ? 'admin' : 'editor';
        const sourceBlocks = validatePageBlocks({
          bodyHtml: sourceBody,
          registry,
          pageKind: currentSource.kind,
          mode: publishSource ? 'publish' : 'draft',
          actorRole,
          current: currentSource.bodyHtml
        });
        const targetBlocks = validatePageBlocks({
          bodyHtml: targetBody,
          registry,
          pageKind: currentTarget.kind,
          mode: publishTarget ? 'publish' : 'draft',
          actorRole,
          current: currentTarget.bodyHtml,
          source: sourceBody,
          translationBlockState: {
            ...(fromJsonColumn<TranslationBlockState | null>(
              currentTarget.translationBlockState
            ) ?? {}),
            ...(parsedTarget.data.translationBlockState as
              TranslationBlockState | undefined)
          }
        });
        if (!sourceBlocks.valid || !targetBlocks.valid) {
          return {
            ok: false,
            status: publishSource || publishTarget ? 422 : 400,
            body: {
              success: false,
              code: 'page.blocks_invalid',
              message:
                'Page blocks do not match this page kind or their registered data block schemas.',
              blockIssues: {
                source: sourceBlocks.issues,
                target: targetBlocks.issues
              },
              sourceLockVersion: currentSource.lockVersion,
              targetLockVersion: currentTarget.lockVersion
            }
          };
        }
        const removedMarkup = {
          source: [
            ...markupWarnings(cleanedSource.removed),
            ...sourceStructured.removedMarkup
          ],
          target: [
            ...markupWarnings(cleanedTarget.removed),
            ...targetStructured.removedMarkup
          ]
        };
        const markupRemoved =
          removedMarkup.source.length + removedMarkup.target.length > 0;
        const refusal = markupRefusal(
          [...removedMarkup.source, ...removedMarkup.target],
          acknowledgeRemovedMarkup
        );
        if (refusal) {
          return {
            ok: false,
            status: 422,
            body: {
              ...refusal,
              removedMarkup,
              sourceLockVersion: currentSource.lockVersion,
              targetLockVersion: currentTarget.lockVersion
            }
          };
        }
        const sourceStructuredMedia = [
          ...structuredMediaReferences(
            sourceStructured.payload,
            sourceStructured.surfaces
          ),
          ...dataBlockMediaReferences(sourceBody, registry)
        ];
        const targetStructuredMedia = [
          ...structuredMediaReferences(
            targetStructured.payload,
            targetStructured.surfaces
          ),
          ...dataBlockMediaReferences(targetBody, registry)
        ];
        const structuredMedia = [
          ...sourceStructuredMedia,
          ...targetStructuredMedia
        ];
        const structuredMediaIds = [
          ...new Set(structuredMedia.map((item) => item.mediaId))
        ];
        const structuredAssets = structuredMediaIds.length
          ? await tx
              .select({
                id: mediaAssets.id,
                mimeType: mediaAssets.mimeType
              })
              .from(mediaAssets)
              .where(inArray(mediaAssets.id, structuredMediaIds))
          : [];
        const assetById = new Map(
          structuredAssets.map((asset) => [asset.id, asset])
        );
        const invalidStructuredMedia = structuredMedia.find((reference) => {
          const asset = assetById.get(reference.mediaId);
          return (
            !asset ||
            (reference.acceptedKinds?.length &&
              !reference.acceptedKinds.includes(mediaKind(asset.mimeType)))
          );
        });
        if (invalidStructuredMedia) {
          return {
            ok: false,
            status: 400,
            body: {
              success: false,
              code: 'page.structured_media_invalid',
              message: `Structured media field ${invalidStructuredMedia.path} references a missing or unsupported media item.`
            }
          };
        }
        const sourceMissingReference = await findFirstMissingReference(
          tx,
          [
            ...structuredReferenceValues(
              sourceStructured.payload,
              sourceStructured.surfaces
            ),
            ...dataBlockReferenceValues(sourceBody, registry)
          ],
          storedPageReferenceValues(currentSource, registry)
        );
        const targetMissingReference = sourceMissingReference
          ? undefined
          : await findFirstMissingReference(
              tx,
              [
                ...structuredReferenceValues(
                  targetStructured.payload,
                  targetStructured.surfaces
                ),
                ...dataBlockReferenceValues(targetBody, registry)
              ],
              storedPageReferenceValues(currentTarget, registry)
            );
        const missingReference =
          sourceMissingReference ?? targetMissingReference;
        if (missingReference) {
          const side = sourceMissingReference ? 'source' : 'target';
          return {
            ok: false,
            status: 400,
            body: {
              success: false,
              code: 'reference_not_found',
              message: `${side === 'source' ? 'Source' : 'Target'} reference field ${missingReference.path} points to a missing page or record.`,
              field: missingReference.path,
              path: missingReference.path,
              side
            }
          };
        }
        const nextSource = {
          ...currentSource,
          ...parsedSource.data,
          bodyHtml: sourceBody,
          structuredContent: sourceStructured.payload,
          heroMediaId: sourceHero.heroMediaId,
          socialMediaId: sourceSocial.socialMediaId,
          seoTitle: parsedSource.data.seoTitle || parsedSource.data.h1,
          metaDescription:
            parsedSource.data.metaDescription || parsedSource.data.introduction,
          socialImageAlt:
            parsedSource.data.socialImageAlt ||
            parsedSource.data.heroAlt ||
            parsedSource.data.h1
        };
        const nextTarget = {
          ...currentTarget,
          ...parsedTarget.data,
          bodyHtml: targetBody,
          structuredContent: targetStructured.payload,
          heroMediaId: targetHero.heroMediaId,
          socialMediaId: targetSocial.socialMediaId,
          seoTitle: parsedTarget.data.seoTitle || parsedTarget.data.h1,
          metaDescription:
            parsedTarget.data.metaDescription || parsedTarget.data.introduction,
          socialImageAlt:
            parsedTarget.data.socialImageAlt ||
            parsedTarget.data.heroAlt ||
            parsedTarget.data.h1
        };
        const structuredSourceChanged = structuredContentChanged(
          currentSourceStructured,
          sourceStructured.payload
        );
        const structuredTargetChanged = structuredContentChanged(
          currentTargetStructured,
          targetStructured.payload
        );
        const sourceChanged = !isDeepStrictEqual(
          comparablePage(currentSource),
          comparablePage(nextSource)
        );
        const existingBlocks = fromJsonColumn<TranslationBlockState | null>(
          currentTarget.translationBlockState
        );
        const existingFields = fromJsonColumn<TranslationFieldState | null>(
          currentTarget.translationFieldState
        );
        const metadata = reconcilePairedTranslationMetadata({
          currentSource,
          nextSource,
          currentTarget,
          nextTarget,
          existingBlocks,
          existingFields,
          submittedBlocks: parsedTarget.data.translationBlockState,
          submittedFields: parsedTarget.data.translationFieldState,
          surfaces: targetStructured.surfaces
        });
        const structuredTranslationPending =
          structuredSourceChanged && !structuredTargetChanged;
        const translationAttention =
          structuredTranslationPending ||
          translationNeedsAttention(
            nextSource,
            nextTarget,
            metadata.blocks,
            metadata.fields,
            targetStructured.surfaces
          );
        const translationReview = evaluateTranslationReview(
          nextSource,
          nextTarget,
          metadata.blocks,
          metadata.fields,
          reviewPolicy,
          reviewDecision === 'publish_anyway',
          targetStructured.surfaces
        );
        const sourceValidation = await validateForPublish({
          ...parsedSource.data,
          hero: sourceHero.heroMediaId
            ? `/media/${sourceHero.heroMediaId}`
            : undefined,
          socialImage: sourceSocial.socialMediaId
            ? `/media/${sourceSocial.socialMediaId}/social.jpg`
            : undefined
        });
        const targetValidation = await validateForPublish({
          ...parsedTarget.data,
          hero: targetHero.heroMediaId
            ? `/media/${targetHero.heroMediaId}`
            : undefined,
          socialImage: targetSocial.socialMediaId
            ? `/media/${targetSocial.socialMediaId}/social.jpg`
            : undefined
        });
        for (const [validation, warnings] of [
          [sourceValidation, removedMarkup.source],
          [targetValidation, removedMarkup.target]
        ] as const) {
          for (const { code, message, params } of warnings) {
            validation.warnings.push(message);
            validation.codedWarnings.push({ code, message, params });
          }
        }
        if (translationReview.hasWarnings) {
          targetValidation.warnings.push(translationReview.guidance);
          targetValidation.codedWarnings.push({
            code: translationReview.guidanceCode,
            message: translationReview.guidance
          });
        }
        if (structuredTranslationPending) {
          targetValidation.warnings.push(
            'The source structured content changed without a corresponding target edit.'
          );
          targetValidation.codedWarnings.push({
            code: 'page.source_section_changed',
            message:
              'The source structured content changed without a corresponding target edit.'
          });
        }
        if (publishTarget && !translationReview.canPublish) {
          targetValidation.errors.push(translationReview.guidance);
          targetValidation.codedErrors.push({
            code: translationReview.guidanceCode,
            message: translationReview.guidance
          });
        }
        if (publishTarget && sourceChanged && !publishSource) {
          targetValidation.errors.push(
            'The source draft changed in this workspace. Publish the source first or publish both pages together.'
          );
          targetValidation.codedErrors.push({
            code: 'page.publish_source_first',
            message:
              'The source draft changed in this workspace. Publish the source first or publish both pages together.'
          });
        }
        // A redirect added while a page was a draft would hide it once live.
        for (const [publishes, page, validation] of [
          [publishSource, currentSource, sourceValidation],
          [publishTarget, currentTarget, targetValidation]
        ] as const) {
          const hidden = publishes
            ? await redirectHidingPage(tx, page)
            : undefined;
          if (!hidden) continue;
          validation.errors.push(redirectHidesPageMessage);
          validation.codedErrors.push({
            code: 'page.slug_redirected',
            message: redirectHidesPageMessage,
            params: { path: hidden.path }
          });
        }
        if (
          (publishSource && sourceValidation.errors.length) ||
          (publishTarget && targetValidation.errors.length)
        ) {
          return {
            ok: false,
            status: 422,
            body: {
              success: false,
              code: 'page.publish_blocked',
              validation: {
                source: sourceValidation,
                target: targetValidation
              },
              sourceLockVersion: currentSource.lockVersion,
              targetLockVersion: currentTarget.lockVersion,
              message:
                'Publishing is blocked until the listed issues are resolved.'
            }
          };
        }

        const targetContentChanged = !isDeepStrictEqual(
          comparablePage(currentTarget),
          comparablePage(nextTarget)
        );
        const targetMetadataChanged =
          JSON.stringify(existingBlocks ?? {}) !==
            JSON.stringify(metadata.blocks) ||
          JSON.stringify(existingFields ?? {}) !==
            JSON.stringify(metadata.fields);
        const targetChanged =
          targetContentChanged || sourceChanged || targetMetadataChanged;
        const now = new Date();
        const sourceShouldWrite = sourceChanged || publishSource;
        const targetShouldWrite = targetChanged || publishTarget;
        const sourceVersion =
          currentSource.lockVersion + (sourceShouldWrite ? 1 : 0);
        const targetVersion =
          currentTarget.lockVersion + (targetShouldWrite ? 1 : 0);
        const [latestSourceRevision] =
          publishSource ||
          publishTarget ||
          (targetShouldWrite && !translationReview.hasWarnings)
            ? await tx
                .select()
                .from(revisions)
                .where(
                  and(
                    eq(revisions.entityType, 'page'),
                    eq(revisions.entityId, currentSource.id)
                  )
                )
                .orderBy(desc(revisions.revisionNumber))
                .limit(1)
            : [];
        const nextSourceRevisionNumber =
          (latestSourceRevision?.revisionNumber ?? 0) + (publishSource ? 1 : 0);

        if (sourceShouldWrite) {
          const sourceUpdate = await tx
            .update(pages)
            .set({
              h1: parsedSource.data.h1,
              introduction: parsedSource.data.introduction,
              bodyHtml: sourceBody,
              structuredContent: sourceStructured.payload ?? null,
              heroVariant: parsedSource.data.heroVariant,
              heroMediaId: sourceHero.heroMediaId,
              heroAlt: parsedSource.data.heroAlt || null,
              heroDecorative: parsedSource.data.heroDecorative,
              heroFocalX: parsedSource.data.heroFocalX,
              heroFocalY: parsedSource.data.heroFocalY,
              seoTitle: parsedSource.data.seoTitle || parsedSource.data.h1,
              metaDescription:
                parsedSource.data.metaDescription ||
                parsedSource.data.introduction,
              socialTitle: parsedSource.data.socialTitle || null,
              socialDescription: parsedSource.data.socialDescription || null,
              socialMediaId: sourceSocial.socialMediaId,
              socialImageAlt:
                parsedSource.data.socialImageAlt ||
                parsedSource.data.heroAlt ||
                parsedSource.data.h1,
              excludeFromSearch: parsedSource.data.excludeFromSearch,
              status: publishSource ? 'published' : 'draft',
              translationStatus: 'current',
              lockVersion: sourceVersion,
              editedSinceSeed: sourceChanged || currentSource.editedSinceSeed,
              updatedAt: now,
              publishedAt: publishSource ? now : currentSource.publishedAt,
              publishedBy: publishSource
                ? access.user.id
                : currentSource.publishedBy
            })
            .where(
              and(
                eq(pages.id, currentSource.id),
                eq(pages.lockVersion, currentSource.lockVersion)
              )
            );
          if (affectedRowCount(sourceUpdate) !== 1)
            throw new PagePairWriteConflict(
              currentSource.lockVersion,
              currentTarget.lockVersion
            );
        }

        if (targetShouldWrite) {
          const targetUpdate = await tx
            .update(pages)
            .set({
              h1: parsedTarget.data.h1,
              introduction: parsedTarget.data.introduction,
              bodyHtml: targetBody,
              structuredContent: targetStructured.payload ?? null,
              heroVariant: parsedTarget.data.heroVariant,
              heroMediaId: targetHero.heroMediaId,
              heroAlt: parsedTarget.data.heroAlt || null,
              heroDecorative: parsedTarget.data.heroDecorative,
              heroFocalX: parsedTarget.data.heroFocalX,
              heroFocalY: parsedTarget.data.heroFocalY,
              seoTitle: parsedTarget.data.seoTitle || parsedTarget.data.h1,
              metaDescription:
                parsedTarget.data.metaDescription ||
                parsedTarget.data.introduction,
              socialTitle: parsedTarget.data.socialTitle || null,
              socialDescription: parsedTarget.data.socialDescription || null,
              socialMediaId: targetSocial.socialMediaId,
              socialImageAlt:
                parsedTarget.data.socialImageAlt ||
                parsedTarget.data.heroAlt ||
                parsedTarget.data.h1,
              excludeFromSearch: parsedTarget.data.excludeFromSearch,
              status: publishTarget ? 'published' : 'draft',
              needsReview:
                translationAttention || translationReview.hasWarnings,
              translationStatus: translationAttention
                ? 'outdated'
                : translationReview.hasWarnings
                  ? 'needs_review'
                  : 'current',
              sourceRevisionNumber:
                publishTarget || !translationReview.hasWarnings
                  ? nextSourceRevisionNumber ||
                    currentTarget.sourceRevisionNumber
                  : currentTarget.sourceRevisionNumber,
              translationBlockState: metadata.blocks,
              translationFieldState: metadata.fields,
              lockVersion: targetVersion,
              editedSinceSeed: targetChanged || currentTarget.editedSinceSeed,
              updatedAt: now,
              publishedAt: publishTarget ? now : currentTarget.publishedAt,
              publishedBy: publishTarget
                ? access.user.id
                : currentTarget.publishedBy
            })
            .where(
              and(
                eq(pages.id, currentTarget.id),
                eq(pages.lockVersion, currentTarget.lockVersion)
              )
            );
          if (affectedRowCount(targetUpdate) !== 1)
            throw new PagePairWriteConflict(
              sourceVersion,
              currentTarget.lockVersion
            );
        }

        const outdatedTargetIds: string[] = [];
        if (sourceChanged) {
          for (const sibling of lockedTargets) {
            if (sibling.id === currentTarget.id) continue;
            const siblingMetadata = markTranslationMetadataOutdated(
              nextSource,
              sibling,
              fromJsonColumn<TranslationBlockState | null>(
                sibling.translationBlockState
              ),
              fromJsonColumn<TranslationFieldState | null>(
                sibling.translationFieldState
              ),
              targetStructured.surfaces
            );
            const siblingUpdate = await tx
              .update(pages)
              .set({
                needsReview: true,
                translationStatus: 'outdated',
                translationBlockState: siblingMetadata.blocks,
                translationFieldState: siblingMetadata.fields,
                lockVersion: sibling.lockVersion + 1,
                updatedAt: now
              })
              .where(
                and(
                  eq(pages.id, sibling.id),
                  eq(pages.lockVersion, sibling.lockVersion)
                )
              );
            if (affectedRowCount(siblingUpdate) !== 1) {
              throw new PagePairWriteConflict(
                sourceVersion,
                currentTarget.lockVersion
              );
            }
            outdatedTargetIds.push(sibling.id);
          }
        }

        const [updatedSource] = await tx
          .select()
          .from(pages)
          .where(eq(pages.id, currentSource.id))
          .limit(1);
        const [updatedTarget] = await tx
          .select()
          .from(pages)
          .where(eq(pages.id, currentTarget.id))
          .limit(1);
        if (
          !updatedSource ||
          !updatedTarget ||
          updatedSource.lockVersion !== sourceVersion ||
          updatedTarget.lockVersion !== targetVersion
        ) {
          throw new PagePairWriteConflict(
            updatedSource?.lockVersion,
            updatedTarget?.lockVersion
          );
        }

        for (const item of [
          ...(sourceShouldWrite
            ? [
                {
                  page: updatedSource,
                  body: sourceBody,
                  heroMediaId: sourceHero.heroMediaId,
                  structuredMediaIds: sourceStructuredMedia.map(
                    (reference) => reference.mediaId
                  ),
                  surfaces: sourceStructured.surfaces,
                  publishes: publishSource
                }
              ]
            : []),
          ...(targetShouldWrite
            ? [
                {
                  page: updatedTarget,
                  body: targetBody,
                  heroMediaId: targetHero.heroMediaId,
                  structuredMediaIds: targetStructuredMedia.map(
                    (reference) => reference.mediaId
                  ),
                  surfaces: targetStructured.surfaces,
                  publishes: publishTarget
                }
              ]
            : [])
        ]) {
          // Publishing now supersedes a scheduled publication of an older
          // snapshot; both page rows are locked, so the worker cannot race it.
          if (item.publishes)
            await cancelPendingPageSchedule(tx, item.page.id, now);
          // A page published in this request gets this draft as its publication;
          // otherwise its live publication keeps protecting the media it shows.
          await replacePageMediaUsages(tx, item.page.id, [
            pageMediaReferences({
              heroMediaId: item.heroMediaId,
              socialMediaId: item.page.socialMediaId,
              bodyHtml: item.body,
              structuredMediaIds: item.structuredMediaIds
            }),
            item.publishes
              ? null
              : await publishedPageMediaReferences(
                  tx,
                  item.page.id,
                  item.surfaces,
                  registry.blocks
                )
          ]);
        }

        const publishPage = async (
          page: typeof updatedSource,
          revisionNumber: number
        ) => {
          const snapshot = mapDbPage(page);
          await tx.insert(revisions).values({
            id: randomUUID(),
            entityType: 'page',
            entityId: page.id,
            locale: page.locale,
            revisionNumber,
            snapshot,
            createdBy: access.user.id
          });
          await tx
            .insert(pagePublications)
            .values({
              id: randomUUID(),
              pageId: page.id,
              pageGroupId: page.pageGroupId,
              locale: page.locale,
              slug: page.slug,
              kind: page.kind,
              snapshot,
              publishedAt: now,
              publishedBy: access.user.id
            })
            .onDuplicateKeyUpdate({
              set: {
                pageGroupId: page.pageGroupId,
                snapshot,
                slug: page.slug,
                kind: page.kind,
                publishedAt: now,
                publishedBy: access.user.id
              }
            });
        };
        if (publishSource)
          await publishPage(updatedSource, nextSourceRevisionNumber);
        if (publishTarget) {
          const [latestTargetRevision] = await tx
            .select()
            .from(revisions)
            .where(
              and(
                eq(revisions.entityType, 'page'),
                eq(revisions.entityId, currentTarget.id)
              )
            )
            .orderBy(desc(revisions.revisionNumber))
            .limit(1);
          await publishPage(
            updatedTarget,
            (latestTargetRevision?.revisionNumber ?? 0) + 1
          );
        }
        if (publishSource) {
          await args.contentTypeLifecycle?.published({
            transaction: tx,
            page: currentSource,
            occurredAt: now
          });
        }
        if (publishTarget) {
          await args.contentTypeLifecycle?.published({
            transaction: tx,
            page: currentTarget,
            occurredAt: now
          });
        }

        await tx.insert(auditEvents).values({
          id: randomUUID(),
          actorId: access.user.id,
          action: intent === 'save' ? 'page-pair.save' : `page-pair.${intent}`,
          entityType: 'page_group',
          entityId: pageGroupId,
          payload: {
            sourcePageId,
            targetPageId,
            outdatedTargetIds,
            sourceLockVersion: sourceVersion,
            targetLockVersion: targetVersion,
            surface: 'translation-workspace'
          },
          ipAddress
        });

        return {
          ok: true,
          status: 200,
          body: {
            success: true,
            published: intent !== 'save',
            source: {
              lockVersion: sourceVersion,
              bodyHtml: sourceBody,
              structuredContent: sourceStructured.payload,
              blocks: structuredBlocks(sourceBody).blocks,
              hero: sourceHero.heroMediaId
                ? `/media/${sourceHero.heroMediaId}`
                : null,
              heroVariant: parsedSource.data.heroVariant
            },
            target: {
              lockVersion: targetVersion,
              bodyHtml: targetBody,
              structuredContent: targetStructured.payload,
              blocks: structuredBlocks(targetBody, metadata.blocks).blocks,
              hero: targetHero.heroMediaId
                ? `/media/${targetHero.heroMediaId}`
                : null,
              heroVariant: parsedTarget.data.heroVariant,
              translationBlockState: metadata.blocks,
              translationFieldState: metadata.fields,
              translationNeedsAttention: translationAttention,
              translationReview
            },
            validation: { source: sourceValidation, target: targetValidation },
            outdatedTargetIds,
            ...(markupRemoved
              ? {
                  removedMarkup,
                  code: 'page.pair_saved_markup_removed',
                  message:
                    'The page pair was saved, but some of its markup was removed.'
                }
              : {
                  code:
                    intent === 'save'
                      ? 'page.pair_drafts_saved'
                      : intent === 'publish-both'
                        ? 'page.pair_published'
                        : 'page.pair_saved_selected_published',
                  message:
                    intent === 'save'
                      ? 'Both drafts saved.'
                      : intent === 'publish-both'
                        ? 'Both pages published.'
                        : 'Page pair saved and selected page published.'
                })
          }
        };
      }
    );
  } catch (cause) {
    if (cause instanceof PagePairWriteConflict) {
      return {
        ok: false,
        status: 409,
        body: {
          success: false,
          conflict: true,
          code: 'page.pair_changed_elsewhere',
          sourceLockVersion: cause.sourceLockVersion,
          targetLockVersion: cause.targetLockVersion,
          message:
            'This page pair changed in another session. Reload before saving.'
        }
      };
    }
    throw cause;
  }
}
