import { drizzle } from 'drizzle-orm/mysql2';
import { pool } from '@carlinacms/sveltekit/server/db';
import * as schema from './schema';

/**
 * The installation owns one complete typed schema. Contributions receive this
 * database through the composition rather than composing a partial schema or
 * reaching into the core database.
 */
function createSiteDatabase() {
  if (!pool) {
    throw new Error(
      'The site database requires DATABASE_URL to be configured.'
    );
  }
  return drizzle({ client: pool, schema, mode: 'default' });
}

let database: ReturnType<typeof createSiteDatabase> | undefined;

/** Created on first use, so importing the composition opens no connection. */
export function getSiteDatabase(): ReturnType<typeof createSiteDatabase> {
  database ??= createSiteDatabase();
  return database;
}
