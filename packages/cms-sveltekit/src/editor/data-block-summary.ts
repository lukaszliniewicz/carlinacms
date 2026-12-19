import type { DataBlockDefinition } from '@carlinacms/core/data-blocks';

const entities: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' '
};

function plainText(html: string) {
  return html
    .replace(/<\/?(?:p|div|br|li|ul|ol|h[1-6]|blockquote)\b[^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(
      /&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi,
      (match, decimal, hex, name) =>
        decimal
          ? String.fromCodePoint(Number(decimal))
          : hex
            ? String.fromCodePoint(parseInt(hex, 16))
            : (entities[name.toLowerCase()] ?? match)
    )
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * A one-line preview of a data block's values for the body editor, in the
 * order its fields are declared: text as written, a choice by its label
 * rather than its stored value, and a link by its visible text. Media,
 * numbers, switches and references are left out. Without a definition, the
 * block's text values are shown as they are.
 */
export function dataBlockSummary(
  definition: DataBlockDefinition | undefined,
  values: Readonly<Record<string, unknown>>
): string {
  const parts: string[] = [];
  if (!definition) {
    for (const value of Object.values(values)) {
      if (typeof value === 'string' && value.trim()) parts.push(value.trim());
    }
    return parts.join(' · ');
  }
  for (const field of definition.fields) {
    const value = values[field.path];
    let text: string | undefined;
    if (field.kind === 'text' && typeof value === 'string') text = value;
    if (field.kind === 'rich-text' && typeof value === 'string') {
      text = plainText(value);
    }
    if (field.kind === 'enum' && typeof value === 'string') {
      text = field.options.find((option) => option.value === value)?.label;
    }
    if (
      field.kind === 'link' &&
      value &&
      typeof value === 'object' &&
      typeof (value as { label?: unknown }).label === 'string'
    ) {
      text = (value as { label: string }).label;
    }
    if (text?.trim()) parts.push(text.trim());
  }
  return parts.join(' · ');
}
