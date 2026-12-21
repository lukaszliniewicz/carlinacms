import { describe, expect, it } from 'vitest';
import { basicSchema as schema } from '@carlinacms/sveltekit/editor/basic-schema';
import { selectedTextRange } from '@carlinacms/sveltekit/editor/selected-text';

// <p>First</p><p>Second</p><p></p><p>Fourth</p>
// Positions: "First" spans 1 to 6 and its block closes at 7; "Second"
// spans 8 to 14; the empty block runs from 15 to 17 with 16 inside it;
// "Fourth" spans 18 to 24.
const doc = schema.node('doc', null, [
  schema.node('paragraph', null, [schema.text('First')]),
  schema.node('paragraph', null, [schema.text('Second')]),
  schema.node('paragraph'),
  schema.node('paragraph', null, [schema.text('Fourth')])
]);

describe('selectedTextRange', () => {
  it('keeps a selection that starts and ends in text', () => {
    expect(selectedTextRange(doc, 2, 11)).toEqual({ from: 2, to: 11 });
  });

  it('starts at the next text when the selection starts at the end of a block', () => {
    expect(selectedTextRange(doc, 6, 12)).toEqual({ from: 8, to: 12 });
  });

  it('ends at the last text when the selection ends at the start of a block', () => {
    expect(selectedTextRange(doc, 3, 8)).toEqual({ from: 3, to: 6 });
  });

  it('skips empty blocks at either end', () => {
    expect(selectedTextRange(doc, 16, 20)).toEqual({ from: 18, to: 20 });
    expect(selectedTextRange(doc, 10, 16)).toEqual({ from: 10, to: 14 });
  });

  it('returns the selection itself when it holds no text', () => {
    expect(selectedTextRange(doc, 16, 16)).toEqual({ from: 16, to: 16 });
    expect(selectedTextRange(doc, 6, 8)).toEqual({ from: 6, to: 8 });
  });
});
