import sanitizeHtml from 'sanitize-html';
import type { TranslationBlockState } from '@carlinacms/core/content-types';
import { builtInBlockKit } from '@carlinacms/core/block-kit';
import type { BlockDefinition } from '@carlinacms/core/cms-registry';

/**
 * Sanitising configuration for stored rich text. Block markup comes from the
 * built-in block kit declarations; the explicit lists below cover inline
 * marks, the lightbox anchor attributes and engine-owned managed and data
 * block sections.
 */
export type SanitizerMarkupConfig = {
  readonly allowedTags: readonly string[];
  readonly allowedAttributes: Readonly<Record<string, readonly string[]>>;
  readonly allowedClasses: Readonly<
    Record<string, readonly (string | RegExp)[]>
  >;
};

const inlineMarkupTags = [
  'strong',
  'em',
  'a',
  'span',
  'br',
  'code',
  'kbd',
  'samp',
  'cite'
] as const;

const inlineMarkupAttributes: Readonly<Record<string, readonly string[]>> = {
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
  span: ['lang'],
  '*': ['class', 'data-block-id']
};

const engineMarkup = {
  tags: ['section'],
  attributes: {
    section: [
      'aria-label',
      'data-content-block',
      'data-label',
      'data-block-schema',
      'data-block-data'
    ]
  },
  classes: {
    '*': [
      'timeline',
      'dynamic-content-block',
      'data-content-block',
      /^content-block-[a-z0-9-]+$/
    ]
  }
} satisfies {
  tags: readonly string[];
  attributes: Readonly<Record<string, readonly string[]>>;
  classes: Readonly<Record<string, readonly (string | RegExp)[]>>;
};

export function sanitizerMarkupConfig(
  blocks: readonly Pick<BlockDefinition, 'markup'>[] = builtInBlockKit
): SanitizerMarkupConfig {
  const tags: string[] = [];
  const attributes: Record<string, string[]> = {};
  const classes: Record<string, (string | RegExp)[]> = {};
  const addTag = (tag: string) => {
    if (!tags.includes(tag)) tags.push(tag);
  };
  const addAttribute = (tag: string, name: string) => {
    const list = (attributes[tag] ??= []);
    if (!list.includes(name)) list.push(name);
  };
  const addClass = (tag: string, value: string | RegExp) => {
    const list = (classes[tag] ??= []);
    if (typeof value === 'string') {
      if (!list.includes(value)) list.push(value);
      return;
    }
    if (
      !list.some(
        (entry) =>
          entry instanceof RegExp && entry.toString() === value.toString()
      )
    ) {
      list.push(value);
    }
  };

  for (const tag of inlineMarkupTags) addTag(tag);
  for (const [tag, names] of Object.entries(inlineMarkupAttributes)) {
    for (const name of names) addAttribute(tag, name);
  }
  for (const tag of engineMarkup.tags) addTag(tag);
  for (const [tag, names] of Object.entries(engineMarkup.attributes)) {
    for (const name of names) addAttribute(tag, name);
  }
  for (const [tag, values] of Object.entries(engineMarkup.classes)) {
    for (const value of values) addClass(tag, value);
  }
  for (const block of blocks) {
    const markup = block.markup;
    if (!markup) continue;
    addTag(markup.tag);
    for (const [tag, definition] of Object.entries(markup.tags)) {
      addTag(tag);
      for (const name of definition.attributes ?? []) addAttribute(tag, name);
      for (const name of definition.classes ?? []) addClass('*', name);
      for (const pattern of definition.classPatterns ?? []) {
        addClass(tag, pattern);
      }
    }
  }
  return Object.freeze({
    allowedTags: Object.freeze(tags),
    allowedAttributes: Object.freeze(
      Object.fromEntries(
        Object.entries(attributes).map(([tag, names]) => [
          tag,
          Object.freeze([...names])
        ])
      )
    ),
    allowedClasses: Object.freeze(
      Object.fromEntries(
        Object.entries(classes).map(([tag, values]) => [
          tag,
          Object.freeze([...values])
        ])
      )
    )
  });
}

export const sanitizerConfig = sanitizerMarkupConfig();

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
    allowedTags: [...sanitizerConfig.allowedTags],
    allowedAttributes: Object.fromEntries(
      Object.entries(sanitizerConfig.allowedAttributes).map(([tag, names]) => [
        tag,
        [...names]
      ])
    ),
    allowedClasses: Object.fromEntries(
      Object.entries(sanitizerConfig.allowedClasses).map(([tag, values]) => [
        tag,
        [...values]
      ])
    ),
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
