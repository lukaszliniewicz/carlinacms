import { describe, expect, it, vi } from 'vitest';

const resolverMocks = vi.hoisted(() => {
  const schema = {
    auditEvents: {},
    mediaAssets: { id: {}, mimeType: {}, width: {}, height: {} },
    mediaUsages: {},
    mediaVariants: { mediaId: {}, kind: {}, format: {}, width: {}, height: {} },
    revisions: {},
    siteBrandProfiles: { id: {} },
    siteSeoSettings: {},
    siteThemeSettings: {}
  };
  const payload = {
    organization: {
      name: 'Example Organization',
      countryCode: 'PL',
      contactType: 'organization'
    },
    media: {
      logo: { mediaId: 'asset-logo', decorative: false, alt: { en: 'Logo' } },
      social: {
        mediaId: 'asset-social',
        decorative: false,
        alt: { en: 'Social image' }
      },
      management: {
        mediaId: 'asset-management',
        decorative: false,
        alt: { en: 'Management image' }
      },
      unknown: {
        mediaId: 'asset-unknown',
        decorative: false,
        alt: { en: 'Unknown image' }
      },
      svgLogo: {
        mediaId: 'asset-svg',
        decorative: false,
        alt: { en: 'SVG logo' }
      }
    }
  };
  const definition = {
    schemaVersion: 1,
    roles: [
      { id: 'logo', preserveAlpha: true, derivativeKind: 'logo' },
      { id: 'social', preserveAlpha: false, derivativeKind: 'responsive' },
      { id: 'management', preserveAlpha: true, derivativeKind: 'management' },
      { id: 'unknown', preserveAlpha: true, derivativeKind: 'future-kind' },
      { id: 'svgLogo', preserveAlpha: true, derivativeKind: 'logo' }
    ]
  };
  const site = {
    localization: { primaryLocale: 'en', locales: [{ code: 'en' }] },
    organization: {
      name: 'Example Organization',
      countryCode: 'PL',
      contactType: 'organization',
      logo: { path: '/media/static-logo', width: 640, height: 320 }
    }
  };
  const assets = [
    { id: 'asset-logo', mimeType: 'image/png', width: 900, height: 450 },
    { id: 'asset-social', mimeType: 'image/jpeg', width: 1200, height: 630 },
    { id: 'asset-management', mimeType: 'image/png', width: 800, height: 400 },
    { id: 'asset-unknown', mimeType: 'image/png', width: 800, height: 400 },
    { id: 'asset-svg', mimeType: 'image/svg+xml', width: 500, height: 250 }
  ];
  const variants = [
    {
      mediaId: 'asset-logo',
      kind: 'logo',
      format: 'webp',
      width: 320,
      height: 160
    },
    {
      mediaId: 'asset-logo',
      kind: 'logo',
      format: 'webp',
      width: 400,
      height: 200
    },
    {
      mediaId: 'asset-logo',
      kind: 'logo',
      format: 'webp',
      width: 640,
      height: 320
    },
    {
      mediaId: 'asset-logo',
      kind: 'logo',
      format: 'avif',
      width: 384,
      height: 192
    },
    {
      mediaId: 'asset-logo',
      kind: 'responsive',
      format: 'webp',
      width: 900,
      height: 450
    },
    {
      mediaId: 'asset-social',
      kind: 'responsive',
      format: 'webp',
      width: 640,
      height: 336
    },
    {
      mediaId: 'asset-social',
      kind: 'responsive',
      format: 'webp',
      width: 1280,
      height: 672
    },
    {
      mediaId: 'asset-management',
      kind: 'management',
      format: 'webp',
      width: 384,
      height: 192
    },
    {
      mediaId: 'asset-unknown',
      kind: 'future-kind',
      format: 'webp',
      width: 384,
      height: 192
    },
    {
      mediaId: 'asset-svg',
      kind: 'logo',
      format: 'webp',
      width: 384,
      height: 192
    }
  ];
  const rowsFor = (table: unknown) => {
    if (table === schema.siteBrandProfiles)
      return [{ payload, lockVersion: 3 }];
    if (table === schema.mediaAssets) return assets;
    if (table === schema.mediaVariants) return variants;
    return [];
  };
  const db = {
    select: vi.fn(() => ({
      from: (table: unknown) => ({
        where: () => ({
          limit: async () => rowsFor(table),
          then: (
            resolve: (value: unknown[]) => unknown,
            reject: (reason: unknown) => unknown
          ) => Promise.resolve(rowsFor(table)).then(resolve, reject)
        })
      })
    }))
  };
  return { schema, payload, definition, site, db };
});

vi.mock('@carlinacms/core/application-context', () => ({
  getConfiguredSiteDefinition: () => resolverMocks.site
}));
vi.mock('@carlinacms/core/brand', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@carlinacms/core/brand')>();
  return {
    ...actual,
    fallbackBrandProfile: () => resolverMocks.payload,
    normalizeBrandProfilePayload: (
      _definition: unknown,
      _site: unknown,
      input: unknown
    ) => input ?? resolverMocks.payload,
    siteBrandProfileDefinition: () => resolverMocks.definition,
    validateBrandProfilePayload: () => ({ valid: true, issues: [] })
  };
});
vi.mock('@carlinacms/sveltekit/server/db', () => ({ db: resolverMocks.db }));
vi.mock('@carlinacms/sveltekit/server/db/json', () => ({
  fromJsonColumn: (value: unknown) => value
}));
vi.mock(
  '@carlinacms/sveltekit/server/db/schema/core',
  () => resolverMocks.schema
);
vi.mock('@carlinacms/sveltekit/server/server-cache', () => ({
  invalidateServerCache: () => undefined,
  memoizeServer: (_key: string, _ttl: number, factory: () => unknown) =>
    factory()
}));
vi.mock('drizzle-orm', () => ({
  and: (...values: unknown[]) => values,
  desc: (value: unknown) => value,
  eq: (...values: unknown[]) => values,
  inArray: (...values: unknown[]) => values
}));

import {
  brandMediaForDisplay,
  type BrandMediaCandidate,
  type ResolvedBrandMedia
} from '@carlinacms/core/brand';
import { projectPublicSitePresentation } from '@carlinacms/sveltekit/server/presentation-service';

const candidates: readonly BrandMediaCandidate[] = [
  { path: '/media/logo/640.webp', width: 640, height: 320 },
  { path: '/media/logo/320.webp', width: 320, height: 160 },
  { path: '/media/logo/480.webp', width: 480, height: 240 },
  { path: '/media/logo/384.webp', width: 384, height: 192 }
];

function resolvedMedia(
  inputCandidates: readonly BrandMediaCandidate[] = candidates
): ResolvedBrandMedia {
  return {
    role: 'default-social-image',
    path: '/media/logo',
    mediaId: 'private-logo-id',
    width: 1200,
    height: 630,
    alt: 'Organisation logo',
    decorative: false,
    fallback: false,
    candidates: inputCandidates
  };
}

describe('brand media display candidates', () => {
  it('chooses the smallest adequate candidate and orders valid candidates by width', () => {
    const result = brandMediaForDisplay(resolvedMedia(), { width: 192 });

    expect(result?.path).toBe('/media/logo/384.webp');
    expect(result?.candidates?.map((candidate) => candidate.width)).toEqual([
      320, 384, 480, 640
    ]);
  });

  it('uses the largest candidate when no variant meets a high-DPI width', () => {
    const result = brandMediaForDisplay(resolvedMedia(), {
      width: 200,
      density: 4
    });

    expect(result?.path).toBe('/media/logo/640.webp');
  });

  it('returns the original object for invalid options or when every candidate is malformed', () => {
    const media = resolvedMedia();
    expect(brandMediaForDisplay(media, { width: 0 })).toBe(media);
    expect(
      brandMediaForDisplay(media, {
        width: 200,
        density: Number.POSITIVE_INFINITY
      })
    ).toBe(media);

    const malformed = resolvedMedia([
      { path: '/media/../private.webp', width: 400, height: 200 },
      { path: '/media/logo/400.webp?token=private', width: 400, height: 200 },
      { path: '/other/logo.webp', width: 400, height: 200 },
      { path: '/media/logo/0.webp', width: 0, height: 200 },
      { path: '/media/logo/300.webp', width: 300, height: -1 }
    ]);
    expect(brandMediaForDisplay(malformed, { width: 100 })).toBe(malformed);

    const enrichedCandidate = {
      ...candidates[3],
      mediaId: 'private-logo-id',
      storageKey: 'private/storage/key'
    };
    const sanitized = brandMediaForDisplay(resolvedMedia([enrichedCandidate]), {
      width: 100
    });
    expect(sanitized?.candidates).toEqual([candidates[3]]);
  });

  it('does not mutate frozen inputs and preserves resolved metadata', () => {
    const frozenCandidates = Object.freeze(
      candidates.map((candidate) => Object.freeze({ ...candidate }))
    );
    const media = Object.freeze(resolvedMedia(frozenCandidates));

    const result = brandMediaForDisplay(media, { width: 192 });

    expect(media.path).toBe('/media/logo');
    expect(media.candidates).toBe(frozenCandidates);
    expect(result).not.toBe(media);
    expect(result).toMatchObject({
      role: media.role,
      mediaId: media.mediaId,
      width: 384,
      height: 192,
      alt: media.alt,
      decorative: media.decorative,
      fallback: media.fallback,
      path: '/media/logo/384.webp'
    });
  });

  it('keeps safe candidates in the public projection while stripping media identifiers', () => {
    const media = resolvedMedia();
    const presentation = {
      brand: {
        resolved: {
          organization: {
            name: 'Example Organization',
            countryCode: 'PL',
            contactType: 'organization'
          },
          media: { 'default-social-image': media }
        }
      },
      theme: undefined,
      editorTheme: undefined,
      seo: undefined
    } as Parameters<typeof projectPublicSitePresentation>[0];

    const projected = projectPublicSitePresentation(presentation);
    const projectedMedia =
      projected.brand?.resolved.media['default-social-image'];

    expect(projectedMedia?.candidates).toEqual(media.candidates);
    expect(projectedMedia && Object.hasOwn(projectedMedia, 'mediaId')).toBe(
      false
    );
    expect(Object.keys(projectedMedia?.candidates?.[0] ?? {}).sort()).toEqual([
      'height',
      'path',
      'width'
    ]);
  });

  it('resolves only recorded logo and responsive WebP variants as candidates', async () => {
    const { readBrandProfile } =
      await import('@carlinacms/sveltekit/server/presentation-service');
    const result = await readBrandProfile('en');

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const resolved = result.data.resolved as {
      media: Record<string, ResolvedBrandMedia | undefined>;
    };

    expect(resolved.media.logo).toMatchObject({
      path: '/media/asset-logo/400.webp',
      candidates: [
        { path: '/media/asset-logo/320.webp', width: 320, height: 160 },
        { path: '/media/asset-logo/400.webp', width: 400, height: 200 },
        { path: '/media/asset-logo/640.webp', width: 640, height: 320 }
      ]
    });
    expect(resolved.media.social).toMatchObject({
      path: '/media/asset-social',
      candidates: [
        { path: '/media/asset-social/640.webp', width: 640, height: 336 },
        { path: '/media/asset-social/1280.webp', width: 1280, height: 672 }
      ]
    });
    expect(resolved.media.management?.candidates).toBeUndefined();
    expect(resolved.media.unknown?.candidates).toBeUndefined();
    expect(resolved.media.svgLogo?.path).toBe('/media/asset-svg');
    expect(resolved.media.svgLogo?.candidates).toBeUndefined();
  });
});
