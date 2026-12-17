import sharp, { type Sharp } from 'sharp';
import type {
  MediaDerivativeFormatDefinition,
  MediaDerivativePlan
} from '../derivatives';

function encode(pipeline: Sharp, definition: MediaDerivativeFormatDefinition) {
  if (definition.format === 'avif') {
    return pipeline.avif({
      quality: definition.quality,
      effort: definition.effort
    });
  }
  if (definition.format === 'webp') {
    return pipeline.webp({
      quality: definition.quality,
      effort: definition.effort
    });
  }
  return pipeline.jpeg({
    quality: definition.quality,
    progressive: definition.progressive,
    mozjpeg: definition.mozjpeg
  });
}

export interface RenderedMediaDerivative {
  readonly data: Buffer;
  readonly width: number;
  readonly height: number;
}

/**
 * Renders one planned derivative of an original image. The media worker and
 * a static site's build both use it, so the two tiers serve the same files.
 */
export async function renderMediaDerivative(
  input: Uint8Array,
  plan: Pick<MediaDerivativePlan, 'width' | 'format'>
): Promise<RenderedMediaDerivative> {
  const pipeline = encode(
    sharp(input)
      .rotate()
      .resize({ width: plan.width, withoutEnlargement: true })
      .toColorspace('srgb'),
    plan.format
  );
  const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}
