import { createHash } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  rm,
  symlink,
  truncate,
  writeFile
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  const state = {
    assets: [] as Row[],
    localizations: [] as Row[],
    locales: [{ code: 'en' }, { code: 'de' }, { code: 'fr' }] as Row[],
    jobs: [] as Row[],
    variants: [] as Row[],
    usages: [] as Row[],
    storageFiles: new Map<string, Uint8Array>(),
    storageWrites: [] as string[],
    lockedTables: [] as string[],
    updateCount: 0,
    registry: {
      mediaDerivatives: [] as Row[]
    }
  };

  function tableName(table: unknown) {
    return String(
      (table as Record<PropertyKey, unknown>)[Symbol.for('drizzle:Name')]
    );
  }

  function conditionParams(chunks: unknown[]) {
    const output: unknown[] = [];
    for (const chunk of chunks) {
      const values = Array.isArray(chunk) ? chunk : [chunk];
      for (const value of values) {
        if (value === null || typeof value !== 'object') continue;
        const record = value as Record<string, unknown>;
        if (Object.hasOwn(record, 'encoder') && Object.hasOwn(record, 'value'))
          output.push(record.value);
      }
    }
    return output;
  }

  function filteredRows(name: string, condition: unknown) {
    const rows =
      name === 'media_assets'
        ? state.assets
        : name === 'media_asset_localizations'
          ? state.localizations
          : name === 'site_locales'
            ? state.locales
            : name === 'media_jobs'
              ? state.jobs
              : name === 'media_variants'
                ? state.variants
                : name === 'media_usages'
                  ? state.usages
                  : [];
    const chunks = (condition as { queryChunks?: unknown[] } | undefined)
      ?.queryChunks;
    if (!chunks) return [...rows];
    const column = chunks.find(
      (chunk) =>
        chunk !== null &&
        typeof chunk === 'object' &&
        typeof (chunk as Record<string, unknown>).name === 'string' &&
        Object.hasOwn(chunk, 'config')
    ) as Record<string, unknown> | undefined;
    if (!column || typeof column.name !== 'string') return [...rows];
    const values = conditionParams(chunks);
    const isIn = chunks.some(Array.isArray);
    const property = column.name.replace(
      /_([a-z])/g,
      (_match, letter: string) => letter.toUpperCase()
    );
    return rows.filter((row) =>
      isIn ? values.includes(row[property]) : row[property] === values[0]
    );
  }

  function queryBuilder(transaction = false) {
    let name = '';
    let condition: unknown;
    let mode = 'then';
    const execute = () => {
      if (transaction && mode === 'for') state.lockedTables.push(name);
      return Promise.resolve(filteredRows(name, condition));
    };
    const builder = {
      from(table: unknown) {
        name = tableName(table);
        return builder;
      },
      where(value: unknown) {
        condition = value;
        return builder;
      },
      limit() {
        mode = 'limit';
        return Object.assign(execute(), { for: builder.for });
      },
      for() {
        mode = 'for';
        return execute();
      },
      then(
        resolve: (value: Row[]) => unknown,
        reject?: (reason: unknown) => unknown
      ) {
        return execute().then(resolve, reject);
      }
    };
    return builder;
  }

  const tx = {
    select: () => queryBuilder(true),
    insert(table: unknown) {
      const name = tableName(table);
      return {
        async values(input: unknown) {
          const rows = (Array.isArray(input) ? input : [input]) as Row[];
          if (name === 'media_assets') state.assets.push(...rows);
          else if (name === 'media_asset_localizations')
            state.localizations.push(...rows);
          else if (name === 'media_jobs') state.jobs.push(...rows);
          else if (name === 'media_usages') state.usages.push(...rows);
        }
      };
    }
  };

  const storage = {
    ensureReady: vi.fn(async () => undefined),
    availableBytes: vi.fn(async () => 1024 * 1024 * 1024),
    write: vi.fn(async (key: string, value: Uint8Array) => {
      state.storageFiles.set(key, Buffer.from(value));
      state.storageWrites.push(key);
    }),
    delete: vi.fn(async (key: string) => {
      state.storageFiles.delete(key);
    }),
    stat: vi.fn(async (key: string) => {
      const value = state.storageFiles.get(key);
      return value ? { key, byteSize: value.byteLength } : null;
    })
  };

  const db = {
    select: vi.fn(() => queryBuilder()),
    insert: tx.insert,
    update: vi.fn(() => ({
      set: () => ({
        where: async () => {
          state.updateCount += 1;
          return { affectedRows: 1 };
        }
      })
    })),
    transaction: vi.fn(
      async (run: (transaction: typeof tx) => Promise<unknown>) => run(tx)
    )
  };

  function reset() {
    state.assets.length = 0;
    state.localizations.length = 0;
    state.locales = [{ code: 'en' }, { code: 'de' }, { code: 'fr' }];
    state.jobs.length = 0;
    state.variants.length = 0;
    state.usages.length = 0;
    state.storageFiles.clear();
    state.storageWrites.length = 0;
    state.lockedTables.length = 0;
    state.updateCount = 0;
    state.registry = { mediaDerivatives: [] };
    vi.clearAllMocks();
  }

  return { state, storage, db, reset };
});

vi.mock('@carlinacms/sveltekit/server/db', () => ({ db: fixture.db }));
vi.mock('@carlinacms/sveltekit/server/media-storage', () => ({
  getMediaStorage: () => fixture.storage
}));
vi.mock('@carlinacms/core/application-context', () => ({
  getConfiguredCmsRegistry: () => fixture.state.registry
}));

import {
  importMediaManifest,
  readMediaBatchStatus
} from '@carlinacms/sveltekit/server/media-manifest';
import { importUpload } from '@carlinacms/sveltekit/server/media';

const temporaryRoots: string[] = [];

function checksum(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function createRoot() {
  const root = await mkdtemp(join(tmpdir(), 'carlinacms-media-manifest-'));
  temporaryRoots.push(root);
  return root;
}

async function putFile(root: string, file: string, bytes: Uint8Array) {
  const path = join(root, file);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, bytes);
  return path;
}

function asset(
  key: string,
  file: string,
  bytes: Uint8Array,
  overrides: Record<string, unknown> = {}
) {
  return {
    key,
    file,
    sha256: checksum(bytes),
    mimeType: 'application/pdf',
    alt: { en: 'A document' },
    ...overrides
  };
}

beforeEach(() => fixture.reset());

afterEach(async () => {
  await Promise.all(
    temporaryRoots
      .splice(0)
      .map((root) => rm(root, { recursive: true, force: true }))
  );
});

describe('media manifest preflight', () => {
  it('rejects malformed metadata and unsafe or escaping paths without writes', async () => {
    const root = await createRoot();
    const outside = await createRoot();
    const bytes = Buffer.from('%PDF-1.7\nfixture');
    await putFile(root, 'asset.pdf', bytes);
    await putFile(outside, 'outside.pdf', bytes);
    await symlink(join(outside, 'outside.pdf'), join(root, 'escape.pdf'));

    const malformed = await importMediaManifest(
      { schemaVersion: 1, unexpected: true, assets: [] },
      { root, actorId: 'actor-1', isAdmin: true }
    );
    expect(malformed.errors[0]?.code).toBe('invalid_manifest');

    const traversal = await importMediaManifest(
      {
        schemaVersion: 1,
        assets: [asset('traversal', '../outside.pdf', bytes)]
      },
      { root, actorId: 'actor-1', isAdmin: true, apply: true }
    );
    expect(traversal.errors[0]?.code).toBe('unsafe_file_path');

    const driveRelative = await importMediaManifest(
      {
        schemaVersion: 1,
        assets: [asset('drive-relative', 'C:outside.pdf', bytes)]
      },
      { root, actorId: 'actor-1', isAdmin: true, apply: true }
    );
    expect(driveRelative.errors[0]?.code).toBe('unsafe_file_path');

    const escape = await importMediaManifest(
      { schemaVersion: 1, assets: [asset('escape', 'escape.pdf', bytes)] },
      { root, actorId: 'actor-1', isAdmin: true, apply: true }
    );
    expect(escape.errors[0]?.code).toBe('symlink_escape');
    expect(JSON.stringify(escape)).not.toContain(outside);

    const credentialUrl = await importMediaManifest(
      {
        schemaVersion: 1,
        assets: [
          asset('credential-url', 'asset.pdf', bytes, {
            sourceUrl: 'https://user:password@example.test/source'
          })
        ]
      },
      { root, actorId: 'actor-1', isAdmin: true, apply: true }
    );
    expect(credentialUrl.errors[0]?.code).toBe('invalid_source_url');
    expect(fixture.state.storageWrites).toEqual([]);
    expect(fixture.db.transaction).not.toHaveBeenCalled();
  });

  it('checks every checksum before starting any import', async () => {
    const root = await createRoot();
    const first = Buffer.from('%PDF-1.7\nfirst');
    const second = Buffer.from('%PDF-1.7\nsecond');
    await putFile(root, 'first.pdf', first);
    await putFile(root, 'second.pdf', second);

    const result = await importMediaManifest(
      {
        schemaVersion: 1,
        assets: [
          asset('first', 'first.pdf', first),
          asset('second', 'second.pdf', second, { sha256: '0'.repeat(64) })
        ]
      },
      { root, actorId: 'actor-1', isAdmin: true, apply: true }
    );

    expect(result).toMatchObject({ ok: false, applied: true, partial: false });
    expect(result.errors).toEqual([
      { key: 'second', code: 'checksum_mismatch' }
    ]);
    expect(result.items).toEqual([]);
    expect(fixture.state.storageWrites).toEqual([]);
    expect(fixture.db.transaction).not.toHaveBeenCalled();
  });

  it('checks local import size limits and configured locales before writes', async () => {
    const root = await createRoot();
    const bytes = Buffer.from('%PDF-1.7\nfixture');
    await putFile(root, 'asset.pdf', bytes);
    const oversizedPath = await putFile(root, 'oversized.pdf', Buffer.alloc(0));
    await truncate(oversizedPath, 25 * 1024 * 1024 + 1);

    const oversized = await importMediaManifest(
      {
        schemaVersion: 1,
        assets: [
          asset('oversized', 'oversized.pdf', bytes, {
            sha256: '0'.repeat(64)
          })
        ]
      },
      { root, actorId: 'actor-1', isAdmin: true, apply: true }
    );
    expect(oversized.errors).toEqual([
      { key: 'oversized', code: 'source_too_large' }
    ]);

    const unknownLocale = await importMediaManifest(
      {
        schemaVersion: 1,
        assets: [
          asset('unknown-locale', 'asset.pdf', bytes, { alt: { xx: 'Text' } })
        ]
      },
      { root, actorId: 'actor-1', isAdmin: true, apply: true }
    );
    expect(unknownLocale.errors).toEqual([
      { key: 'unknown-locale', code: 'unknown_locale' }
    ]);
    expect(fixture.state.storageWrites).toEqual([]);
  });

  it('rejects more than 100 usage entries for one asset before writes', async () => {
    const usages = Array.from({ length: 101 }, (_, index) => ({
      ownerType: 'page',
      ownerId: `page-${index}`,
      field: 'hero'
    }));
    const result = await importMediaManifest(
      {
        schemaVersion: 1,
        assets: [
          {
            key: 'over-limit',
            file: 'missing.pdf',
            sha256: 'a'.repeat(64),
            mimeType: 'application/pdf',
            alt: {},
            usages
          }
        ]
      },
      { root: '/unused', actorId: 'actor-1', isAdmin: true, apply: true }
    );

    expect(result.errors).toEqual([{ code: 'too_many_usages_per_asset' }]);
    expect(fixture.db.select).not.toHaveBeenCalled();
    expect(fixture.db.transaction).not.toHaveBeenCalled();
    expect(fixture.storage.ensureReady).not.toHaveBeenCalled();
    expect(fixture.state.storageWrites).toEqual([]);
  });

  it('rejects more than 5000 usage entries across a manifest before writes', async () => {
    const usages = Array.from({ length: 100 }, (_, index) => ({
      ownerType: 'page',
      ownerId: `page-${index}`,
      field: 'hero'
    }));
    const assets = Array.from({ length: 51 }, (_, index) => ({
      key: `asset-${index}`,
      file: `missing-${index}.pdf`,
      sha256: 'a'.repeat(64),
      mimeType: 'application/pdf',
      alt: {},
      usages
    }));
    const result = await importMediaManifest(
      { schemaVersion: 1, assets },
      { root: '/unused', actorId: 'actor-1', isAdmin: true, apply: true }
    );

    expect(result.errors).toEqual([{ code: 'too_many_manifest_usages' }]);
    expect(fixture.db.select).not.toHaveBeenCalled();
    expect(fixture.db.transaction).not.toHaveBeenCalled();
    expect(fixture.storage.ensureReady).not.toHaveBeenCalled();
    expect(fixture.state.storageWrites).toEqual([]);
  });
});

describe('media manifest application', () => {
  it('is idempotent and preserves existing asset metadata while adding usages once', async () => {
    const root = await createRoot();
    const bytes = Buffer.from('%PDF-1.7\nrepeatable');
    await putFile(root, 'document.pdf', bytes);
    const manifest = {
      schemaVersion: 1,
      assets: [
        asset('manual', 'document.pdf', bytes, {
          alt: { en: 'Original description' },
          credit: 'Original credit',
          sourceUrl: 'https://example.test/source',
          usages: [{ ownerType: 'page', ownerId: 'page-1', field: 'hero' }]
        })
      ]
    };
    const options = { root, actorId: 'actor-1', isAdmin: true, apply: true };
    const first = await importMediaManifest(manifest, options);
    const originalAsset = fixture.state.assets[0];
    expect(first).toMatchObject({ ok: true, applied: true, partial: false });
    expect(first.items[0]).toMatchObject({
      duplicate: false,
      addedUsageCount: 1
    });
    expect(fixture.state.storageWrites).toHaveLength(1);

    const changedManifest = {
      schemaVersion: 1,
      assets: [
        asset('manual', 'document.pdf', bytes, {
          alt: { en: 'Replacement description' },
          credit: 'Replacement credit',
          sourceUrl: 'https://example.test/changed',
          usages: [{ ownerType: 'page', ownerId: 'page-1', field: 'hero' }]
        })
      ]
    };
    const second = await importMediaManifest(changedManifest, options);

    expect(second).toMatchObject({ ok: true, applied: true, partial: false });
    expect(second.items[0]).toMatchObject({
      duplicate: true,
      addedUsageCount: 0
    });
    expect(fixture.state.assets).toHaveLength(1);
    expect(fixture.state.assets[0]).toEqual(originalAsset);
    expect(
      fixture.state.localizations.find((row) => row.locale === 'en')?.alt
    ).toBe('Original description');
    expect(fixture.state.usages).toHaveLength(1);
    expect(fixture.state.storageWrites).toHaveLength(1);
    expect(fixture.state.updateCount).toBe(0);
    expect(fixture.state.lockedTables).toContain('media_assets');
  });

  it('returns a resumable partial receipt when a later file fails decoding', async () => {
    const root = await createRoot();
    const valid = Buffer.from('%PDF-1.7\nvalid');
    const invalid = Buffer.from('not a pdf');
    await putFile(root, 'valid.pdf', valid);
    await putFile(root, 'invalid.pdf', invalid);

    const result = await importMediaManifest(
      {
        schemaVersion: 1,
        assets: [
          asset('valid', 'valid.pdf', valid),
          asset('invalid', 'invalid.pdf', invalid)
        ]
      },
      { root, actorId: 'actor-1', isAdmin: true, apply: true }
    );

    expect(result).toMatchObject({ ok: false, applied: true, partial: true });
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      key: 'valid',
      sourceSha256: checksum(valid),
      duplicate: false
    });
    expect(result.errors).toEqual([
      { key: 'invalid', code: 'media_import_failed' }
    ]);
    expect(JSON.stringify(result)).not.toContain('not a pdf');
    expect(fixture.state.assets).toHaveLength(1);

    const resumedBytes = Buffer.from('%PDF-1.7\nrepaired');
    await putFile(root, 'invalid.pdf', resumedBytes);
    const resumed = await importMediaManifest(
      {
        schemaVersion: 1,
        assets: [
          asset('valid', 'valid.pdf', valid),
          asset('invalid', 'invalid.pdf', resumedBytes)
        ]
      },
      { root, actorId: 'actor-1', isAdmin: true, apply: true }
    );
    expect(resumed).toMatchObject({ ok: true, applied: true, partial: false });
    expect(resumed.items.map((item) => item.duplicate)).toEqual([true, false]);
    expect(fixture.state.assets).toHaveLength(2);
  });

  it('keeps source and sanitized checksums distinct for SVG imports', async () => {
    const root = await createRoot();
    const source = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10" class="brand"><rect width="10" height="10"/></svg>'
    );
    await putFile(root, 'brand.svg', source);
    const result = await importMediaManifest(
      {
        schemaVersion: 1,
        assets: [
          asset('brand', 'brand.svg', source, { mimeType: 'image/svg+xml' })
        ]
      },
      { root, actorId: 'actor-1', isAdmin: true, apply: true }
    );

    expect(result.ok).toBe(true);
    expect(result.items[0]?.sourceSha256).toBe(checksum(source));
    expect(result.items[0]?.storedChecksum).not.toBe(
      result.items[0]?.sourceSha256
    );
    expect(result.items[0]?.mediaId).toBeTruthy();
  });

  it('does not apply without an active administrator actor', async () => {
    const result = await importMediaManifest(
      { schemaVersion: 1, assets: [] },
      { root: '/unused', actorId: '', isAdmin: false, apply: true }
    );
    expect(result.errors[0]?.code).toBe('admin_required');
    expect(fixture.db.transaction).not.toHaveBeenCalled();
  });
});

describe('media batch readiness', () => {
  it('reports raster job and artifact states and allows SVG originals without jobs', async () => {
    fixture.state.registry.mediaDerivatives = [
      {
        id: 'responsive',
        moduleId: 'core',
        kind: 'responsive',
        widths: [100],
        formats: [{ format: 'webp', extension: 'webp', mimeType: 'image/webp' }]
      }
    ];
    fixture.state.assets.push(
      {
        id: 'ready',
        mimeType: 'image/png',
        width: 100,
        storedFilename: 'originals/ready.png'
      },
      {
        id: 'queued',
        mimeType: 'image/png',
        width: 100,
        storedFilename: 'originals/queued.png'
      },
      {
        id: 'failed',
        mimeType: 'image/png',
        width: 100,
        storedFilename: 'originals/failed.png'
      },
      {
        id: 'missing-object',
        mimeType: 'image/png',
        width: 100,
        storedFilename: 'originals/missing.png'
      },
      {
        id: 'missing-variant',
        mimeType: 'image/png',
        width: 100,
        storedFilename: 'originals/missing-variant.png'
      },
      {
        id: 'svg',
        mimeType: 'image/svg+xml',
        width: 10,
        storedFilename: 'originals/svg.svg'
      }
    );
    fixture.state.jobs.push(
      { mediaId: 'ready', status: 'completed' },
      { mediaId: 'queued', status: 'queued' },
      { mediaId: 'failed', status: 'failed' },
      { mediaId: 'missing-object', status: 'completed' },
      { mediaId: 'missing-variant', status: 'completed' }
    );
    fixture.state.variants.push(
      ...['ready', 'queued', 'failed', 'missing-object', 'missing-variant'].map(
        (mediaId) => ({
          mediaId,
          kind: 'responsive',
          format: 'webp',
          width: 100,
          storedFilename: `variants/${mediaId}.webp`
        })
      )
    );
    for (const mediaId of ['ready', 'queued', 'failed', 'missing-variant']) {
      fixture.state.storageFiles.set(
        `originals/${mediaId}.png`,
        new Uint8Array([1])
      );
    }
    for (const mediaId of ['ready', 'queued', 'failed']) {
      fixture.state.storageFiles.set(
        `variants/${mediaId}.webp`,
        new Uint8Array([2])
      );
    }
    fixture.state.storageFiles.set('originals/svg.svg', new Uint8Array([3]));

    const result = await readMediaBatchStatus([
      'ready',
      'queued',
      'failed',
      'missing-object',
      'missing-variant',
      'svg',
      'unknown'
    ]);
    const byId = new Map(result.items.map((item) => [item.mediaId, item]));

    expect(byId.get('ready')?.status).toBe('ready');
    expect(byId.get('queued')?.status).toBe('pending');
    expect(byId.get('failed')?.status).toBe('failed');
    expect(byId.get('missing-object')?.status).toBe('missing');
    expect(byId.get('missing-variant')).toMatchObject({
      status: 'missing',
      missingVariants: 1
    });
    expect(byId.get('svg')?.status).toBe('ready');
    expect(byId.get('unknown')?.status).toBe('missing');
    expect(result.counts).toEqual({
      total: 7,
      ready: 2,
      pending: 1,
      failed: 1,
      missing: 3
    });
    expect(result.ready).toBe(false);
    expect(fixture.storage.ensureReady).not.toHaveBeenCalled();
    expect(fixture.storage.write).not.toHaveBeenCalled();
  });

  it('rejects empty, malformed, and oversized ID batches without database reads', async () => {
    for (const ids of [
      [],
      [''],
      Array.from({ length: 501 }, (_, index) => `id-${index}`)
    ]) {
      const result = await readMediaBatchStatus(ids);
      expect(result.errors[0]?.code).toBe('invalid_media_ids');
    }
    expect(fixture.db.select).not.toHaveBeenCalled();
  });
});

describe('importUpload manifest metadata option', () => {
  it('returns an existing duplicate without filling blank metadata when preservation is requested', async () => {
    const bytes = Buffer.from('%PDF-1.7\nmetadata-preservation');
    const existing = {
      id: 'existing-media',
      checksum: checksum(bytes),
      storedFilename: 'originals/existing-media.pdf',
      originalFilename: 'existing.pdf',
      mimeType: 'application/pdf',
      byteSize: bytes.length,
      width: null,
      height: null,
      sourceUrl: null,
      credit: null,
      altEn: '',
      altDe: '',
      lockVersion: 1
    };
    fixture.state.assets.push(existing);
    fixture.state.storageFiles.set(existing.storedFilename, bytes);
    fixture.state.localizations.push({
      id: 'locale-existing',
      mediaId: existing.id,
      locale: 'en',
      alt: '',
      lockVersion: 1
    });

    const result = await importUpload(
      new File([bytes], 'incoming.pdf', { type: 'application/pdf' }),
      'actor-1',
      true,
      {
        localizations: { en: 'Must not be added' },
        credit: 'Must not be added',
        sourceUrl: 'https://example.test/new-source'
      },
      { preserveExistingMetadata: true }
    );

    expect(result).toMatchObject({
      asset: existing,
      localizations: { en: '' },
      duplicate: true
    });
    expect(fixture.state.updateCount).toBe(0);
    expect(fixture.state.storageWrites).toEqual([]);
    expect(fixture.db.transaction).not.toHaveBeenCalled();
  });

  it('restores the stored original when a duplicate asset has lost its file', async () => {
    const bytes = Buffer.from('%PDF-1.7\nlost-original');
    const existing = {
      id: 'lost-media',
      checksum: checksum(bytes),
      storedFilename: 'originals/lost-media.pdf',
      originalFilename: 'lost.pdf',
      mimeType: 'application/pdf',
      byteSize: bytes.length,
      width: null,
      height: null,
      sourceUrl: null,
      credit: null,
      altEn: '',
      altDe: '',
      lockVersion: 1
    };
    fixture.state.assets.push(existing);

    const result = await importUpload(
      new File([bytes], 'incoming.pdf', { type: 'application/pdf' }),
      'actor-1',
      true,
      {},
      { preserveExistingMetadata: true }
    );

    expect(result).toMatchObject({
      asset: { id: 'lost-media' },
      duplicate: true
    });
    expect(fixture.state.storageWrites).toEqual([existing.storedFilename]);
    // The write runs under the asset lock a deletion takes.
    expect(fixture.state.lockedTables).toEqual(['media_assets']);
    expect(
      Buffer.from(
        fixture.state.storageFiles.get(existing.storedFilename)!
      ).equals(bytes)
    ).toBe(true);
  });
});
