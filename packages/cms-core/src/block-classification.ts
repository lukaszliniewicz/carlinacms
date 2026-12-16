import {
  classNames,
  topLevelElements,
  type TopLevelElement
} from './block-markup';
import type { BlockDefinition, BlockMarkupDefinition } from './cms-registry';
import { isDataBlockElement } from './data-blocks';

const managedSectionClass = 'dynamic-content-block';

function markupMatches(
  markup: BlockMarkupDefinition,
  element: TopLevelElement
): boolean {
  if (element.tagName !== markup.tag.toLowerCase()) return false;
  const classes = classNames(element.attributes);
  if (markup.classes?.some((name) => !classes.includes(name))) return false;
  if (markup.excludedClasses?.some((name) => classes.includes(name)))
    return false;
  return true;
}

/**
 * The persisted block kind an element at the top level of page HTML
 * represents: a data block or managed placeholder carries it in
 * `data-content-block`, and every other block is matched against the markup
 * declarations of the registered blocks in order. Unknown elements return
 * undefined.
 */
export function classifyTopLevelBlock(
  element: TopLevelElement,
  blocks: readonly BlockDefinition[]
): string | undefined {
  if (isDataBlockElement(element.tagName, element.attributes)) {
    return element.attributes['data-content-block'] || undefined;
  }
  if (
    element.tagName === 'section' &&
    classNames(element.attributes).includes(managedSectionClass)
  ) {
    const kind = element.attributes['data-content-block'];
    if (!kind) return undefined;
    const block = blocks.find((candidate) => candidate.kind === kind);
    return block?.managed ? kind : undefined;
  }
  for (const block of blocks) {
    if (block.markup && markupMatches(block.markup, element)) return block.kind;
  }
  return undefined;
}

/** The persisted block kinds of the registered top-level blocks in HTML. */
export function blockKindsIn(
  html: string,
  blocks: readonly BlockDefinition[]
): readonly string[] {
  return topLevelElements(html)
    .map((element) => classifyTopLevelBlock(element, blocks))
    .filter((kind): kind is string => kind !== undefined);
}
