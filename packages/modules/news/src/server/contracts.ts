import { z } from 'zod';
import {
  idSchema,
  idempotencyKeySchema,
  pageLockBodySchema,
  slugSchema
} from '@carlinacms/sveltekit/server/api/contracts';

export const listArticlesInputSchema = z.object({}).strict();

export const attributionModeSchema = z.enum(['none', 'byline', 'profile']);

export const updateNewsConfigurationBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    newsEnabled: z.boolean(),
    newsSlug: slugSchema.refine(
      (slug) => slug.length > 0,
      'The news slug is required.'
    ),
    translationReviewPolicy: z.enum(['open', 'advisory', 'required']).optional()
  })
  .strict();

export const updateNewsConfigurationInputSchema =
  updateNewsConfigurationBodySchema
    .extend({
      idempotencyKey: idempotencyKeySchema
    })
    .strict();

export const createArticleBodySchema = z
  .object({
    h1: z.string().min(1).max(255),
    slug: slugSchema.refine(
      (slug) => slug.length > 0,
      'The article slug is required.'
    ),
    introduction: z.string().min(1).max(1000),
    attributionMode: attributionModeSchema.optional(),
    authorName: z.string().max(180).optional(),
    authorProfileId: idSchema.nullable().optional(),
    featured: z.boolean().optional()
  })
  .strict();

export const createArticleInputSchema = createArticleBodySchema
  .extend({
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

export const updateArticleMetadataBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    attributionMode: attributionModeSchema.optional(),
    authorName: z.string().max(180).nullable().optional(),
    authorProfileId: idSchema.nullable().optional(),
    featured: z.boolean().optional()
  })
  .strict();

export const updateArticleMetadataInputSchema = updateArticleMetadataBodySchema
  .extend({
    pageGroupId: idSchema,
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

export const archiveArticleBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    archived: z.boolean()
  })
  .strict();

export const archiveArticleInputSchema = archiveArticleBodySchema
  .extend({
    pageGroupId: idSchema,
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

export const articlePageLockInputSchema = pageLockBodySchema
  .extend({
    pageId: idSchema,
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

/** The schedule version last read; 0 for an article never scheduled. */
const scheduleVersionSchema = z.number().int().min(0);

export const scheduleArticleBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    scheduleVersion: scheduleVersionSchema,
    publishAt: z.string().datetime({ offset: true }),
    reviewDecision: z.literal('publish_anyway').optional()
  })
  .strict();

export const scheduleArticleInputSchema = scheduleArticleBodySchema
  .extend({
    pageId: idSchema,
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

export const cancelArticleScheduleBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    scheduleVersion: scheduleVersionSchema
  })
  .strict();

export const cancelArticleScheduleInputSchema = cancelArticleScheduleBodySchema
  .extend({
    pageId: idSchema,
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

export const listNewsAuthorsInputSchema = z
  .object({
    locale: z.string().min(1).max(35).optional()
  })
  .strict();

export const saveNewsAuthorProfileBodySchema = z
  .object({
    profileId: idSchema.nullable().optional(),
    lockVersion: z.number().int().min(1).nullable().optional(),
    locale: z.string().min(1).max(35),
    displayName: z.string().min(1).max(180),
    biographyHtml: z.string().max(20_000).optional(),
    portraitMediaId: idSchema.nullable().optional(),
    portraitAlt: z.string().max(500).optional(),
    personReference: z.string().max(191).nullable().optional()
  })
  .strict();

export const saveNewsAuthorProfileInputSchema = saveNewsAuthorProfileBodySchema
  .extend({
    idempotencyKey: idempotencyKeySchema
  })
  .strict();
