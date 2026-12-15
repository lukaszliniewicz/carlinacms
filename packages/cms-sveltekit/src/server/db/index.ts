import { drizzle } from 'drizzle-orm/mysql2';
import { createPool } from 'mysql2/promise';
import * as contentSchema from './schema/core';
import * as authSchema from './auth-schema.generated';

const schema = { ...contentSchema, ...authSchema };

const databaseUrl = process.env.DATABASE_URL;
const configuredPoolSize = Number(process.env.DB_POOL_SIZE ?? 10);
const connectionLimit = Number.isInteger(configuredPoolSize)
  ? Math.min(50, Math.max(2, configuredPoolSize))
  : 10;

export const pool = databaseUrl
  ? createPool({
      uri: databaseUrl,
      connectionLimit,
      timezone: 'Z',
      enableKeepAlive: true,
      waitForConnections: true,
      queueLimit: 100
    })
  : null;

export const db = pool
  ? drizzle({ client: pool, schema, mode: 'default' })
  : null;

export const databaseConfigured = Boolean(databaseUrl);
