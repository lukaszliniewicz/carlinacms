import type { Node as ProseMirrorNode } from 'prosemirror-model';

/**
 * The span of a selection that holds text. A selection that starts at the very
 * end of one block, or ends at the very start of another, covers no text at
 * that end, so its raw ends sit a line or more away from what is visibly
 * selected. Measuring these positions instead keeps anything placed by the
 * selection (the inline toolbar) next to the highlighted text. A selection
 * without any text returns its own ends.
 */
export function selectedTextRange(
  doc: ProseMirrorNode,
  from: number,
  to: number
): { from: number; to: number } {
  let first = -1;
  let last = -1;
  doc.nodesBetween(from, to, (node, position) => {
    if (!node.isText) return true;
    const start = Math.max(from, position);
    const end = Math.min(to, position + node.nodeSize);
    if (start < end) {
      if (first < 0) first = start;
      last = end;
    }
    return false;
  });
  return first < 0 ? { from, to } : { from: first, to: last };
}
