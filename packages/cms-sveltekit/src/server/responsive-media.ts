import { and, eq } from 'drizzle-orm';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import type {
  MediaDerivativeRecipe,
  ResponsiveImageFormatSource,
  ResponsiveImageSource
} from '@carlinacms/core/media-derivatives';
import { db } from '@carlinacms/sveltekit/server/db';
import {
  mediaAssets,
  mediaVariants
} from '@carlinacms/sveltekit/server/db/schema/core';
import { memoizeRequest } from '@carlinacms/sveltekit/server/request-cache';

type ResponsiveMediaAsset = Pick<
  typeof mediaAssets.$inferSelect,
  'id' | 'width' | 'height'
>;

type ResponsiveMediaVariant = Pick<
  typeof mediaVariants.$inferSelect,
  'kind' | 'format' | 'width'
>;

function responsiveFormatDefinitions(
  recipes: readonly MediaDerivativeRecipe[]
) {
  const definitions = [];
  const seen = new Set<string>();
  for (const recipe of recipes) {
    if (recipe.kind !== 'responsive') continue;
    for (const format of recipe.formats) {
      if (seen.has(format.format)) continue;
      seen.add(format.format);
      definitions.push(format);
    }
  }
  return definitions;
}

export function projectResponsiveImageSource(
  asset: ResponsiveMediaAsset,
  variants: readonly ResponsiveMediaVariant[],
  recipes: readonly MediaDerivativeRecipe[],
  originalSrc = `/media/${asset.id}`
): ResponsiveImageSource {
  const definitions = responsiveFormatDefinitions(recipes);
  const projected: ResponsiveImageFormatSource[] = [];
  const projectedWidths: number[][] = [];
  for (const definition of definitions) {
    const widths = [
      ...new Set(
        variants
          .filter(
            (variant) =>
              variant.kind === 'responsive' &&
              variant.format === definition.format &&
              Number.isInteger(variant.width) &&
              variant.width > 0
          )
          .map((variant) => variant.width)
      )
    ].sort((left, right) => left - right);
    if (!widths.length) continue;
    projectedWidths.push(widths);
    projected.push({
      mimeType: definition.mimeType,
      candidates: widths.map((width) => ({
        src: `/media/${asset.id}/${width}.${definition.extension}`,
        width
      }))
    });
  }
  const complete =
    projected.length === definitions.length &&
    projectedWidths.every(
      (widths) =>
        widths.length === projectedWidths[0]?.length &&
        widths.every((width, index) => width === projectedWidths[0]?.[index])
    );

  return {
    original: {
      src: originalSrc,
      width: asset.width ?? undefined,
      height: asset.height ?? undefined
    },
    sources: complete ? projected : []
  };
}

export async function resolveResponsiveImageSource(
  src: string | undefined
): Promise<ResponsiveImageSource | undefined> {
  const mediaId = src?.match(/^\/media\/([^/]+)$/)?.[1];
  if (!db || !mediaId || !src) return undefined;
  const database = db;
  return memoizeRequest(`responsive-image-source:${mediaId}`, async () => {
    const [[asset], variants] = await Promise.all([
      database
        .select({
          id: mediaAssets.id,
          width: mediaAssets.width,
          height: mediaAssets.height
        })
        .from(mediaAssets)
        .where(eq(mediaAssets.id, mediaId))
        .limit(1),
      database
        .select({
          kind: mediaVariants.kind,
          format: mediaVariants.format,
          width: mediaVariants.width
        })
        .from(mediaVariants)
        .where(
          and(
            eq(mediaVariants.mediaId, mediaId),
            eq(mediaVariants.kind, 'responsive')
          )
        )
    ]);
    if (!asset) return undefined;
    return projectResponsiveImageSource(
      asset,
      variants,
      getConfiguredCmsRegistry().mediaDerivatives,
      src
    );
  });
}
