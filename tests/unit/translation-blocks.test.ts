import { describe, expect, it } from 'vitest';
import {
  cloneBlocksForTranslation,
  normalizeTopLevelBlockIds,
  structuredBlocks
} from '@carlinacms/sveltekit/server/content/block-ids';
import { sanitizeRichText } from '@carlinacms/sveltekit/server/content/sanitize';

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
});
