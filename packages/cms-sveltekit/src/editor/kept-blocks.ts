import {
  inlineTextTags,
  layoutTags,
  setTagAttribute,
  topLevelElements
} from '@carlinacms/core/block-markup';
import type { NodeSpec, Node as ProseMirrorNode } from 'prosemirror-model';

/**
 * Blocks whose markup the editor has no node for, such as a layout a seed or
 * an import wrote. Parsing one would leave only its text, so the editor holds
 * it as a sealed block: it can be moved, copied and deleted, and its HTML is
 * written back character for character.
 */

const keptTag = 'carlina-kept-block';

export interface KeptBlocks {
  /** The document with a stand-in for every sealed block. */
  readonly html: string;
  /** The sealed blocks' own HTML by the key their stand-in carries. */
  readonly sources: ReadonlyMap<string, string>;
}

/**
 * Seals the top-level blocks `known` does not recognise. `scope` is unique
 * to the editor, so a stand-in pasted from another one is not taken for its
 * own block.
 */
export function sealUnknownBlocks(
  html: string,
  known: (element: Element) => boolean,
  scope: string
): KeptBlocks {
  const sources = new Map<string, string>();
  const parser = new DOMParser();
  let sealed = '';
  let cursor = 0;
  for (const element of topLevelElements(html)) {
    const tag = element.tagName.toLowerCase();
    if (!layoutTags.includes(tag) || inlineTextTags.includes(tag)) continue;
    const parsed = parser.parseFromString(element.html, 'text/html').body
      .firstElementChild;
    if (!parsed || known(parsed)) continue;
    const key = `${scope}-${sources.size}`;
    sources.set(key, element.html);
    const id = element.attributes['data-block-id'];
    const start = setTagAttribute(`<${keptTag}>`, 'data-kept', key);
    sealed +=
      html.slice(cursor, element.start) +
      (id ? setTagAttribute(start, 'data-block-id', id) : start) +
      `</${keptTag}>`;
    cursor = element.end;
  }
  return { html: sealed + html.slice(cursor), sources };
}

/** The document node a sealed block is while it is in the editor. */
export const keptBlockSpec = (
  sources: () => ReadonlyMap<string, string>
): NodeSpec => ({
  // Top level only: inside a quote or a table cell its HTML would be lost.
  group: 'topblock',
  atom: true,
  draggable: true,
  attrs: { key: { default: '' } },
  parseDOM: [
    {
      tag: keptTag,
      getAttrs: (node) => {
        const key = (node as HTMLElement).dataset.kept ?? '';
        return sources().has(key) ? { key } : false;
      }
    }
  ],
  // The text goes along to the clipboard, for a paste anywhere else.
  toDOM: (node) => [
    keptTag,
    { 'data-kept': node.attrs.key },
    keptBlockPreview(sources().get(node.attrs.key) ?? '').textContent ?? ''
  ]
});

/**
 * The document's HTML, given each block as the editor writes it and, where
 * `loaded` knows it, the HTML the block came with. Writing an untouched block
 * its own way would drop classes the editor has no use for, from a block
 * nobody edited.
 */
export function blocksHtml(
  content: ParentNode,
  doc: ProseMirrorNode,
  loaded: (node: ProseMirrorNode) => string | undefined
): string {
  return [...content.children]
    .map((element, index) => {
      const node = doc.child(index);
      const source = loaded(node);
      if (source === undefined) return element.outerHTML;
      const end = source.indexOf('>') + 1;
      return (
        setTagAttribute(
          source.slice(0, end),
          'data-block-id',
          node.attrs.blockId ?? undefined
        ) + source.slice(end)
      );
    })
    .join('');
}

/**
 * Finds the HTML a block was loaded with, for as long as the block is what it
 * was then. `sources` holds the sealed blocks, which never change here.
 */
export function loadedBlocks(
  html: string,
  doc: ProseMirrorNode,
  sources: ReadonlyMap<string, string>
): (node: ProseMirrorNode) => string | undefined {
  const originals: { node: ProseMirrorNode; html: string }[] = [];
  const byId = new Map<string, (typeof originals)[number]>();
  const elements = topLevelElements(html);
  if (elements.length === doc.childCount)
    doc.forEach((node, _offset, index) => {
      const original = { node, html: elements[index].html };
      if (node.attrs.blockId) byId.set(node.attrs.blockId, original);
      else originals.push(original);
    });
  /** The same block, whatever id the editor has given it since. */
  const unchanged = (original: ProseMirrorNode, node: ProseMirrorNode) =>
    original.type === node.type &&
    original.content.eq(node.content) &&
    original.hasMarkup(
      node.type,
      { ...node.attrs, blockId: original.attrs.blockId },
      node.marks
    );
  return (node) => {
    if (node.type.name === 'keptBlock') return sources.get(node.attrs.key);
    const named = byId.get(node.attrs.blockId);
    if (named) return unchanged(named.node, node) ? named.html : undefined;
    return originals.find((original) => unchanged(original.node, node))?.html;
  };
}

const previewTags = new Set([...layoutTags, 'a', 'img']);
const previewAttributes = new Set(['alt', 'class', 'height', 'lang', 'width']);

/**
 * A look at a sealed block inside the editor: layout, text and local images,
 * and nothing that could run or load from elsewhere.
 */
export function keptBlockPreview(source: string): DocumentFragment {
  const body = new DOMParser().parseFromString(source, 'text/html').body;
  for (const element of [...body.querySelectorAll('*')]) {
    if (!previewTags.has(element.localName)) {
      element.remove();
      continue;
    }
    for (const { name, value } of [...element.attributes]) {
      const localImage =
        element.localName === 'img' &&
        name === 'src' &&
        /^\/[\w.-]/u.test(value);
      if (!previewAttributes.has(name) && !localImage)
        element.removeAttribute(name);
    }
  }
  const preview = document.createDocumentFragment();
  preview.append(
    ...[...body.childNodes].map((node) => document.importNode(node, true))
  );
  return preview;
}
