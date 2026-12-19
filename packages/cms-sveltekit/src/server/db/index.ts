import { drizzle } from 'drizzle-orm/mysql2';
import { createPool, type PoolConnection } from 'mysql2/promise';
import { poolSize } from './pool-size';
import * as contentSchema from './schema/core';
import * as authSchema from './auth-schema.generated';

const schema = { ...contentSchema, ...authSchema };

const databaseUrl = process.env.DATABASE_URL;

export const pool = databaseUrl
  ? createPool({
      uri: databaseUrl,
      connectionLimit: poolSize,
      timezone: 'Z',
      enableKeepAlive: true,
      waitForConnections: true,
      queueLimit: 100
    })
  : null;

export const db = pool
  ? drizzle({ client: pool, schema, mode: 'default' })
  : null;

/**
 * The engine's client on one connection the caller holds, so that work which
 * must outlive a transaction on its own connection (a named lock) can run
 * it there.
 */
export const databaseOn = (connection: PoolConnection) =>
  drizzle({ client: connection, schema, mode: 'default' });

export const databaseConfigured = Boolean(databaseUrl);
