import { describe, expect, it } from 'vitest';
import { basicSchema } from '@carlinacms/sveltekit/editor/basic-schema';
import { addBlockIdentity } from '@carlinacms/sveltekit/editor/block-identity';

const element = (blockId: string | null = null) =>
  ({
    getAttribute(name: string) {
      return name === 'data-block-id' ? blockId : null;
    }
  }) as HTMLElement;

describe('editor block identity', () => {
  it.each([
    ['h2', 2],
    ['h3', 3]
  ])(
    'preserves the static heading level for %s while adding a block ID',
    (tag, level) => {
      const heading = addBlockIdentity(basicSchema.spec.nodes.get('heading'));
      const rule = heading.parseDOM.find(
        (candidate: any) => candidate.tag === tag
      );

      expect(rule.getAttrs(element('stable-heading'))).toEqual({
        level,
        blockId: 'stable-heading'
      });
    }
  );

  it('preserves attributes returned by an existing parser', () => {
    const spec = addBlockIdentity({
      attrs: { kind: { default: 'example' } },
      parseDOM: [{ tag: 'aside', getAttrs: () => ({ kind: 'highlight' }) }],
      toDOM: () => ['aside', 0]
    });

    expect(spec.parseDOM[0].getAttrs(element('stable-aside'))).toEqual({
      kind: 'highlight',
      blockId: 'stable-aside'
    });
  });
});
