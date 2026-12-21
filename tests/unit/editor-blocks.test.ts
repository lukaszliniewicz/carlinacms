import { describe, expect, it } from 'vitest';
import { basicSchema as schema } from '@carlinacms/sveltekit/editor/basic-schema';
import { EditorState } from 'prosemirror-state';
import {
  duplicateTopLevelBlock,
  insertionPoint,
  moveTopLevelBlock,
  moveTopLevelBlockTo,
  topLevelBlockAt
} from '@carlinacms/sveltekit/editor/block-transactions';

const paragraph = (text: string) =>
  schema.nodes.paragraph.create(null, schema.text(text));
const heading = (text: string) =>
  schema.nodes.heading.create({ level: 2 }, schema.text(text));
const documentWithThreeBlocks = () =>
  schema.nodes.doc.create(null, [
    paragraph('First'),
    heading('Second'),
    paragraph('Third')
  ]);
const labels = (state: EditorState) =>
  state.doc.content.content.map((node) => node.textContent);

describe('frontend editor block transactions', () => {
  it('finds exact insertion points above and below a top-level block', () => {
    const doc = documentWithThreeBlocks();
    const middle = topLevelBlockAt(doc, 1);
    expect(middle?.node.textContent).toBe('Second');
    expect(insertionPoint(doc, 1, 'above')).toBe(middle?.offset);
    expect(insertionPoint(doc, 1, 'below')).toBe(
      (middle?.offset ?? 0) + (middle?.node.nodeSize ?? 0)
    );
  });

  it('moves a block in either direction as one undoable transaction', () => {
    const state = EditorState.create({ doc: documentWithThreeBlocks() });
    const earlier = moveTopLevelBlock(state, 1, -1);
    expect(earlier?.index).toBe(0);
    expect(labels(state.apply(earlier!.transaction))).toEqual([
      'Second',
      'First',
      'Third'
    ]);

    const later = moveTopLevelBlock(state, 1, 1);
    expect(later?.index).toBe(2);
    expect(labels(state.apply(later!.transaction))).toEqual([
      'First',
      'Third',
      'Second'
    ]);
  });

  it('duplicates the selected block directly below it', () => {
    const state = EditorState.create({ doc: documentWithThreeBlocks() });
    const duplicate = duplicateTopLevelBlock(state, 1);
    expect(duplicate?.index).toBe(2);
    expect(labels(state.apply(duplicate!.transaction))).toEqual([
      'First',
      'Second',
      'Second',
      'Third'
    ]);
  });

  it('moves a dragged block directly to a non-adjacent target', () => {
    const state = EditorState.create({ doc: documentWithThreeBlocks() });
    const toEnd = moveTopLevelBlockTo(state, 0, 2);
    expect(labels(state.apply(toEnd!.transaction))).toEqual([
      'Second',
      'Third',
      'First'
    ]);

    const toStart = moveTopLevelBlockTo(state, 2, 0);
    expect(labels(state.apply(toStart!.transaction))).toEqual([
      'Third',
      'First',
      'Second'
    ]);
  });

  it('rejects moves and insertion targets outside the document', () => {
    const state = EditorState.create({ doc: documentWithThreeBlocks() });
    expect(moveTopLevelBlock(state, 0, -1)).toBeNull();
    expect(moveTopLevelBlock(state, 2, 1)).toBeNull();
    expect(insertionPoint(state.doc, 8, 'below')).toBeNull();
  });
});
