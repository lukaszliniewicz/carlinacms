import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import type { ResponsiveImageSource } from '@carlinacms/core/media-derivatives';

const componentPath = new URL(
  '../../packages/cms-sveltekit/src/components/ResponsiveImage.svelte',
  import.meta.url
);

describe('responsive image browser contract', () => {
  it('describes an original and explicitly projected format candidates', () => {
    const projection: ResponsiveImageSource = {
      original: { src: '/media/original.jpg', width: 1600, height: 1000 },
      sources: [
        {
          mimeType: 'image/avif',
          candidates: [{ src: '/media/avif-640', width: 640 }]
        },
        {
          mimeType: 'image/webp',
          candidates: [{ src: '/media/webp-640', width: 640 }]
        }
      ]
    };

    expect(projection.original).toEqual({
      src: '/media/original.jpg',
      width: 1600,
      height: 1000
    });
    expect(projection.sources.map((source) => source.mimeType)).toEqual([
      'image/avif',
      'image/webp'
    ]);
  });

  it('serializes only projected candidates and retains the original fallback', async () => {
    const component = await readFile(componentPath, 'utf8');

    expect(component).toContain('`${candidate.src} ${candidate.width}w`');
    expect(component).toContain('type={formatSource.mimeType}');
    expect(component).toContain('src={originalSrc}');
    expect(component).toContain('responsiveSourceFailed = true');
    expect(component).toContain(
      'candidates: [...formatSource.candidates].sort'
    );

    // ResponsiveImage must not reconstruct derivative URLs or recipe widths.
    expect(component).not.toMatch(/\b(?:480|768|1200|1600|2000)\b/);
    expect(component).not.toContain('/media/${mediaId}');
    expect(component).not.toContain('src.slice');
  });
});
