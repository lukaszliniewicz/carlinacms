import 'dotenv/config';
import '../src/lib/site/application';
import { pool } from '@carlinacms/sveltekit/server/db';
import { runMediaWorker } from '@carlinacms/media/server/worker';

const controller = new AbortController();
const stop = () => controller.abort();

process.once('SIGINT', stop);
process.once('SIGTERM', stop);

try {
  await runMediaWorker({
    signal: controller.signal,
    reportError(error, context) {
      console.error(
        `Media job ${context.jobId} failed on attempt ` +
          `${context.attempt}: ${error.message}`
      );
    }
  });
} catch {
  console.error('Media worker stopped because its runtime is unavailable.');
  process.exitCode = 1;
} finally {
  try {
    await pool?.end();
  } catch {
    console.error('Media worker database cleanup failed.');
    process.exitCode = 1;
  } finally {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
  }
}
