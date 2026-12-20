import type { DataBlockDefinition } from '@carlinacms/core/data-blocks';

const blockElements = 'p, div, br, li, h1, h2, h3, h4, h5, h6, blockquote';

const entities: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' '
};

function character(code: number, reference: string) {
  return Number.isInteger(code) &&
    code > 0 &&
    code <= 0x10ffff &&
    (code < 0xd800 || code > 0xdfff)
    ? String.fromCodePoint(code)
    : reference;
}

/**
 * Rich text as one line of visible text. In the browser the value is parsed
 * into an inert document, which decodes every character reference and runs
 * no scripts; elsewhere tags are stripped and the common references decoded.
 */
function plainText(html: string) {
  if (typeof DOMParser !== 'undefined') {
    const { body } = new DOMParser().parseFromString(html, 'text/html');
    // A block ends its words, so neighbouring blocks do not run together.
    for (const element of body.querySelectorAll(blockElements)) {
      element.after(' ');
    }
    return (body.textContent ?? '').replace(/\s+/g, ' ').trim();
  }
  return html
    .replace(/<\/?(?:p|div|br|li|ul|ol|h[1-6]|blockquote)\b[^<>]*>/gi, ' ')
    .replace(/<[^<>]*>/g, '')
    .replace(
      /&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{1,8}));/gi,
      (reference, decimal, hex, name) =>
        decimal
          ? character(Number(decimal), reference)
          : hex
            ? character(parseInt(hex, 16), reference)
            : (entities[name.toLowerCase()] ?? reference)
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
