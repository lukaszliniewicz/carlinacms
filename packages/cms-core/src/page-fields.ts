export type PageFieldGroup = 'hero' | 'search' | 'sharing';
export type PageFieldId =
  | 'heroVariant'
  | 'heroAlt'
  | 'heroDecorative'
  | 'seoTitle'
  | 'metaDescription'
  | 'excludeFromSearch'
  | 'socialTitle'
  | 'socialDescription'
  | 'socialImageAlt';
/** A value the page uses when the field is empty, in order. */
export type PageFieldFallback =
  'h1' | 'introduction' | 'heroAlt' | 'seoTitle' | 'metaDescription';

interface PageFieldBase {
  readonly id: PageFieldId;
  readonly group: PageFieldGroup;
  /** The editor profile switch that shows or hides the field. */
  readonly profileField: 'hero' | 'seo';
  readonly label: string;
  readonly help?: string;
}
export interface PageTextFieldDefinition extends PageFieldBase {
  readonly kind: 'text';
  readonly maxLength: number;
  readonly multiline: boolean;
  readonly fallback?: readonly PageFieldFallback[];
}
export interface PageChoiceFieldDefinition extends PageFieldBase {
  readonly kind: 'choice';
  readonly options: readonly {
    readonly value: string;
    readonly label: string;
    readonly description?: string;
  }[];
}
export interface PageToggleFieldDefinition extends PageFieldBase {
  readonly kind: 'toggle';
}
export type PageFieldDefinition =
  | PageTextFieldDefinition
  | PageChoiceFieldDefinition
  | PageToggleFieldDefinition;

/**
 * The single definition of the hero, search and sharing page fields. The
 * editor panels and the server validation both read limits and wording from
 * here, so neither side can drift.
 *
 * Fallbacks record what the page actually uses when the field is empty: the
 * page writer fills `seoTitle` from the heading, `metaDescription` from the
 * introduction and `socialImageAlt` from the hero description and then the
 * heading, while `socialTitle` and `socialDescription` fall back at render
 * to the search title and description (and on from there).
 */
export const pageFields: readonly PageFieldDefinition[] = [
  {
    id: 'heroVariant',
    group: 'hero',
    profileField: 'hero',
    kind: 'choice',
    label: 'Layout',
    options: [
      {
        value: 'split',
        label: 'Beside the text',
        description: 'The image sits next to the heading'
      },
      {
        value: 'overlay',
        label: 'Behind the text',
        description: 'The heading sits over a full-width image'
      }
    ]
  },
  {
    id: 'heroAlt',
    group: 'hero',
    profileField: 'hero',
    kind: 'text',
    label: 'Image description',
    help: 'For people who cannot see the image.',
    maxLength: 500,
    multiline: true
  },
  {
    id: 'heroDecorative',
    group: 'hero',
    profileField: 'hero',
    kind: 'toggle',
    label: 'Decorative only, nothing to describe'
  },
  {
    id: 'seoTitle',
    group: 'search',
    profileField: 'seo',
    kind: 'text',
    label: 'Title in search results',
    maxLength: 255,
    multiline: false,
    fallback: ['h1']
  },
  {
    id: 'metaDescription',
    group: 'search',
    profileField: 'seo',
    kind: 'text',
    label: 'Description in search results',
    maxLength: 500,
    multiline: true,
    fallback: ['introduction']
  },
  {
    id: 'excludeFromSearch',
    group: 'search',
    profileField: 'seo',
    kind: 'toggle',
    label: 'Keep this page out of search engines'
  },
  {
    id: 'socialTitle',
    group: 'sharing',
    profileField: 'seo',
    kind: 'text',
    label: 'Title when shared',
    maxLength: 255,
    multiline: false,
    fallback: ['seoTitle', 'h1']
  },
  {
    id: 'socialDescription',
    group: 'sharing',
    profileField: 'seo',
    kind: 'text',
    label: 'Description when shared',
    maxLength: 500,
    multiline: true,
    fallback: ['metaDescription', 'introduction']
  },
  {
    id: 'socialImageAlt',
    group: 'sharing',
    profileField: 'seo',
    kind: 'text',
    label: 'Shared image description',
    help: 'For people who cannot see the image.',
    maxLength: 500,
    multiline: true,
    fallback: ['heroAlt', 'h1']
  }
];

export function pageField<Id extends PageFieldId>(
  id: Id
): PageFieldDefinition & { id: Id } {
  const field = pageFields.find((candidate) => candidate.id === id);
  if (!field) throw new Error(`Unknown page field "${id}".`);
  return field as PageFieldDefinition & { id: Id };
}

export function pageTextField(id: PageFieldId): PageTextFieldDefinition {
  const field = pageField(id);
  if (field.kind !== 'text')
    throw new Error(`Page field "${id}" is not a text field.`);
  return field;
}

export function pageFieldsIn(
  group: PageFieldGroup
): readonly PageFieldDefinition[] {
  return pageFields.filter((field) => field.group === group);
}
