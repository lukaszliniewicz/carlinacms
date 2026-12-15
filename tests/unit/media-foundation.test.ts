import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyMediaLocalizationChanges,
  legacyMediaAltFields,
  mediaLocalizationChanges,
  mediaLocalizationMap
} from '@carlinacms/media/localization';
import {
  mediaDerivativeFormatForExtension,
  planMediaDerivatives
} from '@carlinacms/media/derivatives';
import { getCmsRegistry } from '$lib/site/registry';
import { FileSystemMediaStorage } from '@carlinacms/media/server/storage';
import { createMediaWorker } from '@carlinacms/media/server/worker';
import {
  mediaEtagMatches,
  mediaIfRangeMatches,
  parseMediaByteRange
} from '@carlinacms/media/server/routes';
import { prepareSvgUpload } from '@carlinacms/sveltekit/server/svg-media';
import { projectResponsiveImageSource } from '@carlinacms/sveltekit/server/responsive-media';
import {
  orientedImageDimensions,
  validateBrowserVideoUpload,
  validateWebVttUpload
} from '@carlinacms/sveltekit/server/media';
import sharp from 'sharp';

const temporaryRoots: string[] = [];
const recipes = getCmsRegistry().mediaDerivatives;

afterEach(async () => {
  await Promise.all(
    temporaryRoots
      .splice(0)
      .map((root) => rm(root, { recursive: true, force: true }))
  );
});

describe('canonical media localizations', () => {
  it('prefers canonical rows and uses legacy fields only for missing rows', () => {
    expect(
      mediaLocalizationMap(
        [
          { locale: 'en', alt: 'Canonical English' },
          { locale: 'fr', alt: 'Français' }
        ],
        { altEn: 'Legacy English', altDe: 'Legacy German' }
      )
    ).toEqual({
      en: 'Canonical English',
      de: 'Legacy German',
      fr: 'Français'
    });
  });

  it('accepts arbitrary configured locale keys while preserving legacy writes', () => {
    const changes = mediaLocalizationChanges({
      altEn: ' Legacy English ',
      altDe: 'Legacy German',
      localizations: { en: 'Canonical English', fr: ' Français ' }
    });
    expect(changes).toEqual({
      en: 'Canonical English',
      de: 'Legacy German',
      fr: 'Français'
    });
    const next = applyMediaLocalizationChanges({ en: 'Old', pl: '' }, changes);
    expect(next.fr).toBe('Français');
    expect(legacyMediaAltFields(next)).toEqual({
      altEn: 'Canonical English',
      altDe: 'Legacy German'
    });
  });
});

describe('media derivative registry', () => {
  it('plans registered formats without upscaling small originals', () => {
    expect(
      planMediaDerivatives(recipes, 150).map((plan) => ({
        kind: plan.kind,
        width: plan.width,
        format: plan.format.format
      }))
    ).toEqual([{ kind: 'management', width: 150, format: 'webp' }]);
    expect(
      planMediaDerivatives(recipes, 640)
        .filter((plan) => plan.kind === 'logo')
        .map((plan) => plan.format.format)
    ).not.toContain('jpeg');
    expect(
      planMediaDerivatives(recipes, 640)
        .filter((plan) => plan.kind === 'logo')
        .map((plan) => plan.width)
    ).toEqual([192, 384, 640]);
  });

  it('uses registry metadata for responsive formats and URL extensions', () => {
    const plans = planMediaDerivatives(recipes, 1200);
    expect(
      plans
        .filter((plan) => plan.kind === 'responsive')
        .map((plan) => plan.width)
    ).toEqual([480, 480, 480, 768, 768, 768, 1200, 1200, 1200]);
    expect(mediaDerivativeFormatForExtension(recipes, 'jpg')).toMatchObject({
      format: 'jpeg',
      mimeType: 'image/jpeg'
    });
  });
});

describe('filesystem media storage', () => {
  it('implements root-scoped read, write, replace, list, and delete operations', async () => {
    const root = await mkdtemp(join(tmpdir(), 'carlinacms-media-'));
    temporaryRoots.push(root);
    const storage = new FileSystemMediaStorage(root);
    await storage.ensureReady();
    await storage.write(
      'originals/example.txt',
      new TextEncoder().encode('first')
    );
    await expect(
      storage.write(
        'originals/example.txt',
        new TextEncoder().encode('duplicate')
      )
    ).rejects.toThrow();
    await storage.write(
      'originals/example.txt',
      new TextEncoder().encode('second'),
      { overwrite: true }
    );

    expect(
      new TextDecoder().decode(await storage.read('originals/example.txt'))
    ).toBe('second');
    expect(
      new TextDecoder().decode(
        await storage.readRange('originals/example.txt', 1, 5)
      )
    ).toBe('econ');
    expect(await storage.list('originals')).toEqual([
      { key: 'originals/example.txt', byteSize: 6 }
    ]);
    await storage.delete('originals/example.txt');
    expect(await storage.stat('originals/example.txt')).toBeNull();
  });

  it('rejects absolute and parent-traversal keys', async () => {
    const root = await mkdtemp(join(tmpdir(), 'carlinacms-media-'));
    temporaryRoots.push(root);
    const storage = new FileSystemMediaStorage(root);
    await expect(storage.read('../outside.txt')).rejects.toThrow(
      'Invalid media storage key'
    );
    await expect(storage.read('/absolute.txt')).rejects.toThrow(
      'Invalid media storage key'
    );
  });
});

describe('responsive media projection', () => {
  it('projects only complete responsive variants at actual stored widths', () => {
    const variants = ['avif', 'webp', 'jpeg'].flatMap((format) => [
      { kind: 'responsive', format, width: 480 },
      { kind: 'responsive', format, width: 768 }
    ]);
    variants.push({ kind: 'management', format: 'webp', width: 939 });
    const source = projectResponsiveImageSource(
      { id: 'small-source', width: 939, height: 1252 },
      variants,
      recipes
    );

    expect(source.original).toEqual({
      src: '/media/small-source',
      width: 939,
      height: 1252
    });
    expect(source.sources).toHaveLength(3);
    expect(source.sources[0]).toEqual({
      mimeType: 'image/avif',
      candidates: [
        { src: '/media/small-source/480.avif', width: 480 },
        { src: '/media/small-source/768.avif', width: 768 }
      ]
    });
    expect(JSON.stringify(source)).not.toContain('939.webp');
    expect(JSON.stringify(source)).not.toContain('1200');
  });

  it('falls back to the original while a format set is incomplete', () => {
    const source = projectResponsiveImageSource(
      { id: 'processing-source', width: 1600, height: 1000 },
      [
        { kind: 'responsive', format: 'avif', width: 480 },
        { kind: 'responsive', format: 'webp', width: 480 },
        { kind: 'responsive', format: 'jpeg', width: 480 },
        { kind: 'responsive', format: 'jpeg', width: 768 }
      ],
      recipes
    );

    expect(source.sources).toEqual([]);
    expect(source.original.src).toBe('/media/processing-source');
  });
});

describe('media byte ranges', () => {
  it('parses bounded, open-ended, and suffix ranges', () => {
    expect(parseMediaByteRange('bytes=10-19', 100)).toEqual({
      start: 10,
      end: 19
    });
    expect(parseMediaByteRange('bytes=95-', 100)).toEqual({
      start: 95,
      end: 99
    });
    expect(parseMediaByteRange('bytes=-12', 100)).toEqual({
      start: 88,
      end: 99
    });
    expect(parseMediaByteRange('bytes=90-120', 100)).toEqual({
      start: 90,
      end: 99
    });
  });

  it('rejects malformed, multiple, and unsatisfiable ranges', () => {
    expect(parseMediaByteRange('bytes=100-120', 100)).toBeNull();
    expect(parseMediaByteRange('bytes=20-10', 100)).toBeNull();
    expect(parseMediaByteRange('bytes=0-1,4-5', 100)).toBeNull();
    expect(parseMediaByteRange('items=0-1', 100)).toBeNull();
  });

  it('matches conditional entity tags and strong If-Range validators', () => {
    const etag = '"sha256-example"';
    const modified = new Date('2026-07-30T12:34:56.789Z');
    expect(mediaEtagMatches(`"other", W/${etag}`, etag)).toBe(true);
    expect(mediaEtagMatches('*', etag)).toBe(true);
    expect(mediaEtagMatches('"other"', etag)).toBe(false);
    expect(mediaIfRangeMatches(etag, etag, modified)).toBe(true);
    expect(mediaIfRangeMatches(`W/${etag}`, etag, modified)).toBe(false);
    expect(
      mediaIfRangeMatches('Thu, 30 Jul 2026 12:34:56 GMT', etag, modified)
    ).toBe(true);
    expect(
      mediaIfRangeMatches('Thu, 30 Jul 2026 12:34:55 GMT', etag, modified)
    ).toBe(false);
  });
});

describe('browser video ingestion', () => {
  it('accepts MP4 and WebM only when their container signatures match', () => {
    const mp4 = new Uint8Array(16);
    mp4.set(new TextEncoder().encode('ftyp'), 4);
    expect(validateBrowserVideoUpload('video/mp4', mp4)).toBe('.mp4');

    const webm = Uint8Array.from([
      0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81
    ]);
    expect(validateBrowserVideoUpload('video/webm', webm)).toBe('.webm');
    expect(() =>
      validateBrowserVideoUpload(
        'video/mp4',
        new TextEncoder().encode('not an mp4')
      )
    ).toThrow(/MP4 file-type signature/);
    expect(() =>
      validateBrowserVideoUpload(
        'video/webm',
        new TextEncoder().encode('not webm')
      )
    ).toThrow(/WebM container signature/);
  });
});

describe('image ingestion dimensions', () => {
  it('stores dimensions after EXIF auto-orientation', async () => {
    const portrait = await sharp({
      create: {
        width: 120,
        height: 60,
        channels: 3,
        background: '#123456'
      }
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const metadata = await sharp(portrait).metadata();

    expect(metadata.width).toBe(120);
    expect(metadata.height).toBe(60);
    expect(orientedImageDimensions(metadata)).toEqual({
      width: 60,
      height: 120
    });
  });
});

describe('WebVTT caption ingestion', () => {
  it('accepts UTF-8 WebVTT and rejects mislabeled or malformed text', () => {
    expect(
      validateWebVttUpload(
        new TextEncoder().encode('WEBVTT\n\n00:00.000 --> 00:01.000\nWelcome\n')
      )
    ).toBe('.vtt');
    expect(
      validateWebVttUpload(
        new TextEncoder().encode('\uFEFFWEBVTT - English\r\n\r\n')
      )
    ).toBe('.vtt');
    expect(() =>
      validateWebVttUpload(
        new TextEncoder().encode('00:00.000 --> 00:01.000\nMissing header')
      )
    ).toThrow(/WebVTT header/);
    expect(() =>
      validateWebVttUpload(Uint8Array.from([0xff, 0xfe, 0x00]))
    ).toThrow(/UTF-8/);
  });
});

describe('SVG brand ingestion', () => {
  it('preserves safe vector geometry and local symbol references', async () => {
    const prepared = await prepareSvgUpload(
      new TextEncoder().encode(`
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 120">
          <defs>
            <linearGradient id="brand-gradient">
              <stop offset="0" stop-color="#123456"/>
              <stop offset="1" stop-color="#abcdef"/>
            </linearGradient>
            <symbol id="brand-mark" viewBox="0 0 20 20">
              <path d="M0 0h20v20H0z"/>
            </symbol>
          </defs>
          <rect width="240" height="120" fill="url(#brand-gradient)"/>
          <use href="#brand-mark" x="10" y="10" width="20" height="20"/>
        </svg>
      `)
    );
    const markup = new TextDecoder().decode(prepared.buffer);

    expect(prepared).toMatchObject({ width: 240, height: 120 });
    expect(markup).toContain('viewBox="0 0 240 120"');
    expect(markup).toContain('<linearGradient');
    expect(markup).toContain('href="#brand-mark"');
    expect(markup).toContain('fill="url(#brand-gradient)"');
  });

  it('rejects executable and remotely referenced SVG content', async () => {
    await expect(
      prepareSvgUpload(
        new TextEncoder().encode(`
        <svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"
          onload="alert(1)">
          <script>alert(1)</script>
          <foreignObject><iframe src="https://example.test"/></foreignObject>
          <use href="https://example.test/mark.svg#logo"/>
          <path onclick="alert(2)" fill="url(https://example.test/paint)"
            d="M0 0h120v60H0z"/>
        </svg>
      `)
      )
    ).rejects.toThrow(
      'scripts, embedded documents, animation, or event handlers'
    );
    await expect(
      prepareSvgUpload(
        new TextEncoder().encode(`
        <svg xmlns="http://www.w3.org/2000/svg" width="120" height="60">
          <use href="https://example.test/mark.svg#logo"/>
        </svg>
      `)
      )
    ).rejects.toThrow('local fragment');
  });

  it('rejects document types and SVGs without intrinsic geometry', async () => {
    await expect(
      prepareSvgUpload(
        new TextEncoder().encode(
          '<!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"/>'
        )
      )
    ).rejects.toThrow('document types and entities');
    await expect(
      prepareSvgUpload(
        new TextEncoder().encode(
          '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h10v10H0z"/></svg>'
        )
      )
    ).rejects.toThrow('intrinsic dimensions or a viewBox');
  });
});

describe('media worker boundary', () => {
  it('requires deployment-owned persistent storage before starting', () => {
    expect(() => createMediaWorker()).toThrow(
      'DATABASE_URL is required for the media worker.'
    );
  });
});
