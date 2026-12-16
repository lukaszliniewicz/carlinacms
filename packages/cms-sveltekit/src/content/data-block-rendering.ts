import { getContext, setContext, type Component } from 'svelte';
import type { BlockDefinition } from '@carlinacms/core/cms-registry';
import {
  isDataBlock,
  validateDataBlockValues
} from '@carlinacms/core/data-blocks';
import type {
  ResolvedReference,
  StructuredMediaValue
} from '@carlinacms/core/editable-surfaces';
import type { ResponsiveImageSource } from '@carlinacms/core/media-derivatives';

/**
 * How a site renders its data blocks. The site sets this once, in a layout
 * that wraps its public pages (and the editor, so blocks preview as they
 * will look): `ContentRenderer` and the rich-text editor read it to mount
 * the component that each block's renderer adapter names.
 */

/** What a data block component receives. */
export interface DataBlockComponentProps<
  Values extends Record<string, unknown> = Record<string, unknown>
> {
  /** The block's values, validated against its field schema on save. */
  readonly values: Values;
  readonly kind: string;
  readonly blockId?: string;
  /** Responsive sources for the images the values refer to, by media ID. */
  readonly media: Readonly<Record<string, ResponsiveImageSource>>;
  /**
   * Published targets of the block's reference values, keyed by
   * `referenceKey`; missing or unpublished targets are null.
   */
  readonly references: Readonly<Record<string, ResolvedReference | null>>;
  /** True while the block is shown as a preview inside the editor. */
  readonly preview?: boolean;
}

export interface DataBlockRendering {
  /** The site's data block definitions, from its registry modules. */
  readonly blocks: readonly BlockDefinition[];
  /** Components by renderer adapter ID. */
  readonly components: Readonly<
    Record<string, Component<DataBlockComponentProps<never>>>
  >;
  /** Responsive sources for block images, usually the page's `blockMedia`. */
  readonly media?: () =>
    Readonly<Record<string, ResponsiveImageSource>> | undefined;
  /** Resolved block references, usually the page's `references`. */
  readonly references?: () =>
    Readonly<Record<string, ResolvedReference | null>> | undefined;
}

const dataBlockRenderingKey = Symbol('carlinacms.data-block-rendering');

export function setDataBlockRendering(rendering: DataBlockRendering): void {
  setContext(dataBlockRenderingKey, rendering);
}

export function dataBlockRendering(): DataBlockRendering | undefined {
  return getContext<DataBlockRendering | undefined>(dataBlockRenderingKey);
}

/**
 * The component and values for a stored block, when the site has a component
 * for it and the values pass the block's schema. Values are checked here as
 * well as on save, so content that reached the HTML some other way (a
 * rich-text field, an older schema, a hand-edited import) never reaches a
 * component unvalidated; such a block renders nothing.
 */
export function dataBlockComponent(
  rendering: DataBlockRendering | undefined,
  block: {
    readonly kind: string;
    readonly schemaVersion: number | undefined;
    readonly values: unknown;
  }
):
  | {
      readonly definition: BlockDefinition;
      readonly component: Component<DataBlockComponentProps>;
      readonly values: Record<string, unknown>;
    }
  | undefined {
  const definition = rendering?.blocks.find(
    (candidate) => candidate.kind === block.kind && isDataBlock(candidate)
  );
  if (
    !definition ||
    !isDataBlock(definition) ||
    definition.schemaVersion !== block.schemaVersion ||
    !validateDataBlockValues(definition, block.values, { mode: 'draft' }).valid
  ) {
    return undefined;
  }
  const component = rendering?.components[definition.adapters.renderer];
  return component
    ? {
        definition,
        component: component as Component<DataBlockComponentProps>,
        values: block.values as Record<string, unknown>
      }
    : undefined;
}

/**
 * An image field's value as `ResponsiveImage` props: the media URL, its
 * responsive source when the page resolved one, and the editor's alt text
 * and focal point. Undefined when no image is chosen.
 */
export function dataBlockImage(
  value: unknown,
  media: Readonly<Record<string, ResponsiveImageSource>>
):
  | {
      readonly src: string;
      readonly source?: ResponsiveImageSource;
      readonly alt: string;
      readonly focalX: number;
      readonly focalY: number;
    }
  | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const image = value as Partial<StructuredMediaValue>;
  if (typeof image.mediaId !== 'string' || !image.mediaId) return undefined;
  return {
    src: `/media/${image.mediaId}`,
    ...(media[image.mediaId] ? { source: media[image.mediaId] } : {}),
    alt: image.decorative ? '' : (image.alt ?? ''),
    focalX: image.focalX ?? 50,
    focalY: image.focalY ?? 50
  };
}
