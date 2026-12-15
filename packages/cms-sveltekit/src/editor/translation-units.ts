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

export type TranslationHtmlBlock = { id: string; type: string; html: string };

export function parseTranslationBlocks(html: string): TranslationHtmlBlock[] {
  const blocks: TranslationHtmlBlock[] = [];
  const tags = /<\/?([a-z][a-z0-9-]*)(?:\s[^<>]*?)?\/?>/gi;
  let depth = 0;
  let start = -1;
  let type = '';
  let match: RegExpExecArray | null;
  while ((match = tags.exec(html))) {
    const tag = match[0];
    const name = match[1].toLowerCase();
    const closing = tag.startsWith('</');
    const selfClosing = tag.endsWith('/>') || voidElements.has(name);
    if (!closing && depth === 0) {
      start = match.index;
      type = name;
    }
    if (closing) depth = Math.max(0, depth - 1);
    if (!closing && !selfClosing) depth += 1;
    if (
      start >= 0 &&
      ((!closing && selfClosing && depth === 0) || (closing && depth === 0))
    ) {
      const blockHtml = html.slice(start, tags.lastIndex);
      const id =
        blockHtml
          .match(/\sdata-block-id=(?:"([^"]+)"|'([^']+)')/i)
          ?.slice(1)
          .find(Boolean) ?? '';
      blocks.push({ id, type, html: blockHtml });
      start = -1;
    }
  }
  return blocks;
}

export function replaceTranslationBlockId(html: string, id: string) {
  if (/\sdata-block-id=(?:"[^"]*"|'[^']*')/i.test(html)) {
    return html.replace(
      /\sdata-block-id=(?:"[^"]*"|'[^']*')/i,
      ` data-block-id="${id}"`
    );
  }
  return html.replace(
    /^(<[a-z][a-z0-9-]*)(?=[\s>])/i,
    `$1 data-block-id="${id}"`
  );
}

export function assembleTranslationBlocks(blocks: TranslationHtmlBlock[]) {
  return blocks.map((block) => block.html).join('');
}
