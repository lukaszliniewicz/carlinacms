import { createHash, randomUUID } from 'node:crypto';
import type { TranslationBlockState } from '@carlinacms/core/content-types';
import {
  readTagAttributes,
  setTagAttribute
} from '@carlinacms/core/block-markup';
import { sanitizeTranslationBlockState } from './sanitize';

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

const startTag = (html: string) =>
  /^<[a-z][a-z0-9-]*(?:\s[^<>]*?)?\/?>/i.exec(html)?.[0] ?? '';

export type { TranslationBlockState } from '@carlinacms/core/content-types';

const blockHash = (html: string) =>
  createHash('sha256')
    .update(
      html
        .normalize('NFC')
        .replace(/<[a-z][a-z0-9-]*(?:\s[^<>]*?)?\/?>/gi, (tag) =>
          setTagAttribute(tag, 'data-block-id', undefined)
        )
        .replace(/\s+/g, ' ')
        .trim()
    )
    .digest('hex');

export function normalizeTopLevelBlockIds(
  html: string,
  makeId: () => string = randomUUID
) {
  let depth = 0;
  let cursor = 0;
  let output = '';
  const ids: string[] = [];
  const used = new Set<string>();
  const tagPattern =
    /<!--[^]*?-->|<![^>]*>|<\/?([a-z][a-z0-9-]*)(?:\s[^<>]*?)?\/?>/gi;
  let match: RegExpExecArray | null;

  while ((match = tagPattern.exec(html))) {
    output += html.slice(cursor, match.index);
    let tag = match[0];
    const name = match[1]?.toLowerCase();
    const closing = tag.startsWith('</');
    const selfClosing =
      tag.endsWith('/>') || (name ? voidElements.has(name) : false);

    if (name && closing) depth = Math.max(0, depth - 1);
    if (name && !closing && depth === 0) {
      const current = readTagAttributes(tag)['data-block-id'] || undefined;
      const blockId = current && !used.has(current) ? current : makeId();
      used.add(blockId);
      ids.push(blockId);
      if (current !== blockId) {
        tag = setTagAttribute(tag, 'data-block-id', blockId);
      }
    }
    output += tag;
    if (name && !closing && !selfClosing) depth += 1;
    cursor = tagPattern.lastIndex;
  }

  output += html.slice(cursor);
  return { html: output, ids };
}

export function cloneBlocksForTranslation(html: string) {
  const source = normalizeTopLevelBlockIds(html);
  const sourceBlocks = new Map(
    structuredBlocks(source.html).blocks.map((block) => [block.id, block.html])
  );
  const state: TranslationBlockState = {};
  const replacements = new Map<string, string>();
  for (const sourceBlockId of source.ids) {
    const targetBlockId = randomUUID();
    replacements.set(sourceBlockId, targetBlockId);
    const sourceSnapshot = sourceBlocks.get(sourceBlockId);
    state[targetBlockId] = {
      sourceBlockId,
      sourceHash: sourceSnapshot ? blockHash(sourceSnapshot) : undefined,
      sourceSnapshot,
      status: 'copied'
    };
  }
  let targetHtml = '';
  let depth = 0;
  let cursor = 0;
  const tagPattern =
    /<!--[^]*?-->|<![^>]*>|<\/?([a-z][a-z0-9-]*)(?:\s[^<>]*?)?\/?>/gi;
  let match: RegExpExecArray | null;
  while ((match = tagPattern.exec(source.html))) {
    targetHtml += source.html.slice(cursor, match.index);
    let tag = match[0];
    const name = match[1]?.toLowerCase();
    const closing = tag.startsWith('</');
    const selfClosing =
      tag.endsWith('/>') || (name ? voidElements.has(name) : false);
    if (name && closing) depth = Math.max(0, depth - 1);
    if (name && !closing && depth === 0) {
      const current = readTagAttributes(tag)['data-block-id'];
      const replacement = current ? replacements.get(current) : undefined;
      if (replacement) {
        tag = setTagAttribute(tag, 'data-block-id', replacement);
      }
    }
    targetHtml += tag;
    if (name && !closing && !selfClosing) depth += 1;
    cursor = tagPattern.lastIndex;
  }
  targetHtml += source.html.slice(cursor);
  return {
    sourceHtml: source.html,
    targetHtml,
    state: sanitizeTranslationBlockState(state)
  };
}

export function structuredBlocks(
  html: string,
  state?: TranslationBlockState | null
) {
  const normalized = normalizeTopLevelBlockIds(html);
  const blocks: Array<{
    id: string;
    type: string;
    html: string;
    sourceBlockId?: string;
    translationStatus?: string;
  }> = [];
  const tagPattern = /<\/?([a-z][a-z0-9-]*)(?:\s[^<>]*?)?\/?>/gi;
  let depth = 0;
  let start = -1;
  let type = '';
  let match: RegExpExecArray | null;
  while ((match = tagPattern.exec(normalized.html))) {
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
      const blockHtml = normalized.html.slice(start, tagPattern.lastIndex);
      const id = readTagAttributes(startTag(blockHtml))['data-block-id'] ?? '';
      const translation = state?.[id];
      blocks.push({
        id,
        type,
        html: blockHtml,
        sourceBlockId: translation?.sourceBlockId,
        translationStatus: translation?.status
      });
      start = -1;
    }
  }
  return { html: normalized.html, blocks };
}
