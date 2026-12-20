import { describe, expect, it } from 'vitest';
import { collectionItemTitle } from '../../packages/cms-sveltekit/src/components/editable/collection-item-title';

const cards = {
  fields: [
    { kind: 'media', path: 'image' },
    { kind: 'text', path: 'title' },
    { kind: 'text', path: 'summary' }
  ]
} as never;

describe('naming a list item for the More fields panel', () => {
  it('uses the first text field with a value', () => {
    expect(
      collectionItemTitle(cards, {
        id: 'a',
        image: 'x',
        title: '  Fast   setup '
      })
    ).toBe('Fast setup');
    expect(
      collectionItemTitle(cards, {
        id: 'b',
        title: '',
        summary: 'Summary only'
      })
    ).toBe('Summary only');
  });

  it('reads a field stored under a nested path', () => {
    const headed = {
      fields: [{ kind: 'text', path: 'heading.title' }]
    } as never;
    expect(
      collectionItemTitle(headed, { id: 'c', heading: { title: 'Fast setup' } })
    ).toBe('Fast setup');
    expect(collectionItemTitle(headed, { id: 'd', heading: 'flat' })).toBe('');
  });

  it('shortens a long value to fit a heading', () => {
    const title = collectionItemTitle(cards, {
      id: 'c',
      title: 'x'.repeat(80)
    });
    expect(title).toHaveLength(48);
    expect(title.endsWith('…')).toBe(true);
  });

  it('never splits a character when it shortens', () => {
    const family = '\u{1F469}\u200D\u{1F469}\u200D\u{1F467}';
    const title = collectionItemTitle(cards, {
      id: 'f',
      title: `${'a'.repeat(46)}\u{1F600}${family}x`
    });
    expect(title).toBe(`${'a'.repeat(46)}\u{1F600}…`);
    expect(
      collectionItemTitle(cards, {
        id: 'g',
        title: `${'a'.repeat(47)}${family}`
      })
    ).toBe(`${'a'.repeat(47)}${family}`);
  });

  it('gives an item without text no title', () => {
    expect(collectionItemTitle(cards, { id: 'd' })).toBe('');
    expect(collectionItemTitle(cards, { id: 'e', title: 42 })).toBe('');
  });
});
