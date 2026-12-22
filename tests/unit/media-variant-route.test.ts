import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MediaDerivativeRecipe } from '@carlinacms/media/derivatives';

const fixture = vi.hoisted(() => {
  type Variant = {
    id: string;
    mediaId: string;
    kind: string;
    format: string;
    width: number;
    byteSize: number;
    storedFilename: string;
    updatedAt: Date;
  };
  type Condition = { column: unknown; value: unknown };
  const state = {
    registry: { mediaDerivatives: [] as unknown[] },
    rows: new Map<string, Variant[]>(),
    assets: new Map<string, Record<string, unknown>>(),
    files: new Map<string, Uint8Array>(),
    columns: {} as Record<string, unknown>,
    queries: [] as Array<{
      mediaId: unknown;
      kind: unknown;
      width: unknown;
      format: unknown;
    }>
  };
  const storage = {
    read: vi.fn(async (storedFilename: string) => {
      const body = state.files.get(storedFilename);
      if (!body) throw new Error('Media storage object is missing.');
      return body;
    })
  };
  const db = {
    select: vi.fn(() => {
      let selectedRows: unknown[] = [];
      const query = {
        from: vi.fn(() => query),
        where: vi.fn((condition: unknown) => {
          const conditions = (condition as { conditions?: Condition[] })
            .conditions ?? [condition as Condition];
          const valueFor = (column: unknown) =>
            conditions.find((entry) => entry.column === column)?.value;
          const assetId = valueFor(state.columns.assetId);
          if (assetId !== undefined) {
            const asset = state.assets.get(String(assetId));
            selectedRows = asset ? [asset] : [];
            return query;
          }
          const mediaId = valueFor(state.columns.mediaId);
          const kind = valueFor(state.columns.kind);
          const width = valueFor(state.columns.width);
          const format = valueFor(state.columns.format);
          state.queries.push({ mediaId, kind, width, format });
          const key = `${mediaId}|${kind}|${format}|${width}`;
          selectedRows = state.rows.get(key) ?? [];
          return query;
        }),
        limit: vi.fn(async () => selectedRows)
      };
      return query;
    })
  };
  return { state, storage, db };
});

vi.mock('drizzle-orm', async (importOriginal) => {
  const actual = await importOriginal<typeof import('drizzle-orm')>();
  return {
    ...actual,
    and: (...conditions: unknown[]) => ({ conditions }),
    eq: (column: unknown, value: unknown) => ({ column, value })
  };
});
vi.mock('@sveltejs/kit', () => ({
  error: (status: number, message: string) => {
    throw Object.assign(new Error(message), { status });
  },
  fail: vi.fn()
}));
vi.mock('@carlinacms/core/application-context', () => ({
  getConfiguredCmsRegistry: () => fixture.state.registry,
  getConfiguredSiteDefinition: vi.fn()
}));
vi.mock('@carlinacms/media/localization', () => ({
  groupMediaLocalizations: vi.fn(),
  legacyMediaAltFields: vi.fn(),
  mediaLocalizationMap: vi.fn()
}));
vi.mock('@carlinacms/media/server/openverse-import', () => ({
  importOpenverseMedia: vi.fn()
}));
vi.mock('@carlinacms/media/server/openverse', () => ({
  downloadOpenversePreview: vi.fn(),
  OpenverseApiError: class extends Error {},
  searchOpenverseImages: vi.fn()
}));
vi.mock('@carlinacms/media/server/library', () => ({
  importUpload: vi.fn()
}));
vi.mock('@carlinacms/media/server/admin', () => ({
  deleteMediaAsset: vi.fn()
}));
vi.mock('@carlinacms/media/server/storage', () => ({
  getMediaStorage: () => fixture.storage
}));
vi.mock('@carlinacms/sveltekit/server/api/agent-operations', () => ({
  updateApiMedia: vi.fn()
}));
vi.mock('@carlinacms/sveltekit/server/db', () => ({ db: fixture.db }));
vi.mock('@carlinacms/sveltekit/server/locale', () => ({
  getSiteConfiguration: vi.fn(),
  getSiteLocales: vi.fn()
}));
vi.mock('@carlinacms/sveltekit/server/permissions', () => ({
  requireEditor: vi.fn()
}));

import {
  mediaAssets,
  mediaVariants
} from '@carlinacms/sveltekit/server/db/schema/core';
import {
  serveMediaVariant,
  serveOriginalMedia,
  serveSocialImage
} from '../../packages/cms-media/src/server/routes';

fixture.state.columns = {
  assetId: mediaAssets.id,
  mediaId: mediaVariants.mediaId,
  kind: mediaVariants.kind,
  width: mediaVariants.width,
  format: mediaVariants.format
};

const jpeg = {
  format: 'jpeg',
  extension: 'jpg',
  mimeType: 'image/jpeg',
  quality: 82
} as const;
const webp = {
  format: 'webp',
  extension: 'webp',
  mimeType: 'image/webp',
  quality: 80
} as const;
const avif = {
  format: 'avif',
  extension: 'avif',
  mimeType: 'image/avif',
  quality: 60
} as const;

function recipe(
  kind: string,
  formats: MediaDerivativeRecipe['formats'],
  widths: number[] = [192]
): MediaDerivativeRecipe {
  return {
    id: `media.${kind}`,
    moduleId: 'test',
    kind,
    widths,
    formats
  };
}

function variant(
  kind: string,
  format: string,
  width: number,
  id: string,
  storedFilename: string,
  byteSize: number
) {
  return {
    id,
    mediaId: 'asset-1',
    kind,
    format,
    width,
    byteSize,
    storedFilename,
    updatedAt: new Date('2026-10-18T09:00:00.000Z')
  };
}

function rowKey(kind: string, format: string, width: number) {
  return `asset-1|${kind}|${format}|${width}`;
}

function resetFixture() {
  fixture.state.registry = { mediaDerivatives: [] };
  fixture.state.rows.clear();
  fixture.state.assets.clear();
  fixture.state.files.clear();
  fixture.state.queries.length = 0;
  vi.clearAllMocks();
}

function configure(
  recipes: MediaDerivativeRecipe[],
  variants: Array<{ row: ReturnType<typeof variant>; body?: Uint8Array }>
) {
  fixture.state.registry = { mediaDerivatives: recipes };
  for (const { row, body } of variants) {
    fixture.state.rows.set(rowKey(row.kind, row.format, row.width), [row]);
    if (body) fixture.state.files.set(row.storedFilename, body);
  }
}

function request(variantPath: string, headers?: HeadersInit) {
  return {
    params: { id: 'asset-1', variant: variantPath },
    request: new Request(`https://cms.test/media/asset-1/${variantPath}`, {
      headers
    })
  };
}

async function expectNotFound(variantPath: string) {
  await expect(serveMediaVariant(request(variantPath))).rejects.toMatchObject({
    status: 404
  });
}

describe('media variant route', () => {
  beforeEach(resetFixture);

  it('serves a recorded logo derivative with its MIME, body, cache policy, and ETag', async () => {
    const body = new Uint8Array([10, 20, 30]);
    const row = variant(
      'logo',
      'webp',
      192,
      'logo-192',
      'variants/logo.webp',
      body.byteLength
    );
    configure([recipe('logo', [webp], [384])], [{ row, body }]);

    const response = await serveMediaVariant(request('192.webp'));

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/webp');
    expect(response.headers.get('cache-control')).toBe(
      'public, max-age=31536000, immutable'
    );
    expect(response.headers.get('etag')).toBe(
      `"variant-${row.id}-${row.updatedAt.getTime()}-${row.byteSize}"`
    );
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(body);
    expect(fixture.state.queries).toEqual([
      { mediaId: 'asset-1', kind: 'logo', width: 192, format: 'webp' }
    ]);
    expect(fixture.storage.read).toHaveBeenCalledWith(row.storedFilename);
  });

  it('keeps responsive variants ahead of overlapping logo variants', async () => {
    const responsiveBody = new Uint8Array([1, 2]);
    const logoBody = new Uint8Array([8, 9]);
    const responsive = variant(
      'responsive',
      'webp',
      192,
      'responsive-192',
      'variants/responsive.webp',
      responsiveBody.byteLength
    );
    const logo = variant(
      'logo',
      'webp',
      192,
      'logo-192',
      'variants/logo.webp',
      logoBody.byteLength
    );
    configure(
      [recipe('responsive', [webp]), recipe('logo', [webp])],
      [
        { row: responsive, body: responsiveBody },
        { row: logo, body: logoBody }
      ]
    );

    const response = await serveMediaVariant(request('192.webp'));

    expect(new Uint8Array(await response.arrayBuffer())).toEqual(
      responsiveBody
    );
    expect(response.headers.get('etag')).toBe(
      `"variant-${responsive.id}-${responsive.updatedAt.getTime()}-${responsive.byteSize}"`
    );
    expect(fixture.state.queries.map((query) => query.kind)).toEqual([
      'responsive'
    ]);
  });

  it('resolves the requested extension independently for each allowed kind', async () => {
    const body = new Uint8Array([4, 5]);
    const logo = variant(
      'logo',
      'avif',
      192,
      'logo-avif-192',
      'variants/logo.avif',
      body.byteLength
    );
    configure(
      [recipe('responsive', [webp]), recipe('logo', [avif])],
      [{ row: logo, body }]
    );

    const response = await serveMediaVariant(request('192.avif'));

    expect(response.headers.get('content-type')).toBe('image/avif');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(body);
    expect(fixture.state.queries.map((query) => query.kind)).toEqual(['logo']);
  });

  it('returns a logo variant 304 when its ETag matches', async () => {
    const row = variant(
      'logo',
      'webp',
      192,
      'logo-192',
      'variants/logo.webp',
      3
    );
    const etag = `"variant-${row.id}-${row.updatedAt.getTime()}-${row.byteSize}"`;
    configure([recipe('logo', [webp])], [{ row }]);

    const response = await serveMediaVariant(
      request('192.webp', { 'if-none-match': etag })
    );

    expect(response.status).toBe(304);
    expect(response.headers.get('etag')).toBe(etag);
    expect(response.headers.get('cache-control')).toBe(
      'public, max-age=31536000, immutable'
    );
    expect(await response.text()).toBe('');
    expect(fixture.storage.read).not.toHaveBeenCalled();
  });

  it('serves the management derivative the media library shows', async () => {
    const body = new Uint8Array([6, 7]);
    const row = variant(
      'management',
      'webp',
      256,
      'management-256',
      'variants/management.webp',
      body.byteLength
    );
    configure(
      [
        recipe('management', [webp], [256]),
        recipe('logo', [webp]),
        recipe('responsive', [webp])
      ],
      [{ row, body }]
    );

    const response = await serveMediaVariant(request('256.webp'));

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/webp');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(body);
    expect(fixture.state.queries.map((query) => query.kind)).toEqual([
      'responsive',
      'logo',
      'management'
    ]);
  });

  it('keeps logo variants ahead of overlapping management variants', async () => {
    const logoBody = new Uint8Array([8, 9]);
    const managementBody = new Uint8Array([6, 7]);
    const logo = variant(
      'logo',
      'webp',
      192,
      'logo-192',
      'variants/logo.webp',
      logoBody.byteLength
    );
    const management = variant(
      'management',
      'webp',
      192,
      'management-192',
      'variants/management.webp',
      managementBody.byteLength
    );
    configure(
      [recipe('management', [webp]), recipe('logo', [webp])],
      [
        { row: management, body: managementBody },
        { row: logo, body: logoBody }
      ]
    );

    const response = await serveMediaVariant(request('192.webp'));

    expect(new Uint8Array(await response.arrayBuffer())).toEqual(logoBody);
  });

  it('does not expose derivative rows of an unknown kind', async () => {
    const row = variant(
      'unknown',
      'webp',
      192,
      'unknown-192',
      'variants/unknown.webp',
      1
    );
    configure(
      [recipe('unknown', [webp])],
      [{ row, body: new Uint8Array([1]) }]
    );

    await expectNotFound('192.webp');

    expect(fixture.state.queries).toEqual([]);
    expect(fixture.storage.read).not.toHaveBeenCalled();
  });

  it('returns 404 for malformed or unsupported variant paths without querying rows', async () => {
    configure([recipe('responsive', [webp]), recipe('logo', [webp])], []);

    await expectNotFound('wide.webp');
    await expectNotFound('192.gif');

    expect(fixture.state.queries).toEqual([]);
  });

  it('returns 404 when no responsive or logo row exists', async () => {
    configure([recipe('responsive', [webp]), recipe('logo', [webp])], []);

    await expectNotFound('192.webp');

    expect(fixture.state.queries.map((query) => query.kind)).toEqual([
      'responsive',
      'logo'
    ]);
  });

  it('returns 404 when the selected responsive row has no stored object', async () => {
    const responsive = variant(
      'responsive',
      'webp',
      192,
      'responsive-192',
      'variants/missing-responsive.webp',
      3
    );
    const logoBody = new Uint8Array([1, 2, 3]);
    const logo = variant(
      'logo',
      'webp',
      192,
      'logo-192',
      'variants/logo.webp',
      logoBody.byteLength
    );
    configure(
      [recipe('responsive', [webp]), recipe('logo', [webp])],
      [{ row: responsive }, { row: logo, body: logoBody }]
    );

    await expectNotFound('192.webp');

    expect(fixture.state.queries.map((query) => query.kind)).toEqual([
      'responsive'
    ]);
    expect(fixture.storage.read).toHaveBeenCalledWith(
      responsive.storedFilename
    );
  });
});

describe('social image route', () => {
  beforeEach(resetFixture);

  const socialRequest = (headers?: HeadersInit) => ({
    params: { id: 'asset-1' },
    request: new Request('https://cms.test/media/asset-1/social.jpg', {
      headers
    })
  });
  const revalidated = 'public, max-age=3600, must-revalidate';
  const original = new Uint8Array([7, 7, 7, 7]);
  function addOriginal() {
    fixture.state.assets.set('asset-1', {
      id: 'asset-1',
      checksum: 'abc123',
      mimeType: 'image/png',
      byteSize: original.byteLength,
      storedFilename: 'originals/asset-1.png',
      originalFilename: 'asset.png',
      updatedAt: new Date('2026-10-18T09:00:00.000Z')
    });
    fixture.state.files.set('originals/asset-1.png', original);
  }

  it('serves the 1200 px responsive JPEG', async () => {
    const body = new Uint8Array([1, 2, 3]);
    const row = variant(
      'responsive',
      'jpeg',
      1200,
      'social-1200',
      'variants/social.jpg',
      body.byteLength
    );
    configure([recipe('responsive', [webp, jpeg], [1200])], [{ row, body }]);
    addOriginal();

    const response = await serveSocialImage(socialRequest());

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    expect(response.headers.get('cache-control')).toBe(revalidated);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(body);
    expect(fixture.state.queries).toEqual([
      { mediaId: 'asset-1', kind: 'responsive', width: 1200, format: 'jpeg' }
    ]);
  });

  it('answers 304 when the variant ETag matches', async () => {
    const row = variant(
      'responsive',
      'jpeg',
      1200,
      'social-1200',
      'variants/social.jpg',
      3
    );
    const etag = `"variant-${row.id}-${row.updatedAt.getTime()}-${row.byteSize}"`;
    configure([recipe('responsive', [jpeg], [1200])], [{ row }]);

    const response = await serveSocialImage(
      socialRequest({ 'if-none-match': etag })
    );

    expect(response.status).toBe(304);
    expect(response.headers.get('cache-control')).toBe(revalidated);
    expect(fixture.storage.read).not.toHaveBeenCalled();
  });

  it('falls back to the original while the JPEG is not derived', async () => {
    configure([recipe('responsive', [jpeg], [1200])], []);
    addOriginal();

    const response = await serveSocialImage(socialRequest());

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('cache-control')).toBe(revalidated);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(original);
  });

  it('falls back to the original when the variant file is gone', async () => {
    const row = variant(
      'responsive',
      'jpeg',
      1200,
      'social-1200',
      'variants/gone.jpg',
      3
    );
    configure([recipe('responsive', [jpeg], [1200])], [{ row }]);
    addOriginal();

    const response = await serveSocialImage(socialRequest());

    expect(response.headers.get('content-type')).toBe('image/png');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(original);
  });

  it('keeps the original media address immutable', async () => {
    addOriginal();

    const response = await serveOriginalMedia(socialRequest());

    expect(response.headers.get('cache-control')).toBe(
      'public, max-age=31536000, immutable'
    );
  });

  it('falls back to the original when the recipes have no JPEG', async () => {
    configure([recipe('responsive', [webp], [1200])], []);
    addOriginal();

    const response = await serveSocialImage(socialRequest());

    expect(response.headers.get('content-type')).toBe('image/png');
    expect(fixture.state.queries).toEqual([]);
  });

  it('answers 404 for an unknown asset', async () => {
    configure([recipe('responsive', [jpeg], [1200])], []);

    await expect(serveSocialImage(socialRequest())).rejects.toMatchObject({
      status: 404
    });
  });
});
