/** How a list's items sit on the page, as far as its move controls care. */
export type CollectionLayout = 'column' | 'row' | 'row-reverse';

interface Box {
  readonly top: number;
  readonly left: number;
  readonly height: number;
}

/**
 * Reads a list's layout from where its first two items landed: side by side
 * is a row, running right to left when the second sits further left, and
 * anything else (stacked, hidden or unmeasured) a column.
 */
export function collectionLayout(
  first: Box | undefined,
  second: Box | undefined
): CollectionLayout {
  if (!first || !second || first.height <= 0 || second.height <= 0)
    return 'column';
  const sideBySide =
    Math.abs(first.top - second.top) <
      Math.min(first.height, second.height) / 2 &&
    Math.abs(first.left - second.left) >= 1;
  if (!sideBySide) return 'column';
  return second.left > first.left ? 'row' : 'row-reverse';
}
