import { z } from 'zod';
import { boundedArray } from '@carlinacms/sveltekit/server/api/bounded-array';
import {
  idSchema,
  idempotencyKeySchema,
  slugSchema
} from '@carlinacms/sveltekit/server/api/contracts';
import { documentationAudienceValues } from '../types';

const localeSchema = z.string().min(1).max(35);
const audiencesSchema = boundedArray(z.enum(documentationAudienceValues), 4);
const relatedToolsSchema = boundedArray(
  z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,119}$/),
  30
);

export const listDocumentationInputSchema = z
  .object({
    locale: localeSchema.optional()
  })
  .strict();

export const readDocumentationInputSchema = z
  .object({
    pageGroupId: idSchema,
    locale: localeSchema.optional()
  })
  .strict();

export const searchDocumentationInputSchema = z
  .object({
    locale: localeSchema,
    query: z.string().min(2).max(200),
    limit: z.coerce.number().int().min(1).max(50).optional()
  })
  .strict();

export const createDocumentationBodySchema = z
  .object({
    h1: z.string().min(1).max(255),
    slug: slugSchema.refine(
      (slug) => slug.length > 0,
      'The documentation slug is required.'
    ),
    introduction: z.string().min(1).max(1000),
    parentPageGroupId: idSchema.nullable().optional(),
    sortOrder: z.number().int().min(0).max(1_000_000).optional(),
    navigationHidden: z.boolean().optional(),
    audiences: audiencesSchema.optional(),
    minimumVersion: z.string().max(64).nullable().optional(),
    relatedTools: relatedToolsSchema.optional()
  })
  .strict();

export const createDocumentationInputSchema = createDocumentationBodySchema
  .extend({
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

export const updateDocumentationMetadataBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    parentPageGroupId: idSchema.nullable().optional(),
    sortOrder: z.number().int().min(0).max(1_000_000).optional(),
    navigationHidden: z.boolean().optional(),
    audiences: audiencesSchema.optional(),
    minimumVersion: z.string().max(64).nullable().optional(),
    relatedTools: relatedToolsSchema.optional()
  })
  .strict();

export const updateDocumentationMetadataInputSchema =
  updateDocumentationMetadataBodySchema
    .extend({
      pageGroupId: idSchema,
      idempotencyKey: idempotencyKeySchema
    })
    .strict();

export const updateDocumentationConfigurationBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    documentationEnabled: z.boolean(),
    documentationSlug: slugSchema.refine(
      (slug) => slug.length > 0,
      'The documentation slug is required.'
    )
  })
  .strict();

export const updateDocumentationConfigurationInputSchema =
  updateDocumentationConfigurationBodySchema
    .extend({
      idempotencyKey: idempotencyKeySchema
    })
    .strict();
