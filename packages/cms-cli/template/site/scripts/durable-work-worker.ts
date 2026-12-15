import 'dotenv/config';
import '../src/lib/site/application';
import { pool } from '@carlinacms/sveltekit/server/db';
import { createDurableWorkWorker } from '@carlinacms/sveltekit/server/durable-work';
import { selectedDurableWorkHandlers } from '../src/lib/site/server/durable-work';

const controller = new AbortController();
const stop = () => controller.abort();

process.once('SIGINT', stop);
process.once('SIGTERM', stop);

try {
  const handlers = selectedDurableWorkHandlers();
  if (Object.keys(handlers).length === 0) {
    console.log(
      'No selected contribution adds durable work, so the worker has nothing to run.'
    );
  } else {
    await createDurableWorkWorker({
      handlers,
      signal: controller.signal,
      reportFailure(failure, context) {
        console.error(
          `Durable work job ${context.jobId} failed on attempt ` +
            `${context.attempt} (${failure.code}).`
        );
      }
    }).run();
  }
} catch {
  console.error(
    'Durable work worker stopped because its runtime is unavailable.'
  );
  process.exitCode = 1;
} finally {
  try {
    await pool?.end();
  } catch {
    console.error('Durable work worker database cleanup failed.');
    process.exitCode = 1;
  } finally {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
  }
}
