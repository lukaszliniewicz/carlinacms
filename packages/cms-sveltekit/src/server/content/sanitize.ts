import sanitizeHtml from 'sanitize-html';
import type { TranslationBlockState } from '@carlinacms/core/content-types';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import { builtInBlockKit } from '@carlinacms/core/block-kit';
import { layoutTags } from '@carlinacms/core/block-markup';
import type { BlockDefinition } from '@carlinacms/core/cms-registry';

/**
 * Sanitising configuration for stored rich text. Block markup comes from the
 * declarations of the registered blocks, the built-in kit always among them;
 * the explicit lists below cover inline marks, the lightbox anchor attributes
 * and engine-owned managed and data block sections.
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
    for (const name of markup.classes ?? []) addClass(markup.tag, name);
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

/** The configuration of the built-in block kit alone. */
export const sanitizerConfig = sanitizerMarkupConfig();

type BlockMarkup = readonly Pick<BlockDefinition, 'markup'>[];
type MarkupConfigs = {
  /** What a save may bring in. */
  readonly submitted: SanitizerMarkupConfig;
  /** What HTML the site already stores keeps: see sanitizeStoredRichText. */
  readonly stored: SanitizerMarkupConfig;
};

const markupConfigs = (submitted: SanitizerMarkupConfig): MarkupConfigs => ({
  submitted,
  stored: {
    ...submitted,
    allowedTags: [...new Set([...submitted.allowedTags, ...layoutTags])],
    // Without a list for a tag, every class name on it is kept.
    allowedClasses: {}
  }
});

const builtInMarkup = markupConfigs(sanitizerConfig);
const configuredMarkup = new WeakMap<BlockMarkup, MarkupConfigs>();

/** The markup of the site's registered blocks, or of the built-in kit. */
function activeMarkup(): MarkupConfigs {
  let blocks: BlockMarkup | undefined;
  try {
    blocks = getConfiguredCmsRegistry().blocks;
  } catch {
    // No configured application, as in a standalone script.
  }
  if (!blocks) return builtInMarkup;
  let configs = configuredMarkup.get(blocks);
  if (!configs) {
    configs = markupConfigs(
      sanitizerMarkupConfig([...builtInBlockKit, ...blocks])
    );
    configuredMarkup.set(blocks, configs);
  }
  return configs;
}

const focalPositionPattern = /^(?:100|[1-9]?\d)%\s+(?:100|[1-9]?\d)%$/;

export const isLocalMediaSource = (value: string | undefined) =>
  Boolean(value?.startsWith('/') && !value.startsWith('//'));

const sanitizedHeadingAttributes = (attrs: Record<string, string>) => {
  if (!attrs.id || /^[a-z0-9][a-z0-9_-]{0,99}$/i.test(attrs.id)) {
    return attrs;
  }
  const { id: _invalidId, ...safe } = attrs;
  return safe;
};

/**
 * Cleans HTML a caller submitted: only markup that a registered block
 * declares comes through.
 */
export function sanitizeRichText(html: string): string {
  return cleanUp(html, activeMarkup().submitted);
}

/**
 * Cleans HTML the site already stores, such as a published snapshot. It is as
 * strict as `sanitizeRichText` about scripts, addresses and attributes, and
 * also keeps layout elements and class names no registered block declares:
 * they are on the page already, so keeping them lets in nothing new.
 */
export function sanitizeStoredRichText(html: string): string {
  return cleanUp(html, activeMarkup().stored);
}

/** Browsers send form text with CRLF, which HTML reads as LF. */
const normalizedText = (html: string) =>
  html.normalize('NFC').replace(/\r\n?/gu, '\n');

const iframeStart = /<iframe(?=[\s/>])((?:[^<>"']|"[^"]*"|'[^']*')*?)\/?>/giu;

/**
 * HTML written the way the sanitiser writes it with nothing taken out, so
 * the text before and after a clean-up can be compared. Never store it.
 */
export function canonicalRichText(html: string): string {
  // The clean-up drops an iframe and reads on after its start tag; allowed,
  // it would hide everything up to its end tag as text.
  const source = normalizedText(html)
    .replace(iframeStart, '<dropped-iframe$1></dropped-iframe>')
    .replace(/<\/iframe\s*>/giu, '');
  return (
    sanitizeHtml(source, {
      allowedTags: false,
      allowedAttributes: false,
      allowVulnerableTags: true,
      allowedSchemesAppliedToAttributes: [],
      parseStyleAttributes: false
    })
      .replace(/(<\/?)dropped-iframe\b/gu, '$1iframe')
      // Code is not markup: a `<` in it would be read as a tag.
      .replace(/(<(script|style)(?=[\s>])[^<>]*>)[^]*?(<\/\2>)/gi, '$1$3')
  );
}

function cleanUp(html: string, markup: SanitizerMarkupConfig): string {
  return sanitizeHtml(normalizedText(html), {
    allowedTags: [...markup.allowedTags],
    allowedAttributes: Object.fromEntries(
      Object.entries(markup.allowedAttributes).map(([tag, names]) => [
        tag,
        [...names]
      ])
    ),
    allowedClasses: Object.fromEntries(
      Object.entries(markup.allowedClasses).map(([tag, values]) => [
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
