import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CmsRegistry } from '@carlinacms/core/cms-registry';

const fixture = vi.hoisted(() => {
  type Job = {
    id: string;
    mediaId: string;
    status: string;
    attempts: number;
    createdAt: Date;
    lockedAt: Date | null;
    lockedBy: string | null;
    error?: string | null;
  };
  type Variant = { storedFilename: string };
  const state = {
    job: null as Job | null,
    assetExists: true,
    variant: null as Variant | null,
    otherVariant: null as (Variant & { kind: string }) | null,
    otherOriginal: null as Variant | null,
    referenceFailure: null as Error | null,
    files: new Map<string, Uint8Array>(),
    deletes: [] as string[],
    inserts: [] as string[],
    updates: [] as Record<string, unknown>[],
    lockedReads: 0,
    lockedTables: [] as unknown[],
    outsideReads: 0,
    referenceTables: [] as unknown[],
    ownerId: '',
    onWrite: null as null | (() => Promise<void>),
    insertFailure: null as Error | null,
    committedThenRejected: false,
    deleteFailure: null as Error | null
  };
  const storage = {
    ensureReady: vi.fn(async () => undefined),
    read: vi.fn(async () => new Uint8Array([1, 2, 3])),
    write: vi.fn(async (key: string, data: Uint8Array) => {
      state.files.set(key, data);
      await state.onWrite?.();
    }),
    delete: vi.fn(async (key: string) => {
      state.deletes.push(key);
      if (state.deleteFailure) throw state.deleteFailure;
      state.files.delete(key);
    })
  };
  const tx = {
    select: vi.fn(() => {
      const index = state.lockedReads++;
      const row =
        index === 0
          ? state.assetExists
            ? { id: 'asset-1' }
            : null
          : index === 1
            ? state.job
            : state.variant;
      const builder = {
        from: (table: unknown) => {
          state.lockedTables.push(table);
          return builder;
        },
        where: () => builder,
        limit: () => builder,
        for: async () => (row ? [row] : [])
      };
      return builder;
    }),
    insert: vi.fn(() => ({
      values: (values: { storedFilename: string }) => ({
        onDuplicateKeyUpdate: async () => {
          state.inserts.push(values.storedFilename);
          if (state.insertFailure) throw state.insertFailure;
          state.variant = { storedFilename: values.storedFilename };
        }
      })
    }))
  };
  const db = {
    select: vi.fn(() => {
      const builder = {
        from: (table: unknown) => {
          if (state.outsideReads >= 2) state.referenceTables.push(table);
          return builder;
        },
        where: () => builder,
        orderBy: () => builder,
        limit: async () => {
          const index = state.outsideReads++;
          if (index === 0) return [state.job];
          if (index === 1)
            return [
              {
                id: 'asset-1',
                mediaId: 'asset-1',
                width: 100,
                height: 80,
                storedFilename: 'originals/asset-1.jpg'
              }
            ];
          if (state.referenceFailure) throw state.referenceFailure;
          if (index === 2)
            return state.otherOriginal ? [state.otherOriginal] : [];
          if (state.committedThenRejected && state.variant)
            return [state.variant];
          return state.otherVariant ? [state.otherVariant] : [];
        }
      };
      return builder;
    }),
    update: vi.fn(() => ({
      set: (values: Record<string, unknown>) => ({
        where: async () => {
          state.updates.push(values);
          const job = state.job;
          if (!job) return { affectedRows: 0 };
          if (
            values.error ===
            'The processing lease expired after the maximum number of attempts.'
          ) {
            return { affectedRows: 0 };
          }
          if (values.status === 'processing') {
            Object.assign(job, values);
            state.ownerId = String(values.lockedBy);
            return { affectedRows: 1 };
          }
          if (job.status !== 'processing' || job.lockedBy !== state.ownerId) {
            return { affectedRows: 0 };
          }
          Object.assign(job, values);
          return { affectedRows: 1 };
        }
      })
    })),
    transaction: vi.fn(
      async (callback: (transaction: typeof tx) => Promise<unknown>) => {
        const result = await callback(tx);
        if (state.committedThenRejected) {
          throw new Error('lost COMMIT acknowledgement');
        }
        return result;
      }
    )
  };
  const sharp = vi.fn(() => {
    const pipeline = {
      rotate: () => pipeline,
      resize: () => pipeline,
      toColorspace: () => pipeline,
      webp: () => pipeline,
      toBuffer: async () => ({
        data: new Uint8Array([4, 5]),
        info: { width: 100, height: 80 }
      })
    };
    return pipeline;
  });
  return { state, storage, tx, db, sharp };
});

vi.mock('@carlinacms/sveltekit/server/db', () => ({ db: fixture.db }));
vi.mock('@carlinacms/media/server/storage', () => ({
  getMediaStorage: () => fixture.storage
}));
vi.mock('sharp', () => ({ default: fixture.sharp }));

import { createMediaWorker } from '@carlinacms/media/server/worker';
import {
  mediaAssets,
  mediaJobs,
  mediaVariants
} from '@carlinacms/sveltekit/server/db/schema/core';

const registry = {
  mediaDerivatives: [
    {
      id: 'media.test',
      moduleId: 'core',
      kind: 'responsive',
      widths: [100],
      formats: [
        {
          format: 'webp',
          extension: 'webp',
          mimeType: 'image/webp',
          quality: 80
        }
      ]
    }
  ]
} as unknown as CmsRegistry;

function resetFixture() {
  fixture.state.job = {
    id: 'job-1',
    mediaId: 'asset-1',
    status: 'queued',
    attempts: 0,
    createdAt: new Date(),
    lockedAt: null,
    lockedBy: null
  };
  fixture.state.assetExists = true;
  fixture.state.variant = null;
  fixture.state.otherVariant = null;
  fixture.state.otherOriginal = null;
  fixture.state.referenceFailure = null;
  fixture.state.files.clear();
  fixture.state.deletes = [];
  fixture.state.inserts = [];
  fixture.state.updates = [];
  fixture.state.lockedReads = 0;
  fixture.state.lockedTables = [];
  fixture.state.outsideReads = 0;
  fixture.state.referenceTables = [];
  fixture.state.ownerId = '';
  fixture.state.onWrite = null;
  fixture.state.insertFailure = null;
  fixture.state.committedThenRejected = false;
  fixture.state.deleteFailure = null;
  vi.clearAllMocks();
}

describe('media worker lease-fenced variant publication', () => {
  beforeEach(resetFixture);

  it('returns a job it was stopped during to the queue without counting the attempt', async () => {
    const controller = new AbortController();
    const reportError = vi.fn();
    const worker = createMediaWorker({
      registry,
      reportError,
      signal: controller.signal
    });
    controller.abort();
    await expect(worker.workOnce()).resolves.toBe(true);

    expect(fixture.storage.write).not.toHaveBeenCalled();
    expect(reportError).not.toHaveBeenCalled();
    expect(fixture.state.job).toMatchObject({
      status: 'queued',
      attempts: 0,
      error: null,
      lockedAt: null,
      lockedBy: null
    });
  });

  it('discards only its own staged file when ownership changes after the storage write', async () => {
    let releaseWrite!: () => void;
    let stored!: () => void;
    const storedPromise = new Promise<void>((resolve) => {
      stored = resolve;
    });
    const writeGate = new Promise<void>((resolve) => {
      releaseWrite = resolve;
    });
    fixture.state.onWrite = async () => {
      stored();
      await writeGate;
    };
    const reportError = vi.fn();
    const worker = createMediaWorker({ registry, reportError });
    const running = worker.workOnce();
    await storedPromise;

    const staged = fixture.storage.write.mock.calls[0]?.[0];
    expect(staged).toMatch(/^variants\/asset-1-100-[\da-f-]+\.webp$/);
    expect(fixture.state.files.has(staged)).toBe(true);
    expect(
      fixture.state.updates.filter(
        (values) =>
          values.lockedAt instanceof Date && values.status === undefined
      )
    ).toHaveLength(2);

    fixture.state.job!.lockedBy = 'winning-worker';
    fixture.state.variant = { storedFilename: 'variants/winner.webp' };
    fixture.state.files.set('variants/winner.webp', new Uint8Array([9]));
    releaseWrite();
    await expect(running).resolves.toBe(true);

    expect(fixture.db.transaction).toHaveBeenCalledOnce();
    expect(fixture.tx.insert).not.toHaveBeenCalled();
    expect(fixture.state.inserts).toEqual([]);
    expect(fixture.state.job!.status).toBe('processing');
    expect(fixture.state.job!.lockedBy).toBe('winning-worker');
    expect(fixture.state.deletes).toEqual([staged]);
    expect(fixture.state.files.has(staged)).toBe(false);
    expect(fixture.state.files.has('variants/winner.webp')).toBe(true);
    expect(reportError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'The media processing lease was lost.'
      }),
      { jobId: 'job-1', attempt: 1 }
    );
  });

  it('discards the staged file when the lease expires before metadata publication', async () => {
    fixture.state.onWrite = async () => {
      fixture.state.job!.lockedAt = new Date(Date.now() - 15 * 60_000 - 1);
    };
    const reportError = vi.fn();
    const worker = createMediaWorker({ registry, reportError });

    await expect(worker.workOnce()).resolves.toBe(true);

    const staged = fixture.storage.write.mock.calls[0]?.[0];
    expect(fixture.tx.insert).not.toHaveBeenCalled();
    expect(fixture.state.deletes).toEqual([staged]);
    expect(fixture.state.files.has(staged)).toBe(false);
    expect(reportError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'The media processing lease was lost.'
      }),
      { jobId: 'job-1', attempt: 1 }
    );
  });

  it('discards its staged file when the asset is deleted while writing', async () => {
    fixture.state.onWrite = async () => {
      fixture.state.assetExists = false;
      fixture.state.job = null;
    };
    const reportError = vi.fn();
    const worker = createMediaWorker({ registry, reportError });

    await expect(worker.workOnce()).resolves.toBe(true);

    const staged = fixture.storage.write.mock.calls[0]?.[0];
    expect(fixture.state.lockedTables).toEqual([mediaAssets]);
    expect(fixture.tx.insert).not.toHaveBeenCalled();
    expect(fixture.state.deletes).toEqual([staged]);
    expect(fixture.state.files.has(staged)).toBe(false);
    expect(
      fixture.state.updates.some((values) => values.status === 'completed')
    ).toBe(false);
    expect(reportError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'The media asset was removed before derivative publication.'
      }),
      { jobId: 'job-1', attempt: 1 }
    );
  });

  it('publishes under the current lease, completes the job and removes the obsolete file', async () => {
    fixture.state.variant = { storedFilename: 'variants/previous.webp' };
    fixture.state.files.set('variants/previous.webp', new Uint8Array([7]));
    const worker = createMediaWorker({ registry });

    await expect(worker.workOnce()).resolves.toBe(true);

    const staged = fixture.storage.write.mock.calls[0]?.[0];
    expect(fixture.storage.write).toHaveBeenCalledWith(
      staged,
      new Uint8Array([4, 5])
    );
    expect(fixture.tx.select).toHaveBeenCalledTimes(3);
    expect(fixture.state.lockedTables).toEqual([
      mediaAssets,
      mediaJobs,
      mediaVariants
    ]);
    expect(fixture.state.inserts).toEqual([staged]);
    expect(fixture.state.variant?.storedFilename).toBe(staged);
    expect(fixture.state.files.has(staged)).toBe(true);
    expect(fixture.state.deletes).toEqual(['variants/previous.webp']);
    expect(fixture.state.job!.status).toBe('completed');
  });

  it('removes the staged file and records a safe job error after metadata failure', async () => {
    fixture.state.insertFailure = new Error('secret provider diagnostics');
    const reportError = vi.fn();
    const worker = createMediaWorker({ registry, reportError });

    await expect(worker.workOnce()).resolves.toBe(true);

    const staged = fixture.storage.write.mock.calls[0]?.[0];
    expect(fixture.state.inserts).toEqual([staged]);
    expect(fixture.state.variant).toBeNull();
    expect(fixture.state.deletes).toEqual([staged]);
    expect(fixture.state.files.has(staged)).toBe(false);
    expect(fixture.state.job!.status).toBe('queued');
    expect(fixture.state.job!.error).toBe(
      'Media derivative processing failed.'
    );
    expect(reportError).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'secret provider diagnostics' }),
      { jobId: 'job-1', attempt: 1 }
    );
  });

  it('retains referenced staged bytes when the COMMIT acknowledgement is lost', async () => {
    fixture.state.committedThenRejected = true;
    const reportError = vi.fn();
    const worker = createMediaWorker({ registry, reportError });

    await expect(worker.workOnce()).resolves.toBe(true);

    const staged = fixture.storage.write.mock.calls[0]?.[0];
    expect(fixture.state.variant?.storedFilename).toBe(staged);
    expect(fixture.state.files.has(staged)).toBe(true);
    expect(fixture.state.referenceTables).toEqual([mediaAssets, mediaVariants]);
    expect(fixture.state.deletes).toEqual([]);
    expect(fixture.state.job!.status).toBe('queued');
    expect(fixture.state.job!.error).toBe(
      'Media derivative processing failed.'
    );
    expect(reportError).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'lost COMMIT acknowledgement' }),
      { jobId: 'job-1', attempt: 1 }
    );
  });

  it('retains staged bytes when publication and reference lookup both fail', async () => {
    fixture.state.insertFailure = new Error('metadata write failed');
    fixture.state.referenceFailure = new Error('reference lookup unavailable');
    const reportError = vi.fn();
    const worker = createMediaWorker({ registry, reportError });

    await expect(worker.workOnce()).resolves.toBe(true);

    const staged = fixture.storage.write.mock.calls[0]?.[0];
    expect(fixture.state.variant).toBeNull();
    expect(fixture.state.files.has(staged)).toBe(true);
    expect(fixture.state.deletes).toEqual([]);
    expect(fixture.state.job!.status).toBe('queued');
    expect(reportError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining(
          'Failed to remove a staged media derivative: variants/'
        )
      }),
      { jobId: 'job-1', attempt: 1 }
    );
    expect(reportError).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'metadata write failed' }),
      { jobId: 'job-1', attempt: 1 }
    );
  });

  it('reports staged-file cleanup failure without replacing the original metadata error', async () => {
    fixture.state.insertFailure = new Error('metadata write failed');
    fixture.state.deleteFailure = new Error('staged file removal failed');
    const reportError = vi.fn();
    const worker = createMediaWorker({ registry, reportError });

    await expect(worker.workOnce()).resolves.toBe(true);

    const staged = fixture.storage.write.mock.calls[0]?.[0];
    expect(fixture.state.deletes).toEqual([staged]);
    expect(fixture.state.job!.error).toBe(
      'Media derivative processing failed.'
    );
    expect(reportError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining(
          'Failed to remove a staged media derivative: variants/'
        )
      }),
      { jobId: 'job-1', attempt: 1 }
    );
    expect(reportError).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'metadata write failed' }),
      { jobId: 'job-1', attempt: 1 }
    );
  });

  it('reports obsolete-file cleanup failures while retaining the published variant', async () => {
    fixture.state.variant = { storedFilename: 'variants/previous.webp' };
    fixture.state.deleteFailure = new Error('disk failure');
    const reportError = vi.fn();
    const worker = createMediaWorker({ registry, reportError });

    await expect(worker.workOnce()).resolves.toBe(true);

    const staged = fixture.storage.write.mock.calls[0]?.[0];
    expect(fixture.state.variant?.storedFilename).toBe(staged);
    expect(fixture.state.deletes).toEqual(['variants/previous.webp']);
    expect(fixture.state.job!.status).toBe('completed');
    expect(reportError).toHaveBeenCalledWith(
      expect.objectContaining({
        message:
          'Failed to remove an obsolete media derivative: variants/previous.webp.'
      }),
      { jobId: 'job-1', attempt: 1 }
    );
  });

  it('retains a legacy file still referenced by another variant kind', async () => {
    fixture.state.variant = { storedFilename: 'variants/previous.webp' };
    fixture.state.otherVariant = {
      kind: 'management',
      storedFilename: 'variants/previous.webp'
    };
    fixture.state.files.set('variants/previous.webp', new Uint8Array([7]));
    const worker = createMediaWorker({ registry });

    await expect(worker.workOnce()).resolves.toBe(true);

    expect(fixture.state.variant?.storedFilename).toBe(
      fixture.storage.write.mock.calls[0]?.[0]
    );
    expect(fixture.state.deletes).toEqual([]);
    expect(fixture.state.files.has('variants/previous.webp')).toBe(true);
    expect(fixture.state.job!.status).toBe('completed');
  });

  it('retains a legacy derivative key still referenced by another original', async () => {
    fixture.state.variant = { storedFilename: 'variants/previous.webp' };
    fixture.state.otherOriginal = {
      storedFilename: 'variants/previous.webp'
    };
    fixture.state.files.set('variants/previous.webp', new Uint8Array([7]));
    const worker = createMediaWorker({ registry });

    await expect(worker.workOnce()).resolves.toBe(true);

    expect(fixture.state.variant?.storedFilename).toBe(
      fixture.storage.write.mock.calls[0]?.[0]
    );
    expect(fixture.state.referenceTables).toEqual([mediaAssets, mediaVariants]);
    expect(fixture.state.deletes).toEqual([]);
    expect(fixture.state.files.has('variants/previous.webp')).toBe(true);
    expect(fixture.state.job!.status).toBe('completed');
  });

  it('retains the old file and reports reference-lookup failure after publication', async () => {
    fixture.state.variant = { storedFilename: 'variants/previous.webp' };
    fixture.state.referenceFailure = new Error('database lookup unavailable');
    fixture.state.files.set('variants/previous.webp', new Uint8Array([7]));
    const reportError = vi.fn();
    const worker = createMediaWorker({ registry, reportError });

    await expect(worker.workOnce()).resolves.toBe(true);

    expect(fixture.state.variant?.storedFilename).toBe(
      fixture.storage.write.mock.calls[0]?.[0]
    );
    expect(fixture.state.deletes).toEqual([]);
    expect(fixture.state.files.has('variants/previous.webp')).toBe(true);
    expect(fixture.state.job!.status).toBe('completed');
    expect(reportError).toHaveBeenCalledWith(
      expect.objectContaining({
        message:
          'Failed to remove an obsolete media derivative: variants/previous.webp.'
      }),
      { jobId: 'job-1', attempt: 1 }
    );
  });
});
