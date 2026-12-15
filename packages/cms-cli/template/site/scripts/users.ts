import 'dotenv/config';
import '../src/lib/site/server/auth';
import { pool } from '@carlinacms/sveltekit/server/db';
import { runCmsUserMaintenanceCli } from '@carlinacms/sveltekit/server/user-maintenance-cli';

try {
  await runCmsUserMaintenanceCli(process.argv.slice(2));
} catch (cause) {
  console.error(
    `CarlinaCMS users: ${cause instanceof Error ? cause.message : String(cause)}`
  );
  process.exitCode = 1;
} finally {
  await pool?.end();
}
