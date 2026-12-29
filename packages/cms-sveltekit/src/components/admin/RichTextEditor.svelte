<script lang="ts">
  import { SvelteSet } from 'svelte/reactivity';
  import {
    getAllContexts,
    mount as mountComponent,
    onMount,
    tick,
    untrack,
    unmount
  } from 'svelte';
  import {
    ArrowDown,
    ArrowUp,
    Bold,
    Copy,
    Ellipsis,
    GripVertical,
    Heading2,
    Heading3,
    Columns3,
    Italic,
    Languages,
    Link,
    List,
    ListOrdered,
    ListPlus,
    ListX,
    PanelTop,
    Pencil,
    Pilcrow,
    Plus,
    Quote,
    Redo2,
    Save,
    Trash2,
    Undo2
  } from '@lucide/svelte';
  import {
    Fragment,
    Schema,
    Slice,
    DOMParser as ProseMirrorDOMParser,
    DOMSerializer,
    type MarkType,
    type Node as ProseMirrorNode
  } from 'prosemirror-model';
  import {
    EditorState,
    NodeSelection,
    Plugin,
    TextSelection,
    type Transaction
  } from 'prosemirror-state';
  import { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
  import {
    addListNodes,
    splitListItem,
    wrapInList
  } from 'prosemirror-schema-list';
  import {
    baseKeymap,
    setBlockType,
    toggleMark,
    wrapIn
  } from 'prosemirror-commands';
  import { closeHistory, history, redo, undo } from 'prosemirror-history';
  import { keymap } from 'prosemirror-keymap';
  import {
    addColumnAfter,
    addRowAfter,
    deleteColumn,
    deleteRow,
    goToNextCell,
    isInTable,
    tableEditing,
    tableNodes,
    toggleHeaderRow
  } from 'prosemirror-tables';
  import type {
    LocaleCode,
    TranslationBlockState
  } from '@carlinacms/core/content-types';
  import { basicSchema } from '@carlinacms/sveltekit/editor/basic-schema';
  import { addBlockIdentity } from '@carlinacms/sveltekit/editor/block-identity';
  import { dataBlockSummary } from '@carlinacms/sveltekit/editor/data-block-summary';
  import { createEditorId } from '@carlinacms/sveltekit/editor/id';
  import {
    blocksHtml,
    keptBlockPreview,
    keptBlockSpec,
    loadedBlocks,
    sealUnknownBlocks
  } from '@carlinacms/sveltekit/editor/kept-blocks';
  import { selectedTextRange } from '@carlinacms/sveltekit/editor/selected-text';
  import {
    duplicateTopLevelBlock,
    insertionPoint,
    moveTopLevelBlock,
    moveTopLevelBlockTo,
    topLevelBlockAt as findTopLevelBlock
  } from '@carlinacms/sveltekit/editor/block-transactions';
  import {
    BLOCK_PALETTE_MIME,
    paletteElements,
    type PaletteBlockKind
  } from '@carlinacms/sveltekit/editor/block-catalog';
  import ElementPalette from './ElementPalette.svelte';
  import DataBlockDialog from './DataBlockDialog.svelte';
  import {
    DATA_BLOCK_CLASS,
    initialDataBlockValues,
    isDataBlock,
    readDataBlockAttributes,
    type DataBlockDefinition
  } from '@carlinacms/core/data-blocks';
  import type { BlockDefinition } from '@carlinacms/core/cms-registry';
  import {
    dataBlockComponent,
    dataBlockRendering
  } from '@carlinacms/sveltekit/content/data-block-rendering';
  import { currentInterfaceLanguage } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { dataBlockText } from './data-block.text';
  import DocxImportDialog from './DocxImportDialog.svelte';
  import EditorDialog from './EditorDialog.svelte';
  import LanguageMarkDialog from './LanguageMarkDialog.svelte';
  import LinkDialog from './LinkDialog.svelte';
  import MediaPicker, { type MediaPickerAsset } from './MediaPicker.svelte';
  import MermaidPreview from './MermaidPreview.svelte';
  import { fallbackLocaleMessages } from '@carlinacms/sveltekit/i18n/messages';
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { blockPaletteText } from './block-palette.text';
  import { richTextText } from './rich-text.text';

  const t = useInterfaceText(richTextText);
  const tc = useInterfaceText(commonText);
  const tp = useInterfaceText(blockPaletteText);
  const td = useInterfaceText(dataBlockText);
  const rendering = dataBlockRendering();
  // Block previews mount outside this component's tree; they keep its
  // contexts (interface language, theme) as if they were rendered inside it.
  const editorContexts = getAllContexts();
  const format = useInterfaceFormat();

  type Accent = 'blue' | 'yellow' | 'soft';
  type MediaKind = 'image' | 'video';
  type MediaAspect = 'auto' | '16-9' | '4-3' | '3-2' | '1-1' | '9-16';
  type GalleryItem = {
    id: string;
    src: string;
    alt: string;
    caption: string;
    focalX: number;
    focalY: number;
    kind: MediaKind;
    aspect: MediaAspect;
    width?: number | null;
    height?: number | null;
    captionsSrc?: string;
    captionsLocale?: string;
    captionsLabel?: string;
  };
  type DynamicBlock = { kind: string; label: string; description?: string };
  type ManagedBlockRenderer = (
    block: DynamicBlock,
    target: HTMLElement
  ) => void | (() => void);
  type InsertionTarget = { index: number; side: 'above' | 'below' };

  /* eslint-disable prefer-const -- Read-only and writable bindable props share one reactive declaration. */
  let {
    value,
    name = 'bodyHtml',
    locale = 'en',
    onchange,
    variant = 'page',
    dynamicBlock,
    dynamicBlocks,
    managedBlockRenderer,
    translationBlockState,
    submitValue = true,
    openBlockDialogOnMount = false,
    onblockdialogclose,
    ariaLabel,
    ariaDescribedBy,
    textOnly = false,
    readonly = false,
    placeholder,
    onblockremove,
    dataBlocks,
    allowedBlocks,
    paletteOpen = $bindable(false)
  }: {
    value: string;
    name?: string;
    locale?: LocaleCode;
    onchange?: (html: string) => void;
    variant?: 'page' | 'compact' | 'inline' | 'translation';
    dynamicBlock?: DynamicBlock;
    dynamicBlocks?: DynamicBlock[];
    managedBlockRenderer?: ManagedBlockRenderer;
    translationBlockState?: TranslationBlockState;
    submitValue?: boolean;
    openBlockDialogOnMount?: boolean;
    onblockdialogclose?: (saved: boolean) => void;
    ariaLabel?: string;
    /** Ids of messages that describe the editor, such as a field error. */
    ariaDescribedBy?: string;
    /** Offers text elements only, as the compact variant does. */
    textOnly?: boolean;
    /** Shows the content without editing it, keeping the editor's state. */
    readonly?: boolean;
    /** Shown while the body is empty; defaults to the catalogue wording. */
    placeholder?: string;
    /**
     * Offers to take back a block removed from the block toolbar. Without
     * it the inline variant asks before removing.
     */
    onblockremove?: (message: string, undo: () => void) => void;
    /**
     * Data blocks editors may place. Without it the editor offers the
     * blocks of the site's data block rendering context, if any.
     */
    dataBlocks?: readonly BlockDefinition[];
    /**
     * Persisted block kinds this field allows, from the page kind's editor
     * profile or a rich-text field. Unset allows every registered block.
     */
    allowedBlocks?: readonly string[];
    paletteOpen?: boolean;
  } = $props();
  /* eslint-enable prefer-const */
  const editorMessages = $derived(fallbackLocaleMessages(locale));
  const defaultCaptionsLabel = $derived(
    locale === 'de' ? 'Untertitel' : locale === 'pl' ? 'Napisy' : 'Captions'
  );
  let mount: HTMLDivElement;
  let editorSurface: HTMLDivElement;
  let hidden: HTMLTextAreaElement;
  let view: EditorView;
  let dialog = $state<
    'figure' | 'highlight' | 'quote' | 'gallery' | 'mermaid' | null
  >(null);
  let docxDialog = $state(false);
  let docxNotice = $state('');
  let editingRange = $state<{ from: number; to: number } | null>(null);
  let highlight = $state({
    accent: 'blue' as Accent,
    eyebrow: '',
    heading: '',
    text: '',
    href: '',
    label: ''
  });
  let quoteCard = $state({
    accent: 'yellow' as Accent,
    quote: '',
    attribution: ''
  });
  let mermaid = $state({
    source: 'flowchart LR\n  A[Start] --> B[Finish]',
    title: '',
    description: '',
    caption: ''
  });
  let mermaidValid = $state(false);
  let mermaidMessage = $state('');
  const mermaidValidityChanged = (valid: boolean, message: string) => {
    mermaidValid = valid;
    mermaidMessage = message;
  };
  let galleryLabel = $state('Photo gallery');
  let galleryItems = $state<GalleryItem[]>([]);
  let figureItem = $state<GalleryItem | null>(null);
  const visualMimeTypes = [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/avif',
    'video/mp4',
    'video/webm'
  ] as const;
  const captionMimeTypes = ['text/vtt'] as const;
  const mediaIdFromSource = (value: string | undefined) =>
    value?.match(/^\/media\/([^/?#]+)/)?.[1];
  let blockState = $state({ index: 0, count: 0, label: tp('paragraphLabel') });
  let tableActive = $state(false);
  const availableDynamicBlocks = $derived(
    dynamicBlocks?.length ? dynamicBlocks : dynamicBlock ? [dynamicBlock] : []
  );
  // Text-only and compact fields hold text, never a data block.
  const availableDataBlocks = $derived(
    textOnly || variant === 'compact'
      ? []
      : (dataBlocks ?? []).filter(isDataBlock)
  );
  const dataBlockDefinition = (kind: string) =>
    availableDataBlocks.find((block) => block.kind === kind);
  const dataBlockLabel = (definition: BlockDefinition) =>
    definition.labels?.[currentInterfaceLanguage()] || definition.label;
  let dataDialog = $state<{
    definition: DataBlockDefinition;
    values: Record<string, unknown>;
    editing: boolean;
  } | null>(null);
  const availablePaletteElements = $derived(
    paletteElements(
      [...availableDynamicBlocks, ...availableDataBlocks],
      allowedBlocks
    ).filter(
      (element) =>
        (variant !== 'compact' && !textOnly) || element.category === 'Text'
    )
  );
  const inline = $derived(variant === 'inline');
  const translation = $derived(variant === 'translation');
  const contextualFormatting = $derived(inline || translation);
  let presentDynamicBlocks = $state<string[]>([]);
  let insertionTarget = $state<InsertionTarget | null>(null);
  let activeBlock = $state({
    index: 0,
    count: 0,
    label: tp('paragraphLabel'),
    type: 'paragraph',
    editable: false,
    duplicable: true
  });
  let blockToolbarVisible = $state(false);
  let blockToolbarTop = $state(0);
  let blockToolbarRight = $state(0);
  let blockToolbarElement = $state<HTMLElement | null>(null);
  let moreOpen = $state(false);
  let textMoreOpen = $state(false);
  let textToolbar = $state({ visible: false, top: 0, left: 0 });
  // Starts unset so the first sync marks an initially empty body too.
  let editorEmpty = $state(false);
  let textFormattingAvailable = $state(false);
  let textToolbarElement = $state<HTMLElement | null>(null);
  // A preview stops editing and hides the controls; the document, its undo
  // history and the selection stay as they were.
  $effect(() => {
    const locked = readonly;
    untrack(() => {
      view?.setProps({});
      if (!locked) return;
      blockToolbarVisible = false;
      textToolbar = { ...textToolbar, visible: false };
      textMoreOpen = false;
      moreOpen = false;
      paletteOpen = false;
    });
  });
  let rememberedTextSelection: { from: number; to: number } | null = null;
  let draggingBlockIndex: number | null = null;
  let draggingPaletteKind = $state<PaletteBlockKind | null>(null);
  let paletteGuide = $state<{
    top: number;
    left: number;
    width: number;
  } | null>(null);
  let dialogFromMount = false;
  const disabledPaletteKinds = $derived(
    availableDynamicBlocks
      .filter((block) => presentDynamicBlocks.includes(block.kind))
      .map((block) => `managed:${block.kind}` as PaletteBlockKind)
  );

  const parseGalleryItems = (element: HTMLElement): GalleryItem[] =>
    [...element.querySelectorAll('figure')].map((figure, index) => {
      const image = figure.querySelector('img');
      const video = figure.querySelector('video');
      const media = image ?? video;
      const captions = video?.querySelector<HTMLTrackElement>(
        'track[kind="captions"]'
      );
      const anchor = figure.querySelector<HTMLAnchorElement>(
        'a[data-lightbox-item]'
      );
      return {
        id: figure.dataset.mediaId ?? `legacy-${index}`,
        src:
          media?.getAttribute('src') ??
          figure.querySelector('a')?.getAttribute('href') ??
          '',
        alt:
          image?.getAttribute('alt') ?? video?.getAttribute('aria-label') ?? '',
        caption: figure.querySelector('figcaption')?.textContent ?? '',
        focalX: Number(figure.dataset.focalX ?? 50),
        focalY: Number(figure.dataset.focalY ?? 50),
        kind: video || figure.dataset.mediaKind === 'video' ? 'video' : 'image',
        aspect: (figure.dataset.aspect ?? 'auto') as MediaAspect,
        width: Number(media?.getAttribute('width')) || null,
        height: Number(media?.getAttribute('height')) || null,
        captionsSrc:
          captions?.getAttribute('src') ??
          anchor?.dataset.lightboxCaptionsSrc ??
          '',
        captionsLocale:
          captions?.srclang || anchor?.dataset.lightboxCaptionsLang || locale,
        captionsLabel:
          captions?.label ||
          anchor?.dataset.lightboxCaptionsLabel ||
          defaultCaptionsLabel
      };
    });

  let nodes = addListNodes(basicSchema.spec.nodes, 'paragraph block*', 'block');
  nodes = nodes.append(
    tableNodes({
      tableGroup: 'block',
      cellContent: 'block+',
      cellAttributes: {}
    })
  );
  const codeBlockSpec = nodes.get('code_block');
  if (codeBlockSpec) {
    nodes = nodes.update('code_block', {
      ...codeBlockSpec,
      attrs: { language: { default: '' } },
      draggable: true,
      parseDOM: [
        {
          tag: 'pre',
          preserveWhitespace: 'full',
          getAttrs: (node) => ({
            language:
              (node as HTMLElement).dataset.language ??
              (node as HTMLElement)
                .querySelector('code')
                ?.className.match(/(?:^|\s)language-([a-z0-9-]+)/i)?.[1] ??
              ''
          })
        }
      ],
      toDOM: (node) => [
        'pre',
        {
          class: 'content-code-block',
          'data-content-block': 'code',
          ...(node.attrs.language
            ? { 'data-language': node.attrs.language }
            : {})
        },
        [
          'code',
          {
            ...(node.attrs.language
              ? { class: `language-${node.attrs.language}` }
              : {})
          },
          0
        ]
      ]
    });
  }
  for (const name of [
    'paragraph',
    'heading',
    'blockquote',
    'bullet_list',
    'ordered_list'
  ]) {
    const spec = nodes.get(name);
    if (spec) nodes = nodes.update(name, { ...spec, draggable: true });
  }
  nodes = nodes.addToEnd('addressBlock', {
    group: 'block',
    content: 'inline*',
    draggable: true,
    parseDOM: [{ tag: 'address' }],
    toDOM: () => ['address', 0]
  });
  nodes = nodes.addToEnd('highlight', {
    group: 'block',
    atom: true,
    draggable: true,
    attrs: {
      accent: { default: 'blue' },
      eyebrow: { default: '' },
      heading: { default: '' },
      text: { default: '' },
      href: { default: '' },
      label: { default: '' }
    },
    parseDOM: [
      {
        tag: 'aside.content-highlight',
        getAttrs: (node) => {
          const el = node as HTMLElement;
          return {
            accent: el.dataset.accent ?? 'blue',
            eyebrow: el.dataset.eyebrow ?? '',
            heading: el.dataset.heading ?? '',
            text: el.dataset.text ?? '',
            href: el.dataset.href ?? '',
            label: el.dataset.label ?? ''
          };
        }
      }
    ],
    toDOM: (node) => {
      const attrs = node.attrs;
      const children: any[] = [
        ['span', { class: 'highlight-kicker' }, attrs.eyebrow],
        ['h2', attrs.heading],
        ['p', attrs.text]
      ];
      if (attrs.href && attrs.label)
        children.push([
          'a',
          { href: attrs.href, class: 'highlight-link' },
          attrs.label
        ]);
      return [
        'aside',
        {
          class: `content-highlight accent-${attrs.accent}`,
          'data-content-block': 'highlight',
          'data-accent': attrs.accent,
          'data-eyebrow': attrs.eyebrow,
          'data-heading': attrs.heading,
          'data-text': attrs.text,
          'data-href': attrs.href,
          'data-label': attrs.label
        },
        ...children
      ];
    }
  });
  nodes = nodes.addToEnd('quoteCard', {
    group: 'block',
    atom: true,
    draggable: true,
    attrs: {
      accent: { default: 'yellow' },
      quote: { default: '' },
      attribution: { default: '' }
    },
    parseDOM: [
      {
        tag: 'figure.quote-card',
        getAttrs: (node) => {
          const el = node as HTMLElement;
          return {
            accent: el.dataset.accent ?? 'yellow',
            quote: el.dataset.quote ?? '',
            attribution: el.dataset.attribution ?? ''
          };
        }
      }
    ],
    toDOM: (node) => [
      'figure',
      {
        class: `quote-card accent-${node.attrs.accent}`,
        'data-content-block': 'quote',
        'data-accent': node.attrs.accent,
        'data-quote': node.attrs.quote,
        'data-attribution': node.attrs.attribution
      },
      ['blockquote', ['p', node.attrs.quote]],
      ['figcaption', node.attrs.attribution]
    ]
  });
  nodes = nodes.addToEnd('mermaid', {
    group: 'block',
    atom: true,
    draggable: true,
    attrs: {
      source: { default: '' },
      title: { default: '' },
      description: { default: '' },
      caption: { default: '' }
    },
    parseDOM: [
      {
        tag: 'figure.content-diagram[data-content-block="mermaid"]',
        getAttrs: (node) => {
          const element = node as HTMLElement;
          return {
            source:
              element.querySelector('pre.content-diagram-source code')
                ?.textContent ?? '',
            title: element.dataset.diagramTitle ?? '',
            description: element.dataset.diagramDescription ?? '',
            caption: element.querySelector('figcaption')?.textContent ?? ''
          };
        }
      }
    ],
    toDOM: (node) => [
      'figure',
      {
        class: 'content-diagram',
        'data-content-block': 'mermaid',
        'data-diagram-title': node.attrs.title,
        'data-diagram-description': node.attrs.description
      },
      ['pre', { class: 'content-diagram-source' }, ['code', node.attrs.source]],
      ...(node.attrs.caption ? [['figcaption', node.attrs.caption]] : [])
    ]
  });
  nodes = nodes.addToEnd('gallery', {
    group: 'block',
    atom: true,
    draggable: true,
    attrs: { label: { default: 'Photo gallery' }, items: { default: '[]' } },
    parseDOM: [
      {
        tag: 'section.content-gallery',
        getAttrs: (node) => ({
          label:
            (node as HTMLElement).getAttribute('aria-label') ?? 'Photo gallery',
          items: JSON.stringify(parseGalleryItems(node as HTMLElement))
        })
      }
    ],
    toDOM: (node) => {
      const items = JSON.parse(node.attrs.items) as GalleryItem[];
      return [
        'section',
        {
          class: 'content-gallery',
          'data-content-block': 'gallery',
          'aria-label': node.attrs.label
        },
        ...items.map((item, index) => [
          'figure',
          {
            class: index > 3 ? 'gallery-overflow' : '',
            'data-media-id': item.id,
            'data-media-kind': item.kind,
            'data-aspect': item.aspect,
            'data-focal-x': item.focalX,
            'data-focal-y': item.focalY,
            ...(index === 3 && items.length > 4
              ? { 'data-more': `+${items.length - 4}` }
              : {})
          },
          [
            'a',
            {
              href: item.src,
              'data-lightbox-item': 'true',
              'data-lightbox-kind': item.kind,
              'data-lightbox-caption': item.caption,
              ...(item.captionsSrc
                ? {
                    'data-lightbox-captions-src': item.captionsSrc,
                    'data-lightbox-captions-lang': item.captionsLocale,
                    'data-lightbox-captions-label': item.captionsLabel
                  }
                : {})
            },
            item.kind === 'video'
              ? [
                  'video',
                  {
                    src: item.src,
                    'aria-label': item.alt,
                    width: item.width,
                    height: item.height,
                    playsinline: 'true',
                    preload: 'metadata',
                    style: `object-position:${item.focalX}% ${item.focalY}%`
                  },
                  ...(item.captionsSrc
                    ? [
                        [
                          'track',
                          {
                            kind: 'captions',
                            src: item.captionsSrc,
                            srclang: item.captionsLocale || locale,
                            label: item.captionsLabel || defaultCaptionsLabel,
                            default: 'true'
                          }
                        ]
                      ]
                    : [])
                ]
              : [
                  'img',
                  {
                    src: item.src,
                    alt: item.alt,
                    width: item.width,
                    height: item.height,
                    loading: 'lazy',
                    decoding: 'async',
                    style: `object-position:${item.focalX}% ${item.focalY}%`
                  }
                ]
          ],
          ['figcaption', item.caption]
        ])
      ];
    }
  });
  nodes = nodes.addToEnd('dynamicBlock', {
    group: 'block',
    atom: true,
    draggable: true,
    attrs: {
      kind: { default: 'managed' },
      label: { default: 'Managed section' }
    },
    parseDOM: [
      {
        tag: 'section.dynamic-content-block[data-content-block]',
        getAttrs: (node) => {
          const element = node as HTMLElement;
          return {
            kind: element.dataset.contentBlock ?? 'managed',
            label: element.dataset.label ?? 'Managed section'
          };
        }
      }
    ],
    toDOM: (node) => [
      'section',
      {
        class: `dynamic-content-block content-block-${node.attrs.kind}`,
        'data-content-block': node.attrs.kind,
        'data-label': node.attrs.label
      },
      ['strong', node.attrs.label],
      ['p', editorMessages.managedPageSection]
    ]
  });
  // Data blocks live only at the top level of a body: their own group,
  // which the document accepts and no list, quotation or table cell does.
  nodes = nodes.addToEnd('dataBlock', {
    group: 'topblock',
    atom: true,
    draggable: true,
    attrs: {
      kind: { default: '' },
      schemaVersion: { default: 1 },
      values: { default: '{}' }
    },
    parseDOM: [
      {
        tag: `section.${DATA_BLOCK_CLASS}[data-content-block]`,
        getAttrs: (node) => {
          const element = node as HTMLElement;
          const block = readDataBlockAttributes({
            'data-content-block':
              element.getAttribute('data-content-block') ?? undefined,
            'data-block-schema':
              element.getAttribute('data-block-schema') ?? undefined,
            'data-block-data':
              element.getAttribute('data-block-data') ?? undefined
          });
          return {
            kind: block.kind,
            schemaVersion: block.schemaVersion ?? 0,
            values: JSON.stringify(block.values ?? {})
          };
        }
      }
    ],
    toDOM: (node) => [
      'section',
      {
        class: `${DATA_BLOCK_CLASS} content-block-${node.attrs.kind}`,
        'data-content-block': node.attrs.kind,
        'data-block-schema': String(node.attrs.schemaVersion),
        'data-block-data': node.attrs.values
      }
    ]
  });
  nodes = nodes.addToEnd('figure', {
    group: 'block',
    atom: true,
    draggable: true,
    attrs: {
      mediaId: { default: '' },
      src: {},
      alt: { default: '' },
      caption: { default: '' },
      kind: { default: 'image' },
      aspect: { default: 'auto' },
      focalX: { default: 50 },
      focalY: { default: 50 },
      width: { default: null },
      height: { default: null },
      captionsSrc: { default: '' },
      captionsLocale: { default: '' },
      captionsLabel: { default: '' }
    },
    parseDOM: [
      {
        tag: 'figure:not(.quote-card):not(.content-diagram):not(.content-gallery figure)',
        getAttrs: (node) => {
          const element = node as HTMLElement;
          const image = element.querySelector('img');
          const video = element.querySelector('video');
          const media = image ?? video;
          const captions = video?.querySelector<HTMLTrackElement>(
            'track[kind="captions"]'
          );
          const anchor = element.querySelector<HTMLAnchorElement>(
            'a[data-lightbox-item]'
          );
          return {
            mediaId: element.dataset.mediaId ?? '',
            src:
              media?.getAttribute('src') ?? anchor?.getAttribute('href') ?? '',
            alt:
              image?.getAttribute('alt') ??
              video?.getAttribute('aria-label') ??
              '',
            caption: element.querySelector('figcaption')?.textContent ?? '',
            kind:
              video || element.dataset.mediaKind === 'video'
                ? 'video'
                : 'image',
            aspect: element.dataset.aspect ?? 'auto',
            focalX: Number(element.dataset.focalX ?? 50),
            focalY: Number(element.dataset.focalY ?? 50),
            width: media?.getAttribute('width'),
            height: media?.getAttribute('height'),
            captionsSrc:
              captions?.getAttribute('src') ??
              anchor?.dataset.lightboxCaptionsSrc ??
              '',
            captionsLocale:
              captions?.srclang ||
              anchor?.dataset.lightboxCaptionsLang ||
              locale,
            captionsLabel:
              captions?.label ||
              anchor?.dataset.lightboxCaptionsLabel ||
              defaultCaptionsLabel
          };
        }
      }
    ],
    toDOM: (node) => [
      'figure',
      {
        class: 'content-media',
        'data-media-id': node.attrs.mediaId,
        'data-media-kind': node.attrs.kind,
        'data-aspect': node.attrs.aspect,
        'data-focal-x': node.attrs.focalX,
        'data-focal-y': node.attrs.focalY
      },
      [
        'a',
        {
          class: 'content-media-frame',
          href: node.attrs.src,
          'data-lightbox-item': 'true',
          'data-lightbox-kind': node.attrs.kind,
          'data-lightbox-caption': node.attrs.caption,
          ...(node.attrs.captionsSrc
            ? {
                'data-lightbox-captions-src': node.attrs.captionsSrc,
                'data-lightbox-captions-lang': node.attrs.captionsLocale,
                'data-lightbox-captions-label': node.attrs.captionsLabel
              }
            : {})
        },
        node.attrs.kind === 'video'
          ? [
              'video',
              {
                src: node.attrs.src,
                'aria-label': node.attrs.alt,
                width: node.attrs.width,
                height: node.attrs.height,
                playsinline: 'true',
                preload: 'metadata',
                style: `object-position:${node.attrs.focalX}% ${node.attrs.focalY}%`
              },
              ...(node.attrs.captionsSrc
                ? [
                    [
                      'track',
                      {
                        kind: 'captions',
                        src: node.attrs.captionsSrc,
                        srclang: node.attrs.captionsLocale || locale,
                        label: node.attrs.captionsLabel || defaultCaptionsLabel,
                        default: 'true'
                      }
                    ]
                  ]
                : [])
            ]
          : [
              'img',
              {
                src: node.attrs.src,
                alt: node.attrs.alt,
                width: node.attrs.width,
                height: node.attrs.height,
                loading: 'lazy',
                decoding: 'async',
                style: `object-position:${node.attrs.focalX}% ${node.attrs.focalY}%`
              }
            ]
      ],
      ['figcaption', node.attrs.caption]
    ]
  });
  /** The HTML of blocks this editor has no node for; read once, on mount. */
  let keptBlocks: ReadonlyMap<string, string> = new Map();
  nodes = nodes.addToEnd(
    'keptBlock',
    keptBlockSpec(() => keptBlocks)
  );
  for (const name of [
    'paragraph',
    'heading',
    'blockquote',
    'bullet_list',
    'ordered_list',
    'code_block',
    'table',
    'keptBlock',
    'addressBlock',
    'highlight',
    'quoteCard',
    'mermaid',
    'gallery',
    'dynamicBlock',
    'dataBlock',
    'figure'
  ]) {
    const spec = nodes.get(name);
    if (spec) nodes = nodes.update(name, addBlockIdentity(spec));
  }
  nodes = nodes.update('doc', {
    ...nodes.get('doc'),
    content: '(block | topblock)+'
  });
  const marks = basicSchema.spec.marks
    .addToEnd('language', {
      attrs: { lang: {} },
      inclusive: true,
      parseDOM: [
        {
          tag: 'span[lang]',
          getAttrs: (node) => ({
            lang: (node as HTMLElement).getAttribute('lang')
          })
        }
      ],
      toDOM: (mark) => ['span', { lang: mark.attrs.lang }, 0]
    })
    .addToEnd('citation', {
      parseDOM: [{ tag: 'cite' }],
      toDOM: () => ['cite', 0]
    });
  const schema = new Schema({ nodes, marks });

  // The persisted block kind of a top-level node, as the server classifies
  // the HTML it writes.
  const nodeBlockKind = (node: ProseMirrorNode): string | undefined => {
    const name = node.type.name;
    if (name === 'heading')
      return node.attrs.level === 3 ? 'heading-3' : 'heading-2';
    if (name === 'dynamicBlock' || name === 'dataBlock')
      return String(node.attrs.kind);
    return (
      {
        paragraph: 'paragraph',
        bullet_list: 'bullet-list',
        ordered_list: 'ordered-list',
        blockquote: 'blockquote',
        table: 'table',
        code_block: 'code',
        mermaid: 'mermaid',
        addressBlock: 'address',
        highlight: 'highlight',
        quoteCard: 'quote',
        figure: 'figure',
        gallery: 'gallery'
      } as Record<string, string>
    )[name];
  };
  const allows = (kind: string) =>
    !allowedBlocks || allowedBlocks.includes(kind);
  const blockAllowed = (node: ProseMirrorNode) => {
    if (
      node.type.name === 'dataBlock' &&
      !dataBlockDefinition(String(node.attrs.kind))
    )
      return false;
    const kind = nodeBlockKind(node);
    return kind ? allows(kind) : !allowedBlocks;
  };
  // Disallowed top-level blocks by kind ('' for an unclassified block).
  const disallowedCounts = (doc: ProseMirrorNode) => {
    const counts: Record<string, number> = {};
    doc.forEach((node) => {
      if (blockAllowed(node)) return;
      const kind =
        node.type.name === 'dataBlock'
          ? `data:${String(node.attrs.kind)}`
          : (nodeBlockKind(node) ?? '');
      counts[kind] = (counts[kind] ?? 0) + 1;
    });
    return counts;
  };
  // What the document held when the editor opened: blocks stored before the
  // page kind was narrowed stay, as the server keeps them, and Undo may bring
  // back one that was deleted, up to that number of each kind.
  let storedDisallowed: Record<string, number> | undefined;
  // Pasted or imported blocks this field does not allow become paragraphs of
  // their text, so nothing typed is lost and nothing disallowed arrives.
  const allowedContent = (fragment: Fragment) => {
    const nodes: ProseMirrorNode[] = [];
    let changed = false;
    fragment.forEach((node) => {
      if (!node.isBlock || blockAllowed(node)) {
        nodes.push(node);
        return;
      }
      changed = true;
      const text = node.textContent.trim();
      if (text && allows('paragraph')) {
        nodes.push(schema.nodes.paragraph.create(null, schema.text(text)));
      }
    });
    return changed ? Fragment.fromArray(nodes) : fragment;
  };
  // The backstop for every other route (a toolbar command, a keyboard
  // shortcut, a drop): no change may add a block this field does not allow.
  const allowedBlocksOnly = new Plugin({
    filterTransaction(transaction, state) {
      if (!allowedBlocks && !availableDataBlocks.length) return true;
      storedDisallowed ??= disallowedCounts(state.doc);
      if (!transaction.docChanged || transaction.getMeta('ensureBlockIds'))
        return true;
      const before = disallowedCounts(state.doc);
      for (const [kind, count] of Object.entries(
        disallowedCounts(transaction.doc)
      )) {
        if (
          count > (before[kind] ?? 0) &&
          count > (storedDisallowed[kind] ?? 0)
        )
          return false;
      }
      return true;
    },
    props: {
      transformPasted(slice) {
        const content = allowedContent(slice.content);
        return content === slice.content ? slice : new Slice(content, 0, 0);
      },
      // A paste whose every block was refused must not clear the selection.
      handlePaste: (_view, _event, slice) => slice.content.size === 0
    }
  });

  const stableBlockIds = new Plugin({
    appendTransaction(_transactions, _oldState, newState) {
      let transaction = newState.tr;
      let changed = false;
      const seen = new SvelteSet<string>();
      newState.doc.forEach((node, position) => {
        const existing =
          typeof node.attrs.blockId === 'string' ? node.attrs.blockId : '';
        const blockId =
          existing && !seen.has(existing) ? existing : createEditorId();
        seen.add(blockId);
        if (blockId !== existing) {
          transaction = transaction.setNodeMarkup(position, undefined, {
            ...node.attrs,
            blockId
          });
          changed = true;
        }
      });
      return changed ? transaction : null;
    }
  });

  const blockLabel = (node: ProseMirrorNode): string => {
    if (node.type.name === 'heading') {
      if (node.attrs.level === 2) return tp('heading2Label');
      if (node.attrs.level === 3) return tp('heading3Label');
      return t('headingLevel', { level: node.attrs.level });
    }
    if (node.type.name === 'paragraph') return tp('paragraphLabel');
    if (node.type.name === 'bullet_list') return tp('bulletListLabel');
    if (node.type.name === 'ordered_list') return tp('orderedListLabel');
    if (node.type.name === 'blockquote') return tp('blockquoteLabel');
    if (node.type.name === 'table') return tp('tableLabel');
    if (node.type.name === 'code_block') return tp('codeLabel');
    if (node.type.name === 'mermaid') return tp('mermaidLabel');
    if (node.type.name === 'addressBlock') return tp('addressLabel');
    if (node.type.name === 'figure') return tp('figureLabel');
    if (node.type.name === 'gallery') return tp('galleryLabel');
    if (node.type.name === 'highlight') return tp('highlightLabel');
    if (node.type.name === 'quoteCard') return tp('quoteCardLabel');
    if (node.type.name === 'dynamicBlock')
      return String(node.attrs.label || t('managedSection'));
    if (node.type.name === 'dataBlock') {
      const definition = dataBlockDefinition(String(node.attrs.kind));
      return definition ? dataBlockLabel(definition) : String(node.attrs.kind);
    }
    if (node.type.name === 'keptBlock') return t('keptBlock');
    return node.type.name;
  };

  /**
   * The blocks marked by a class. ProseMirror owns their elements and undoes
   * a class written on one by drawing the block again, so the marks are part
   * of its decorations.
   */
  let activeBlockMark: number | null = null;
  let dropBlockMark: number | null = null;
  const markBlocks = ({
    active = activeBlockMark,
    drop = dropBlockMark
  }: {
    active?: number | null;
    drop?: number | null;
  }) => {
    if (active === activeBlockMark && drop === dropBlockMark) return;
    activeBlockMark = active;
    dropBlockMark = drop;
    if (view && !destroyed) view.setProps({});
  };
  const blockHandles = new Plugin({
    props: {
      decorations(state) {
        const decorations: Decoration[] = [];
        state.doc.forEach((node, position, index) => {
          const label = blockLabel(node);
          const translationState = node.attrs.blockId
            ? translationBlockState?.[String(node.attrs.blockId)]?.status
            : undefined;
          decorations.push(
            Decoration.node(position, position + node.nodeSize, {
              class: [
                'editor-content-block',
                translationState && `translation-block-${translationState}`,
                index === activeBlockMark && 'is-active',
                index === dropBlockMark && 'is-drop-target'
              ]
                .filter(Boolean)
                .join(' '),
              'data-editor-block': node.type.name,
              'data-block-label': label,
              'data-block-index': String(index),
              'data-block-id': String(node.attrs.blockId ?? ''),
              ...(translationState
                ? { 'data-translation-status': translationState }
                : {})
            })
          );
          if (!inline && !translation)
            decorations.push(
              Decoration.widget(
                position,
                (editorView, getPosition) => {
                  const button = document.createElement('button');
                  button.type = 'button';
                  button.className = 'block-drag-handle';
                  button.draggable = true;
                  button.contentEditable = 'false';
                  button.dataset.blockIndex = String(index);
                  button.textContent = '⠿';
                  button.title = t('dragToReorderBlock', { label });
                  button.setAttribute(
                    'aria-label',
                    t('selectAndDragBlock', { label, number: index + 1 })
                  );
                  const selectBlock = () => {
                    const blockPosition = getPosition();
                    if (typeof blockPosition !== 'number') return;
                    editorView.dispatch(
                      editorView.state.tr.setSelection(
                        NodeSelection.create(
                          editorView.state.doc,
                          blockPosition
                        )
                      )
                    );
                  };
                  button.addEventListener('mousedown', () => {
                    selectBlock();
                    showBlockToolbar(index);
                  });
                  button.addEventListener('dragstart', () => {
                    selectBlock();
                    showBlockToolbar(index);
                  });
                  button.addEventListener('focus', () =>
                    showBlockToolbar(index)
                  );
                  button.addEventListener('click', () => {
                    selectBlock();
                    showBlockToolbar(index);
                    editorView.focus();
                  });
                  return button;
                },
                {
                  side: -1,
                  key: `block-handle-${format.language}-${index}-${node.type.name}`
                }
              )
            );
        });
        return DecorationSet.create(state.doc, decorations);
      }
    }
  });

  /** The HTML of a block that is still as it was loaded. */
  let loadedHtml: ReturnType<typeof loadedBlocks> = () => undefined;
  /** The content as last serialised. */
  let serialised: string | undefined;
  /** Set once the view is gone, as when a panel holding the editor closes. */
  let destroyed = false;
  /**
   * Serialises the content and reports it when it changed. A step that
   * leaves the content as it was, such as a click that only moves the
   * selection, is not an edit: reporting it would save the page and mark
   * translated blocks as changed.
   */
  /** Whether the body is nothing but empty paragraphs. */
  const docIsEmpty = () => {
    let empty = true;
    view.state.doc.forEach((node) => {
      if (node.type.name !== 'paragraph' || node.textContent.trim() !== '')
        empty = false;
    });
    return empty;
  };
  const sync = (notify = true) => {
    const empty = docIsEmpty();
    if (empty !== editorEmpty) {
      editorEmpty = empty;
      const text = placeholder ?? t('emptyBodyPlaceholder');
      if (empty && !readonly) {
        view.dom.setAttribute('aria-placeholder', text);
        view.dom.setAttribute('data-placeholder', text);
        view.dom.setAttribute('data-empty', 'true');
      } else {
        view.dom.removeAttribute('aria-placeholder');
        view.dom.removeAttribute('data-placeholder');
        view.dom.removeAttribute('data-empty');
      }
    }
    const wrapper = document.createElement('div');
    wrapper.append(
      DOMSerializer.fromSchema(schema).serializeFragment(view.state.doc.content)
    );
    const html = blocksHtml(wrapper, view.state.doc, loadedHtml);
    if (html === serialised) return;
    serialised = html;
    hidden.value = html;
    if (notify) {
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
      onchange?.(html);
    }
  };
  const command = (run: any) => {
    if (
      contextualFormatting &&
      textToolbar.visible &&
      rememberedTextSelection
    ) {
      const { from, to } = rememberedTextSelection;
      if (
        view.state.selection.from !== from ||
        view.state.selection.to !== to
      ) {
        view.dispatch(
          view.state.tr.setSelection(
            TextSelection.create(view.state.doc, from, to)
          )
        );
      }
    }
    run(view.state, view.dispatch, view);
    view.focus();
  };
  const topLevelBlockAt = (requestedIndex: number) =>
    view ? findTopLevelBlock(view.state.doc, requestedIndex) : null;
  const currentTopLevelBlock = () => {
    if (!view) return null;
    const { doc, selection } = view.state;
    let result: {
      node: ProseMirrorNode;
      offset: number;
      index: number;
    } | null = null;
    doc.forEach((node, offset, index) => {
      if (
        !result &&
        selection.from >= offset &&
        selection.from < offset + node.nodeSize
      )
        result = { node, offset, index };
    });
    if (!result && doc.childCount) {
      const index = doc.childCount - 1;
      let offset = 0;
      for (let item = 0; item < index; item += 1)
        offset += doc.child(item).nodeSize;
      result = { node: doc.child(index), offset, index };
    }
    return result;
  };
  const positionTextToolbar = () => {
    const textSelection = view?.state.selection instanceof TextSelection;
    const editableTranslationBlock = translation && activeBlock.editable;
    if (
      !contextualFormatting ||
      readonly ||
      !editorSurface ||
      !view ||
      (!view.hasFocus() &&
        !textToolbarElement?.contains(document.activeElement)) ||
      (!textSelection && !editableTranslationBlock)
    ) {
      textToolbar = { ...textToolbar, visible: false };
      textFormattingAvailable = false;
      textMoreOpen = false;
      rememberedTextSelection = null;
      return;
    }
    // Measure the selected text, not the raw ends: a selection from the end
    // of one block into the next would otherwise lift the toolbar a line.
    const selected = selectedTextRange(
      view.state.doc,
      view.state.selection.from,
      view.state.selection.to
    );
    const start = view.coordsAtPos(selected.from);
    const end = view.state.selection.empty
      ? start
      : view.coordsAtPos(selected.to, -1);
    // Its width is known once it is drawn with the buttons it is about to have.
    const redrawn =
      !textToolbarElement || textFormattingAvailable !== textSelection;
    textFormattingAvailable = textSelection;
    if (!textSelection) textMoreOpen = false;
    const viewportWidth = document.documentElement.clientWidth;
    const toolbarWidth = Math.min(
      Math.max(0, viewportWidth - 16),
      textToolbarElement?.getBoundingClientRect().width ?? 0
    );
    const desiredLeft = (start.left + end.right) / 2;
    rememberedTextSelection =
      !textSelection || view.state.selection.empty
        ? null
        : {
            from: view.state.selection.from,
            to: view.state.selection.to
          };
    // The toolbar is absolutely positioned in the editor surface, so the
    // selection's viewport coordinates become surface coordinates: a
    // transformed ancestor scales the surface's box, and the same factor
    // turns client offsets back into the surface's own.
    const surfaceRect = editorSurface.getBoundingClientRect();
    const scaleX = editorSurface.offsetWidth
      ? surfaceRect.width / editorSurface.offsetWidth
      : 1;
    const scaleY = editorSurface.offsetHeight
      ? surfaceRect.height / editorSurface.offsetHeight
      : 1;
    const surfaceLeft = (clientX: number) =>
      (clientX - surfaceRect.left) / (scaleX || 1);
    const surfaceTop = (clientY: number) =>
      (clientY - surfaceRect.top) / (scaleY || 1);
    textToolbar = {
      visible: true,
      top: surfaceTop(Math.max(56, Math.min(start.top, end.top))),
      left: surfaceLeft(
        Math.max(
          8 + toolbarWidth / 2,
          Math.min(desiredLeft, viewportWidth - 8 - toolbarWidth / 2)
        )
      )
    };
    if (redrawn)
      void tick().then(() => {
        if (textToolbarElement) positionTextToolbar();
      });
  };
  /**
   * The toolbar takes the block's top right corner, or hangs below the block
   * where it would cover the words being edited and there is room.
   */
  const blockToolbarEdge = (block: HTMLElement) => {
    const { top, right, bottom } = block.getBoundingClientRect();
    const toolbar = blockToolbarElement?.getBoundingClientRect();
    if (!toolbar?.height) return top;
    const floor =
      document.querySelector('.inline-editor-toolbar')?.getBoundingClientRect()
        .top ?? document.documentElement.clientHeight;
    if (bottom + toolbar.height > floor) return top;
    const texts = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    const words = document.createRange();
    while (texts.nextNode()) {
      words.selectNodeContents(texts.currentNode);
      for (const line of words.getClientRects())
        if (
          line.width &&
          line.right > right - toolbar.width &&
          line.top < top + toolbar.height
        )
          return bottom;
    }
    return top;
  };
  const positionBlockToolbar = (index: number) => {
    if (!inline || !editorSurface || !mount) return;
    const block = mount.querySelector<HTMLElement>(
      `.editor-content-block[data-block-index="${index}"]`
    );
    if (!block) return;
    const surfaceRect = editorSurface.getBoundingClientRect();
    const blockRect = block.getBoundingClientRect();
    blockToolbarTop = blockToolbarEdge(block) - surfaceRect.top;
    blockToolbarRight = Math.max(0, surfaceRect.right - blockRect.right);
    markBlocks({ active: index });
  };
  const showBlockToolbar = (index: number) => {
    const current = topLevelBlockAt(index);
    if (!inline || !current || readonly) return;
    activeBlock = {
      index,
      count: view.state.doc.childCount,
      label: blockLabel(current.node),
      type: current.node.type.name,
      editable: [
        'figure',
        'highlight',
        'quoteCard',
        'gallery',
        'mermaid',
        'dataBlock'
      ].includes(current.node.type.name),
      duplicable: current.node.type.name !== 'dynamicBlock'
    };
    blockToolbarVisible = true;
    moreOpen = false;
    requestAnimationFrame(() => positionBlockToolbar(index));
  };
  const refreshBlockState = () => {
    const current = currentTopLevelBlock();
    tableActive = Boolean(view && isInTable(view.state));
    blockState = {
      index: current?.index ?? 0,
      count: view?.state.doc.childCount ?? 0,
      label: current ? blockLabel(current.node) : tp('paragraphLabel')
    };
    presentDynamicBlocks = view
      ? view.state.doc.content.content
          .filter((node) => node.type.name === 'dynamicBlock')
          .map((node) => String(node.attrs.kind))
      : [];
    if (translation && current) {
      activeBlock = {
        index: current.index,
        count: view.state.doc.childCount,
        label: blockLabel(current.node),
        type: current.node.type.name,
        editable: [
          'figure',
          'highlight',
          'quoteCard',
          'gallery',
          'mermaid',
          'dataBlock'
        ].includes(current.node.type.name),
        duplicable: current.node.type.name !== 'dynamicBlock'
      };
    }
    if (inline) {
      const selectedIndex = Math.min(
        activeBlock.index,
        Math.max(0, view.state.doc.childCount - 1)
      );
      if (blockToolbarVisible && view.state.doc.childCount)
        showBlockToolbar(selectedIndex);
    }
    if (contextualFormatting) {
      requestAnimationFrame(positionTextToolbar);
    }
  };
  const insertTopLevelBlock = (node: ProseMirrorNode, selectAsNode = false) => {
    const targeted = insertionTarget
      ? topLevelBlockAt(insertionTarget.index)
      : null;
    const current = targeted ?? currentTopLevelBlock();
    const targetedPoint = insertionTarget
      ? insertionPoint(
          view.state.doc,
          insertionTarget.index,
          insertionTarget.side
        )
      : null;
    const insertAt =
      targetedPoint ??
      (current
        ? current.offset + current.node.nodeSize
        : view.state.doc.content.size);
    const insertedIndex = targeted
      ? targeted.index + (insertionTarget?.side === 'below' ? 1 : 0)
      : current
        ? current.index + 1
        : 0;
    let transaction = view.state.tr.insert(insertAt, node);
    transaction = transaction.setSelection(
      selectAsNode
        ? NodeSelection.create(transaction.doc, insertAt)
        : TextSelection.near(
            transaction.doc.resolve(
              Math.min(insertAt + 1, transaction.doc.content.size)
            )
          )
    );
    view.dispatch(transaction.scrollIntoView());
    view.focus();
    paletteOpen = false;
    insertionTarget = null;
    moreOpen = false;
    requestAnimationFrame(() => showBlockToolbar(insertedIndex));
  };
  const insertTextBlock = (kind: 'heading' | 'paragraph', level = 2) => {
    insertTopLevelBlock(
      kind === 'heading'
        ? schema.nodes.heading.create({ level })
        : schema.nodes.paragraph.create()
    );
  };
  const insertListBlock = (kind: 'bullet_list' | 'ordered_list') => {
    const item = schema.nodes.list_item.createAndFill();
    if (item) insertTopLevelBlock(schema.nodes[kind].create(null, item));
  };
  const insertBlockquote = () => {
    const blockquote = schema.nodes.blockquote.createAndFill();
    if (blockquote) insertTopLevelBlock(blockquote);
  };
  const insertCodeBlock = () =>
    insertTopLevelBlock(schema.nodes.code_block.create({ language: '' }));
  const insertTable = (rowCount = 3, columnCount = 3) => {
    const rows: ProseMirrorNode[] = [];
    for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
      const cells: ProseMirrorNode[] = [];
      const cellType =
        rowIndex === 0 ? schema.nodes.table_header : schema.nodes.table_cell;
      for (let columnIndex = 0; columnIndex < columnCount; columnIndex += 1) {
        const cell = cellType.createAndFill();
        if (cell) cells.push(cell);
      }
      rows.push(schema.nodes.table_row.create(null, cells));
    }
    insertTopLevelBlock(schema.nodes.table.create(null, rows));
  };
  const insertAddress = () =>
    insertTopLevelBlock(schema.nodes.addressBlock.create());
  const insertDynamicBlock = (block: DynamicBlock) => {
    if (presentDynamicBlocks.includes(block.kind)) return;
    insertTopLevelBlock(schema.nodes.dynamicBlock.create(block), true);
  };
  const moveBlock = (index: number, direction: -1 | 1) => {
    const result = moveTopLevelBlock(view.state, index, direction);
    if (!result) return;
    view.dispatch(result.transaction.scrollIntoView());
    view.focus();
    requestAnimationFrame(() => showBlockToolbar(result.index));
  };
  const moveCurrentBlock = (direction: -1 | 1) =>
    moveBlock(currentTopLevelBlock()?.index ?? -1, direction);
  const clearBlockDropTarget = () => {
    markBlocks({ drop: null });
    editorSurface?.classList.remove('is-palette-empty-drop');
    paletteGuide = null;
  };
  const finishBlockDrag = () => {
    draggingBlockIndex = null;
    clearBlockDropTarget();
  };
  const dropBlockAt = (targetIndex: number) => {
    if (draggingBlockIndex === null) return;
    const result = moveTopLevelBlockTo(
      view.state,
      draggingBlockIndex,
      targetIndex
    );
    finishBlockDrag();
    if (!result) return;
    view.dispatch(result.transaction.scrollIntoView());
    view.focus();
    requestAnimationFrame(() => showBlockToolbar(result.index));
  };
  const paletteDropTarget = (eventTarget: Element | null, clientY: number) => {
    const direct = eventTarget?.closest<HTMLElement>('.editor-content-block');
    if (direct && mount?.contains(direct)) {
      const rect = direct.getBoundingClientRect();
      return {
        block: direct,
        side:
          clientY < rect.top + rect.height / 2
            ? ('above' as const)
            : ('below' as const)
      };
    }
    const blocks = [
      ...(mount?.querySelectorAll<HTMLElement>('.editor-content-block') ?? [])
    ];
    if (!blocks.length) return null;
    const block = blocks.reduce(
      (closest, candidate) => {
        const rect = candidate.getBoundingClientRect();
        const distance =
          clientY < rect.top
            ? rect.top - clientY
            : clientY > rect.bottom
              ? clientY - rect.bottom
              : 0;
        return distance < closest.distance
          ? { block: candidate, distance }
          : closest;
      },
      { block: blocks[0], distance: Number.POSITIVE_INFINITY }
    ).block;
    const rect = block.getBoundingClientRect();
    return {
      block,
      side:
        clientY < rect.top + rect.height / 2
          ? ('above' as const)
          : ('below' as const)
    };
  };
  const showPaletteGuide = (target: {
    block: HTMLElement;
    side: 'above' | 'below';
  }) => {
    const surfaceRect = editorSurface.getBoundingClientRect();
    const blockRect = target.block.getBoundingClientRect();
    paletteGuide = {
      top:
        (target.side === 'above' ? blockRect.top : blockRect.bottom) -
        surfaceRect.top,
      left: blockRect.left - surfaceRect.left,
      width: blockRect.width
    };
  };
  const handleInlineDragOver = (event: DragEvent) => {
    if (
      draggingPaletteKind ||
      event.dataTransfer?.types.includes(BLOCK_PALETTE_MIME)
    ) {
      if (!editorSurface.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      clearBlockDropTarget();
      const target = paletteDropTarget(
        event.target as Element | null,
        event.clientY
      );
      if (!target) {
        editorSurface.classList.add('is-palette-empty-drop');
        return;
      }
      showPaletteGuide(target);
      return;
    }
    if (draggingBlockIndex === null) return;
    const block = (event.target as Element | null)?.closest<HTMLElement>(
      '.editor-content-block'
    );
    if (!block || !mount?.contains(block)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    markBlocks({ drop: Number(block.dataset.blockIndex) });
  };
  const handleInlineDrop = (event: DragEvent) => {
    if (readonly) {
      event.preventDefault();
      return;
    }
    const paletteKind =
      draggingPaletteKind ??
      (event.dataTransfer?.getData(BLOCK_PALETTE_MIME) as
        PaletteBlockKind | undefined);
    if (paletteKind) {
      event.preventDefault();
      event.stopPropagation();
      const target = paletteDropTarget(
        event.target as Element | null,
        event.clientY
      );
      if (target) {
        const index = Number(target.block.dataset.blockIndex);
        insertionTarget = Number.isInteger(index)
          ? { index, side: target.side }
          : null;
      } else if (view.state.doc.childCount) {
        insertionTarget = {
          index: view.state.doc.childCount - 1,
          side: 'below'
        };
      } else insertionTarget = null;
      draggingPaletteKind = null;
      clearBlockDropTarget();
      insertPaletteElement(paletteKind);
      return;
    }
    if (draggingBlockIndex === null) return;
    const block = (event.target as Element | null)?.closest<HTMLElement>(
      '.editor-content-block'
    );
    const index = Number(block?.dataset.blockIndex);
    if (!block || !mount?.contains(block) || !Number.isInteger(index)) return;
    event.preventDefault();
    event.stopPropagation();
    dropBlockAt(index);
  };
  const handlePalettePointerMove = (
    _kind: PaletteBlockKind,
    x: number,
    y: number
  ) => {
    const element = document.elementFromPoint(x, y);
    clearBlockDropTarget();
    if (!element || !editorSurface?.contains(element)) return;
    const target = paletteDropTarget(element, y);
    if (!target) {
      editorSurface.classList.add('is-palette-empty-drop');
      return;
    }
    showPaletteGuide(target);
  };
  const handlePalettePointerDrop = (
    kind: PaletteBlockKind,
    x: number,
    y: number
  ) => {
    const element = document.elementFromPoint(x, y);
    if (!element || !editorSurface?.contains(element)) {
      draggingPaletteKind = null;
      clearBlockDropTarget();
      return;
    }
    const target = paletteDropTarget(element, y);
    if (target) {
      const index = Number(target.block.dataset.blockIndex);
      insertionTarget = Number.isInteger(index)
        ? { index, side: target.side }
        : null;
    } else if (view.state.doc.childCount)
      insertionTarget = { index: view.state.doc.childCount - 1, side: 'below' };
    else insertionTarget = null;
    draggingPaletteKind = null;
    clearBlockDropTarget();
    insertPaletteElement(kind);
  };
  const duplicateBlock = (index: number) => {
    const current = topLevelBlockAt(index);
    if (!current || current.node.type.name === 'dynamicBlock') return;
    const result = duplicateTopLevelBlock(view.state, index);
    if (!result) return;
    view.dispatch(result.transaction.scrollIntoView());
    view.focus();
    requestAnimationFrame(() => showBlockToolbar(result.index));
  };
  const deleteBlock = (index: number) => {
    const current = topLevelBlockAt(index);
    if (!current) return;
    const label = blockLabel(current.node);
    const before = serialised;
    if (
      inline &&
      !onblockremove &&
      !window.confirm(t('removeBlockConfirm', { label }))
    )
      return;
    // Its own history step, so undoing it takes back nothing typed before.
    let transaction = closeHistory(
      view.state.tr.delete(
        current.offset,
        current.offset + current.node.nodeSize
      )
    );
    if (!transaction.doc.childCount)
      transaction = transaction.insert(0, schema.nodes.paragraph.create());
    transaction = transaction.setSelection(
      TextSelection.near(
        transaction.doc.resolve(
          Math.min(current.offset, transaction.doc.content.size)
        )
      )
    );
    view.dispatch(transaction.scrollIntoView());
    view.focus();
    requestAnimationFrame(() =>
      showBlockToolbar(Math.min(index, transaction.doc.childCount - 1))
    );
    onblockremove?.(t('blockRemoved', { label }), () => {
      // Nothing changed since, or the offer would have gone: once the view
      // is gone, the content from before the removal is the same thing.
      if (destroyed) {
        if (before !== undefined) onchange?.(before);
        return;
      }
      undo(view.state, view.dispatch);
      view.focus();
    });
  };
  const deleteCurrentBlock = () =>
    deleteBlock(currentTopLevelBlock()?.index ?? -1);
  const openInserter = (index: number, side: 'above' | 'below') => {
    insertionTarget = { index, side };
    paletteOpen = true;
    moreOpen = false;
    blockToolbarVisible = true;
  };
  type LinkEdit = {
    from: number;
    to: number;
    attrs?: Record<string, unknown>;
    href?: string;
  };
  let linkEdit = $state<LinkEdit>();
  let languageEdit = $state<{ from: number; to: number; lang?: string }>();
  /**
   * The whole run of one mark around a position, as one range and the mark's
   * attributes. A caret at the run's end (`atEnd`) also counts as inside it.
   */
  const markAround = (
    state: EditorState,
    position: number,
    type: MarkType,
    atEnd = true
  ) => {
    const resolved = state.doc.resolve(position);
    const parent = resolved.parent;
    const start = resolved.start();
    const children: { node: ProseMirrorNode; from: number; to: number }[] = [];
    parent.forEach((node, offset) =>
      children.push({
        node,
        from: start + offset,
        to: start + offset + node.nodeSize
      })
    );
    // Prefer the text after the caret, then the text before it.
    let index = children.findIndex(
      (child) =>
        child.from <= position &&
        position < child.to &&
        type.isInSet(child.node.marks)
    );
    if (index < 0 && atEnd)
      index = children.findIndex(
        (child) => child.to === position && type.isInSet(child.node.marks)
      );
    if (index < 0) return undefined;
    const mark = type.isInSet(children[index].node.marks)!;
    let first = index;
    let last = index;
    while (first > 0 && mark.isInSet(children[first - 1].node.marks)) first--;
    while (
      last < children.length - 1 &&
      mark.isInSet(children[last + 1].node.marks)
    )
      last++;
    return {
      from: children[first].from,
      to: children[last].to,
      attrs: mark.attrs
    };
  };
  /** The whole link around a position, as one range and its address. */
  const linkAround = (state: EditorState, position: number, atEnd = true) => {
    const found = markAround(state, position, schema.marks.link, atEnd);
    return found && { ...found, href: String(found.attrs.href ?? '') };
  };
  /** From the keyboard the editor has focus, so its selection is current. */
  const addLink = (fromKeyboard = false) => {
    if (!view) return;
    const remembered =
      !fromKeyboard &&
      contextualFormatting &&
      textToolbar.visible &&
      rememberedTextSelection;
    const { from, to } = remembered || view.state.selection;
    // Code blocks and other plain-text blocks take no links.
    if (
      !view.state.doc
        .resolve(from)
        .parent.type.allowsMarkType(schema.marks.link)
    )
      return;
    if (from === to) {
      linkEdit = linkAround(view.state, from) ?? { from, to };
      return;
    }
    // A selection within one link edits that link; any other selection is
    // what the new address applies to, starting from a link it touches.
    const link =
      linkAround(view.state, from, false) ??
      linkAround(view.state, to - 1, false);
    linkEdit =
      link && link.from <= from && to <= link.to
        ? link
        : { from, to, attrs: link?.attrs, href: link?.href };
  };
  const finishLink = (transaction?: Transaction) => {
    linkEdit = undefined;
    if (transaction) view.dispatch(transaction.scrollIntoView());
    // The closing dialog hands focus back to the editor, which collapses the
    // browser's selection; restore the edited range after it has done so.
    void tick().then(() => queueMicrotask(() => view?.focus()));
  };
  const saveLink = ({ href, label }: { href: string; label?: string }) => {
    if (!linkEdit) return;
    const type = schema.marks.link;
    const { from, to, attrs } = linkEdit;
    const mark = type.create({ ...attrs, href });
    const transaction = view.state.tr;
    if (from === to) {
      // Nothing was selected: the link brings its own text.
      const text = label || href;
      const marks = (
        view.state.storedMarks ?? view.state.doc.resolve(from).marks()
      ).filter((item) => item.type !== type);
      transaction.insert(from, schema.text(text, [...marks, mark]));
      transaction.setSelection(
        TextSelection.create(transaction.doc, from + text.length)
      );
      transaction.removeStoredMark(type);
    } else {
      transaction.removeMark(from, to, type).addMark(from, to, mark);
    }
    finishLink(transaction);
  };
  const removeLink = () => {
    if (!linkEdit) return;
    finishLink(
      view.state.tr.removeMark(linkEdit.from, linkEdit.to, schema.marks.link)
    );
  };
  /** Marks the selection, or the language run at the caret, as a language. */
  const addLanguage = () => {
    if (!view) return;
    const type = schema.marks.language;
    const remembered =
      contextualFormatting && textToolbar.visible && rememberedTextSelection;
    const { from, to } = remembered || view.state.selection;
    if (!view.state.doc.resolve(from).parent.type.allowsMarkType(type)) return;
    const run =
      from === to
        ? markAround(view.state, from, type)
        : markAround(view.state, from, type, false);
    languageEdit =
      run && run.from <= from && to <= run.to
        ? { from: run.from, to: run.to, lang: String(run.attrs.lang ?? '') }
        : { from, to };
  };
  const finishLanguage = (transaction?: Transaction) => {
    languageEdit = undefined;
    if (transaction) view.dispatch(transaction.scrollIntoView());
    void tick().then(() => queueMicrotask(() => view?.focus()));
  };
  const saveLanguage = (lang: string) => {
    if (!languageEdit) return;
    const { from, to } = languageEdit;
    const mark = schema.marks.language.create({ lang });
    const transaction = view.state.tr;
    // At a bare caret the mark applies to what is typed next.
    if (from === to) transaction.addStoredMark(mark);
    else
      transaction
        .removeMark(from, to, schema.marks.language)
        .addMark(from, to, mark);
    finishLanguage(transaction);
  };
  const removeLanguage = () => {
    if (!languageEdit) return;
    finishLanguage(
      view.state.tr.removeMark(
        languageEdit.from,
        languageEdit.to,
        schema.marks.language
      )
    );
  };
  const openDocxImport = () => {
    paletteOpen = false;
    docxNotice = '';
    docxDialog = true;
  };
  const closeDocxImport = () => {
    docxDialog = false;
    insertionTarget = null;
  };
  const insertDocxContent = (result: {
    html: string;
    blockCount: number;
    warnings: string[];
  }) => {
    if (hidden.value.length + result.html.length > 245_000) {
      docxNotice = t('importTooLarge');
      docxDialog = false;
      return;
    }
    const source = new window.DOMParser().parseFromString(
      `<div>${result.html}</div>`,
      'text/html'
    ).body.firstElementChild as HTMLElement;
    const parsed = ProseMirrorDOMParser.fromSchema(schema).parse(source);
    const imported = parsed.copy(allowedContent(parsed.content));
    if (!imported.childCount) {
      docxNotice = t('importNoElements');
      return;
    }
    const targeted = insertionTarget
      ? topLevelBlockAt(insertionTarget.index)
      : null;
    const current = targeted ?? currentTopLevelBlock();
    const targetedPoint = insertionTarget
      ? insertionPoint(
          view.state.doc,
          insertionTarget.index,
          insertionTarget.side
        )
      : null;
    const insertAt =
      targetedPoint ??
      (current
        ? current.offset + current.node.nodeSize
        : view.state.doc.content.size);
    const insertedIndex = targeted
      ? targeted.index + (insertionTarget?.side === 'below' ? 1 : 0)
      : current
        ? current.index + 1
        : 0;
    let transaction = view.state.tr.insert(insertAt, imported.content);
    transaction = transaction.setSelection(
      TextSelection.near(
        transaction.doc.resolve(
          Math.min(insertAt + 1, transaction.doc.content.size)
        )
      )
    );
    const before = view.state.doc;
    view.dispatch(transaction.scrollIntoView());
    if (view.state.doc === before) {
      // The allowed-blocks filter refused the import.
      docxNotice = t('importNoElements');
      return;
    }
    docxDialog = false;
    insertionTarget = null;
    view.focus();
    docxNotice = result.warnings.length
      ? t('importedElementsReview', {
          count: imported.childCount,
          warnings: result.warnings.slice(0, 3).join(' ')
        })
      : t('importedElements', { count: imported.childCount });
    requestAnimationFrame(() => showBlockToolbar(insertedIndex));
  };
  const finishMountedDialog = (saved: boolean) => {
    if (!dialogFromMount) return;
    dialogFromMount = false;
    onblockdialogclose?.(saved);
  };
  const insertNode = (node: ProseMirrorNode) => {
    if (!editingRange) {
      dialog = null;
      insertTopLevelBlock(node, true);
      finishMountedDialog(true);
      return;
    }
    const existing = view.state.doc.nodeAt(editingRange.from);
    const replacement = existing?.attrs.blockId
      ? node.type.create(
          { ...node.attrs, blockId: existing.attrs.blockId },
          node.content,
          node.marks
        )
      : node;
    const transaction = view.state.tr.replaceWith(
      editingRange.from,
      editingRange.to,
      replacement
    );
    view.dispatch(transaction.scrollIntoView());
    editingRange = null;
    dialog = null;
    view.focus();
    finishMountedDialog(true);
  };
  const startBlock = (
    kind: 'figure' | 'highlight' | 'quote' | 'gallery' | 'mermaid'
  ) => {
    paletteOpen = false;
    editingRange = null;
    if (kind === 'figure') figureItem = null;
    if (kind === 'highlight')
      highlight = {
        accent: 'blue',
        eyebrow: '',
        heading: '',
        text: '',
        href: '',
        label: ''
      };
    if (kind === 'quote')
      quoteCard = { accent: 'yellow', quote: '', attribution: '' };
    if (kind === 'gallery') {
      galleryLabel = editorMessages.photoGallery;
      galleryItems = [];
    }
    if (kind === 'mermaid') {
      mermaid = {
        source: 'flowchart LR\n  A[Start] --> B[Finish]',
        title: '',
        description: '',
        caption: ''
      };
      mermaidValid = false;
      mermaidMessage = '';
    }
    dialog = kind;
  };
  const insertPaletteElement = (kind: PaletteBlockKind) => {
    if (kind === 'paragraph') insertTextBlock('paragraph');
    else if (kind === 'heading2') insertTextBlock('heading', 2);
    else if (kind === 'heading3') insertTextBlock('heading', 3);
    else if (kind === 'bulletList') insertListBlock('bullet_list');
    else if (kind === 'orderedList') insertListBlock('ordered_list');
    else if (kind === 'blockquote') insertBlockquote();
    else if (kind === 'code') insertCodeBlock();
    else if (kind === 'mermaid') startBlock('mermaid');
    else if (kind === 'table') insertTable();
    else if (kind === 'address') insertAddress();
    else if (kind === 'highlight') startBlock('highlight');
    else if (kind === 'quoteCard') startBlock('quote');
    else if (kind === 'figure') startBlock('figure');
    else if (kind === 'gallery') startBlock('gallery');
    else if (kind.startsWith('data:')) {
      const definition = dataBlockDefinition(kind.slice('data:'.length));
      if (definition) startDataBlock(definition);
    } else {
      const managed = availableDynamicBlocks.find(
        (block) => `managed:${block.kind}` === kind
      );
      if (managed) insertDynamicBlock(managed);
    }
  };
  const startDataBlock = (definition: DataBlockDefinition) => {
    paletteOpen = false;
    editingRange = null;
    dataDialog = {
      definition,
      values: initialDataBlockValues(definition),
      editing: false
    };
  };
  const parsedValues = (raw: unknown): Record<string, unknown> => {
    try {
      const value = JSON.parse(String(raw));
      return value && typeof value === 'object' && !Array.isArray(value)
        ? value
        : {};
    } catch {
      return {};
    }
  };
  const saveDataBlock = (values: Record<string, unknown>) => {
    const current = dataDialog;
    if (!current) return;
    dataDialog = null;
    insertNode(
      schema.nodes.dataBlock.create({
        kind: current.definition.kind,
        schemaVersion: current.definition.schemaVersion,
        values: JSON.stringify(values)
      })
    );
  };
  const closeDataDialog = () => {
    dataDialog = null;
    editingRange = null;
    insertionTarget = null;
    finishMountedDialog(false);
  };
  const editBlock = (node: ProseMirrorNode, pos: number) => {
    if (readonly) return false;
    if (node.type.name === 'dataBlock') {
      const definition = dataBlockDefinition(String(node.attrs.kind));
      if (!definition) return false;
      editingRange = { from: pos, to: pos + node.nodeSize };
      dataDialog = {
        definition,
        values: parsedValues(node.attrs.values),
        editing: true
      };
      return true;
    }
    if (
      !['figure', 'highlight', 'quoteCard', 'gallery', 'mermaid'].includes(
        node.type.name
      )
    )
      return false;
    editingRange = { from: pos, to: pos + node.nodeSize };
    if (node.type.name === 'figure') {
      figureItem = {
        id: node.attrs.mediaId,
        src: node.attrs.src,
        alt: node.attrs.alt,
        caption: node.attrs.caption,
        kind: node.attrs.kind === 'video' ? 'video' : 'image',
        aspect: node.attrs.aspect ?? 'auto',
        focalX: Number(node.attrs.focalX ?? 50),
        focalY: Number(node.attrs.focalY ?? 50),
        width: Number(node.attrs.width) || null,
        height: Number(node.attrs.height) || null,
        captionsSrc: node.attrs.captionsSrc ?? '',
        captionsLocale: node.attrs.captionsLocale || locale,
        captionsLabel: node.attrs.captionsLabel || defaultCaptionsLabel
      };
      dialog = 'figure';
    }
    if (node.type.name === 'highlight') {
      highlight = { ...node.attrs } as typeof highlight;
      dialog = 'highlight';
    }
    if (node.type.name === 'quoteCard') {
      quoteCard = { ...node.attrs } as typeof quoteCard;
      dialog = 'quote';
    }
    if (node.type.name === 'mermaid') {
      mermaid = {
        source: String(node.attrs.source ?? ''),
        title: String(node.attrs.title ?? ''),
        description: String(node.attrs.description ?? ''),
        caption: String(node.attrs.caption ?? '')
      };
      mermaidValid = false;
      mermaidMessage = '';
      dialog = 'mermaid';
    }
    if (node.type.name === 'gallery') {
      galleryLabel = node.attrs.label;
      galleryItems = JSON.parse(node.attrs.items);
      dialog = 'gallery';
    }
    return true;
  };
  const editBlockAt = (index: number) => {
    const current = topLevelBlockAt(index);
    if (current) editBlock(current.node, current.offset);
  };
  const closeDialog = () => {
    dialog = null;
    editingRange = null;
    insertionTarget = null;
    finishMountedDialog(false);
  };
  const saveHighlight = () =>
    insertNode(schema.nodes.highlight.create(highlight));
  const saveQuote = () => insertNode(schema.nodes.quoteCard.create(quoteCard));
  const saveMermaid = () => {
    if (!mermaidValid) return;
    insertNode(schema.nodes.mermaid.create(mermaid));
  };
  const saveGallery = () => {
    if (galleryItems.length)
      insertNode(
        schema.nodes.gallery.create({
          label: galleryLabel,
          items: JSON.stringify(galleryItems)
        })
      );
  };
  const aspectForAsset = (asset: MediaPickerAsset): MediaAspect => {
    if (!asset.width || !asset.height)
      return asset.mimeType?.startsWith('video/') ? '16-9' : '4-3';
    const ratio = asset.width / asset.height;
    const presets: Array<[MediaAspect, number]> = [
      ['16-9', 16 / 9],
      ['4-3', 4 / 3],
      ['3-2', 3 / 2],
      ['1-1', 1],
      ['9-16', 9 / 16]
    ];
    return presets.sort(
      (left, right) => Math.abs(left[1] - ratio) - Math.abs(right[1] - ratio)
    )[0][0];
  };
  const saveFigure = () => {
    if (figureItem)
      insertNode(
        schema.nodes.figure.create({
          mediaId: figureItem.id,
          src: figureItem.src,
          alt: figureItem.alt,
          caption: figureItem.caption,
          kind: figureItem.kind,
          aspect: figureItem.aspect,
          focalX: figureItem.focalX,
          focalY: figureItem.focalY,
          width: figureItem.width,
          height: figureItem.height,
          captionsSrc: figureItem.captionsSrc ?? '',
          captionsLocale: figureItem.captionsLocale || locale,
          captionsLabel: figureItem.captionsLabel || defaultCaptionsLabel
        })
      );
  };
  const chooseFigureAsset = (asset: MediaPickerAsset) => {
    figureItem = {
      id: asset.id,
      src: asset.src,
      alt: asset.localizations[locale] ?? '',
      caption: '',
      kind: asset.mimeType?.startsWith('video/') ? 'video' : 'image',
      aspect: aspectForAsset(asset),
      focalX: asset.focalX,
      focalY: asset.focalY,
      width: asset.width,
      height: asset.height,
      captionsSrc: '',
      captionsLocale: locale,
      captionsLabel: defaultCaptionsLabel
    };
  };
  const chooseFigureCaptions = (asset: MediaPickerAsset) => {
    if (!figureItem || asset.mimeType !== 'text/vtt') return;
    figureItem.captionsSrc = asset.src;
  };
  const videoAccessibilityReady = (item: GalleryItem) =>
    item.kind !== 'video' ||
    Boolean(
      item.alt.trim() &&
      mediaIdFromSource(item.captionsSrc) &&
      item.captionsLocale?.trim() &&
      item.captionsLabel?.trim()
    );
  const chooseGalleryCaptions = (index: number, asset: MediaPickerAsset) => {
    if (asset.mimeType !== 'text/vtt') return;
    const item = galleryItems[index];
    if (item) item.captionsSrc = asset.src;
  };
  const chooseGalleryAsset = (asset: MediaPickerAsset) => {
    if (galleryItems.some((item) => item.id === asset.id)) return;
    galleryItems = [
      ...galleryItems,
      {
        id: asset.id,
        src: asset.src,
        alt: asset.localizations[locale] ?? '',
        caption: '',
        kind: asset.mimeType?.startsWith('video/') ? 'video' : 'image',
        aspect: aspectForAsset(asset),
        focalX: asset.focalX,
        focalY: asset.focalY,
        width: asset.width,
        height: asset.height,
        captionsSrc: '',
        captionsLocale: locale,
        captionsLabel: defaultCaptionsLabel
      }
    ];
  };

  // A data block shows the site's own component as a preview, inert so it
  // never takes focus or clicks; without one it shows its text values.
  const dataBlockView = (initial: ProseMirrorNode) => {
    let node = initial;
    const dom = document.createElement('div');
    dom.className = 'editor-data-block';
    dom.contentEditable = 'false';
    const heading = document.createElement('div');
    heading.className = 'editor-data-block-label';
    const preview = document.createElement('div');
    preview.className = 'editor-data-block-preview';
    preview.inert = true;
    dom.append(heading, preview);
    let instance: Record<string, unknown> | undefined;
    const render = () => {
      if (instance) void unmount(instance);
      instance = undefined;
      preview.replaceChildren();
      const kind = String(node.attrs.kind);
      const definition = dataBlockDefinition(kind);
      const label = definition ? dataBlockLabel(definition) : kind;
      heading.textContent = label;
      dom.setAttribute('aria-label', label);
      const values = parsedValues(node.attrs.values);
      const resolved = dataBlockComponent(rendering, {
        kind,
        schemaVersion: Number(node.attrs.schemaVersion),
        values
      });
      if (resolved) {
        instance = mountComponent(resolved.component, {
          target: preview,
          context: editorContexts,
          props: {
            values: resolved.values,
            kind,
            blockId: node.attrs.blockId ?? undefined,
            media: rendering?.media?.() ?? {},
            references: rendering?.references?.() ?? {},
            preview: true
          }
        });
        return;
      }
      const summary = dataBlockSummary(definition, values);
      preview.textContent =
        summary.length > 160 ? `${summary.slice(0, 159)}…` : summary;
      if (!summary) preview.textContent = td('noPreview');
    };
    render();
    return {
      dom,
      update(next: ProseMirrorNode) {
        if (next.type !== node.type) return false;
        const changed =
          next.attrs.values !== node.attrs.values ||
          next.attrs.kind !== node.attrs.kind ||
          next.attrs.schemaVersion !== node.attrs.schemaVersion;
        node = next;
        if (changed) render();
        return true;
      },
      ignoreMutation: () => true,
      destroy() {
        if (instance) void unmount(instance);
      }
    };
  };

  /** A sealed block: a look at its layout, and why it is sealed. */
  const keptBlockView = (node: ProseMirrorNode) => {
    const dom = document.createElement('div');
    dom.className = 'editor-data-block';
    dom.contentEditable = 'false';
    dom.setAttribute('role', 'group');
    dom.setAttribute('aria-label', t('keptBlock'));
    const note = document.createElement('div');
    note.className = 'editor-data-block-label';
    note.lang = format.language;
    note.textContent = t('keptBlockHelp');
    const preview = document.createElement('div');
    preview.className = 'editor-data-block-preview';
    // Not inert: it holds nothing to operate, and a screen reader reads it.
    preview.append(keptBlockPreview(keptBlocks.get(node.attrs.key) ?? ''));
    if (!readonly) dom.append(note);
    dom.append(preview);
    return { dom, ignoreMutation: () => true };
  };

  onMount(() => {
    let editorReady = false;
    const parser = new window.DOMParser();
    const contentParser = ProseMirrorDOMParser.fromSchema(schema);
    const sealed = sealUnknownBlocks(
      value,
      (element) =>
        contentParser.rules.some(
          (rule) => 'tag' in rule && element.matches(String(rule.tag))
        ),
      createEditorId()
    );
    keptBlocks = sealed.sources;
    const source = parser.parseFromString(
      `<div>${sealed.html}</div>`,
      'text/html'
    ).body.firstElementChild as HTMLElement;
    const doc = contentParser.parse(source);
    view = new EditorView(mount, {
      editable: () => !readonly,
      state: EditorState.create({
        doc,
        plugins: [
          history(),
          keymap({
            Enter: splitListItem(schema.nodes.list_item),
            Tab: goToNextCell(1),
            'Shift-Tab': goToNextCell(-1),
            'Mod-k': () => {
              addLink(true);
              return true;
            },
            'Mod-z': undo,
            'Mod-y': redo,
            'Mod-Shift-z': redo
          }),
          keymap(baseKeymap),
          tableEditing(),
          blockHandles,
          stableBlockIds,
          allowedBlocksOnly
        ]
      }),
      attributes: inline
        ? { class: 'rendered-content frontend-editor-document' }
        : {},
      nodeViews: {
        dataBlock: dataBlockView,
        keptBlock: keptBlockView,
        ...(managedBlockRenderer
          ? {
              dynamicBlock(node: ProseMirrorNode) {
                const dom = document.createElement('div');
                dom.className = 'inline-managed-block-node';
                dom.contentEditable = 'false';
                dom.setAttribute(
                  'aria-label',
                  String(node.attrs.label || t('managedPageSection'))
                );
                const cleanup = managedBlockRenderer(
                  {
                    kind: String(node.attrs.kind),
                    label: String(node.attrs.label)
                  },
                  dom
                );
                return {
                  dom,
                  stopEvent: () => true,
                  ignoreMutation: () => true,
                  destroy: () => {
                    if (typeof cleanup === 'function') cleanup();
                  }
                };
              }
            }
          : {})
      },
      dispatchTransaction(transaction) {
        // Read-only stops what the view itself does not: a double-click's
        // dialog, a drop, a toolbar. Block ids may still be assigned.
        if (
          readonly &&
          transaction.docChanged &&
          !transaction.getMeta('ensureBlockIds')
        )
          return;
        // Documents are immutable: the same document means the step, and any
        // a plugin appended to it, left the content alone.
        const before = view.state.doc;
        view.updateState(view.state.apply(transaction));
        if (view.state.doc !== before) sync(editorReady);
        refreshBlockState();
      },
      // `_pos` is where the pointer landed: past the block, for its lower half.
      handleDoubleClickOn: (_view, _pos, node, nodePos) =>
        editBlock(node, nodePos),
      handleClickOn: (_view, _pos, _node, nodePos) => {
        showBlockToolbar(view.state.doc.resolve(nodePos).index(0));
        return false;
      },
      handleDOMEvents: {
        // A link in text being edited is text, not a way off the page: the
        // router would otherwise follow it, taking the editor with it.
        click: (_view: EditorView, event: Event) => {
          if ((event.target as Element | null)?.closest?.('a[href]'))
            event.preventDefault();
          return false;
        },
        ...(contextualFormatting
          ? {
              focus: () => {
                requestAnimationFrame(positionTextToolbar);
                return false;
              },
              blur: () => {
                requestAnimationFrame(positionTextToolbar);
                return false;
              }
            }
          : {}),
        ...(inline
          ? {
              mouseover: (_view: EditorView, event: Event) => {
                const block = (
                  event.target as Element | null
                )?.closest<HTMLElement>('.editor-content-block');
                const index = Number(block?.dataset.blockIndex);
                if (block && Number.isInteger(index)) showBlockToolbar(index);
                return false;
              },
              focusin: (_view: EditorView, event: Event) => {
                const block = (
                  event.target as Element | null
                )?.closest<HTMLElement>('.editor-content-block');
                const index = Number(block?.dataset.blockIndex);
                if (block && Number.isInteger(index)) showBlockToolbar(index);
                return false;
              }
            }
          : {})
      }
    });
    // Not a step to undo: the ids tell which block was loaded with which HTML.
    view.dispatch(
      view.state.tr
        .setMeta('ensureBlockIds', true)
        .setMeta('addToHistory', false)
    );
    loadedHtml = loadedBlocks(value, view.state.doc, keptBlocks);
    const reposition = () => {
      if (blockToolbarVisible) positionBlockToolbar(activeBlock.index);
      positionTextToolbar();
    };
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    sync(false);
    refreshBlockState();
    editorReady = true;
    if (openBlockDialogOnMount)
      requestAnimationFrame(() => {
        const first = topLevelBlockAt(0);
        if (first && editBlock(first.node, first.offset))
          dialogFromMount = true;
      });
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
      destroyed = true;
      view.destroy();
    };
  });
</script>

{#if !inline && !translation}
  <div
    class={['block-editor-chrome', { compact: variant === 'compact' }]}
    lang={format.language}
  >
    <div
      class="block-editor-toolbar"
      role="toolbar"
      aria-label={t('toolbarLabel')}
    >
      {#if !translation}<button
          class="block-inserter-trigger"
          type="button"
          aria-expanded={paletteOpen}
          onclick={() => {
            insertionTarget = null;
            paletteOpen = !paletteOpen;
          }}
        >
          <Plus aria-hidden="true" /><span class="cms-tip">
            {t('addBlock')}
          </span>
        </button>{/if}
      <span class="current-block-label">
        <GripVertical aria-hidden="true" /><strong>
          {blockState.label}
        </strong><span>
          {blockState.count ? blockState.index + 1 : 0}/{blockState.count}
        </span>
      </span>
      <div class="block-format-actions" aria-label={t('formatGroupLabel')}>
        <button
          type="button"
          onclick={() => command(setBlockType(schema.nodes.paragraph))}
        >
          <Pilcrow aria-hidden="true" /><span class="cms-tip">
            {t('transformParagraph')}
          </span>
        </button>
        {#if allows('heading-2')}<button
            type="button"
            onclick={() =>
              command(setBlockType(schema.nodes.heading, { level: 2 }))}
          >
            <Heading2 aria-hidden="true" /><span class="cms-tip">
              {t('transformHeading2')}
            </span>
          </button>{/if}
        {#if allows('heading-3')}<button
            type="button"
            onclick={() =>
              command(setBlockType(schema.nodes.heading, { level: 3 }))}
          >
            <Heading3 aria-hidden="true" /><span class="cms-tip">
              {t('transformHeading3')}
            </span>
          </button>{/if}
        <button
          type="button"
          onclick={() => command(toggleMark(schema.marks.strong))}
        >
          <Bold aria-hidden="true" /><span class="cms-tip">
            {t('bold')}
          </span>
        </button>
        <button
          type="button"
          onclick={() => command(toggleMark(schema.marks.em))}
        >
          <Italic aria-hidden="true" /><span class="cms-tip">
            {t('italic')}
          </span>
        </button>
        {#if allows('bullet-list')}<button
            type="button"
            onclick={() => command(wrapInList(schema.nodes.bullet_list))}
          >
            <List aria-hidden="true" /><span class="cms-tip">
              {t('bulletedList')}
            </span>
          </button>{/if}
        {#if allows('ordered-list')}<button
            type="button"
            onclick={() => command(wrapInList(schema.nodes.ordered_list))}
          >
            <ListOrdered aria-hidden="true" /><span class="cms-tip">
              {t('numberedList')}
            </span>
          </button>{/if}
        {#if allows('blockquote')}<button
            type="button"
            onclick={() => command(wrapIn(schema.nodes.blockquote))}
          >
            <Quote aria-hidden="true" /><span class="cms-tip">
              {t('blockquote')}
            </span>
          </button>{/if}
        <button
          type="button"
          aria-keyshortcuts="Control+K Meta+K"
          onclick={() => addLink()}
        >
          <Link aria-hidden="true" /><span class="cms-tip">
            {t('addOrEditLink')}
          </span>
        </button>
        <button type="button" onclick={addLanguage}>
          <Languages aria-hidden="true" /><span class="cms-tip">
            {t('markLanguageChange')}
          </span>
        </button>
        {#if tableActive}
          <button type="button" onclick={() => command(addRowAfter)}>
            <ListPlus aria-hidden="true" /><span class="cms-tip">
              {t('tableAddRowBelow')}
            </span>
          </button>
          <button type="button" onclick={() => command(deleteRow)}>
            <ListX aria-hidden="true" /><span class="cms-tip">
              {t('tableDeleteRow')}
            </span>
          </button>
          <button type="button" onclick={() => command(addColumnAfter)}>
            <Columns3 aria-hidden="true" /><span class="cms-tip">
              {t('tableAddColumnRight')}
            </span>
          </button>
          <button type="button" onclick={() => command(deleteColumn)}>
            <Trash2 aria-hidden="true" /><span class="cms-tip">
              {t('tableDeleteColumn')}
            </span>
          </button>
          <button type="button" onclick={() => command(toggleHeaderRow)}>
            <PanelTop aria-hidden="true" /><span class="cms-tip">
              {t('tableToggleHeaderRow')}
            </span>
          </button>
        {/if}
        <button type="button" onclick={() => command(undo)}>
          <Undo2 aria-hidden="true" /><span class="cms-tip">
            {tc('undo')}
          </span>
        </button>
        <button type="button" onclick={() => command(redo)}>
          <Redo2 aria-hidden="true" /><span class="cms-tip">
            {t('redo')}
          </span>
        </button>
        {#if translation && activeBlock.editable}<button
            type="button"
            onclick={() => editBlockAt(activeBlock.index)}
          >
            <Pencil aria-hidden="true" /><span class="cms-tip">
              {t('editBlockLabel', { label: activeBlock.label })}
            </span>
          </button>{/if}
      </div>
      {#if !translation}<span class="toolbar-divider" aria-hidden="true"></span>
        <button
          type="button"
          onclick={() => moveCurrentBlock(-1)}
          disabled={blockState.index <= 0}
        >
          <ArrowUp aria-hidden="true" /><span class="cms-tip">
            {t('moveCurrentBlockUp')}
          </span>
        </button>
        <button
          type="button"
          onclick={() => moveCurrentBlock(1)}
          disabled={!blockState.count ||
            blockState.index >= blockState.count - 1}
        >
          <ArrowDown aria-hidden="true" /><span class="cms-tip">
            {t('moveCurrentBlockDown')}
          </span>
        </button>
        <button
          class="block-delete-button"
          type="button"
          onclick={deleteCurrentBlock}
          disabled={!blockState.count}
        >
          <Trash2 aria-hidden="true" /><span class="cms-tip">
            {t('removeCurrentBlock')}
          </span>
        </button>{/if}
    </div>
  </div>
{/if}

<div
  bind:this={editorSurface}
  class={{
    'inline-editor-surface': inline,
    'full-editor-surface': !inline,
    'translation-editor-surface': translation
  }}
  role="group"
  aria-label={ariaLabel ??
    (inline ? t('inlineEditorLabel') : t('pageEditorLabel'))}
  aria-describedby={ariaDescribedBy}
  ondragovercapture={handleInlineDragOver}
  ondropcapture={handleInlineDrop}
>
  <div
    class={['prosemirror-shell', { 'inline-prosemirror-shell': inline }]}
    bind:this={mount}
  ></div>

  {#if paletteGuide}
    <div
      class="editor-palette-insertion-guide"
      data-cms-ui
      aria-hidden="true"
      style={`top:${paletteGuide.top}px;left:${paletteGuide.left}px;width:${paletteGuide.width}px`}
    ></div>
  {/if}

  <!-- A text-only field keeps to the text toolbar: Enter makes blocks, and
       the block toolbar would sit over a small field's text. -->
  {#if inline && !textOnly && blockToolbarVisible && activeBlock.count}
    <div
      bind:this={blockToolbarElement}
      class="inline-block-toolbar"
      data-cms-ui
      role="toolbar"
      lang={format.language}
      aria-label={t('blockControlsLabel', { label: activeBlock.label })}
      style={`top:${blockToolbarTop}px;right:${blockToolbarRight}px`}
    >
      <button
        class="inline-block-drag"
        type="button"
        draggable="true"
        ondragstart={(event) => {
          draggingBlockIndex = activeBlock.index;
          if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', String(activeBlock.index));
          }
        }}
        ondragend={finishBlockDrag}
        title={t('dragToReorderBlock', { label: activeBlock.label })}
      >
        <GripVertical aria-hidden="true" /><span>{activeBlock.label}</span>
      </button>
      {#if activeBlock.duplicable}<button
          type="button"
          onclick={() => duplicateBlock(activeBlock.index)}
        >
          <Copy aria-hidden="true" /><span class="cms-tip">
            {t('duplicateBlockLabel', { label: activeBlock.label })}
          </span>
        </button>{/if}
      <button
        type="button"
        aria-expanded={paletteOpen}
        onclick={() => openInserter(activeBlock.index, 'below')}
      >
        <Plus aria-hidden="true" /><span class="cms-tip">
          {t('addBlockNearLabel', { label: activeBlock.label })}
        </span>
      </button>
      {#if activeBlock.editable}<button
          type="button"
          onclick={() => editBlockAt(activeBlock.index)}
        >
          <Pencil aria-hidden="true" /><span class="cms-tip">
            {t('editBlockLabel', { label: activeBlock.label })}
          </span>
        </button>{/if}
      <button
        type="button"
        aria-expanded={moreOpen}
        onclick={() => (moreOpen = !moreOpen)}
      >
        <Ellipsis aria-hidden="true" /><span class="cms-tip">
          {t('moreActionsForLabel', { label: activeBlock.label })}
        </span>
      </button>
      {#if moreOpen}
        <div
          class="inline-block-more"
          role="group"
          aria-label={t('moreBlockActions')}
        >
          {#if activeBlock.type === 'table'}
            <button type="button" onclick={() => command(addRowAfter)}>
              <ListPlus aria-hidden="true" />{t('addRowBelow')}
            </button>
            <button type="button" onclick={() => command(deleteRow)}>
              <ListX aria-hidden="true" />{t('deleteRowMenu')}
            </button>
            <button type="button" onclick={() => command(addColumnAfter)}>
              <Columns3 aria-hidden="true" />{t('addColumnMenu')}
            </button>
            <button type="button" onclick={() => command(deleteColumn)}>
              <Trash2 aria-hidden="true" />{t('deleteColumnMenu')}
            </button>
            <button type="button" onclick={() => command(toggleHeaderRow)}>
              <PanelTop aria-hidden="true" />{t('toggleHeaderRowMenu')}
            </button>
          {/if}
          <button
            type="button"
            onclick={() => moveBlock(activeBlock.index, -1)}
            disabled={activeBlock.index === 0}
          >
            <ArrowUp aria-hidden="true" />{t('moveUp')}
          </button>
          <button
            type="button"
            onclick={() => moveBlock(activeBlock.index, 1)}
            disabled={activeBlock.index >= activeBlock.count - 1}
          >
            <ArrowDown aria-hidden="true" />{t('moveDown')}
          </button>
          <button
            class="danger"
            type="button"
            onclick={() => deleteBlock(activeBlock.index)}
          >
            <Trash2 aria-hidden="true" />{t('deleteBlockMenu')}
          </button>
        </div>
      {/if}
    </div>
  {/if}

  {#if contextualFormatting && textToolbar.visible}
    <div
      bind:this={textToolbarElement}
      data-cms-ui
      class={[
        'inline-text-toolbar',
        { 'translation-context-toolbar': translation }
      ]}
      lang={format.language}
      role="toolbar"
      tabindex="-1"
      aria-label={t('contextualLabel')}
      style={`top:${textToolbar.top}px;left:${textToolbar.left}px`}
      onpointerdown={(event) => event.preventDefault()}
      onfocusout={() => requestAnimationFrame(positionTextToolbar)}
    >
      {#if textFormattingAvailable}
        {#if allows('paragraph')}<button
            type="button"
            onclick={() => command(setBlockType(schema.nodes.paragraph))}
          >
            <Pilcrow aria-hidden="true" /><span class="cms-tip">
              {t('textParagraph')}
            </span>
          </button>{/if}
        {#if allows('heading-2')}<button
            type="button"
            onclick={() =>
              command(setBlockType(schema.nodes.heading, { level: 2 }))}
          >
            <Heading2 aria-hidden="true" /><span class="cms-tip">
              {t('headingLevel2')}
            </span>
          </button>{/if}
        {#if allows('heading-3')}<button
            type="button"
            onclick={() =>
              command(setBlockType(schema.nodes.heading, { level: 3 }))}
          >
            <Heading3 aria-hidden="true" /><span class="cms-tip">
              {t('headingLevel3')}
            </span>
          </button>{/if}
        <button
          type="button"
          onclick={() => command(toggleMark(schema.marks.strong))}
        >
          <Bold aria-hidden="true" /><span class="cms-tip">
            {t('bold')}
          </span>
        </button>
        <button
          type="button"
          onclick={() => command(toggleMark(schema.marks.em))}
        >
          <Italic aria-hidden="true" /><span class="cms-tip">
            {t('italic')}
          </span>
        </button>
        <button
          type="button"
          aria-keyshortcuts="Control+K Meta+K"
          onclick={() => addLink()}
        >
          <Link aria-hidden="true" /><span class="cms-tip">
            {t('addOrEditLink')}
          </span>
        </button>
      {/if}
      <button type="button" onclick={() => command(undo)}>
        <Undo2 aria-hidden="true" /><span class="cms-tip">
          {tc('undo')}
        </span>
      </button>
      <button type="button" onclick={() => command(redo)}>
        <Redo2 aria-hidden="true" /><span class="cms-tip">
          {t('redo')}
        </span>
      </button>
      {#if translation && activeBlock.editable}<button
          type="button"
          onclick={() => editBlockAt(activeBlock.index)}
        >
          <Pencil aria-hidden="true" /><span class="cms-tip">
            {t('editBlockLabel', { label: activeBlock.label })}
          </span>
        </button>{/if}
      {#if textFormattingAvailable}<button
          type="button"
          aria-expanded={textMoreOpen}
          onclick={() => (textMoreOpen = !textMoreOpen)}
        >
          <Ellipsis aria-hidden="true" /><span class="cms-tip">
            {t('moreFormatting')}
          </span>
        </button>{/if}
      {#if textFormattingAvailable && textMoreOpen}
        <div
          class="inline-text-more"
          role="group"
          aria-label={t('moreTextFormatting')}
        >
          {#if allows('bullet-list')}<button
              type="button"
              onclick={() => {
                command(wrapInList(schema.nodes.bullet_list));
                textMoreOpen = false;
              }}
            >
              <List aria-hidden="true" />{t('bulletedList')}
            </button>{/if}
          {#if allows('ordered-list')}<button
              type="button"
              onclick={() => {
                command(wrapInList(schema.nodes.ordered_list));
                textMoreOpen = false;
              }}
            >
              <ListOrdered aria-hidden="true" />{t('numberedList')}
            </button>{/if}
          {#if allows('blockquote')}<button
              type="button"
              onclick={() => {
                command(wrapIn(schema.nodes.blockquote));
                textMoreOpen = false;
              }}
            >
              <Quote aria-hidden="true" />{t('blockquote')}
            </button>{/if}
          <button
            type="button"
            onclick={() => {
              addLanguage();
              textMoreOpen = false;
            }}
          >
            <Languages aria-hidden="true" />{t('languageChange')}
          </button>
        </div>
      {/if}
    </div>
  {/if}
</div>

<ElementPalette
  open={paletteOpen}
  elements={availablePaletteElements}
  disabledKinds={disabledPaletteKinds}
  onclose={() => {
    paletteOpen = false;
    insertionTarget = null;
    draggingPaletteKind = null;
    clearBlockDropTarget();
  }}
  onpick={insertPaletteElement}
  onimportdocx={translation || variant === 'compact' || textOnly
    ? undefined
    : openDocxImport}
  ondragstart={(kind) => (draggingPaletteKind = kind)}
  ondragmove={handlePalettePointerMove}
  ondrop={handlePalettePointerDrop}
  ondragend={() => {
    draggingPaletteKind = null;
    clearBlockDropTarget();
  }}
/>
<textarea
  class="visually-hidden"
  bind:this={hidden}
  aria-hidden="true"
  tabindex="-1"
  name={submitValue ? name : undefined}>{value}</textarea
>
{#if docxNotice}<p
    class="form-status docx-import-notice"
    lang={format.language}
    aria-live="polite"
  >
    {docxNotice}
  </p>{/if}

{#if linkEdit}<LinkDialog
    title={linkEdit.href ? t('editLinkTitle') : t('addLinkTitle')}
    value={linkEdit.href ? { href: linkEdit.href } : undefined}
    text={linkEdit.from === linkEdit.to ? 'required' : 'hidden'}
    {locale}
    onsave={saveLink}
    onremove={removeLink}
    onclose={() => finishLink()}
  />{/if}

{#if languageEdit}<LanguageMarkDialog
    value={languageEdit.lang || undefined}
    onsave={saveLanguage}
    onremove={languageEdit.lang ? removeLanguage : undefined}
    onclose={() => finishLanguage()}
  />{/if}

{#if docxDialog}<DocxImportDialog
    onclose={closeDocxImport}
    onimport={insertDocxContent}
  />{/if}

{#if dialog}
  <EditorDialog
    title={dialog === 'figure'
      ? t('figureDialogTitle')
      : dialog === 'highlight'
        ? t('highlightDialogTitle')
        : dialog === 'quote'
          ? t('quoteDialogTitle')
          : dialog === 'mermaid'
            ? t('mermaidDialogTitle')
            : t('galleryDialogTitle')}
    description={t('blockDialogDescription')}
    closeLabel={t('closeBlockEditor')}
    size="wide"
    onclose={closeDialog}
  >
    <div class="content-block-card">
      {#if dialog === 'figure'}
        <MediaPicker
          acceptedMimeTypes={visualMimeTypes}
          selectedIds={figureItem ? [figureItem.id] : []}
          sourceLocale={locale}
          targetLocale={locale}
          onchoose={chooseFigureAsset}
          compact
        />
        {#if figureItem}
          <div class="figure-selection">
            {#if figureItem.kind === 'video'}
              <video
                src={figureItem.src}
                aria-label={t('selectedVideoPreview')}
                muted
                playsinline
                preload="metadata"
                style:object-position={`${figureItem.focalX}% ${figureItem.focalY}%`}
              ></video>
            {:else}
              <img
                src={figureItem.src}
                alt=""
                style:object-position={`${figureItem.focalX}% ${figureItem.focalY}%`}
              />
            {/if}
            <div>
              <div class="field">
                <label for="figure-alt">
                  {figureItem.kind === 'video'
                    ? t('videoLabelLocalized')
                    : t('alternativeTextLocalized')}
                </label><input id="figure-alt" bind:value={figureItem.alt} />
              </div>
              <div class="field">
                <label for="figure-caption">{t('captionLabel')}</label><input
                  id="figure-caption"
                  bind:value={figureItem.caption}
                />
              </div>
              <div class="field">
                <label for="figure-aspect">
                  {t('reservedAspectRatio')}
                </label><select
                  id="figure-aspect"
                  bind:value={figureItem.aspect}
                >
                  <option value="auto">{t('aspectAuto')}</option><option
                    value="16-9"
                  >
                    {t('aspectWide')}
                  </option><option value="4-3">
                    {t('aspectLandscape')}
                  </option><option value="3-2">
                    {t('aspectPhoto')}
                  </option><option value="1-1">
                    {t('aspectSquare')}
                  </option><option value="9-16">{t('aspectPortrait')}</option>
                </select>
              </div>
            </div>
          </div>
          {#if figureItem.kind === 'video'}
            <div class="content-block-card">
              <div class="two-column-fields">
                <div class="field">
                  <label for="figure-captions-language">
                    {t('captionLanguage')}
                  </label><input
                    id="figure-captions-language"
                    bind:value={figureItem.captionsLocale}
                    placeholder="en"
                    required
                  />
                </div>
                <div class="field">
                  <label for="figure-captions-label">
                    {t('trackLabel')}
                  </label><input
                    id="figure-captions-label"
                    bind:value={figureItem.captionsLabel}
                    placeholder={defaultCaptionsLabel}
                    required
                  />
                </div>
              </div>
              <div class="field">
                <label for="figure-captions-src">{t('webvttUrl')}</label><input
                  id="figure-captions-src"
                  bind:value={figureItem.captionsSrc}
                  placeholder="/media/…"
                  required
                />
              </div>
              <MediaPicker
                acceptedMimeTypes={captionMimeTypes}
                selectedIds={mediaIdFromSource(figureItem.captionsSrc)
                  ? [mediaIdFromSource(figureItem.captionsSrc)!]
                  : []}
                sourceLocale={locale}
                targetLocale={locale}
                onchoose={chooseFigureCaptions}
                compact
              />
            </div>
          {/if}
        {/if}
        <button
          class="button-primary"
          type="button"
          onclick={saveFigure}
          disabled={!figureItem || !videoAccessibilityReady(figureItem)}
        >
          <Save aria-hidden="true" />{t('placeMedia')}
        </button>
      {:else if dialog === 'mermaid'}
        <div class="field">
          <label for="mermaid-source">{t('mermaidDefinition')}</label>
          <textarea
            id="mermaid-source"
            bind:value={mermaid.source}
            rows="12"
            spellcheck="false"
            required></textarea>
          <p class="field-help">
            {t('mermaidSyntaxHelp')}
          </p>
        </div>
        <div class="two-column-fields">
          <div class="field">
            <label for="mermaid-title">{t('accessibleTitle')}</label>
            <input id="mermaid-title" bind:value={mermaid.title} required />
          </div>
          <div class="field">
            <label for="mermaid-caption">{t('optionalCaption')}</label>
            <input id="mermaid-caption" bind:value={mermaid.caption} />
          </div>
        </div>
        <div class="field">
          <label for="mermaid-description">{t('accessibleDescription')}</label>
          <textarea
            id="mermaid-description"
            bind:value={mermaid.description}
            rows="3"
            required></textarea>
          <p class="field-help">
            {t('mermaidDescriptionHelp')}
          </p>
        </div>
        <MermaidPreview
          source={mermaid.source}
          title={mermaid.title}
          description={mermaid.description}
          onvaliditychange={mermaidValidityChanged}
        />
        <button
          class="button-primary"
          type="button"
          onclick={saveMermaid}
          disabled={!mermaidValid}
          title={mermaidValid ? t('placeDiagram') : mermaidMessage}
        >
          <Save aria-hidden="true" />{t('placeDiagram')}
        </button>
      {:else if dialog === 'highlight'}
        <div class="field">
          <label for="highlight-accent">{t('accentLabel')}</label><select
            id="highlight-accent"
            bind:value={highlight.accent}
          >
            <option value="blue">{t('accentBlue')}</option><option
              value="yellow"
            >
              {t('accentYellow')}
            </option><option value="soft">{t('accentSoft')}</option>
          </select>
        </div>
        <div class="field">
          <label for="highlight-kicker">{t('kickerLabel')}</label><input
            id="highlight-kicker"
            bind:value={highlight.eyebrow}
          />
        </div>
        <div class="field">
          <label for="highlight-heading">{t('headingLabel')}</label><input
            id="highlight-heading"
            bind:value={highlight.heading}
            required
          />
        </div>
        <div class="field">
          <label for="highlight-text">{t('highlightTextLabel')}</label><textarea
            id="highlight-text"
            bind:value={highlight.text}
            rows="4"
            required></textarea>
        </div>
        <div class="two-column-fields">
          <div class="field">
            <label for="highlight-label">{t('optionalLinkLabel')}</label><input
              id="highlight-label"
              bind:value={highlight.label}
            />
          </div>
          <div class="field">
            <label for="highlight-href">
              {t('optionalLinkDestination')}
            </label><input id="highlight-href" bind:value={highlight.href} />
          </div>
        </div>
        <button
          class="button-primary"
          type="button"
          onclick={saveHighlight}
          disabled={!highlight.heading || !highlight.text}
        >
          <Save aria-hidden="true" />{t('placeHighlight')}
        </button>
      {:else if dialog === 'quote'}
        <div class="field">
          <label for="quote-accent">{t('accentLabel')}</label><select
            id="quote-accent"
            bind:value={quoteCard.accent}
          >
            <option value="yellow">{t('accentYellow')}</option><option
              value="blue"
            >
              {t('accentBlue')}
            </option><option value="soft">{t('accentSoft')}</option>
          </select>
        </div>
        <div class="field">
          <label for="quote-text">{t('quotationLabel')}</label><textarea
            id="quote-text"
            bind:value={quoteCard.quote}
            rows="5"
            required></textarea>
        </div>
        <div class="field">
          <label for="quote-attribution">{t('attributionLabel')}</label><input
            id="quote-attribution"
            bind:value={quoteCard.attribution}
          />
        </div>
        <button
          class="button-primary"
          type="button"
          onclick={saveQuote}
          disabled={!quoteCard.quote}
        >
          <Save aria-hidden="true" />{t('placeQuoteCard')}
        </button>
      {:else}
        <div class="field">
          <label for="gallery-label">{t('galleryLabelField')}</label><input
            id="gallery-label"
            bind:value={galleryLabel}
            required
          />
        </div>
        {#if galleryItems.length}
          <ol class="gallery-selection-list">
            {#each galleryItems as item, index (item)}
              <li>
                {#if item.kind === 'video'}
                  <video
                    src={item.src}
                    aria-label={t('selectedVideoPreview')}
                    muted
                    playsinline
                    preload="metadata"
                  ></video>
                {:else}
                  <img src={item.src} alt="" />
                {/if}
                <div class="field">
                  <label for={`gallery-alt-${index}`}>
                    {item.kind === 'video'
                      ? t('accessibleVideoLabel')
                      : t('alternativeText')}
                  </label>
                  <input id={`gallery-alt-${index}`} bind:value={item.alt} />
                </div>
                <div class="field">
                  <label for={`gallery-caption-${index}`}>
                    {t('captionLabel')}
                  </label>
                  <input
                    id={`gallery-caption-${index}`}
                    bind:value={item.caption}
                  />
                </div>
                {#if item.kind === 'video'}
                  <div class="field">
                    <label for={`gallery-captions-src-${index}`}>
                      {t('webvttUrl')}
                    </label>
                    <input
                      id={`gallery-captions-src-${index}`}
                      bind:value={item.captionsSrc}
                      placeholder="/media/…"
                      required
                    />
                  </div>
                  <div class="two-column-fields">
                    <div class="field">
                      <label for={`gallery-captions-language-${index}`}>
                        {t('captionLanguage')}
                      </label>
                      <input
                        id={`gallery-captions-language-${index}`}
                        bind:value={item.captionsLocale}
                        required
                      />
                    </div>
                    <div class="field">
                      <label for={`gallery-captions-label-${index}`}>
                        {t('trackLabel')}
                      </label>
                      <input
                        id={`gallery-captions-label-${index}`}
                        bind:value={item.captionsLabel}
                        required
                      />
                    </div>
                  </div>
                  <MediaPicker
                    acceptedMimeTypes={captionMimeTypes}
                    selectedIds={mediaIdFromSource(item.captionsSrc)
                      ? [mediaIdFromSource(item.captionsSrc)!]
                      : []}
                    sourceLocale={locale}
                    targetLocale={locale}
                    onchoose={(asset) => chooseGalleryCaptions(index, asset)}
                    compact
                  />
                {/if}
                <button
                  type="button"
                  onclick={() =>
                    (galleryItems = galleryItems.filter(
                      (_, itemIndex) => itemIndex !== index
                    ))}
                >
                  <Trash2 aria-hidden="true" />
                  <span class="visually-hidden">
                    {t('removeMediaFromGallery')}
                  </span>
                </button>
              </li>
            {/each}
          </ol>
        {/if}
        <MediaPicker
          acceptedMimeTypes={visualMimeTypes}
          allowMultiple
          selectedIds={galleryItems.map((item) => item.id)}
          sourceLocale={locale}
          targetLocale={locale}
          onchoose={chooseGalleryAsset}
          compact
        />
        <button
          class="button-primary"
          type="button"
          onclick={saveGallery}
          disabled={!galleryItems.length ||
            !galleryLabel ||
            galleryItems.some((item) => !videoAccessibilityReady(item))}
        >
          <Save aria-hidden="true" />{t('placeGallery', {
            count: galleryItems.length
          })}
        </button>
      {/if}
    </div>
  </EditorDialog>
{/if}

{#if dataDialog}
  <DataBlockDialog
    definition={dataDialog.definition}
    values={dataDialog.values}
    editing={dataDialog.editing}
    {locale}
    onsave={saveDataBlock}
    onclose={closeDataDialog}
  />
{/if}
