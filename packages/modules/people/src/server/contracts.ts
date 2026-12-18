import { z } from 'zod';
import { boundedArray } from '@carlinacms/sveltekit/server/api/bounded-array';
import {
  idSchema,
  idempotencyKeySchema,
  localeSchema
} from '@carlinacms/sveltekit/server/api/contracts';

export const listPeopleInputSchema = z
  .object({
    locale: localeSchema.optional()
  })
  .strict();

export const getPersonInputSchema = z.object({ id: idSchema }).strict();

const personContentFields = {
  name: z.string().min(1).max(180).optional(),
  summary: z.string().min(1).max(3000).optional(),
  biographyHtml: z.string().min(1).max(250_000).optional(),
  portraitMediaId: z.string().min(1).max(36).optional(),
  portraitAlt: z.string().min(1).max(500).optional(),
  appearanceOverride: z
    .enum(['overlay', 'desaturated', 'original', 'muted'])
    .nullable()
    .optional(),
  needsReview: z.boolean().optional(),
  markTranslationReviewed: z.boolean().optional()
};

export const createPersonBodySchema = z
  .object({
    locale: localeSchema,
    name: z.string().min(1).max(180),
    summary: z.string().min(1).max(3000),
    biographyHtml: z.string().min(1).max(250_000),
    portraitMediaId: z.string().min(1).max(36),
    portraitAlt: z.string().min(1).max(500),
    appearanceOverride: z
      .enum(['overlay', 'desaturated', 'original', 'muted'])
      .nullable()
      .optional(),
    needsReview: z.boolean().optional()
  })
  .strict();

export const createPersonInputSchema = createPersonBodySchema
  .extend({
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

export const updatePersonBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    ...personContentFields
  })
  .strict();

export const updatePersonInputSchema = updatePersonBodySchema
  .extend({
    id: idSchema,
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

export const createPersonTranslationBodySchema = z
  .object({
    sourceLockVersion: z.number().int().min(1),
    locale: localeSchema
  })
  .strict();

export const createPersonTranslationInputSchema =
  createPersonTranslationBodySchema
    .extend({
      sourceMemberId: idSchema,
      idempotencyKey: idempotencyKeySchema
    })
    .strict();

export const reorderPeopleBodySchema = z
  .object({
    locale: localeSchema,
    items: boundedArray(
      z
        .object({
          id: idSchema,
          lockVersion: z.number().int().min(1)
        })
        .strict(),
      100,
      { min: 1 }
    )
  })
  .strict();

export const reorderPeopleInputSchema = reorderPeopleBodySchema
  .extend({
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

export const publishPersonBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    reviewDecision: z.literal('publish_anyway').optional()
  })
  .strict();

export const publishPersonInputSchema = publishPersonBodySchema
  .extend({
    id: idSchema,
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

export const deletePersonBodySchema = z
  .object({
    lockVersion: z.number().int().min(1)
  })
  .strict();

export const deletePersonInputSchema = deletePersonBodySchema
  .extend({
    id: idSchema,
    idempotencyKey: idempotencyKeySchema,
    // Removal is permanent: the operator must have authorised it.
    operatorAttested: z.literal(true)
  })
  .strict();

// Compatibility names retained only at the existing Team-facing adapters.
export {
  listPeopleInputSchema as listTeamInputSchema,
  getPersonInputSchema as getTeamMemberInputSchema,
  createPersonBodySchema as createTeamMemberBodySchema,
  createPersonInputSchema as createTeamMemberInputSchema,
  updatePersonBodySchema as updateTeamMemberBodySchema,
  updatePersonInputSchema as updateTeamMemberInputSchema,
  createPersonTranslationBodySchema as createTeamTranslationBodySchema,
  createPersonTranslationInputSchema as createTeamTranslationInputSchema,
  reorderPeopleBodySchema as reorderTeamBodySchema,
  reorderPeopleInputSchema as reorderTeamInputSchema,
  publishPersonBodySchema as publishTeamMemberBodySchema,
  publishPersonInputSchema as publishTeamMemberInputSchema,
  deletePersonBodySchema as deleteTeamMemberBodySchema,
  deletePersonInputSchema as deleteTeamMemberInputSchema
};
