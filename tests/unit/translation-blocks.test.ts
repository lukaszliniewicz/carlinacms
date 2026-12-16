import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  cloneBlocksForTranslation,
  normalizeTopLevelBlockIds,
  structuredBlocks
} from '@carlinacms/sveltekit/server/content/block-ids';
import { translationBlockHash } from '@carlinacms/sveltekit/server/content/translation-metadata';
import { sanitizeRichText } from '@carlinacms/sveltekit/server/content/sanitize';
import {
  readDataBlockAttributes,
  serializeDataBlock
} from '@carlinacms/core/data-blocks';
import { topLevelElements } from '@carlinacms/core/block-markup';

describe('translation block identity', () => {
  it('assigns stable IDs only to top-level blocks and preserves existing IDs', () => {
    const generated = ['one', 'two'];
    const result = normalizeTopLevelBlockIds(
      '<h2 data-block-id="kept">Heading</h2><figure><img src="/media/x" alt=""></figure><p>Text <strong>inside</strong></p>',
      () => generated.shift()!
    );
    expect(result.ids).toEqual(['kept', 'one', 'two']);
    expect(result.html.match(/data-block-id=/g)).toHaveLength(3);
    expect(result.html).not.toMatch(/<img[^>]+data-block-id/);
  });

  it('clones target blocks with new IDs and source relationships', () => {
    const cloned = cloneBlocksForTranslation(
      '<h2>Heading</h2><p>Paragraph</p>'
    );
    const source = structuredBlocks(cloned.sourceHtml).blocks;
    const target = structuredBlocks(cloned.targetHtml, cloned.state).blocks;
    expect(source).toHaveLength(2);
    expect(target).toHaveLength(2);
    expect(target.map((block) => block.id)).not.toEqual(
      source.map((block) => block.id)
    );
    expect(target.map((block) => block.sourceBlockId)).toEqual(
      source.map((block) => block.id)
    );
    expect(target.every((block) => block.translationStatus === 'copied')).toBe(
      true
    );
  });

  it('keeps data block values and schema while giving the target block a new ID', () => {
    const values = {
      heading: 'Café "quote" & <tag>',
      link: { href: '/en/features', label: 'Explore' },
      tone: 'accent'
    };
    const html = serializeDataBlock({
      kind: 'call-to-action',
      schemaVersion: 1,
      values,
      blockId: 'source-cta'
    });
    const cloned = cloneBlocksForTranslation(html);
    const [sourceElement] = topLevelElements(cloned.sourceHtml);
    const [targetElement] = topLevelElements(cloned.targetHtml);

    expect(sourceElement!.attributes['data-block-id']).toBe('source-cta');
    expect(targetElement!.attributes['data-block-id']).not.toBe('source-cta');
    expect(targetElement!.attributes['data-block-data']).toBe(
      sourceElement!.attributes['data-block-data']
    );
    expect(readDataBlockAttributes(targetElement!.attributes)).toEqual({
      kind: 'call-to-action',
      schemaVersion: 1,
      values,
      blockId: targetElement!.attributes['data-block-id']
    });
  });

  it('keeps block identities through rich-text sanitization', () => {
    expect(
      sanitizeRichText(
        '<p data-block-id="078c97c0-c4de-4bac-aa42-d43294cb32ce">Safe</p>'
      )
    ).toContain('data-block-id="078c97c0-c4de-4bac-aa42-d43294cb32ce"');
  });

  it('keeps local media but removes remote images that the CSP cannot render', () => {
    const html = sanitizeRichText(
      '<p><img src="/media/asset-1" alt="Local"><img src="https://tracker.example/pixel.gif" alt="Remote"></p>'
    );
    expect(html).toContain('/media/asset-1');
    expect(html).not.toContain('tracker.example');
  });

  it('keeps accessible local video and code while removing remote video sources', () => {
    const html = sanitizeRichText(
      '<figure class="content-media" data-media-id="video-1" data-media-kind="video" data-aspect="16-9">' +
        '<a href="/media/video-1" data-lightbox-item="true" data-lightbox-kind="video" data-lightbox-captions-src="/media/captions-1" data-lightbox-captions-lang="en" data-lightbox-captions-label="English captions">' +
        '<video src="/media/video-1" aria-label="Workflow preview" controls playsinline><track kind="captions" src="/media/captions-1" srclang="en" label="English captions" default></video>' +
        '</a><figcaption>Preview</figcaption></figure>' +
        '<pre class="content-code-block" data-content-block="code" data-language="bash"><code class="language-bash">pnpm check</code></pre>' +
        '<video src="https://tracker.example/video.mp4" controls></video>'
    );
    expect(html).toContain('data-lightbox-kind="video"');
    expect(html).toContain('src="/media/video-1"');
    expect(html).toContain('src="/media/captions-1"');
    expect(html).toContain('data-lightbox-captions-src="/media/captions-1"');
    expect(html).toContain('<code class="language-bash">pnpm check</code>');
    expect(html).not.toContain('tracker.example');
  });

  it('removes remote caption sources from tracks and lightbox metadata', () => {
    const html = sanitizeRichText(
      '<a href="/media/video-1" data-lightbox-item="true" data-lightbox-captions-src="https://tracker.example/captions.vtt">' +
        '<video src="/media/video-1" aria-label="Preview"><track kind="captions" src="https://tracker.example/captions.vtt" srclang="en" label="Captions"></video></a>'
    );
    expect(html).not.toContain('tracker.example');
    expect(html).not.toContain('data-lightbox-captions-src');
    expect(html).not.toContain('<track');
  });

  it('drops out-of-range focal positioning styles', () => {
    const html = sanitizeRichText(
      '<img src="/media/image-1" alt="Preview" style="object-position:999% 50%">' +
        '<video src="/media/video-1" aria-label="Preview" style="object-position:50% 101%"></video>'
    );
    expect(html).not.toContain('object-position');
  });

  it('reads a data block id from its attribute, not from field text', () => {
    const html = sanitizeRichText(
      serializeDataBlock({
        kind: 'call-to-action',
        schemaVersion: 1,
        values: { heading: " data-block-id='spoof' data-content-block='x'" },
        blockId: 'real'
      })
    );
    const result = normalizeTopLevelBlockIds(html, () => 'generated');
    expect(result.ids).toEqual(['real']);
    expect(result.html).toBe(html);
    expect(structuredBlocks(html).blocks.map((block) => block.id)).toEqual([
      'real'
    ]);

    const missing = html.replace(' data-block-id="real"', '');
    const assigned = normalizeTopLevelBlockIds(missing, () => 'generated');
    expect(assigned.ids).toEqual(['generated']);
    expect(assigned.html).toContain("data-block-id='spoof'");
    expect(assigned.html.endsWith('data-block-id="generated"></section>')).toBe(
      true
    );
  });

  it('replaces decoded block ids when cloning blocks for translation', () => {
    const html = '<p data-block-id="a&amp;b">Text</p>';
    const cloned = cloneBlocksForTranslation(html);
    const [source] = structuredBlocks(cloned.sourceHtml).blocks;
    const [target] = structuredBlocks(cloned.targetHtml, cloned.state).blocks;

    expect(cloned.sourceHtml).toContain('data-block-id="a&amp;b"');
    expect(source?.id).toBe('a&b');
    expect(target?.id).not.toBe('a&b');
    expect(target?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(target?.sourceBlockId).toBe('a&b');
    expect(
      topLevelElements(cloned.targetHtml)[0]?.attributes['data-block-id']
    ).toBe(target?.id);
    expect(cloned.targetHtml).not.toContain('a&amp;b');
  });

  it('hashes ordinary blocks identically while stripping only real block-id tokens', () => {
    const oldBlockHash = (html: string) =>
      createHash('sha256')
        .update(
          html
            .normalize('NFC')
            .replace(/\sdata-block-id=(?:"[^"]*"|'[^']*')/gi, '')
            .replace(/\s+/g, ' ')
            .trim()
        )
        .digest('hex');
    const html =
      '<section data-block-id="outer"><p data-block-id="inner">Nested</p></section>' +
      '<ul data-block-id=\'list-1\'><li data-block-id="item-1">Item</li></ul>' +
      serializeDataBlock({
        kind: 'call-to-action',
        schemaVersion: 1,
        values: { heading: 'Hello' },
        blockId: 'cta-1'
      });

    expect(translationBlockHash(html)).toBe(oldBlockHash(html));
    const cloned = cloneBlocksForTranslation(html);
    for (const state of Object.values(cloned.state)) {
      if (state.sourceSnapshot) {
        expect(state.sourceHash).toBe(oldBlockHash(state.sourceSnapshot));
      }
    }
  });

  it('hashes changes inside data-block-data instead of stripping them as block ids', () => {
    const first = serializeDataBlock({
      kind: 'call-to-action',
      schemaVersion: 1,
      values: { heading: "Value data-block-id='one'" },
      blockId: 'same'
    });
    const second = serializeDataBlock({
      kind: 'call-to-action',
      schemaVersion: 1,
      values: { heading: "Value data-block-id='two'" },
      blockId: 'same'
    });

    expect(translationBlockHash(first)).not.toBe(translationBlockHash(second));
    const firstState = Object.values(cloneBlocksForTranslation(first).state);
    const secondState = Object.values(cloneBlocksForTranslation(second).state);
    expect(firstState[0]?.sourceHash).not.toBe(secondState[0]?.sourceHash);
  });
});
