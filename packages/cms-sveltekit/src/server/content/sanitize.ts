import sanitizeHtml from 'sanitize-html';
import type { TranslationBlockState } from '@carlinacms/core/content-types';

const allowedTags = [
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

const focalPositionPattern = /^(?:100|[1-9]?\d)%\s+(?:100|[1-9]?\d)%$/;

export const isLocalMediaSource = (value: string | undefined) =>
  Boolean(value?.startsWith('/') && !value.startsWith('//'));
/**
 * @deprecated Use isLocalMediaSource for mixed image/video content.
 * @alias isLocalMediaSource
 */
export const isLocalImageSource = isLocalMediaSource;

const sanitizedHeadingAttributes = (attrs: Record<string, string>) => {
  if (!attrs.id || /^[a-z0-9][a-z0-9_-]{0,99}$/i.test(attrs.id)) {
    return attrs;
  }
  const { id: _invalidId, ...safe } = attrs;
  return safe;
};

export function sanitizeRichText(html: string): string {
  return sanitizeHtml(html.normalize('NFC'), {
    allowedTags,
    allowedAttributes: {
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
      pre: ['data-language'],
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
      section: ['aria-label', 'data-content-block', 'data-label'],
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
    },
    allowedClasses: {
      '*': [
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
        /^content-block-[a-z0-9-]+$/
      ],
      code: [/^language-[a-z0-9-]+$/]
    },
    allowedStyles: {
      img: { 'object-position': [focalPositionPattern] },
      video: { 'object-position': [focalPositionPattern] }
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: { img: [], video: [], source: [], track: [] },
    allowProtocolRelative: false,
    transformTags: {
      a: (_name, attrs) => {
        const safeAttrs = { ...attrs };
        if (
          safeAttrs['data-lightbox-captions-src'] &&
          !isLocalMediaSource(safeAttrs['data-lightbox-captions-src'])
        ) {
          delete safeAttrs['data-lightbox-captions-src'];
        }
        return {
          tagName: 'a',
          attribs: safeAttrs.href?.startsWith('http')
            ? { ...safeAttrs, rel: 'noopener noreferrer' }
            : safeAttrs
        };
      },
      h2: (_name, attrs) => ({
        tagName: 'h2',
        attribs: sanitizedHeadingAttributes(attrs)
      }),
      h3: (_name, attrs) => ({
        tagName: 'h3',
        attribs: sanitizedHeadingAttributes(attrs)
      })
    },
    exclusiveFilter(frame) {
      return (
        frame.tag === 'iframe' ||
        frame.tag === 'script' ||
        frame.tag === 'style' ||
        (frame.tag === 'img' && !isLocalMediaSource(frame.attribs.src)) ||
        (frame.tag === 'video' &&
          (!isLocalMediaSource(frame.attribs.src) ||
            Boolean(
              frame.attribs.poster && !isLocalMediaSource(frame.attribs.poster)
            ))) ||
        (frame.tag === 'source' && !isLocalMediaSource(frame.attribs.src)) ||
        (frame.tag === 'track' && !isLocalMediaSource(frame.attribs.src))
      );
    }
  });
}

export function sanitizeTranslationBlockState(
  state: TranslationBlockState
): TranslationBlockState {
  return Object.fromEntries(
    Object.entries(state).map(
      ([targetBlockId, unit]) =>
        [
          targetBlockId,
          typeof unit.sourceSnapshot === 'string'
            ? { ...unit, sourceSnapshot: sanitizeRichText(unit.sourceSnapshot) }
            : { ...unit }
        ] as const
    )
  );
}

export function plainText(html: string): string {
  return sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} })
    .replace(/\s+/g, ' ')
    .trim();
}
