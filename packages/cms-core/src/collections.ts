/**
 * Collections: record types a site or module declares in code and editors
 * fill in, such as posts, FAQs or testimonials.
 *
 * A collection is a fixed query surface over two engine tables. Its fields
 * use the editable-surface field kinds, so validation, rich-text sanitising
 * and translation checks are the ones pages already use: each collection
 * derives a synthetic surface for its values. Anything that needs relations,
 * richer queries or domain rules stays a module.
 *
 * This module is browser-safe: it holds declarations and pure validation.
 */
import {
  collectionIdPattern,
  normalizeEditableFieldDefinition,
  structuredReferenceValues,
  validateEditableSurfaceDefinition,
  validateStructuredContent,
  type EditableFieldDefinition,
  type EditableSurfaceDefinition,
  type EditableWriteRole,
  type StructuredContentPayload,
  type StructuredContentValidationIssue,
  type StructuredReferenceValueAtPath
} from './editable-surfaces';

export { collectionIdPattern };

/** The content type id every collection surface applies to. */
export const COLLECTION_CONTENT_TYPE = 'collection';

/** How records are ordered in lists. `manual` enables reordering. */
export type CollectionOrdering = 'manual' | 'newest' | 'title';

export const collectionOrderings = [
  'manual',
  'newest',
  'title'
] as const satisfies readonly CollectionOrdering[];

export interface CollectionRouteDefinition {
  /**
   * The path segment of the detail route, `/{locale}/{segment}/{slug}`.
   * Unique among collections.
   */
  readonly segment: string;
  /** Field paths that supply the detail page's search metadata. */
  readonly seo?: {
    /** A text field for the meta description. */
    readonly description?: string;
    /** A media field for the social image. */
    readonly image?: string;
  };
}

export interface CollectionLabels {
  /** The collection, in the plural: "Posts". */
  readonly label: string;
  /** One record: "Post". */
  readonly itemLabel: string;
}

export interface CollectionDefinition extends CollectionLabels {
  /** Stable persisted identifier, for example `posts`. Never renamed. */
  readonly id: string;
  /** The module that declares the collection. */
  readonly moduleId: string;
  /** Admin labels in other interface languages, keyed by language code. */
  readonly labels?: Readonly<Record<string, CollectionLabels>>;
  readonly description?: string;
  /** Version of the field schema; stored with every record's values. */
  readonly schemaVersion: number;
  readonly fields: readonly EditableFieldDefinition[];
  /** Path of the required text field that names a record. */
  readonly title: string;
  /**
   * Whether records have translations. A collection that is not localized
   * keeps its records in the primary locale and serves them in every locale.
   */
  readonly localized: boolean;
  readonly ordering: CollectionOrdering;
  /** Whether records carry free tags that lists can filter by. */
  readonly tags: boolean;
  /** The optional public detail route. Records then need a slug. */
  readonly route?: CollectionRouteDefinition;
  readonly agentGuidance?: string;
}

export type CollectionDefinitionInput = Omit<
  CollectionDefinition,
  'schemaVersion' | 'localized' | 'ordering' | 'tags'
> &
  Partial<
    Pick<
      CollectionDefinition,
      'schemaVersion' | 'localized' | 'ordering' | 'tags'
    >
  >;

/** Record slugs: the page slug rule, at most 180 characters. */
export const collectionSlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const COLLECTION_SLUG_MAX_LENGTH = 180;
/** A collection field's path: flat, since record values are one object. */
export const COLLECTION_FIELD_PATH_MAX_LENGTH = 120;
export const collectionFieldPathPattern = /^[a-z][a-z0-9-]{0,119}$/;
/**
 * The most records one manually ordered collection can hold per language:
 * a reorder sends the whole order in one request.
 */
export const COLLECTION_REORDER_MAX_ITEMS = 2000;
export const COLLECTION_TITLE_MAX_LENGTH = 255;
export const COLLECTION_TAG_MAX_LENGTH = 60;
export const COLLECTION_TAG_LIMIT = 20;
/** The largest public list page a loader returns. */
export const COLLECTION_LIST_MAX_PAGE_SIZE = 100;

/**
 * Route segments a collection may not take: the engine's own routes and the
 * files every site serves at the root.
 */
export const reservedCollectionSegments: ReadonlySet<string> = new Set([
  'admin',
  'api',
  'auth',
  'media',
  'login',
  'logout',
  'preview',
  'robots.txt',
  'sitemap.xml',
  'feed',
  'rss'
]);

function freezeField(field: EditableFieldDefinition): EditableFieldDefinition {
  const normalized = normalizeEditableFieldDefinition(field);
  if (normalized.kind === 'collection') {
    return Object.freeze({
      ...normalized,
      fields: Object.freeze(
        normalized.fields.map((item) =>
          Object.freeze({
            ...item,
            ...(item.kind === 'reference'
              ? {
                  targets: Object.freeze(
                    item.targets.map((target) => Object.freeze({ ...target }))
                  )
                }
              : {})
          })
        )
      )
    });
  }
  return Object.freeze({
    ...normalized,
    ...(normalized.kind === 'reference'
      ? {
          targets: Object.freeze(
            normalized.targets.map((target) => Object.freeze({ ...target }))
          )
        }
      : {})
  });
}

function freezeFields(
  fields: readonly EditableFieldDefinition[]
): readonly EditableFieldDefinition[] {
  return Object.freeze(
    fields.map(freezeField)
  ) as readonly EditableFieldDefinition[];
}

/**
 * Declare a collection. Defaults: schema version 1, localized, manual
 * ordering, no tags. The registry validates the result when its module is
 * registered.
 */
export function defineCollection(
  input: CollectionDefinitionInput
): CollectionDefinition {
  const definition: CollectionDefinition = {
    ...input,
    schemaVersion: input.schemaVersion ?? 1,
    localized: input.localized ?? true,
    ordering: input.ordering ?? 'manual',
    tags: input.tags ?? false,
    fields: freezeFields(input.fields),
    ...(input.labels
      ? {
          labels: Object.freeze(
            Object.fromEntries(
              Object.entries(input.labels).map(([language, labels]) => [
                language,
                Object.freeze({ ...labels })
              ])
            )
          )
        }
      : {}),
    ...(input.route
      ? {
          route: Object.freeze({
            ...input.route,
            ...(input.route.seo
              ? { seo: Object.freeze({ ...input.route.seo }) }
              : {})
          })
        }
      : {})
  };
  return Object.freeze(definition);
}

/** The id of the synthetic surface a collection's values validate against. */
export function collectionSurfaceId(collectionId: string): string {
  return `collection.${collectionId}`;
}

/** The synthetic editable surface that holds one record's values. */
export function collectionSurface(
  collection: CollectionDefinition
): EditableSurfaceDefinition {
  return {
    id: collectionSurfaceId(collection.id),
    moduleId: collection.moduleId,
    schemaVersion: collection.schemaVersion,
    label: collection.itemLabel,
    description: collection.description ?? collection.label,
    appliesTo: { contentTypeId: COLLECTION_CONTENT_TYPE },
    fields: collection.fields,
    ...(collection.agentGuidance
      ? { agentGuidance: collection.agentGuidance }
      : {})
  };
}

function topLevelField(
  collection: CollectionDefinition,
  path: string | undefined
): EditableFieldDefinition | undefined {
  return path === undefined
    ? undefined
    : collection.fields.find((field) => field.path === path);
}

/**
 * Check one collection declaration. Throws an `Error` that names the
 * collection and the rule it breaks.
 */
export function validateCollectionDefinition(
  collection: CollectionDefinition
): void {
  const name = `Collection "${String(collection.id)}"`;
  if (
    typeof collection.id !== 'string' ||
    collection.id.length > 48 ||
    !collectionIdPattern.test(collection.id)
  ) {
    throw new Error(
      `${name} must use lower-case words joined by hyphens, at most 48 characters.`
    );
  }
  if (!collection.label?.trim() || !collection.itemLabel?.trim()) {
    throw new Error(`${name} must declare a label and an item label.`);
  }
  for (const [language, labels] of Object.entries(collection.labels ?? {})) {
    if (!labels?.label?.trim() || !labels.itemLabel?.trim()) {
      throw new Error(
        `${name} labels for "${language}" must declare a label and an item label.`
      );
    }
  }
  if (
    !Number.isInteger(collection.schemaVersion) ||
    collection.schemaVersion < 1
  ) {
    throw new Error(`${name} schema version must be a positive integer.`);
  }
  if (!collectionOrderings.includes(collection.ordering)) {
    throw new Error(
      `${name} ordering must be one of ${collectionOrderings.join(', ')}.`
    );
  }
  if (typeof collection.localized !== 'boolean') {
    throw new Error(`${name} must say whether it is localized.`);
  }
  if (typeof collection.tags !== 'boolean') {
    throw new Error(`${name} must say whether it uses tags.`);
  }
  if (!Array.isArray(collection.fields) || !collection.fields.length) {
    throw new Error(`${name} must declare at least one field.`);
  }
  validateEditableSurfaceDefinition(collectionSurface(collection));
  const title = topLevelField(collection, collection.title);
  if (title?.kind !== 'text' || !title.required || title.multiline) {
    throw new Error(
      `${name} title "${collection.title}" must name a required single-line text field.`
    );
  }
  // The title is copied into publications, lists, slugs and audit entries,
  // so it is public by declaration rather than by projection.
  if (title.permissions.read !== 'public') {
    throw new Error(
      `${name} title "${collection.title}" must be publicly readable.`
    );
  }
  for (const field of collection.fields) {
    // Record values are one flat object keyed by field path: partial
    // updates, the title column and media decoration read it by key.
    const offending = [
      field,
      ...(field.kind === 'collection' ? field.fields : [])
    ].find((declared) => !collectionFieldPathPattern.test(declared.path));
    if (offending) {
      const shown =
        offending === field ? field.path : `${field.path} > ${offending.path}`;
      throw new Error(
        `${name} field "${shown}" must use a flat path of at most ${COLLECTION_FIELD_PATH_MAX_LENGTH} lower-case letters, digits and hyphens.`
      );
    }
    if (field.capabilities.visibility) {
      throw new Error(
        `${name} field "${field.path}" cannot expose visibility; records are shown or not as a whole.`
      );
    }
  }
  if (collection.route) {
    const segment = collection.route.segment;
    if (
      typeof segment !== 'string' ||
      segment.length > 60 ||
      !collectionSlugPattern.test(segment) ||
      reservedCollectionSegments.has(segment)
    ) {
      throw new Error(
        `${name} route segment "${String(segment)}" must be a lower-case slug that the engine does not reserve.`
      );
    }
    const description = collection.route.seo?.description;
    if (
      description !== undefined &&
      topLevelField(collection, description)?.kind !== 'text'
    ) {
      throw new Error(
        `${name} SEO description "${description}" must name a text field.`
      );
    }
    const image = collection.route.seo?.image;
    if (image !== undefined) {
      const field = topLevelField(collection, image);
      if (
        field?.kind !== 'media' ||
        (field.acceptedKinds?.length && !field.acceptedKinds.includes('image'))
      ) {
        throw new Error(
          `${name} SEO image "${image}" must name a media field that accepts images.`
        );
      }
    }
  }
}

/**
 * Check every collection a registry declares: valid on its own, declared by
 * the module that lists it, with unique ids and unique route segments.
 */
export function validateCollections(
  modules: readonly {
    readonly id: string;
    readonly collections?: readonly CollectionDefinition[];
  }[]
): void {
  const ids = new Set<string>();
  const segments = new Map<string, string>();
  for (const module of modules) {
    for (const collection of module.collections ?? []) {
      validateCollectionDefinition(collection);
      if (collection.moduleId !== module.id) {
        throw new Error(
          `Collection "${collection.id}" must belong to module "${module.id}".`
        );
      }
      if (ids.has(collection.id)) {
        throw new Error(`Collection "${collection.id}" is declared twice.`);
      }
      ids.add(collection.id);
      const segment = collection.route?.segment;
      if (segment !== undefined) {
        const owner = segments.get(segment);
        if (owner) {
          throw new Error(
            `Collections "${owner}" and "${collection.id}" use the same route segment "${segment}".`
          );
        }
        segments.set(segment, collection.id);
      }
    }
  }
}

/** The values payload a record stores. */
export interface CollectionRecordValues {
  readonly schemaVersion: number;
  readonly values: Readonly<Record<string, unknown>>;
}

/** Wrap record values as the structured-content payload of its surface. */
export function collectionPayload(
  collection: CollectionDefinition,
  values: Readonly<Record<string, unknown>>,
  schemaVersion = collection.schemaVersion
): StructuredContentPayload {
  return {
    formatVersion: 1,
    surfaces: {
      [collectionSurfaceId(collection.id)]: { schemaVersion, values }
    }
  };
}

/** The reference values a record's values carry, with their field paths. */
export function collectionReferenceValues(
  collection: CollectionDefinition,
  values: Readonly<Record<string, unknown>>,
  schemaVersion = collection.schemaVersion
): readonly StructuredReferenceValueAtPath[] {
  return structuredReferenceValues(
    collectionPayload(collection, values, schemaVersion),
    [collectionSurface(collection)]
  );
}

export interface CollectionValuesValidationOptions {
  readonly mode?: 'draft' | 'publish';
  readonly actorRole?: EditableWriteRole;
  /** The record's stored values, for write-permission checks. */
  readonly current?: Readonly<Record<string, unknown>>;
  /** The source record's values, for a translation's structure checks. */
  readonly source?: Readonly<Record<string, unknown>>;
}

/**
 * Validate one record's values against its collection, through the
 * editable-surface validator. Required fields are required in drafts too.
 * Issue paths are field paths without the surface prefix.
 */
export function validateCollectionValues(
  collection: CollectionDefinition,
  values: unknown,
  options: CollectionValuesValidationOptions = {}
): {
  readonly valid: boolean;
  readonly issues: readonly StructuredContentValidationIssue[];
} {
  const surface = collectionSurface(collection);
  const valuesObject =
    values && typeof values === 'object' && !Array.isArray(values)
      ? (values as Record<string, unknown>)
      : undefined;
  if (!valuesObject) {
    return {
      valid: false,
      issues: [
        {
          severity: 'error',
          code: 'invalid_collection_values',
          path: 'values',
          message: 'Record values must be an object keyed by field path.'
        }
      ]
    };
  }
  const result = validateStructuredContent(
    collectionPayload(collection, valuesObject),
    [surface],
    {
      contentTypeId: COLLECTION_CONTENT_TYPE,
      mode: options.mode,
      actorRole: options.actorRole,
      ...(options.current
        ? { current: collectionPayload(collection, options.current) }
        : {}),
      ...(options.source
        ? { source: collectionPayload(collection, options.source) }
        : {})
    }
  );
  const prefix = `structuredContent.surfaces.${surface.id}.values.`;
  return {
    valid: result.valid,
    issues: result.issues.map((issue) =>
      issue.path.startsWith(prefix)
        ? { ...issue, path: issue.path.slice(prefix.length) }
        : issue
    )
  };
}

/**
 * A slug from free text: lower case, ASCII letters and digits joined by
 * single hyphens, at most 180 characters. Returns an empty string when the
 * text has nothing usable.
 */
export function collectionSlug(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, COLLECTION_SLUG_MAX_LENGTH)
    .replace(/-+$/g, '');
}

export function isCollectionSlug(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= COLLECTION_SLUG_MAX_LENGTH &&
    collectionSlugPattern.test(value)
  );
}

/**
 * Normalise record tags: trimmed, inner whitespace collapsed, lower case,
 * unique, in the order given. Returns `undefined` for input that is not a
 * list of short strings within the limit.
 */
export function normalizeCollectionTags(
  value: unknown
): readonly string[] | undefined {
  if (!Array.isArray(value) || value.length > COLLECTION_TAG_LIMIT) {
    return undefined;
  }
  const tags: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string') return undefined;
    const tag = entry.trim().replace(/\s+/g, ' ').toLowerCase();
    if (!tag) continue;
    if (tag.length > COLLECTION_TAG_MAX_LENGTH) return undefined;
    if (!tags.includes(tag)) tags.push(tag);
  }
  return tags;
}

/** A collection's admin labels in one interface language. */
export function collectionLabels(
  collection: CollectionDefinition,
  language?: string
): CollectionLabels {
  const localized =
    language === undefined ? undefined : collection.labels?.[language];
  return (
    localized ?? {
      label: collection.label,
      itemLabel: collection.itemLabel
    }
  );
}
