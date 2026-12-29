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

/**
 * What a stored block loses for good when `replacement` takes its place:
 * markup that is gone and that no save could bring back.
 */
function lossOf(block: StoredBlock, replacement: string) {
  const strict = sanitizeRichText(block.element.html);
  const gone = missingMarkup(block.html, replacement);
  const markup = new Set(
    [...missingMarkup(block.html, strict)].filter((unit) => gone.has(unit))
  );
  return {
    markup,
    dissolved:
      markup.size > 0 &&
      !survives(block.element, strict) &&
      !survives(block.element, replacement)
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

  const source = canonicalRichText(submitted);
  const entries = topLevelElements(source).map((element) => {
    const cleaned = cleanAgainst(element.html, storedContent);
    return {
      element,
      id: blockId(element),
      cleaned,
      pieces: topLevelElements(cleaned).map((piece) => ({
        id: blockId(piece),
        content: blockContent(piece)
      }))
    };
  });
  const submittedIds = new Set(entries.map(({ id }) => id));

  // Pair each stored block the save leaves as it is with one submitted block,
  // so that a lookalike cannot stand in for a block that changed.
  const open = new Set(storedBlocks);
  const fresh = new Set(entries.flatMap(({ pieces }) => pieces));
  for (const pairs of [
    (block: StoredBlock, id?: string) => block.id === id,
    (block: StoredBlock) => !submittedIds.has(block.id),
    () => true
  ])
    for (const piece of fresh) {
      const match = [...open].find(
        (block) => block.content === piece.content && pairs(block, piece.id)
      );
      if (!match) continue;
      open.delete(match);
      fresh.delete(piece);
    }

  /** The changed stored block that holds most of what the element holds. */
  const sameText = (element: TopLevelElement): StoredBlock | undefined => {
    const parts = new Set(contentOf(element.html));
    return [...open].find(
      (block) =>
        !(block.id && submittedIds.has(block.id)) && mostlyIn(block, parts)
    );
  };

  const removed: RemovedMarkup[] = [];
  /** Content that was not in the same block before. */
  const newContent = new Set<string>();
  let cursor = 0;
  for (const { element, id, cleaned, pieces } of entries) {
    for (const part of contentOf(source.slice(cursor, element.start)))
      newContent.add(part);
    cursor = element.end;
    const named = id ? storedById.get(id) : undefined;
    if (!pieces.length || pieces.some((piece) => fresh.has(piece)))
      for (const part of contentOf(element.html))
        if (!named?.parts.includes(part)) newContent.add(part);

    const lost = missingMarkup(element.html, cleaned);
    const origin = named ?? (lost.size ? sameText(element) : undefined);
    const replaced = origin && open.delete(origin) ? origin : undefined;
    // An editor that does not know some markup drops it before it submits, so
    // what the stored block had counts as well as what was sent.
    const before = replaced && lossOf(replaced, cleaned);
    const markup = shownMarkup(new Set([...lost, ...(before?.markup ?? [])]));
    if (!markup.length) continue;
    const dissolved =
      !survives(element, cleaned) || (before?.dissolved ?? false);
    removed.push({
      ...(id ? { blockId: id } : {}),
      excerpt: excerptOf((lost.size ? element : replaced!.element).html),
      markup,
      dissolved,
      confirm: dissolved && replaced !== undefined
    });
  }
  for (const part of contentOf(source.slice(cursor))) newContent.add(part);

  // The remaining blocks are not in the submission. Whether their content is
  // still there says if a block was taken apart or deleted; a deletion needs
  // no comment.
  for (const block of open) {
    const { markup, dissolved } = lossOf(block, '');
    if (!markup.size || !mostlyIn(block, newContent)) continue;
    removed.push({
      ...(block.id ? { blockId: block.id } : {}),
      excerpt: excerptOf(block.element.html),
      markup: shownMarkup(markup),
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
