import type {
  EditableCollectionFieldDefinition,
  EditableFieldDefinition,
  EditableSurfaceDefinition,
  StructuredContentPayload
} from './editable-surfaces';

/**
 * One scalar field address derived from an editable-surface declaration.
 *
 * Collection items are addressed by their persisted ID rather than array
 * position, so the path remains stable when an implementation allows
 * reordering.
 */
export interface EditableFieldInstance {
  readonly path: string;
  readonly surfaceId: string;
  readonly fieldPath: string;
  readonly field: Exclude<
    EditableFieldDefinition,
    EditableCollectionFieldDefinition
  >;
  readonly collection?: EditableCollectionFieldDefinition;
  readonly collectionPath?: string;
  readonly itemId?: string;
  readonly itemLabel?: string;
}

const objectValue = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

const pathSegments = (path: string) => path.split('.');

const valueAtPath = (
  value: Record<string, unknown> | undefined,
  path: string
): unknown => {
  let current: unknown = value;
  for (const segment of pathSegments(path)) {
    current = objectValue(current)?.[segment];
    if (current === undefined) return undefined;
  }
  return current;
};

const encodedSegments = (path: string) =>
  pathSegments(path).map(encodeURIComponent).join('/');

/**
 * Canonical, externally safe address for one structured scalar field.
 */
export function editableFieldPath(
  surfaceId: string,
  fieldPath: string,
  item?: {
    readonly collectionPath: string;
    readonly itemId: string;
  }
) {
  const root = `/structured/surfaces/${encodeURIComponent(surfaceId)}/values`;
  if (!item) return `${root}/${encodedSegments(fieldPath)}`;
  return `${root}/${encodedSegments(item.collectionPath)}/items/${encodeURIComponent(
    item.itemId
  )}/${encodedSegments(fieldPath)}`;
}

export function listEditableFieldInstances(
  surfaces: readonly EditableSurfaceDefinition[],
  payload?: StructuredContentPayload
): EditableFieldInstance[] {
  const instances: EditableFieldInstance[] = [];
  for (const surface of surfaces) {
    const values = payload?.surfaces[surface.id]?.values as
      Record<string, unknown> | undefined;
    for (const field of surface.fields) {
      if (field.kind !== 'collection') {
        instances.push({
          path: editableFieldPath(surface.id, field.path),
          surfaceId: surface.id,
          fieldPath: field.path,
          field
        });
        continue;
      }
      const collection = valueAtPath(values, field.path);
      if (!Array.isArray(collection)) continue;
      for (const rawItem of collection) {
        const item = objectValue(rawItem);
        if (!item || typeof item.id !== 'string') continue;
        for (const itemField of field.fields) {
          instances.push({
            path: editableFieldPath(surface.id, itemField.path, {
              collectionPath: field.path,
              itemId: item.id
            }),
            surfaceId: surface.id,
            fieldPath: itemField.path,
            field: itemField,
            collection: field,
            collectionPath: field.path,
            itemId: item.id,
            itemLabel: field.itemLabel
          });
        }
      }
    }
  }
  return instances;
}

export function listLocalizedEditableFieldInstances(
  surfaces: readonly EditableSurfaceDefinition[],
  payload?: StructuredContentPayload
) {
  return listEditableFieldInstances(surfaces, payload).filter(
    (instance) =>
      instance.field.localization === 'localized' &&
      instance.collection?.localization !== 'code-owned'
  );
}

export function editableFieldInstanceValue(
  payload: StructuredContentPayload | undefined,
  instance: EditableFieldInstance
): unknown {
  const values = payload?.surfaces[instance.surfaceId]?.values as
    Record<string, unknown> | undefined;
  if (!instance.collection || !instance.itemId) {
    return valueAtPath(values, instance.fieldPath);
  }
  const collection = valueAtPath(values, instance.collection.path);
  if (!Array.isArray(collection)) return undefined;
  const item = collection
    .map(objectValue)
    .find((candidate) => candidate?.id === instance.itemId);
  return valueAtPath(item, instance.fieldPath);
}

function canonicalJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalJson);
  const object = objectValue(value);
  if (!object) return value;
  return Object.fromEntries(
    Object.keys(object)
      .sort()
      .map((key) => [key, canonicalJson(object[key])])
  );
}

/**
 * Stable string form used by translation hashes and snapshots. Text remains
 * readable while structured scalar values use canonical JSON.
 */
export function editableFieldTranslationValue(value: unknown) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return JSON.stringify(canonicalJson(value));
}

/**
 * Derive localized values from the source shape, then resolve those same
 * stable field addresses against any target payload.
 */
export function structuredTranslationFieldValues(
  payload: StructuredContentPayload | undefined,
  surfaces: readonly EditableSurfaceDefinition[],
  sourceShape: StructuredContentPayload | undefined = payload
): Record<string, string> {
  return Object.fromEntries(
    listLocalizedEditableFieldInstances(surfaces, sourceShape).map(
      (instance) => [
        instance.path,
        editableFieldTranslationValue(
          editableFieldInstanceValue(payload, instance)
        )
      ]
    )
  );
}

export function structuredTranslationFieldPaths(
  surfaces: readonly EditableSurfaceDefinition[],
  sourceShape?: StructuredContentPayload
) {
  return listLocalizedEditableFieldInstances(surfaces, sourceShape).map(
    (instance) => instance.path
  );
}
