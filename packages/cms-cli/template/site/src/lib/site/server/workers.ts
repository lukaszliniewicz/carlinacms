import { configureSiteWorkers } from '@carlinacms/sveltekit/server/site-workers';
import { selectedDurableWorkHandlers } from './durable-work';

/**
 * The site's queues and where they run.
 *
 * - `inline`: the web process runs every queue below. Use it only while one
 *   instance serves the site; `docs/workers.md` lists the limits.
 * - `separate`: run `pnpm media:worker`, `pnpm publication:worker` and
 *   `pnpm durable-work:worker` as supervised processes beside the web process.
 *
 * `CARLINACMS_WORKERS=inline` or `=separate` in the environment overrides the
 * mode here without a code change. The worker scripts stay usable in both.
 * Each queue is imported when it starts, so importing this file costs nothing.
 */
configureSiteWorkers({
  mode: 'separate',
  queues: {
    async media(signal) {
      const { runMediaWorker } =
        await import('@carlinacms/media/server/worker');
      await runMediaWorker({
        signal,
        reportError(error, context) {
          console.error(
            `Media job ${context.jobId} failed on attempt ` +
              `${context.attempt}: ${error.message}`
          );
        }
      });
    },
    async publication(signal) {
      const { runPagePublicationWorker } =
        await import('@carlinacms/sveltekit/server/page-publication-worker');
      // An inline queue runs until it is stopped, whatever WORKER_ONCE says.
      await runPagePublicationWorker({
        signal,
        closePool: false,
        once: false,
        runtime: 'inline'
      });
    },
    async 'durable-work'(signal) {
      const handlers = selectedDurableWorkHandlers();
      // No selected contribution adds durable work: nothing to run.
      if (Object.keys(handlers).length === 0) return;
      const { createDurableWorkWorker } =
        await import('@carlinacms/sveltekit/server/durable-work');
      await createDurableWorkWorker({
        handlers,
        signal,
        reportFailure(failure, context) {
          console.error(
            `Durable work job ${context.jobId} failed on attempt ` +
              `${context.attempt} (${failure.code}).`
          );
        }
      }).run();
    }
  }
});
