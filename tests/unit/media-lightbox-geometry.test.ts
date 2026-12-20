import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  clampLightboxZoom,
  fitLightboxImage,
  lightboxZoomScroll
} from '../../packages/cms-sveltekit/src/internal/media-lightbox-geometry';

describe('media lightbox zoom geometry', () => {
  it('fits a landscape image without cropping or upscaling', () => {
    expect(
      fitLightboxImage({
        naturalWidth: 1600,
        naturalHeight: 900,
        viewportWidth: 800,
        viewportHeight: 600
      })
    ).toEqual({ width: 800, height: 450 });
    expect(
      fitLightboxImage({
        naturalWidth: 200,
        naturalHeight: 100,
        viewportWidth: 800,
        viewportHeight: 600
      })
    ).toEqual({ width: 200, height: 100 });
  });

  it('fits portrait images to the available height', () => {
    expect(
      fitLightboxImage({
        naturalWidth: 900,
        naturalHeight: 1600,
        viewportWidth: 800,
        viewportHeight: 600
      })
    ).toEqual({ width: 337.5, height: 600 });
  });

  it('waits for finite positive image and viewport dimensions', () => {
    for (const value of [0, -1, NaN, Infinity]) {
      expect(
        fitLightboxImage({
          naturalWidth: value,
          naturalHeight: 100,
          viewportWidth: 800,
          viewportHeight: 600
        })
      ).toBeNull();
      expect(
        fitLightboxImage({
          naturalWidth: 100,
          naturalHeight: 100,
          viewportWidth: 800,
          viewportHeight: value
        })
      ).toBeNull();
    }
  });

  it('preserves aspect ratio and fits within both the viewport and natural size', async () => {
    const dimension = fc.integer({ min: 1, max: 10000 });
    await fc.assert(
      fc.property(
        dimension,
        dimension,
        dimension,
        dimension,
        (naturalWidth, naturalHeight, viewportWidth, viewportHeight) => {
          const fit = fitLightboxImage({
            naturalWidth,
            naturalHeight,
            viewportWidth,
            viewportHeight
          })!;
          expect(fit.width).toBeLessThanOrEqual(
            Math.min(naturalWidth, viewportWidth) + 1e-8
          );
          expect(fit.height).toBeLessThanOrEqual(
            Math.min(naturalHeight, viewportHeight) + 1e-8
          );
          expect(fit.width / fit.height).toBeCloseTo(
            naturalWidth / naturalHeight,
            8
          );
        }
      )
    );
  });
  it('limits zoom and recovers a usable scale from non-finite input', () => {
    expect(clampLightboxZoom(-10)).toBe(1);
    expect(clampLightboxZoom(8)).toBe(4);
    expect(clampLightboxZoom(1.75)).toBe(1.75);
    for (const value of [NaN, Infinity, -Infinity]) {
      expect(clampLightboxZoom(value)).toBe(1);
    }
  });

  it('accounts for a centered image becoming larger than its viewport', () => {
    expect(
      lightboxZoomScroll({
        point: { x: 300, y: 200 },
        scroll: { x: 0, y: 0 },
        previousOffset: { x: 100, y: 50 },
        nextOffset: { x: 0, y: 0 },
        previousZoom: 1,
        nextZoom: 2
      })
    ).toEqual({ x: 100, y: 100 });
  });

  it('keeps the same media coordinate under the pointer in either zoom direction', async () => {
    const coordinate = fc.integer({ min: -2000, max: 2000 });
    const point = fc.record({ x: coordinate, y: coordinate });
    await fc.assert(
      fc.property(
        point,
        point,
        point,
        point,
        fc.integer({ min: 100, max: 400 }),
        fc.integer({ min: 100, max: 400 }),
        (pointer, scroll, previousOffset, nextOffset, oldScale, newScale) => {
          const previousZoom = oldScale / 100;
          const nextZoom = newScale / 100;
          const nextScroll = lightboxZoomScroll({
            point: pointer,
            scroll,
            previousOffset,
            nextOffset,
            previousZoom,
            nextZoom
          });
          for (const axis of ['x', 'y'] as const) {
            const before =
              (scroll[axis] + pointer[axis] - previousOffset[axis]) /
              previousZoom;
            const after =
              (nextScroll[axis] + pointer[axis] - nextOffset[axis]) / nextZoom;
            expect(after).toBeCloseTo(before, 8);
          }
        }
      )
    );
  });
});
