import type { EditableCollectionFieldDefinition } from '@carlinacms/core/editable-surfaces';

const TITLE_LENGTH = 48;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/**
 * Names a list item by its first text field that has a value, shortened to
 * fit a heading, so a panel can say "Feature 2: Fast setup" rather than a
 * bare number. An item with no text yet has no title.
 */
export function collectionItemTitle(
  collection: Pick<EditableCollectionFieldDefinition, 'fields'>,
  item: Readonly<Record<string, unknown>>
): string {
  for (const field of collection.fields) {
    if (field.kind !== 'text') continue;
    const value = valueAt(item, field.path);
    if (typeof value !== 'string') continue;
    const text = value.replace(/\s+/gu, ' ').trim();
    if (!text) continue;
    // Count and cut whole characters, so an emoji or an accented letter
    // built from several code units is never split.
    const characters = Array.from(
      graphemes.segment(text),
      (part) => part.segment
    );
    return characters.length > TITLE_LENGTH
      ? `${characters
          .slice(0, TITLE_LENGTH - 1)
          .join('')
          .trimEnd()}…`
      : text;
  }
  return '';
}

// Item fields may name a nested value, such as `heading.title`.
function valueAt(item: Readonly<Record<string, unknown>>, path: string) {
  let current: unknown = item;
  for (const segment of path.split('.')) {
    if (!current || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}
