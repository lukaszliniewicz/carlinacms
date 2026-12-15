import type { PageContent } from '@carlinacms/core/content-types';

export interface PageChange {
  readonly key: string;
  readonly label: string;
}

type SurfaceFieldLabel = (
  surfaceId: string,
  fieldPath: string
) => string | undefined;

// Stored snapshots use undefined, null and an empty string for the same
// absent text value, so none of them counts as a change on its own.
const textValue = (value: unknown): unknown =>
  value === undefined || value === null || value === '' ? '' : value;

const textChanged = (older: unknown, newer: unknown): boolean =>
  textValue(older) !== textValue(newer);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// Visibility inside a collection item is stored as
// `slides[<item id>].caption`; the change belongs to the collection.
const collectionPathOf = (field: string): string | undefined =>
  field.match(/^([^[\]]+)\[/)?.[1];

// Deep equality that does not depend on object key order. Array order is
// significant, because a reordered collection is a real change.
function deepEqual(older: unknown, newer: unknown): boolean {
  if (older === newer) return true;
  if (Number.isNaN(older) && Number.isNaN(newer)) return true;
  if (textValue(older) === '' && textValue(newer) === '') return true;
  if (Array.isArray(older) && Array.isArray(newer)) {
    return (
      older.length === newer.length &&
      older.every((item, index) => deepEqual(item, newer[index]))
    );
  }
  if (isRecord(older) && isRecord(newer)) {
    const olderKeys = Object.keys(older).filter(
      (key) => older[key] !== undefined
    );
    const newerKeys = Object.keys(newer).filter(
      (key) => newer[key] !== undefined
    );
    return (
      olderKeys.length === newerKeys.length &&
      olderKeys.every(
        (key) =>
          Object.prototype.hasOwnProperty.call(newer, key) &&
          deepEqual(older[key], newer[key])
      )
    );
  }
  return false;
}

export function pageSnapshotChanges(
  older: PageContent | undefined,
  newer: PageContent,
  surfaceFieldLabel?: SurfaceFieldLabel
): PageChange[] {
  if (!older) return [{ key: 'first', label: 'First version' }];

  const changes: PageChange[] = [];
  const add = (key: string, label: string, changed: boolean) => {
    if (changed) changes.push({ key, label });
  };

  add('heading', 'Heading', textChanged(older.h1, newer.h1));
  add('eyebrow', 'Eyebrow', textChanged(older.eyebrow, newer.eyebrow));
  add(
    'introduction',
    'Introduction',
    textChanged(older.introduction, newer.introduction)
  );
  add('body', 'Body', textChanged(older.bodyHtml, newer.bodyHtml));

  add(
    'hero',
    'Hero image',
    textChanged(older.hero, newer.hero) ||
      textChanged(older.heroVariant, newer.heroVariant) ||
      textChanged(older.heroAlt, newer.heroAlt) ||
      older.heroDecorative !== newer.heroDecorative ||
      older.heroFocalX !== newer.heroFocalX ||
      older.heroFocalY !== newer.heroFocalY
  );

  add(
    'search',
    'Search result',
    textChanged(older.seo.title, newer.seo.title) ||
      textChanged(older.seo.description, newer.seo.description) ||
      older.seo.excludeFromSearch !== newer.seo.excludeFromSearch
  );

  add(
    'social',
    'Sharing',
    textChanged(older.seo.socialTitle, newer.seo.socialTitle) ||
      textChanged(older.seo.socialDescription, newer.seo.socialDescription) ||
      textChanged(older.seo.socialImage, newer.seo.socialImage) ||
      textChanged(older.seo.socialImageAlt, newer.seo.socialImageAlt)
  );

  const olderSurfaces = older.structuredContent?.surfaces ?? {};
  const newerSurfaces = newer.structuredContent?.surfaces ?? {};
  const surfaceIds = [
    ...Object.keys(newerSurfaces),
    ...Object.keys(olderSurfaces).filter(
      (surfaceId) => !Object.hasOwn(newerSurfaces, surfaceId)
    )
  ];
  for (const surfaceId of surfaceIds) {
    const olderSurface = olderSurfaces[surfaceId];
    const newerSurface = newerSurfaces[surfaceId];
    const fields = new Set<string>([
      ...Object.keys(olderSurface?.values ?? {}),
      ...Object.keys(newerSurface?.values ?? {}),
      ...Object.keys(olderSurface?.visibility ?? {}),
      ...Object.keys(newerSurface?.visibility ?? {})
    ]);
    const reported = new Set<string>();
    for (const field of fields) {
      const valueChanged = !deepEqual(
        olderSurface?.values[field],
        newerSurface?.values[field]
      );
      const visibilityChanged =
        olderSurface?.visibility?.[field] !== newerSurface?.visibility?.[field];
      if (!valueChanged && !visibilityChanged) continue;
      const reportedField = collectionPathOf(field) ?? field;
      const key = `surface:${surfaceId}:${reportedField}`;
      if (reported.has(key)) continue;
      reported.add(key);
      changes.push({
        key,
        label: surfaceFieldLabel?.(surfaceId, reportedField) ?? reportedField
      });
    }
  }

  return changes;
}
