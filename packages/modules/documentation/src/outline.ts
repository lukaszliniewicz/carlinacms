import type { DocumentationHeading } from './types';

const entityValues: Record<string, string> = {
  amp: '&',
  apos: "'",
  gt: '>',
  lt: '<',
  nbsp: ' ',
  quot: '"'
};

const numericEntity = (value: string, radix: 10 | 16) => {
  const codePoint = Number.parseInt(value, radix);
  return Number.isInteger(codePoint) &&
    codePoint >= 0 &&
    codePoint <= 0x10ffff &&
    !(codePoint >= 0xd800 && codePoint <= 0xdfff)
    ? String.fromCodePoint(codePoint)
    : ' ';
};

export function documentationPlainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (_, entity: string) => {
      const normalized = entity.toLowerCase();
      if (normalized.startsWith('#x')) {
        return numericEntity(normalized.slice(2), 16);
      }
      if (normalized.startsWith('#')) {
        return numericEntity(normalized.slice(1), 10);
      }
      return entityValues[normalized] ?? ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

export function documentationHeadingId(text: string, fallback: string): string {
  const normalized = text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return normalized || fallback;
}

export function decorateDocumentationHeadings(bodyHtml: string): {
  bodyHtml: string;
  headings: DocumentationHeading[];
} {
  const headings: DocumentationHeading[] = [];
  const seen = new Map<string, number>();
  let sequence = 0;
  const decorated = bodyHtml.replace(
    /<h([23])([^>]*)>([\s\S]*?)<\/h\1>/gi,
    (match, rawLevel: string, rawAttributes: string, content: string) => {
      sequence += 1;
      const level = Number(rawLevel) as 2 | 3;
      const text = documentationPlainText(content);
      const blockId = rawAttributes
        .match(/\bdata-block-id=(?:"([^"]+)"|'([^']+)')/i)
        ?.slice(1)
        .find(Boolean);
      const explicitId = rawAttributes
        .match(/\bid=(?:"([^"]+)"|'([^']+)')/i)
        ?.slice(1)
        .find(Boolean);
      const base = documentationHeadingId(
        explicitId || blockId || text,
        `section-${sequence}`
      );
      const occurrence = seen.get(base) ?? 0;
      seen.set(base, occurrence + 1);
      const id = occurrence ? `${base}-${occurrence + 1}` : base;
      headings.push({ id, level, text });
      const attributes = rawAttributes.replace(
        /\s+id=(?:"[^"]*"|'[^']*')/i,
        ''
      );
      return `<h${level}${attributes} id="${id}">${content}</h${level}>`;
    }
  );
  return { bodyHtml: decorated, headings };
}
