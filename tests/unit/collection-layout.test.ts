import { describe, expect, it } from 'vitest';
import { collectionLayout } from '../../packages/cms-sveltekit/src/components/editable/collection-layout';

const box = (left: number, top: number, height = 40) => ({ left, top, height });

describe('reading a list layout for its move controls', () => {
  it('calls items side by side a row, in the direction they run', () => {
    expect(collectionLayout(box(0, 100), box(320, 100))).toBe('row');
    expect(collectionLayout(box(320, 100), box(0, 100))).toBe('row-reverse');
    // Cards of different heights still share a row.
    expect(collectionLayout(box(0, 100, 60), box(320, 112, 40))).toBe('row');
  });

  it('calls stacked, hidden or unmeasured items a column', () => {
    expect(collectionLayout(box(0, 100), box(0, 180))).toBe('column');
    expect(collectionLayout(box(0, 100), box(24, 180))).toBe('column');
    expect(collectionLayout(box(0, 0, 0), box(0, 0, 0))).toBe('column');
    expect(collectionLayout(box(0, 100), undefined)).toBe('column');
    expect(collectionLayout(undefined, undefined)).toBe('column');
  });
});
