import { beforeEach, describe, expect, it, vi } from 'vitest';

const core = vi.hoisted(() => ({
  runPagePublicationCycle: vi.fn(async () => 2),
  runPagePublicationWorker: vi.fn(async () => undefined)
}));

vi.mock('@carlinacms/sveltekit/server/page-publication-worker', () => core);

import {
  runNewsPublicationCycle,
  runNewsPublicationWorker
} from '../../packages/modules/news/src/server/publication-worker';
import { newsContentTypeLifecycle } from '../../packages/modules/news/src/server/lifecycle';

const articleScope = {
  kinds: ['article'],
  queue: 'news-publication',
  audit: { action: 'article.scheduled-publish', entityType: 'article' },
  contentTypeLifecycle: newsContentTypeLifecycle
};

describe('News publication worker', () => {
  beforeEach(() => vi.clearAllMocks());

  it('publishes articles through the core worker with News lifecycle and audit naming', async () => {
    const controller = new AbortController();
    await runNewsPublicationWorker({
      signal: controller.signal,
      closePool: false,
      once: false,
      runtime: 'inline'
    });
    expect(core.runPagePublicationWorker).toHaveBeenCalledWith({
      signal: controller.signal,
      closePool: false,
      once: false,
      runtime: 'inline',
      ...articleScope
    });
  });

  it('keeps its scope even when a caller passes other kinds', async () => {
    await runNewsPublicationWorker({
      kinds: ['standard']
    } as unknown as Parameters<typeof runNewsPublicationWorker>[0]);
    expect(core.runPagePublicationWorker).toHaveBeenCalledWith(
      expect.objectContaining({ kinds: ['article'] })
    );
  });

  it('runs one article cycle through the core cycle', async () => {
    const controller = new AbortController();
    await expect(
      runNewsPublicationCycle('worker-1', controller.signal)
    ).resolves.toBe(2);
    expect(core.runPagePublicationCycle).toHaveBeenCalledWith('worker-1', {
      ...articleScope,
      signal: controller.signal
    });
  });
});
