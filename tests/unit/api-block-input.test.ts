import { describe, expect, it } from 'vitest';
import {
  assembleApiBlocks,
  validateRawBodyIdentity
} from '@carlinacms/sveltekit/server/api/block-input';

describe('structured API block input', () => {
  it('assembles one stable top-level element per supplied block', () => {
    expect(
      assembleApiBlocks([
        { id: 'heading-id', html: '<h2>Heading</h2>' },
        { id: 'paragraph-id', html: '<p data-block-id="paragraph-id">Text</p>' }
      ])
    ).toEqual({
      ok: true,
      bodyHtml:
        '<h2 data-block-id="heading-id">Heading</h2><p data-block-id="paragraph-id">Text</p>',
      metadata: {}
    });
  });

  it('round-trips block-level translation metadata', () => {
    const assembled = assembleApiBlocks([
      {
        id: 'target-id',
        html: '<p data-block-id="target-id">Translation</p>',
        sourceBlockId: 'source-id',
        translationStatus: 'reviewed'
      }
    ]);
    expect(assembled).toMatchObject({
      ok: true,
      metadata: {
        'target-id': {
          sourceBlockId: 'source-id',
          translationStatus: 'reviewed'
        }
      }
    });
    expect(
      assembleApiBlocks([
        {
          id: 'target-id',
          html: '<p>Text</p>',
          sourceBlockId: 'source-id',
          translationStatus: 'current'
        }
      ])
    ).toMatchObject({ ok: false });
  });

  it('rejects duplicate, mismatched, and multi-element block identities', () => {
    expect(
      assembleApiBlocks([
        { id: 'same', html: '<h2>One</h2>' },
        { id: 'same', html: '<p>Two</p>' }
      ])
    ).toMatchObject({ ok: false });
    expect(
      assembleApiBlocks([
        { id: 'one', html: '<p data-block-id="two">Text</p>' }
      ])
    ).toMatchObject({ ok: false });
    expect(
      assembleApiBlocks([{ id: 'one', html: '<h2>Heading</h2><p>Text</p>' }])
    ).toMatchObject({ ok: false });
  });

  it('protects existing content from wholesale identity stripping', () => {
    const current =
      '<h2 data-block-id="one">Heading</h2><p data-block-id="two">Text</p>';
    expect(
      validateRawBodyIdentity(current, '<h2>Changed</h2><p>Changed</p>')
    ).toMatchObject({ ok: false });
    expect(
      validateRawBodyIdentity(
        current,
        '<h2 data-block-id="one">Changed</h2><p>New</p>'
      )
    ).toEqual({ ok: true });
  });
});
