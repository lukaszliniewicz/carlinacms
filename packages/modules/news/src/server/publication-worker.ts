import {
  runPagePublicationCycle,
  runPagePublicationWorker,
  type PagePublicationScope,
  type PagePublicationWorkerOptions
} from '@carlinacms/sveltekit/server/page-publication-worker';
import { newsContentTypeLifecycle } from './lifecycle';

/**
 * Articles publish through the core worker's claim and publish code, limited
 * to the article kind, with News's lifecycle (which records when an article
 * was first published) and its audit naming.
 */
const newsPublicationScope: PagePublicationScope = Object.freeze({
  kinds: Object.freeze(['article']),
  queue: 'news-publication',
  audit: Object.freeze({
    action: 'article.scheduled-publish',
    entityType: 'article'
  }),
  contentTypeLifecycle: newsContentTypeLifecycle
});

export type NewsPublicationWorkerOptions = Omit<
  PagePublicationWorkerOptions,
  keyof PagePublicationScope
>;

export async function runNewsPublicationCycle(
  workerId: string,
  signal?: AbortSignal
) {
  return runPagePublicationCycle(workerId, { ...newsPublicationScope, signal });
}

export async function runNewsPublicationWorker(
  options: NewsPublicationWorkerOptions = {}
) {
  await runPagePublicationWorker({ ...options, ...newsPublicationScope });
}
