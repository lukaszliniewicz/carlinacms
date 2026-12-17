import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { and, eq, gte, isNull, lt, or } from 'drizzle-orm';
import sharp, { type Sharp } from 'sharp';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import type { CmsRegistry } from '@carlinacms/core/cms-registry';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import { db } from '@carlinacms/sveltekit/server/db';
import {
  mediaAssets,
  mediaJobs,
  mediaVariants
} from '@carlinacms/sveltekit/server/db/schema/core';
import {
  planMediaDerivatives,
  type MediaDerivativeFormatDefinition
} from '../derivatives';
import { getMediaStorage } from './storage';

export interface MediaWorkerOptions {
  readonly registry?: CmsRegistry;
  readonly maximumAttempts?: number;
  readonly leaseMs?: number;
  readonly pollIntervalMs?: number;
  readonly signal?: AbortSignal;
  readonly reportError?: (
    error: Error,
    context: { readonly jobId: string; readonly attempt: number }
  ) => void;
}

function positiveInteger(
  value: number | undefined,
  fallback: number,
  label: string
) {
  const resolved = value ?? fallback;
  if (!Number.isInteger(resolved) || resolved <= 0) {
    throw new Error(`${label} must be a positive integer.`);
  }
  return resolved;
}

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

/** A stop arrived between two derivatives of a job. */
class MediaWorkerStopped extends Error {}

function waitForWork(delayMs: number, signal?: AbortSignal) {
  if (signal?.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, delayMs);
    signal?.addEventListener('abort', finish, { once: true });
  });
}

export function createMediaWorker(options: MediaWorkerOptions = {}) {
  if (!db) {
    throw new Error('DATABASE_URL is required for the media worker.');
  }
  const database = db;
  const storage = getMediaStorage();
  const recipes = (options.registry ?? getConfiguredCmsRegistry())
    .mediaDerivatives;
  const maximumAttempts = positiveInteger(
    options.maximumAttempts,
    3,
    'maximumAttempts'
  );
  const leaseMs = positiveInteger(options.leaseMs, 15 * 60_000, 'leaseMs');
  const pollIntervalMs = positiveInteger(
    options.pollIntervalMs,
    4_000,
    'pollIntervalMs'
  );
  const workerId =
    `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`.slice(0, 80);
  let ready = false;

  async function ensureReady() {
    if (ready) return;
    await storage.ensureReady();
    ready = true;
  }

  async function claimJob() {
    const now = new Date();
    const staleBefore = new Date(now.getTime() - leaseMs);
    const stale = or(
      isNull(mediaJobs.lockedAt),
      lt(mediaJobs.lockedAt, staleBefore)
    );

    await database
      .update(mediaJobs)
      .set({
        status: 'failed',
        error:
          'The processing lease expired after the maximum number of attempts.',
        lockedAt: null,
        lockedBy: null
      })
      .where(
        and(
          eq(mediaJobs.status, 'processing'),
          stale,
          gte(mediaJobs.attempts, maximumAttempts)
        )
      );

    const [queued] = await database
      .select()
      .from(mediaJobs)
      .where(
        and(
          lt(mediaJobs.attempts, maximumAttempts),
          eq(mediaJobs.status, 'queued')
        )
      )
      .orderBy(mediaJobs.createdAt)
      .limit(1);
    const [expiredLease] = queued
      ? []
      : await database
          .select()
          .from(mediaJobs)
          .where(
            and(
              lt(mediaJobs.attempts, maximumAttempts),
              eq(mediaJobs.status, 'processing'),
              stale
            )
          )
          .orderBy(mediaJobs.lockedAt, mediaJobs.createdAt)
          .limit(1);
    const candidate = queued ?? expiredLease;
    if (!candidate) return null;

    const previousState =
      candidate.status === 'queued'
        ? eq(mediaJobs.status, 'queued')
        : and(
            eq(mediaJobs.status, 'processing'),
            candidate.lockedAt
              ? eq(mediaJobs.lockedAt, candidate.lockedAt)
              : isNull(mediaJobs.lockedAt)
          );
    const attempts = candidate.attempts + 1;
    const result = await database
      .update(mediaJobs)
      .set({
        status: 'processing',
        lockedAt: now,
        lockedBy: workerId,
        attempts,
        error: null
      })
      .where(
        and(
          eq(mediaJobs.id, candidate.id),
          previousState,
          lt(mediaJobs.attempts, maximumAttempts)
        )
      );
    if (affectedRowCount(result) !== 1) return undefined;
    return {
      ...candidate,
      attempts,
      status: 'processing' as const,
      lockedAt: now,
      lockedBy: workerId
    };
  }

  async function renewLease(jobId: string) {
    const now = new Date();
    const result = await database
      .update(mediaJobs)
      .set({ lockedAt: now })
      .where(
        and(
          eq(mediaJobs.id, jobId),
          eq(mediaJobs.status, 'processing'),
          eq(mediaJobs.lockedBy, workerId),
          gte(mediaJobs.lockedAt, new Date(now.getTime() - leaseMs))
        )
      );
    if (affectedRowCount(result) !== 1) {
      throw new Error('The media processing lease was lost.');
    }
  }

  async function workOnce() {
    await ensureReady();
    const job = await claimJob();
    if (job === null) return false;
    if (job === undefined) return true;

    try {
      const [asset] = await database
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.id, job.mediaId))
        .limit(1);
      if (!asset?.width || !asset.height) {
        throw new Error('Image dimensions are missing.');
      }
      const input = await storage.read(asset.storedFilename);
      for (const plan of planMediaDerivatives(recipes, asset.width)) {
        // A stop does not wait for every derivative of a large image: the
        // job goes back to the queue and the next start redoes it.
        if (options.signal?.aborted) throw new MediaWorkerStopped();
        await renewLease(job.id);
        const filename = `${asset.id}-${plan.width}-${randomUUID()}.${plan.format.extension}`;
        const storedFilename = `variants/${filename}`;
        let pipeline = sharp(input)
          .rotate()
          .resize({
            width: plan.width,
            withoutEnlargement: true
          })
          .toColorspace('srgb');
        pipeline = encode(pipeline, plan.format);
        const { data, info } = await pipeline.toBuffer({
          resolveWithObject: true
        });
        await renewLease(job.id);
        let published = false;
        let writeAttempted = false;
        try {
          writeAttempted = true;
          await storage.write(storedFilename, data);
          const previousFilename = await database.transaction(async (tx) => {
            const [currentAsset] = await tx
              .select()
              .from(mediaAssets)
              .where(eq(mediaAssets.id, asset.id))
              .limit(1)
              .for('update');
            if (!currentAsset) {
              throw new Error(
                'The media asset was removed before derivative publication.'
              );
            }

            const [lease] = await tx
              .select()
              .from(mediaJobs)
              .where(eq(mediaJobs.id, job.id))
              .limit(1)
              .for('update');
            if (
              lease?.id !== job.id ||
              lease.status !== 'processing' ||
              lease.lockedBy !== workerId ||
              !lease.lockedAt ||
              lease.lockedAt.getTime() < Date.now() - leaseMs
            ) {
              throw new Error('The media processing lease was lost.');
            }

            const [previous] = await tx
              .select()
              .from(mediaVariants)
              .where(
                and(
                  eq(mediaVariants.mediaId, asset.id),
                  eq(mediaVariants.kind, plan.kind),
                  eq(mediaVariants.format, plan.format.format),
                  eq(mediaVariants.width, info.width)
                )
              )
              .limit(1)
              .for('update');
            await tx
              .insert(mediaVariants)
              .values({
                id: randomUUID(),
                mediaId: asset.id,
                kind: plan.kind,
                format: plan.format.format,
                width: info.width,
                height: info.height,
                byteSize: data.byteLength,
                storedFilename
              })
              .onDuplicateKeyUpdate({
                set: {
                  byteSize: data.byteLength,
                  height: info.height,
                  storedFilename
                }
              });
            return previous?.storedFilename;
          });
          published = true;
          if (previousFilename && previousFilename !== storedFilename) {
            try {
              // Legacy keys can also be referenced by another original or variant.
              const [[assetReference], [variantReference]] = await Promise.all([
                database
                  .select()
                  .from(mediaAssets)
                  .where(eq(mediaAssets.storedFilename, previousFilename))
                  .limit(1),
                database
                  .select()
                  .from(mediaVariants)
                  .where(eq(mediaVariants.storedFilename, previousFilename))
                  .limit(1)
              ]);
              if (!assetReference && !variantReference) {
                await storage.delete(previousFilename);
              }
            } catch (cause) {
              options.reportError?.(
                new Error(
                  `Failed to remove an obsolete media derivative: ${previousFilename}.`,
                  {
                    cause
                  }
                ),
                { jobId: job.id, attempt: job.attempts }
              );
            }
          }
        } finally {
          if (!published && writeAttempted) {
            try {
              // A rejected transaction may have committed before its acknowledgement was lost.
              const [[assetReference], [variantReference]] = await Promise.all([
                database
                  .select()
                  .from(mediaAssets)
                  .where(eq(mediaAssets.storedFilename, storedFilename))
                  .limit(1),
                database
                  .select()
                  .from(mediaVariants)
                  .where(eq(mediaVariants.storedFilename, storedFilename))
                  .limit(1)
              ]);
              if (!assetReference && !variantReference) {
                await storage.delete(storedFilename);
              }
            } catch (cause) {
              options.reportError?.(
                new Error(
                  `Failed to remove a staged media derivative: ${storedFilename}.`,
                  {
                    cause
                  }
                ),
                { jobId: job.id, attempt: job.attempts }
              );
            }
          }
        }
      }
      const now = new Date();
      const completed = await database
        .update(mediaJobs)
        .set({
          status: 'completed',
          completedAt: now,
          error: null,
          lockedAt: null,
          lockedBy: null
        })
        .where(
          and(
            eq(mediaJobs.id, job.id),
            eq(mediaJobs.status, 'processing'),
            eq(mediaJobs.lockedBy, workerId),
            gte(mediaJobs.lockedAt, new Date(now.getTime() - leaseMs))
          )
        );
      if (affectedRowCount(completed) !== 1) {
        throw new Error(
          'The media processing lease was lost before completion.'
        );
      }
    } catch (cause) {
      if (cause instanceof MediaWorkerStopped) {
        // Returned unharmed: the interrupted attempt does not count.
        await database
          .update(mediaJobs)
          .set({
            status: 'queued',
            attempts: Math.max(job.attempts - 1, 0),
            error: null,
            lockedAt: null,
            lockedBy: null
          })
          .where(
            and(
              eq(mediaJobs.id, job.id),
              eq(mediaJobs.status, 'processing'),
              eq(mediaJobs.lockedBy, workerId)
            )
          );
        return true;
      }
      const error = cause instanceof Error ? cause : new Error(String(cause));
      await database
        .update(mediaJobs)
        .set({
          status: job.attempts >= maximumAttempts ? 'failed' : 'queued',
          error: 'Media derivative processing failed.',
          lockedAt: null,
          lockedBy: null
        })
        .where(
          and(
            eq(mediaJobs.id, job.id),
            eq(mediaJobs.status, 'processing'),
            eq(mediaJobs.lockedBy, workerId)
          )
        );
      options.reportError?.(error, {
        jobId: job.id,
        attempt: job.attempts
      });
    }
    return true;
  }

  async function run() {
    while (!options.signal?.aborted) {
      const worked = await workOnce();
      if (!worked) {
        await waitForWork(pollIntervalMs, options.signal);
      }
    }
  }

  return Object.freeze({
    id: workerId,
    workOnce,
    run
  });
}

export async function runMediaWorker(options: MediaWorkerOptions = {}) {
  await createMediaWorker(options).run();
}
