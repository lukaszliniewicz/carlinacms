import type {
  BlockDefinition,
  BlockStructuralCapabilities
} from './cms-registry';

const flowStructure = {
  insert: true,
  remove: true,
  reorder: true,
  duplicate: true,
  children: 'none'
} as const satisfies BlockStructuralCapabilities;

const collectionStructure = {
  ...flowStructure,
  children: 'collection'
} as const satisfies BlockStructuralCapabilities;

const contentAuthoring = (
  content: string,
  constraints: readonly string[] = []
) =>
  ({
    configurable: true,
    fields: { content },
    constraints: ['Keep the data-block-id stable across edits.', ...constraints]
  }) as const;

/**
 * Presentation-neutral blocks that every CarlinaCMS implementation receives.
 *
 * Definitions describe content, translation, media, structure, and adapter
 * contracts. Their visual treatment remains entirely implementation-owned.
 */
export const builtInBlockKit = [
  {
    id: 'core.block.paragraph',
    moduleId: 'core',
    kind: 'paragraph',
    schemaVersion: 1,
    label: 'Paragraph',
    description: 'Plain body text.',
    managed: false,
    palette: { kind: 'paragraph', category: 'Text' },
    localizedFields: ['content'],
    mediaRoles: [],
    structuralCapabilities: flowStructure,
    adapters: {
      renderer: 'rich-text.html',
      editor: 'rich-text.inline'
    },
    markup: {
      tag: 'p',
      tags: { p: {} }
    },
    authoring: contentAuthoring(
      'Replace the example text while retaining one top-level paragraph.'
    ),
    translationGuidance: 'Translate the paragraph as one source-linked block.',
    agentGuidance:
      'Keep one top-level paragraph and preserve its stable block ID.'
  },
  {
    id: 'core.block.heading-2',
    moduleId: 'core',
    kind: 'heading-2',
    schemaVersion: 1,
    label: 'Heading 2',
    description: 'A page section heading.',
    managed: false,
    palette: { kind: 'heading2', category: 'Text' },
    localizedFields: ['content'],
    mediaRoles: [],
    structuralCapabilities: flowStructure,
    adapters: {
      renderer: 'rich-text.html',
      editor: 'rich-text.inline'
    },
    markup: {
      tag: 'h2',
      tags: { h2: { attributes: ['id'] } }
    },
    authoring: contentAuthoring(
      'Replace the heading text while retaining one H2 element.',
      ['Use H2 for page sections.']
    ),
    translationGuidance: 'Translate the section heading concisely.',
    agentGuidance: 'Use H2 for page sections and preserve its stable block ID.'
  },
  {
    id: 'core.block.heading-3',
    moduleId: 'core',
    kind: 'heading-3',
    schemaVersion: 1,
    label: 'Heading 3',
    description: 'A subsection heading within an H2 section.',
    managed: false,
    palette: { kind: 'heading3', category: 'Text' },
    localizedFields: ['content'],
    mediaRoles: [],
    structuralCapabilities: flowStructure,
    adapters: {
      renderer: 'rich-text.html',
      editor: 'rich-text.inline'
    },
    markup: {
      tag: 'h3',
      tags: { h3: { attributes: ['id'] } }
    },
    authoring: contentAuthoring(
      'Replace the heading text while retaining one H3 element.',
      ['Use H3 only within an H2 section.']
    ),
    translationGuidance: 'Translate the subsection heading concisely.',
    agentGuidance:
      'Use H3 only inside an H2 section and preserve its stable block ID.'
  },
  {
    id: 'core.block.bullet-list',
    moduleId: 'core',
    kind: 'bullet-list',
    schemaVersion: 1,
    label: 'Bulleted list',
    description: 'An unordered collection of related items.',
    managed: false,
    palette: { kind: 'bulletList', category: 'Text' },
    localizedFields: ['items.*.content'],
    mediaRoles: [],
    structuralCapabilities: collectionStructure,
    adapters: {
      renderer: 'rich-text.html',
      editor: 'rich-text.list'
    },
    markup: {
      tag: 'ul',
      tags: { ul: {}, li: {}, p: {} }
    },
    authoring: contentAuthoring(
      'Edit list-item paragraphs and add or remove list items.',
      ['Keep a single UL as the top-level element.']
    ),
    translationGuidance: 'Translate list items in their source order.',
    agentGuidance:
      'Keep a single UL root and preserve the top-level stable block ID.'
  },
  {
    id: 'core.block.ordered-list',
    moduleId: 'core',
    kind: 'ordered-list',
    schemaVersion: 1,
    label: 'Numbered list',
    description: 'An ordered sequence of steps or ranked items.',
    managed: false,
    palette: { kind: 'orderedList', category: 'Text' },
    localizedFields: ['items.*.content'],
    mediaRoles: [],
    structuralCapabilities: collectionStructure,
    adapters: {
      renderer: 'rich-text.html',
      editor: 'rich-text.list'
    },
    markup: {
      tag: 'ol',
      tags: { ol: {}, li: {}, p: {} }
    },
    authoring: contentAuthoring(
      'Edit list-item paragraphs and add or remove list items.',
      ['Keep a single OL as the top-level element.']
    ),
    translationGuidance:
      'Translate list items without changing their intended sequence.',
    agentGuidance:
      'Keep a single OL root and preserve the top-level stable block ID.'
  },
  {
    id: 'core.block.blockquote',
    moduleId: 'core',
    kind: 'blockquote',
    schemaVersion: 1,
    label: 'Blockquote',
    description: 'Quoted text within the page flow.',
    managed: false,
    palette: { kind: 'blockquote', category: 'Text' },
    localizedFields: ['content'],
    mediaRoles: [],
    structuralCapabilities: flowStructure,
    adapters: {
      renderer: 'rich-text.html',
      editor: 'rich-text.inline'
    },
    markup: {
      tag: 'blockquote',
      tags: { blockquote: {}, p: {} }
    },
    authoring: contentAuthoring(
      'Edit the quoted paragraph inside one blockquote element.'
    ),
    translationGuidance:
      'Translate faithfully and retain any attribution in the source.',
    agentGuidance:
      'Use a blockquote for quoted material, not visual indentation.'
  },
  {
    id: 'core.block.table',
    moduleId: 'core',
    kind: 'table',
    schemaVersion: 1,
    label: 'Table',
    description: 'Editable rows, columns, and header cells.',
    managed: false,
    palette: { kind: 'table', category: 'Feature' },
    localizedFields: ['rows.*.cells.*.content'],
    mediaRoles: [],
    structuralCapabilities: collectionStructure,
    adapters: {
      renderer: 'rich-text.html',
      editor: 'rich-text.table'
    },
    markup: {
      tag: 'table',
      tags: {
        table: {},
        tbody: {},
        thead: {},
        tfoot: {},
        tr: {},
        th: { attributes: ['colspan', 'rowspan'] },
        td: { attributes: ['colspan', 'rowspan'] },
        p: {}
      }
    },
    authoring: {
      configurable: true,
      fields: {
        cells:
          'Use TH for headers and TD for data cells; each cell may contain paragraph text.'
      },
      constraints: [
        'Keep a rectangular row and column structure.',
        'Use tables for tabular relationships, not visual layout.',
        'Keep the data-block-id stable across edits.'
      ]
    },
    translationGuidance:
      'Translate each cell without changing the table relationship.',
    agentGuidance:
      'Use semantic table headers and preserve a rectangular structure.'
  },
  {
    id: 'core.block.code',
    moduleId: 'core',
    kind: 'code',
    schemaVersion: 1,
    label: 'Code block',
    description: 'Preformatted code with an optional language identifier.',
    managed: false,
    palette: { kind: 'code', category: 'Text' },
    localizedFields: ['content'],
    mediaRoles: [],
    structuralCapabilities: flowStructure,
    adapters: {
      renderer: 'rich-text.code',
      editor: 'rich-text.code'
    },
    markup: {
      tag: 'pre',
      tags: {
        pre: {
          attributes: ['data-content-block', 'data-language'],
          classes: ['content-code-block']
        },
        code: { classPatterns: [/^language-[a-z0-9-]+$/] }
      }
    },
    authoring: {
      configurable: true,
      fields: {
        content: 'Put plain code text inside one PRE and CODE pair.',
        language:
          'Optionally set a lowercase safe data-language on PRE and matching language-* class on CODE.'
      },
      constraints: [
        'Do not put executable markup inside the code block.',
        'Keep data-content-block="code".',
        'Keep the data-block-id stable across edits.'
      ]
    },
    translationGuidance:
      'Preserve code exactly unless the source intentionally localizes comments or sample strings.',
    agentGuidance:
      'Escape markup as text, preserve whitespace, and use a safe language identifier.'
  },
  {
    id: 'core.block.mermaid',
    moduleId: 'core',
    kind: 'mermaid',
    schemaVersion: 1,
    label: 'Mermaid diagram',
    description:
      'An editable text-defined diagram rendered lazily by the implementation.',
    managed: false,
    palette: { kind: 'mermaid', category: 'Feature' },
    localizedFields: ['source', 'title', 'description', 'caption'],
    mediaRoles: [],
    structuralCapabilities: flowStructure,
    adapters: {
      renderer: 'rich-text.mermaid',
      editor: 'rich-text.mermaid'
    },
    markup: {
      tag: 'figure',
      classes: ['content-diagram'],
      tags: {
        figure: {
          attributes: [
            'data-content-block',
            'data-diagram-title',
            'data-diagram-description'
          ],
          classes: ['content-diagram']
        },
        pre: { classes: ['content-diagram-source'] },
        code: {},
        figcaption: {}
      }
    },
    authoring: {
      configurable: true,
      fields: {
        source:
          'Put the plain Mermaid definition inside PRE.content-diagram-source and CODE; do not store generated SVG.',
        title:
          'Set a concise localized accessible title in data-diagram-title.',
        description:
          'Set a localized description of the diagram meaning in data-diagram-description.',
        caption: 'Optionally add a visible localized FIGCAPTION.'
      },
      constraints: [
        'Use FIGURE.content-diagram with data-content-block="mermaid".',
        'Do not use Mermaid initialization directives or frontmatter configuration; implementations own security and presentation.',
        'Keep the Mermaid source under 20,000 characters and validate it before publication.',
        'Keep the data-block-id stable across edits.'
      ],
      workflow: [
        'Write or update the Mermaid definition as text.',
        'Add an accessible title and a description that communicates the relationship without relying on the visual.',
        'Localize diagram labels and accessibility text for every language variant.',
        'Validate the page before saving or publishing.'
      ]
    },
    translationGuidance:
      'Translate visible node labels, the accessible title and description, and the caption while preserving the intended topology unless the localized content requires a change.',
    agentGuidance:
      'Store Mermaid source rather than SVG, include localized accessibility metadata, and preserve the stable block ID.'
  },
  {
    id: 'core.block.address',
    moduleId: 'core',
    kind: 'address',
    schemaVersion: 1,
    label: 'Address',
    description: 'Semantic contact or location details.',
    managed: false,
    palette: { kind: 'address', category: 'Feature' },
    localizedFields: ['content'],
    mediaRoles: [],
    structuralCapabilities: flowStructure,
    adapters: {
      renderer: 'rich-text.html',
      editor: 'rich-text.inline'
    },
    markup: {
      tag: 'address',
      tags: { address: {} }
    },
    authoring: contentAuthoring(
      'Edit the contact details inside one address element.'
    ),
    translationGuidance: 'Translate labels but preserve factual address data.',
    agentGuidance: 'Use ADDRESS only for contact or location details.'
  },
  {
    id: 'core.block.highlight',
    moduleId: 'core',
    kind: 'highlight',
    schemaVersion: 1,
    label: 'Highlight',
    description: 'An accent message with an optional link.',
    managed: false,
    palette: { kind: 'highlight', category: 'Feature' },
    localizedFields: ['eyebrow', 'heading', 'text', 'link.label'],
    mediaRoles: [],
    structuralCapabilities: flowStructure,
    adapters: {
      renderer: 'rich-text.highlight',
      editor: 'rich-text.highlight'
    },
    markup: {
      tag: 'aside',
      classes: ['content-highlight'],
      tags: {
        aside: {
          attributes: [
            'data-content-block',
            'data-accent',
            'data-eyebrow',
            'data-heading',
            'data-text',
            'data-href',
            'data-label'
          ],
          classes: [
            'content-highlight',
            'accent-blue',
            'accent-yellow',
            'accent-soft'
          ]
        },
        span: { classes: ['highlight-kicker'] },
        h2: {},
        p: {},
        a: { classes: ['highlight-link'] }
      }
    },
    authoring: {
      configurable: true,
      fields: {
        accent:
          'Set data-accent to blue, yellow, or soft and retain the matching accent class.',
        eyebrow: 'Keep data-eyebrow and the visible highlight kicker aligned.',
        heading: 'Keep data-heading and the visible H2 text aligned.',
        text: 'Keep data-text and the visible paragraph text aligned.',
        link: 'Optionally set both data-href and data-label for a call-to-action link.'
      },
      constraints: [
        'Keep data-content-block="highlight".',
        'Use a safe internal path or HTTPS URL for the optional link.',
        'Keep the data-block-id stable across edits.'
      ]
    },
    translationGuidance:
      'Translate the eyebrow, heading, text, and link label.',
    agentGuidance: 'Keep mirrored data attributes and visible content aligned.'
  },
  {
    id: 'core.block.quote-card',
    moduleId: 'core',
    kind: 'quote',
    schemaVersion: 1,
    label: 'Quote card',
    description: 'A featured quotation with attribution.',
    managed: false,
    palette: { kind: 'quoteCard', category: 'Feature' },
    localizedFields: ['quote', 'attribution'],
    mediaRoles: [],
    structuralCapabilities: flowStructure,
    adapters: {
      renderer: 'rich-text.quote-card',
      editor: 'rich-text.quote-card'
    },
    markup: {
      tag: 'figure',
      classes: ['quote-card'],
      tags: {
        figure: {
          attributes: [
            'data-content-block',
            'data-accent',
            'data-quote',
            'data-attribution'
          ],
          classes: ['quote-card', 'accent-blue', 'accent-yellow', 'accent-soft']
        },
        blockquote: {},
        p: {},
        figcaption: {}
      }
    },
    authoring: {
      configurable: true,
      fields: {
        accent:
          'Set data-accent to blue, yellow, or soft and retain the matching accent class.',
        quote: 'Keep data-quote and the visible blockquote paragraph aligned.',
        attribution: 'Keep data-attribution and the visible figcaption aligned.'
      },
      constraints: [
        'Keep data-content-block="quote".',
        'Do not add quotation marks unless they are part of the source text.',
        'Keep the data-block-id stable across edits.'
      ]
    },
    translationGuidance: 'Translate the quotation and attribution faithfully.',
    agentGuidance: 'Keep mirrored data attributes and visible content aligned.'
  },
  {
    id: 'core.block.figure',
    moduleId: 'core',
    kind: 'figure',
    schemaVersion: 3,
    label: 'Media',
    description:
      'One media-library image or captioned video with an accessible label, caption, focal point, and reserved aspect ratio.',
    managed: false,
    palette: { kind: 'figure', category: 'Media' },
    localizedFields: [
      'alt',
      'caption',
      'captionsSrc',
      'captionsLocale',
      'captionsLabel'
    ],
    mediaRoles: [
      {
        path: 'mediaId',
        role: 'content',
        acceptedKinds: ['image', 'video'],
        altPath: 'alt',
        focalPoint: true
      }
    ],
    structuralCapabilities: flowStructure,
    adapters: {
      renderer: 'rich-text.figure',
      editor: 'rich-text.figure'
    },
    markup: {
      tag: 'figure',
      excludedClasses: ['quote-card', 'content-diagram'],
      tags: {
        figure: {
          attributes: [
            'data-media-id',
            'data-media-kind',
            'data-aspect',
            'data-focal-x',
            'data-focal-y'
          ],
          classes: ['content-media']
        },
        a: { classes: ['content-media-frame'] },
        img: {
          attributes: [
            'src',
            'alt',
            'width',
            'height',
            'loading',
            'decoding',
            'style'
          ]
        },
        video: {
          attributes: [
            'src',
            'poster',
            'width',
            'height',
            'controls',
            'preload',
            'playsinline',
            'aria-label',
            'style'
          ]
        },
        source: { attributes: ['src', 'type'] },
        track: { attributes: ['src', 'kind', 'srclang', 'label', 'default'] },
        figcaption: {}
      }
    },
    authoring: {
      configurable: true,
      fields: {
        media:
          'Set data-media-id and data-media-kind on the figure, then use the matching local /media/{mediaId} source on its IMG or VIDEO.',
        alt: 'Use meaningful localized alternative text for an image or an accessible label for a video. Empty text is valid only for a decorative image.',
        caption: 'Edit FIGCAPTION; it may be empty.',
        timedCaptions:
          'For video, add a local WebVTT TRACK with kind="captions", srclang, a localized label, and the default attribute. Mirror its values in the lightbox captions data attributes.',
        focalPoint:
          'Use focal coordinates from 0 to 100 and mirror them in IMG or VIDEO object-position.',
        aspect:
          'Set data-aspect to auto, 16-9, 4-3, 3-2, 1-1, or 9-16 so presentation can reserve space before loading.'
      },
      constraints: [
        'Use a media-library ID returned by {list_media}, {get_media}, {upload_media}, or {import_openverse_image}.',
        'Every video requires a WebVTT asset uploaded through {upload_media} before publication.',
        'Keep the figure data-block-id stable across edits.'
      ],
      workflow: [
        'Choose or import media first.',
        'Upload and attach localized WebVTT captions for video.',
        'Validate the page before saving.'
      ]
    },
    translationGuidance:
      'Localize image alternative text or the video accessible label, visible caption, WebVTT file, language, and track label.',
    agentGuidance:
      'Use registered media IDs and preserve accessibility and focal-point metadata.'
  },
  {
    id: 'core.block.gallery',
    moduleId: 'core',
    kind: 'gallery',
    schemaVersion: 3,
    label: 'Media gallery',
    description: 'A lightbox collection of media-library images and videos.',
    managed: false,
    palette: { kind: 'gallery', category: 'Media' },
    localizedFields: [
      'label',
      'items.*.alt',
      'items.*.caption',
      'items.*.captionsSrc',
      'items.*.captionsLocale',
      'items.*.captionsLabel'
    ],
    mediaRoles: [
      {
        path: 'items.*.mediaId',
        role: 'content',
        acceptedKinds: ['image', 'video'],
        altPath: 'items.*.alt',
        focalPoint: true
      }
    ],
    structuralCapabilities: collectionStructure,
    adapters: {
      renderer: 'rich-text.gallery',
      editor: 'rich-text.gallery'
    },
    markup: {
      tag: 'section',
      classes: ['content-gallery'],
      tags: {
        section: {
          attributes: ['aria-label', 'data-content-block'],
          classes: ['content-gallery']
        },
        figure: {
          attributes: [
            'data-media-id',
            'data-media-kind',
            'data-aspect',
            'data-focal-x',
            'data-focal-y',
            'data-more'
          ],
          classes: ['gallery-overflow']
        },
        a: {},
        img: {
          attributes: [
            'src',
            'alt',
            'width',
            'height',
            'loading',
            'decoding',
            'style'
          ]
        },
        video: {
          attributes: [
            'src',
            'poster',
            'width',
            'height',
            'controls',
            'preload',
            'playsinline',
            'aria-label',
            'style'
          ]
        },
        source: { attributes: ['src', 'type'] },
        track: { attributes: ['src', 'kind', 'srclang', 'label', 'default'] },
        figcaption: {}
      }
    },
    authoring: {
      configurable: true,
      fields: {
        label: 'Set aria-label to a localized gallery description.',
        items:
          'Add child FIGURE elements with data-media-id and focal coordinates.',
        image:
          'Use an anchor to "/media/{mediaId}" with data-lightbox-item="true" and data-lightbox-kind around an IMG or VIDEO preview using the same media URL.',
        caption:
          'Keep data-lightbox-caption and visible FIGCAPTION text aligned.',
        timedCaptions:
          'Every video item needs a local WebVTT captions TRACK whose source, language, and localized label are mirrored in the lightbox captions data attributes.'
      },
      constraints: [
        'Use media IDs returned by {list_media}, {get_media}, {upload_media}, or {import_openverse_image}.',
        'Upload a localized WebVTT asset for every video item before publication.',
        'Keep focal coordinates from 0 to 100.',
        'Keep data-content-block="gallery".',
        'Keep the data-block-id stable across edits.'
      ],
      workflow: [
        'Choose or import media first.',
        'Supply localized alternative text for every non-decorative image.',
        'Supply a localized accessible label and WebVTT captions for every video.',
        'Validate the page before saving.'
      ]
    },
    translationGuidance:
      'Localize the gallery label, image alternative text, visible captions, and video caption tracks.',
    agentGuidance:
      'Use registered media IDs and retain the gallery lightbox contract.'
  }
] as const satisfies readonly BlockDefinition[];

export type BuiltInBlockDefinition = (typeof builtInBlockKit)[number];

export type BuiltInBlockPaletteKind = BuiltInBlockDefinition['palette']['kind'];

export function builtInBlockByPaletteKind(
  kind: string
): BuiltInBlockDefinition | undefined {
  return builtInBlockKit.find((block) => block.palette.kind === kind);
}
