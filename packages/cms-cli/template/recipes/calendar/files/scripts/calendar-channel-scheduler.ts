import 'dotenv/config';
import '../src/lib/site/application';
import { pool } from '@carlinacms/sveltekit/server/db';
import { siteComposition } from '../src/lib/site/server/composition';
import { calendar } from '../src/lib/site/server/selected-contributions';

const controller = new AbortController();
const stop = () => controller.abort();
process.once('SIGINT', stop);
process.once('SIGTERM', stop);

try {
  await siteComposition.services(calendar).scheduler.run({
    signal: controller.signal,
    reportFailure() {
      console.error(
        'Calendar channel scheduling failed; the next bounded interval will retry.'
      );
    }
  });
} catch {
  console.error(
    'Calendar channel scheduler stopped due to unavailable configuration or storage.'
  );
  process.exitCode = 1;
} finally {
  try {
    await pool?.end();
  } catch {
    console.error('Calendar channel scheduler database cleanup failed.');
    process.exitCode = 1;
  } finally {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
  }
}
