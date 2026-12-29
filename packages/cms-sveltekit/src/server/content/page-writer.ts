import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '@carlinacms/sveltekit/server/db';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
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
import { mapDbPage } from './repository';
import { normalizeTopLevelBlockIds, structuredBlocks } from './block-ids';
import {
  evaluateTranslationReview,
  markTranslationMetadataOutdated,
  reconcileTranslationMetadata,
  translationFieldValues,
  translationNeedsAttention,
  type TranslationReviewSummary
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
import { sanitizeStoredRichText } from './sanitize';
import { redirectGuardedTransaction } from './redirect-lock';
import {
  redirectHidesPageMessage,
  redirectHidingPage
} from './page-slug-service';

type EditorAccess = {
  user: { id: string };
  isAdmin: boolean;
  /** Publish capability; omitted legacy access means "same as isAdmin". */
  canPublish?: boolean;
};

type PageMutationArgs = {
  pageId: string;
  input: Record<string, unknown>;
  intent: 'save' | 'publish';
  access: EditorAccess;
  ipAddress: string;
  surface?: 'frontend' | 'admin' | 'rest' | 'mcp';
  apiKeyId?: string;
  contentTypeLifecycle?: ContentTypeLifecycle;
  auditAction?: string;
  auditContext?: Readonly<Record<string, unknown>>;
  /**
   * Status a draft save leaves on the page. Publishing always stores
   * 'published'; 'published' on a save applies only while a publication
   * row exists and nothing was cleaned out of the input, so a draft
   * reverted in full no longer counts as unpublished.
   */
  statusAfterSave?: 'draft' | 'published';
  /**
   * The stored version the input was read from, when it is not the draft.
   * Its blocks keep their layout, as unchanged blocks of the draft do.
   */
  storedVersion?: {
    readonly bodyHtml: string;
    readonly structuredContent?: unknown;
  };
};

export type PageMutationResult =
  | { ok: true; status: 200; body: Record<string, unknown> }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409 | 422 | 503;
      body: Record<string, unknown>;
    };

class PageWriteConflict extends Error {
  constructor(readonly lockVersion?: number) {
    super('Concurrent page update');
  }
}

/** What a save says: never a plain success when markup went. */
function savedMessage(intent: 'save' | 'publish', markupRemoved: boolean) {
  if (intent === 'publish')
    return markupRemoved
      ? {
          code: 'page.published_markup_removed',
          message: 'Page published, but some of its markup was removed.'
        }
      : { code: 'page.published', message: 'Page published.' };
  return markupRemoved
    ? {
        code: 'page.draft_saved_markup_removed',
        message: 'Draft saved, but some of its markup was removed.'
      }
    : { code: 'page.draft_saved', message: 'Draft saved.' };
}

export async function savePageMutation({
  pageId,
  input,
  intent,
  access,
  ipAddress,
  surface = 'frontend',
  apiKeyId,
  contentTypeLifecycle,
  auditAction,
  auditContext,
  statusAfterSave,
  storedVersion
}: PageMutationArgs): Promise<PageMutationResult> {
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
  if (intent === 'publish' && !(access.canPublish ?? access.isAdmin))
    return {
      ok: false,
      status: 403,
      body: {
        success: false,
        code: 'page.publish_not_allowed',
        message: 'Publisher access is required to publish.'
      }
    };

  const parsed = pageDraftSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      body: {
        success: false,
        code: 'page.review_fields',
        message: 'Review the highlighted fields.',
        fieldErrors: parsed.error.flatten().fieldErrors,
        codedFieldErrors: codedFieldErrors(parsed.error)
      }
    };
  }

  // Discover the immutable source relationship before entering the transaction so every
  // writer can acquire row locks in the same order: source first, then localized targets.
  const [discovered] = await db
    .select({ id: pages.id, sourcePageId: pages.sourcePageId })
    .from(pages)
    .where(eq(pages.id, pageId))
    .limit(1);
  if (!discovered)
    return {
      ok: false,
      status: 404,
      body: {
        success: false,
        code: 'page.not_found',
        message: 'Page not found.'
      }
    };

  try {
    return await redirectGuardedTransaction(
      intent === 'publish',
      async (tx): Promise<PageMutationResult> => {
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
        const [sourcePage] = discovered.sourcePageId
          ? await tx
              .select()
              .from(pages)
              .where(eq(pages.id, discovered.sourcePageId))
              .limit(1)
              .for('update')
          : [];
        const [current] = await tx
          .select()
          .from(pages)
          .where(eq(pages.id, pageId))
          .limit(1)
          .for('update');
        if (!current)
          return {
            ok: false,
            status: 404,
            body: {
              success: false,
              code: 'page.not_found',
              message: 'Page not found.'
            }
          };
        if (current.lockVersion !== parsed.data.lockVersion) {
          return {
            ok: false,
            status: 409,
            body: {
              success: false,
              conflict: true,
              code: 'page.changed_elsewhere',
              lockVersion: current.lockVersion,
              message:
                'This draft changed in another session. Reload before saving.'
            }
          };
        }
        if (current.sourcePageId && !sourcePage) {
          return {
            ok: false,
            status: 409,
            body: {
              success: false,
              conflict: true,
              code: 'page.source_changed_elsewhere',
              lockVersion: current.lockVersion,
              message:
                'The source page changed or was removed. Reload before saving.'
            }
          };
        }

        const requestedHero = input.heroMediaId;
        const heroMediaId =
          requestedHero === undefined
            ? current.heroMediaId
            : requestedHero
              ? String(requestedHero)
              : null;
        if (heroMediaId) {
          const [asset] = await tx
            .select({ id: mediaAssets.id, mimeType: mediaAssets.mimeType })
            .from(mediaAssets)
            .where(eq(mediaAssets.id, heroMediaId))
            .limit(1);
          if (!asset?.mimeType.startsWith('image/'))
            return {
              ok: false,
              status: 400,
              body: {
                success: false,
                code: 'page.hero_image_invalid',
                message: 'Choose an image from the media library for the hero.'
              }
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
          const [asset] = await tx
            .select({ id: mediaAssets.id, mimeType: mediaAssets.mimeType })
            .from(mediaAssets)
            .where(eq(mediaAssets.id, socialMediaId))
            .limit(1);
          if (!asset?.mimeType.startsWith('image/'))
            return {
              ok: false,
              status: 400,
              body: {
                success: false,
                code: 'page.social_image_invalid',
                message:
                  'Choose an image from the media library for social sharing.'
              }
            };
        }

        // The schema's own clean-up says nothing about what it drops, so the
        // body is cleaned from the input again, against the stored version.
        const cleanedBody = cleanSubmittedRichText(
          String(input.bodyHtml),
          storedVersion?.bodyHtml ?? current.bodyHtml
        );
        const normalizedBody = normalizeTopLevelBlockIds(cleanedBody.html).html;
        const embeddedMedia = richTextMediaReferences(normalizedBody);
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
        const currentStructuredContent = fromJsonColumn(
          current.structuredContent
        );
        const sourceStructuredContent = sourcePage
          ? fromJsonColumn(sourcePage.structuredContent)
          : undefined;
        const registry = getConfiguredCmsRegistry();
        const structured = validatePageStructuredContent({
          raw: Object.prototype.hasOwnProperty.call(input, 'structuredContent')
            ? parsed.data.structuredContent
            : currentStructuredContent,
          current: currentStructuredContent,
          source: sourceStructuredContent,
          ...(storedVersion ? { stored: storedVersion.structuredContent } : {}),
          registry,
          pageKind: current.kind,
          mode: intent === 'publish' ? 'publish' : 'draft',
          actorRole: access.isAdmin ? 'admin' : 'editor'
        });
        if (!structured.valid) {
          return {
            ok: false,
            status: intent === 'publish' ? 422 : 400,
            body: {
              success: false,
              code: 'page.structured_content_invalid',
              message:
                'Structured page content does not match its registered editable surfaces.',
              structuredContentIssues: structured.issues,
              lockVersion: current.lockVersion
            }
          };
        }
        const blocks = validatePageBlocks({
          bodyHtml: normalizedBody,
          registry,
          pageKind: current.kind,
          mode: intent === 'publish' ? 'publish' : 'draft',
          actorRole: access.isAdmin ? 'admin' : 'editor',
          current: current.bodyHtml,
          // Cleaned: text in a script would read as elements.
          ...(storedVersion
            ? { stored: sanitizeStoredRichText(storedVersion.bodyHtml) }
            : {}),
          ...(sourcePage ? { source: sourcePage.bodyHtml } : {}),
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
            ok: false,
            status: intent === 'publish' ? 422 : 400,
            body: {
              success: false,
              code: 'page.blocks_invalid',
              message:
                'Page blocks do not match this page kind or their registered data block schemas.',
              blockIssues: blocks.issues,
              lockVersion: current.lockVersion
            }
          };
        }
        const removedMarkup = [
          ...markupWarnings(cleanedBody.removed),
          ...structured.removedMarkup
        ];
        const refusal = markupRefusal(
          removedMarkup,
          input.acknowledgeRemovedMarkup
        );
        if (refusal) {
          return {
            ok: false,
            status: 422,
            body: { ...refusal, lockVersion: current.lockVersion }
          };
        }
        const structuredMedia = [
          ...structuredMediaReferences(structured.payload, structured.surfaces),
          ...dataBlockMediaReferences(normalizedBody, registry)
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
        const structuredAssetById = new Map(
          structuredAssets.map((asset) => [asset.id, asset])
        );
        for (const reference of structuredMedia) {
          const asset = structuredAssetById.get(reference.mediaId);
          if (
            !asset ||
            (reference.acceptedKinds?.length &&
              !reference.acceptedKinds.includes(mediaKind(asset.mimeType)))
          ) {
            return {
              ok: false,
              status: 400,
              body: {
                success: false,
                code: 'page.structured_media_invalid',
                message: `Structured media field ${reference.path} references a missing or unsupported media item.`
              }
            };
          }
        }
        const missingReference = await findFirstMissingReference(
          tx,
          [
            ...structuredReferenceValues(
              structured.payload,
              structured.surfaces
            ),
            ...dataBlockReferenceValues(normalizedBody, registry)
          ],
          storedPageReferenceValues(current, registry)
        );
        if (missingReference) {
          return {
            ok: false,
            status: 400,
            body: {
              success: false,
              code: 'reference_not_found',
              message: `Reference field ${missingReference.path} points to a missing page or record.`,
              field: missingReference.path,
              path: missingReference.path
            }
          };
        }
        const nextTarget = {
          ...current,
          ...parsed.data,
          bodyHtml: normalizedBody,
          structuredContent: structured.payload,
          socialMediaId,
          seoTitle: parsed.data.seoTitle || parsed.data.h1,
          metaDescription:
            parsed.data.metaDescription || parsed.data.introduction,
          socialImageAlt:
            parsed.data.socialImageAlt || parsed.data.heroAlt || parsed.data.h1
        };
        const structuredSourceChanged =
          !current.sourcePageId &&
          structuredContentChanged(
            currentStructuredContent,
            structured.payload
          );
        const sourceTranslationChanged =
          !current.sourcePageId &&
          (current.bodyHtml !== normalizedBody ||
            structuredSourceChanged ||
            JSON.stringify(
              translationFieldValues(current, structured.surfaces)
            ) !==
              JSON.stringify(
                translationFieldValues(nextTarget, structured.surfaces)
              ));
        let nextBlockState = fromJsonColumn<TranslationBlockState | null>(
          current.translationBlockState
        );
        let nextFieldState = fromJsonColumn<TranslationFieldState | null>(
          current.translationFieldState
        );
        let translationAttention = false;
        let translationReview: TranslationReviewSummary | undefined;
        if (sourcePage) {
          const metadata = reconcileTranslationMetadata({
            source: sourcePage,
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
          // Recomputed from the units on every save, as a paired save does:
          // a source change marks the affected units outdated, so the status
          // clears once they are brought up to date, whatever made it outdated.
          translationAttention = translationNeedsAttention(
            sourcePage,
            nextTarget,
            nextBlockState,
            nextFieldState,
            structured.surfaces
          );
          translationReview = evaluateTranslationReview(
            sourcePage,
            nextTarget,
            nextBlockState,
            nextFieldState,
            reviewPolicy,
            input.reviewDecision === 'publish_anyway',
            structured.surfaces
          );
        }

        // Layout kept in unchanged blocks is the site's own, so the editorial
        // checks read the body as they always have: with declared markup only.
        const validation = await validateForPublish({
          ...parsed.data,
          structuredContent: structured.payload,
          hero: heroMediaId ? `/media/${heroMediaId}` : undefined,
          socialImage: socialMediaId
            ? `/media/${socialMediaId}/social.jpg`
            : undefined
        });
        for (const { code, message, params } of removedMarkup) {
          validation.warnings.push(message);
          validation.codedWarnings.push({ code, message, params });
        }
        if (translationReview?.hasWarnings) {
          validation.warnings.push(translationReview.guidance);
          validation.codedWarnings.push({
            code: translationReview.guidanceCode,
            message: translationReview.guidance
          });
        }
        if (
          intent === 'publish' &&
          translationReview &&
          !translationReview.canPublish
        ) {
          validation.errors.push(translationReview.guidance);
          validation.codedErrors.push({
            code: translationReview.guidanceCode,
            message: translationReview.guidance
          });
        }
        // A redirect added while the page was a draft would hide it once live.
        // Page rows are locked before the redirect table: a source's
        // translations, which a changed source marks below, come first.
        if (intent === 'publish' && !current.sourcePageId)
          await tx
            .select({ id: pages.id })
            .from(pages)
            .where(
              and(
                eq(pages.pageGroupId, current.pageGroupId),
                eq(pages.sourcePageId, current.id)
              )
            )
            .orderBy(asc(pages.id))
            .for('update');
        const hidden =
          intent === 'publish'
            ? await redirectHidingPage(tx, current)
            : undefined;
        if (hidden) {
          validation.errors.push(redirectHidesPageMessage);
          validation.codedErrors.push({
            code: 'page.slug_redirected',
            message: redirectHidesPageMessage,
            params: { path: hidden.path }
          });
        }
        if (intent === 'publish' && validation.errors.length) {
          return {
            ok: false,
            status: 422,
            body: {
              success: false,
              code: 'page.publish_blocked',
              validation,
              lockVersion: current.lockVersion,
              message:
                'Publishing is blocked until the listed issues are resolved.'
            }
          };
        }

        const now = new Date();
        const nextVersion = current.lockVersion + 1;
        const [sourceRevision] = current.sourcePageId
          ? await tx
              .select()
              .from(revisions)
              .where(
                and(
                  eq(revisions.entityType, 'page'),
                  eq(revisions.entityId, current.sourcePageId)
                )
              )
              .orderBy(desc(revisions.revisionNumber))
              .limit(1)
          : [];
        let nextStatus =
          intent === 'publish' ? 'published' : (statusAfterSave ?? 'draft');
        if (intent !== 'publish' && removedMarkup.length) nextStatus = 'draft';
        else if (intent !== 'publish' && statusAfterSave === 'published') {
          const [publication] = await tx
            .select({ id: pagePublications.id })
            .from(pagePublications)
            .where(eq(pagePublications.pageId, current.id))
            .limit(1);
          if (!publication) nextStatus = 'draft';
        }
        const updateResult = await tx
          .update(pages)
          .set({
            h1: parsed.data.h1,
            eyebrow:
              parsed.data.eyebrow === undefined
                ? current.eyebrow
                : parsed.data.eyebrow || null,
            introduction: parsed.data.introduction,
            bodyHtml: normalizedBody,
            structuredContent: structured.payload ?? null,
            heroVariant: parsed.data.heroVariant,
            heroMediaId,
            heroAlt: parsed.data.heroAlt || null,
            heroDecorative: parsed.data.heroDecorative,
            heroFocalX: parsed.data.heroFocalX,
            heroFocalY: parsed.data.heroFocalY,
            seoTitle: parsed.data.seoTitle || parsed.data.h1,
            metaDescription:
              parsed.data.metaDescription || parsed.data.introduction,
            socialTitle: parsed.data.socialTitle || null,
            socialDescription: parsed.data.socialDescription || null,
            socialMediaId,
            socialImageAlt:
              parsed.data.socialImageAlt ||
              parsed.data.heroAlt ||
              parsed.data.h1,
            excludeFromSearch: parsed.data.excludeFromSearch,
            status: nextStatus,
            needsReview: current.sourcePageId
              ? translationAttention || Boolean(translationReview?.hasWarnings)
              : current.needsReview,
            translationStatus: current.sourcePageId
              ? translationAttention
                ? 'outdated'
                : translationReview?.hasWarnings
                  ? 'needs_review'
                  : 'current'
              : 'current',
            sourceRevisionNumber:
              current.sourcePageId &&
              (intent === 'publish' || !translationReview?.hasWarnings)
                ? (sourceRevision?.revisionNumber ??
                  current.sourceRevisionNumber)
                : current.sourceRevisionNumber,
            translationBlockState: nextBlockState,
            translationFieldState: nextFieldState,
            lockVersion: nextVersion,
            editedSinceSeed: true,
            updatedAt: now,
            publishedAt: intent === 'publish' ? now : current.publishedAt,
            publishedBy:
              intent === 'publish' ? access.user.id : current.publishedBy
          })
          .where(
            and(
              eq(pages.id, current.id),
              eq(pages.lockVersion, current.lockVersion)
            )
          );
        if (affectedRowCount(updateResult) !== 1)
          throw new PageWriteConflict(current.lockVersion);

        const [updated] = await tx
          .select()
          .from(pages)
          .where(eq(pages.id, current.id))
          .limit(1);
        if (!updated || updated.lockVersion !== nextVersion)
          throw new PageWriteConflict(
            updated?.lockVersion ?? current.lockVersion
          );

        if (sourceTranslationChanged) {
          const targets = await tx
            .select()
            .from(pages)
            .where(
              and(
                eq(pages.pageGroupId, current.pageGroupId),
                eq(pages.sourcePageId, current.id)
              )
            )
            .orderBy(asc(pages.id))
            .for('update');
          for (const target of targets) {
            const metadata = markTranslationMetadataOutdated(
              updated,
              target,
              fromJsonColumn<TranslationBlockState | null>(
                target.translationBlockState
              ),
              fromJsonColumn<TranslationFieldState | null>(
                target.translationFieldState
              ),
              structured.surfaces
            );
            const attention =
              structuredSourceChanged ||
              translationNeedsAttention(
                updated,
                target,
                metadata.blocks,
                metadata.fields,
                structured.surfaces
              );
            const review = evaluateTranslationReview(
              updated,
              target,
              metadata.blocks,
              metadata.fields,
              reviewPolicy,
              false,
              structured.surfaces
            );
            const targetUpdateResult = await tx
              .update(pages)
              .set({
                translationStatus: attention
                  ? 'outdated'
                  : review.hasWarnings
                    ? 'needs_review'
                    : 'current',
                needsReview: structuredSourceChanged || review.hasWarnings,
                translationBlockState: metadata.blocks,
                translationFieldState: metadata.fields,
                lockVersion: target.lockVersion + 1,
                updatedAt: now
              })
              .where(
                and(
                  eq(pages.id, target.id),
                  eq(pages.lockVersion, target.lockVersion)
                )
              );
            if (affectedRowCount(targetUpdateResult) !== 1)
              throw new PageWriteConflict(target.lockVersion);
          }
        }

        // Publishing now supersedes a scheduled publication of an older
        // snapshot. The page row is locked, so the publication worker, which
        // locks the page before the schedule, cannot publish it in between.
        const cancelledSchedules =
          intent === 'publish'
            ? await cancelPendingPageSchedule(tx, current.id, now)
            : [];
        // A publish replaces the publication with this draft below; a draft save
        // leaves the live publication in place, so its media stays protected.
        await replacePageMediaUsages(tx, current.id, [
          pageMediaReferences({
            heroMediaId,
            socialMediaId,
            bodyHtml: normalizedBody,
            structuredMediaIds
          }),
          intent === 'publish'
            ? null
            : await publishedPageMediaReferences(
                tx,
                current.id,
                structured.surfaces,
                registry.blocks
              )
        ]);

        if (intent === 'publish') {
          const [latest] = await tx
            .select()
            .from(revisions)
            .where(
              and(
                eq(revisions.entityType, 'page'),
                eq(revisions.entityId, current.id)
              )
            )
            .orderBy(desc(revisions.revisionNumber))
            .limit(1);
          const snapshot = mapDbPage(updated);
          await tx.insert(revisions).values({
            id: randomUUID(),
            entityType: 'page',
            entityId: current.id,
            locale: current.locale,
            revisionNumber: (latest?.revisionNumber ?? 0) + 1,
            snapshot,
            createdBy: access.user.id
          });
          await tx
            .insert(pagePublications)
            .values({
              id: randomUUID(),
              pageId: current.id,
              pageGroupId: current.pageGroupId,
              locale: current.locale,
              slug: current.slug,
              kind: current.kind,
              snapshot,
              publishedAt: now,
              publishedBy: access.user.id
            })
            .onDuplicateKeyUpdate({
              set: {
                pageGroupId: current.pageGroupId,
                snapshot,
                slug: current.slug,
                kind: current.kind,
                publishedAt: now,
                publishedBy: access.user.id
              }
            });
          await contentTypeLifecycle?.published({
            transaction: tx,
            page: current,
            occurredAt: now
          });
        }

        await tx.insert(auditEvents).values({
          id: randomUUID(),
          actorId: access.user.id,
          action:
            auditAction ??
            (intent === 'publish' ? 'page.publish' : 'page.inline-save'),
          entityType: 'page',
          entityId: current.id,
          payload: {
            lockVersion: nextVersion,
            locale: current.locale,
            surface,
            apiKeyId,
            ...(cancelledSchedules.length ? { scheduleCancelled: true } : {}),
            ...(auditContext ?? {})
          },
          ipAddress
        });

        return {
          ok: true,
          status: 200,
          body: {
            success: true,
            published: intent === 'publish',
            lockVersion: nextVersion,
            bodyHtml: normalizedBody,
            structuredContent: structured.payload,
            blocks: structuredBlocks(normalizedBody, nextBlockState).blocks,
            hero: heroMediaId ? `/media/${heroMediaId}` : null,
            socialImage: socialMediaId
              ? `/media/${socialMediaId}/social.jpg`
              : null,
            heroVariant: parsed.data.heroVariant,
            heroFocalX: parsed.data.heroFocalX,
            heroFocalY: parsed.data.heroFocalY,
            translationBlockState: nextBlockState,
            translationFieldState: nextFieldState,
            translationReview,
            ...savedMessage(intent, removedMarkup.length > 0),
            ...(removedMarkup.length ? { removedMarkup } : {}),
            ...(cancelledSchedules.length ? { scheduleCancelled: true } : {}),
            validation
          }
        };
      }
    );
  } catch (cause) {
    if (cause instanceof PageWriteConflict) {
      return {
        ok: false,
        status: 409,
        body: {
          success: false,
          conflict: true,
          code: 'page.changed_elsewhere',
          lockVersion: cause.lockVersion,
          message:
            'This page pair changed in another session. Reload before saving.'
        }
      };
    }
    throw cause;
  }
}
