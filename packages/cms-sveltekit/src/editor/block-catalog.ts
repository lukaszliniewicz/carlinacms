import type { LocaleCode } from '@carlinacms/core/content-types';
import type { EditableFieldDefinition } from '@carlinacms/core/editable-surfaces';
import {
  initialDataBlockValues,
  isDataBlock,
  isDataBlockElement,
  serializeDataBlock,
  type DataBlockDefinition
} from '@carlinacms/core/data-blocks';
import { topLevelElements } from '@carlinacms/core/block-markup';
import type { BlockDefinition } from '@carlinacms/core/cms-registry';
import {
  builtInBlockByPaletteKind,
  builtInBlockKit,
  type BuiltInBlockPaletteKind
} from '@carlinacms/core/block-kit';
import type {
  BlockAdapterDefinition,
  BlockAuthoringDefinition,
  BlockMediaRoleDefinition,
  BlockPaletteDefinition,
  BlockStructuralCapabilities
} from '@carlinacms/core/cms-registry';
import { managedBlock } from '@carlinacms/sveltekit/content/dynamic-blocks';
import {
  replaceTranslationBlockId,
  type TranslationHtmlBlock
} from './translation-units';
import { fallbackLocaleMessages } from '@carlinacms/sveltekit/i18n/messages';
import { createEditorId } from './id';

export const BLOCK_PALETTE_MIME = 'application/x-cms-element';
export const BLOCK_PALETTE_SCOPE_MIME = 'application/x-cms-element-scope';

export type PaletteScope = 'single' | 'source' | 'both' | 'target';
export type BuiltInBlockKind = BuiltInBlockPaletteKind;
export type PaletteBlockKind =
  BuiltInBlockKind | `managed:${string}` | `data:${string}`;

export type PaletteElement = {
  kind: PaletteBlockKind;
  /** The persisted kind stored in the page HTML. */
  blockKind: string;
  label: string;
  /** The label in other interface languages, by code; a missing or empty one falls back to `label`. */
  labels?: Readonly<Record<string, string>>;
  description: string;
  category: 'Text' | 'Feature' | 'Media' | 'Managed';
  managedKind?: string;
  contract?: {
    schemaVersion?: number;
    localizedFields?: readonly string[];
    mediaRoles?: readonly BlockMediaRoleDefinition[];
    structuralCapabilities?: BlockStructuralCapabilities;
    adapters?: BlockAdapterDefinition;
    translationGuidance?: string;
    agentGuidance?: string;
    fields?: readonly EditableFieldDefinition[];
  };
};

export type PaletteAuthoringGuide = {
  configurable: boolean;
  fields: Record<string, string>;
  constraints: string[];
  workflow?: string[];
};

export type DynamicBlockDefinition = {
  kind: string;
  label: string;
  labels?: Readonly<Record<string, string>>;
  description?: string;
  schemaVersion?: number;
  managed?: boolean;
  palette?: BlockPaletteDefinition;
  localizedFields?: readonly string[];
  mediaRoles?: readonly BlockMediaRoleDefinition[];
  structuralCapabilities?: BlockStructuralCapabilities;
  adapters?: BlockAdapterDefinition;
  authoring?: BlockAuthoringDefinition;
  translationGuidance?: string;
  agentGuidance?: string;
  fields?: readonly EditableFieldDefinition[];
};

export const standardPaletteElements: PaletteElement[] = builtInBlockKit.map(
  (block) => ({
    kind: block.palette.kind,
    blockKind: block.kind,
    label: block.label,
    description: block.description,
    category: block.palette.category,
    contract: {
      schemaVersion: block.schemaVersion,
      localizedFields: block.localizedFields,
      mediaRoles: block.mediaRoles,
      structuralCapabilities: block.structuralCapabilities,
      adapters: block.adapters,
      translationGuidance: block.translationGuidance,
      agentGuidance: block.agentGuidance
    }
  })
);

/** The data blocks among registered blocks, in declaration order. */
export function dataBlockDefinitions(
  blocks: readonly BlockDefinition[]
): DataBlockDefinition[] {
  return blocks.filter(isDataBlock);
}

export function paletteElements(
  dynamicBlocks: DynamicBlockDefinition[] = [],
  allowedBlocks?: readonly string[]
): PaletteElement[] {
  const allows = (blockKind: string) =>
    !allowedBlocks || allowedBlocks.includes(blockKind);
  const dataBlockElements = dynamicBlocks
    .filter((block) => Array.isArray(block.fields))
    .filter((block) => allows(block.kind))
    .map((block) => ({
      kind: `data:${block.kind}` as const,
      blockKind: block.kind,
      label: block.label,
      ...(block.labels ? { labels: block.labels } : {}),
      description: block.description ?? 'Data block',
      category:
        block.palette && block.palette.category !== 'Managed'
          ? block.palette.category
          : ('Feature' as const),
      contract: {
        schemaVersion: block.schemaVersion,
        localizedFields: block.localizedFields,
        mediaRoles: block.mediaRoles,
        structuralCapabilities: block.structuralCapabilities,
        adapters: block.adapters,
        translationGuidance: block.translationGuidance,
        agentGuidance: block.agentGuidance,
        fields: block.fields
      }
    }));
  const managedBlockElements = dynamicBlocks
    .filter((block) => !Array.isArray(block.fields) && block.managed !== false)
    .filter((block) => allows(block.kind))
    .map((block) => ({
      kind: `managed:${block.kind}` as const,
      blockKind: block.kind,
      label: block.label,
      ...(block.labels ? { labels: block.labels } : {}),
      description:
        block.description ?? 'Managed content shared with its dedicated editor',
      category: 'Managed' as const,
      managedKind: block.kind,
      contract: {
        schemaVersion: block.schemaVersion,
        localizedFields: block.localizedFields,
        mediaRoles: block.mediaRoles,
        structuralCapabilities: block.structuralCapabilities,
        adapters: block.adapters,
        translationGuidance: block.translationGuidance,
        agentGuidance: block.agentGuidance
      }
    }));
  return [
    ...standardPaletteElements.filter((element) => allows(element.blockKind)),
    ...dataBlockElements,
    ...managedBlockElements
  ];
}

export function managedKindFromPaletteKind(
  kind: PaletteBlockKind
): string | undefined {
  return kind.startsWith('managed:')
    ? kind.slice('managed:'.length)
    : undefined;
}

export function managedKindFromBlockHtml(html: string): string | undefined {
  const [element] = topLevelElements(html);
  if (element && isDataBlockElement(element.tagName, element.attributes)) {
    return undefined;
  }
  const kind = html
    .match(/\bdata-content-block=(?:"([a-z0-9-]+)"|'([a-z0-9-]+)')/i)
    ?.slice(1)
    .find(Boolean);
  return kind && !builtInBlockKit.some((block) => block.kind === kind)
    ? kind
    : undefined;
}

export function paletteBlockAuthoringGuide(
  kind: PaletteBlockKind,
  toolName: (operation: string) => string = (operation) => operation
): PaletteAuthoringGuide {
  const managedKind = managedKindFromPaletteKind(kind);
  if (managedKind) {
    return {
      configurable: false,
      fields: {
        placement: `The block places the managed ${managedKind} collection; its records are edited with dedicated managed-content tools.`
      },
      constraints: [
        'Keep the generated data-content-block, data-locale, and data-block-id attributes unchanged.'
      ],
      workflow: [
        'Place the block once on its matching page.',
        'Use the dedicated managed-content tools to change the records it renders.'
      ]
    };
  }
  const definition = builtInBlockByPaletteKind(kind);
  if (!definition) {
    return {
      configurable: false,
      fields: {},
      constraints: ['Use a registered block definition.']
    };
  }
  return registeredBlockAuthoringGuide(definition.authoring, toolName);
}

export function registeredBlockAuthoringGuide(
  authoring: BlockAuthoringDefinition,
  toolName: (operation: string) => string = (operation) => operation
): PaletteAuthoringGuide {
  const resolveToolNames = (value: string) =>
    value.replace(/\{([a-z][a-z0-9_]*)\}/g, (_match, operation: string) =>
      toolName(operation)
    );
  return {
    configurable: authoring.configurable,
    fields: Object.fromEntries(
      Object.entries(authoring.fields).map(([field, guidance]) => [
        field,
        resolveToolNames(guidance)
      ])
    ),
    constraints: authoring.constraints.map(resolveToolNames),
    ...(authoring.workflow
      ? {
          workflow: authoring.workflow.map(resolveToolNames)
        }
      : {})
  };
}

export function paletteBlockTemplate(
  kind: PaletteBlockKind,
  locale: LocaleCode,
  prefix: string,
  id: string = createEditorId(),
  dynamicBlocks: DynamicBlockDefinition[] = []
): TranslationHtmlBlock {
  if (kind.startsWith('data:')) {
    const dataKind = kind.slice('data:'.length);
    const definition = dynamicBlocks.find(
      (block) => block.kind === dataKind && Array.isArray(block.fields)
    );
    if (!definition?.fields) {
      throw new Error(`Unknown data block kind "${dataKind}".`);
    }
    const values = initialDataBlockValues({
      fields: definition.fields
    } as DataBlockDefinition);
    return {
      id,
      type: 'section',
      html: serializeDataBlock({
        kind: definition.kind,
        schemaVersion: definition.schemaVersion ?? 1,
        values,
        blockId: id
      })
    };
  }

  const managedKind = managedKindFromPaletteKind(kind);
  if (managedKind) {
    const definition = dynamicBlocks.find(
      (block) => block.kind === managedKind
    );
    const html = replaceTranslationBlockId(
      managedBlock(managedKind, locale, definition?.label ?? managedKind),
      id
    );
    return { id, type: 'section', html };
  }

  const messages = fallbackLocaleMessages(locale);
  const text = prefix.trim() || messages.newBlock;
  const html =
    kind === 'paragraph'
      ? `<p data-block-id="${id}">${text} paragraph</p>`
      : kind === 'heading2'
        ? `<h2 data-block-id="${id}">${text} heading</h2>`
        : kind === 'heading3'
          ? `<h3 data-block-id="${id}">${text} subheading</h3>`
          : kind === 'bulletList'
            ? `<ul data-block-id="${id}"><li><p>${text} list item</p></li></ul>`
            : kind === 'orderedList'
              ? `<ol data-block-id="${id}"><li><p>${text} first step</p></li></ol>`
              : kind === 'blockquote'
                ? `<blockquote data-block-id="${id}"><p>${text} quotation</p></blockquote>`
                : kind === 'code'
                  ? `<pre class="content-code-block" data-block-id="${id}" data-content-block="code"><code>${text} code</code></pre>`
                  : kind === 'mermaid'
                    ? `<figure class="content-diagram" data-block-id="${id}" data-content-block="mermaid" data-diagram-title="${text} workflow" data-diagram-description="A two-step workflow from start to finish."><pre class="content-diagram-source"><code>flowchart LR\n  A[Start] --&gt; B[Finish]</code></pre><figcaption>${text} workflow</figcaption></figure>`
                    : kind === 'table'
                      ? `<table data-block-id="${id}"><tbody><tr><th><p>${text} heading 1</p></th><th><p>${text} heading 2</p></th><th><p>${text} heading 3</p></th></tr><tr><td><p>${text} cell</p></td><td><p>${text} cell</p></td><td><p>${text} cell</p></td></tr></tbody></table>`
                      : kind === 'address'
                        ? `<address data-block-id="${id}">${text} address</address>`
                        : kind === 'highlight'
                          ? `<aside class="content-highlight accent-blue" data-block-id="${id}" data-content-block="highlight" data-accent="blue" data-eyebrow="" data-heading="${text} highlight" data-text="${text} highlight text" data-href="" data-label=""><span class="highlight-kicker"></span><h2>${text} highlight</h2><p>${text} highlight text</p></aside>`
                          : kind === 'quoteCard'
                            ? `<figure class="quote-card accent-yellow" data-block-id="${id}" data-content-block="quote" data-accent="yellow" data-quote="${text} quotation" data-attribution=""><blockquote><p>${text} quotation</p></blockquote><figcaption></figcaption></figure>`
                            : kind === 'figure'
                              ? `<figure class="content-media" data-block-id="${id}" data-media-id="" data-media-kind="image" data-aspect="4-3" data-focal-x="50" data-focal-y="50"><a class="content-media-frame" href="" data-lightbox-item="true" data-lightbox-kind="image" data-lightbox-caption=""><img src="" alt="" loading="lazy" decoding="async" style="object-position:50% 50%"></a><figcaption></figcaption></figure>`
                              : `<section class="content-gallery" data-block-id="${id}" data-content-block="gallery" aria-label="${messages.photoGallery}"></section>`;

  return { id, type: html.match(/^<([a-z0-9-]+)/i)?.[1] ?? 'p', html };
}

export function localizeManagedBlock(
  block: TranslationHtmlBlock,
  locale: LocaleCode,
  id: string,
  dynamicBlocks: DynamicBlockDefinition[] = []
): TranslationHtmlBlock {
  const kind = managedKindFromBlockHtml(block.html);
  if (!kind)
    return { ...block, id, html: replaceTranslationBlockId(block.html, id) };
  const definition = dynamicBlocks.find((candidate) => candidate.kind === kind);
  return {
    id,
    type: 'section',
    html: replaceTranslationBlockId(
      managedBlock(kind, locale, definition?.label ?? kind),
      id
    )
  };
}
