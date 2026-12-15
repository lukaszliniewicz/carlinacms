import { z } from 'zod';
import { pageField, pageTextField } from '@carlinacms/core/page-fields';
import { extractMermaidDiagramInputs } from '../../diagrams/mermaid';
import { sanitizeRichText } from './sanitize';

const jsonInput = (value: unknown) => {
  if (typeof value !== 'string') return value;
  if (!value.trim()) return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

export const structuredSurfaceContentValueSchema = z
  .object({
    schemaVersion: z.number().int().positive(),
    values: z.record(z.string(), z.unknown()),
    visibility: z.record(z.string(), z.boolean()).optional()
  })
  .strict();

export const structuredContentValueSchema = z
  .object({
    formatVersion: z.literal(1),
    surfaces: z.record(
      z.string().min(1).max(191),
      structuredSurfaceContentValueSchema
    )
  })
  .strict()
  .refine(
    (value) => JSON.stringify(value).length <= 500_000,
    'Structured content must not exceed 500,000 serialized characters.'
  );

export const structuredContentInputSchema = z.preprocess(
  jsonInput,
  structuredContentValueSchema.optional()
);

const translationUnitSchema = z.object({
  sourceBlockId: z.string().min(1).max(100).optional(),
  sourceHash: z.string().max(128).optional(),
  sourceSnapshot: z.string().max(250_000).optional(),
  acknowledgeSource: z.boolean().optional(),
  status: z.enum(['copied', 'translated', 'reviewed', 'outdated', 'missing'])
});

const translationBlockUnitSchema = translationUnitSchema.extend({
  sourceBlockId: z.string().min(1).max(100),
  sourceSnapshot: z.string().max(250_000).transform(sanitizeRichText).optional()
});

export const translationBlockStateSchema = z.preprocess(
  jsonInput,
  z.record(z.string(), translationBlockUnitSchema).optional()
);
export const translationFieldPathSchema = z
  .string()
  .min(1)
  .max(1_000)
  .refine(
    (value) =>
      /^[a-z][A-Za-z0-9]*$/.test(value) ||
      /^\/structured\/surfaces\/[^/]+\/values\/[^/]+(?:\/[^/]+)*(?:\/items\/[^/]+\/[^/]+(?:\/[^/]+)*)?$/.test(
        value
      ),
    'Use a stable page-field key or schema-derived structured-field path.'
  );
export const translationFieldStateSchema = z.preprocess(
  jsonInput,
  z
    .record(
      translationFieldPathSchema,
      translationUnitSchema.omit({ sourceBlockId: true })
    )
    .optional()
);

const safeUrl = z
  .string()
  .max(1000)
  .refine((value) => {
    if (value.startsWith('/')) return true;
    try {
      const url = new URL(value);
      return ['https:', 'http:', 'mailto:', 'tel:'].includes(url.protocol);
    } catch {
      return false;
    }
  }, 'Use a valid internal path or HTTP(S), email, or telephone URL.');

const heroVariantField = pageField('heroVariant');
if (heroVariantField.kind !== 'choice') {
  throw new Error('The heroVariant page field must be a choice field.');
}
// Zod needs a non-empty tuple; the descriptor always declares options.
const heroVariantValues = heroVariantField.options.map(
  (option) => option.value
) as [string, ...string[]];

export const pageDraftSchema = z.object({
  h1: z.string().trim().min(1, 'A page heading is required.').max(255),
  eyebrow: z.string().trim().max(120).optional(),
  introduction: z
    .string()
    .trim()
    .min(1, 'An introduction is required.')
    .max(1000),
  bodyHtml: z.string().max(250_000).transform(sanitizeRichText),
  structuredContent: structuredContentInputSchema,
  heroVariant: z.enum(heroVariantValues).optional().default('split'),
  heroAlt: z
    .string()
    .trim()
    .max(pageTextField('heroAlt').maxLength)
    .optional()
    .default(''),
  heroDecorative: z.coerce.boolean().optional().default(false),
  heroFocalX: z.coerce.number().int().min(0).max(100).optional().default(50),
  heroFocalY: z.coerce.number().int().min(0).max(100).optional().default(50),
  seoTitle: z
    .string()
    .trim()
    .max(pageTextField('seoTitle').maxLength)
    .optional()
    .default(''),
  metaDescription: z
    .string()
    .trim()
    .max(pageTextField('metaDescription').maxLength)
    .optional()
    .default(''),
  socialTitle: z
    .string()
    .trim()
    .max(pageTextField('socialTitle').maxLength)
    .optional()
    .default(''),
  socialDescription: z
    .string()
    .trim()
    .max(pageTextField('socialDescription').maxLength)
    .optional()
    .default(''),
  socialMediaId: z.string().max(36).nullable().optional(),
  socialImageAlt: z
    .string()
    .trim()
    .max(pageTextField('socialImageAlt').maxLength)
    .optional()
    .default(''),
  excludeFromSearch: z.coerce.boolean().optional().default(false),
  translationBlockState: translationBlockStateSchema,
  translationFieldState: translationFieldStateSchema,
  lockVersion: z.coerce.number().int().positive()
});

/** Page fields a publication blocker can point at. */
export type PublishValidationField =
  'h1' | 'bodyHtml' | 'heroAlt' | 'socialImageAlt';

/**
 * One validation message with the stable code and values display needs to
 * show it in the interface language. `message` stays the server's English
 * for agents and logs; `code` is always qualified (`page.…`).
 */
export interface CodedValidationMessage {
  readonly code: string;
  readonly params?: Readonly<Record<string, string | number>>;
  readonly message: string;
}

/**
 * The English default label of each page draft field, stamped on coded
 * field errors so display can match it against the `page.field.<key>`
 * catalogue entries and show the translated label while it is unchanged.
 */
export const pageFieldLabels: Readonly<Record<string, string>> = Object.freeze({
  h1: 'Page heading',
  eyebrow: 'Eyebrow',
  introduction: 'Introduction',
  bodyHtml: 'Body',
  structuredContent: 'Page sections',
  heroVariant: 'Hero image layout',
  heroAlt: 'Hero image description',
  heroDecorative: 'Decorative hero image',
  heroFocalX: 'Hero image focal point',
  heroFocalY: 'Hero image focal point',
  seoTitle: 'Search result title',
  metaDescription: 'Search result description',
  socialTitle: 'Sharing title',
  socialDescription: 'Sharing description',
  socialMediaId: 'Sharing image',
  socialImageAlt: 'Sharing image description',
  excludeFromSearch: 'Exclude from search results',
  translationBlockState: 'Translation progress',
  translationFieldState: 'Translation progress',
  lockVersion: 'Version'
});

/**
 * The draft schema's flattened field errors in coded form, keyed like
 * `fieldErrors`. The string lists stay the contract for existing readers;
 * these carry the code and values (the field key, its default label and
 * any bound) the interface needs to translate the message.
 */
export function codedFieldErrors(
  error: z.ZodError
): Record<string, CodedValidationMessage[]> {
  const coded: Record<string, CodedValidationMessage[]> = {};
  const seen = new Set<string>();
  for (const issue of error.issues) {
    const field =
      typeof issue.path[0] === 'string' && issue.path[0]
        ? issue.path[0]
        : 'form';
    const label = pageFieldLabels[field] ?? field;
    const base = { field, label };
    let entry: CodedValidationMessage;
    if (issue.code === 'too_small') {
      const minimum = Number(issue.minimum);
      entry =
        issue.origin === 'number'
          ? {
              code: 'page.field_below_minimum',
              params: { ...base, minimum },
              message: issue.message
            }
          : {
              code: 'page.field_too_short',
              params: { ...base, count: minimum, minimum },
              message: issue.message
            };
    } else if (issue.code === 'too_big') {
      const maximum = Number(issue.maximum);
      entry =
        issue.origin === 'number'
          ? {
              code: 'page.field_above_maximum',
              params: { ...base, maximum },
              message: issue.message
            }
          : {
              code: 'page.field_too_long',
              params: { ...base, count: maximum, maximum },
              message: issue.message
            };
    } else if (issue.code === 'invalid_value') {
      entry = {
        code: 'page.field_invalid_value',
        params: base,
        message: issue.message
      };
    } else {
      entry = {
        code: 'page.field_invalid',
        params: base,
        message: issue.message
      };
    }
    const key = `${field}\u0000${entry.code}\u0000${entry.message}\u0000${JSON.stringify(entry.params ?? {})}`;
    if (seen.has(key)) continue;
    seen.add(key);
    (coded[field] ??= []).push(entry);
  }
  return coded;
}

/**
 * The result of the publication checks. A type alias rather than an
 * interface, so it stays assignable to `Record<string, unknown>` for callers
 * that forward it as error details. The coded lists run parallel to the
 * string lists, entry for entry, so older readers keep working unchanged.
 */
export type PublishValidation = {
  /** Every blocker, including page-level ones such as translation review. */
  errors: string[];
  warnings: string[];
  /**
   * The blockers that belong to one page field, keyed like the draft
   * schema's field errors so an editor can show them beside that field.
   */
  fieldErrors: Partial<Record<PublishValidationField, string[]>>;
  /** `errors` with codes, for display in the interface language. */
  codedErrors: CodedValidationMessage[];
  /** `warnings` with codes, for display in the interface language. */
  codedWarnings: CodedValidationMessage[];
  /** `fieldErrors` with codes, keyed the same way. */
  codedFieldErrors: Partial<
    Record<PublishValidationField, CodedValidationMessage[]>
  >;
};

export async function validateForPublish(
  input: z.infer<typeof pageDraftSchema> & {
    hero?: string;
    socialImage?: string;
  }
): Promise<PublishValidation> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const fieldErrors: PublishValidation['fieldErrors'] = {};
  const codedErrors: CodedValidationMessage[] = [];
  const codedWarnings: CodedValidationMessage[] = [];
  const codedFieldErrorsMap: PublishValidation['codedFieldErrors'] = {};
  const pushCoded = (
    list: CodedValidationMessage[],
    entry: CodedValidationMessage
  ) => {
    const key = `${entry.code}\u0000${entry.message}\u0000${JSON.stringify(entry.params ?? {})}`;
    if (
      !list.some(
        (existing) =>
          `${existing.code}\u0000${existing.message}\u0000${JSON.stringify(existing.params ?? {})}` ===
          key
      )
    )
      list.push(entry);
  };
  const block = (
    field: PublishValidationField,
    code: string,
    message: string,
    params?: CodedValidationMessage['params']
  ) => {
    errors.push(message);
    const entry: CodedValidationMessage = {
      code,
      message,
      ...(params ? { params } : {})
    };
    pushCoded(codedErrors, entry);
    const messages = (fieldErrors[field] ??= []);
    if (!messages.includes(message)) messages.push(message);
    pushCoded((codedFieldErrorsMap[field] ??= []), entry);
  };
  const warn = (
    code: string,
    message: string,
    params?: CodedValidationMessage['params']
  ) => {
    warnings.push(message);
    pushCoded(codedWarnings, {
      code,
      message,
      ...(params ? { params } : {})
    });
  };
  if (!input.h1.trim())
    block('h1', 'page.heading_required', 'A page heading is required.');
  if (/<h1\b/i.test(input.bodyHtml))
    block(
      'bodyHtml',
      'page.body_contains_heading',
      'Body content must not contain an H1. Use the page heading field.'
    );
  if (/<h[4-6]\b/i.test(input.bodyHtml))
    block(
      'bodyHtml',
      'page.body_heading_level',
      'Body headings must use H2 or H3.'
    );
  let hasSectionHeading = false;
  for (const heading of input.bodyHtml.matchAll(/<h([23])\b/gi)) {
    if (heading[1] === '2') {
      hasSectionHeading = true;
    } else if (!hasSectionHeading) {
      block(
        'bodyHtml',
        'page.body_heading_order',
        'An H3 must follow an H2 section.'
      );
      break;
    }
  }
  if (/<(?:script|iframe|object|embed)\b/i.test(input.bodyHtml))
    block(
      'bodyHtml',
      'page.body_embed_not_allowed',
      'Scripts, iframes, objects and embeds are not allowed.'
    );
  if (input.hero && !input.heroDecorative && !input.heroAlt?.trim())
    block(
      'heroAlt',
      'page.hero_alt_missing',
      'The hero image needs localized alt text or must be marked decorative.'
    );
  if (input.socialImage && !input.socialImageAlt?.trim())
    block(
      'socialImageAlt',
      'page.social_alt_missing',
      'The social image needs localized alt text.'
    );
  for (const image of input.bodyHtml.matchAll(/<img\b([^>]*)>/gi)) {
    if (!/\balt=(?:"[^"]*"|'[^']*')/i.test(image[1])) {
      block(
        'bodyHtml',
        'page.body_image_alt_missing',
        'Every body image needs an alt attribute; use empty alt text only when it is deliberately decorative.'
      );
    }
  }
  const videos = [
    ...input.bodyHtml.matchAll(/<video\b([^>]*)>([\s\S]*?)<\/video>/gi)
  ];
  for (const video of videos) {
    const videoLabel = /\baria-label=(?:"([^"]*)"|'([^']*)')/i.exec(video[1]);
    if (!(videoLabel?.[1] ?? videoLabel?.[2] ?? '').trim()) {
      block(
        'bodyHtml',
        'page.video_label_missing',
        'Every video needs a localized accessible label.'
      );
    }
    const captionTrack = [...video[2].matchAll(/<track\b([^>]*)>/gi)].find(
      (track) => /\bkind=(?:"captions"|'captions')/i.test(track[1])
    );
    if (
      !captionTrack ||
      !/\bsrc=(?:"\/(?!\/)[^"]+"|'\/(?!\/)[^']+')/i.test(captionTrack[1])
    ) {
      block(
        'bodyHtml',
        'page.video_captions_missing',
        'Every video needs a local WebVTT captions track before publication.'
      );
    } else if (
      !/\bsrclang=(?:"[a-z][a-z0-9-]*"|'[a-z][a-z0-9-]*')/i.test(
        captionTrack[1]
      ) ||
      !/\blabel=(?:"([^"]*)"|'([^']*)')/i
        .exec(captionTrack[1])
        ?.slice(1)
        .find((value) => value?.trim())
    ) {
      block(
        'bodyHtml',
        'page.video_captions_details_missing',
        'Every video captions track needs a language and localized label.'
      );
    }
  }
  const diagramMarkers = [
    ...input.bodyHtml.matchAll(
      /<figure\b[^>]*\bdata-content-block=(?:"mermaid"|'mermaid')[^>]*>/gi
    )
  ];
  const diagrams = extractMermaidDiagramInputs(input.bodyHtml);
  if (diagrams.length !== diagramMarkers.length) {
    block(
      'bodyHtml',
      'page.diagram_structure_invalid',
      'Every Mermaid diagram must use the supported figure, source, and accessibility metadata structure.'
    );
  }
  if (diagrams.length) {
    const { validateMermaidSource } = await import('./mermaid-validation');
    for (const [index, diagram] of diagrams.entries()) {
      const result = await validateMermaidSource(diagram);
      if (!result.ok) {
        const label = diagram.blockId
          ? `Mermaid diagram ${diagram.blockId}`
          : `Mermaid diagram ${index + 1}`;
        block(
          'bodyHtml',
          'page.diagram_invalid',
          `${label}: ${result.message}`,
          {
            detail: result.message
          }
        );
      }
    }
  }
  const hrefs = [...input.bodyHtml.matchAll(/href="([^"]+)"/g)].map(
    (match) => match[1]
  );
  for (const href of hrefs)
    if (!safeUrl.safeParse(href).success)
      block('bodyHtml', 'page.link_malformed', `Malformed link: ${href}`, {
        href
      });
  if (!input.seoTitle)
    warn(
      'page.seo_title_warning',
      'Add a focused SEO title; the page H1 will be used for now.'
    );
  if (!input.metaDescription)
    warn(
      'page.meta_description_warning',
      'Add a meta description; the introduction will be used for now.'
    );
  return {
    errors: [...new Set(errors)],
    warnings: [...new Set(warnings)],
    fieldErrors,
    codedErrors,
    codedWarnings,
    codedFieldErrors: codedFieldErrorsMap
  };
}

export { safeUrl };
