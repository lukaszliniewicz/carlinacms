import 'dotenv/config';
import '../src/lib/site/application';
import { pool } from '@carlinacms/sveltekit/server/db';
import { runPagePublicationWorker } from '@carlinacms/sveltekit/server/page-publication-worker';

const controller = new AbortController();
const stop = () => controller.abort();

process.once('SIGINT', stop);
process.once('SIGTERM', stop);

try {
  // Publishes scheduled pages when they fall due. A module with its own
  // content type, such as News, runs its own worker for its kind.
  await runPagePublicationWorker({
    signal: controller.signal,
    closePool: false
  });
} catch {
  console.error(
    'Page publication worker stopped because its runtime is unavailable.'
  );
  process.exitCode = 1;
} finally {
  try {
    await pool?.end();
  } catch {
    console.error('Page publication worker database cleanup failed.');
    process.exitCode = 1;
  } finally {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
  }
}
