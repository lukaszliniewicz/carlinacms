import { z } from 'zod';
import {
  COLLECTION_FIELD_PATH_MAX_LENGTH,
  COLLECTION_REORDER_MAX_ITEMS,
  COLLECTION_SLUG_MAX_LENGTH,
  COLLECTION_TAG_LIMIT,
  COLLECTION_TAG_MAX_LENGTH,
  collectionIdPattern
} from '@carlinacms/core/collections';
import { boundedArray } from '../api/bounded-array';
import { idSchema, idempotencyKeySchema, localeSchema } from '../api/contracts';

/** The request contracts of the collection operations, for REST and MCP. */
export const collectionIdSchema = z
  .string()
  .min(1)
  .max(48)
  .regex(collectionIdPattern);

const valuesSchema = z.record(
  z.string().min(1).max(COLLECTION_FIELD_PATH_MAX_LENGTH),
  z.unknown()
);
const slugSchema = z.string().max(COLLECTION_SLUG_MAX_LENGTH).nullable();
const tagsSchema = boundedArray(
  z.string().max(COLLECTION_TAG_MAX_LENGTH),
  COLLECTION_TAG_LIMIT
);

const recordContentFields = {
  values: valuesSchema.optional(),
  slug: slugSchema.optional(),
  tags: tagsSchema.optional(),
  needsReview: z.boolean().optional()
};

export const listCollectionsInputSchema = z.object({}).strict();

export const listCollectionRecordsInputSchema = z
  .object({
    collection: collectionIdSchema,
    locale: localeSchema.optional()
  })
  .strict();

export const getCollectionRecordInputSchema = z
  .object({ collection: collectionIdSchema, id: idSchema })
  .strict();

export const createCollectionRecordBodySchema = z
  .object({
    locale: localeSchema.optional(),
    values: valuesSchema,
    slug: slugSchema.optional(),
    tags: tagsSchema.optional(),
    needsReview: z.boolean().optional()
  })
  .strict();

export const createCollectionRecordInputSchema =
  createCollectionRecordBodySchema
    .extend({
      collection: collectionIdSchema,
      idempotencyKey: idempotencyKeySchema
    })
    .strict();

export const updateCollectionRecordBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    ...recordContentFields,
    markTranslationReviewed: z.boolean().optional()
  })
  .strict();

export const updateCollectionRecordInputSchema =
  updateCollectionRecordBodySchema
    .extend({
      collection: collectionIdSchema,
      id: idSchema,
      idempotencyKey: idempotencyKeySchema
    })
    .strict();

export const publishCollectionRecordBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    ...recordContentFields,
    markTranslationReviewed: z.boolean().optional(),
    reviewDecision: z.literal('publish_anyway').optional()
  })
  .strict();

export const publishCollectionRecordInputSchema =
  publishCollectionRecordBodySchema
    .extend({
      collection: collectionIdSchema,
      id: idSchema,
      idempotencyKey: idempotencyKeySchema
    })
    .strict();

export const createCollectionTranslationBodySchema = z
  .object({
    locale: localeSchema,
    sourceLockVersion: z.number().int().min(1)
  })
  .strict();

export const createCollectionTranslationInputSchema =
  createCollectionTranslationBodySchema
    .extend({
      collection: collectionIdSchema,
      id: idSchema,
      idempotencyKey: idempotencyKeySchema
    })
    .strict();

export const lockedCollectionRecordBodySchema = z
  .object({ lockVersion: z.number().int().min(1) })
  .strict();

/** Removal is permanent: the REST caller attests the operator authorised it. */
export const removeCollectionRecordBodySchema = lockedCollectionRecordBodySchema
  .extend({ operatorAttested: z.literal(true) })
  .strict();

export const unpublishCollectionRecordInputSchema =
  lockedCollectionRecordBodySchema
    .extend({
      collection: collectionIdSchema,
      id: idSchema,
      idempotencyKey: idempotencyKeySchema
    })
    .strict();

export const removeCollectionRecordInputSchema =
  lockedCollectionRecordBodySchema
    .extend({
      collection: collectionIdSchema,
      id: idSchema,
      idempotencyKey: idempotencyKeySchema,
      // Removal is permanent: the operator must have authorised it.
      operatorAttested: z.literal(true)
    })
    .strict();

export const reorderCollectionRecordsBodySchema = z
  .object({
    locale: localeSchema,
    items: boundedArray(
      z.object({ id: idSchema, lockVersion: z.number().int().min(1) }).strict(),
      COLLECTION_REORDER_MAX_ITEMS,
      { min: 1 }
    )
  })
  .strict();

export const reorderCollectionRecordsInputSchema =
  reorderCollectionRecordsBodySchema
    .extend({
      collection: collectionIdSchema,
      idempotencyKey: idempotencyKeySchema
    })
    .strict();
