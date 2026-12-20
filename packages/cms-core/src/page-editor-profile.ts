import {
  isValidEditorTextTranslations,
  type StructuredContentPayload
} from './editable-surfaces';

export const PAGE_EDITOR_FIELD_IDS = [
  'heading',
  'introduction',
  'eyebrow',
  'body',
  'hero',
  'seo',
  'structuredContent'
] as const;

export type PageEditorFieldId = (typeof PAGE_EDITOR_FIELD_IDS)[number];

export type PageEditorSurface = 'admin' | 'frontend';

export interface PageEditorFieldAvailability {
  readonly admin: boolean;
  readonly frontend: boolean;
}

/** The name a page kind is offered under when a page is created. */
export interface PageKindCreation {
  readonly label: string;
  /** The label in other interface languages, by code, for example `de`. */
  readonly labels?: Readonly<Record<string, string>>;
  readonly description?: string;
  /**
   * Structured content a new page of this kind starts with, such as the
   * fixed items of a collection editors cannot add. A page created with
   * structured content of its own keeps that instead.
   */
  readonly initialStructuredContent?: StructuredContentPayload;
}

/**
 * Page kinds offered at creation are stored in a 32-character column and
 * passed through the creation API, which takes hyphenated identifiers.
 */
export const creatablePageKindPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
export const creatablePageKindMaxLength = 32;

export interface PageEditorProfileDefinition {
  /**
   * A stable, module-owned identifier used in discovery and diagnostics.
   */
  readonly id: string;
  readonly moduleId: string;
  readonly label: string;
  readonly description: string;
  readonly appliesTo: {
    readonly contentTypeId: string;
    readonly pageKinds: readonly string[];
  };
  /**
   * Omitted fields retain the complete regular-page defaults. A boolean
   * applies to both editor surfaces; a partial object can distinguish the
   * full administrator editor from frontend editing.
   */
  readonly fields?: Partial<
    Readonly<
      Record<PageEditorFieldId, boolean | Partial<PageEditorFieldAvailability>>
    >
  >;
  /**
   * The persisted block kinds this page kind's body allows. Omitted means
   * every registered block kind is allowed.
   */
  readonly allowedBlocks?: readonly string[];
  /**
   * Offers the page kinds this profile applies to when an editor creates a
   * page, under this name. Omitted keeps them out of the choice, as for a
   * kind a site seeds or creates only in code.
   */
  readonly creation?: PageKindCreation;
  readonly agentGuidance?: string;
}

export interface ResolvedPageEditorProfile {
  readonly id: string;
  readonly moduleId: string;
  readonly label: string;
  readonly description: string;
  readonly appliesTo: {
    readonly contentTypeId: string;
    readonly pageKinds: readonly string[];
  };
  readonly fields: Readonly<
    Record<PageEditorFieldId, PageEditorFieldAvailability>
  >;
  readonly allowedBlocks?: readonly string[];
  /**
   * Offers the page kinds this profile applies to when an editor creates a
   * page, under this name. Omitted keeps them out of the choice, as for a
   * kind a site seeds or creates only in code.
   */
  readonly creation?: PageKindCreation;
  readonly agentGuidance?: string;
}

const fullAvailability: PageEditorFieldAvailability = Object.freeze({
  admin: true,
  frontend: true
});

const defaultFields = Object.freeze(
  Object.fromEntries(
    PAGE_EDITOR_FIELD_IDS.map((field) => [field, fullAvailability])
  ) as Record<PageEditorFieldId, PageEditorFieldAvailability>
);

export const defaultPageEditorProfile: ResolvedPageEditorProfile =
  Object.freeze({
    id: 'core.regular-page',
    moduleId: 'core',
    label: 'Regular page',
    description:
      'The complete CarlinaCMS page editor, including content, hero, SEO, and registered structured content.',
    appliesTo: {
      contentTypeId: 'page',
      pageKinds: []
    },
    fields: defaultFields,
    agentGuidance:
      'Every canonical page field is rendered and may be managed through the declared editorial workflow.'
  });

const identifierPattern = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/;

export function validatePageEditorProfileDefinition(
  profile: PageEditorProfileDefinition
) {
  if (
    !identifierPattern.test(profile.id) ||
    !identifierPattern.test(profile.moduleId)
  ) {
    throw new Error(
      `Page-editor profile "${profile.id}" must use lowercase dot- or hyphen-separated identifiers.`
    );
  }
  if (!profile.id.startsWith(`${profile.moduleId}.`)) {
    throw new Error(
      `Page-editor profile "${profile.id}" must use the "${profile.moduleId}." namespace.`
    );
  }
  if (!profile.label.trim() || !profile.description.trim()) {
    throw new Error(
      `Page-editor profile "${profile.id}" needs a label and description.`
    );
  }
  if (
    !identifierPattern.test(profile.appliesTo.contentTypeId) ||
    !profile.appliesTo.pageKinds.length ||
    profile.appliesTo.pageKinds.some((kind) => !identifierPattern.test(kind)) ||
    new Set(profile.appliesTo.pageKinds).size !==
      profile.appliesTo.pageKinds.length
  ) {
    throw new Error(
      `Page-editor profile "${profile.id}" must target a content type and one or more unique page kinds.`
    );
  }
  for (const [field, availability] of Object.entries(profile.fields ?? {})) {
    if (!PAGE_EDITOR_FIELD_IDS.includes(field as PageEditorFieldId)) {
      throw new Error(
        `Page-editor profile "${profile.id}" declares unknown field "${field}".`
      );
    }
    if (typeof availability === 'boolean') continue;
    if (
      !availability ||
      typeof availability !== 'object' ||
      Object.keys(availability).some(
        (surface) =>
          !['admin', 'frontend'].includes(surface) ||
          typeof availability[surface as PageEditorSurface] !== 'boolean'
      )
    ) {
      throw new Error(
        `Page-editor profile "${profile.id}" has invalid availability for "${field}".`
      );
    }
  }
  if (profile.allowedBlocks !== undefined) {
    if (
      !Array.isArray(profile.allowedBlocks) ||
      !profile.allowedBlocks.length ||
      profile.allowedBlocks.some(
        (kind) => typeof kind !== 'string' || !identifierPattern.test(kind)
      ) ||
      new Set(profile.allowedBlocks).size !== profile.allowedBlocks.length
    ) {
      throw new Error(
        `Page-editor profile "${profile.id}" has invalid allowed blocks.`
      );
    }
  }
  if (
    profile.creation !== undefined &&
    (!profile.creation ||
      typeof profile.creation !== 'object' ||
      typeof profile.creation.label !== 'string' ||
      !profile.creation.label.trim() ||
      !isValidEditorTextTranslations(profile.creation.labels) ||
      (profile.creation.description !== undefined &&
        (typeof profile.creation.description !== 'string' ||
          !profile.creation.description.trim())))
  ) {
    throw new Error(
      `Page-editor profile "${profile.id}" has an invalid creation label.`
    );
  }
  if (
    profile.creation &&
    profile.appliesTo.pageKinds.some(
      (kind) =>
        kind.length > creatablePageKindMaxLength ||
        !creatablePageKindPattern.test(kind)
    )
  ) {
    throw new Error(
      `Page-editor profile "${profile.id}" offers a page kind at creation that is not a hyphenated identifier of at most ${creatablePageKindMaxLength} characters.`
    );
  }
  const initial = profile.creation?.initialStructuredContent;
  if (
    initial !== undefined &&
    (typeof initial !== 'object' ||
      initial === null ||
      initial.formatVersion !== 1 ||
      typeof initial.surfaces !== 'object' ||
      initial.surfaces === null)
  ) {
    throw new Error(
      `Page-editor profile "${profile.id}" has invalid initial structured content.`
    );
  }
  if (profile.agentGuidance !== undefined && !profile.agentGuidance.trim()) {
    throw new Error(
      `Page-editor profile "${profile.id}" has empty agent guidance.`
    );
  }
}

export function resolvePageEditorProfile(
  profile?: PageEditorProfileDefinition
): ResolvedPageEditorProfile {
  if (!profile) return defaultPageEditorProfile;
  validatePageEditorProfileDefinition(profile);
  return Object.freeze({
    ...profile,
    appliesTo: Object.freeze({
      contentTypeId: profile.appliesTo.contentTypeId,
      pageKinds: Object.freeze([...profile.appliesTo.pageKinds])
    }),
    ...(profile.allowedBlocks
      ? { allowedBlocks: Object.freeze([...profile.allowedBlocks]) }
      : {}),
    fields: Object.freeze(
      Object.fromEntries(
        PAGE_EDITOR_FIELD_IDS.map((field) => {
          const declared = profile.fields?.[field];
          const availability =
            typeof declared === 'boolean'
              ? {
                  admin: declared,
                  frontend: declared
                }
              : {
                  admin: declared?.admin ?? fullAvailability.admin,
                  frontend: declared?.frontend ?? fullAvailability.frontend
                };
          return [field, Object.freeze(availability)];
        })
      ) as Record<PageEditorFieldId, PageEditorFieldAvailability>
    )
  });
}

export function pageEditorFieldEnabled(
  profile: ResolvedPageEditorProfile | undefined,
  field: PageEditorFieldId,
  surface: PageEditorSurface
) {
  return (profile ?? defaultPageEditorProfile).fields[field][surface];
}
