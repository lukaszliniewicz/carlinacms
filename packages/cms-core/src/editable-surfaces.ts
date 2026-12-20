export type EditableFieldKind =
  | 'text'
  | 'rich-text'
  | 'link'
  | 'media'
  | 'number'
  | 'boolean'
  | 'enum'
  | 'reference'
  | 'collection';

/** Collection ids: lower-case words joined by hyphens, at most 48 characters. */
export const collectionIdPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

export type EditableLocalizationMode =
  'localized' | 'shared' | 'inherited' | 'code-owned';

export type EditableReadRole = 'public' | 'editor' | 'admin';
export type EditableWriteRole = 'editor' | 'admin' | 'code';

export interface EditableFieldCapabilities {
  readonly value: boolean;
  readonly visibility: boolean;
  readonly order: boolean;
  readonly count: boolean;
}

export interface EditableFieldPermissions {
  readonly read: EditableReadRole;
  readonly write: EditableWriteRole;
}

/**
 * Wording an editor reads, in other interface languages, by language code
 * (`de`, `pl`). The plain `label` or `description` beside it is the default
 * and what agents read; an entry here replaces it when the editor's
 * interface language matches.
 */
export type EditorTextTranslations = Readonly<Record<string, string>>;

interface EditableFieldDefinitionBase {
  /**
   * Stable path relative to its surface or enclosing collection item.
   * Changing it requires a structured-content migration.
   */
  readonly path: string;
  readonly kind: EditableFieldKind;
  readonly label: string;
  readonly labels?: EditorTextTranslations;
  readonly description?: string;
  readonly descriptions?: EditorTextTranslations;
  readonly required?: boolean;
  readonly localization: EditableLocalizationMode;
  readonly capabilities: EditableFieldCapabilities;
  readonly permissions: EditableFieldPermissions;
  readonly translationGuidance?: string;
  readonly agentGuidance?: string;
}

export interface EditableTextFieldDefinition extends EditableFieldDefinitionBase {
  readonly kind: 'text';
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly multiline?: boolean;
}

export interface EditableRichTextFieldDefinition extends EditableFieldDefinitionBase {
  readonly kind: 'rich-text';
  readonly maxLength?: number;
  readonly allowedBlocks?: readonly string[];
}

export interface EditableLinkFieldDefinition extends EditableFieldDefinitionBase {
  readonly kind: 'link';
  readonly allowedSchemes?: readonly (
    'internal' | 'http' | 'https' | 'mailto' | 'tel'
  )[];
  readonly requireLabel?: boolean;
}

export interface EditableMediaFieldDefinition extends EditableFieldDefinitionBase {
  readonly kind: 'media';
  readonly acceptedKinds?: readonly (
    'image' | 'video' | 'audio' | 'document'
  )[];
  readonly requireAlt?: boolean;
}

export interface EditableNumberFieldDefinition extends EditableFieldDefinitionBase {
  readonly kind: 'number';
  readonly minimum?: number;
  readonly maximum?: number;
  readonly step?: number;
  readonly integer?: boolean;
}

export interface EditableBooleanFieldDefinition extends EditableFieldDefinitionBase {
  readonly kind: 'boolean';
}

export interface EditableEnumOption {
  readonly value: string;
  readonly label: string;
  readonly labels?: EditorTextTranslations;
}

export interface EditableEnumFieldDefinition extends EditableFieldDefinitionBase {
  readonly kind: 'enum';
  readonly options: readonly EditableEnumOption[];
}

export type EditableReferenceTarget =
  | { readonly type: 'page' }
  | { readonly type: 'record'; readonly collection: string };

export interface EditableReferenceFieldDefinition extends EditableFieldDefinitionBase {
  readonly kind: 'reference';
  readonly targets: readonly EditableReferenceTarget[];
}

export type EditableCollectionItemFieldDefinition =
  | EditableTextFieldDefinition
  | EditableRichTextFieldDefinition
  | EditableLinkFieldDefinition
  | EditableMediaFieldDefinition
  | EditableNumberFieldDefinition
  | EditableBooleanFieldDefinition
  | EditableEnumFieldDefinition
  | EditableReferenceFieldDefinition;

export interface EditableCollectionFieldDefinition extends EditableFieldDefinitionBase {
  readonly kind: 'collection';
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly itemLabel: string;
  readonly itemLabels?: EditorTextTranslations;
  readonly fields: readonly EditableCollectionItemFieldDefinition[];
}

export type EditableFieldDefinition =
  EditableCollectionItemFieldDefinition | EditableCollectionFieldDefinition;

export interface EditableSurfaceApplicability {
  readonly contentTypeId: string;
  readonly pageKinds?: readonly string[];
}

export interface EditableSurfaceDefinition {
  /** Stable persisted identifier. */
  readonly id: string;
  readonly moduleId: string;
  readonly schemaVersion: number;
  readonly label: string;
  readonly labels?: EditorTextTranslations;
  readonly description: string;
  readonly descriptions?: EditorTextTranslations;
  readonly appliesTo: EditableSurfaceApplicability;
  readonly fields: readonly EditableFieldDefinition[];
  readonly translationGuidance?: string;
  readonly agentGuidance?: string;
}

export interface StructuredLinkValue {
  readonly href: string;
  readonly label?: string;
}

export interface StructuredMediaValue {
  readonly mediaId: string;
  readonly mediaKind?: 'image' | 'video' | 'audio' | 'document';
  readonly alt?: string;
  readonly decorative?: boolean;
  readonly focalX?: number;
  readonly focalY?: number;
}

export type StructuredReferenceValue =
  | { readonly type: 'page'; readonly id: string }
  | {
      readonly type: 'record';
      readonly collection: string;
      readonly id: string;
    };

/**
 * A published target of a reference field as public content renders it.
 * A page reference names its page group id; a record reference names its
 * translation group id in the target collection. An unrouted collection's
 * record resolves with an empty `href`.
 */
export interface ResolvedReference {
  readonly type: 'page' | 'record';
  readonly title: string;
  readonly href: string;
}

export interface StructuredReferenceValueAtPath {
  readonly path: string;
  readonly value: StructuredReferenceValue;
}

const referenceIdPattern = /^[A-Za-z0-9-]{1,36}$/;

/** Stable lookup key of a structured reference value. */
export function referenceKey(value: StructuredReferenceValue): string {
  return value.type === 'page'
    ? `page:${value.id}`
    : `record:${value.collection}:${value.id}`;
}

/** Whether a value has the shape of a stored structured reference. */
export function isStructuredReferenceValue(
  value: unknown
): value is StructuredReferenceValue {
  const reference = objectValue(value);
  if (
    !reference ||
    typeof reference.id !== 'string' ||
    !referenceIdPattern.test(reference.id)
  ) {
    return false;
  }
  if (reference.type === 'page') return true;
  return (
    reference.type === 'record' &&
    typeof reference.collection === 'string' &&
    collectionIdPattern.test(reference.collection)
  );
}

/**
 * Reduces a stored reference value to its canonical keys: `type` and `id`,
 * plus `collection` for a record. Returns undefined when the shape lacks
 * those keys; validity against a field's targets is checked separately.
 */
export function normalizeReferenceValue(
  value: unknown
): StructuredReferenceValue | undefined {
  const reference = objectValue(value);
  if (!reference || typeof reference.id !== 'string') return undefined;
  if (reference.type === 'page') {
    return { type: 'page', id: reference.id };
  }
  if (reference.type === 'record' && typeof reference.collection === 'string') {
    return {
      type: 'record',
      collection: reference.collection,
      id: reference.id
    };
  }
  return undefined;
}

/**
 * Applies the field-definition defaults: a reference names the same target
 * in every language, so an omitted localization becomes `shared`.
 */
export function normalizeEditableFieldDefinition<
  T extends EditableFieldDefinition | EditableCollectionItemFieldDefinition
>(field: T): T {
  const raw = field as unknown as {
    readonly kind: EditableFieldKind;
    readonly localization?: EditableLocalizationMode;
  };
  const normalized =
    raw.kind === 'reference' && raw.localization === undefined
      ? ({ ...field, localization: 'shared' } as T)
      : field;
  if (normalized.kind === 'collection') {
    return {
      ...normalized,
      fields: normalized.fields.map((itemField) =>
        normalizeEditableFieldDefinition(itemField)
      )
    } as T;
  }
  return normalized;
}

export interface StructuredCollectionItem {
  readonly id: string;
  readonly [key: string]: unknown;
}

export interface StructuredSurfaceContent {
  readonly schemaVersion: number;
  readonly values: Readonly<Record<string, unknown>>;
  readonly visibility?: Readonly<Record<string, boolean>>;
}

export interface StructuredContentPayload {
  readonly formatVersion: 1;
  readonly surfaces: Readonly<Record<string, StructuredSurfaceContent>>;
}

export interface StructuredContentValidationIssue {
  readonly severity: 'error' | 'warning';
  readonly code: string;
  readonly path: string;
  readonly message: string;
  /**
   * Values for the translated wording of `message`, chosen by `code` on
   * display. Plain editor-safe values only (a field's site label, item and
   * length bounds); never ids or field paths.
   */
  readonly params?: Readonly<Record<string, string | number>>;
}

export interface StructuredContentValidationOptions {
  readonly contentTypeId: string;
  readonly pageKind?: string;
  readonly mode?: 'draft' | 'publish';
  readonly actorRole?: EditableWriteRole;
  readonly current?: StructuredContentPayload;
  readonly source?: StructuredContentPayload;
}

const identifierPattern = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/;
const languageCodePattern = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

/** Absent, or language codes each naming non-empty wording. */
export function isValidEditorTextTranslations(value: unknown): boolean {
  if (value === undefined) return true;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.entries(value).every(
    ([language, text]) =>
      languageCodePattern.test(language) &&
      typeof text === 'string' &&
      Boolean(text.trim())
  );
}
const fieldPathPattern = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)*$/;
const itemIdPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/;
const fieldKinds = new Set<EditableFieldKind>([
  'text',
  'rich-text',
  'link',
  'media',
  'number',
  'boolean',
  'enum',
  'reference',
  'collection'
]);
const localizationModes = new Set<EditableLocalizationMode>([
  'localized',
  'shared',
  'inherited',
  'code-owned'
]);
const readRoles = new Set<EditableReadRole>(['public', 'editor', 'admin']);
const writeRoles = new Set<EditableWriteRole>(['editor', 'admin', 'code']);

const own = (value: Record<string, unknown>, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(value, key);

function objectValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function valueAtPath(value: Record<string, unknown>, path: string): unknown {
  let current: unknown = value;
  for (const segment of path.split('.')) {
    const record = objectValue(current);
    if (!record || !own(record, segment)) return undefined;
    current = record[segment];
  }
  return current;
}

function deleteAtPath(value: Record<string, unknown>, path: string) {
  const segments = path.split('.');
  const last = segments.pop()!;
  let parent: Record<string, unknown> | undefined = value;
  for (const segment of segments) {
    parent = objectValue(parent?.[segment]);
    if (!parent) return;
  }
  delete parent[last];
}

function setAtPath(
  value: Record<string, unknown>,
  path: string,
  next: unknown
) {
  const segments = path.split('.');
  const last = segments.pop()!;
  let current = value;
  for (const segment of segments) {
    const child = objectValue(current[segment]);
    if (child) {
      current = child;
    } else {
      const created: Record<string, unknown> = {};
      current[segment] = created;
      current = created;
    }
  }
  current[last] = next;
}

function validateLength(
  value: string,
  field: {
    label: string;
    minLength?: number;
    maxLength?: number;
  },
  path: string,
  issues: StructuredContentValidationIssue[]
) {
  if (field.minLength !== undefined && value.length < field.minLength) {
    issues.push({
      severity: 'error',
      code: 'field_too_short',
      path,
      message: `Use at least ${field.minLength} characters.`,
      params: { label: field.label, minimum: field.minLength }
    });
  }
  if (field.maxLength !== undefined && value.length > field.maxLength) {
    issues.push({
      severity: 'error',
      code: 'field_too_long',
      path,
      message: `Use at most ${field.maxLength} characters.`,
      params: { label: field.label, maximum: field.maxLength }
    });
  }
}

function validateKnownValuePaths(
  value: Record<string, unknown>,
  paths: readonly string[],
  basePath: string,
  issues: StructuredContentValidationIssue[]
) {
  for (const key of Object.keys(value)) {
    const exact = paths.includes(key);
    const nested = paths
      .filter((path) => path.startsWith(`${key}.`))
      .map((path) => path.slice(key.length + 1));
    if (exact) continue;
    if (!nested.length) {
      issues.push({
        severity: 'error',
        code: 'unknown_field',
        path: `${basePath}.${key}`,
        message: 'Structured content may store only registered field paths.'
      });
      continue;
    }
    const child = objectValue(value[key]);
    if (!child) {
      issues.push({
        severity: 'error',
        code: 'invalid_field_namespace',
        path: `${basePath}.${key}`,
        message: 'A dotted editable field path requires an object namespace.'
      });
      continue;
    }
    validateKnownValuePaths(child, nested, `${basePath}.${key}`, issues);
  }
}

/** The kind of address a link may store. */
export type LinkScheme = 'internal' | 'http' | 'https' | 'mailto' | 'tel';

/**
 * The kind of a link address, or undefined when a link may not store it: a
 * path on this site, or a web, email or telephone address.
 */
export function linkScheme(value: string): LinkScheme | undefined {
  // eslint-disable-next-line no-control-regex -- Intentionally reject control bytes before accepting a link scheme.
  if (/[\u0000-\u001f\u007f]/.test(value)) return undefined;
  if (
    value.startsWith('/') &&
    !value.startsWith('//') &&
    !value.includes('\\')
  ) {
    return 'internal' as const;
  }
  try {
    const protocol = new URL(value).protocol.replace(':', '');
    return ['http', 'https', 'mailto', 'tel'].includes(protocol)
      ? (protocol as LinkScheme)
      : undefined;
  } catch {
    return undefined;
  }
}

function validateFieldValue(
  field: EditableFieldDefinition,
  value: unknown,
  path: string,
  issues: StructuredContentValidationIssue[],
  sourceValue?: unknown
) {
  if (field.localization === 'code-owned') {
    if (value !== undefined) {
      issues.push({
        severity: 'error',
        code: 'code_owned_value_persisted',
        path,
        message: `${field.label} is supplied by code and cannot be stored.`,
        params: { label: field.label }
      });
    }
    return;
  }
  if (value === undefined || value === null) {
    if (
      field.required &&
      !(
        (field.localization === 'shared' ||
          field.localization === 'inherited') &&
        sourceValue !== undefined
      )
    ) {
      issues.push({
        severity: 'error',
        code: 'required_field_missing',
        path,
        message: `${field.label} is required.`,
        params: { label: field.label }
      });
    }
    return;
  }

  if (field.kind === 'text' || field.kind === 'rich-text') {
    if (typeof value !== 'string') {
      issues.push({
        severity: 'error',
        code: 'invalid_field_type',
        path,
        message: `${field.label} must be text.`,
        params: { label: field.label }
      });
      return;
    }
    validateLength(value, field, path, issues);
    return;
  }

  if (field.kind === 'link') {
    const link = objectValue(value);
    const href = link?.href;
    if (
      !link ||
      typeof href !== 'string' ||
      (link.label !== undefined && typeof link.label !== 'string') ||
      Object.keys(link).some((key) => key !== 'href' && key !== 'label')
    ) {
      issues.push({
        severity: 'error',
        code: 'invalid_link',
        path,
        message: `${field.label} must contain only a valid href and optional label.`,
        params: { label: field.label }
      });
      return;
    }
    const scheme = linkScheme(href);
    if (
      !scheme ||
      (field.allowedSchemes?.length && !field.allowedSchemes.includes(scheme))
    ) {
      issues.push({
        severity: 'error',
        code: 'invalid_link_scheme',
        path,
        message: `${field.label} uses a destination that is not allowed.`,
        params: { label: field.label }
      });
    }
    if (
      field.requireLabel &&
      (typeof link.label !== 'string' || !link.label.trim())
    ) {
      issues.push({
        severity: 'error',
        code: 'link_label_missing',
        path,
        message: `${field.label} needs visible link text.`,
        params: { label: field.label }
      });
    }
    return;
  }

  if (field.kind === 'media') {
    const media = objectValue(value);
    if (
      !media ||
      typeof media.mediaId !== 'string' ||
      !itemIdPattern.test(media.mediaId) ||
      (media.alt !== undefined && typeof media.alt !== 'string') ||
      (media.decorative !== undefined &&
        typeof media.decorative !== 'boolean') ||
      (media.mediaKind !== undefined &&
        !['image', 'video', 'audio', 'document'].includes(
          String(media.mediaKind)
        )) ||
      Object.keys(media).some(
        (key) =>
          ![
            'mediaId',
            'mediaKind',
            'alt',
            'decorative',
            'focalX',
            'focalY'
          ].includes(key)
      )
    ) {
      issues.push({
        severity: 'error',
        code: 'invalid_media',
        path,
        message: `${field.label} must reference a media-library item.`,
        params: { label: field.label }
      });
      return;
    }
    if (
      field.requireAlt &&
      media.decorative !== true &&
      (typeof media.alt !== 'string' || !media.alt.trim())
    ) {
      issues.push({
        severity: 'error',
        code: 'media_alt_missing',
        path,
        message: `${field.label} needs alternative text or must be decorative.`,
        params: { label: field.label }
      });
    }
    for (const key of ['focalX', 'focalY'] as const) {
      if (
        media[key] !== undefined &&
        (typeof media[key] !== 'number' || media[key] < 0 || media[key] > 100)
      ) {
        issues.push({
          severity: 'error',
          code: 'invalid_media_focal_point',
          path: `${path}.${key}`,
          message: 'Media focal points must be between 0 and 100.'
        });
      }
    }
    return;
  }

  if (field.kind === 'reference') {
    const reference = objectValue(value);
    const keys = reference ? Object.keys(reference) : [];
    const declared =
      reference?.type === 'page'
        ? keys.every((key) => key === 'type' || key === 'id') &&
          field.targets.some((target) => target.type === 'page')
        : reference?.type === 'record'
          ? keys.every(
              (key) => key === 'type' || key === 'id' || key === 'collection'
            ) &&
            typeof reference.collection === 'string' &&
            field.targets.some(
              (target) =>
                target.type === 'record' &&
                target.collection === reference.collection
            )
          : false;
    if (
      !reference ||
      typeof reference.id !== 'string' ||
      !referenceIdPattern.test(reference.id) ||
      !declared
    ) {
      issues.push({
        severity: 'error',
        code: 'invalid_reference',
        path,
        message: `${field.label} must reference a declared page or record.`,
        params: { label: field.label }
      });
    }
    return;
  }

  if (field.kind === 'number') {
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      (field.integer && !Number.isInteger(value)) ||
      (field.minimum !== undefined && value < field.minimum) ||
      (field.maximum !== undefined && value > field.maximum) ||
      (field.step !== undefined &&
        Math.abs(
          (value - (field.minimum ?? 0)) / field.step -
            Math.round((value - (field.minimum ?? 0)) / field.step)
        ) > 1e-9)
    ) {
      issues.push({
        severity: 'error',
        code: 'invalid_number',
        path,
        message: `${field.label} is outside its numeric constraints.`,
        params: { label: field.label }
      });
    }
    return;
  }

  if (field.kind === 'boolean') {
    if (typeof value !== 'boolean') {
      issues.push({
        severity: 'error',
        code: 'invalid_boolean',
        path,
        message: `${field.label} must be true or false.`,
        params: { label: field.label }
      });
    }
    return;
  }

  if (field.kind === 'enum') {
    if (
      typeof value !== 'string' ||
      !field.options.some((option) => option.value === value)
    ) {
      issues.push({
        severity: 'error',
        code: 'invalid_enum_value',
        path,
        message: `${field.label} must use one of its declared options.`,
        params: { label: field.label }
      });
    }
    return;
  }

  if (!Array.isArray(value)) {
    issues.push({
      severity: 'error',
      code: 'invalid_collection',
      path,
      message: `${field.label} must be a collection.`,
      params: { label: field.label }
    });
    return;
  }
  if (field.minItems !== undefined && value.length < field.minItems) {
    issues.push({
      severity: 'error',
      code: 'collection_too_small',
      path,
      message: `${field.label} needs at least ${field.minItems} items.`,
      params: { label: field.label, minimum: field.minItems }
    });
  }
  if (field.maxItems !== undefined && value.length > field.maxItems) {
    issues.push({
      severity: 'error',
      code: 'collection_too_large',
      path,
      message: `${field.label} allows at most ${field.maxItems} items.`,
      params: { label: field.label, maximum: field.maxItems }
    });
  }
  const ids = new Set<string>();
  const sourceItems = new Map(
    Array.isArray(sourceValue)
      ? sourceValue.flatMap((entry) => {
          const item = objectValue(entry);
          return typeof item?.id === 'string' ? [[item.id, item] as const] : [];
        })
      : []
  );
  value.forEach((entry, index) => {
    const item = objectValue(entry);
    const itemPath = `${path}[${index}]`;
    if (!item || typeof item.id !== 'string' || !itemIdPattern.test(item.id)) {
      issues.push({
        severity: 'error',
        code: 'invalid_collection_item_id',
        path: `${itemPath}.id`,
        message: `${field.itemLabel} needs a stable ID.`,
        params: { label: field.itemLabel }
      });
      return;
    }
    if (ids.has(item.id)) {
      issues.push({
        severity: 'error',
        code: 'duplicate_collection_item_id',
        path: `${itemPath}.id`,
        message: `Collection item ID "${item.id}" is duplicated.`
      });
    }
    ids.add(item.id);
    validateKnownValuePaths(
      item,
      ['id', ...field.fields.map((itemField) => itemField.path)],
      itemPath,
      issues
    );
    const sourceItem = sourceItems.get(item.id);
    for (const itemField of field.fields) {
      validateFieldValue(
        itemField,
        valueAtPath(item, itemField.path),
        `${path}[${item.id}].${itemField.path}`,
        issues,
        sourceItem ? valueAtPath(sourceItem, itemField.path) : undefined
      );
    }
  });
}

function validateCapabilities(field: EditableFieldDefinition, label: string) {
  if (!field.capabilities) {
    throw new Error(`${label} must explicitly declare editing capabilities.`);
  }
  for (const capability of ['value', 'visibility', 'order', 'count'] as const) {
    if (typeof field.capabilities[capability] !== 'boolean') {
      throw new Error(
        `${label} must explicitly declare the ${capability} capability.`
      );
    }
  }
  if (
    field.kind !== 'collection' &&
    (field.capabilities.order || field.capabilities.count)
  ) {
    throw new Error(
      `${label} can expose order or count only for a collection.`
    );
  }
}

function validateFieldDefinition(
  field: EditableFieldDefinition,
  owner: string,
  paths: Set<string>
) {
  const path = typeof field?.path === 'string' ? field.path : '';
  const label = `Editable field "${owner}.${path}"`;
  if (!fieldKinds.has(field?.kind)) {
    throw new Error(`${label} has an invalid field kind.`);
  }
  const localization =
    field.kind === 'reference' && field.localization === undefined
      ? 'shared'
      : field.localization;
  if (!localizationModes.has(localization)) {
    throw new Error(`${label} has an invalid localization mode.`);
  }
  if (
    !field.permissions ||
    !readRoles.has(field.permissions.read) ||
    !writeRoles.has(field.permissions.write) ||
    (field.permissions.read === 'admin' && field.permissions.write === 'editor')
  ) {
    throw new Error(`${label} has invalid read/write permissions.`);
  }
  if (
    (field.required !== undefined && typeof field.required !== 'boolean') ||
    (field.description !== undefined &&
      typeof field.description !== 'string') ||
    (field.translationGuidance !== undefined &&
      typeof field.translationGuidance !== 'string') ||
    (field.agentGuidance !== undefined &&
      typeof field.agentGuidance !== 'string')
  ) {
    throw new Error(`${label} has invalid descriptive metadata.`);
  }
  if (!fieldPathPattern.test(path)) {
    throw new Error(`${label} must use a stable lowercase dot-separated path.`);
  }
  if (paths.has(path)) {
    throw new Error(`${label} is declared more than once.`);
  }
  const overlappingPath = [...paths].find(
    (path) =>
      path.startsWith(`${field.path}.`) || field.path.startsWith(`${path}.`)
  );
  if (overlappingPath) {
    throw new Error(
      `${label} overlaps "${overlappingPath}" and would make persisted paths ambiguous.`
    );
  }
  paths.add(path);
  if (typeof field.label !== 'string' || !field.label.trim()) {
    throw new Error(`${label} needs a label.`);
  }
  if (
    !isValidEditorTextTranslations(field.labels) ||
    !isValidEditorTextTranslations(field.descriptions) ||
    (field.kind === 'collection' &&
      !isValidEditorTextTranslations(field.itemLabels))
  ) {
    throw new Error(`${label} has invalid translated labels.`);
  }
  validateCapabilities(field, label);
  if (
    field.localization === 'code-owned' &&
    (field.capabilities.value ||
      field.capabilities.visibility ||
      field.capabilities.order ||
      field.capabilities.count ||
      field.permissions.write !== 'code')
  ) {
    throw new Error(
      `${label} is code-owned and cannot expose write capabilities.`
    );
  }
  if (
    field.permissions.write === 'code' &&
    (field.capabilities.value ||
      field.capabilities.visibility ||
      field.capabilities.order ||
      field.capabilities.count)
  ) {
    throw new Error(
      `${label} cannot expose editing while its write role is code.`
    );
  }
  if (field.kind === 'text' || field.kind === 'rich-text') {
    if (
      field.maxLength !== undefined &&
      (!Number.isInteger(field.maxLength) || field.maxLength < 1)
    ) {
      throw new Error(`${label} has an invalid maxLength.`);
    }
  }
  if (field.kind === 'text') {
    if (
      field.minLength !== undefined &&
      (!Number.isInteger(field.minLength) ||
        field.minLength < 0 ||
        (field.maxLength !== undefined && field.minLength > field.maxLength))
    ) {
      throw new Error(`${label} has invalid text-length bounds.`);
    }
    if (field.multiline !== undefined && typeof field.multiline !== 'boolean') {
      throw new Error(`${label} has invalid multiline metadata.`);
    }
  }
  if (field.kind === 'rich-text' && field.allowedBlocks) {
    if (
      !Array.isArray(field.allowedBlocks) ||
      field.allowedBlocks.some(
        (block) => typeof block !== 'string' || !block.trim()
      ) ||
      new Set(field.allowedBlocks).size !== field.allowedBlocks.length
    ) {
      throw new Error(`${label} has invalid allowed blocks.`);
    }
  }
  if (field.kind === 'link') {
    const allowed = field.allowedSchemes;
    const validSchemes = new Set([
      'internal',
      'http',
      'https',
      'mailto',
      'tel'
    ]);
    if (
      (field.requireLabel !== undefined &&
        typeof field.requireLabel !== 'boolean') ||
      (allowed !== undefined &&
        (!Array.isArray(allowed) ||
          allowed.some((scheme) => !validSchemes.has(scheme)) ||
          new Set(allowed).size !== allowed.length))
    ) {
      throw new Error(`${label} has invalid link constraints.`);
    }
  }
  if (field.kind === 'media') {
    const accepted = field.acceptedKinds;
    const validKinds = new Set(['image', 'video', 'audio', 'document']);
    if (
      (field.requireAlt !== undefined &&
        typeof field.requireAlt !== 'boolean') ||
      (accepted !== undefined &&
        (!Array.isArray(accepted) ||
          accepted.some((kind) => !validKinds.has(kind)) ||
          new Set(accepted).size !== accepted.length))
    ) {
      throw new Error(`${label} has invalid media constraints.`);
    }
  }
  if (field.kind === 'number') {
    if (
      (field.minimum !== undefined && !Number.isFinite(field.minimum)) ||
      (field.maximum !== undefined && !Number.isFinite(field.maximum)) ||
      (field.integer !== undefined && typeof field.integer !== 'boolean') ||
      (field.minimum !== undefined &&
        field.maximum !== undefined &&
        field.minimum > field.maximum)
    ) {
      throw new Error(`${label} has invalid numeric bounds.`);
    }
    if (
      field.step !== undefined &&
      (!Number.isFinite(field.step) || field.step <= 0)
    ) {
      throw new Error(`${label} has an invalid numeric step.`);
    }
  }
  if (field.kind === 'enum') {
    if (
      !Array.isArray(field.options) ||
      !field.options.length ||
      field.options.some(
        (option) =>
          !option ||
          typeof option.value !== 'string' ||
          typeof option.label !== 'string' ||
          !option.value.trim() ||
          !option.label.trim() ||
          !isValidEditorTextTranslations(option.labels)
      ) ||
      new Set(field.options.map((option) => option.value)).size !==
        field.options.length
    ) {
      throw new Error(`${label} must declare unique, non-empty enum options.`);
    }
  }
  if (field.kind === 'reference') {
    if (!Array.isArray(field.targets) || !field.targets.length) {
      throw new Error(`${label} must declare at least one reference target.`);
    }
    const seen = new Set<string>();
    for (const target of field.targets) {
      if (!target || typeof target !== 'object') {
        throw new Error(`${label} has an invalid reference target.`);
      }
      let key: string;
      if (target.type === 'page') {
        key = 'page';
      } else if (target.type === 'record') {
        if (
          typeof target.collection !== 'string' ||
          !collectionIdPattern.test(target.collection)
        ) {
          throw new Error(
            `${label} has an invalid reference target collection.`
          );
        }
        key = `record:${target.collection}`;
      } else {
        throw new Error(`${label} has an invalid reference target type.`);
      }
      if (seen.has(key)) {
        throw new Error(`${label} declares a duplicate reference target.`);
      }
      seen.add(key);
    }
  }
  if (field.kind === 'collection') {
    if (
      typeof field.itemLabel !== 'string' ||
      !field.itemLabel.trim() ||
      !Array.isArray(field.fields) ||
      !field.fields.length ||
      (field.minItems !== undefined &&
        (!Number.isInteger(field.minItems) || field.minItems < 0)) ||
      (field.maxItems !== undefined &&
        (!Number.isInteger(field.maxItems) || field.maxItems < 1)) ||
      (field.minItems !== undefined &&
        field.maxItems !== undefined &&
        field.minItems > field.maxItems)
    ) {
      throw new Error(`${label} has invalid collection constraints.`);
    }
    const itemPaths = new Set<string>();
    for (const itemField of field.fields) {
      if (itemField.path === 'id' || itemField.path.startsWith('id.')) {
        throw new Error(
          `${label} reserves "id" for stable collection identity.`
        );
      }
      validateFieldDefinition(itemField, `${owner}.${field.path}.*`, itemPaths);
    }
  }
}

export function validateEditableSurfaceDefinition(
  surface: EditableSurfaceDefinition
): void {
  if (
    !surface ||
    typeof surface.id !== 'string' ||
    !identifierPattern.test(surface.id)
  ) {
    throw new Error(
      `Editable surface ID "${surface.id}" must use a stable lowercase identifier.`
    );
  }
  if (
    typeof surface.moduleId !== 'string' ||
    !identifierPattern.test(surface.moduleId)
  ) {
    throw new Error(
      `Editable surface "${surface.id}" has an invalid module ID.`
    );
  }
  if (!Number.isInteger(surface.schemaVersion) || surface.schemaVersion < 1) {
    throw new Error(
      `Editable surface "${surface.id}" needs a positive schema version.`
    );
  }
  if (
    typeof surface.label !== 'string' ||
    typeof surface.description !== 'string' ||
    !surface.label.trim() ||
    !surface.description.trim() ||
    (surface.translationGuidance !== undefined &&
      typeof surface.translationGuidance !== 'string') ||
    (surface.agentGuidance !== undefined &&
      typeof surface.agentGuidance !== 'string')
  ) {
    throw new Error(
      `Editable surface "${surface.id}" needs a label and description.`
    );
  }
  if (
    !isValidEditorTextTranslations(surface.labels) ||
    !isValidEditorTextTranslations(surface.descriptions)
  ) {
    throw new Error(
      `Editable surface "${surface.id}" has invalid translated labels.`
    );
  }
  if (
    !surface.appliesTo ||
    typeof surface.appliesTo.contentTypeId !== 'string' ||
    !identifierPattern.test(surface.appliesTo.contentTypeId) ||
    (surface.appliesTo.pageKinds !== undefined &&
      !Array.isArray(surface.appliesTo.pageKinds)) ||
    surface.appliesTo.pageKinds?.some(
      (kind) => !identifierPattern.test(kind)
    ) ||
    new Set(surface.appliesTo.pageKinds ?? []).size !==
      (surface.appliesTo.pageKinds ?? []).length
  ) {
    throw new Error(
      `Editable surface "${surface.id}" has invalid applicability.`
    );
  }
  if (!Array.isArray(surface.fields) || !surface.fields.length) {
    throw new Error(
      `Editable surface "${surface.id}" needs at least one field.`
    );
  }
  const paths = new Set<string>();
  for (const field of surface.fields) {
    validateFieldDefinition(field, surface.id, paths);
  }
}

export function editableSurfaceApplies(
  surface: EditableSurfaceDefinition,
  contentTypeId: string,
  pageKind?: string
) {
  return (
    surface.appliesTo.contentTypeId === contentTypeId &&
    (!surface.appliesTo.pageKinds?.length ||
      (pageKind !== undefined &&
        surface.appliesTo.pageKinds.includes(pageKind)))
  );
}

function collectionIds(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const ids = value.map((entry) => objectValue(entry)?.id);
  return ids.every((id): id is string => typeof id === 'string')
    ? ids
    : undefined;
}

function enforceMutationCapabilities(
  surface: EditableSurfaceDefinition,
  values: Record<string, unknown>,
  visibility: Record<string, unknown>,
  current: StructuredSurfaceContent | undefined,
  actorRole: EditableWriteRole | undefined,
  issues: StructuredContentValidationIssue[]
) {
  if (!actorRole) return;
  const currentValues = (current?.values ?? {}) as Record<string, unknown>;
  const currentVisibility = current?.visibility ?? {};
  const capabilityAllowed = (allowed: boolean) =>
    allowed || actorRole === 'code';
  const canWrite = (field: EditableFieldDefinition) =>
    field.permissions.write === 'editor' ||
    (field.permissions.write === 'admin' && actorRole === 'admin') ||
    actorRole === 'code';

  for (const field of surface.fields) {
    const path = `${surface.id}.${field.path}`;
    const next = valueAtPath(values, field.path);
    const previous = valueAtPath(currentValues, field.path);
    const roleAllowed = canWrite(field);
    if (
      JSON.stringify(next) !== JSON.stringify(previous) &&
      (!capabilityAllowed(field.capabilities.value) || !roleAllowed)
    ) {
      issues.push({
        severity: 'error',
        code: 'field_not_editable',
        path,
        message: `${field.label} cannot be changed by this actor.`,
        params: { label: field.label }
      });
    }
    const nextVisible = visibility[field.path];
    const previousVisible = currentVisibility[field.path];
    if (
      nextVisible !== previousVisible &&
      (!capabilityAllowed(field.capabilities.visibility) || !roleAllowed)
    ) {
      issues.push({
        severity: 'error',
        code: 'visibility_not_editable',
        path: `${path}.$visible`,
        message: `${field.label} visibility cannot be changed by this actor.`,
        params: { label: field.label }
      });
    }
    if (field.kind === 'collection') {
      const nextIds = collectionIds(next);
      const previousIds = collectionIds(previous);
      if (nextIds && previousIds) {
        if (
          nextIds.length !== previousIds.length &&
          (!capabilityAllowed(field.capabilities.count) || !roleAllowed)
        ) {
          issues.push({
            severity: 'error',
            code: 'collection_count_not_editable',
            path,
            message: `${field.label} item count cannot be changed by this actor.`,
            params: { label: field.label }
          });
        }
        if (
          nextIds.length === previousIds.length &&
          nextIds.some((id, index) => id !== previousIds[index]) &&
          new Set(nextIds).size === new Set(previousIds).size &&
          nextIds.every((id) => previousIds.includes(id)) &&
          (!capabilityAllowed(field.capabilities.order) || !roleAllowed)
        ) {
          issues.push({
            severity: 'error',
            code: 'collection_order_not_editable',
            path,
            message: `${field.label} order cannot be changed by this actor.`,
            params: { label: field.label }
          });
        }
      }
      if (!Array.isArray(next)) {
        continue;
      }
      const previousItems = new Map(
        (Array.isArray(previous) ? previous : []).flatMap((entry) => {
          const item = objectValue(entry);
          return typeof item?.id === 'string' ? [[item.id, item] as const] : [];
        })
      );
      for (const entry of next) {
        const item = objectValue(entry);
        if (!item || typeof item.id !== 'string') continue;
        const previousItem = previousItems.get(item.id) ?? {};
        for (const itemField of field.fields) {
          const itemPath = `${path}[${item.id}].${itemField.path}`;
          const itemNext = valueAtPath(item, itemField.path);
          const itemPrevious = valueAtPath(previousItem, itemField.path);
          const itemRoleAllowed = canWrite(itemField);
          if (
            JSON.stringify(itemNext) !== JSON.stringify(itemPrevious) &&
            (!capabilityAllowed(field.capabilities.value) ||
              !capabilityAllowed(itemField.capabilities.value) ||
              !roleAllowed ||
              !itemRoleAllowed)
          ) {
            issues.push({
              severity: 'error',
              code: 'field_not_editable',
              path: itemPath,
              message: `${itemField.label} cannot be changed by this actor.`,
              params: { label: itemField.label }
            });
          }
          const visibilityKey = `${field.path}[${item.id}].${itemField.path}`;
          if (
            visibility[visibilityKey] !== currentVisibility[visibilityKey] &&
            (!capabilityAllowed(itemField.capabilities.visibility) ||
              !itemRoleAllowed)
          ) {
            issues.push({
              severity: 'error',
              code: 'visibility_not_editable',
              path: `${itemPath}.$visible`,
              message: `${itemField.label} visibility cannot be changed by this actor.`,
              params: { label: itemField.label }
            });
          }
        }
      }
    }
  }
}

function visibilityFields(
  surface: EditableSurfaceDefinition,
  values: Record<string, unknown>
) {
  const paths = new Set<string>();
  for (const field of surface.fields) {
    if (field.capabilities.visibility) paths.add(field.path);
    if (field.kind !== 'collection') continue;
    const collection = valueAtPath(values, field.path);
    if (!Array.isArray(collection)) continue;
    for (const entry of collection) {
      const item = objectValue(entry);
      if (!item || typeof item.id !== 'string') continue;
      for (const itemField of field.fields) {
        if (itemField.capabilities.visibility) {
          paths.add(`${field.path}[${item.id}].${itemField.path}`);
        }
      }
    }
  }
  return paths;
}

function enforceTranslationStructure(
  surface: EditableSurfaceDefinition,
  content: StructuredSurfaceContent,
  source: StructuredSurfaceContent | undefined,
  issues: StructuredContentValidationIssue[]
) {
  if (!source) return;

  const enforceField = (
    field: EditableFieldDefinition,
    value: unknown,
    sourceValue: unknown,
    path: string
  ) => {
    if (
      field.localization === 'shared' &&
      value !== undefined &&
      JSON.stringify(value) !== JSON.stringify(sourceValue)
    ) {
      issues.push({
        severity: 'error',
        code: 'shared_field_diverged',
        path,
        message: `${field.label} is shared with the source locale.`,
        params: { label: field.label }
      });
    }
    if (field.localization === 'code-owned' && value !== undefined) {
      issues.push({
        severity: 'error',
        code: 'code_owned_value_persisted',
        path,
        message: `${field.label} is supplied by code and cannot be stored.`,
        params: { label: field.label }
      });
      return;
    }
    if (field.kind !== 'collection') return;

    const sourceItems = new Map(
      Array.isArray(sourceValue)
        ? sourceValue.flatMap((entry) => {
            const item = objectValue(entry);
            return typeof item?.id === 'string'
              ? [[item.id, item] as const]
              : [];
          })
        : []
    );
    if (!Array.isArray(value)) return;
    for (const entry of value) {
      const item = objectValue(entry);
      if (!item || typeof item.id !== 'string') continue;
      const sourceItem = sourceItems.get(item.id);
      for (const itemField of field.fields) {
        enforceField(
          itemField,
          valueAtPath(item, itemField.path),
          sourceItem ? valueAtPath(sourceItem, itemField.path) : undefined,
          `${path}[${item.id}].${itemField.path}`
        );
      }
    }
  };

  for (const field of surface.fields) {
    const path = `${surface.id}.${field.path}`;
    const value = valueAtPath(
      content.values as Record<string, unknown>,
      field.path
    );
    const sourceValue = valueAtPath(
      source.values as Record<string, unknown>,
      field.path
    );
    enforceField(field, value, sourceValue, path);
    if (field.kind === 'collection') {
      const ids = collectionIds(value);
      const sourceIds = collectionIds(sourceValue);
      if (
        ids &&
        sourceIds &&
        (ids.length !== sourceIds.length ||
          ids.some((id, index) => id !== sourceIds[index]))
      ) {
        issues.push({
          severity: 'error',
          code: 'translation_collection_misaligned',
          path,
          message: `${field.label} must preserve the source item IDs and order.`,
          params: { label: field.label }
        });
      }
    }
  }
}

export function validateStructuredContent(
  payload: unknown,
  surfaces: readonly EditableSurfaceDefinition[],
  options: StructuredContentValidationOptions
): {
  readonly valid: boolean;
  readonly issues: readonly StructuredContentValidationIssue[];
} {
  const issues: StructuredContentValidationIssue[] = [];
  const root = objectValue(payload);
  const contentSurfaces = objectValue(root?.surfaces);
  if (
    !root ||
    root.formatVersion !== 1 ||
    !contentSurfaces ||
    Object.keys(root).some(
      (key) => key !== 'formatVersion' && key !== 'surfaces'
    )
  ) {
    return {
      valid: false,
      issues: [
        {
          severity: 'error',
          code: 'invalid_structured_content',
          path: 'structuredContent',
          message:
            'Structured content must use formatVersion 1 and a surfaces object.'
        }
      ]
    };
  }

  const definitions = new Map(surfaces.map((surface) => [surface.id, surface]));
  for (const [surfaceId, rawContent] of Object.entries(contentSurfaces)) {
    const definition = definitions.get(surfaceId);
    const path = `structuredContent.surfaces.${surfaceId}`;
    if (!definition) {
      issues.push({
        severity: 'error',
        code: 'unknown_surface',
        path,
        message: `Editable surface "${surfaceId}" is not registered.`,
        params: { label: surfaceId }
      });
      continue;
    }
    if (
      !editableSurfaceApplies(
        definition,
        options.contentTypeId,
        options.pageKind
      )
    ) {
      issues.push({
        severity: 'error',
        code: 'surface_not_applicable',
        path,
        message: `${definition.label} is not declared for this content record.`,
        params: { label: definition.label }
      });
      continue;
    }
    const content = objectValue(rawContent);
    const values = objectValue(content?.values);
    const visibility =
      content?.visibility === undefined ? {} : objectValue(content.visibility);
    if (
      !content ||
      content.schemaVersion !== definition.schemaVersion ||
      !values ||
      !visibility ||
      Object.keys(content).some(
        (key) =>
          key !== 'schemaVersion' && key !== 'values' && key !== 'visibility'
      )
    ) {
      issues.push({
        severity: 'error',
        code: 'invalid_surface_payload',
        path,
        message: `${definition.label} must use schema version ${definition.schemaVersion}.`,
        params: { label: definition.label }
      });
      continue;
    }
    const allowedVisibility = visibilityFields(definition, values);
    for (const key of Object.keys(visibility)) {
      if (!allowedVisibility.has(key) || typeof visibility[key] !== 'boolean') {
        issues.push({
          severity: 'error',
          code: 'invalid_surface_visibility',
          path: `${path}.visibility.${key}`,
          message:
            'Visibility may be stored only for a declared visibility-enabled field.'
        });
      }
    }
    for (const field of definition.fields) {
      const fieldPath = `${path}.values.${field.path}`;
      const value = valueAtPath(values, field.path);
      const sourceValue = options.source?.surfaces[surfaceId]
        ? valueAtPath(
            options.source.surfaces[surfaceId].values as Record<
              string,
              unknown
            >,
            field.path
          )
        : undefined;
      validateFieldValue(field, value, fieldPath, issues, sourceValue);
    }
    validateKnownValuePaths(
      values,
      definition.fields.map((field) => field.path),
      `${path}.values`,
      issues
    );
    enforceMutationCapabilities(
      definition,
      values,
      visibility,
      options.current?.surfaces[surfaceId],
      options.actorRole,
      issues
    );
    enforceTranslationStructure(
      definition,
      content as unknown as StructuredSurfaceContent,
      options.source?.surfaces[surfaceId],
      issues
    );
  }

  for (const definition of surfaces) {
    if (
      !editableSurfaceApplies(
        definition,
        options.contentTypeId,
        options.pageKind
      ) ||
      own(contentSurfaces, definition.id)
    ) {
      continue;
    }
    enforceMutationCapabilities(
      definition,
      {},
      {},
      options.current?.surfaces[definition.id],
      options.actorRole,
      issues
    );
    const required = definition.fields.some(
      (field) => field.required && field.localization !== 'code-owned'
    );
    if (required && options.mode === 'publish') {
      issues.push({
        severity: 'error',
        code: 'required_surface_missing',
        path: `structuredContent.surfaces.${definition.id}`,
        message: `${definition.label} is required before publication.`,
        params: { label: definition.label }
      });
    }
  }

  return {
    valid: !issues.some((issue) => issue.severity === 'error'),
    issues: Object.freeze(issues)
  };
}

export function structuredSurface(
  payload: StructuredContentPayload | undefined,
  surfaceId: string
): StructuredSurfaceContent | undefined {
  return payload?.surfaces[surfaceId];
}

export function structuredValue(
  payload: StructuredContentPayload | undefined,
  surfaceId: string,
  path: string
): unknown {
  const surface = structuredSurface(payload, surfaceId);
  return surface
    ? valueAtPath(surface.values as Record<string, unknown>, path)
    : undefined;
}

/**
 * The structured reference values of a payload, including values inside
 * repeated collection items, in declaration order and with their field paths.
 */
export function structuredReferenceValues(
  payload: StructuredContentPayload | undefined,
  surfaces: readonly EditableSurfaceDefinition[]
): readonly StructuredReferenceValueAtPath[] {
  const references: StructuredReferenceValueAtPath[] = [];
  const root = objectValue(payload);
  const contentSurfaces = objectValue(root?.surfaces);
  if (!root || !contentSurfaces) return Object.freeze(references);
  const visit = (
    fields: readonly EditableFieldDefinition[],
    container: Record<string, unknown>,
    base: string
  ) => {
    for (const field of fields) {
      const value = valueAtPath(container, field.path);
      const path = `${base}.${field.path}`;
      if (field.kind === 'reference') {
        const normalized = normalizeReferenceValue(value);
        if (normalized && isStructuredReferenceValue(normalized)) {
          references.push({ path, value: normalized });
        }
      } else if (field.kind === 'collection' && Array.isArray(value)) {
        for (const entry of value) {
          const item = objectValue(entry);
          if (item && typeof item.id === 'string') {
            visit(field.fields, item, `${path}[${item.id}]`);
          }
        }
      }
    }
  };
  for (const surface of surfaces) {
    const content = objectValue(contentSurfaces[surface.id]);
    if (!content) continue;
    const values = objectValue(content.values);
    if (!values) continue;
    visit(surface.fields, values, surface.id);
  }
  return Object.freeze(references);
}

function canReadField(field: EditableFieldDefinition, role: EditableReadRole) {
  const ranks: Record<EditableReadRole, number> = {
    public: 0,
    editor: 1,
    admin: 2
  };
  return ranks[role] >= ranks[field.permissions.read];
}

function cloneJsonValue(value: unknown) {
  return JSON.parse(JSON.stringify(value)) as unknown;
}

/**
 * Projects registered structured content to the fields visible to a role.
 * Unknown surfaces and fields are omitted so public serialization never
 * relies on a preceding validation pass for confidentiality.
 */
export function projectStructuredContent(
  payload: StructuredContentPayload | undefined,
  surfaces: readonly EditableSurfaceDefinition[],
  role: EditableReadRole
): StructuredContentPayload | undefined {
  if (!payload) return undefined;
  const projected: Record<string, StructuredSurfaceContent> = {};
  for (const surface of surfaces) {
    const content = payload.surfaces[surface.id];
    if (!content) continue;
    const values: Record<string, unknown> = {};
    const visibility: Record<string, boolean> = {};
    for (const field of surface.fields) {
      if (!canReadField(field, role)) continue;
      const raw = valueAtPath(
        content.values as Record<string, unknown>,
        field.path
      );
      if (raw !== undefined) {
        if (field.kind === 'collection' && Array.isArray(raw)) {
          const items = raw.flatMap((entry) => {
            const sourceItem = objectValue(entry);
            if (!sourceItem || typeof sourceItem.id !== 'string') {
              return [];
            }
            const item: Record<string, unknown> = {
              id: sourceItem.id
            };
            for (const itemField of field.fields) {
              if (!canReadField(itemField, role)) continue;
              const itemValue = valueAtPath(sourceItem, itemField.path);
              if (itemValue !== undefined) {
                setAtPath(item, itemField.path, cloneJsonValue(itemValue));
              }
              const visibilityKey = `${field.path}[${sourceItem.id}].${itemField.path}`;
              const visible = content.visibility?.[visibilityKey];
              if (typeof visible === 'boolean') {
                visibility[visibilityKey] = visible;
              }
            }
            return [item];
          });
          setAtPath(values, field.path, items);
        } else {
          setAtPath(values, field.path, cloneJsonValue(raw));
        }
      }
      const visible = content.visibility?.[field.path];
      if (typeof visible === 'boolean') {
        visibility[field.path] = visible;
      }
    }
    projected[surface.id] = {
      schemaVersion: content.schemaVersion,
      values,
      ...(Object.keys(visibility).length ? { visibility } : {})
    };
  }
  return {
    formatVersion: 1,
    surfaces: projected
  };
}

export function cloneStructuredContentForTranslation(
  payload: StructuredContentPayload | undefined,
  surfaces: readonly EditableSurfaceDefinition[]
): StructuredContentPayload | undefined {
  if (!payload) return undefined;
  const definitions = new Map(surfaces.map((surface) => [surface.id, surface]));
  const cloned: Record<string, StructuredSurfaceContent> = {};
  for (const [surfaceId, content] of Object.entries(payload.surfaces)) {
    const definition = definitions.get(surfaceId);
    if (!definition) continue;
    const values = JSON.parse(JSON.stringify(content.values)) as Record<
      string,
      unknown
    >;
    for (const field of definition.fields) {
      if (field.localization === 'code-owned') {
        deleteAtPath(values, field.path);
        continue;
      }
      if (field.kind !== 'collection') continue;
      const collection = valueAtPath(values, field.path);
      if (!Array.isArray(collection)) continue;
      for (const entry of collection) {
        const item = objectValue(entry);
        if (!item) continue;
        for (const itemField of field.fields) {
          if (itemField.localization === 'code-owned') {
            deleteAtPath(item, itemField.path);
          }
        }
      }
    }
    cloned[surfaceId] = {
      schemaVersion: content.schemaVersion,
      values,
      ...(content.visibility
        ? {
            visibility: JSON.parse(JSON.stringify(content.visibility))
          }
        : {})
    };
  }
  return {
    formatVersion: 1,
    surfaces: cloned
  };
}
