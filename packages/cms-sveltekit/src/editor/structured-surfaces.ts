import type {
  EditableCollectionFieldDefinition,
  EditableCollectionItemFieldDefinition,
  EditableFieldDefinition,
  EditableSurfaceDefinition,
  StructuredCollectionItem,
  StructuredContentPayload,
  StructuredContentValidationIssue,
  StructuredSurfaceContent
} from '@carlinacms/core/editable-surfaces';
import type { SiteLocale } from '@carlinacms/core/content-types';
import { createEditorId } from './id';

export type StructuredEditorRole = 'editor' | 'admin';

export interface StructuredEditorContext {
  value: StructuredContentPayload;
  role: StructuredEditorRole;
  locale: string;
  sourceLocale: string;
  locales: SiteLocale[];
  /**
   * Issues from the last refused save. Mark each field's wrapper with
   * `data-editor-field` set to `structuredFieldAnchor(...)` from
   * `@carlinacms/sveltekit/editor/editor-issues` to show them in place and
   * let the issue summary move focus to it.
   */
  issues?: readonly StructuredContentValidationIssue[];
  onchange: (value: StructuredContentPayload) => void;
}

const objectValue = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

/**
 * A plain copy of a draft value, reactive or not. Draft values are JSON, so
 * this serves where `$state.snapshot` would, without adding its clone
 * routine to the runtime every visitor loads.
 */
export const cloneValue = <T>(value: T): T =>
  value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);

function setAtPath(
  values: Record<string, unknown>,
  path: string,
  value: unknown
) {
  const segments = path.split('.');
  let current = values;
  for (const segment of segments.slice(0, -1)) {
    const next = objectValue(current[segment]) ?? {};
    current[segment] = next;
    current = next;
  }
  current[segments.at(-1)!] = value;
}

function valueAtPath(
  values: Record<string, unknown> | undefined,
  path: string
): unknown {
  let current: unknown = values;
  for (const segment of path.split('.')) {
    current = objectValue(current)?.[segment];
    if (current === undefined) return undefined;
  }
  return current;
}

export function cloneStructuredContent(
  payload?: StructuredContentPayload
): StructuredContentPayload {
  return payload ? cloneValue(payload) : { formatVersion: 1, surfaces: {} };
}

function ensureSurface(
  payload: StructuredContentPayload,
  surface: EditableSurfaceDefinition
) {
  const surfaces = payload.surfaces as Record<string, StructuredSurfaceContent>;
  const current = surfaces[surface.id];
  if (current) return current;
  const created: StructuredSurfaceContent = {
    schemaVersion: surface.schemaVersion,
    values: {}
  };
  surfaces[surface.id] = created;
  return created;
}

export function editableFieldWritable(
  field: EditableFieldDefinition,
  role: StructuredEditorRole
) {
  return field.capabilities.value && editableFieldRoleWritable(field, role);
}

export function editableFieldRoleWritable(
  field: EditableFieldDefinition,
  role: StructuredEditorRole
) {
  return (
    field.permissions.write === 'editor' ||
    (field.permissions.write === 'admin' && role === 'admin')
  );
}

export function structuredEditorValue(
  payload: StructuredContentPayload | undefined,
  surfaceId: string,
  fieldPath: string,
  item?: {
    collectionPath: string;
    itemId: string;
  }
) {
  const values = payload?.surfaces[surfaceId]?.values as
    Record<string, unknown> | undefined;
  if (!item) return valueAtPath(values, fieldPath);
  const collection = valueAtPath(values, item.collectionPath);
  if (!Array.isArray(collection)) return undefined;
  const entry = collection
    .map(objectValue)
    .find((candidate) => candidate?.id === item.itemId);
  return valueAtPath(entry, fieldPath);
}

export function updateStructuredEditorValue(
  payload: StructuredContentPayload | undefined,
  surface: EditableSurfaceDefinition,
  field: Exclude<EditableFieldDefinition, EditableCollectionFieldDefinition>,
  value: unknown,
  item?: {
    collection: EditableCollectionFieldDefinition;
    itemId: string;
  }
) {
  const next = cloneStructuredContent(payload);
  const content = ensureSurface(next, surface);
  const values = content.values as Record<string, unknown>;
  if (!item) {
    setAtPath(values, field.path, value);
    return next;
  }
  const collection = valueAtPath(values, item.collection.path);
  if (!Array.isArray(collection)) return next;
  const entry = collection
    .map(objectValue)
    .find((candidate) => candidate?.id === item.itemId);
  if (entry) setAtPath(entry, field.path, value);
  return next;
}

export function updateStructuredVisibility(
  payload: StructuredContentPayload | undefined,
  surface: EditableSurfaceDefinition,
  visibilityPath: string,
  visible: boolean
) {
  const next = cloneStructuredContent(payload);
  const content = ensureSurface(next, surface);
  const visibility = {
    ...(content.visibility ?? {}),
    [visibilityPath]: visible
  };
  (next.surfaces as Record<string, StructuredSurfaceContent>)[surface.id] = {
    ...content,
    visibility
  };
  return next;
}

export function structuredCollectionItems(
  payload: StructuredContentPayload | undefined,
  surfaceId: string,
  fieldPath: string
): StructuredCollectionItem[] {
  const value = structuredEditorValue(payload, surfaceId, fieldPath);
  return Array.isArray(value)
    ? value.filter((item): item is StructuredCollectionItem =>
        Boolean(
          objectValue(item) && typeof (item as { id?: unknown }).id === 'string'
        )
      )
    : [];
}

export function defaultStructuredFieldValue(
  field: EditableCollectionItemFieldDefinition
): unknown {
  if (field.kind === 'text' || field.kind === 'rich-text') {
    return '';
  }
  if (field.kind === 'link') {
    return {
      href: '',
      ...(field.requireLabel ? { label: '' } : {})
    };
  }
  if (field.kind === 'media') {
    return {
      mediaId: '',
      ...(field.requireAlt ? { alt: '' } : {}),
      decorative: false,
      focalX: 50,
      focalY: 50
    };
  }
  if (field.kind === 'number') return field.minimum ?? 0;
  if (field.kind === 'boolean') return false;
  if (field.kind === 'reference') return null;
  return field.options[0]?.value ?? '';
}

export function addStructuredCollectionItem(
  payload: StructuredContentPayload | undefined,
  surface: EditableSurfaceDefinition,
  field: EditableCollectionFieldDefinition,
  itemId: string = createEditorId()
) {
  if (!field.capabilities.count) return cloneStructuredContent(payload);
  const next = cloneStructuredContent(payload);
  const content = ensureSurface(next, surface);
  const values = content.values as Record<string, unknown>;
  const current = valueAtPath(values, field.path);
  const items = Array.isArray(current) ? [...current] : [];
  if (field.maxItems !== undefined && items.length >= field.maxItems) {
    return next;
  }
  const item: Record<string, unknown> = { id: itemId };
  for (const itemField of field.fields) {
    setAtPath(item, itemField.path, defaultStructuredFieldValue(itemField));
  }
  items.push(item);
  setAtPath(values, field.path, items);
  return next;
}

export function removeStructuredCollectionItem(
  payload: StructuredContentPayload | undefined,
  surface: EditableSurfaceDefinition,
  field: EditableCollectionFieldDefinition,
  itemId: string
) {
  if (!field.capabilities.count) return cloneStructuredContent(payload);
  const next = cloneStructuredContent(payload);
  const content = ensureSurface(next, surface);
  const values = content.values as Record<string, unknown>;
  const current = valueAtPath(values, field.path);
  if (!Array.isArray(current)) return next;
  if (field.minItems !== undefined && current.length <= field.minItems) {
    return next;
  }
  setAtPath(
    values,
    field.path,
    current.filter((item) => objectValue(item)?.id !== itemId)
  );
  return next;
}

export function moveStructuredCollectionItem(
  payload: StructuredContentPayload | undefined,
  surface: EditableSurfaceDefinition,
  field: EditableCollectionFieldDefinition,
  itemId: string,
  direction: -1 | 1
) {
  if (!field.capabilities.order) return cloneStructuredContent(payload);
  const next = cloneStructuredContent(payload);
  const content = ensureSurface(next, surface);
  const values = content.values as Record<string, unknown>;
  const current = valueAtPath(values, field.path);
  if (!Array.isArray(current)) return next;
  const index = current.findIndex((item) => objectValue(item)?.id === itemId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= current.length) {
    return next;
  }
  const items = [...current];
  [items[index], items[target]] = [items[target], items[index]];
  setAtPath(values, field.path, items);
  return next;
}

export function structuredVisibilityPath(
  fieldPath: string,
  item?: {
    collectionPath: string;
    itemId: string;
  }
) {
  return item
    ? `${item.collectionPath}[${item.itemId}].${fieldPath}`
    : fieldPath;
}
