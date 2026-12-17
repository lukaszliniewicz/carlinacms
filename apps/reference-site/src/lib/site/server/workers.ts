import { configureSiteWorkers } from '@carlinacms/sveltekit/server/site-workers';

/**
 * The reference site's queues. It runs them as separate supervised processes
 * (`pnpm media:worker` and `pnpm publication:worker`); `inline`, or
 * `CARLINACMS_WORKERS=inline`, would run them in the web process instead.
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
    }
  }
});
