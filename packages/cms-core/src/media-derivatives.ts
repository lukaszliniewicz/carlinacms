export type MediaDerivativeFormat = 'avif' | 'webp' | 'jpeg';

/**
 * The original browser-facing image source.  This contract deliberately
 * contains no storage or derivative naming policy: callers project the URL
 * that should be sent to the browser.
 */
export interface ResponsiveImageOriginal {
  readonly src: string;
  readonly width?: number;
  readonly height?: number;
}

/** A single width-qualified URL in a responsive image source set. */
export interface ResponsiveImageCandidate {
  readonly src: string;
  readonly width: number;
}

/** One browser image format and its explicitly projected candidates. */
export interface ResponsiveImageFormatSource {
  readonly mimeType: string;
  readonly candidates: readonly ResponsiveImageCandidate[];
}

/**
 * Complete browser projection for an image.  The order of `sources` is
 * meaningful and is preserved by presentation components.
 */
export interface ResponsiveImageSource {
  readonly original: ResponsiveImageOriginal;
  readonly sources: readonly ResponsiveImageFormatSource[];
}

export interface MediaDerivativeFormatDefinition {
  readonly format: MediaDerivativeFormat;
  readonly extension: 'avif' | 'webp' | 'jpg';
  readonly mimeType: 'image/avif' | 'image/webp' | 'image/jpeg';
  readonly quality: number;
  readonly effort?: number;
  readonly progressive?: boolean;
  readonly mozjpeg?: boolean;
}

export interface MediaDerivativeRecipe {
  readonly id: string;
  readonly moduleId: string;
  readonly kind: string;
  readonly widths: readonly number[];
  readonly clampToSourceWidth?: boolean;
  readonly formats: readonly MediaDerivativeFormatDefinition[];
}

export interface MediaDerivativePlan {
  readonly recipeId: string;
  readonly kind: string;
  readonly width: number;
  readonly format: MediaDerivativeFormatDefinition;
}

export function planMediaDerivatives(
  recipes: readonly MediaDerivativeRecipe[],
  sourceWidth: number
): MediaDerivativePlan[] {
  if (!Number.isInteger(sourceWidth) || sourceWidth < 1) return [];
  const plans: MediaDerivativePlan[] = [];
  const identities = new Set<string>();

  for (const recipe of recipes) {
    const widths = recipe.widths
      .map((width) =>
        width <= sourceWidth
          ? width
          : recipe.clampToSourceWidth
            ? sourceWidth
            : null
      )
      .filter((width): width is number => width !== null);
    for (const width of [...new Set(widths)]) {
      for (const format of recipe.formats) {
        const identity = `${recipe.kind}:${format.format}:${width}`;
        if (identities.has(identity)) continue;
        identities.add(identity);
        plans.push({ recipeId: recipe.id, kind: recipe.kind, width, format });
      }
    }
  }
  return plans;
}

export function mediaDerivativeFormatForExtension(
  recipes: readonly MediaDerivativeRecipe[],
  extension: string
) {
  return recipes
    .flatMap((recipe) => recipe.formats)
    .find((format) => format.extension === extension);
}
