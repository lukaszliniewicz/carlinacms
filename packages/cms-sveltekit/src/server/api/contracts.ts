import {
  creatablePageKindMaxLength,
  creatablePageKindPattern
} from '@carlinacms/core/page-editor-profile';
import { z } from 'zod';
import { boundedArray } from './bounded-array';
import { pageField, pageTextField } from '@carlinacms/core/page-fields';
import { API_SCOPES } from './scopes';
import { normalizeLocaleCode } from '@carlinacms/sveltekit/server/locale';
import {
  structuredContentValueSchema,
  structuredSurfaceContentValueSchema,
  translationFieldStateSchema
} from '@carlinacms/sveltekit/server/content/validation';

export const idSchema = z.string().min(1).max(100);
export const idempotencyKeySchema = z
  .string()
  .regex(
    /^[A-Za-z0-9._:-]{8,120}$/,
    'Use 8–120 letters, digits, dots, underscores, colons, or hyphens.'
  );
export const localeSchema = z
  .string()
  .min(2)
  .max(35)
  .refine(
    (value) => normalizeLocaleCode(value) === value,
    'Use a canonical lowercase BCP 47 locale code.'
  )
  .describe('A canonical locale code configured in the CMS.');
export const slugSchema = z
  .string()
  .max(180)
  .regex(/^(?:[a-z0-9]+(?:-[a-z0-9]+)*)?$/, 'Use a lowercase hyphenated slug.');
export const cursorSchema = z
  .string()
  .max(120)
  .regex(/^[A-Za-z0-9_-]+$/)
  .optional();

export const blockSchema = z
  .object({
    id: idSchema.describe(
      'Stable block identifier. Preserve this across edits.'
    ),
    type: z.string().max(80).optional(),
    html: z
      .string()
      .min(1)
      .describe(
        'Exactly one top-level HTML element. Its data-block-id must match id when present.'
      ),
    sourceBlockId: idSchema.optional(),
    translationStatus: z
      .enum(['copied', 'translated', 'reviewed', 'outdated', 'missing'])
      .optional()
  })
  .strict();

const heroVariantField = pageField('heroVariant');
if (heroVariantField.kind !== 'choice') {
  throw new Error('The heroVariant page field must be a choice field.');
}
// Zod needs a non-empty tuple; the descriptor always declares options.
const heroVariantValues = heroVariantField.options.map(
  (option) => option.value
) as [string, ...string[]];

/**
 * Consent to a save that takes apart blocks already on the page. Without it
 * such a save is refused with `page.markup_removal_unacknowledged`.
 */
const acknowledgeRemovedMarkupSchema = z
  .boolean()
  .optional()
  .describe(
    'Send true only after a save was refused with page.markup_removal_unacknowledged and the user accepted losing the listed markup.'
  );

const pageContentFields = {
  acknowledgeRemovedMarkup: acknowledgeRemovedMarkupSchema,
  h1: z.string().min(1).max(255).optional(),
  eyebrow: z.string().max(120).optional(),
  introduction: z.string().min(1).optional(),
  bodyHtml: z.string().optional(),
  blocks: z.array(blockSchema).optional(),
  structuredContent: structuredContentValueSchema.optional(),
  heroVariant: z.enum(heroVariantValues).optional(),
  heroMediaId: z.string().max(36).nullable().optional(),
  heroAlt: z.string().max(pageTextField('heroAlt').maxLength).optional(),
  heroDecorative: z.boolean().optional(),
  heroFocalX: z.number().int().min(0).max(100).optional(),
  heroFocalY: z.number().int().min(0).max(100).optional(),
  seoTitle: z.string().max(pageTextField('seoTitle').maxLength).optional(),
  metaDescription: z
    .string()
    .max(pageTextField('metaDescription').maxLength)
    .optional(),
  socialTitle: z
    .string()
    .max(pageTextField('socialTitle').maxLength)
    .optional(),
  socialDescription: z
    .string()
    .max(pageTextField('socialDescription').maxLength)
    .optional(),
  socialMediaId: z.string().max(36).nullable().optional(),
  socialImageAlt: z
    .string()
    .max(pageTextField('socialImageAlt').maxLength)
    .optional(),
  excludeFromSearch: z.boolean().optional(),
  translationBlockState: z.record(z.string(), z.unknown()).optional(),
  translationFieldState: z.record(z.string(), z.unknown()).optional()
};

export const explainSystemInputSchema = z
  .object({
    topic: z
      .enum([
        'overview',
        'editing',
        'translations',
        'publishing',
        'maintenance',
        'troubleshooting'
      ])
      .default('overview'),
    audience: z.enum(['editor', 'administrator', 'agent']).default('agent')
  })
  .strict();

export const getSiteOverviewInputSchema = z.object({}).strict();

const brandOrganizationSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    countryCode: z.string().regex(/^[A-Z]{2}$/),
    contactType: z.string().trim().min(1).max(120)
  })
  .strict();

const brandMediaValueSchema = z
  .object({
    mediaId: z.string().trim().min(1).max(36),
    decorative: z.boolean(),
    alt: z.record(localeSchema, z.string().max(500))
  })
  .strict();

export const brandProfilePayloadSchema = z
  .object({
    schemaVersion: z.literal(1),
    organization: brandOrganizationSchema,
    media: z.partialRecord(
      z.enum([
        'public-logo',
        'admin-logo',
        'organization-logo',
        'dark-logo',
        'default-social-image'
      ]),
      brandMediaValueSchema
    )
  })
  .strict();

export const getBrandProfileInputSchema = z
  .object({
    locale: localeSchema.optional()
  })
  .strict();

export const updateBrandProfileBodySchema = z
  .object({
    lockVersion: z.number().int().min(0),
    payload: brandProfilePayloadSchema
  })
  .strict();

export const updateBrandProfileInputSchema = updateBrandProfileBodySchema
  .extend({
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

const themeModeValuesSchema = z
  .object({
    shared: z.union([z.string(), z.number()]).optional(),
    light: z.union([z.string(), z.number()]).optional(),
    dark: z.union([z.string(), z.number()]).optional()
  })
  .strict();

export const themePayloadSchema = z
  .object({
    schemaVersion: z.literal(1),
    values: z.record(z.string().min(1).max(191), themeModeValuesSchema)
  })
  .strict();

export const getThemeInputSchema = z.object({}).strict();
export const validateThemeInputSchema = z
  .object({
    payload: themePayloadSchema
  })
  .strict();
export const updateThemeBodySchema = z
  .object({
    lockVersion: z.number().int().min(0),
    payload: themePayloadSchema
  })
  .strict();
export const updateThemeInputSchema = updateThemeBodySchema
  .extend({
    idempotencyKey: idempotencyKeySchema
  })
  .strict();
export const listThemeRevisionsInputSchema = z.object({}).strict();
export const restoreThemeRevisionBodySchema = z
  .object({
    lockVersion: z.number().int().min(1)
  })
  .strict();
export const restoreThemeRevisionInputSchema = restoreThemeRevisionBodySchema
  .extend({
    revisionId: idSchema,
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

const siteSeoLocalizationSchema = z
  .object({
    siteName: z.string().max(120),
    titleTemplate: z.string().max(180),
    defaultDescription: z.string().max(500),
    defaultSocialTitle: z.string().max(255),
    defaultSocialDescription: z.string().max(500)
  })
  .strict();

export const siteSeoPayloadSchema = z
  .object({
    schemaVersion: z.literal(1),
    indexingEnabled: z.boolean(),
    localizations: z.record(localeSchema, siteSeoLocalizationSchema)
  })
  .strict();
export const getSiteSeoInputSchema = z.object({}).strict();
export const updateSiteSeoBodySchema = z
  .object({
    lockVersion: z.number().int().min(0),
    payload: siteSeoPayloadSchema
  })
  .strict();
export const updateSiteSeoInputSchema = updateSiteSeoBodySchema
  .extend({
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

const siteConfigurationUpdateFields = {
  lockVersion: z.number().int().min(1),
  translationReviewPolicy: z.enum(['open', 'advisory', 'required']).optional()
};

const hasSiteConfigurationUpdate = (value: {
  translationReviewPolicy?: 'open' | 'advisory' | 'required';
}) => value.translationReviewPolicy !== undefined;

export const updateSiteConfigurationBodySchema = z
  .object(siteConfigurationUpdateFields)
  .strict()
  .refine(
    hasSiteConfigurationUpdate,
    'Send at least one site configuration field.'
  );

export const updateSiteConfigurationInputSchema = z
  .object({
    ...siteConfigurationUpdateFields,
    idempotencyKey: idempotencyKeySchema
  })
  .strict()
  .refine(
    hasSiteConfigurationUpdate,
    'Send at least one site configuration field.'
  );

export const maintenanceStatusInputSchema = z
  .object({
    includeReadiness: z.boolean().default(true)
  })
  .strict();
export const listAuditEventsInputSchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(25),
    cursor: cursorSchema,
    action: z.string().min(1).max(120).optional(),
    entityType: z.string().min(1).max(40).optional(),
    entityId: idSchema.optional()
  })
  .strict();
export const listFailedJobsInputSchema = z
  .object({
    kind: z.enum(['media', 'publication']).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(25)
  })
  .strict();
export const retryFailedJobInputSchema = z
  .object({
    kind: z.enum(['media', 'publication']),
    id: idSchema,
    updatedAt: z.string().datetime({ offset: true }),
    idempotencyKey: idempotencyKeySchema
  })
  .strict();
export const repairPageMediaUsagesInputSchema = z
  .object({
    dryRun: z.boolean().default(true),
    idempotencyKey: idempotencyKeySchema
  })
  .strict();
export const auditContentLinksInputSchema = z
  .object({
    locale: localeSchema.optional(),
    includeDrafts: z.boolean().default(false),
    limit: z.coerce.number().int().min(1).max(2_000).default(500)
  })
  .strict();

export const listPagesInputSchema = z
  .object({
    locale: localeSchema.optional(),
    status: z.enum(['draft', 'published']).optional(),
    translationStatus: z
      .enum(['missing', 'in_progress', 'needs_review', 'current', 'outdated'])
      .optional(),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    cursor: cursorSchema
  })
  .strict();

export const getPageInputSchema = z.object({ id: idSchema }).strict();

export const createSourcePageBodySchema = z
  .object({
    locale: localeSchema,
    slug: slugSchema,
    h1: z.string().min(1).max(255),
    introduction: z.string().min(1),
    bodyHtml: z.string().default(''),
    structuredContent: structuredContentValueSchema.optional(),
    eyebrow: z.string().max(120).optional(),
    heroVariant: z.enum(heroVariantValues).optional(),
    heroMediaId: z.string().max(36).nullable().optional(),
    heroAlt: z.string().max(pageTextField('heroAlt').maxLength).optional(),
    heroDecorative: z.boolean().optional(),
    heroFocalX: z.number().int().min(0).max(100).optional(),
    heroFocalY: z.number().int().min(0).max(100).optional(),
    seoTitle: z.string().max(pageTextField('seoTitle').maxLength).optional(),
    metaDescription: z
      .string()
      .max(pageTextField('metaDescription').maxLength)
      .optional(),
    socialTitle: z
      .string()
      .max(pageTextField('socialTitle').maxLength)
      .optional(),
    socialDescription: z
      .string()
      .max(pageTextField('socialDescription').maxLength)
      .optional(),
    socialMediaId: z.string().max(36).nullable().optional(),
    socialImageAlt: z
      .string()
      .max(pageTextField('socialImageAlt').maxLength)
      .optional(),
    excludeFromSearch: z.boolean().optional(),
    kind: z
      .string()
      .max(creatablePageKindMaxLength)
      .regex(creatablePageKindPattern)
      .optional()
      .describe(
        'The page kind; one the site overview lists under creatablePageKinds. Defaults to "standard".'
      )
  })
  .strict();

export const createSourcePageInputSchema = createSourcePageBodySchema
  .extend({ idempotencyKey: idempotencyKeySchema })
  .strict();

export const createTranslationBodySchema = z
  .object({
    locale: localeSchema,
    slug: slugSchema
  })
  .strict();

export const createTranslationInputSchema = createTranslationBodySchema
  .extend({
    sourcePageId: idSchema,
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

export const updatePageBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    ...pageContentFields
  })
  .strict()
  .refine(
    (value) => value.bodyHtml === undefined || value.blocks === undefined,
    {
      message: 'Send bodyHtml or blocks, not both.'
    }
  );

export const updatePageRestBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    dryRun: z.boolean().optional(),
    ...pageContentFields
  })
  .strict()
  .refine(
    (value) => value.bodyHtml === undefined || value.blocks === undefined,
    {
      message: 'Send bodyHtml or blocks, not both.'
    }
  );

export const updatePageInputSchema = z
  .object({
    id: idSchema,
    idempotencyKey: idempotencyKeySchema,
    lockVersion: z.number().int().min(1),
    ...pageContentFields
  })
  .strict()
  .refine(
    (value) => value.bodyHtml === undefined || value.blocks === undefined,
    {
      message: 'Send bodyHtml or blocks, not both.'
    }
  );

export const validatePageBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    ...pageContentFields
  })
  .strict()
  .refine(
    (value) => value.bodyHtml === undefined || value.blocks === undefined,
    {
      message: 'Send bodyHtml or blocks, not both.'
    }
  );

export const validatePageInputSchema = z
  .object({
    id: idSchema,
    lockVersion: z.number().int().min(1),
    ...pageContentFields
  })
  .strict()
  .refine(
    (value) => value.bodyHtml === undefined || value.blocks === undefined,
    {
      message: 'Send bodyHtml or blocks, not both.'
    }
  );

export const editableSurfaceIdSchema = z
  .string()
  .min(1)
  .max(191)
  .regex(
    /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/,
    'Use a registered editable-surface identifier.'
  );

export const listEditableSurfacesInputSchema = z
  .object({
    pageId: idSchema.optional()
  })
  .strict();

export const getEditableSurfaceInputSchema = z
  .object({
    pageId: idSchema,
    surfaceId: editableSurfaceIdSchema
  })
  .strict();

export const validateEditableSurfaceInputSchema = z
  .object({
    pageId: idSchema,
    surfaceId: editableSurfaceIdSchema,
    lockVersion: z.number().int().min(1),
    content: structuredSurfaceContentValueSchema,
    translationFieldState: translationFieldStateSchema,
    acknowledgeRemovedMarkup: acknowledgeRemovedMarkupSchema
  })
  .strict();

export const updateEditableSurfaceInputSchema =
  validateEditableSurfaceInputSchema
    .extend({
      idempotencyKey: idempotencyKeySchema
    })
    .strict();

export const editableSurfaceMutationBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    content: structuredSurfaceContentValueSchema,
    translationFieldState: translationFieldStateSchema,
    acknowledgeRemovedMarkup: acknowledgeRemovedMarkupSchema
  })
  .strict();

export const publishPageBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    reviewDecision: z.literal('publish_anyway').optional(),
    acknowledgeRemovedMarkup: acknowledgeRemovedMarkupSchema
  })
  .strict();
export const publishPageInputSchema = publishPageBodySchema
  .extend({ id: idSchema, idempotencyKey: idempotencyKeySchema })
  .strict();
export const translationStatusInputSchema = z.object({ id: idSchema }).strict();

export const listNavigationInputSchema = z
  .object({
    locale: localeSchema.optional(),
    area: z
      .string()
      .regex(/^[a-z][a-z0-9-]{0,19}$/)
      .optional()
  })
  .strict();
export const createNavigationBodySchema = z
  .object({
    locale: localeSchema,
    area: z.string().regex(/^[a-z][a-z0-9-]{0,19}$/),
    label: z.string().min(1).max(120),
    href: z.string().min(1).max(500),
    translationGroupId: idSchema.optional()
  })
  .strict();
export const createNavigationInputSchema = createNavigationBodySchema
  .extend({ idempotencyKey: idempotencyKeySchema })
  .strict();
export const updateNavigationBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    label: z.string().min(1).max(120).optional(),
    href: z.string().min(1).max(500).optional()
  })
  .strict();
export const updateNavigationInputSchema = updateNavigationBodySchema
  .extend({ id: idSchema, idempotencyKey: idempotencyKeySchema })
  .strict();
export const reorderNavigationBodySchema = z
  .object({
    locale: localeSchema,
    area: z.string().regex(/^[a-z][a-z0-9-]{0,19}$/),
    items: boundedArray(
      z.object({ id: idSchema, lockVersion: z.number().int().min(1) }).strict(),
      100,
      { min: 1 }
    )
  })
  .strict();
export const reorderNavigationInputSchema = reorderNavigationBodySchema
  .extend({ idempotencyKey: idempotencyKeySchema })
  .strict();
export const deleteNavigationBodySchema = z
  .object({ lockVersion: z.number().int().min(1) })
  .strict();
export const deleteNavigationInputSchema = deleteNavigationBodySchema
  .extend({ id: idSchema, idempotencyKey: idempotencyKeySchema })
  .strict();

export const listPageRevisionsInputSchema = z
  .object({ pageId: idSchema })
  .strict();
export const getPageRevisionInputSchema = z
  .object({ pageId: idSchema, revisionId: idSchema })
  .strict();
export const restorePageRevisionBodySchema = z
  .object({ lockVersion: z.number().int().min(1) })
  .strict();
export const restorePageRevisionInputSchema = restorePageRevisionBodySchema
  .extend({
    pageId: idSchema,
    revisionId: idSchema,
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

/**
 * One side of a page-pair save or publish. Unlike a single-page update,
 * which merges with the stored draft, a pair draft replaces it, so the
 * fields the pair writer requires are required here as well. The field
 * bounds mirror `pageDraftSchema`, which the pair writer applies again.
 */
export const pagePairDraftBodySchema = z
  .object({
    id: idSchema,
    lockVersion: z.number().int().min(1),
    h1: z.string().min(1).max(255),
    introduction: z.string().min(1).max(1000),
    bodyHtml: z.string().max(250_000),
    eyebrow: z.string().max(120).optional(),
    structuredContent: structuredContentValueSchema.optional(),
    heroVariant: z.enum(heroVariantValues).optional(),
    heroMediaId: z.string().max(36).nullable().optional(),
    heroAlt: z.string().max(pageTextField('heroAlt').maxLength).optional(),
    heroDecorative: z.boolean().optional(),
    heroFocalX: z.number().int().min(0).max(100).optional(),
    heroFocalY: z.number().int().min(0).max(100).optional(),
    seoTitle: z.string().max(pageTextField('seoTitle').maxLength).optional(),
    metaDescription: z
      .string()
      .max(pageTextField('metaDescription').maxLength)
      .optional(),
    socialTitle: z
      .string()
      .max(pageTextField('socialTitle').maxLength)
      .optional(),
    socialDescription: z
      .string()
      .max(pageTextField('socialDescription').maxLength)
      .optional(),
    socialMediaId: z.string().max(36).nullable().optional(),
    socialImageAlt: z
      .string()
      .max(pageTextField('socialImageAlt').maxLength)
      .optional(),
    excludeFromSearch: z.boolean().optional(),
    translationBlockState: z.record(z.string(), z.unknown()).optional(),
    translationFieldState: z.record(z.string(), z.unknown()).optional()
  })
  .strict();

const pagePairBodyFields = {
  source: pagePairDraftBodySchema,
  target: pagePairDraftBodySchema,
  reviewDecision: z.literal('publish_anyway').optional(),
  acknowledgeRemovedMarkup: acknowledgeRemovedMarkupSchema
};

export const updatePagePairBodySchema = z.object(pagePairBodyFields).strict();

export const updatePagePairInputSchema = updatePagePairBodySchema
  .extend({
    pageGroupId: idSchema,
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

export const publishPagePairBodySchema = z
  .object({
    ...pagePairBodyFields,
    intent: z.enum(['publish-source', 'publish-target', 'publish-both'])
  })
  .strict();

export const publishPagePairInputSchema = publishPagePairBodySchema
  .extend({
    pageGroupId: idSchema,
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

export const listRedirectsInputSchema = z.object({}).strict();
export const createRedirectBodySchema = z
  .object({
    fromPath: z.string().min(1).max(500),
    toPath: z.string().min(1).max(500),
    statusCode: z.union([z.literal(301), z.literal(308)]).default(308),
    active: z.boolean().default(true)
  })
  .strict();
export const createRedirectInputSchema = createRedirectBodySchema
  .extend({ idempotencyKey: idempotencyKeySchema })
  .strict();
export const updateRedirectBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    fromPath: z.string().min(1).max(500).optional(),
    toPath: z.string().min(1).max(500).optional(),
    statusCode: z.union([z.literal(301), z.literal(308)]).optional(),
    active: z.boolean().optional()
  })
  .strict();
export const updateRedirectInputSchema = updateRedirectBodySchema
  .extend({ id: idSchema, idempotencyKey: idempotencyKeySchema })
  .strict();
export const deleteRedirectBodySchema = z
  .object({ lockVersion: z.number().int().min(1) })
  .strict();
export const deleteRedirectInputSchema = deleteRedirectBodySchema
  .extend({ id: idSchema, idempotencyKey: idempotencyKeySchema })
  .strict();

export const listLocalesInputSchema = z.object({}).strict();
export const getLocaleMessagesInputSchema = z
  .object({ locale: localeSchema })
  .strict();
export const createLocaleBodySchema = z
  .object({
    code: localeSchema,
    englishName: z.string().min(1).max(120),
    nativeName: z.string().min(1).max(120),
    direction: z.enum(['ltr', 'rtl']),
    ogLocale: z.string().min(2).max(35),
    configurationLockVersion: z.number().int().min(1)
  })
  .strict();
export const createLocaleInputSchema = createLocaleBodySchema
  .extend({ idempotencyKey: idempotencyKeySchema })
  .strict();
export const updateLocaleBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    englishName: z.string().min(1).max(120).optional(),
    nativeName: z.string().min(1).max(120).optional(),
    direction: z.enum(['ltr', 'rtl']).optional(),
    ogLocale: z.string().min(2).max(35).optional(),
    status: z.enum(['draft', 'active']),
    sortOrder: z.number().int().min(0).optional()
  })
  .strict();
export const updateLocaleInputSchema = updateLocaleBodySchema
  .extend({ code: localeSchema, idempotencyKey: idempotencyKeySchema })
  .strict();
export const updateLocaleMessagesBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    messages: z.record(z.string().max(80), z.string().max(2000))
  })
  .strict();
export const updateLocaleMessagesInputSchema = updateLocaleMessagesBodySchema
  .extend({ locale: localeSchema, idempotencyKey: idempotencyKeySchema })
  .strict();
export const setPrimaryLocaleBodySchema = z
  .object({ code: localeSchema, lockVersion: z.number().int().min(1) })
  .strict();
export const setPrimaryLocaleInputSchema = setPrimaryLocaleBodySchema
  .extend({ idempotencyKey: idempotencyKeySchema })
  .strict();

export const listBlockTypesInputSchema = z
  .object({
    locale: localeSchema.default('en'),
    pageKind: z.string().trim().min(1).max(100).optional()
  })
  .strict();
export const previewSeoInputSchema = z
  .object({
    id: idSchema,
    source: z.enum(['draft', 'published']).default('draft')
  })
  .strict();

export const listUsersInputSchema = z.object({}).strict();
export const inviteUserBodySchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    email: z.string().email().max(255),
    role: z.enum(['editor', 'publisher', 'admin']).default('editor'),
    provisioningMethod: z
      .enum(['email_link', 'temporary_password'])
      .default('email_link')
  })
  .strict();
export const inviteUserInputSchema = inviteUserBodySchema
  .extend({
    idempotencyKey: idempotencyKeySchema
  })
  .strict();
export const updateUserAccessBodySchema = z
  .object({
    updatedAt: z.string().datetime({ offset: true }),
    role: z.enum(['editor', 'publisher', 'admin']).optional(),
    banned: z.boolean().optional(),
    banReason: z.string().max(500).nullable().optional(),
    banExpires: z.string().datetime({ offset: true }).nullable().optional()
  })
  .strict();
export const updateUserAccessInputSchema = updateUserAccessBodySchema
  .extend({ id: idSchema, idempotencyKey: idempotencyKeySchema })
  .strict();

export const listAgentCredentialsInputSchema = z.object({}).strict();

/** Creating an app password is permanent access issuance: the operator must have authorised it. */
export const createAppPasswordInputSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    scopes: boundedArray(z.enum(API_SCOPES), API_SCOPES.length, { min: 1 }),
    expiresInDays: z.number().int().min(1).max(365).default(90),
    rateLimitPerMinute: z.number().int().min(10).max(300).default(60),
    idempotencyKey: idempotencyKeySchema,
    operatorAttested: z.literal(true)
  })
  .strict();

export const revokeAppPasswordInputSchema = z
  .object({
    id: idSchema,
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

export const revokeOAuthGrantInputSchema = z
  .object({
    id: idSchema,
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

export const pageLockBodySchema = z
  .object({ lockVersion: z.number().int().min(1) })
  .strict();
export const pageLockInputSchema = pageLockBodySchema
  .extend({
    pageId: idSchema,
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

export const changePageSlugBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    slug: slugSchema.min(1)
  })
  .strict();
export const changePageSlugInputSchema = changePageSlugBodySchema
  .extend({
    pageId: idSchema,
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

/** The schedule version get_page reports: 0 for a page never scheduled. */
const scheduleVersionSchema = z.number().int().min(0);

export const schedulePageBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    scheduleVersion: scheduleVersionSchema,
    publishAt: z.string().datetime({ offset: true }),
    reviewDecision: z.literal('publish_anyway').optional()
  })
  .strict();
export const schedulePageInputSchema = schedulePageBodySchema
  .extend({
    pageId: idSchema,
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

export const cancelPageScheduleBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    scheduleVersion: scheduleVersionSchema
  })
  .strict();
export const cancelPageScheduleInputSchema = cancelPageScheduleBodySchema
  .extend({
    pageId: idSchema,
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

/** Deleting a draft is permanent: the operator must have authorised it. */
export const deletePageDraftInputSchema = pageLockInputSchema
  .extend({ operatorAttested: z.literal(true) })
  .strict();

const mediaMimeTypeSchema = z
  .string()
  .min(1)
  .max(120)
  .regex(
    /^(?:(?:image|video|audio)\/[a-z0-9.+-]+|application\/pdf|text\/vtt)$/i,
    'Use a media MIME type such as image/png, video/mp4, application/pdf, or text/vtt.'
  );

export const listMediaInputSchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(25),
    cursor: cursorSchema,
    query: z
      .string()
      .trim()
      .max(120)
      .optional()
      .describe(
        'Search original media filenames. Empty or omitted lists every filename.'
      ),
    mimeTypes: boundedArray(mediaMimeTypeSchema, 20, { min: 1 })
      .optional()
      .describe(
        'Only list assets with one of these MIME types. Omitted lists every type.'
      )
  })
  .strict();

export const searchOpenverseInputSchema = z
  .object({
    query: z
      .string()
      .trim()
      .min(2)
      .max(200)
      .describe(
        'Plain-language image search terms. Openverse mature results are excluded.'
      ),
    page: z.coerce.number().int().min(1).max(50).default(1)
  })
  .strict();

export const importOpenverseBodySchema = z
  .object({
    id: z
      .string()
      .regex(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
        'Use an Openverse image ID returned by the configured Openverse search tool.'
      )
  })
  .strict();

export const importOpenverseInputSchema = importOpenverseBodySchema
  .extend({ idempotencyKey: idempotencyKeySchema })
  .strict();

export const uploadMediaInputSchema = z
  .object({
    filename: z.string().min(1).max(255),
    mimeType: z.string().min(1).max(120),
    dataBase64: z
      .string()
      .min(1)
      .max(28_000_000)
      .describe(
        'Base64-encoded raster image, MP4/WebM video, WebVTT captions, PDF, or sanitized administrator SVG data, up to 20 MiB decoded.'
      ),
    idempotencyKey: idempotencyKeySchema
  })
  .strict();

export const updateMediaBodySchema = z
  .object({
    lockVersion: z.number().int().min(1),
    altEn: z.string().max(500).optional(),
    altDe: z.string().max(500).optional(),
    localizations: z.record(localeSchema, z.string().max(500)).optional(),
    credit: z.string().max(500).optional(),
    creditPending: z.boolean().optional(),
    focalX: z.number().int().min(0).max(100).optional(),
    focalY: z.number().int().min(0).max(100).optional()
  })
  .strict();

export const updateMediaInputSchema = updateMediaBodySchema
  .extend({
    id: idSchema,
    idempotencyKey: idempotencyKeySchema
  })
  .strict();
export const getMediaInputSchema = z.object({ id: idSchema }).strict();
export const deleteMediaBodySchema = z
  .object({ lockVersion: z.number().int().min(1) })
  .strict();
export const deleteMediaRestBodySchema = deleteMediaBodySchema
  .extend({ operatorAttested: z.literal(true) })
  .strict();
export const deleteMediaInputSchema = deleteMediaBodySchema
  .extend({
    id: idSchema,
    idempotencyKey: idempotencyKeySchema,
    operatorAttested: z.literal(true)
  })
  .strict();

export const asJsonSchema = (schema: z.ZodType) =>
  z.toJSONSchema(schema, { target: 'draft-2020-12' });

export function contractError(error: z.ZodError) {
  return Response.json(
    {
      error: {
        code: 'invalid_request',
        message: 'The request does not match the API contract.',
        details: error.flatten()
      }
    },
    { status: 400 }
  );
}
