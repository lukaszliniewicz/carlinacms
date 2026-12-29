import type { BlockMarkupDefinition } from './cms-registry';

/**
 * Reads the top-level elements of stored page HTML without a DOM, so the
 * server, the public renderer and the editor read block markup the same way.
 * It expects HTML that has passed the rich-text sanitiser, where every
 * attribute value is quoted and escaped.
 */

const voidElements = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr'
]);

const namedEntities: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' '
};

export function decodeHtmlEntities(value: string): string {
  return value.replace(
    /&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z]+);/gi,
    (match, entity: string) => {
      if (entity.startsWith('#')) {
        const hex = entity[1] === 'x' || entity[1] === 'X';
        const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
        return Number.isInteger(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match;
      }
      return namedEntities[entity.toLowerCase()] ?? match;
    }
  );
}

export function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const attributePattern =
  /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

interface AttributeToken {
  readonly name: string;
  readonly value: string;
  /** Offsets in the start tag, including the whitespace before the name. */
  readonly start: number;
  readonly end: number;
}

function attributeTokens(tag: string): AttributeToken[] {
  const nameMatch = /^<[a-z][a-z0-9-]*/i.exec(tag);
  if (!nameMatch) return [];
  const bodyStart = nameMatch[0].length;
  const bodyEnd = tag.endsWith('/>')
    ? tag.length - 2
    : tag.endsWith('>')
      ? tag.length - 1
      : tag.length;
  const body = tag.slice(bodyStart, bodyEnd);
  const tokens: AttributeToken[] = [];
  const pattern = new RegExp(attributePattern.source, 'g');
  let previousEnd = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(body))) {
    tokens.push({
      name: match[1].toLowerCase(),
      value: decodeHtmlEntities(match[2] ?? match[3] ?? match[4] ?? ''),
      start: bodyStart + previousEnd,
      end: bodyStart + pattern.lastIndex
    });
    previousEnd = pattern.lastIndex;
  }
  return tokens;
}

/** Decoded attributes of one start tag, keyed by lower-case name. */
export function readTagAttributes(tag: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const token of attributeTokens(tag)) {
    if (!(token.name in attributes)) attributes[token.name] = token.value;
  }
  return attributes;
}

/**
 * Sets one attribute of a start tag, or removes it when the value is
 * undefined. Every existing occurrence of the attribute is dropped, and the
 * new value is appended, escaped and double-quoted. Attribute values are
 * tokenised rather than searched, so text inside another attribute's value
 * is never mistaken for the attribute.
 */
export function setTagAttribute(
  tag: string,
  name: string,
  value: string | undefined
): string {
  const lowerName = name.toLowerCase();
  const matching = attributeTokens(tag).filter(
    (token) => token.name === lowerName
  );
  let output = tag;
  for (const token of [...matching].reverse()) {
    output = output.slice(0, token.start) + output.slice(token.end);
  }
  if (value === undefined) return output;
  const closing = output.endsWith('/>')
    ? '/>'
    : output.endsWith('>')
      ? '>'
      : '';
  return `${output.slice(0, output.length - closing.length).trimEnd()} ${name}="${escapeHtmlAttribute(value)}"${closing}`;
}

export interface TopLevelElement {
  /** Lower-case element name. */
  readonly tagName: string;
  readonly attributes: Readonly<Record<string, string>>;
  /** Offset of the start tag in the source HTML. */
  readonly start: number;
  /** Offset just after the end tag, or after the start tag of a void element. */
  readonly end: number;
  readonly html: string;
}

export function classNames(
  attributes: Readonly<Record<string, string>>
): readonly string[] {
  return (attributes.class ?? '').split(/\s+/).filter(Boolean);
}

/**
 * The elements at the top level of an HTML fragment, in document order.
 * Text between them, comments and doctype declarations are skipped. An
 * element left unclosed runs to the end of the fragment.
 */
export function topLevelElements(html: string): readonly TopLevelElement[] {
  const elements: TopLevelElement[] = [];
  const tagPattern =
    /<!--[^]*?-->|<![^>]*>|<\/?([a-z][a-z0-9-]*)(?:\s[^<>]*?)?\/?>/gi;
  let depth = 0;
  let open:
    | { tagName: string; attributes: Record<string, string>; start: number }
    | undefined;
  let match: RegExpExecArray | null;

  while ((match = tagPattern.exec(html))) {
    const name = match[1]?.toLowerCase();
    if (!name) continue;
    const tag = match[0];
    const closing = tag.startsWith('</');
    const selfClosing = tag.endsWith('/>') || voidElements.has(name);

    if (closing) {
      depth = Math.max(0, depth - 1);
      if (depth === 0 && open) {
        const end = tagPattern.lastIndex;
        elements.push({ ...open, end, html: html.slice(open.start, end) });
        open = undefined;
      }
      continue;
    }
    if (depth === 0) {
      const attributes = readTagAttributes(tag);
      if (selfClosing) {
        const end = tagPattern.lastIndex;
        elements.push({
          tagName: name,
          attributes,
          start: match.index,
          end,
          html: tag
        });
        continue;
      }
      open = { tagName: name, attributes, start: match.index };
    }
    if (!selfClosing) depth += 1;
  }
  if (open) {
    elements.push({ ...open, end: html.length, html: html.slice(open.start) });
  }
  return Object.freeze(elements);
}

/**
 * Elements that only group or mark up content: they load, submit and run
 * nothing. A block may declare them, and a block a site already stores keeps
 * them when a save leaves it alone.
 */
export const layoutTags: readonly string[] = Object.freeze(
  [
    'abbr address article aside b blockquote br caption cite code col colgroup',
    'dd del details dfn div dl dt em figcaption figure footer h1 h2 h3 h4 h5',
    'h6 header hr i ins kbd li main mark nav ol p pre q s samp section small',
    'span strong sub summary sup table tbody td tfoot th thead time tr u ul',
    'var wbr'
  ].flatMap((line) => line.split(' '))
);

/** Elements that mark up text: losing one takes no block apart. */
export const inlineTextTags: readonly string[] = Object.freeze(
  [
    'a abbr b br cite code del dfn em i ins kbd mark q s samp small span',
    'strong sub sup time u var wbr'
  ].flatMap((line) => line.split(' '))
);

/** Elements the sanitiser checks itself: local files and safe links only. */
const checkedTags = ['a', 'img', 'video', 'source', 'track'];

const declarableAttributes = new Set(
  [
    'alt autoplay class cite colspan controls datetime decoding default dir',
    'headers height href hreflang kind label lang loading loop muted open',
    'playsinline poster preload rel reversed role rowspan scope span src',
    'srclang start title type value width'
  ].flatMap((line) => line.split(' '))
);

/**
 * Why a block's markup declaration cannot be honoured, or undefined when it
 * can. Declared markup reaches the public page, so a declaration may name
 * layout, text, links and local media, and never an element that loads or
 * runs something, an event handler or free styling.
 */
export function markupDeclarationProblem(
  markup: BlockMarkupDefinition
): string | undefined {
  for (const tag of [markup.tag, ...Object.keys(markup.tags)]) {
    if (!layoutTags.includes(tag) && !checkedTags.includes(tag))
      return `the element <${tag}> is not allowed in page content`;
  }
  for (const [tag, definition] of Object.entries(markup.tags)) {
    for (const name of definition.attributes ?? []) {
      if (
        declarableAttributes.has(name) ||
        /^(?:aria|data)-[a-z0-9-]+$/.test(name)
      )
        continue;
      // The sanitiser holds these two to a pattern on these elements only.
      if (name === 'id' && (tag === 'h2' || tag === 'h3')) continue;
      if (name === 'style' && (tag === 'img' || tag === 'video')) continue;
      return `the attribute "${name}" is not allowed on <${tag}>`;
    }
  }
  return undefined;
}
