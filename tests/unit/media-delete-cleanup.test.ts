import { beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => {
  const selected: unknown[][] = [];
  const audit: unknown[] = [];
  const locks: string[] = [];
  const query = (table: unknown) => {
    const result = Promise.resolve(selected.shift() ?? []);
    const locked = Object.assign(result, {
      for: () => {
        locks.push(
          String(
            (table as Record<PropertyKey, unknown>)[Symbol.for('drizzle:Name')]
          )
        );
        return result;
      }
    });
    return { where: () => Object.assign(locked, { limit: () => locked }) };
  };
  const remove = vi.fn(() => ({ where: async () => [{ affectedRows: 1 }] }));
  const tx = {
    select: () => ({ from: query }),
    delete: remove,
    insert: vi.fn(() => ({
      values: async (value: unknown) => {
        audit.push(value);
      }
    }))
  };
  return {
    selected,
    audit,
    txDelete: remove,
    locks,
    transaction: vi.fn(async (run: (value: typeof tx) => Promise<unknown>) =>
      run(tx)
    ),
    remove: vi.fn(async (_key: string) => undefined),
    query
  };
});

vi.mock('@carlinacms/sveltekit/server/db', () => ({
  db: {
    select: () => ({ from: fixture.query }),
    transaction: fixture.transaction
  }
}));
vi.mock('@carlinacms/sveltekit/server/media-storage', () => ({
  getMediaStorage: () => ({ delete: fixture.remove })
}));
vi.mock('@carlinacms/sveltekit/server/application-runtime', () => ({
  getServerApplicationRuntime: () => ({ mediaUsages: async () => [] })
}));

import { deleteMediaAsset } from '@carlinacms/sveltekit/server/media-admin-service';

describe('media deletion cleanup evidence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fixture.audit.length = 0;
    fixture.selected.length = 0;
    fixture.locks.length = 0;
    fixture.selected.push(
      [
        {
          id: 'media-1',
          lockVersion: 1,
          storedFilename: 'originals/source.jpg',
          originalFilename: 'source.jpg'
        }
      ],
      [],
      [],
      [
        {
          id: 'media-1',
          lockVersion: 1,
          storedFilename: 'originals/source.jpg',
          originalFilename: 'source.jpg'
        }
      ],
      [
        { storedFilename: 'variants/small.webp' },
        { storedFilename: 'variants/small.webp' }
      ],
      // The in-use check repeated under the asset lock: pages, then usages.
      [],
      []
    );
  });

  const actor = {
    userId: 'admin-1',
    isAdmin: true,
    ipAddress: '127.0.0.1',
    surface: 'admin' as const
  };

  it('preserves exact recovery keys and reports partial cleanup without raw errors', async () => {
    fixture.remove.mockRejectedValueOnce(new Error('private-storage-marker'));
    const result = await deleteMediaAsset('media-1', 1, actor);
    expect(result).toMatchObject({
      ok: false,
      status: 503,
      details: {
        deleted: true,
        failedFiles: ['originals/source.jpg']
      }
    });
    expect(fixture.remove.mock.calls.map(([key]) => key)).toEqual([
      'originals/source.jpg',
      'variants/small.webp'
    ]);
    expect(fixture.audit[0]).toMatchObject({
      action: 'media.delete',
      payload: {
        storedFilenames: ['originals/source.jpg', 'variants/small.webp']
      }
    });
    expect(JSON.stringify(result)).not.toContain('private-storage-marker');
  });

  it('reports successful deletion after every unique file was removed', async () => {
    const result = await deleteMediaAsset('media-1', 1, actor);
    expect(result).toMatchObject({
      ok: true,
      status: 200,
      data: { deleted: true }
    });
    expect(fixture.remove).toHaveBeenCalledTimes(2);
    expect(fixture.locks).toEqual(['media_assets', 'media_variants']);
  });

  it('does not touch storage when the database deletion loses its version race', async () => {
    fixture.transaction.mockResolvedValueOnce(null);
    expect(await deleteMediaAsset('media-1', 1, actor)).toMatchObject({
      ok: false,
      status: 409
    });
    expect(fixture.remove).not.toHaveBeenCalled();
  });

  it('includes a derivative committed before the locked deletion snapshot', async () => {
    fixture.selected[4].push({
      storedFilename: 'variants/newly-published.webp'
    });
    expect(await deleteMediaAsset('media-1', 1, actor)).toMatchObject({
      ok: true
    });
    expect(fixture.remove.mock.calls.map(([key]) => key)).toContain(
      'variants/newly-published.webp'
    );
    expect(fixture.audit[0]).toMatchObject({
      payload: {
        storedFilenames: [
          'originals/source.jpg',
          'variants/small.webp',
          'variants/newly-published.webp'
        ]
      }
    });
    expect(fixture.locks).toEqual(['media_assets', 'media_variants']);
  });

  it('refuses a deletion when a page links the asset after the first check', async () => {
    // A page save committed its usage row between the unlocked check and the
    // asset lock. Only a check made under the lock can see it.
    fixture.selected[5] = [{ id: 'page-1' }];
    expect(await deleteMediaAsset('media-1', 1, actor)).toMatchObject({
      ok: false,
      status: 409,
      code: 'media.in_use'
    });
    expect(fixture.txDelete).not.toHaveBeenCalled();
    expect(fixture.audit).toEqual([]);
    expect(fixture.remove).not.toHaveBeenCalled();
  });

  it('refuses a deletion when a usage row appears after the first check', async () => {
    fixture.selected[6] = [
      { mediaId: 'media-1', ownerType: 'page', ownerId: 'page-1' }
    ];
    expect(await deleteMediaAsset('media-1', 1, actor)).toMatchObject({
      ok: false,
      status: 409,
      code: 'media.in_use'
    });
    expect(fixture.txDelete).not.toHaveBeenCalled();
    expect(fixture.audit).toEqual([]);
    expect(fixture.remove).not.toHaveBeenCalled();
  });

  it('preserves an original or variant key still used by another asset', async () => {
    fixture.selected.push(
      [{ id: 'other-asset' }],
      [],
      [],
      [{ id: 'other-variant' }]
    );
    expect(await deleteMediaAsset('media-1', 1, actor)).toMatchObject({
      ok: true
    });
    expect(fixture.remove).not.toHaveBeenCalled();
  });
});
