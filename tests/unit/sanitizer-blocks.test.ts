import { describe, expect, it } from 'vitest';
import {
  readDataBlockAttributes,
  serializeDataBlock
} from '@carlinacms/core/data-blocks';
import { topLevelElements } from '@carlinacms/core/block-markup';
import {
  sanitizeRichText,
  sanitizerConfig
} from '@carlinacms/sveltekit/server/content/sanitize';

const previousAllowedTags = [
  'p',
  'h2',
  'h3',
  'strong',
  'em',
  'a',
  'ul',
  'ol',
  'li',
  'blockquote',
  'figure',
  'figcaption',
  'img',
  'video',
  'source',
  'track',
  'span',
  'cite',
  'address',
  'aside',
  'section',
  'br',
  'pre',
  'code',
  'kbd',
  'samp',
  'table',
  'tbody',
  'thead',
  'tfoot',
  'tr',
  'th',
  'td'
];

const previousAllowedAttributes: Record<string, string[]> = {
  a: [
    'href',
    'hreflang',
    'rel',
    'aria-label',
    'data-lightbox-item',
    'data-lightbox-caption',
    'data-lightbox-kind',
    'data-lightbox-group',
    'data-lightbox-captions-src',
    'data-lightbox-captions-lang',
    'data-lightbox-captions-label'
  ],
  h2: ['id'],
  h3: ['id'],
  img: ['src', 'alt', 'width', 'height', 'loading', 'decoding', 'style'],
  video: [
    'src',
    'poster',
    'width',
    'height',
    'controls',
    'preload',
    'playsinline',
    'aria-label',
    'style'
  ],
  source: ['src', 'type'],
  track: ['src', 'kind', 'srclang', 'label', 'default'],
  // `data-content-block` is newer: the kit's own editor and guidance use it.
  pre: ['data-content-block', 'data-language'],
  span: ['lang'],
  aside: [
    'data-content-block',
    'data-accent',
    'data-eyebrow',
    'data-heading',
    'data-text',
    'data-href',
    'data-label'
  ],
  section: [
    'aria-label',
    'data-content-block',
    'data-label',
    'data-block-schema',
    'data-block-data'
  ],
  figure: [
    'data-content-block',
    'data-accent',
    'data-quote',
    'data-attribution',
    'data-media-id',
    'data-media-kind',
    'data-aspect',
    'data-focal-x',
    'data-focal-y',
    'data-more',
    'data-diagram-title',
    'data-diagram-description'
  ],
  th: ['colspan', 'rowspan'],
  td: ['colspan', 'rowspan'],
  '*': ['class', 'data-block-id']
};

const previousClassNames = [
  'timeline',
  'content-highlight',
  'content-code-block',
  'content-media',
  'content-media-frame',
  'content-diagram',
  'content-diagram-source',
  'accent-blue',
  'accent-yellow',
  'accent-soft',
  'highlight-kicker',
  'highlight-link',
  'quote-card',
  'content-gallery',
  'gallery-overflow',
  'dynamic-content-block',
  'data-content-block'
];

const previousClassPatterns = {
  '*': ['/^content-block-[a-z0-9-]+$/'],
  code: ['/^language-[a-z0-9-]+$/']
};

describe('sanitiser configuration derived from the block kit', () => {
  it('matches the previous literal allow lists plus the data block additions', () => {
    expect([...new Set(sanitizerConfig.allowedTags)].sort()).toEqual(
      [...new Set(previousAllowedTags)].sort()
    );
    expect(Object.keys(sanitizerConfig.allowedAttributes).sort()).toEqual(
      Object.keys(previousAllowedAttributes).sort()
    );
    for (const [tag, names] of Object.entries(previousAllowedAttributes)) {
      expect(
        [...new Set(sanitizerConfig.allowedAttributes[tag] ?? [])].sort(),
        tag
      ).toEqual([...new Set(names)].sort());
    }

    const classNames: string[] = [];
    const patterns: Record<string, string[]> = {};
    for (const [tag, entries] of Object.entries(
      sanitizerConfig.allowedClasses
    )) {
      for (const entry of entries) {
        if (typeof entry === 'string') {
          if (tag === '*') classNames.push(entry);
        } else {
          (patterns[tag] ??= []).push(entry.toString());
        }
      }
    }
    expect([...new Set(classNames)].sort()).toEqual(
      [...new Set(previousClassNames)].sort()
    );
    expect(Object.keys(patterns).sort()).toEqual(
      Object.keys(previousClassPatterns).sort()
    );
    for (const [tag, expected] of Object.entries(previousClassPatterns)) {
      expect([...new Set(patterns[tag] ?? [])].sort(), tag).toEqual(
        [...new Set(expected)].sort()
      );
    }
  });

  it('keeps a data block byte-for-byte through sanitising and reads its values back', () => {
    const values = {
      heading: 'Café "quotes" & <brackets> – Łódź',
      text: 'Line one & line two',
      link: { href: '/en/features?x=1&y=2', label: 'Explore & learn' }
    };
    const html = serializeDataBlock({
      kind: 'call-to-action',
      schemaVersion: 1,
      values,
      blockId: 'cta-1'
    });

    const sanitized = sanitizeRichText(html);
    expect(sanitized).toBe(html);
    expect(sanitized).toContain('data-block-schema="1"');

    const [element] = topLevelElements(sanitized);
    expect(readDataBlockAttributes(element!.attributes)).toEqual({
      kind: 'call-to-action',
      schemaVersion: 1,
      values,
      blockId: 'cta-1'
    });
  });
});
