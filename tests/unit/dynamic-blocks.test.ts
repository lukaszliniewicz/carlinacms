import { describe, expect, it } from 'vitest';
import { serializeDataBlock } from '@carlinacms/core/data-blocks';
import {
  managedBlock,
  splitAtManagedBlock
} from '@carlinacms/sveltekit/content/dynamic-blocks';

describe('managed block split', () => {
  it('splits at the top-level managed section', () => {
    const html = `<p>Before</p>${managedBlock('feature-grid', 'en')}<p>After</p>`;
    expect(splitAtManagedBlock(html, 'feature-grid')).toEqual({
      before: '<p>Before</p>',
      after: '<p>After</p>'
    });
    expect(splitAtManagedBlock('<p>Only text</p>', 'feature-grid')).toBeNull();
  });

  it('ignores a data block whose field text names the managed kind', () => {
    const dataBlock = serializeDataBlock({
      kind: 'call-to-action',
      schemaVersion: 1,
      values: { heading: " data-content-block='feature-grid'" },
      blockId: 'cta'
    });
    expect(splitAtManagedBlock(dataBlock, 'feature-grid')).toBeNull();

    const html = `${dataBlock}${managedBlock('feature-grid', 'en')}`;
    expect(splitAtManagedBlock(html, 'feature-grid')).toEqual({
      before: dataBlock,
      after: ''
    });
  });
});
