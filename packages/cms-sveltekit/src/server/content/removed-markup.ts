import {
  classNames,
  inlineTextTags,
  readTagAttributes,
  setTagAttribute,
  topLevelElements,
  type TopLevelElement
} from '@carlinacms/core/block-markup';
import {
  canonicalRichText,
  plainText,
  sanitizeRichText,
  sanitizeStoredRichText
} from './sanitize';
import type { CodedValidationMessage } from './validation';

/**
 * Cleaning a submitted body, and saying what the clean-up took out.
 *
 * A block the save leaves as the site stores it keeps its layout. Any other
 * block keeps only markup a registered block declares, and whatever else it
 * carried is reported here, so no save drops a layout in silence.
 */

export interface RemovedMarkup {
  readonly blockId?: string;
  /** The block's opening words, for people who never see its id. */
  readonly excerpt: string;
  /** What went, as HTML shows it: `<div>`, `class="cards"`, `style`. */
  readonly markup: readonly string[];
  /** The block itself is gone: only its contents, if anything, remain. */
  readonly dissolved: boolean;
  /** A block already on the page would be lost, so the save must be confirmed. */
  readonly confirm: boolean;
}

export interface CleanedRichText {
  readonly html: string;
  readonly removed: readonly RemovedMarkup[];
}

const startTags = /<([a-z][a-z0-9-]*)((?:\s[^<>]*?)?)\/?>/gi;

/**
 * What an attribute holds, in parts the clean-up may drop one by one: it can
 * keep one style declaration or link relation and remove the next.
 */
function attributeParts(name: string, value: string): string[] {
  if (name === 'style')
    return value
      .split(';')
      .map((part) =>
        part
          .replace(/\s*:\s*/u, ':')
          .replace(/\s+/gu, ' ')
          .trim()
      )
      .filter(Boolean);
  if (name === 'rel') return value.split(/\s+/u).filter(Boolean);
  return [value];
}

/** Between what is shown of a piece of markup and what tells it apart. */
const separator = '\u0000';

/** Counts the elements, class names and attributes in canonical HTML. */
function markupCounts(html: string): Map<string, number> {
  const counts = new Map<string, number>();
  const add = (shown: string, detail = '') => {
    const unit = shown + separator + detail;
    counts.set(unit, (counts.get(unit) ?? 0) + 1);
  };
  for (const [tag, rawName] of html.matchAll(startTags)) {
    const name = rawName.toLowerCase();
    const attributes = readTagAttributes(tag);
    add(`<${name}>`);
    for (const className of classNames(attributes))
      add(`class="${className}"`, name);
    for (const [attribute, value] of Object.entries(attributes)) {
      if (attribute === 'class' || attribute === 'data-block-id') continue;
      for (const part of attributeParts(attribute, value))
        add(attribute, `${name} ${part}`);
    }
  }
  return counts;
}

/** What `before` holds more often than `after`. */
function missingMarkup(before: string, after: string): Set<string> {
  const remaining = markupCounts(after);
  return new Set(
    [...markupCounts(before)]
      .filter(([unit, count]) => count > (remaining.get(unit) ?? 0))
      .map(([unit]) => unit)
  );
}

const shownMarkup = (units: ReadonlySet<string>): string[] => [
  ...new Set([...units].map((unit) => unit.slice(0, unit.indexOf(separator))))
];

const blockId = (element: TopLevelElement) =>
  element.attributes['data-block-id'] || undefined;

/** A block's HTML without its id: a copy keeps the layout of its original. */
function blockContent(element: TopLevelElement): string {
  const end = element.html.indexOf('>') + 1;
  return (
    setTagAttribute(element.html.slice(0, end), 'data-block-id', undefined) +
    element.html.slice(end)
  );
}

const excerptOf = (html: string) => {
  const text = plainText(html.replace(/</g, ' <'));
  return text.length > 60 ? `${text.slice(0, 59).trimEnd()}…` : text;
};

/** What a block says and shows: its pieces of text and its media. */
const contentOf = (html: string) => [
  ...html
    .split(/<[^<>]*>/)
    .map((text) => text.replace(/\s+/g, ' ').trim())
    .filter(Boolean),
  ...[...html.matchAll(/\ssrc="([^"]+)"/g)].map(([, source]) => source)
];

/** Whether cleaning leaves the element one and the same block. */
function survives(element: TopLevelElement, cleaned: string): boolean {
  if (inlineTextTags.includes(element.tagName)) return true;
  const elements = topLevelElements(cleaned);
  return (
    elements.length === 1 &&
    elements[0].tagName === element.tagName &&
    blockId(elements[0]) === blockId(element)
  );
}

/** A block the site stores, as far as any save could keep it. */
interface StoredBlock {
  readonly id?: string;
  /** Its HTML as stored, with whatever a save would take out. */
  readonly html: string;
  readonly element: TopLevelElement;
  readonly content: string;
  readonly parts: readonly string[];
}

function storedBlock(original: TopLevelElement): StoredBlock {
  const kept = sanitizeStoredRichText(original.html);
  const element = survives(original, kept)
    ? (topLevelElements(kept)[0] ?? original)
    : original;
  return {
    id: blockId(original),
    html: original.html,
    element,
    content: blockContent(element),
    parts: contentOf(element.html)
  };
}

/** Whether at least half of the block's content is among `parts`. */
const mostlyIn = (block: StoredBlock, parts: ReadonlySet<string>) =>
  block.parts.length > 0 &&
  block.parts.filter((part) => parts.has(part)).length * 2 >=
    block.parts.length;

/**
 * Cleans the whole text once, keeping layout, and then holds every block that
 * is not on the page already to the markup registered blocks declare.
 */
function cleanAgainst(html: string, stored: ReadonlySet<string>): string {
  const lenient = sanitizeStoredRichText(html);
  let cleaned = '';
  let cursor = 0;
  for (const element of topLevelElements(lenient)) {
    cleaned +=
      lenient.slice(cursor, element.start) +
      (stored.has(blockContent(element))
        ? element.html
        : sanitizeRichText(element.html));
    cursor = element.end;
  }
  return sanitizeStoredRichText(cleaned + lenient.slice(cursor));
}

/**
 * Cleans submitted HTML against what the site stores in the same place. Pass
 * no `stored` HTML for new content: then nothing needs confirming.
 */
export function cleanSubmittedRichText(
  submitted: string,
  stored = ''
): CleanedRichText {
  const storedBlocks = topLevelElements(canonicalRichText(stored)).map(
    storedBlock
  );
  // Read from the cleaned whole, so layout inside a wrapper that goes counts.
  const storedContent = new Set(
    topLevelElements(sanitizeStoredRichText(stored)).map(blockContent)
  );
  const storedById = new Map(
    storedBlocks.flatMap((block) => (block.id ? [[block.id, block]] : []))
  );
  const html = cleanAgainst(submitted, storedContent);
  const savedContent = new Set(topLevelElements(html).map(blockContent));

  const source = canonicalRichText(submitted);
  const elements = topLevelElements(source);
  const submittedIds = new Set(elements.map(blockId));
  /** Stored blocks the save would not leave as they are. */
  const open = new Set(
    storedBlocks.filter(({ content }) => !savedContent.has(content))
  );
  /** The open stored block a submitted one stands for. */
  const originOf = (element: TopLevelElement): StoredBlock | undefined => {
    const id = blockId(element);
    const named = id ? storedById.get(id) : undefined;
    if (named) return open.has(named) ? named : undefined;
    const parts = new Set(contentOf(element.html));
    return [...open].find(
      (block) =>
        !(block.id && submittedIds.has(block.id)) &&
        (block.content === blockContent(element) || mostlyIn(block, parts))
    );
  };

  const removed: RemovedMarkup[] = [];
  const submittedById = new Map<
    string,
    { html: string; lost: Set<string>; index: number }
  >();
  /** Content that was not in the same block before. */
  const newContent = new Set<string>();
  let cursor = 0;
  for (const element of elements) {
    for (const part of contentOf(source.slice(cursor, element.start)))
      newContent.add(part);
    cursor = element.end;
    const id = blockId(element);
    const before = id ? storedById.get(id)?.parts : undefined;
    for (const part of contentOf(element.html))
      if (!before?.includes(part)) newContent.add(part);

    const cleaned = cleanAgainst(element.html, storedContent);
    const lost = missingMarkup(element.html, cleaned);
    if (id)
      submittedById.set(id, { html: cleaned, lost, index: removed.length });
    if (!lost.size) continue;
    const origin = originOf(element);
    // Told here, so the look at the stored blocks below need not repeat it.
    if (origin && origin.id !== id) open.delete(origin);
    const dissolved = !survives(element, cleaned);
    removed.push({
      ...(id ? { blockId: id } : {}),
      excerpt: excerptOf(element.html),
      markup: shownMarkup(lost),
      dissolved,
      confirm: dissolved && origin !== undefined
    });
  }
  for (const part of contentOf(source.slice(cursor))) newContent.add(part);

  // An editor that does not know some markup drops it before it submits, so
  // the submission alone looks clean. Look for stored markup that is gone and
  // that no save could bring back.
  for (const block of open) {
    const { element, id } = block;
    const strict = sanitizeRichText(element.html);
    const fragile = missingMarkup(block.html, strict);
    if (!fragile.size) continue;
    const next = id ? submittedById.get(id) : undefined;
    if (next) {
      const gone = missingMarkup(block.html, next.html);
      const unreported = [...fragile].filter(
        (unit) => gone.has(unit) && !next.lost.has(unit)
      );
      if (!unreported.length) continue;
      const reported = next.lost.size ? removed[next.index] : undefined;
      const markup = shownMarkup(new Set([...next.lost, ...unreported]));
      if (reported) removed[next.index] = { ...reported, markup };
      else
        removed.push({
          ...(id ? { blockId: id } : {}),
          excerpt: excerptOf(element.html),
          markup,
          dissolved: false,
          confirm: false
        });
      continue;
    }
    // The block is not in the submission. Whether its content is still there
    // says if it was taken apart or deleted; a deletion needs no comment.
    if (!mostlyIn(block, newContent)) continue;
    const dissolved = !survives(element, strict);
    removed.push({
      ...(id ? { blockId: id } : {}),
      excerpt: excerptOf(element.html),
      markup: shownMarkup(fragile),
      dissolved,
      confirm: dissolved
    });
  }

  return { html, removed };
}

const markupShown = 8;

/**
 * One removal as the coded warning the editor, REST and MCP all show.
 * `needsAcknowledgement` marks the ones a save is refused for.
 */
export interface MarkupWarning extends CodedValidationMessage {
  readonly blockId?: string;
  readonly markup: readonly string[];
  readonly needsAcknowledgement: boolean;
}

export function markupWarnings(
  removed: readonly RemovedMarkup[],
  /** What to call a block without text or id, such as its field's label. */
  place = 'page body'
): MarkupWarning[] {
  return removed.map((entry) => {
    const block = entry.excerpt || entry.blockId || place;
    const markup =
      entry.markup.slice(0, markupShown).join(', ') +
      (entry.markup.length > markupShown ? ', …' : '');
    return {
      code: entry.dissolved ? 'page.block_taken_apart' : 'page.markup_removed',
      message: entry.dissolved
        ? `The block “${block}” does not stay whole, because no block of this site declares its markup: ${markup}.`
        : `The block “${block}” loses markup that no block of this site declares: ${markup}.`,
      params: { block, markup },
      ...(entry.blockId ? { blockId: entry.blockId } : {}),
      markup: entry.markup,
      needsAcknowledgement: entry.confirm
    };
  });
}

const refusalMessage =
  'Nothing was saved: saving would take apart blocks that are on the page now. Leave those blocks as they are, or acknowledge the loss to save anyway.';

/**
 * The refusal of a save that would take blocks on the page apart, unless the
 * caller acknowledged it, and undefined when the save may go ahead.
 */
export function markupRefusal(
  warnings: readonly MarkupWarning[],
  acknowledged: unknown
) {
  if (acknowledged === true || acknowledged === 'true') return undefined;
  if (!warnings.some((warning) => warning.needsAcknowledgement))
    return undefined;
  return {
    success: false,
    code: 'page.markup_removal_unacknowledged',
    message: refusalMessage,
    removedMarkup: warnings
  };
}
